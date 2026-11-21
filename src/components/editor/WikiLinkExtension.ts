import Mention from '@tiptap/extension-mention'
import type { SuggestionProps, SuggestionKeyDownProps } from '@tiptap/suggestion'
import type { Editor, Attributes } from '@tiptap/core'
import type { MentionNodeAttrs } from '@tiptap/extension-mention'
import { searchAllEntitiesFlat, type ReferableEntity } from '@/lib/reference-registry'
import { adjustSuggestionPosition } from '@/lib/menu-utils'
import { MENU, MENU_GROUP_LABEL, MENU_ITEM_BASE } from '@/lib/ui-tokens'

interface WikiLinkSuggestionItem extends ReferableEntity {
  label: string
}

const isComposing = (editor: Editor): boolean => {
  return (editor as unknown as { view: { composing: boolean } }).view?.composing ?? false
}

function createWikiLinkRender() {
  let popup: HTMLElement | null = null
  let ac: AbortController | null = null
  let selectedIndex = 0
  let currentItems: WikiLinkSuggestionItem[] = []
  let currentCommand: ((item: WikiLinkSuggestionItem) => void) | null = null

  /** 节点和「点外部关闭」监听必须一起收掉，避免留下不可关闭的孤儿弹层。 */
  const closePopup = () => {
    ac?.abort()
    ac = null
    if (popup) {
      popup.remove()
      popup = null
    }
  }

  const isDegenerateRect = (rect: DOMRect): boolean =>
    rect.width === 0 && rect.height === 0

  const mountRoot = (): HTMLElement =>
    document.getElementById('overlay-root') ?? document.body

  return () => ({
    onStart: (props: SuggestionProps<WikiLinkSuggestionItem, WikiLinkSuggestionItem>) => {
      if (!props.clientRect || props.items.length === 0) return
      if (isComposing(props.editor)) return
      const rect = props.clientRect()
      if (!rect || isDegenerateRect(rect)) return
      closePopup()
      ac = new AbortController()
      currentItems = props.items
      currentCommand = props.command
      selectedIndex = 0
      popup = document.createElement('div')
      popup.dataset.ocPopup = 'wiki'
      popup.className = `pointer-events-auto fixed z-50 max-h-56 overflow-auto min-w-[180px] ${MENU}`
      popup.style.left = `${rect.left}px`
      popup.style.top = `${rect.bottom + 4}px`
      renderWikiItems(popup, props.items, props.command, 0)
      mountRoot().appendChild(popup)
      document.addEventListener('pointerdown', (event) => {
        if (popup && !popup.contains(event.target as Node)) closePopup()
      }, { signal: ac.signal, capture: true })
      requestAnimationFrame(() => {
        if (!popup) return
        const adjusted = adjustSuggestionPosition(rect, popup.offsetWidth, popup.offsetHeight)
        popup.style.left = `${adjusted.x}px`
        popup.style.top = `${adjusted.y}px`
      })
    },
    onUpdate: (props: SuggestionProps<WikiLinkSuggestionItem, WikiLinkSuggestionItem>) => {
      if (isComposing(props.editor)) return
      if (!popup || props.items.length === 0) { closePopup(); return }
      const rect = props.clientRect?.()
      if (!rect || isDegenerateRect(rect)) { closePopup(); return }
      currentItems = props.items
      currentCommand = props.command
      selectedIndex = Math.min(selectedIndex, props.items.length - 1)
      popup.innerHTML = ''
      renderWikiItems(popup, props.items, props.command, selectedIndex)
      const adjusted = adjustSuggestionPosition(rect, popup.offsetWidth, popup.offsetHeight)
      popup.style.left = `${adjusted.x}px`
      popup.style.top = `${adjusted.y}px`
    },
    onExit: () => {
      closePopup()
    },
    onKeyDown: (props: SuggestionKeyDownProps) => {
      if (props.event.key === 'Escape') { closePopup(); return true }
      if (props.event.key === 'ArrowDown') {
        selectedIndex = Math.min(selectedIndex + 1, currentItems.length - 1)
        if (popup && currentCommand) {
          popup.innerHTML = ''
          renderWikiItems(popup, currentItems, currentCommand, selectedIndex)
        }
        return true
      }
      if (props.event.key === 'ArrowUp') {
        selectedIndex = Math.max(selectedIndex - 1, 0)
        if (popup && currentCommand) {
          popup.innerHTML = ''
          renderWikiItems(popup, currentItems, currentCommand, selectedIndex)
        }
        return true
      }
      if (props.event.key === 'Enter') {
        const item = currentItems[selectedIndex]
        if (item && currentCommand) {
          currentCommand(item)
          return true
        }
      }
      return false
    },
  })
}

