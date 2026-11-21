'use client'

import { useIsDarkTheme } from '@/lib/use-theme'
import { ROUND_ITEM } from '@/lib/ui-tokens'
import { isLightColor } from '../utils'

export function PeriodBar({
  period,
  left,
  width,
  hex,
  hexDark,
  row,
  onEdit,
}: {
  period: import('@/types').Period
  left: number
  width: number
  hex: string
  hexDark: string
  row: number
  onEdit: (period: import('@/types').Period) => void
}) {
  const isDark = useIsDarkTheme()
  const fill = isDark ? hexDark : hex
  const labelInk = isLightColor(fill) ? 'text-ink-fixed' : 'text-paper-fixed'

  return (
    <button
      type="button"
      onClick={() => onEdit(period)}
      className={`absolute flex items-center ${ROUND_ITEM} text-left transition-opacity hover:opacity-90`}
      style={{
        left,
        top: row * 28,
        width,
        height: 24,
        backgroundColor: fill,
      }}
      title={period.name}
    >
      <span className={`sticky left-2 truncate px-2 text-xs font-medium leading-4 ${labelInk}`}>
        {period.name}
      </span>
    </button>
  )
}
