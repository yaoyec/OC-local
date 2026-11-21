'use client'

import { useState, useMemo, useCallback, useEffect } from 'react'
import { Search, RefreshCw, Menu, ExternalLink } from 'lucide-react'
import type { EntryRef } from '@/lib/encyclopedia'
import { ICON_BTN_MD, LOADING_TEXT, PAGE_TITLE } from '@/lib/ui-tokens'
import { FullscreenViewer } from './FullscreenViewer'
import { useAlbumData, type AlbumEntry } from './useAlbumData'
import { useDevice } from '@/lib/use-device'
import { useMobilePageHeader } from '@/components/layout/MobilePageHeaderContext'
import { useMobileNavigation } from '@/components/layout/MobileNavigationContext'
import { MobileActionSheet, type ActionItem } from '@/components/shared/MobileActionSheet'
import { useTags } from '@/features/tags'
import { SortSelect } from '@/components/shared/SortViewControls'
import { AlbumCard } from './AlbumCard'
import { FilterSelect } from './FilterSelect'
import { AlbumTreePanel } from './AlbumTreePanel'
import { ListWidthResizer } from '@/components/editor/ListWidthResizer'
import { useListWidth } from '@/components/editor/useListWidth'
import {
  ALBUM_ALL_KEY,
  albumGroupLabel,
  albumSourceDefinitionId,
  albumSourceKey,
  collectAlbumSources,
  matchesAlbumCategory,
} from './album-utils'

/** 相册页头里的筛选触发按钮（比 ui-tokens 的 FILTER_TRIGGER 更紧一点） */
const ALBUM_FILTER_TRIGGER = 'touch-feedback flex h-8 items-center gap-1 px-2 text-[13px] text-ink transition-colors hover:bg-[var(--oc-hover)]'

interface GlobalAlbumProps {
  onNavigate?: (ref: EntryRef) => void
}

