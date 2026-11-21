'use client'

import { useCallback, useMemo } from 'react'
import {
  useEncyclopediaProjectionRows,
  useEncyclopediaProjectionSnapshot,
} from '@/lib/encyclopedia'
import { useProjectMeta } from '@/features/project/hooks/useProjectMeta'
import {
  buildAlbumEntries,
  buildAlbumTree,
  type AlbumDefinitionGroup,
  type AlbumEntry,
} from './album-utils'

export type { AlbumEntry } from './album-utils'

export interface AlbumData {
  entries: AlbumEntry[]
  tree: AlbumDefinitionGroup[]
  loading: boolean
  refresh: () => Promise<void>
}

/** Derived album data over the active unified encyclopedia projection. */
export function useAlbumData(): AlbumData {
  const rowsQuery = useEncyclopediaProjectionRows()
  const snapshotQuery = useEncyclopediaProjectionSnapshot()
  const { meta, loading: metaLoading } = useProjectMeta()

  const entries = useMemo(
    () => snapshotQuery.data === undefined || rowsQuery.data === undefined
      ? []
      : buildAlbumEntries(rowsQuery.data.entries, snapshotQuery.data.schema, meta),
    [meta, rowsQuery.data, snapshotQuery.data],
  )

  const tree = useMemo(
    () => snapshotQuery.data === undefined
      ? []
      : buildAlbumTree(snapshotQuery.data.schema, entries),
    [entries, snapshotQuery.data],
  )

  const refresh = useCallback(async () => {
    await Promise.all([rowsQuery.refetch(), snapshotQuery.refetch()])
  }, [rowsQuery, snapshotQuery])

  return {
    entries,
    tree,
    loading: rowsQuery.isLoading || snapshotQuery.isLoading || metaLoading,
    refresh,
  }
}
