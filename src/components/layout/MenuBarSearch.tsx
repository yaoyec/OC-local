'use client'

import { useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Search, House, Clock, GitBranch, Images, type LucideIcon } from 'lucide-react'
import { Avatar } from '@/components/shared/Avatar'
import { getImageUrl } from '@/lib/image-service'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { searchAllEntitiesFlat } from '@/lib/reference-registry'
import type { ReferableEntity } from '@/lib/reference-registry'
import type { WorkspaceRoute } from '@/lib/encyclopedia'
import { useEntityNavigate } from './EntityNavigateContext'
import { useNavigation } from './NavigationContext'
import { MENU, MENU_GROUP_LABEL, MENU_ITEM_BASE } from '@/lib/ui-tokens'

interface GroupedResults {
  definitionId: string
  label: string
  icon?: string
  items: ReferableEntity[]
}

const SECTION_COMMANDS: Array<{
  label: string
  route: WorkspaceRoute
  icon: LucideIcon
}> = [
  { label: '概览', route: { kind: 'special', view: 'dashboard' }, icon: House },
  { label: '时间线', route: { kind: 'special', view: 'timeline' }, icon: Clock },
  { label: '关系图', route: { kind: 'special', view: 'relations' }, icon: GitBranch },
  { label: '相册', route: { kind: 'special', view: 'album' }, icon: Images },
]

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

/** Top-bar search with canonical encyclopedia entry navigation. */
export function MenuBarSearch() {
  const { navigateToEntity } = useEntityNavigate()
  const { setActiveItem } = useNavigation()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GroupedResults[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)

  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const searchWrapperRef = useRef<HTMLDivElement>(null)
  const [panelPos, setPanelPos] = useState({ x: 0, y: 0, width: 256 })

  useEffect(() => {
    if (!isOpen || !searchWrapperRef.current) return
    const rect = searchWrapperRef.current.getBoundingClientRect()
    setPanelPos({ x: rect.left, y: rect.bottom + 4, width: rect.width })
  }, [isOpen])

  const flatItems = useMemo(() => results.flatMap((group) => group.items), [results])
  const selectedItem = flatItems[selectedIndex] ?? null

  const doSearch = useCallback(async (value: string) => {
    if (!value.trim()) {
      setResults([])
      return
    }
    setResults(groupResults(await searchAllEntitiesFlat(value)))
    setSelectedIndex(0)
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => { void doSearch(query) }, 200)
    return () => clearTimeout(timer)
  }, [query, doSearch])

  const close = useCallback(() => {
    setIsOpen(false)
    setQuery('')
    inputRef.current?.blur()
  }, [])

  const handleSelect = useCallback((entity: ReferableEntity) => {
    navigateToEntity({ definitionId: entity.definitionId, entryId: entity.entryId })
    close()
  }, [close, navigateToEntity])

  const handleSectionSelect = useCallback((route: WorkspaceRoute) => {
    setActiveItem(route)
    close()
  }, [close, setActiveItem])

  const handleKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setSelectedIndex((previous) => Math.min(previous + 1, flatItems.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setSelectedIndex((previous) => Math.max(previous - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (selectedItem) handleSelect(selectedItem)
    } else if (event.key === 'Escape') {
      setIsOpen(false)
      inputRef.current?.blur()
    }
  }, [flatItems.length, handleSelect, selectedItem])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        setIsOpen(true)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    const activeElement = panelRef.current?.querySelector('[data-selected="true"]') as HTMLElement | null
    activeElement?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  return (
    <div className="absolute left-1/2 -translate-x-1/2">
      <div className="relative" ref={searchWrapperRef}>
        <Search size={13} strokeWidth={2} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-faint" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setIsOpen(true); setSelectedIndex(0) }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => { setTimeout(() => setIsOpen(false), 150) }}
          onKeyDown={handleKeyDown}
          placeholder="搜索..."
          className="h-6 w-40 border-b border-transparent bg-transparent pl-7 pr-3 text-[12px] text-ink placeholder:text-ink-faint transition-colors focus:border-line-hover focus:outline-none sm:w-56 lg:w-64 xl:w-96"
        />

        {isOpen
          ? createPortal(
              <div
                ref={panelRef}
                className={`fixed max-h-[320px] overflow-auto pointer-events-auto ${MENU}`}
                style={{ left: panelPos.x, top: panelPos.y, width: panelPos.width }}
              >
                {query.trim() === '' ? (
                  <div>
                    <div className={MENU_GROUP_LABEL}>切换板块</div>
                    {SECTION_COMMANDS.map((command) => {
                      const Icon = command.icon
                      return (
                        <button
                          key={command.label}
                          type="button"
                          className={`${MENU_ITEM_BASE} text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink`}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => handleSectionSelect(command.route)}
                        >
                          <Icon size={14} strokeWidth={2} className="shrink-0 text-ink-faint" />
                          <span>{command.label}</span>
                        </button>
                      )
                    })}
                  </div>
                ) : results.length === 0 ? (
                  <div className="px-3 py-4 text-center text-sm text-ink-faint">无匹配结果</div>
                ) : (
                  results.map((group, groupIndex) => {
                    const groupStartIndex = results
                      .slice(0, groupIndex)
                      .reduce((sum, current) => sum + current.items.length, 0)
                    return (
                      <div key={group.definitionId}>
                        <div className={MENU_GROUP_LABEL}>{group.label}</div>
                        {group.items.map((entity, index) => {
                          const globalIndex = groupStartIndex + index
                          return (
                            <button
                              key={entity.entryId}
                              type="button"
                              data-selected={globalIndex === selectedIndex}
                              className={`${MENU_ITEM_BASE} ${
                                globalIndex === selectedIndex
                                  ? 'bg-[var(--oc-hover)] text-ink'
                                  : 'text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink'
                              }`}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => handleSelect(entity)}
                            >
                              {entity.imageUrl ? (
                                <Avatar src={getImageUrl(entity.imageUrl, 'avatar')} size="sm" />
                              ) : (
                                <CategoryIcon name={group.icon ?? 'Box'} size={14} className="shrink-0 text-ink-faint" />
                              )}
                              <span className="truncate">{entity.name}</span>
                            </button>
                          )
                        })}
                      </div>
                    )
                  })
                )}
              </div>,
              document.getElementById('overlay-root')!,
            )
          : null}
      </div>
    </div>
  )
}
