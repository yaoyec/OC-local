'use client'

import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  BTN_PRIMARY,
  BTN_QUIET,
  CHIP,
  CHIP_ON,
  INPUT_LINE,
  PAGE_TITLE,
} from '@/lib/ui-tokens'
import {
  CATALOG_FIELD_TYPE_LABELS,
  CATALOG_TIME_ROLE_LABELS,
  type CatalogFieldDraft,
  type FieldType,
  type TimeFieldRole,
} from '../types'

export interface CatalogFieldTargetOption {
  id: string
  name: string
}

export interface CatalogFieldDialogProps {
  open: boolean
  existingLabels?: readonly string[]
  /** Catalogs a relation field may connect; empty means "no restriction". */
  targetOptions?: readonly CatalogFieldTargetOption[]
  /** 传入即为「编辑」模式：预填现有字段，标题与按钮文案随之改变 */
  editing?: {
    label: string
    type: FieldType
    temporalRole?: TimeFieldRole
    targetDefinitionIds?: readonly string[]
  } | null
  onOpenChange: (open: boolean) => void
  onSubmit: (field: CatalogFieldDraft) => void
}

const FIELD_TYPES: FieldType[] = ['text', 'image', 'relation', 'time']
const TIME_ROLES: TimeFieldRole[] = ['temporal-start', 'temporal-end']

/** Portal-backed field create/edit dialog, intentionally independent from the legacy shared FieldDialog. */
export function CatalogFieldDialog({
  open,
  existingLabels = [],
  targetOptions = [],
  editing = null,
  onOpenChange,
  onSubmit,
}: CatalogFieldDialogProps) {
  const [label, setLabel] = useState('')
  const [type, setType] = useState<FieldType>('text')
  const [temporalRole, setTemporalRole] = useState<TimeFieldRole>('temporal-start')
  const [targets, setTargets] = useState<string[]>([])
  const [error, setError] = useState('')
  const isEditing = editing !== null

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗/切换数据源时同步重置本地状态是刻意的单次同步；去掉反而会残留上一条数据
    setLabel(editing?.label ?? '')
    setType(editing?.type ?? 'text')
    setTemporalRole(editing?.temporalRole ?? 'temporal-start')
    setTargets(editing?.targetDefinitionIds === undefined ? [] : [...editing.targetDefinitionIds])
    setError('')
  }, [open, editing])

  const toggleTarget = (id: string) => {
    setTargets((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id])
  }

  const submit = () => {
    const next = label.trim()
    if (next === '') {
      setError('请输入字段名')
      return
    }
    // 编辑模式下名字没改就不该判重
    const taken = isEditing
      ? existingLabels.some((existing) => existing === next && existing !== editing.label)
      : existingLabels.includes(next)
    if (taken) {
      setError('字段名已存在')
      return
    }
    onSubmit({
      label: next,
      type,
      // 默认多值 / 时间字段单值由 createCatalogField / updateField 统一决定
      ...(type === 'time' ? { temporalRole } : {}),
      // No explicit targets means "any catalog", which is the historical behaviour.
      ...(type === 'relation' && targets.length > 0 ? { targetDefinitionIds: targets } : {}),
    })
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-5">
        <DialogHeader>
          <DialogTitle className={PAGE_TITLE}>{isEditing ? '编辑字段' : '添加字段'}</DialogTitle>
        </DialogHeader>

        <input
          autoFocus
          type="text"
          value={label}
          onChange={(event) => {
            setLabel(event.target.value)
            setError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
          placeholder="字段名"
          className={INPUT_LINE}
        />

        <div className="flex flex-wrap gap-1.5">
          {FIELD_TYPES.map((fieldType) => (
            <button
              key={fieldType}
              type="button"
              onClick={() => setType(fieldType)}
              className={type === fieldType ? CHIP_ON : `${CHIP} transition-colors hover:text-ink`}
            >
              {type === fieldType ? <Check size={11} strokeWidth={2} /> : null}
              {CATALOG_FIELD_TYPE_LABELS[fieldType]}
            </button>
          ))}
        </div>

        {type === 'relation' ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-ink-faint">可关联的分类（不选则全部）</span>
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
              {targetOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => toggleTarget(option.id)}
                  className={targets.includes(option.id)
                    ? CHIP_ON
                    : `${CHIP} transition-colors hover:text-ink`}
                >
                  {targets.includes(option.id) ? <Check size={11} strokeWidth={2} /> : null}
                  {option.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {type === 'time' ? (
          <div className="flex flex-wrap gap-1.5">
            {TIME_ROLES.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setTemporalRole(role)}
                className={temporalRole === role ? CHIP_ON : `${CHIP} transition-colors hover:text-ink`}
              >
                {temporalRole === role ? <Check size={11} strokeWidth={2} /> : null}
                {CATALOG_TIME_ROLE_LABELS[role]}
              </button>
            ))}
          </div>
        ) : null}

        {error !== '' ? <p className="text-[11px] text-error">{error}</p> : null}

        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => onOpenChange(false)} className={BTN_QUIET}>
            取消
          </button>
          <button type="button" onClick={submit} className={BTN_PRIMARY}>
            {isEditing ? '保存' : '添加'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
