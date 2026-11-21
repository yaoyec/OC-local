'use client'

import { useQuery } from '@tanstack/react-query'
import * as timelineService from '../services'
import type { TimelineData, TimelineEvent } from '../types'

export function useTimelineEvents(): {
  events: TimelineEvent[]
  loading: boolean
  error: string | null
  refresh: () => void
} {
  const {
    data,
    isLoading,
    error,
    refetch,
  } = useQuery<TimelineData>({
    queryKey: ['timeline-events', 'unified-projection'],
    queryFn: timelineService.getTimelineData,
    staleTime: 0,
  })

  return {
    events: data?.events ?? [],
    loading: isLoading,
    error: error instanceof Error ? error.message : null,
    refresh: () => { void refetch() },
  }
}
