'use client'

import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DATA_UPDATED_EVENT } from '@/lib/data-events'
import { loadProjectionRows, loadProjectionSnapshot } from '../projection-queries'
import type { EncyclopediaProjectionRows, EncyclopediaProjectionSnapshot } from '../projections'

export const encyclopediaProjectionKeys = {
  all: ['encyclopedia-projection'] as const,
  rows: () => [...encyclopediaProjectionKeys.all, 'rows'] as const,
  snapshot: () => [...encyclopediaProjectionKeys.all, 'snapshot'] as const,
}

/** Shared aggregate read for definition-driven views that need raw entry image values. */
export function useEncyclopediaProjectionRows() {
  const query = useQuery<EncyclopediaProjectionRows>({
    queryKey: encyclopediaProjectionKeys.rows(),
    queryFn: () => loadProjectionRows(),
  })

  const { refetch } = query
  useEffect(() => {
    const refresh = () => { void refetch() }
    window.addEventListener(DATA_UPDATED_EVENT, refresh)
    return () => window.removeEventListener(DATA_UPDATED_EVENT, refresh)
  }, [refetch])

  return query
}

/** Shared compiled read for summary/navigation projections across every active definition. */
export function useEncyclopediaProjectionSnapshot() {
  const query = useQuery<EncyclopediaProjectionSnapshot>({
    queryKey: encyclopediaProjectionKeys.snapshot(),
    queryFn: () => loadProjectionSnapshot(),
  })

  const { refetch } = query
  useEffect(() => {
    const refresh = () => { void refetch() }
    window.addEventListener(DATA_UPDATED_EVENT, refresh)
    return () => window.removeEventListener(DATA_UPDATED_EVENT, refresh)
  }, [refetch])

  return query
}
