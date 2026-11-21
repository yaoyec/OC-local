'use client'

import { useMemo, useState } from 'react'
import {
  TIME_SEGMENTS,
  isSegmentEnabled,
  parseTimeParts,
  resolveSegmentInput,
  segmentDisplay,
  type TimeSegmentKey,
} from '@/lib/time-parts'

export interface TimePartsInputProps {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  /** 与字段名 <label htmlFor> 关联（只挂到年份那一格） */
  inputId?: string
  ariaLabel?: string
}

/**
 * 年月日时分秒六段输入。
 *
 * 每一段有一个「输入缓冲」：敲键时只更新本地文字，**填满位数才提交**（月份敲到两位、
 * 年份敲到 …），部分输入在失焦 / 回车时才提交。这样敲 `13` 不会先把 `1` 提交成 `01`，
 * 越界时也保持原值不动，不会被静默改写。
 *
 * 段间规则（左邻都填了才能填这一段、清空才截断右侧）与提交时机都在 `lib/time-parts`，
 * 由 `scripts/time-input-check.ts` 逐字模拟覆盖。
 */
export function TimePartsInput({
  value,
  onChange,
  disabled = false,
  inputId,
  ariaLabel,
}: TimePartsInputProps) {
  const parts = useMemo(() => parseTimeParts(value), [value])
  const [draft, setDraft] = useState<{ key: TimeSegmentKey; text: string; invalid: boolean } | null>(null)

  const commit = (key: TimeSegmentKey, text: string, phase: 'typing' | 'commit') => {
    const { commit: next, invalid } = resolveSegmentInput(parts, key, text, phase)
    if (next !== null && next !== value) onChange(next)
    return invalid
  }

  const handleChange = (key: TimeSegmentKey, raw: string) => {
    // 只保留数字，并限制位数（超出的保留最后几位，符合追加输入的直觉）
    const spec = TIME_SEGMENTS.find((segment) => segment.key === key)
    const digitsOnly = raw.replace(/\D/g, '')
    const text = spec !== undefined && digitsOnly.length > spec.digits
      ? digitsOnly.slice(-spec.digits)
      : digitsOnly
    const invalid = commit(key, text, 'typing')
    setDraft({ key, text, invalid })
  }

  const handleCommit = (key: TimeSegmentKey) => {
    // 失焦 / 回车：部分输入也提交；不成立的直接丢弃，显示回真实值
    if (draft !== null && draft.key === key) {
      commit(key, draft.text, 'commit')
      setDraft(null)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {TIME_SEGMENTS.map((segment, index) => {
        const editing = draft?.key === segment.key
        const display = editing ? draft.text : segmentDisplay(parts, segment.key)
        const filled = parts?.[segment.key] !== undefined
        const segmentDisabled = disabled || !isSegmentEnabled(parts, segment.key)
        return (
          <span key={segment.key} className="flex items-center gap-0.5">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={display}
              disabled={segmentDisabled}
              placeholder={segment.placeholder}
              aria-label={`${ariaLabel ?? '时间'}（${segment.label}）`}
              aria-invalid={editing && draft.invalid ? true : undefined}
              id={index === 0 ? inputId : undefined}
              onChange={(event) => handleChange(segment.key, event.target.value)}
              onBlur={() => handleCommit(segment.key)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  handleCommit(segment.key)
                }
              }}
              // 聚焦即全选：直接敲数字就是覆盖，不用先删旧值
              onFocus={(event) => event.currentTarget.select()}
              className={`${segment.width} shrink-0 border-b bg-transparent py-0.5 text-center text-sm tabular-nums transition-colors placeholder:text-ink-faint focus:outline-none disabled:opacity-50 ${
                editing && draft.invalid
                  ? 'border-danger text-danger'
                  : 'border-transparent text-ink focus:border-line-hover'
              } ${filled || display !== '' ? 'text-ink' : 'text-ink-faint'}`}
            />
            <span className="text-[11px] text-ink-faint">{segment.label}</span>
          </span>
        )
      })}
    </div>
  )
}
