import { LANE_GAP, MAX_CARD_WIDTH, MAX_LANES, MIN_CARD_WIDTH, minBarWidth } from './constants'
import type { ComputedEvent, TimelineEvent } from './types'
import { timeToYearValue } from '@/lib/time-parts'

export type TimelineDensity = 'year' | 'decade' | 'half-century' | 'century'

export interface TimeBucket {
  label: string
  startYear: number
  endYear: number
  events: TimelineEvent[]
  x: number
  width: number
}

export function computeDensity(pxPerYear: number): TimelineDensity {
  if (pxPerYear >= 40) return 'year'
  if (pxPerYear >= 20) return 'decade'
  if (pxPerYear >= 10) return 'half-century'
  return 'century'
}

export function timelineAnchorTime(event: TimelineEvent): string {
  return event.startTime ?? event.endTime ?? ''
}

export function compareTimelineEventRef(left: TimelineEvent, right: TimelineEvent): number {
  if (left.ref.definitionId < right.ref.definitionId) return -1
  if (left.ref.definitionId > right.ref.definitionId) return 1
  if (left.ref.entryId < right.ref.entryId) return -1
  if (left.ref.entryId > right.ref.entryId) return 1
  return 0
}

/**
 * 时间线上用来定位的「年值」：能识别到月/日/时/分/秒（见 `lib/time-parts`）。
 * 只认年份的调用方仍可用整数部分；`parseYear` 保留给旧逻辑。
 */
export function parseTimelineValue(time: string): number | null {
  return timeToYearValue(time)
}

export function parseYear(time: string): number | null {
  if (!time) return null
  const match = /^-?\d+/.exec(time)
  return match ? parseInt(match[0], 10) : null
}

/**
 * 底色够不够浅 —— 决定「固定底色」色块上的文字该用固定墨色还是固定纸色。
 * 用 WCAG 相对亮度，阈值 0.179 是「黑字对比度高于白字」的分界点。
 */
