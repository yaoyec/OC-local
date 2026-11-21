import type {
  EntryRef,
  ProjectedEntryRelation,
} from '@/lib/encyclopedia'

export interface TimelineEvent {
  ref: EntryRef
  title: string
  definitionName?: string
  /** Explicit temporal-start value. End-only entries intentionally omit it. */
  startTime?: string
  /** Explicit temporal-end value. */
  endTime?: string
  location?: string
  isMajor: boolean
  /** Canonical source-to-target edges touching this entry. */
  outgoingRelations: readonly ProjectedEntryRelation[]
  incomingRelations: readonly ProjectedEntryRelation[]
}

export interface TimelineData {
  events: TimelineEvent[]
}

export type TimelineScale = 'year' | 'month' | 'day'

export interface ComputedEvent {
  event: TimelineEvent
  x: number
  width: number
  lane: number
}
