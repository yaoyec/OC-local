import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
  SectionDefinition,
  StoredFieldValue,
} from '@/lib/encyclopedia/types'

export interface EncyclopediaExportRows {
  definitions: readonly EncyclopediaDefinition[]
  fieldDefinitions: readonly FieldDefinition[]
  entries: readonly EncyclopediaEntry[]
  relationDefinitions: readonly RelationDefinition[]
  entryRelations: readonly EntryRelation[]
}

export interface OrderedEncyclopediaRows {
  definitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

export interface ActiveEncyclopediaView extends OrderedEncyclopediaRows {
  definitionById: ReadonlyMap<string, EncyclopediaDefinition>
  fieldById: ReadonlyMap<string, FieldDefinition>
  relationDefinitionById: ReadonlyMap<string, RelationDefinition>
  entryById: ReadonlyMap<string, EncyclopediaEntry>
  allEntryById: ReadonlyMap<string, EncyclopediaEntry>
  sectionsByDefinitionId: ReadonlyMap<string, readonly SectionDefinition[]>
  fieldsBySectionKey: ReadonlyMap<string, readonly FieldDefinition[]>
  entriesByDefinitionId: ReadonlyMap<string, readonly EncyclopediaEntry[]>
  outgoingByEntryId: ReadonlyMap<string, readonly EntryRelation[]>
}

function compareString(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function finiteOrder(value: number): number {
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY
}

function compareOrder(left: number, right: number): number {
  return finiteOrder(left) - finiteOrder(right)
}

function rankOf(id: string, ranks: ReadonlyMap<string, number>): number {
  return ranks.get(id) ?? Number.POSITIVE_INFINITY
}

function compareRankedId(left: string, right: string, ranks: ReadonlyMap<string, number>): number {
  return rankOf(left, ranks) - rankOf(right, ranks) || compareString(left, right)
}

export function sectionKey(definitionId: string, sectionId: string): string {
  return `${definitionId}\u0000${sectionId}`
}

/**
 * Orders the complete five-table model without filtering tombstones. Backups use this function so
 * soft-deleted rows and unresolved edges remain recoverable while byte-for-byte ordering is stable.
 */
export function orderEncyclopediaRows(rows: EncyclopediaExportRows): OrderedEncyclopediaRows {
  const definitions = [...rows.definitions]
    .sort((left, right) => compareOrder(left.order, right.order) || compareString(left.id, right.id))
    .map((definition) => ({
      ...definition,
      sections: [...definition.sections].sort((left, right) =>
        compareOrder(left.order, right.order) || compareString(left.id, right.id)),
    }))
  const definitionRanks = new Map(definitions.map((row, index) => [row.id, index]))
  const sectionRanks = new Map<string, number>()
  for (const definition of definitions) {
    const sections = [...definition.sections].sort((left, right) =>
      compareOrder(left.order, right.order) || compareString(left.id, right.id))
    sections.forEach((section, index) => sectionRanks.set(sectionKey(definition.id, section.id), index))
  }

  const fieldDefinitions = [...rows.fieldDefinitions].sort((left, right) => {
    const definitionOrder = compareRankedId(
      left.encyclopediaDefinitionId,
      right.encyclopediaDefinitionId,
      definitionRanks,
    )
    if (definitionOrder !== 0) return definitionOrder
    return rankOf(sectionKey(left.encyclopediaDefinitionId, left.sectionId), sectionRanks)
      - rankOf(sectionKey(right.encyclopediaDefinitionId, right.sectionId), sectionRanks)
      || compareString(left.sectionId, right.sectionId)
      || compareOrder(left.order, right.order)
      || compareString(left.id, right.id)
  })
  const fieldRanks = new Map(fieldDefinitions.map((row, index) => [row.id, index]))

  const entries = [...rows.entries].sort((left, right) =>
    compareRankedId(left.encyclopediaDefinitionId, right.encyclopediaDefinitionId, definitionRanks)
      || compareOrder(left.order, right.order)
      || compareString(left.id, right.id))
  const entryRanks = new Map(entries.map((row, index) => [row.id, index]))

  const relationDefinitions = [...rows.relationDefinitions].sort((left, right) =>
    compareRankedId(left.encyclopediaDefinitionId, right.encyclopediaDefinitionId, definitionRanks)
      || compareRankedId(left.fieldDefinitionId, right.fieldDefinitionId, fieldRanks)
      || compareString(left.id, right.id))

  const entryRelations = [...rows.entryRelations].sort((left, right) =>
    compareRankedId(left.sourceEntryId, right.sourceEntryId, entryRanks)
      || compareRankedId(left.fieldDefinitionId, right.fieldDefinitionId, fieldRanks)
      || compareOrder(left.order, right.order)
      || compareString(left.id, right.id))

  return { definitions, fieldDefinitions, entries, relationDefinitions, entryRelations }
}

function append<Key, Value>(map: Map<Key, Value[]>, key: Key, value: Value): void {
  const values = map.get(key)
  if (values === undefined) map.set(key, [value])
  else values.push(value)
}

/** Active, human-facing view. Missing relation endpoints remain edges; no reverse edges are made. */
export function buildActiveEncyclopediaView(rows: EncyclopediaExportRows): ActiveEncyclopediaView {
  const ordered = orderEncyclopediaRows({
    definitions: rows.definitions.filter((row) => !row.deleted),
    fieldDefinitions: rows.fieldDefinitions.filter((row) => !row.deleted),
    entries: rows.entries.filter((row) => !row.deleted),
    relationDefinitions: rows.relationDefinitions.filter((row) => !row.deleted),
    entryRelations: rows.entryRelations.filter((row) => !row.deleted),
  })
  const definitionById = new Map(ordered.definitions.map((row) => [row.id, row]))
  const fieldById = new Map(ordered.fieldDefinitions.map((row) => [row.id, row]))
  const relationDefinitionById = new Map(ordered.relationDefinitions.map((row) => [row.id, row]))
  const entryById = new Map(ordered.entries.map((row) => [row.id, row]))
  const allEntryById = new Map(rows.entries.map((row) => [row.id, row]))
  const sectionsByDefinitionId = new Map<string, SectionDefinition[]>()
  for (const definition of ordered.definitions) {
    sectionsByDefinitionId.set(definition.id, definition.sections.filter((section) => !section.deleted))
  }
  const fieldsBySectionKey = new Map<string, FieldDefinition[]>()
  for (const field of ordered.fieldDefinitions) {
    append(fieldsBySectionKey, sectionKey(field.encyclopediaDefinitionId, field.sectionId), field)
  }
  const entriesByDefinitionId = new Map<string, EncyclopediaEntry[]>()
  for (const entry of ordered.entries) append(entriesByDefinitionId, entry.encyclopediaDefinitionId, entry)
  const outgoingByEntryId = new Map<string, EntryRelation[]>()
  for (const relation of ordered.entryRelations) append(outgoingByEntryId, relation.sourceEntryId, relation)
  return {
    ...ordered,
    definitionById,
    fieldById,
    relationDefinitionById,
    entryById,
    allEntryById,
    sectionsByDefinitionId,
    fieldsBySectionKey,
    entriesByDefinitionId,
    outgoingByEntryId,
  }
}

export function hasUnifiedEncyclopediaRows(rows: EncyclopediaExportRows): boolean {
  return rows.definitions.length > 0
    || rows.fieldDefinitions.length > 0
    || rows.entries.length > 0
    || rows.relationDefinitions.length > 0
    || rows.entryRelations.length > 0
}

export function fieldValueText(value: StoredFieldValue): string {
  if (value.type === 'text') return Array.isArray(value.value) ? value.value.join('、') : value.value
  return value.value
    .map((image) => [image.caption, image.role, image.url].filter(Boolean).join(' · '))
    .join('；')
}

export function relationLabel(
  relation: EntryRelation,
  view: Pick<ActiveEncyclopediaView, 'relationDefinitionById' | 'fieldById'>,
): string {
  return relation.relation
    ?? (relation.relationDefinitionId === undefined
      ? undefined
      : view.relationDefinitionById.get(relation.relationDefinitionId)?.label)
    ?? view.fieldById.get(relation.fieldDefinitionId)?.label
    ?? relation.fieldDefinitionId
}

export function relationTargetLabel(
  relation: EntryRelation,
  entries: ReadonlyMap<string, EncyclopediaEntry>,
  allEntries: ReadonlyMap<string, EncyclopediaEntry> = entries,
): string {
  if (relation.targetEntryId !== undefined) {
    const active = entries.get(relation.targetEntryId)
    if (active !== undefined) return active.title
    const inactive = allEntries.get(relation.targetEntryId)
    if (inactive !== undefined) return `${inactive.title}（已删除）`
    return `${relation.targetLabel ?? relation.unresolved?.targetLabel ?? relation.targetEntryId}（缺失）`
  }
  return relation.targetLabel
    ?? relation.unresolved?.targetLabel
    ?? (relation.unresolved?.targetId === undefined ? '未解析目标' : String(relation.unresolved.targetId))
}

export function unresolvedProvenanceText(relation: EntryRelation): string {
  const provenance = relation.unresolved
  if (provenance === undefined) return ''
  const parts = [
    provenance.targetType === undefined ? '' : `类型=${provenance.targetType}`,
    provenance.targetId === undefined ? '' : `ID=${String(provenance.targetId)}`,
    provenance.targetLabel === undefined ? '' : `标签=${provenance.targetLabel}`,
  ].filter(Boolean)
  return parts.length === 0 ? '' : parts.join('，')
}
