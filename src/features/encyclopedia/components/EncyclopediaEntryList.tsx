'use client'

import { useMemo, useState } from 'react'
import { LayoutTemplate, Plus, Search, Trash2 } from 'lucide-react'
import { DragHandle, SortableList, moveId, useSortableItem } from '@/components/shared/list-dnd'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  BTN_PRIMARY,
  BTN_QUIET,
  CENTER_STATE,
  DRAG_SLOT_ROW,
  EMPTY_HINT,
  ICON_BTN,
  LOADING_TEXT,
  PAGE_TITLE,
  ROW_ACTIONS,
  SEARCH_ICON,
  SEARCH_INPUT,
  TOOLBAR,
} from '@/lib/ui-tokens'
import type { EncyclopediaEntry } from '@/lib/encyclopedia/types'

interface EncyclopediaEntryRowProps {
  entry: EncyclopediaEntry
  onSelect: (id: string) => void
  sortable: boolean
  onDelete: (id: string) => void
}

function EncyclopediaEntryRow({
  entry,
  onSelect,
  sortable,
  onDelete,
}: EncyclopediaEntryRowProps) {
  const sortableItem = useSortableItem(entry.id, !sortable)
  return (
    <div
      // eslint-disable-next-line react-hooks/refs -- 渲染期只读取 ref 生成稳定的拖拽/测量 props，不写 ref、也不依赖其变化
      ref={sortableItem.setNodeRef}
      // eslint-disable-next-line react-hooks/refs -- 渲染期只读取 ref 生成稳定的拖拽/测量 props，不写 ref、也不依赖其变化
      style={sortableItem.style}
      className="group relative flex min-h-11 items-center border-b border-line pl-11 pr-12"
    >
      {sortable ? (
        <div className={DRAG_SLOT_ROW}>
          <DragHandle
            // eslint-disable-next-line react-hooks/refs -- 渲染期只读取 ref 生成稳定的拖拽/测量 props，不写 ref、也不依赖其变化
            handleProps={{
              // eslint-disable-next-line react-hooks/refs -- 渲染期只读取 ref 生成稳定的拖拽/测量 props，不写 ref、也不依赖其变化
              attributes: sortableItem.attributes,
              // eslint-disable-next-line react-hooks/refs -- 渲染期只读取 ref 生成稳定的拖拽/测量 props，不写 ref、也不依赖其变化
              listeners: sortableItem.listeners,
            }}
          />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => onSelect(entry.id)}
        className="min-w-0 flex-1 py-2 text-left active:bg-[var(--oc-hover)]"
      >
        <span className="block truncate font-serif text-sm font-semibold text-ink">
          {entry.title || '未命名条目'}
        </span>
        {entry.aliases.length > 0 ? (
          <span className="block truncate text-[12px] text-ink-faint">{entry.aliases.join('、')}</span>
        ) : null}
      </button>
      <div className={ROW_ACTIONS}>
        <button
          type="button"
          onClick={() => onDelete(entry.id)}
          className={`${ICON_BTN} hover:text-error`}
          aria-label={`删除 ${entry.title || '未命名条目'}`}
        >
          <Trash2 size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}

export interface EncyclopediaEntryListProps {
  definitionName: string
  entries: EncyclopediaEntry[]
  loading: boolean
  creating?: boolean
  reordering?: boolean
  onSelect: (id: string) => void
  onCreate: () => void
  /** Opens the catalog structure editor (sections/fields). */
  onOpenTemplate?: () => void
  onDelete: (id: string) => void
  onReorder: (ids: string[]) => void
}

/** Definition-aware string-ID list with create, soft-delete, and manual reorder controls. */
export function EncyclopediaEntryList({
  definitionName,
  entries,
  loading,
  creating = false,
  reordering = false,
  onSelect,
  onCreate,
  onOpenTemplate,
  onDelete,
  onReorder,
}: EncyclopediaEntryListProps) {
  const [search, setSearch] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    if (query === '') return entries
    return entries.filter((entry) =>
      entry.title.toLocaleLowerCase().includes(query) ||
      entry.aliases.some((alias) => alias.toLocaleLowerCase().includes(query)),
    )
  }, [entries, search])

  const reorder = (activeId: number | string, overId: number | string) => {
    if (typeof activeId !== 'string' || typeof overId !== 'string') return
    onReorder(moveId(entries.map((entry) => entry.id), activeId, overId))
  }

  if (loading) {
    return <div className={CENTER_STATE}><span className={LOADING_TEXT}>加载中…</span></div>
  }

  return (
    <div className="flex min-h-full flex-col max-md:pt-[calc(60px+var(--safe-top))] max-md:pb-[calc(60px+var(--safe-bottom))]">
      <div className={TOOLBAR}>
        <div className="flex min-w-0 items-center gap-4">
          <h2 className={PAGE_TITLE}>{definitionName}</h2>
          <div className="relative">
            <Search size={16} strokeWidth={2} className={SEARCH_ICON} />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索"
              className={SEARCH_INPUT}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onOpenTemplate === undefined ? null : (
            <button type="button" onClick={onOpenTemplate} className={BTN_QUIET}>
              <LayoutTemplate size={15} strokeWidth={2} />
              <span>编辑模板</span>
            </button>
          )}
          <button type="button" onClick={onCreate} disabled={creating} className={BTN_PRIMARY}>
            <Plus size={16} strokeWidth={2} />
            <span>新建条目</span>
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        {entries.length === 0 ? (
          <div className={CENTER_STATE}>
            <button type="button" onClick={onCreate} className={EMPTY_HINT}>
              还没有条目，点击创建第一条
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className={CENTER_STATE}><span className={LOADING_TEXT}>没有匹配的条目</span></div>
        ) : (
          <SortableList
            ids={filtered.map((entry) => entry.id)}
            onReorder={reorder}
            layout="list"
            disabled={reordering || search.trim() !== ''}
          >
            <div className="flex flex-col rules-end">
              {filtered.map((entry) => (
                <EncyclopediaEntryRow
                  key={entry.id}
                  entry={entry}
                  onSelect={onSelect}
                  sortable={!reordering && search.trim() === ''}
                  onDelete={setDeleteTarget}
                />
              ))}
            </div>
          </SortableList>
        )}
      </div>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认删除</AlertDialogTitle>
            <AlertDialogDescription>删除后将移至回收站。</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteTarget === null) return
                onDelete(deleteTarget)
                setDeleteTarget(null)
              }}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
