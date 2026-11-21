'use client'

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  ADD_ACTION,
  FIELD_BLOCK,
  FIELD_BLOCK_LABEL,
  FIELD_BOX,
  FIELD_GRID,
  ICON_BTN,
} from '@/lib/ui-tokens'
import type { FieldDefinition, FieldValue } from '@/lib/encyclopedia/types'
import { groupFieldRows, normalizeFieldLayouts } from '@/lib/encyclopedia/layout'
import type {
  EncyclopediaFieldValues,
  EncyclopediaRelationOption,
  EncyclopediaRelationOptionsByField,
} from '../types'
import { CatalogFieldRenderer } from './CatalogFieldRenderer'

export interface CatalogFieldGridProps {
  fields: FieldDefinition[]
  values: EncyclopediaFieldValues
  onValueChange: (fieldId: string, value: FieldValue) => void
  relationOptions?: EncyclopediaRelationOption[]
  relationOptionsByField?: EncyclopediaRelationOptionsByField
  onNavigateRelation?: (id: string) => void
  onAddField?: (slotIndex: number) => void
  onRenameField?: (field: FieldDefinition) => void
  onRemoveField?: (field: FieldDefinition) => void
  onMoveField?: (field: FieldDefinition, delta: -1 | 1) => void
  disabled?: boolean
}

/**
 * Text / relation / time rows hold two fields; image rows always hold one full-width field.
 * Stale stored layout metadata is normalized away before grouping.
 */
export function CatalogFieldGrid({
  fields,
  values,
  onValueChange,
  relationOptions,
  relationOptionsByField,
  onNavigateRelation,
  onAddField,
  onRenameField,
  onRemoveField,
  onMoveField,
  disabled = false,
}: CatalogFieldGridProps) {
  const normalized = normalizeFieldLayouts(fields)
  const rows = groupFieldRows(normalized)
  const lastRow = rows.at(-1)
  const lastIsHalfTextRow = lastRow?.length === 1 && lastRow[0]?.type !== 'image'
  const addSlotIndex = normalized.length
  // Structure actions stay available while values are read-only (template surface).
  const canAdd = onAddField !== undefined
  const addInLastRow = canAdd && lastIsHalfTextRow
  const addInNewRow = canAdd && !lastIsHalfTextRow
  const canManage = onRenameField !== undefined
    || onRemoveField !== undefined
    || onMoveField !== undefined

  const addButton = (
    <button
      type="button"
      onClick={() => onAddField?.(addSlotIndex)}
      className={ADD_ACTION}
      aria-label="在空字段位添加字段"
    >
      <Plus size={12} strokeWidth={2} />
      <span>添加字段</span>
    </button>
  )

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, rowIndex) => {
        const isImageRow = row[0]?.type === 'image'
        return (
          <div
            key={`row-${rowIndex}`}
            className={`grid grid-cols-2 ${FIELD_GRID}`}
          >
            {row.map((field) => (
              <div
                key={field.id}
                className={`group/field ${FIELD_BLOCK} ${isImageRow ? 'col-span-2' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <label className={FIELD_BLOCK_LABEL} htmlFor={`field-input-${field.id}`}>{field.label}</label>
                  {canManage ? (
                    <div className="-my-1 flex shrink-0 items-center gap-0.5">
                      {onMoveField === undefined ? null : (
                        <>
                          <button
                            type="button"
                            onClick={() => onMoveField(field, -1)}
                            className={ICON_BTN}
                            aria-label={`上移字段「${field.label}」`}
                          >
                            <ArrowUp size={12} strokeWidth={2} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onMoveField(field, 1)}
                            className={ICON_BTN}
                            aria-label={`下移字段「${field.label}」`}
                          >
                            <ArrowDown size={12} strokeWidth={2} />
                          </button>
                        </>
                      )}
                      {onRenameField === undefined ? null : (
                        <button
                          type="button"
                          onClick={() => onRenameField(field)}
                          className={ICON_BTN}
                          aria-label={`重命名字段「${field.label}」`}
                        >
                          <Pencil size={12} strokeWidth={2} />
                        </button>
                      )}
                      {onRemoveField === undefined ? null : (
                        <button
                          type="button"
                          onClick={() => onRemoveField(field)}
                          className={`${ICON_BTN} hover:text-error`}
                          aria-label={`移除字段「${field.label}」`}
                        >
                          <Trash2 size={12} strokeWidth={2} />
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
                <div className={FIELD_BOX}>
                  <CatalogFieldRenderer
                    field={field}
                    value={values[field.id]}
                    onChange={(value) => onValueChange(field.id, value)}
                    relationOptions={relationOptionsByField?.[field.id] ?? relationOptions}
                    onNavigateRelation={onNavigateRelation}
                    disabled={disabled}
                    inputId={field.type === 'text' || field.type === 'time'
                      ? `field-input-${field.id}`
                      : undefined}
                  />
                </div>
              </div>
            ))}

            {addInLastRow && rowIndex === rows.length - 1 ? (
              <div className={FIELD_BLOCK}>{addButton}</div>
            ) : null}
          </div>
        )
      })}

      {addInNewRow ? (
        <div className={`grid grid-cols-2 ${FIELD_GRID}`}>
          <div className={FIELD_BLOCK}>{addButton}</div>
        </div>
      ) : null}
    </div>
  )
}
