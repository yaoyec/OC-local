'use client'

import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  ADD_ACTION,
  FIELD_BLOCK,
  FIELD_BLOCK_INPUT,
  FIELD_BLOCK_LABEL,
  FIELD_BOX,
  ICON_BTN,
} from '@/lib/ui-tokens'
import type { BaseFieldKey, FieldDefinition, FieldValue } from '@/lib/encyclopedia/types'
import { resolveBaseFields, type ResolvedBaseField } from '../base-fields'
import { orderedCatalogFields, orderedCatalogSections } from '../catalog-utils'
import type {
  CatalogTemplateModel,
  EncyclopediaBaseValues,
  EncyclopediaFieldValues,
  EncyclopediaRelationOption,
  EncyclopediaRelationOptionsByField,
} from '../types'
import { CatalogFieldGrid } from './CatalogFieldGrid'
import { CatalogSectionBlock } from './CatalogSectionBlock'

export interface CatalogBaseInformationProps {
  value: EncyclopediaBaseValues
  onChange: (value: EncyclopediaBaseValues) => void
}

/** Optional structure-editing callbacks. The entry form passes none; the template surface passes all. */
export interface CatalogStructureEditing {
  onAddSection: () => void
  onRenameSection: (sectionId: string, title: string) => void
  onRemoveSection: (sectionId: string) => void
  onMoveSection: (sectionId: string, delta: -1 | 1) => void
  onAddField: (sectionId: string, slotIndex: number) => void
  onRenameField: (field: FieldDefinition) => void
  onRemoveField: (field: FieldDefinition) => void
  onMoveField: (sectionId: string, fieldId: string, delta: -1 | 1) => void
}

export interface CatalogEditorProps {
  model: CatalogTemplateModel
  baseInformation: EncyclopediaBaseValues
  values: EncyclopediaFieldValues
  onBaseInformationChange: (value: EncyclopediaBaseValues) => void
  onValueChange: (fieldId: string, value: FieldValue) => void
  relationOptions?: EncyclopediaRelationOption[]
  relationOptionsByField?: EncyclopediaRelationOptionsByField
  onNavigateRelation?: (id: string) => void
  /** Renders values read-only; used by the template surface. */
  readOnly?: boolean
  structure?: CatalogStructureEditing
  className?: string
}

/**
 * Intrinsic rows (title/aliases/header) rendered **inside** the first section, so a catalog never
 * shows a second base block. Callers own the surrounding section chrome.
 */
export function CatalogBaseInformation({
  value,
  onChange,
  fields,
  readOnly = false,
}: CatalogBaseInformationProps & { fields?: ResolvedBaseField[]; readOnly?: boolean }) {
  const rows = fields ?? resolveBaseFields({})
  if (rows.length === 0) return null
  return (
    <div className="grid grid-cols-2 gap-3">
      {rows.map((field) => (
        <div
          key={field.key}
          className={`${FIELD_BLOCK} ${field.key === 'header' ? 'col-span-2' : ''}`}
        >
          <label className={FIELD_BLOCK_LABEL} htmlFor={`base-field-${field.key}`}>{field.label}</label>
          <div className={FIELD_BOX}>
            <input
              id={`base-field-${field.key}`}
              type="text"
              value={baseFieldValue(value, field.key)}
              onChange={(event) => onChange(setBaseFieldValue(value, field.key, event.target.value))}
              placeholder={BASE_FIELD_PLACEHOLDERS[field.key]}
              className={FIELD_BLOCK_INPUT}
              disabled={readOnly}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

function baseFieldValue(value: EncyclopediaBaseValues, key: BaseFieldKey): string {
  if (key === 'title') return value.title
  if (key === 'aliases') return value.aliases.join('、')
  return value.header ?? ''
}

const BASE_FIELD_PLACEHOLDERS: Record<BaseFieldKey, string> = {
  title: '输入名称…',
  aliases: '输入别名，用、分隔…',
  header: '输入头图地址…',
}

function setBaseFieldValue(
  value: EncyclopediaBaseValues,
  key: BaseFieldKey,
  raw: string,
): EncyclopediaBaseValues {
  if (key === 'title') return { ...value, title: raw }
  if (key === 'aliases') {
    return {
      ...value,
      aliases: raw
        .split(/[、,，]/)
        .map((alias) => alias.trim())
        .filter(Boolean),
    }
  }
  return { ...value, header: raw || undefined }
}

/**
 * Shared catalog surface used by both the entry form and the template editor, so their layout
 * (section headings, two-slot text rows, full-width image rows) is identical by construction.
 */
export function CatalogEditor({
  model,
  baseInformation,
  values,
  onBaseInformationChange,
  onValueChange,
  relationOptions,
  relationOptionsByField,
  onNavigateRelation,
  readOnly = false,
  structure,
  className = '',
}: CatalogEditorProps) {
  const sections = orderedCatalogSections(model.definition)
  const baseFields = resolveBaseFields(model.definition)
  const baseRows = (
    <CatalogBaseInformation
      value={baseInformation}
      onChange={onBaseInformationChange}
      fields={baseFields}
      readOnly={readOnly}
    />
  )

  return (
    <div className={`flex flex-col gap-8 ${className}`}>
      {sections.length === 0 ? baseRows : null}
      {sections.map((section, index) => {
        const fields = orderedCatalogFields(model.fields, section.id)
        const sectionAction = structure === undefined ? undefined : (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => structure.onMoveSection(section.id, -1)}
              disabled={index === 0}
              className={ICON_BTN}
              aria-label={`上移小节「${section.title}」`}
            >
              <ArrowUp size={12} strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => structure.onMoveSection(section.id, 1)}
              disabled={index === sections.length - 1}
              className={ICON_BTN}
              aria-label={`下移小节「${section.title}」`}
            >
              <ArrowDown size={12} strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => structure.onRenameSection(section.id, section.title)}
              className={ICON_BTN}
              aria-label={`重命名小节「${section.title}」`}
            >
              <Pencil size={12} strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => structure.onRemoveSection(section.id)}
              className={`${ICON_BTN} hover:text-error`}
              aria-label={`删除小节「${section.title}」`}
            >
              <Trash2 size={12} strokeWidth={2} />
            </button>
          </div>
        )

        return (
          <CatalogSectionBlock key={section.id} title={section.title} action={sectionAction}>
            {index === 0 ? baseRows : null}
            {fields.length > 0 || structure !== undefined ? (
              <CatalogFieldGrid
                fields={fields}
                values={values}
                onValueChange={onValueChange}
                relationOptions={relationOptions}
                relationOptionsByField={relationOptionsByField}
                onNavigateRelation={onNavigateRelation}
                disabled={readOnly}
                onAddField={structure === undefined
                  ? undefined
                  : (slotIndex) => structure.onAddField(section.id, slotIndex)}
                onRenameField={structure?.onRenameField}
                onRemoveField={structure?.onRemoveField}
                onMoveField={structure === undefined
                  ? undefined
                  : (field, delta) => structure.onMoveField(section.id, field.id, delta)}
              />
            ) : undefined}
          </CatalogSectionBlock>
        )
      })}

      {structure === undefined ? null : (
        <button type="button" onClick={structure.onAddSection} className={ADD_ACTION}>
          <Plus size={12} strokeWidth={2} />
          <span>添加小节</span>
        </button>
      )}
    </div>
  )
}
