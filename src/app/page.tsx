'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect } from 'react'
import { GlobalAlbum } from '@/components/shared/GlobalAlbum'
import { useEntityNavigate } from '@/components/layout/EntityNavigateContext'
import { useNavigation } from '@/components/layout/NavigationContext'
import { Dashboard } from '@/features/dashboard'
import { EncyclopediaWorkspace } from '@/features/encyclopedia'
import { TimelineView } from '@/features/timeline/components/TimelineView'
import { TrashView } from '@/features/trash/components/TrashView'
import type { EntryRef, WorkspaceRoute } from '@/lib/encyclopedia'

const RelationGraph = dynamic(
  () => import('@/features/relations').then((mod) => ({ default: mod.RelationGraph })),
  { ssr: false },
)

/** Canonical unified runtime: every catalog, including the four defaults, uses one workspace. */
export default function Home() {
  const { activeItem, setActiveItem } = useNavigation()
  const { setNavigateHandler } = useEntityNavigate()

  const navigateToEntry = useCallback((ref: EntryRef) => {
    setActiveItem({ kind: 'entry-editor', ref })
  }, [setActiveItem])

  useEffect(() => {
    setNavigateHandler(navigateToEntry)
  }, [navigateToEntry, setNavigateHandler])

  const openRoute = useCallback((route: WorkspaceRoute) => {
    return setActiveItem(route)
  }, [setActiveItem])

  const openDefinition = useCallback((definitionId: string) => {
    setActiveItem({ kind: 'definition-list', definitionId })
  }, [setActiveItem])

  if (activeItem.kind === 'definition-list') {
    return (
      <EncyclopediaWorkspace
        key={activeItem.definitionId}
        definitionId={activeItem.definitionId}
        selectedEntryId={null}
        onNavigateEntry={navigateToEntry}
        onRouteChange={openRoute}
      />
    )
  }

  if (activeItem.kind === 'entry-editor') {
    return (
      <EncyclopediaWorkspace
        key={activeItem.ref.definitionId}
        definitionId={activeItem.ref.definitionId}
        selectedEntryId={activeItem.ref.entryId}
        onNavigateEntry={navigateToEntry}
        onRouteChange={openRoute}
      />
    )
  }

  switch (activeItem.view) {
    case 'timeline':
      return (
        <div className="h-full overflow-y-auto max-md:pt-[calc(60px+var(--safe-top))] max-md:pb-[calc(60px+var(--safe-bottom))]">
          <TimelineView onNavigate={navigateToEntry} />
        </div>
      )
    case 'relations':
      return (
        <div className="h-full overflow-y-auto max-md:pt-[calc(60px+var(--safe-top))] max-md:pb-[calc(60px+var(--safe-bottom))]">
          <RelationGraph visible onNavigate={navigateToEntry} />
        </div>
      )
    case 'album':
      return (
        <div className="h-full overflow-y-auto section-fade-no-gutter">
          <GlobalAlbum onNavigate={navigateToEntry} />
        </div>
      )
    case 'trash':
      return <TrashView onClose={() => setActiveItem({ kind: 'special', view: 'dashboard' })} />
    case 'dashboard':
    default:
      return (
        <Dashboard
          onNavigate={navigateToEntry}
          onOpenDefinition={openDefinition}
          onOpenTimeline={() => setActiveItem({ kind: 'special', view: 'timeline' })}
        />
      )
  }
}
