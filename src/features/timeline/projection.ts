import type { EncyclopediaProjectionSnapshot } from '@/lib/encyclopedia'
import type { TimelineData, TimelineEvent } from './types'
import { parseYear, timelineAnchorTime } from './utils'

function compareStableText(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/** Deterministic chronological ordering with the canonical reference as the final tiebreaker. */
export function compareTimelineEvents(left: TimelineEvent, right: TimelineEvent): number {
  const leftTime = timelineAnchorTime(left)
  const rightTime = timelineAnchorTime(right)
  const leftYear = parseYear(leftTime)
  const rightYear = parseYear(rightTime)

  if (leftYear !== null && rightYear !== null && leftYear !== rightYear) {
    return leftYear - rightYear
  }
  if (leftYear !== null && rightYear === null) return -1
  if (leftYear === null && rightYear !== null) return 1

  return compareStableText(leftTime, rightTime)
    || compareStableText(left.title, right.title)
    || compareStableText(left.ref.definitionId, right.ref.definitionId)
    || compareStableText(left.ref.entryId, right.ref.entryId)
}

/**
 * Builds the read-only timeline from explicit projection semantics only.
 * Catalog IDs, field IDs, labels, and legacy entity types are never inspected.
 */
export function projectTimelineData(
  snapshot: EncyclopediaProjectionSnapshot,
): TimelineData {
  const events = snapshot.entries
    .filter((entry) => entry.temporal !== undefined)
    .map<TimelineEvent>((entry) => ({
      ref: entry.ref,
      title: entry.title,
      ...(entry.definition.name === undefined
        ? {}
        : { definitionName: entry.definition.name }),
      ...(entry.temporal?.start === undefined
        ? {}
        : { startTime: entry.temporal.start }),
      ...(entry.temporal?.end === undefined
        ? {}
        : { endTime: entry.temporal.end }),
      ...(entry.location === undefined ? {} : { location: entry.location }),
      isMajor: entry.major ?? false,
      outgoingRelations: snapshot.outgoingByEntryId.get(entry.ref.entryId) ?? [],
      incomingRelations: snapshot.incomingByEntryId.get(entry.ref.entryId) ?? [],
    }))
    .sort(compareTimelineEvents)

  return { events }
}
