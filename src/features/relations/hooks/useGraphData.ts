'use client'

import { useMemo } from 'react'
import { useEncyclopediaProjectionSnapshot } from '@/lib/encyclopedia'
import { buildGraphData } from '../services'

/** Shared graph view over the unified encyclopedia projection query. */
export function useGraphData() {
  const projectionQuery = useEncyclopediaProjectionSnapshot()
  const graph = useMemo(
    () => projectionQuery.data === undefined
      ? { nodes: [], edges: [], definitionFilters: [] }
      : buildGraphData(projectionQuery.data),
    [projectionQuery.data],
  )

  return {
    ...graph,
    loading: projectionQuery.isPending,
    error: projectionQuery.isError ? '图谱数据加载失败' : null,
    refresh: projectionQuery.refetch,
  }
}