export function isLightColor(hex: string): boolean {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return true
  const value = parseInt(match[1], 16)
  const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((raw) => {
    const c = raw / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  return luminance > 0.179
}

export function buildBuckets(
  timedEvents: TimelineEvent[],
  density: TimelineDensity,
  rangeStart: number,
  totalYears: number,
  pxPerYear: number,
  leftPadding: number,
): BucketResult {
  const bucketSize = density === 'decade' ? 10 : density === 'half-century' ? 50 : 100

  // Split: spanning (crosses bucket boundary) vs bucket-fitting
  const spanningEvents: TimelineEvent[] = []
  const bucketEvents: TimelineEvent[] = []

  for (const e of timedEvents) {
    const anchorTime = timelineAnchorTime(e)
    const y = parseYear(anchorTime)
    if (y === null) continue
    const ey = parseYear(e.endTime ?? anchorTime) ?? y
    if (Math.floor(y / bucketSize) !== Math.floor(ey / bucketSize)) {
      spanningEvents.push(e)
    } else {
      bucketEvents.push(e)
    }
  }

  // Compute spanning event positions + lane assignment
  const spanning = spanningEvents
    .map((e) => {
      const anchorTime = timelineAnchorTime(e)
      const y = parseYear(anchorTime) ?? 0
      const ey = parseYear(e.endTime ?? anchorTime) ?? y
      const x = leftPadding + (y - rangeStart) * pxPerYear
      const endX = leftPadding + (ey - rangeStart) * pxPerYear
      return { event: e, x, width: Math.max(endX - x, 8), lane: 0 }
    })
    .sort((a, b) => a.x - b.x || compareTimelineEventRef(a.event, b.event))

  const laneEnds: number[] = []
  for (const item of spanning) {
    let lane = 0
    for (; lane < 8; lane++) {
      if (!(lane in laneEnds) || laneEnds[lane] <= item.x) {
        laneEnds[lane] = item.x + item.width
        break
      }
    }
    if (lane >= 8) laneEnds.push(item.x + item.width)
    item.lane = lane
  }

  // Build buckets from non-spanning events only
  const bucketStart =
    Math.trunc(rangeStart / bucketSize) * bucketSize

  const bucketEnd = rangeStart + totalYears
  const bucketCount =
    Math.ceil((bucketEnd - bucketStart) / bucketSize)

  const buckets: TimeBucket[] = []

  for (let i = 0; i < bucketCount; i++) {
    const startYear = bucketStart + i * bucketSize
    const endYear = startYear + bucketSize - 1

    const events = bucketEvents
      .filter((e) => {
        const anchorTime = timelineAnchorTime(e)
        const y = parseYear(anchorTime)
        if (y === null) return false
        const eventEndYear = parseYear(e.endTime ?? anchorTime) ?? y
        return eventEndYear >= startYear && y <= endYear
      })
      .sort((a, b) => {
        const aTime = timelineAnchorTime(a)
        const bTime = timelineAnchorTime(b)
        const aY = parseYear(aTime) ?? 0
        const bY = parseYear(bTime) ?? 0
        if (aY !== bY) return aY - bY
        return aTime.localeCompare(bTime) || compareTimelineEventRef(a, b)
      })

    if (events.length === 0) continue

    buckets.push({
      label:
        density === 'century'
          ? `${startYear}年 - ${endYear}年`
          : `${startYear} - ${endYear}`,
      startYear,
      endYear,
      events,
      x: leftPadding + (startYear - rangeStart) * pxPerYear,
      width: bucketSize * pxPerYear,
    })
  }

  return { buckets, spanning }
}

export interface SpanningEvent {
  event: TimelineEvent
  x: number
  width: number
  lane: number
}

export interface BucketResult {
  buckets: TimeBucket[]
  spanning: SpanningEvent[]
}

export interface YearTick {
  /** 整数年（刻度永远是整数，事件定位才用带小数的年） */
  year: number
  /** 实际显示的刻度文字（年 / 月） */
  label: string
  x: number
}

/** 相邻刻度标签之间至少要留的像素，保证文字不重叠 */
const MIN_TICK_GAP = 56

/** 选一个让「步长 × 每年像素 ≥ 最小间距」的年步长，避免标签互相压住。 */
function chooseYearStep(pxPerYear: number): number {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000]
  for (const step of steps) {
    if (step * pxPerYear >= MIN_TICK_GAP) return step
  }
  return steps[steps.length - 1] ?? 10000
}

function yearLabel(year: number): string {
  const value = Math.round(year)
  return value > 0 ? `${value}年` : `前${Math.abs(value)}年`
}

/**
 * 生成时间轴刻度。
 *
 * 两条硬规则，保证任何缩放级别下文字都不重叠：
 * 1. **年刻度步长自适应**：取最小的 `step` 使 `step × pxPerYear ≥ MIN_TICK_GAP`；
 *    早先固定每年一个刻度，默认缩放下每年只有约 40px，而「2026年」标签本身约 44px，
 *    于是必然糊成一片。
 * 2. **月刻度只在够宽时出现**：一个月至少占 `MIN_TICK_GAP` 像素才画，
 *    早先按「每年 ≥ 240px」判断，等于每月 20px，月份标签仍然互相压住。
 *
 * 刻度年份一律取整：事件定位用带小数的年，但刻度是给人读的，不能出现 `2025.168年`。
 */
export function buildYearTicks(
  density: TimelineDensity,
  rangeStart: number,
  totalYears: number,
  pxPerYear: number,
  leftPadding: number,
): YearTick[] {
  const ticks: YearTick[] = []
  const startYear = Math.floor(rangeStart)
  const endYear = Math.ceil(rangeStart + totalYears)
  const toX = (year: number): number => leftPadding + (year - rangeStart) * pxPerYear

  const monthPx = pxPerYear / 12
  // 月刻度优先：够宽时按「年 + 月」两级画（1 月由年刻度代表）
  if (monthPx >= MIN_TICK_GAP) {
    const monthStep = monthPx >= MIN_TICK_GAP * 3 ? 1 : 3
    for (let year = startYear; year <= endYear; year++) {
      ticks.push({ year, label: yearLabel(year), x: toX(year) })
      for (let month = 1 + monthStep; month <= 12; month += monthStep) {
        ticks.push({ year, label: `${month}月`, x: toX(year + (month - 1) / 12) })
      }
    }
    return ticks
  }

  // 年刻度：步长随缩放自适应
  const step = Math.max(chooseYearStep(pxPerYear), density === 'year' ? 1 : density === 'decade' ? 10 : density === 'half-century' ? 50 : 100)
  const first = Math.floor(startYear / step) * step
  for (let year = first; year <= endYear; year += step) {
    ticks.push({ year, label: yearLabel(year), x: toX(year) })
  }
  return ticks
}

/**
 * 一张卡片该占多宽（像素）。
 *
 * 布局与渲染**必须用同一个值**：早先布局按「1 年」算宽，渲染却把宽度留空（按标题撑开），
 * 于是长标题会压到同泳道的下一张卡上。现在两者都从这里取。
 *
 * - 范围事件（起止都有）：宽度 = 时长 × 每年像素，且不小于 `minBarWidth`（否则看不出长度）
 * - 点事件：按标题长度估算，夹在 `MIN_CARD_WIDTH`..`MAX_CARD_WIDTH`，并按 8px 取整
 */
export function eventCardWidth(event: TimelineEvent, pxPerYear: number): number {
  const isRange = event.startTime !== undefined && event.endTime !== undefined
  if (isRange) {
    const start = parseTimelineValue(event.startTime ?? '')
    const end = parseTimelineValue(event.endTime ?? '')
    if (start !== null && end !== null && end > start) {
      return Math.max(Math.round((end - start) * pxPerYear), minBarWidth)
    }
    return minBarWidth
  }
  const estimated = 24 + [...event.title].length * 13
  // 先夹取再取整，最后再夹一次：保证结果一定落在 [MIN, MAX] 且是 8 的倍数
  const clamped = Math.min(MAX_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, estimated))
  const snapped = Math.round(clamped / 8) * 8
  return Math.min(MAX_CARD_WIDTH, Math.max(MIN_CARD_WIDTH, snapped))
}

