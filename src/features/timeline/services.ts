import { loadProjectionSnapshot } from '@/lib/encyclopedia'
import { projectTimelineData } from './projection'
import type { TimelineData, TimelineEvent } from './types'

/** Loads the generic, read-only timeline projection in one encyclopedia snapshot query. */
export async function getTimelineData(): Promise<TimelineData> {
  return projectTimelineData(await loadProjectionSnapshot())
}

export async function getTimelineEvents(): Promise<TimelineEvent[]> {
  return (await getTimelineData()).events
}
