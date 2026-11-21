'use client'

import { useMemo } from 'react'
import { useIsDarkTheme } from '@/lib/use-theme'
import { ROUND_ITEM } from '@/lib/ui-tokens'
import { PERIOD_COLORS, type Period } from '@/types'
import { isLightColor, parseYear } from '@/features/timeline/utils'

/**
 * 世界名旁边的「时期分布」：**分段胶囊 + 两端年份**。
 *
 * 为什么不是一条连续色带：只有一个时期时连续色带就是一根等宽纯色条，像加载进度条，
 * 也看不出它代表哪几年。改成「一端年份 · 若干胶囊 · 一端年份」之后，即使只有一段，
 * 看上去也是「2000 ─ 漫漫长路 ─ 2099」这种有意义的标签。
 *
 * 每条胶囊：宽度按时长占比（flex-grow），最小 16px；加 1px 描边，浅色时期在白底上也看得见。
 */
export function PeriodStrip({
  periods,
  onOpen,
}: {
  periods: readonly Period[]
  onOpen: () => void
}) {
  const isDark = useIsDarkTheme()

  const data = useMemo(() => {
    const usable = periods
      .filter((period) => period.deleted !== true)
      .map((period) => ({
        period,
        start: parseYear(period.startTime),
        end: parseYear(period.endTime),
      }))
      .filter((item): item is { period: Period; start: number; end: number } =>
        item.start !== null && item.end !== null && item.end >= item.start)
    if (usable.length === 0) return null

    const min = Math.min(...usable.map((item) => item.start))
    const max = Math.max(...usable.map((item) => item.end))
    const total = usable.reduce((sum, item) => sum + Math.max(item.end - item.start, 1), 0)
    const segments = usable
      .slice()
      .sort((left, right) => left.start - right.start)
      .map(({ period, start, end }) => {
        const color = PERIOD_COLORS.find((item) => item.value === period.color) ?? PERIOD_COLORS[0]
        const fill = isDark ? color.hexDark : color.hex
        const duration = Math.max(end - start, 1)
        return {
          id: period.id,
          name: period.name,
          duration,
          color: fill,
          // 占比太小就只留颜色不写字：胶囊里露出「第」这种半个字比不写更难看
          showLabel: duration / total >= 0.28,
          // 浅底配深字、深底配浅字：颜色是用户选的，不能假设一定够深
          labelClass: isLightColor(fill) ? 'text-ink-fixed' : 'text-paper-fixed',
          title: `${period.name} ${period.startTime}–${period.endTime}`,
        }
      })
    return { min, max, segments }
  }, [periods, isDark])

  if (data === null) return null

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="查看时间线"
      title={data.segments.map((segment) => segment.title).join('\n')}
      className="group flex w-40 shrink-0 items-center gap-1.5 transition-opacity hover:opacity-90 sm:w-56"
    >
      <span className="shrink-0 text-[10px] tabular-nums leading-none text-ink-faint">{data.min}</span>
      <span className="flex h-4 min-w-0 flex-1 items-stretch gap-[3px] overflow-hidden">
        {data.segments.map((segment) => (
          <span
            key={segment.id}
            className={`flex min-w-4 shrink items-center overflow-hidden border border-line px-1 ${ROUND_ITEM}`}
            style={{ flexGrow: segment.duration, flexBasis: 0, backgroundColor: segment.color }}
            title={segment.title}
          >
            {segment.showLabel ? (
              <span className={`max-sm:hidden truncate text-[10px] leading-none ${segment.labelClass}`}>
                {segment.name}
              </span>
            ) : null}
          </span>
        ))}
      </span>
      <span className="shrink-0 text-[10px] tabular-nums leading-none text-ink-faint">{data.max}</span>
    </button>
  )
}
