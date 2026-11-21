'use client'

/**
 * 「@ 引用」下拉的**原生 DOM 渲染器**。
 *
 * 为什么不用 React：这个弹层挂在 TipTap 的 suggestion 生命周期里（每次输入都要
 * 重新定位/重建），走 React 会与编辑器的同步渲染打架；原生 DOM + 手动定位更可控。
 *
 * 外观与「关系输入」的选择器保持一致：同一个 MENU 面板、同一条搜索样式头、
 * 同样的“名称 + 分类名”行、同一套定位与滚动规则（placeMenu）。
 */

import type { Editor } from '@tiptap/core'
import type { SuggestionProps, SuggestionKeyDownProps } from '@tiptap/suggestion'
import type { ReferableEntity } from '@/lib/reference-registry'
import { placeMenu } from '@/lib/menu-utils'
import { MENU, MENU_ITEM_BASE } from '@/lib/ui-tokens'

export interface MentionSuggestionItem extends ReferableEntity {
  label: string
}

const PANEL_CLASS = `pointer-events-auto fixed z-[80] flex flex-col overflow-hidden ${MENU}`

export function createMentionRender() {
  let popup: HTMLElement | null = null
  let listEl: HTMLElement | null = null
  let queryEl: HTMLElement | null = null
  let ac: AbortController | null = null
  let selectedIndex = 0
  let currentItems: MentionSuggestionItem[] = []
  let currentCommand: ((item: MentionSuggestionItem) => void) | null = null
  let currentQuery = ''
  let triggerRect: { left: number; top: number; bottom: number; width: number } | null = null

  const isComposing = (editor: Editor): boolean => {
    return (editor as unknown as { view: { composing: boolean } }).view?.composing ?? false
  }

  /** 关弹层的唯一入口：节点与「点外部关闭」监听一起收，避免只 abort 监听、节点留成孤儿 */
  const closePopup = () => {
    ac?.abort()
    ac = null
    if (popup) {
      popup.remove()
      popup = null
      listEl = null
      queryEl = null
    }
  }

  const isDegenerateRect = (rect: DOMRect): boolean =>
    rect.width === 0 && rect.height === 0

  const applyPlacement = (): void => {
    if (!popup || !triggerRect) return
    const placement = placeMenu(triggerRect, {
      width: window.innerWidth,
      height: window.innerHeight,
    })
    popup.style.left = `${placement.left}px`
    popup.style.top = `${placement.top}px`
    popup.style.width = `${placement.width}px`
    popup.style.maxHeight = `${placement.maxHeight}px`
  }

  const buildPanel = (query: string): void => {
    popup = document.createElement('div')
    popup.dataset.ocPopup = 'mention'
    popup.className = PANEL_CLASS
    applyPlacement()

    // 与「关系输入」的选择器同一个页头：同一条底线的搜索框。这里不抢焦点
    // （查询词来自编辑器里 @ 之后继续输入的字符），所以只做只读回显。
    const header = document.createElement('input')
    header.type = 'text'
    header.readOnly = true
    header.tabIndex = -1
    header.setAttribute('aria-label', '引用搜索')
    header.className =
      'mx-3 h-7 w-[calc(100%-1.5rem)] shrink-0 border-b border-line bg-transparent text-[12px] text-ink placeholder:text-ink-faint focus:outline-none'
    header.value = `@${query}`
    queryEl = header
    popup.appendChild(header)

    listEl = document.createElement('div')
    listEl.className = 'min-h-0 flex-1 overflow-y-auto overscroll-contain'
    popup.appendChild(listEl)
  }

  const renderItems = (query: string): void => {
    if (!listEl || !currentCommand) return
    if (queryEl instanceof HTMLInputElement) queryEl.value = `@${query}`
    listEl.innerHTML = ''
    currentItems.forEach((item, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = `${MENU_ITEM_BASE} ${
        index === selectedIndex
          ? 'bg-[var(--oc-hover)] text-ink'
          : 'text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink'
      }`

      const name = document.createElement('span')
      name.className = 'truncate'
      name.textContent = item.name
      button.appendChild(name)

      const definition = document.createElement('span')
      definition.className = 'ml-auto shrink-0 text-[11px] text-ink-faint'
      definition.textContent = item.definitionName
      button.appendChild(definition)

      button.addEventListener('click', () => currentCommand?.(item))
      button.addEventListener('mousedown', (event) => event.preventDefault())
      listEl?.appendChild(button)
    })
  }

  return () => ({
    onStart: (props: SuggestionProps<MentionSuggestionItem, MentionSuggestionItem>) => {
      if (!props.clientRect || props.items.length === 0) return
      if (isComposing(props.editor)) return
      const startRect = props.clientRect()
      if (!startRect || isDegenerateRect(startRect)) return
      closePopup()
      ac = new AbortController()
      currentItems = props.items
      currentCommand = props.command
      currentQuery = props.query
      selectedIndex = 0
      triggerRect = {
        left: startRect.left,
        top: startRect.top,
        bottom: startRect.bottom,
        width: startRect.width,
      }
      buildPanel(props.query)
      renderItems(props.query)
      ;(document.getElementById('overlay-root') ?? document.body).appendChild(popup as HTMLElement)
      applyPlacement()
      document.addEventListener('pointerdown', (event) => {
        if (popup && !popup.contains(event.target as Node)) closePopup()
      }, { signal: ac.signal, capture: true })
    },
    onUpdate: (props: SuggestionProps<MentionSuggestionItem, MentionSuggestionItem>) => {
      if (isComposing(props.editor)) return
      if (!popup || props.items.length === 0) { closePopup(); return }
      const rect = props.clientRect?.()
      if (!rect || isDegenerateRect(rect)) { closePopup(); return }
      currentItems = props.items
      currentCommand = props.command
      currentQuery = props.query
      selectedIndex = Math.min(selectedIndex, props.items.length - 1)
      triggerRect = { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width }
      renderItems(props.query)
      applyPlacement()
    },
    onExit: () => {
      closePopup()
    },
    onKeyDown: (props: SuggestionKeyDownProps) => {
      if (props.event.key === 'Escape') { closePopup(); return true }
      if (props.event.key === 'ArrowDown') {
        selectedIndex = Math.min(selectedIndex + 1, currentItems.length - 1)
        renderItems(currentQuery)
        return true
      }
      if (props.event.key === 'ArrowUp') {
        selectedIndex = Math.max(selectedIndex - 1, 0)
        renderItems(currentQuery)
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
