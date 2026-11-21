'use client'

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  BTN_DANGER,
  BTN_PRIMARY,
  BTN_QUIET,
  INPUT_LINE,
  PAGE_TITLE,
} from '@/lib/ui-tokens'
import { normalizeYearInput, validatePeriodDraft } from '@/features/periods/validate'
import { PERIOD_COLORS, type Period } from '@/types'

export interface PeriodDraft {
  name: string
  startTime: string
  endTime: string
  color: string
}

export interface PeriodEditorDialogProps {
  open: boolean
  /** 传入即为编辑，`null` 为新建 */
  period: Period | null
  onOpenChange: (open: boolean) => void
  onSubmit: (draft: PeriodDraft) => void
  onDelete?: () => void
}

const DEFAULT_COLOR: string = PERIOD_COLORS[4]?.value ?? PERIOD_COLORS[0]!.value

/** 时期（时间轴上方彩色条）的新建 / 编辑弹窗。 */
export function PeriodEditorDialog({
  open,
  period,
  onOpenChange,
  onSubmit,
  onDelete,
}: PeriodEditorDialogProps) {
  const [name, setName] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [color, setColor] = useState<string>(DEFAULT_COLOR)
  const [error, setError] = useState('')
  const isEditing = period !== null

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗/切换数据源时同步重置本地状态是刻意的单次同步
    setName(period?.name ?? '')
    setStartTime(period?.startTime ?? '')
    setEndTime(period?.endTime ?? '')
    setColor(period?.color ?? DEFAULT_COLOR)
    setError('')
  }, [open, period])

  const submit = () => {
    const validation = validatePeriodDraft({ name, startTime, endTime })
    if (!validation.ok) {
      setError(validation.error)
      return
    }
    onSubmit({ ...validation.value, color })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-5">
        <DialogHeader>
          <DialogTitle className={PAGE_TITLE}>{isEditing ? '编辑时期' : '添加时期'}</DialogTitle>
        </DialogHeader>

        <input
          autoFocus
          type="text"
          value={name}
          onChange={(event) => { setName(event.target.value); setError('') }}
          onKeyDown={(event) => { if (event.key === 'Enter') submit() }}
          placeholder="时期名称"
          className={INPUT_LINE}
        />

        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={startTime}
            onChange={(event) => { setStartTime(normalizeYearInput(event.target.value)); setError('') }}
            placeholder="开始年"
            aria-label="开始年"
            className={`${INPUT_LINE} w-20`}
          />
          <span className="text-sm text-ink-faint">—</span>
          <input
            type="text"
            inputMode="numeric"
            value={endTime}
            onChange={(event) => { setEndTime(normalizeYearInput(event.target.value)); setError('') }}
            placeholder="结束年"
            aria-label="结束年"
            className={`${INPUT_LINE} w-20`}
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PERIOD_COLORS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setColor(option.value)}
              aria-label={option.label}
              title={option.label}
              className="flex h-6 w-6 items-center justify-center rounded-full border border-line"
              style={{ backgroundColor: option.hex }}
            >
              {color === option.value ? <Check size={11} strokeWidth={3} className="text-ink-fixed" /> : null}
            </button>
          ))}
        </div>

        {error !== '' ? <p className="text-[11px] text-error">{error}</p> : null}

        <DialogFooter>
          <div className="flex w-full items-center justify-between gap-3">
            {isEditing && onDelete !== undefined ? (
              <button type="button" onClick={onDelete} className={BTN_DANGER}>
                删除
              </button>
            ) : <span />}
            <div className="flex gap-3">
              <button type="button" onClick={() => onOpenChange(false)} className={BTN_QUIET}>
                取消
              </button>
              <button type="button" onClick={submit} className={BTN_PRIMARY}>
                {isEditing ? '保存' : '添加'}
              </button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
