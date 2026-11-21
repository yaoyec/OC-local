'use client'

import { memo } from 'react'
import { ChevronRight } from 'lucide-react'
import { minBarWidth } from '../constants'
import type { EntryRef } from '@/lib/encyclopedia/types'
import type { TimelineEvent } from '../types'

/**
 * 时间线上的一个事件卡片。
 *
 * 两种形态，一眼要能分开：
 * - **点事件**（只有开始时间）：普通卡片，宽度由布局统一给定；
 * - **范围事件**（起止都有）：横条，左端实心圆点 = 开始、右端箭头 = 结束，
 *   宽度 = 时长，最小 `minBarWidth`。早先两者只差一点底色，根本看不出区别。
 *
 * 宽度一律由外部传入（`eventCardWidth` 的结果），不再「宽度留空按内容撑开」——
 * 那样长标题会压到同泳道的下一张卡上。
 */
export const StaticNode = memo(function StaticNode({
  event,
  x,
  y,
  width,
  onNavigate,
}: {
  event: TimelineEvent
  x: number
  y: number
  width: number
  onNavigate: (ref: EntryRef) => void
}) {
  const isRange = event.startTime !== undefined && event.endTime !== undefined
  const title = [
    event.title,
    event.location,
    event.definitionName,
  ].filter((value): value is string => value !== undefined && value !== '').join(' · ')
  const rangeLabel = isRange ? ` · ${event.startTime} → ${event.endTime}` : ''
  const widthPx = isRange ? Math.max(width, minBarWidth) : width
  /**
   * 只有窄卡片才用 `touch-feedback`（按下 `scale(0.96)`）。
   *
   * 那是**以卡片中心为原点**的缩放：跨度很长时卡片能有几万像素宽，放大 4% 会让它的
   * 左边缘瞬间退到鼠标右侧，`mouseup` 就落在卡片外，浏览器于是不生成 `click` ——
   * 表现就是「点一下只闪了闪，没反应」。宽卡片改用悬停/按下底色，点击永远能成立。
   */
  const usesScaleFeedback = widthPx <= 320

  return (
    <button
      type="button"
      className={`absolute flex items-center gap-1.5 overflow-hidden rounded-item border border-line bg-paper-card px-2 text-sm text-ink transition-colors hover:border-line-hover ${
        usesScaleFeedback ? 'touch-feedback' : 'hover:bg-[var(--oc-hover)] active:bg-[var(--oc-hover)]'
      } ${isRange ? 'h-7 bg-[var(--oc-hover)]' : 'h-8'}`}
      style={{ left: x, top: y, width: widthPx }}
      title={`${title}${rangeLabel}`}
      onClick={() => onNavigate(event.ref)}
    >
      {isRange ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-muted" aria-hidden />
      ) : event.isMajor ? (
        <span className="h-2 w-2 shrink-0 rounded-full bg-error" aria-hidden />
      ) : null}

      <span className="min-w-0 flex-1 truncate text-left">{event.title}</span>

      {isRange ? (
        <ChevronRight size={11} strokeWidth={2} className="shrink-0 text-ink-faint" aria-hidden />
      ) : null}
    </button>
  )
})
