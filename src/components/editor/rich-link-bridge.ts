import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { EntryRef } from '@/lib/encyclopedia'

export const RICH_LINK_NODE_NAMES = ['mention', 'wikiLink'] as const

export type RichLinkNodeName = (typeof RICH_LINK_NODE_NAMES)[number]

export interface RichLinkNodeAtPosition {
  attrs: Record<string, unknown>
  node: ProseMirrorNode
  pos: number
}

interface RichLinkDoc {
  content: {
    size: number
  }
  nodeAt: (pos: number) => ProseMirrorNode | null
}

export interface CanonicalRichLinkAttrs extends Record<string, unknown> {
  definitionId: string
  entryId: string
}

export function isRichLinkNodeName(name: string): name is RichLinkNodeName {
  return RICH_LINK_NODE_NAMES.some((candidate) => candidate === name)
}

export function canonicalRichLinkAttrs(
  attrs: Record<string, unknown>,
  ref: EntryRef,
): CanonicalRichLinkAttrs {
  return {
    ...attrs,
    definitionId: ref.definitionId,
    entryId: ref.entryId,
    id: null,
    entityType: null,
  }
}

export function richLinkNodeAtPosition(
  doc: RichLinkDoc,
  position: number,
): RichLinkNodeAtPosition | null {
  if (position < 0 || position >= doc.content.size) return null
  const node = doc.nodeAt(position)
  if (node === null || !isRichLinkNodeName(node.type.name)) return null
  return { attrs: node.attrs, node, pos: position }
}

/**
 * Finds a mention/wikiLink by mapping the clicked DOM node back into the ProseMirror document.
 * The click can land inside a NodeView wrapper, so every ancestor up to the editor root is tried.
 */
export function richLinkNodeAtDOM(
  view: Pick<EditorView, 'posAtDOM' | 'state'>,
  target: Node,
  editorRoot: Node,
): RichLinkNodeAtPosition | null {
  let current: Node | null = target
  while (current !== null && current !== editorRoot) {
    try {
      const position = view.posAtDOM(current, 0)
      const direct = richLinkNodeAtPosition(view.state.doc, position)
      if (direct !== null) return direct
      // Browsers can map an inline atom's DOM boundary to the position just after it.
      const before = richLinkNodeAtPosition(view.state.doc, position - 1)
      if (before !== null) return before
    } catch {
      // Ignore DOM nodes that the current EditorView does not own and try their parent.
    }
    current = current.parentNode
  }
  return null
}

/** Replace one resolved legacy node in place, retaining display/round-trip attrs such as label/raw. */
export function canonicalizeRichLinkNode(
  view: Pick<EditorView, 'dispatch' | 'state'>,
  link: RichLinkNodeAtPosition,
  ref: EntryRef,
): void {
  const transaction = view.state.tr.setNodeMarkup(
    link.pos,
    link.node.type,
    canonicalRichLinkAttrs(link.attrs, ref),
    link.node.marks,
  )
  view.dispatch(transaction)
}
