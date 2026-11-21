import type {
  EncyclopediaDefinition,
  FieldDefinition,
  SectionDefinition,
} from '@/lib/encyclopedia/types'
import { fieldLayoutFor, groupFieldRows } from '@/lib/encyclopedia/layout'
import type { CatalogFieldDraft, CatalogTemplateModel } from './types'

export function createCatalogId(prefix: 'field' | 'section' | 'definition'): string {
  const suffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `${prefix}-${suffix}`
}

export function createCatalogSection(title: string, order: number): SectionDefinition {
  return {
    id: createCatalogId('section'),
    title: title.trim(),
    order,
    deleted: false,
  }
}

function fieldLayout(
  definitionId: string,
  sectionId: string,
  order: number,
): NonNullable<FieldDefinition['metadata']>['layout'] {
  return fieldLayoutFor(definitionId, sectionId, order)
}

export function createCatalogField(
  definitionId: string,
  sectionId: string,
  draft: CatalogFieldDraft,
  order: number,
  now = Date.now(),
): FieldDefinition {
  return {
    id: createCatalogId('field'),
    encyclopediaDefinitionId: definitionId,
    sectionId,
    label: draft.label.trim(),
    type: draft.type,
    // 模板默认多值；时间字段只有一个时间点，天然单值。
    cardinality: draft.type === 'time' ? 'one' : (draft.cardinality ?? 'many'),
    order,
    targetDefinitionIds: draft.type === 'relation' ? draft.targetDefinitionIds : undefined,
    createdAt: now,
    updatedAt: now,
    deleted: false,
    metadata: {
      layout: fieldLayout(definitionId, sectionId, order),
      ...(draft.type === 'time'
        ? { semanticRole: draft.temporalRole ?? 'temporal-start' }
        : {}),
    },
  }
}

/**
 * 把「编辑字段」的结果套到一个已有字段上（改名 + 改类型）。
 *
 * 类型是字段语义的一部分，换类型时其它相关属性必须一起收敛，否则会留下自相矛盾的行：
 * - `time` 只能是单值，并需要时间语义（沿用已有角色，没有就给「开始」）；
 * - 只有 `relation` 才允许有 `targetDefinitionIds` 与 `relationMeaning`；
 * - 换离 `time` 要清掉 `semanticRole`（用 `delete` 而不是写 `undefined`，避免留下显式空键）。
 * 已有条目的值保持不动：渲染层按新类型读不到旧值会显示为空，切回来数据还在。
 */
export function applyFieldDraft(
  field: FieldDefinition,
  draft: CatalogFieldDraft,
  now = Date.now(),
): FieldDefinition {
  const type = draft.type
  const metadata = { ...field.metadata }
  if (type === 'time') {
    metadata.semanticRole = draft.temporalRole ?? metadata.semanticRole ?? 'temporal-start'
  } else {
    delete metadata.semanticRole
  }
  if (type !== 'relation') delete metadata.relationMeaning
  // 显式反向字段已取消；编辑任意字段时顺手清理旧版本留下的隐藏配置。
  delete metadata.reciprocalFieldId
  const targets = type === 'relation' ? draft.targetDefinitionIds : undefined
  return {
    ...field,
    label: draft.label.trim(),
    type,
    cardinality: type === 'time' ? 'one' : (draft.cardinality ?? field.cardinality),
    ...(targets === undefined || targets.length === 0
      ? { targetDefinitionIds: undefined }
      : { targetDefinitionIds: targets }),
    metadata,
    updatedAt: now,
  }
}

export function orderedCatalogSections(definition: EncyclopediaDefinition): SectionDefinition[] {
  return definition.sections
    .filter((section) => section.deleted !== true && section.title.trim() !== '')
    .slice()
    .sort((left, right) => left.order - right.order)
}

export function orderedCatalogFields(
  fields: readonly FieldDefinition[],
  sectionId: string,
): FieldDefinition[] {
  const seen = new Set<string>()
  const active: FieldDefinition[] = []
  for (const field of fields) {
    if (field.deleted || field.sectionId !== sectionId) continue
    // Defensive: a duplicated row id would render the same field twice and break React keys.
    if (seen.has(field.id)) continue
    seen.add(field.id)
    active.push(field)
  }
  return active.sort((left, right) => left.order - right.order)
}

/**
 * Group fields by type/order. Legacy layout metadata is deliberately ignored so stale stored
 * row ids cannot scatter text fields into one-per-row. See `groupFieldRows` for the rule.
 */
export function catalogFieldRows(fields: readonly FieldDefinition[]): FieldDefinition[][] {
  return groupFieldRows(fields)
}

export function reorderCatalogItems<T extends { id: string }>(
  items: readonly T[],
  activeId: string,
  overId: string,
): T[] {
  const from = items.findIndex((item) => item.id === activeId)
  const to = items.findIndex((item) => item.id === overId)
  if (from < 0 || to < 0 || from === to) return [...items]

  const next = [...items]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

export function withSectionOrder(sections: readonly SectionDefinition[]): SectionDefinition[] {
  return sections.map((section, order) => ({ ...section, order }))
}

export function withFieldOrder(fields: readonly FieldDefinition[]): FieldDefinition[] {
  const now = Date.now()
  // Assign by input sequence: callers pass an already reordered list and expect that order to stick.
  const nextOrderBySection = new Map<string, number>()
  return fields.map((field) => {
    const order = nextOrderBySection.get(field.sectionId) ?? 0
    nextOrderBySection.set(field.sectionId, order + 1)
    return {
      ...field,
      order,
      updatedAt: now,
      metadata: {
        ...field.metadata,
        layout: fieldLayout(field.encyclopediaDefinitionId, field.sectionId, order),
      },
    }
  })
}

export function updateCatalogModelDefinition(
  model: CatalogTemplateModel,
  definition: EncyclopediaDefinition,
): CatalogTemplateModel {
  return { ...model, definition }
}

export function updateCatalogModelFields(
  model: CatalogTemplateModel,
  fields: FieldDefinition[],
): CatalogTemplateModel {
  return { ...model, fields }
}
