'use client'

import { ChevronRight, FolderOpen, Image as ImageIcon, PanelLeftClose, RefreshCw } from 'lucide-react'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { ICON_BTN_MD, ROUND_CONTROL } from '@/lib/ui-tokens'
import type { AlbumEntry } from './useAlbumData'
import {
  ALBUM_ALL_KEY,
  getSubCount,
  getTopCount,
  type AlbumDefinitionGroup,
} from './album-utils'

interface AlbumTreePanelProps {
  entries: readonly AlbumEntry[]
  tree: readonly AlbumDefinitionGroup[]
  selectedKey: string
  onSelectKey: (key: string) => void
  expanded: ReadonlySet<string>
  onToggleExpand: (key: string) => void
  isMobile: boolean
  refreshing: boolean
  onRefresh: () => void
  onCloseMobileTree: () => void
  onCollapseTree: () => void
}

export function AlbumTreePanel({
  entries,
  tree,
  selectedKey,
  onSelectKey,
  expanded,
  onToggleExpand,
  isMobile,
  refreshing,
  onRefresh,
  onCloseMobileTree,
  onCollapseTree,
}: AlbumTreePanelProps) {
  const select = (key: string) => {
    onSelectKey(key)
    if (isMobile) onCloseMobileTree()
  }

  const rowClass = (selected: boolean) =>
    `flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition-colors ${ROUND_CONTROL} ${
      selected ? 'bg-[var(--oc-hover)] text-ink' : 'text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink'
    }`

  return (
    <aside className="flex h-full flex-col bg-paper-alt">
      <div className="flex h-12 shrink-0 items-center justify-between px-3">
        <span className="font-serif text-sm font-bold text-ink">相册</span>
        <div className="flex items-center">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            className={`${ICON_BTN_MD} ${refreshing ? 'animate-spin' : ''}`}
            title="刷新"
          >
            <RefreshCw size={15} strokeWidth={2} />
          </button>
          {!isMobile ? (
            <button type="button" onClick={onCollapseTree} className={ICON_BTN_MD} title="收起目录">
              <PanelLeftClose size={15} strokeWidth={2} />
            </button>
          ) : null}
        </div>
      </div>

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <button type="button" onClick={() => select(ALBUM_ALL_KEY)} className={rowClass(selectedKey === ALBUM_ALL_KEY)}>
          <ImageIcon size={15} strokeWidth={2} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate">所有相册</span>
          <span className="text-[11px] text-ink-faint">{entries.length}</span>
        </button>

        <div className="mt-1 space-y-0.5">
          {tree.map((group) => {
            const isExpanded = expanded.has(group.key)
            const topCount = getTopCount(entries, group)
            return (
              <div key={group.key}>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => onToggleExpand(group.key)}
                    className="grid h-7 w-6 shrink-0 place-items-center text-ink-faint transition-colors hover:text-ink"
                    aria-label={isExpanded ? `收起${group.label}` : `展开${group.label}`}
                  >
                    <ChevronRight
                      size={13}
                      strokeWidth={2}
                      className={`transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => select(group.key)}
                    className={`${rowClass(selectedKey === group.key)} min-w-0 flex-1`}
                  >
                    {group.source === 'project' ? (
                      <FolderOpen size={15} strokeWidth={2} className="shrink-0" />
                    ) : (
                      <CategoryIcon name={group.icon ?? 'Box'} size={15} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{group.label}</span>
                    <span className="text-[11px] text-ink-faint">{topCount}</span>
                  </button>
                </div>

                {isExpanded ? (
                  <div className="ml-8 border-l border-line pl-1">
                    {group.children.map((child) => (
                      <button
                        type="button"
                        key={child.key}
                        onClick={() => select(child.key)}
                        className={rowClass(selectedKey === child.key)}
                      >
                        <span className="min-w-0 flex-1 truncate">{child.label}</span>
                        <span className="text-[11px] text-ink-faint">{getSubCount(entries, child)}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </nav>
    </aside>
  )
}
