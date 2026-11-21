'use client'

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { BTN_PRIMARY, BTN_QUIET, INPUT_LINE, PAGE_TITLE } from '@/lib/ui-tokens'
import { useEffect, useState } from 'react'

export interface CatalogNameDialogProps {
  open: boolean
  title: string
  initialValue?: string
  confirmLabel?: string
  existingNames?: readonly string[]
  onOpenChange: (open: boolean) => void
  onSubmit: (name: string) => void
}

/** Portal-backed name dialog shared by section add/rename and template rename flows. */
export function CatalogNameDialog({
  open,
  title,
  initialValue = '',
  confirmLabel = '完成',
  existingNames = [],
  onOpenChange,
  onSubmit,
}: CatalogNameDialogProps) {
  const [name, setName] = useState(initialValue)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗/切换数据源时同步重置本地状态是刻意的单次同步；去掉反而会残留上一条数据
    setName(initialValue)
    setError('')
  }, [initialValue, open])

  const submit = () => {
    const next = name.trim()
    if (next === '') {
      setError('请输入名称')
      return
    }
    if (existingNames.some((candidate) => candidate === next && candidate !== initialValue)) {
      setError('名称已存在')
      return
    }
    onSubmit(next)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xs p-5">
        <DialogHeader>
          <DialogTitle className={PAGE_TITLE}>{title}</DialogTitle>
        </DialogHeader>
        <input
          autoFocus
          type="text"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
          className={INPUT_LINE}
          aria-label="名称"
        />
        {error !== '' ? <p className="text-[11px] text-error">{error}</p> : null}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => onOpenChange(false)} className={BTN_QUIET}>
            取消
          </button>
          <button type="button" onClick={submit} className={BTN_PRIMARY}>
            {confirmLabel}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
