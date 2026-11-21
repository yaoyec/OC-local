'use client'

import { ImageUploader } from '@/components/shared/ImageUploader'
import { FIELD_BLOCK_INPUT, ROUND_ITEM } from '@/lib/ui-tokens'
import type { EntryReference, FieldDefinition, FieldValue, ImageValue } from '@/lib/encyclopedia/types'
import type { EncyclopediaRelationOption } from '../types'
import { readCatalogImageMetadata } from '../types'
import { CatalogRelationSelector } from './CatalogRelationSelector'
import { TimePartsInput } from './TimePartsInput'

export interface CatalogFieldRendererProps {
  field: FieldDefinition
  value: FieldValue | undefined
  onChange: (value: FieldValue) => void
  relationOptions?: EncyclopediaRelationOption[]
  onNavigateRelation?: (id: string) => void
  disabled?: boolean
  /** 与字段名 <label htmlFor> 关联，点标签文字即可聚焦输入 */
  inputId?: string
}

function textValues(value: FieldValue | undefined): string[] {
  if (value?.type !== 'text') return []
  return Array.isArray(value.value) ? value.value : [value.value]
}

function relationValues(value: FieldValue | undefined): EntryReference[] {
  return value?.type === 'relation' ? value.value : []
}

function replaceImage(images: readonly ImageValue[], index: number, url: string): ImageValue[] {
  return images.map((image, imageIndex) => imageIndex === index ? { ...image, url } : image)
}

export function CatalogFieldRenderer({
  field,
  value,
  onChange,
  relationOptions = [],
  onNavigateRelation,
  disabled = false,
  inputId,
}: CatalogFieldRendererProps) {
  if (field.type === 'image') {
    const metadata = readCatalogImageMetadata(field)
    const allImages = value?.type === 'image' ? value.value : []
    const images = field.cardinality === 'many' ? allImages : allImages.slice(0, 1)
    const canAdd = !disabled && (field.cardinality === 'many' || images.length === 0)

    return (
      <div className="flex flex-wrap items-start gap-2">
        {images.map((image, index) => (
          <ImageUploader
            key={`${image.url}-${index}`}
            value={image.url}
            onChange={(url) => onChange({ type: 'image', value: replaceImage(allImages, index, url) })}
            onRemove={disabled ? undefined : () => onChange({
              type: 'image',
              value: allImages.filter((_, imageIndex) => imageIndex !== index),
            })}
            aspectRatio={metadata.aspectRatio ?? '4:3'}
            enableCrop={metadata.enableCrop}
            shape={metadata.round ? 'circle' : 'rect'}
            size="sm"
          />
        ))}
        {canAdd ? (
          <ImageUploader
            value=""
            onChange={(url) => onChange({ type: 'image', value: [...allImages, { url }] })}
            aspectRatio={metadata.aspectRatio ?? '4:3'}
            enableCrop={metadata.enableCrop}
            shape={metadata.round ? 'circle' : 'rect'}
            size="sm"
            placeholderText={images.length > 0 ? '添加图片' : undefined}
          />
        ) : null}
      </div>
    )
  }

  if (field.type === 'relation') {
    const references = relationValues(value)
    return disabled ? (
      <div className="flex flex-wrap gap-1.5">
        {references.map((reference, index) => {
          // 实时标题优先（目标条目改名后引用名要跟着变），旧快照只在目标缺失时兜底。
          const live = relationOptions.find((option) => option.id === reference.entryId)?.label
          return (
            <button
              key={reference.entryId ?? `${reference.label ?? 'relation'}-${index}`}
              type="button"
              onClick={() => {
                if (reference.entryId !== undefined) onNavigateRelation?.(reference.entryId)
              }}
              className={`bg-paper-alt px-2 py-[3px] text-[12px] text-ink-muted ${ROUND_ITEM}`}
            >
              {live ?? reference.label ?? reference.unresolved?.targetLabel ?? reference.entryId}
            </button>
          )
        })}
      </div>
    ) : (
      <CatalogRelationSelector
        options={relationOptions}
        value={references}
        onChange={(next) => onChange({ type: 'relation', value: next })}
        onNavigate={onNavigateRelation}
        maxItems={field.cardinality === 'one' ? 1 : undefined}
      />
    )
  }

  if (field.type === 'time') {
    const values = textValues(value)
    return (
      <TimePartsInput
        value={values[0] ?? ''}
        onChange={(next) => onChange({ type: 'text', value: next })}
        disabled={disabled}
        inputId={inputId}
        ariaLabel={field.label}
      />
    )
  }

  const values = textValues(value)
  const commitText = (next: string[]) => {
    onChange({
      type: 'text',
      value: field.cardinality === 'many' ? next : next[0] ?? '',
    })
  }

  if (field.cardinality === 'many') {
    return (
      <textarea
        value={values.join('\n')}
        onChange={(event) => commitText(event.target.value.split('\n'))}
        disabled={disabled}
        rows={2}
        placeholder="输入内容…"
        className={`${FIELD_BLOCK_INPUT} block resize-none`}
        aria-label={field.label}
        id={inputId}
      />
    )
  }

  return (
    <input
      type="text"
      value={values[0] ?? ''}
      onChange={(event) => commitText([event.target.value])}
      disabled={disabled}
      placeholder="输入内容…"
      className={FIELD_BLOCK_INPUT}
      aria-label={field.label}
      id={inputId}
    />
  )
}
