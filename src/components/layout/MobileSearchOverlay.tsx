'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import { searchAllEntitiesFlat } from '@/lib/reference-registry'
import { useEntityNavigate } from '@/components/layout/EntityNavigateContext'
import { useKeyboard } from '@/lib/KeyboardContext'
import { useInputContextMenu } from '@/lib/use-input-context-menu'
import type { ReferableEntity } from '@/lib/reference-registry'
import { Avatar } from '@/components/shared/Avatar'
import { getImageUrl } from '@/lib/image-service'
import { CategoryIcon } from '@/features/categories/components/category-icon'

interface GroupedResults {
  definitionId: string
  label: string
  icon?: string
  items: ReferableEntity[]
}

function groupResults(entities: readonly ReferableEntity[]): GroupedResults[] {
  const groups = new Map<string, GroupedResults>()
  for (const entity of entities) {
    const group = groups.get(entity.definitionId)
    if (group !== undefined) {
      group.items.push(entity)
      continue
    }
    groups.set(entity.definitionId, {
      definitionId: entity.definitionId,
      label: entity.definitionName,
      icon: entity.definitionIcon,
      items: [entity],
    })
  }
  return [...groups.values()]
}

export function MobileSearchOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigateToEntity } = useEntityNavigate()
  const { viewportHeight: keyboardHeight } = useKeyboard()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GroupedResults[]>([])
  const inputMenuRef = useInputContextMenu()
  const inputElRef = useRef<HTMLInputElement | null>(null)
  const inputRef = useCallback((element: HTMLInputElement | null) => {
    inputMenuRef(element)
    inputElRef.current = element
  }, [inputMenuRef])

  useEffect(() => {
    setTimeout(() => inputElRef.current?.focus(), 100)
  }, [])

  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => {
      void (async () => {
        if (!query.trim()) {
          setResults([])
          return
        }
        setResults(groupResults(await searchAllEntitiesFlat(query)))
      })()
    }, 200)
    return () => clearTimeout(timer)
  }, [query, open])

  const handleSelect = useCallback((entity: ReferableEntity) => {
    navigateToEntity({ definitionId: entity.definitionId, entryId: entity.entryId })
    onClose()
  }, [navigateToEntity, onClose])

  if (!open) return null

  const inputBarHeight = 56

  return createPortal(
    <>
      <div className="fixed inset-0 z-40 flex flex-col pointer-events-auto" onClick={onClose}>
        <div className="absolute inset-0 bg-[var(--oc-scrim)]" />
        <div
          className="relative flex-1 overflow-auto px-4 pt-[calc(60px+var(--safe-top)+12px)]"
          style={{ paddingBottom: `${inputBarHeight + keyboardHeight}px` }}
        >
          <div className="mx-auto w-full max-w-lg">
            {results.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-sm text-ink-faint">
                {query.trim() ? '无匹配结果' : ''}
              </div>
            ) : (
              <div className="space-y-4">
                {results.map((group) => (
                  <div key={group.definitionId} className="overflow-hidden rounded-item border border-line bg-paper-card">
                    <div className="px-3 py-1 text-xs font-medium text-ink-faint border-b border-line">
                      {group.label}
                    </div>
                    <div>
                      {group.items.map((entity) => (
                        <button
                          key={entity.entryId}
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            handleSelect(entity)
                          }}
                          className="flex w-full items-center gap-3 px-3 py-3 text-left text-ink transition-colors active:bg-[var(--oc-hover)]"
                        >
                          {entity.imageUrl ? (
                            <Avatar src={getImageUrl(entity.imageUrl, 'avatar')} size="sm" />
                          ) : (
                            <CategoryIcon name={group.icon ?? 'Box'} size={20} className="shrink-0 text-ink-faint" />
                          )}
                          <span className="truncate text-sm">{entity.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div
        className="fixed left-0 right-0 z-50 flex items-center gap-3 px-4 py-3 bg-paper/85 backdrop-blur-lg border-t border-line pointer-events-auto"
        style={{
          bottom: `${keyboardHeight}px`,
          paddingBottom: 'calc(12px + var(--safe-bottom, 0px))',
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <Search size={20} strokeWidth={2} className="shrink-0 text-ink-faint" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索百科条目..."
          className="flex-1 bg-transparent text-ink placeholder:text-ink-faint text-base outline-none"
          autoFocus
          enterKeyHint="search"
        />
        <button
          type="button"
          onClick={() => setQuery('')}
          className={`flex h-8 w-8 shrink-0 items-center justify-center text-ink-faint active:bg-[var(--oc-hover)] ${query ? '' : 'invisible'}`}
          aria-label="清除"
          tabIndex={query ? 0 : -1}
        >
          <X size={20} strokeWidth={2} />
        </button>
      </div>
    </>,
    document.getElementById('overlay-root')!,
  )
}
