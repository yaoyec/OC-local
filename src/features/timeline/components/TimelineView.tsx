'use client'

import { useRef, useState } from 'react'
import type { EntryRef } from '@/lib/encyclopedia'
import { usePeriods } from '@/features/periods'
import { PERIOD_COLORS, type Period } from '@/types'
import {
  LEFT_PADDING,
  LANE_HEIGHT,
  YEAR_TICK_HEIGHT,
  MAX_LANES,
} from '../constants'
import { parseYear } from '../utils'
import { useTimelineEvents } from '../hooks/useTimelineEvents'
import { useTimelineLayout } from '../hooks/useTimelineLayout'
import { useTimelineViewport } from '../hooks/useTimelineViewport'
import { useTimelineContainerWidth } from '../hooks/useTimelineContainerWidth'
import { StaticNode } from './EventNode'
import { PeriodBar } from './PeriodBar'
import { EmptyTimeline } from './EmptyTimeline'
import { BucketView } from './BucketView'
import { TimelineToolbar } from './TimelineToolbar'
import { PeriodEditorDialog, type PeriodDraft } from './PeriodEditorDialog'

interface TimelineViewProps {
  onNavigate: (ref: EntryRef) => void
}

/** Read-only timeline over the generic encyclopedia projection. */
export function TimelineView({ onNavigate }: TimelineViewProps) {
  const [filterMajor, setFilterMajor] = useState(false)
  const [zoomRatio, setZoomRatio] = useState(1)
  const { events, loading, error } = useTimelineEvents()
  const { periods, addPeriod, updatePeriod, removePeriod } = usePeriods()
  /** `null` 关闭；`{ period: null }` 新建；`{ period }` 编辑 */
  const [periodDialog, setPeriodDialog] = useState<{ period: Period | null } | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerWidth = useTimelineContainerWidth(scrollRef, events)

  const {
    filtered,
    yearRange,
    autoPxPerYear,
    density,
    displayPxPerYear,
    nodes,
    buckets,
    yearTicks,
    totalWidth,
    navTargets,
    periodLanes,
    periodsHeight,
    axisY,
  } = useTimelineLayout({ events, filterMajor, periods, containerWidth, zoomRatio })
  const {
    isFirstEvent,
    isLastEvent,
    navigateToEvent,
    handleZoomChange,
    handleZoomCommit,
  } = useTimelineViewport({
    scrollRef,
    containerWidth,
    zoomRatio,
    setZoomRatio,
    yearRange,
    autoPxPerYear,
    displayPxPerYear,
    totalWidth,
    navTargets,
    hasEvents: events.length > 0,
  })

  const inAggregation = density !== 'year'
  const showNav = navTargets.length > 1
  const showZoom = events.length > 0
  const hasContent = density === 'year'
    ? nodes.items.length > 0
    : Boolean(buckets && (buckets.buckets.length > 0 || buckets.spanning.length > 0))

  const toolbar = (withViewportControls: boolean) => (
    <TimelineToolbar
      filterMajor={filterMajor}
      setFilterMajor={setFilterMajor}
      showNav={withViewportControls && showNav}
      onPrev={() => navigateToEvent('prev')}
      onNext={() => navigateToEvent('next')}
      isFirst={isFirstEvent}
      isLast={isLastEvent}
      showZoom={withViewportControls && showZoom}
      zoomRatio={zoomRatio}
      onZoomChange={handleZoomChange}
      onZoomCommit={handleZoomCommit}
      onAddPeriod={withViewportControls ? () => setPeriodDialog({ period: null }) : undefined}
    />
  )

  const submitPeriod = (draft: PeriodDraft) => {
    const editing = periodDialog?.period ?? null
    if (editing === null) void addPeriod(draft)
    else void updatePeriod(editing.id, draft)
  }

  const deletePeriod = () => {
    const editing = periodDialog?.period ?? null
    if (editing !== null) void removePeriod(editing.id)
    setPeriodDialog(null)
  }

  const periodEditor = (
    <PeriodEditorDialog
      open={periodDialog !== null}
      period={periodDialog?.period ?? null}
      onOpenChange={(next) => { if (!next) setPeriodDialog(null) }}
      onSubmit={submitPeriod}
      {...(periodDialog?.period === null || periodDialog === null ? {} : { onDelete: deletePeriod })}
    />
  )

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <span className="text-[13px] text-ink-faint">加载中…</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <span className="text-sm text-error">{error}</span>
      </div>
    )
  }

  if (events.length === 0) {
    return (
      <div className="flex h-full flex-col">
        {toolbar(false)}
        {periodEditor}
        <div className="max-md:h-10 flex-shrink-0" />
        <EmptyTimeline />
      </div>
    )
  }

  if (filtered.length === 0) {
    return (
      <div className="flex h-full flex-col">
        {toolbar(false)}
        {periodEditor}
        <div className="max-md:h-10 flex-shrink-0" />
        <div className="flex flex-1 items-center justify-center">
          <p className="text-sm text-ink-muted">暂无大事词条</p>
        </div>
      </div>
    )
  }

  const canvasHeight = Math.max(300, axisY + MAX_LANES * LANE_HEIGHT + 40)

  return (
    <div className="flex h-full flex-col">
      {toolbar(true)}
      {periodEditor}
      <div className="max-md:h-10 flex-shrink-0" />

      <div ref={scrollRef} className="flex-1 overflow-x-auto" style={{ touchAction: 'pan-x' }}>
        <div
          className="relative min-h-full"
          style={{
            width: totalWidth > 0 ? totalWidth : '100%',
            minHeight: canvasHeight,
          }}
        >
          {periodLanes.rows.length > 0 && yearRange ? (
            <div className="absolute left-0 right-0" style={{ top: 4, height: periodsHeight }}>
              {periodLanes.rows.map(({ period, row }) => {
                const startYear = parseYear(period.startTime)
                const endYear = parseYear(period.endTime)
                if (startYear === null || endYear === null) return null
                const left = LEFT_PADDING + (startYear - yearRange.rangeStart) * displayPxPerYear
                const right = LEFT_PADDING + (endYear - yearRange.rangeStart) * displayPxPerYear
                const width = Math.max(right - left, 4)
                if (density !== 'year' && width < 40) return null
                const color = PERIOD_COLORS.find((item) => item.value === period.color) ?? PERIOD_COLORS[0]
                return (
                  <PeriodBar
                    key={period.id}
                    period={period}
                    left={left}
                    width={width}
                    hex={color.hex}
                    hexDark={color.hexDark}
                    row={row}
                    onEdit={(target) => setPeriodDialog({ period: target })}
                  />
                )
              })}
            </div>
          ) : null}

          <div
            className="absolute left-0 right-0"
            style={{ top: axisY, height: 1, background: 'var(--color-line)' }}
          />

          {hasContent ? yearTicks.map((tick, tickIndex) => (
            <div
              key={`${tick.year}-${tickIndex}`}
              style={{ position: 'absolute', left: tick.x, top: 0, bottom: 0, pointerEvents: 'none' }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: axisY - YEAR_TICK_HEIGHT,
                  width: 1,
                  height: YEAR_TICK_HEIGHT,
                  background: 'var(--color-line)',
                }}
              />
              <span
                className="absolute whitespace-nowrap text-xs text-ink-muted"
                style={{ left: 4, top: axisY - YEAR_TICK_HEIGHT - 18 }}
              >
                {tick.label}
              </span>
            </div>
          )) : null}

          {density === 'year' ? nodes.items.map((item) => (
            <StaticNode
              key={`${item.event.ref.definitionId}:${item.event.ref.entryId}`}
              event={item.event}
              x={item.x}
              y={axisY + 24 + item.lane * LANE_HEIGHT}
              width={item.width}
              onNavigate={onNavigate}
            />
          )) : null}

          {inAggregation && buckets ? (() => {
            const spanningOffset = buckets.spanning.length > 0
              ? (Math.max(...buckets.spanning.map((item) => item.lane)) + 1) * LANE_HEIGHT
              : 0
            return (
              <>
                {buckets.spanning.map((item) => (
                  <StaticNode
                    key={`${item.event.ref.definitionId}:${item.event.ref.entryId}`}
                    event={item.event}
                    x={item.x}
                    y={axisY + 24 + item.lane * LANE_HEIGHT}
                    width={item.width}
                    onNavigate={onNavigate}
                  />
                ))}
                <BucketView
                  buckets={buckets.buckets}
                  onNavigate={onNavigate}
                  axisY={axisY}
                  spanningOffset={spanningOffset}
                />
              </>
            )
          })() : null}
        </div>
      </div>

      {nodes.withoutTime.length > 0 ? (
        <div className="shrink-0 border-t border-dashed border-line bg-paper px-4 py-3 md:static fixed bottom-[calc(60px+var(--safe-bottom))] left-0 right-0 z-10">
          <p className="mb-2 text-xs text-ink-faint">时间语义无法解析</p>
          <div className="flex flex-wrap gap-2">
            {nodes.withoutTime.map((event) => (
              <button
                key={`${event.ref.definitionId}:${event.ref.entryId}`}
                onClick={() => onNavigate(event.ref)}
                className="touch-feedback flex items-center gap-1.5 px-2 py-1 text-[12px] text-ink-muted transition-colors hover:text-ink"
              >
                {event.isMajor ? (
                  <span className="h-2 w-2 shrink-0 rounded-full bg-error" />
                ) : null}
                {event.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