export function GlobalAlbum({ onNavigate }: GlobalAlbumProps) {
  const [search, setSearch] = useState('')
  const [selectedKey, setSelectedKey] = useState(ALBUM_ALL_KEY)
  const [expanded, setExpanded] = useState<Set<string>>(new Set<string>())
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [treeCollapsed, setTreeCollapsed] = useState(false)
  const { width: listWidth, startDrag: startListDrag, reset: resetListWidth } = useListWidth()
  const [showMobileTree, setShowMobileTree] = useState(false)
  const [tagFilter, setTagFilter] = useState<string | number>('all')
  const [sourceFilter, setSourceFilter] = useState<string | number>('all')
  const [sortByTime, setSortByTime] = useState(false)
  const { tags } = useTags()
  const [actionSheet, setActionSheet] = useState<{ open: boolean; title: string; actions: ActionItem[] }>({
    open: false, title: '', actions: [],
  })
  const { isMobile } = useDevice()
  const { setConfig } = useMobilePageHeader()
  const { section } = useMobileNavigation()

  useEffect(() => {
    const handler = () => setShowMobileTree(true)
    window.addEventListener('albumToggle', handler)
    return () => window.removeEventListener('albumToggle', handler)
  }, [])

  const { entries, tree, loading, refresh } = useAlbumData()
  const sourceDefinitionId = useMemo(
    () => albumSourceDefinitionId(selectedKey, tree),
    [selectedKey, tree],
  )
  const categoryEntries = useMemo(
    () => entries.filter((entry) => matchesAlbumCategory(entry, selectedKey, tree)),
    [entries, selectedKey, tree],
  )
  const sources = useMemo(
    () => sourceDefinitionId === null
      ? []
      : collectAlbumSources(categoryEntries, sourceDefinitionId),
    [categoryEntries, sourceDefinitionId],
  )
  const activeSourceFilter = sources.some((source) => source.key === sourceFilter)
    ? sourceFilter
    : 'all'

  function handleRefresh() {
    setRefreshing(true)
    void refresh().finally(() => setRefreshing(false))
  }

  const handleSelectKey = useCallback((key: string) => {
    setSelectedKey(key)
    setSourceFilter('all')
  }, [])

  const toggleExpand = useCallback((key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const openActionSheet = useCallback((entry: AlbumEntry) => {
    if (entry.source !== 'entry' || onNavigate === undefined) return
    setActionSheet({
      open: true,
      title: entry.sourceName,
      actions: [
        {
          id: 'navigate',
          label: '跳转',
          icon: <ExternalLink size={20} strokeWidth={2} />,
          onPress: () => onNavigate(entry.ref),
        },
      ],
    })
  }, [onNavigate])

  const filtered = useMemo(() => {
    let result = categoryEntries
    const query = search.trim().toLocaleLowerCase()
    if (query !== '') {
      result = result.filter((entry) =>
        entry.sourceName.toLocaleLowerCase().includes(query)
        || albumGroupLabel(
          tree.flatMap((group) => group.children).find((group) =>
            group.role === entry.role
            && group.source === entry.source
            && (entry.source === 'project' || group.definitionId === entry.ref.definitionId))?.key ?? ALBUM_ALL_KEY,
          tree,
        ).toLocaleLowerCase().includes(query))
    }
    if (tagFilter !== 'all') {
      const normalizedTag = String(tagFilter)
      result = result.filter((entry) => entry.tags.some((tagId) => String(tagId) === normalizedTag))
    }
    if (sourceDefinitionId !== null && activeSourceFilter !== 'all') {
      result = result.filter((entry) =>
        entry.source === 'entry' && albumSourceKey(entry.ref) === activeSourceFilter)
    }
    if (sortByTime) result = [...result].sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id))
    return result
  }, [activeSourceFilter, categoryEntries, search, sourceDefinitionId, tagFilter, tree, sortByTime])

  const allUrls = useMemo(() => filtered.map((entry) => entry.url), [filtered])
  const selectedLabel = useMemo(() => albumGroupLabel(selectedKey, tree), [selectedKey, tree])

  useEffect(() => {
    if (isMobile && section === 'album') setConfig(selectedLabel)
    else setConfig(null)
  }, [isMobile, section, selectedLabel, setConfig])

  const treePanel = (
    <AlbumTreePanel
      entries={entries}
      tree={tree}
      selectedKey={selectedKey}
      onSelectKey={handleSelectKey}
      expanded={expanded}
      onToggleExpand={toggleExpand}
      isMobile={isMobile}
      refreshing={refreshing}
      onRefresh={handleRefresh}
      onCloseMobileTree={() => setShowMobileTree(false)}
      onCollapseTree={() => setTreeCollapsed(true)}
    />
  )

  return (
    <div className="flex h-full">
      {!isMobile ? (
        <div
          className="relative shrink-0 overflow-hidden transition-[width] duration-200 ease-in-out"
          style={{ width: treeCollapsed ? 0 : listWidth }}
        >
          {treePanel}
          {!treeCollapsed ? (
            <ListWidthResizer onDragStart={startListDrag} onReset={resetListWidth} />
          ) : null}
        </div>
      ) : null}

      {isMobile ? (
        <div className={`fixed inset-0 z-50 transition-all duration-200 ${showMobileTree ? 'pointer-events-auto' : 'pointer-events-none'}`}>
          <div className={`absolute inset-0 bg-black/20 transition-opacity duration-200 ${showMobileTree ? 'opacity-100' : 'opacity-0'}`} onClick={() => setShowMobileTree(false)} />
          <div className={`absolute top-0 bottom-0 left-0 w-[280px] transition-transform duration-200 ease-out ${showMobileTree ? 'translate-x-0' : '-translate-x-full'}`}>
            {treePanel}
          </div>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col min-w-0 overflow-auto max-md:overflow-visible">
        <div className="md:hidden h-[calc(60px+var(--safe-top))] flex-shrink-0" />
        <div className="flex-1">
          <div className="max-md:hidden sticky top-0 z-10 flex items-center border-b border-line px-4 h-12 bg-paper/85 backdrop-blur-lg">
            <div className="flex items-center gap-3">
              {treeCollapsed ? (
                <>
                  <button onClick={() => setTreeCollapsed(false)} className={ICON_BTN_MD} title="展开目录">
                    <Menu size={16} strokeWidth={2} />
                  </button>
                  <h2 className={PAGE_TITLE}>{selectedLabel}</h2>
                </>
              ) : null}
              <div className="relative">
                <Search size={14} strokeWidth={2} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ink-faint" />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="搜索..."
                  className="h-8 w-48 border-b border-transparent bg-transparent pl-7 pr-2 text-[13px] text-ink placeholder:text-ink-faint transition-colors focus:border-line-hover focus:outline-none"
                />
              </div>
              {sourceDefinitionId !== null && sources.length > 0 ? (
                <FilterSelect
                  value={activeSourceFilter}
                  onChange={setSourceFilter}
                  options={[
                    { value: 'all', label: `全部${albumGroupLabel(selectedKey, tree)}` },
                    ...sources.map((source) => ({ value: source.key, label: source.name })),
                  ]}
                  fallbackLabel={`全部${albumGroupLabel(selectedKey, tree)}`}
                  labelClassName="max-w-[9rem] truncate"
                  triggerClassName={ALBUM_FILTER_TRIGGER}
                />
              ) : null}
              <FilterSelect
                value={tagFilter}
                onChange={setTagFilter}
                options={[
                  { value: 'all', label: '全部标签' },
                  ...tags
                    .filter((tag) => tag.id !== undefined)
                    .map((tag) => ({ value: tag.id, label: tag.name })),
                ]}
                fallbackLabel="全部标签"
                triggerClassName={ALBUM_FILTER_TRIGGER}
              />
              <SortSelect
                sortKey={sortByTime ? 'time' : 'default'}
                onChange={(key) => setSortByTime(key === 'time')}
                options={[
                  { label: '默认顺序', value: 'default' },
                  { label: '最近更新', value: 'time' },
                ]}
              />
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                className={`${ICON_BTN_MD} ${refreshing ? 'animate-spin' : ''}`}
                title="刷新"
              >
                <RefreshCw size={15} strokeWidth={2} />
              </button>
            </div>
          </div>

          <div className="flex flex-1 flex-col px-4 pt-4 pb-24 md:pb-4">
            {loading ? (
              <div className="flex flex-1 items-center justify-center"><span className={LOADING_TEXT}>加载中…</span></div>
            ) : filtered.length === 0 ? (
              <div className="flex min-h-[40vh] flex-1 items-center justify-center"><span className="font-serif text-sm text-ink-faint">暂无图片</span></div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {filtered.map((entry, index) => (
                  <AlbumCard
                    key={entry.id}
                    entry={entry}
                    isMobile={isMobile}
                    onNavigate={onNavigate}
                    onLongPress={entry.source === 'entry' && onNavigate ? () => openActionSheet(entry) : undefined}
                    onViewImage={() => setViewerIndex(index)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {viewerIndex !== null ? (
        <FullscreenViewer images={allUrls} initialIndex={viewerIndex} onClose={() => setViewerIndex(null)} />
      ) : null}

      <MobileActionSheet
        open={actionSheet.open}
        title={actionSheet.title}
        actions={actionSheet.actions}
        onClose={() => setActionSheet((state) => ({ ...state, open: false }))}
      />
    </div>
  )
}
