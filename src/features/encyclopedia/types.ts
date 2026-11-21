import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryReference,
  FieldCardinality,
  FieldDefinition,
  FieldType,
  FieldValue,
} from '@/lib/encyclopedia/types'

export type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryReference,
  FieldCardinality,
  FieldDefinition,
  FieldType,
  FieldValue,
  ImageValue,
  SectionDefinition,
} from '@/lib/encyclopedia/types'

/** Fixed fields are deliberately outside configurable field definitions. */
export type EncyclopediaBaseValues = Pick<
  EncyclopediaEntry,
  'title' | 'aliases' | 'header' | 'body'
>

/** Form projection; relation values are normalized into entryRelations by the persistence layer. */
export type EncyclopediaFieldValues = Readonly<Record<string, FieldValue | undefined>>

export interface EncyclopediaRelationOption {
  id: string
  label: string
  subtitle?: string
}

export type EncyclopediaRelationOptionsByField = Readonly<
  Record<string, EncyclopediaRelationOption[] | undefined>
>

export interface CatalogFieldDraft {
  label: string
  type: FieldType
  /** 省略时默认多值；时间字段永远是单值（单个时间点） */
  cardinality?: FieldCardinality
  targetDefinitionIds?: string[]
  /** Only meaningful for `time` fields: what the value means on the timeline. */
  temporalRole?: TimeFieldRole
}

export type TimeFieldRole = 'temporal-start' | 'temporal-end'

export interface CatalogTemplateModel {
  definition: EncyclopediaDefinition
  fields: FieldDefinition[]
}

export interface CatalogImageMetadata {
  aspectRatio?: '1:1' | '3:4' | '4:3' | '3:2'
  enableCrop?: boolean
  round?: boolean
}

export const CATALOG_FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: '文本',
  image: '图片',
  relation: '关系',
  time: '时间',
}

export const CATALOG_TIME_ROLE_LABELS: Record<TimeFieldRole, string> = {
  'temporal-start': '开始',
  'temporal-end': '结束',
}

export function isEntryReference(value: unknown): value is EntryReference {
  return typeof value === 'object' && value !== null
}

export function readCatalogImageMetadata(field: FieldDefinition): CatalogImageMetadata {
  const metadata = field.metadata
  if (metadata === undefined) return {}

  const aspectRatio = metadata.aspectRatio
  return {
    aspectRatio:
      aspectRatio === '1:1' ||
      aspectRatio === '3:4' ||
      aspectRatio === '4:3' ||
      aspectRatio === '3:2'
        ? aspectRatio
        : undefined,
    enableCrop: typeof metadata.enableCrop === 'boolean' ? metadata.enableCrop : undefined,
    round: typeof metadata.round === 'boolean' ? metadata.round : undefined,
  }
}
