'use client'

import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useEncyclopediaProjectionSnapshot } from '@/lib/encyclopedia'
import { useCreateEntryRelationPair } from '@/lib/encyclopedia/hooks/useEncyclopediaSchema'
import type { FieldDefinition } from '@/lib/encyclopedia/types'
import {
  effectiveRelationFieldSelection,
  relationConnectCandidates,
  sameNameRelationField,
  toggleRelationFieldSelection,
} from '../services'
import { BTN_PRIMARY, BTN_QUIET, CHIP, CHIP_ON, PAGE_TITLE } from '@/lib/ui-tokens'
import { toast } from 'sonner'

export interface RelationConnectDialogProps {
  /** Source and target entry ids captured from the graph drag. */
  connection: { sourceEntryId: string; targetEntryId: string }
  onClose: () => void
}

/**
 * 手动连线只允许**从源分类模板里已设定的关系字段中选**（可多选）。
 *
 * 不在弹窗里新建关系字段：字段属于分类模板，应该在模板编辑器里定义，
 * 拖一根线就悄悄改掉分类结构是不合适的。
 */
export function RelationConnectDialog({ connection, onClose }: RelationConnectDialogProps) {
  const projection = useEncyclopediaProjectionSnapshot()
  const createRelationPair = useCreateEntryRelationPair()
  /** 用户还没动过时默认选中第一个候选，按钮不会因为「没选」而点不动 */
  const [touched, setTouched] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const schema = projection.data?.schema
  const source = projection.data?.entryById.get(connection.sourceEntryId)
  const target = projection.data?.entryById.get(connection.targetEntryId)
  const sourceDefinitionId = source?.definition.id
  const targetDefinitionId = target?.definition.id
  /** 标题直接并列两个对象：不必再写一行重复的副标题 */
  const autoLabel = `${source?.title || '未命名条目'} · ${target?.title || '未命名条目'}`

  const candidates = useMemo<FieldDefinition[]>(() => {
    if (schema === undefined || sourceDefinitionId === undefined || targetDefinitionId === undefined) {
      return []
    }
    return relationConnectCandidates(schema, sourceDefinitionId, targetDefinitionId)
  }, [schema, sourceDefinitionId, targetDefinitionId])

  const alreadyConnected = useMemo(() => {
    const ids = new Set<string>()
    if (projection.data === undefined) return ids
    for (const relation of projection.data.relations) {
      if (relation.deleted) continue
      if (relation.sourceEntryId !== connection.sourceEntryId) continue
      if (relation.targetEntryId !== connection.targetEntryId) continue
      ids.add(relation.fieldDefinitionId)
    }
    return ids
  }, [connection, projection.data])

  const available = useMemo(
    () => candidates.filter((field) => !alreadyConnected.has(field.id)),
    [alreadyConnected, candidates],
  )

  /**
   * 实际选中的关系字段（可多选）。
   * 规则在 `effectiveRelationFieldSelection` 里，由 `relation-graph-check` 覆盖。
   */
  const selectedFieldIds = effectiveRelationFieldSelection(
    touched,
    picked,
    available.map((field) => field.id),
  )

  const toggleField = (fieldId: string) => {
    // 第一次点击时，把「默认选中的第一个」算进当前选择，否则会与界面显示不一致
    const base = effectiveRelationFieldSelection(touched, picked, available.map((field) => field.id))
    setTouched(true)
    setPicked(toggleRelationFieldSelection(base, fieldId))
  }

  const close = () => {
    if (busy) return
    onClose()
  }

  /**
   * 选中的每个关系字段各建一条关系。
   *
   * 随后按「对方分类里有没有同名关系字段」决定要不要同时写入对方：
   * - 对方**没有**同名字段 → 只在 A 的 a 中加入 B，不动 B；
   * - 对方**有**同名字段（且允许关联 A 的分类）→ 在双方的 a 中各自加入对方。
   */
  const confirm = async () => {
    if (selectedFieldIds.length === 0) return
    setBusy(true)
    try {
      for (const [index, fieldId] of selectedFieldIds.entries()) {
        const field = available.find((item) => item.id === fieldId)
        const reciprocal = field === undefined || schema === undefined
          ? undefined
          : sameNameRelationField(
              schema,
              field,
              targetDefinitionId,
              sourceDefinitionId,
            )

        await createRelationPair.mutateAsync({
          source: {
            sourceEntryId: connection.sourceEntryId,
            targetEntryId: connection.targetEntryId,
            fieldDefinitionId: fieldId,
            order: index,
          },
          ...(reciprocal === undefined
            ? {}
            : {
                reciprocal: {
                  sourceEntryId: connection.targetEntryId,
                  targetEntryId: connection.sourceEntryId,
                  fieldDefinitionId: reciprocal.id,
                  order: index,
                },
              }),
        })
      }
      onClose()
    } catch (error) {
      console.error('[RelationConnectDialog] create relation failed:', error)
      toast.error('创建连线失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent className="max-w-sm p-5">
        <DialogHeader>
          <DialogTitle className={`${PAGE_TITLE} truncate`}>{autoLabel}</DialogTitle>
        </DialogHeader>

        {available.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {available.map((field) => {
              const selected = selectedFieldIds.includes(field.id)
              return (
                <button
                  key={field.id}
                  type="button"
                  onClick={() => toggleField(field.id)}
                  aria-pressed={selected}
                  className={selected ? CHIP_ON : `${CHIP} transition-colors hover:text-ink`}
                >
                  {selected ? <Check size={11} strokeWidth={2} /> : null}
                  {field.label}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="text-[12px] text-ink-muted">
            {candidates.length === 0
              ? '没有可用的关系字段，请先在模板里添加'
              : '这两个条目已经连过了'}
          </p>
        )}

        <div className="flex justify-end gap-3">
          <button type="button" onClick={close} disabled={busy} className={BTN_QUIET}>
            取消
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy || selectedFieldIds.length === 0}
            className={BTN_PRIMARY}
          >
            连接
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