function renderWikiItems(
  container: HTMLElement,
  items: WikiLinkSuggestionItem[],
  command: (item: WikiLinkSuggestionItem) => void,
  selectedIndex = -1,
) {
  let globalIndex = 0
  const groups = new Map<string, WikiLinkSuggestionItem[]>()
  for (const item of items) {
    const group = groups.get(item.definitionId)
    if (group) group.push(item)
    else groups.set(item.definitionId, [item])
  }

  for (const groupItems of groups.values()) {
    if (groups.size > 1) {
      const header = document.createElement('div')
      header.className = MENU_GROUP_LABEL
      header.textContent = groupItems[0]?.definitionName ?? ''
      container.appendChild(header)
    }

    for (const item of groupItems) {
      const isSelected = globalIndex === selectedIndex
      globalIndex++
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `${MENU_ITEM_BASE} ${isSelected ? 'bg-[var(--oc-hover)] text-ink' : 'text-ink'}`

      const name = document.createElement('span')
      name.className = 'truncate'
      name.textContent = item.name
      button.appendChild(name)

      const definition = document.createElement('span')
      definition.className = 'ml-auto shrink-0 text-xs text-ink-faint'
      definition.textContent = item.definitionName
      button.appendChild(definition)

      button.addEventListener('click', () => command(item))
      button.addEventListener('mousedown', (event) => event.preventDefault())
      container.appendChild(button)
    }
  }
}

/**
 * 每个编辑器实例各建一份，不要把结果提升成模块常量。
 * `createWikiLinkRender()` 的 popup / AbortController 状态必须按实例隔离。
 */
export function createWikiLinkExtension() {
  return Mention.extend({
    name: 'wikiLink',

    addAttributes() {
      const parentAttributes: Attributes = this.parent?.() ?? {}
      return {
        ...parentAttributes,
        definitionId: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-definition-id'),
          renderHTML: (attributes) => attributes.definitionId
            ? { 'data-definition-id': attributes.definitionId }
            : {},
        },
        entryId: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-entry-id'),
          renderHTML: (attributes) => attributes.entryId
            ? { 'data-entry-id': attributes.entryId }
            : {},
        },
        // `data-id` is accepted only when loading an old node. New links never write it.
        id: {
          ...parentAttributes.id,
          default: null,
          parseHTML: (element) => element.getAttribute('data-id'),
          renderHTML: () => ({}),
        },
        raw: {
          default: null,
          parseHTML: (element) => element.getAttribute('data-raw'),
          renderHTML: (attributes) => (attributes.raw ? { 'data-raw': attributes.raw } : {}),
        },
      }
    },

    parseHTML() {
      return [{ tag: 'span[data-type="wiki-link"]' }]
    },
  }).configure({
    HTMLAttributes: {
      class: 'inline-flex bg-paper-alt border border-line rounded-item px-1.5 text-sm text-ink cursor-pointer underline decoration-ink-faint decoration-dotted hover:decoration-ink',
    },
    renderHTML({ options, node }) {
      const cls = options.HTMLAttributes?.class ?? ''
      const label = typeof node.attrs.label === 'string' ? node.attrs.label : ''
      const attributes: Record<string, string> = {
        class: cls,
        'data-type': 'wiki-link',
        'data-label': label,
      }
      if (typeof node.attrs.definitionId === 'string' && node.attrs.definitionId !== '') {
        attributes['data-definition-id'] = node.attrs.definitionId
      }
      if (typeof node.attrs.entryId === 'string' && node.attrs.entryId !== '') {
        attributes['data-entry-id'] = node.attrs.entryId
      }
      if (typeof node.attrs.raw === 'string' && node.attrs.raw !== '') {
        attributes['data-raw'] = node.attrs.raw
      }
      return ['span', attributes, label]
    },
    suggestion: {
      char: '[[',
      items: async ({ query }) => {
        const entities = await searchAllEntitiesFlat(query)
        return entities.map((entity): WikiLinkSuggestionItem => ({ ...entity, label: entity.name }))
      },
      render: createWikiLinkRender() as unknown as () => {
        onStart: (props: SuggestionProps<unknown, MentionNodeAttrs>) => void
        onUpdate: (props: SuggestionProps<unknown, MentionNodeAttrs>) => void
        onExit: () => void
        onKeyDown: (props: SuggestionKeyDownProps) => boolean
      },
      command: ({ editor, range, props }) => {
        const item = props as unknown as WikiLinkSuggestionItem
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent({
            type: 'wikiLink',
            attrs: {
              definitionId: item.definitionId,
              entryId: item.entryId,
              label: item.label,
            },
          })
          .run()
      },
    },
  })
}