/**
 * 泳道分配：从上往下找第一条放得下的。
 *
 * 判定只看像素 ——「上一条的右边界 + 间隙 ≤ 本卡片的左边界」。
 * 早先还额外要求「年份差 ≥ 4」，那是个与缩放无关的魔法数：放大后白白空出几屏，
 * 缩小后该挤还是挤。放不进 `MAX_LANES` 条泳道时，退回「最早空出来的那条」，
 * 保证高度有界，不会无限往下堆。
 */
export function assignLanes(sortedByX: ComputedEvent[]): ComputedEvent[] {
  const laneEnds: number[] = []
  return sortedByX.map((item) => {
    const start = item.x
    const end = item.x + item.width
    for (let lane = 0; lane < Math.min(laneEnds.length + 1, MAX_LANES); lane++) {
      if (lane === laneEnds.length || (laneEnds[lane] ?? -Infinity) + LANE_GAP <= start) {
        laneEnds[lane] = end
        return { ...item, lane }
      }
    }
    // 都放不下：塞进最早空出来的那条（有界，不往下堆）
    let best = 0
    for (let lane = 1; lane < laneEnds.length; lane++) {
      if ((laneEnds[lane] ?? -Infinity) < (laneEnds[best] ?? -Infinity)) best = lane
    }
    laneEnds[best] = Math.max(laneEnds[best] ?? -Infinity, end)
    return { ...item, lane: best }
  })
}



