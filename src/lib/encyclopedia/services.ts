import { db } from '@/lib/db'
import type {
  DefinitionBundle,
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryAggregate,
  EntryRef,
  EntryReference,
  EntryRelation,
  FieldDefinition,
  NewEncyclopediaDefinition,
  NewEncyclopediaEntry,
  NewEntryRelation,
  NewFieldDefinition,
  NewRelationDefinition,
  RelationDefinition,
  SectionDefinition,
  StoredFieldValue,
} from './types'
import { groupFieldRows, normalizeFieldLayouts } from './layout'

function generatedId(prefix: string): string {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `${prefix}_${suffix}`
}

function cleanSections(sections: SectionDefinition[]): SectionDefinition[] {
  return sections.map((section, order) => ({ ...section, order }))
}

function assertUniqueIds(values: readonly { id: string }[], label: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value.id)) throw new Error(`${label} id must be unique: ${value.id}`)
    seen.add(value.id)
  }
}

/** Compatibility wrapper for the canonical type/order row rule. */
export function fieldRows(fields: readonly FieldDefinition[]): FieldDefinition[][] {
  return groupFieldRows(fields)
}

export async function listEncyclopediaDefinitions(
  includeDeleted = false,
): Promise<EncyclopediaDefinition[]> {
  const rows = await db.encyclopediaDefinitions.orderBy('order').toArray()
  // Ties happen when catalogues are created in the same tick or migrated with duplicate orders;
  // sorting by createdAt keeps the sidebar order stable instead of flipping between reloads.
  const sorted = rows.sort((left, right) =>
    left.order - right.order
    || left.createdAt - right.createdAt
    || left.id.localeCompare(right.id))
  return includeDeleted ? sorted : sorted.filter((row) => !row.deleted)
}

/**
 * 查分类。
 *
 * 「查不到」统一用 `null` 而不是 `undefined`：TanStack Query v5 会直接对返回
 * `undefined` 的 queryFn 抛错（`Query data cannot be undefined`）。新建条目在落库前
 * 只活在内存里，编辑器却已经拿 id 查库，于是每次新建都会打一条这种报错。
 */
export async function getEncyclopediaDefinition(id: string): Promise<EncyclopediaDefinition | null> {
  return (await db.encyclopediaDefinitions.get(id)) ?? null
}

export async function getDefinitionBundle(
  definitionId: string,
  includeDeleted = false,
): Promise<DefinitionBundle | undefined> {
  const definition = await db.encyclopediaDefinitions.get(definitionId)
  if (definition === undefined || (!includeDeleted && definition.deleted)) return undefined
  const [fieldDefinitions, relationDefinitions] = await Promise.all([
    listFieldDefinitions(definitionId, includeDeleted),
    listRelationDefinitions(definitionId, includeDeleted),
  ])
  return { definition, fieldDefinitions, relationDefinitions }
}

export async function createEncyclopediaDefinition(
  input: NewEncyclopediaDefinition,
): Promise<EncyclopediaDefinition> {
  const now = Date.now()
  const row: EncyclopediaDefinition = {
    ...input,
    id: input.id ?? generatedId('def'),
    sections: cleanSections(input.sections),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
  assertUniqueIds(row.sections, 'Section')
  await db.encyclopediaDefinitions.add(row)
  return row
}

export async function updateEncyclopediaDefinition(
  id: string,
  changes: Partial<Omit<EncyclopediaDefinition, 'id' | 'createdAt'>>,
): Promise<EncyclopediaDefinition> {
  const current = await db.encyclopediaDefinitions.get(id)
  if (current === undefined) throw new Error(`Encyclopedia definition not found: ${id}`)
  const sections = changes.sections === undefined ? current.sections : cleanSections(changes.sections)
  assertUniqueIds(sections, 'Section')
  const next: EncyclopediaDefinition = {
    ...current,
    ...changes,
    id,
    sections,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  }
  await db.encyclopediaDefinitions.put(next)
  return next
}

export interface SaveEncyclopediaCatalogRuntimeInput {
  definition: EncyclopediaDefinition
  fields: FieldDefinition[]
}

/**
 * Persists one controlled catalog model atomically. Stable IDs are authoritative; removed schema
 * arrives as tombstones, so entry values and normalized relation edges remain untouched.
 */
export async function saveEncyclopediaCatalogRuntime({
  definition,
  fields,
}: SaveEncyclopediaCatalogRuntimeInput): Promise<DefinitionBundle> {
  assertUniqueIds(definition.sections, 'Section')
  assertUniqueIds(fields, 'Field definition')
  if (fields.some((field) => field.encyclopediaDefinitionId !== definition.id)) {
    throw new Error(`Field definition does not belong to catalog: ${definition.id}`)
  }
  const sectionIds = new Set(definition.sections.map((section) => section.id))
  const missingSection = fields.find((field) => !sectionIds.has(field.sectionId))
  if (missingSection !== undefined) {
    throw new Error(`Field section does not belong to catalog: ${missingSection.sectionId}`)
  }

  return db.transaction(
    'rw',
    [db.encyclopediaDefinitions, db.fieldDefinitions, db.relationDefinitions],
    async () => {
      const current = await db.encyclopediaDefinitions.get(definition.id)
      if (current === undefined) {
        throw new Error(`Encyclopedia definition not found: ${definition.id}`)
      }
      const persistedFields = await db.fieldDefinitions
        .where('encyclopediaDefinitionId')
        .equals(definition.id)
        .toArray()
      const persistedById = new Map(persistedFields.map((field) => [field.id, field]))
      const now = Date.now()
      const nextDefinition: EncyclopediaDefinition = {
        ...current,
        ...definition,
        id: current.id,
        sections: definition.sections.map((section) => ({ ...section })),
        createdAt: current.createdAt,
        updatedAt: now,
      }
      const supplied = fields.map((field) => {
        const existing = persistedById.get(field.id)
        return {
          ...field,
          encyclopediaDefinitionId: definition.id,
          createdAt: existing?.createdAt ?? field.createdAt ?? now,
          updatedAt: now,
        }
      })
      // Heal stale/duplicated (row, slot) identities on every catalog save: two fields sharing a
      // layout key would render duplicate React rows and break reordering.
      const nextFields = normalizeFieldLayouts(
        [...new Map(supplied.map((field) => [field.id, field])).values()],
      ).map((field) => ({ ...field, updatedAt: now }))
      const suppliedIds = new Set(nextFields.map((field) => field.id))
      const retainedFields = persistedFields.filter((field) => !suppliedIds.has(field.id))
      const completeFields = [...nextFields, ...retainedFields]
        .sort((left, right) => left.order - right.order)
      await db.encyclopediaDefinitions.put(nextDefinition)
      if (nextFields.length > 0) await db.fieldDefinitions.bulkPut(nextFields)
      const relationDefinitions = await listRelationDefinitions(definition.id, true)
      return {
        definition: nextDefinition,
        fieldDefinitions: completeFields,
        relationDefinitions,
      }
    },
  )
}

/** Definition deletion is intentionally non-cascading. Entries and values remain untouched. */
export async function softDeleteEncyclopediaDefinition(id: string): Promise<void> {
  const updated = await db.encyclopediaDefinitions.update(id, { deleted: true, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Encyclopedia definition not found: ${id}`)
}

/** Definition restoration is intentionally non-cascading, matching soft deletion. */
export async function restoreEncyclopediaDefinition(id: string): Promise<void> {
  const updated = await db.encyclopediaDefinitions.update(id, { deleted: false, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Encyclopedia definition not found: ${id}`)
}

export async function reorderEncyclopediaDefinitions(ids: readonly string[]): Promise<void> {
  await db.transaction('rw', db.encyclopediaDefinitions, async () => {
    await Promise.all(ids.map((id, order) => db.encyclopediaDefinitions.update(id, {
      order,
      updatedAt: Date.now(),
    })))
  })
}

/**
 * Rewrites duplicate/negative catalogue orders into a contiguous 0..n-1 sequence.
 * Duplicates (common after migrations) make the sidebar order ambiguous.
 */
export async function normalizeEncyclopediaDefinitionOrders(): Promise<number> {
  const rows = await listEncyclopediaDefinitions(true)
  const dirty = rows.some((row, index) => row.order !== index)
  if (!dirty) return 0
  const now = Date.now()
  await db.transaction('rw', db.encyclopediaDefinitions, async () => {
    await Promise.all(rows.map((row, index) => row.order === index
      ? Promise.resolve(0)
      : db.encyclopediaDefinitions.update(row.id, { order: index, updatedAt: now })))
  })
  return rows.length
}

export async function listFieldDefinitions(
  encyclopediaDefinitionId: string,
  includeDeleted = false,
): Promise<FieldDefinition[]> {
  const rows = await db.fieldDefinitions
    .where('encyclopediaDefinitionId')
    .equals(encyclopediaDefinitionId)
    .sortBy('order')
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

export async function listAllFieldDefinitions(
  includeDeleted = false,
): Promise<FieldDefinition[]> {
  const rows = await db.fieldDefinitions.toArray()
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

export function getFieldDefinition(id: string): Promise<FieldDefinition | undefined> {
  return db.fieldDefinitions.get(id)
}

export async function createFieldDefinition(input: NewFieldDefinition): Promise<FieldDefinition> {
  const now = Date.now()
  const row: FieldDefinition = {
    ...input,
    id: input.id ?? generatedId('field'),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
  await db.fieldDefinitions.add(row)
  return row
}

export async function updateFieldDefinition(
  id: string,
  changes: Partial<Omit<FieldDefinition, 'id' | 'createdAt' | 'encyclopediaDefinitionId'>>,
): Promise<FieldDefinition> {
  const current = await db.fieldDefinitions.get(id)
  if (current === undefined) throw new Error(`Field definition not found: ${id}`)
  const next: FieldDefinition = {
    ...current,
    ...changes,
    id,
    encyclopediaDefinitionId: current.encyclopediaDefinitionId,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  }
  await db.fieldDefinitions.put(next)
  return next
}

/** Soft-removes only schema metadata; entry values and relation edges are retained. */
export async function softDeleteFieldDefinition(id: string): Promise<void> {
  const updated = await db.fieldDefinitions.update(id, { deleted: true, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Field definition not found: ${id}`)
}

/** Field restoration is intentionally non-cascading, matching soft deletion. */
export async function restoreFieldDefinition(id: string): Promise<void> {
  const updated = await db.fieldDefinitions.update(id, { deleted: false, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Field definition not found: ${id}`)
}

export async function reorderFieldDefinitions(ids: readonly string[]): Promise<void> {
  await db.transaction('rw', db.fieldDefinitions, async () => {
    await Promise.all(ids.map((id, order) => db.fieldDefinitions.update(id, {
      order,
      updatedAt: Date.now(),
    })))
  })
}

export async function listEntries(
  encyclopediaDefinitionId: string,
  includeDeleted = false,
): Promise<EncyclopediaEntry[]> {
  const rows = await db.entries
    .where('encyclopediaDefinitionId')
    .equals(encyclopediaDefinitionId)
    .sortBy('order')
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

/** 查条目；「查不到」返回 `null`（原因同 `getEncyclopediaDefinition`）。 */
export async function getEntry(id: string): Promise<EncyclopediaEntry | null> {
  return (await db.entries.get(id)) ?? null
}

export async function getEntryAggregate(
  ref: EntryRef,
  includeDeleted = false,
): Promise<EntryAggregate | undefined> {
  const entry = await db.entries.get(ref.entryId)
  if (
    entry === undefined
    || entry.encyclopediaDefinitionId !== ref.definitionId
    || (!includeDeleted && entry.deleted)
  ) return undefined
  return {
    entry,
    outgoingRelations: await listOutgoingRelations(entry.id, includeDeleted),
  }
}

export interface SearchEntriesOptions {
  definitionIds?: readonly string[]
  includeDeleted?: boolean
  limit?: number
}

function searchableEntryText(entry: EncyclopediaEntry): string {
  const values = Object.values(entry.values).flatMap((value) =>
    value.type === 'text'
      ? (Array.isArray(value.value) ? value.value : [value.value])
      : value.value.flatMap((image) => [image.caption ?? '', image.url]))
  return [entry.title, ...entry.aliases, entry.body, ...values].join('\n').toLocaleLowerCase()
}

export async function searchEntries(
  query: string,
  options: SearchEntriesOptions = {},
): Promise<EncyclopediaEntry[]> {
  const normalized = query.trim().toLocaleLowerCase()
  const definitionIds = options.definitionIds === undefined
    ? undefined
    : new Set(options.definitionIds)
  const rows = await db.entries.toArray()
  const matches = rows
    .filter((entry) => options.includeDeleted === true || !entry.deleted)
    .filter((entry) => definitionIds === undefined || definitionIds.has(entry.encyclopediaDefinitionId))
    .filter((entry) => normalized === '' || searchableEntryText(entry).includes(normalized))
    .sort((left, right) => left.order - right.order || right.updatedAt - left.updatedAt)
  return options.limit === undefined ? matches : matches.slice(0, Math.max(0, options.limit))
}

export async function createEntry(input: NewEncyclopediaEntry): Promise<EncyclopediaEntry> {
  const now = Date.now()
  const row: EncyclopediaEntry = {
    ...input,
    id: input.id ?? generatedId('entry'),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
  // New writes intentionally target only the unified table.
  await db.entries.add(row)
  return row
}

export async function updateEntry(
  id: string,
  changes: Partial<Omit<EncyclopediaEntry, 'id' | 'createdAt' | 'encyclopediaDefinitionId'>>,
): Promise<EncyclopediaEntry> {
  const current = await db.entries.get(id)
  if (current === undefined) throw new Error(`Encyclopedia entry not found: ${id}`)
  const next: EncyclopediaEntry = {
    ...current,
    ...changes,
    id,
    encyclopediaDefinitionId: current.encyclopediaDefinitionId,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  }
  await db.entries.put(next)
  return next
}

export async function softDeleteEntry(id: string): Promise<void> {
  const updated = await db.entries.update(id, { deleted: true, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Encyclopedia entry not found: ${id}`)
}

/** Restores an entry and its owning definition together so no active entry is orphaned. */
export async function restoreEntry(id: string): Promise<void> {
  await db.transaction('rw', [db.entries, db.encyclopediaDefinitions], async () => {
    const entry = await db.entries.get(id)
    if (entry === undefined) throw new Error(`Encyclopedia entry not found: ${id}`)
    const definition = await db.encyclopediaDefinitions.get(entry.encyclopediaDefinitionId)
    if (definition === undefined) {
      throw new Error(`Encyclopedia definition not found: ${entry.encyclopediaDefinitionId}`)
    }
    const now = Date.now()
    if (definition.deleted) {
      await db.encyclopediaDefinitions.update(definition.id, { deleted: false, updatedAt: now })
    }
    await db.entries.update(id, { deleted: false, updatedAt: now })
  })
}

/** Permanently removes one entry and every incoming/outgoing edge in one transaction. */
export async function permanentlyDeleteEntry(id: string): Promise<void> {
  await db.transaction('rw', [db.entries, db.entryRelations], async () => {
    const entry = await db.entries.get(id)
    if (entry === undefined) throw new Error(`Encyclopedia entry not found: ${id}`)
    const [outgoingIds, incomingIds] = await Promise.all([
      db.entryRelations.where('sourceEntryId').equals(id).primaryKeys(),
      db.entryRelations.where('targetEntryId').equals(id).primaryKeys(),
    ])
    // Delete edges one row at a time: the vault persist middleware ignores `deleteRange`, and a
    // bulk delete would leave orphan edges behind in vault mode.
    for (const relationId of new Set([...outgoingIds, ...incomingIds])) {
      await db.entryRelations.delete(relationId)
    }
    await db.entries.delete(id)
  })
}

export async function reorderEntries(ids: readonly string[]): Promise<void> {
  await db.transaction('rw', db.entries, async () => {
    await Promise.all(ids.map((id, order) => db.entries.update(id, { order, updatedAt: Date.now() })))
  })
}

export interface RuntimeRelationValue {
  fieldDefinitionId: string
  references: readonly EntryReference[]
}

export interface SaveEncyclopediaEntryRuntimeInput {
  id: string
  title: string
  aliases: readonly string[]
  header?: string
  body: string
  values: Readonly<Record<string, StoredFieldValue>>
  relations: readonly RuntimeRelationValue[]
}

function relationReferenceKey(reference: EntryReference): string {
  return JSON.stringify({
    entryId: reference.entryId,
    label: reference.label,
    relation: reference.relation,
    unresolved: reference.unresolved,
  })
}

function relationKey(relation: EntryRelation): string {
  return relationReferenceKey({
    entryId: relation.targetEntryId,
    label: relation.targetLabel,
    relation: relation.relation,
    unresolved: relation.unresolved,
  })
}

function referenceToRelation(
  reference: EntryReference,
  sourceEntryId: string,
  fieldDefinitionId: string,
  order: number,
  now: number,
  relationDefinitionId: string | undefined,
  existing?: EntryRelation,
): EntryRelation {
  const resolvedRelationDefinitionId = relationDefinitionId
  return {
    id: existing?.id ?? generatedId('entry-relation'),
    sourceEntryId,
    fieldDefinitionId,
    ...(resolvedRelationDefinitionId === undefined
      ? {}
      : { relationDefinitionId: resolvedRelationDefinitionId }),
    ...(reference.entryId === undefined ? {} : { targetEntryId: reference.entryId }),
    ...(reference.label === undefined ? {} : { targetLabel: reference.label }),
    ...(reference.relation === undefined ? {} : { relation: reference.relation }),
    ...(reference.unresolved === undefined ? {} : { unresolved: reference.unresolved }),
    order,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deleted: false,
    ...(existing?.legacy === undefined ? {} : { legacy: existing.legacy }),
  }
}

async function replaceEntryRelationsInTransaction(
  sourceEntryId: string,
  fieldDefinitionId: string,
  references: readonly EntryReference[],
  now: number,
): Promise<EntryRelation[]> {
  const relationDefinitions = (await db.relationDefinitions
    .where('fieldDefinitionId')
    .equals(fieldDefinitionId)
    .toArray())
    .filter((definition) => !definition.deleted)
  const relationDefinitionId = relationDefinitions.length === 1
    ? relationDefinitions[0]?.id
    : undefined
  const scoped = (await db.entryRelations.where('sourceEntryId').equals(sourceEntryId).toArray())
    .filter((relation) => relation.fieldDefinitionId === fieldDefinitionId)
  const available = new Map<string, EntryRelation[]>()
  for (const relation of scoped) {
    const key = relationKey(relation)
    const matches = available.get(key) ?? []
    matches.push(relation)
    available.set(key, matches)
  }

  const keptIds = new Set<string>()
  const next = references.map((reference, order) => {
    const key = relationReferenceKey(reference)
    const candidates = available.get(key) ?? []
    const existing = candidates.shift()
    const relation = referenceToRelation(
      reference,
      sourceEntryId,
      fieldDefinitionId,
      order,
      now,
      relationDefinitionId,
      existing,
    )
    keptIds.add(relation.id)
    return relation
  })

  if (next.length > 0) await db.entryRelations.bulkPut(next)
  const removed = scoped
    .filter((relation) => !relation.deleted && !keptIds.has(relation.id))
    .map((relation) => ({ ...relation, deleted: true, updatedAt: now }))
  if (removed.length > 0) await db.entryRelations.bulkPut(removed)
  return next
}

/**
 * Replaces only one source-entry/field relation scope. Matching historical rows are restored and
 * unrelated fields remain untouched.
 */
export async function replaceEntryRelations(
  sourceEntryId: string,
  fieldDefinitionId: string,
  references: readonly EntryReference[],
): Promise<EntryRelation[]> {
  return db.transaction('rw', [db.entryRelations, db.relationDefinitions], () =>
    replaceEntryRelationsInTransaction(sourceEntryId, fieldDefinitionId, references, Date.now()))
}

/** Saves fixed fields, stored values, and every supplied relation-field scope atomically. */
export async function saveEncyclopediaEntryRuntime(
  input: SaveEncyclopediaEntryRuntimeInput,
): Promise<EncyclopediaEntry> {
  return db.transaction(
    'rw',
    [db.entries, db.fieldDefinitions, db.relationDefinitions, db.entryRelations],
    async () => {
      const current = await db.entries.get(input.id)
      if (current === undefined) throw new Error(`Encyclopedia entry not found: ${input.id}`)
      const now = Date.now()
      const next: EncyclopediaEntry = {
        ...current,
        title: input.title,
        aliases: [...input.aliases],
        ...(input.header === undefined ? { header: undefined } : { header: input.header }),
        body: input.body,
        values: { ...input.values },
        updatedAt: now,
      }
      await db.entries.put(next)
      // 目标条目改名后，指向它的关系行里的 label 快照要跟着换 —— 否则导出的 Markdown /
      // 备份里仍然是旧名字（界面上已优先渲染实时标题，这里修的是落库数据）。
      if (current.title !== next.title) {
        const pointing = await db.entryRelations
          .where('targetEntryId')
          .equals(input.id)
          .toArray()
        const renamed = pointing
          .filter((relation) => relation.targetLabel !== next.title)
          .map((relation) => ({ ...relation, targetLabel: next.title, updatedAt: now }))
        if (renamed.length > 0) await db.entryRelations.bulkPut(renamed)
      }
      const relationFieldIds = new Set(
        (await db.fieldDefinitions
          .where('encyclopediaDefinitionId')
          .equals(current.encyclopediaDefinitionId)
          .toArray())
          .filter((field) => field.type === 'relation' && !field.deleted)
          .map((field) => field.id),
      )
      for (const relation of input.relations) {
        if (!relationFieldIds.has(relation.fieldDefinitionId)) {
          throw new Error(`Relation field does not belong to entry definition: ${relation.fieldDefinitionId}`)
        }
        await replaceEntryRelationsInTransaction(
          input.id,
          relation.fieldDefinitionId,
          relation.references,
          now,
        )
      }
      return next
    },
  )
}

export async function listRelationDefinitions(
  encyclopediaDefinitionId: string,
  includeDeleted = false,
): Promise<RelationDefinition[]> {
  const rows = await db.relationDefinitions
    .where('encyclopediaDefinitionId')
    .equals(encyclopediaDefinitionId)
    .toArray()
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

export function getRelationDefinition(id: string): Promise<RelationDefinition | undefined> {
  return db.relationDefinitions.get(id)
}

export async function createRelationDefinition(
  input: NewRelationDefinition,
): Promise<RelationDefinition> {
  const now = Date.now()
  const row: RelationDefinition = {
    ...input,
    id: input.id ?? generatedId('relation-def'),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
  await db.relationDefinitions.add(row)
  return row
}

export async function updateRelationDefinition(
  id: string,
  changes: Partial<Omit<RelationDefinition, 'id' | 'createdAt' | 'encyclopediaDefinitionId' | 'fieldDefinitionId'>>,
): Promise<RelationDefinition> {
  const current = await db.relationDefinitions.get(id)
  if (current === undefined) throw new Error(`Relation definition not found: ${id}`)
  const next: RelationDefinition = {
    ...current,
    ...changes,
    id,
    encyclopediaDefinitionId: current.encyclopediaDefinitionId,
    fieldDefinitionId: current.fieldDefinitionId,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  }
  await db.relationDefinitions.put(next)
  return next
}

export async function softDeleteRelationDefinition(id: string): Promise<void> {
  const updated = await db.relationDefinitions.update(id, { deleted: true, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Relation definition not found: ${id}`)
}

export async function restoreRelationDefinition(id: string): Promise<void> {
  const updated = await db.relationDefinitions.update(id, { deleted: false, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Relation definition not found: ${id}`)
}

export async function listOutgoingRelations(
  sourceEntryId: string,
  includeDeleted = false,
): Promise<EntryRelation[]> {
  const rows = await db.entryRelations.where('sourceEntryId').equals(sourceEntryId).sortBy('order')
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

export async function listIncomingRelations(
  targetEntryId: string,
  includeDeleted = false,
): Promise<EntryRelation[]> {
  const rows = await db.entryRelations.where('targetEntryId').equals(targetEntryId).sortBy('order')
  return includeDeleted ? rows : rows.filter((row) => !row.deleted)
}

/** Compatibility alias; relation direction is source -> target. */
export function listEntryRelations(
  sourceEntryId: string,
  includeDeleted = false,
): Promise<EntryRelation[]> {
  return listOutgoingRelations(sourceEntryId, includeDeleted)
}

export function getEntryRelation(id: string): Promise<EntryRelation | undefined> {
  return db.entryRelations.get(id)
}

function buildEntryRelationRow(
  input: NewEntryRelation,
  relationDefinitionId: string | undefined,
  now: number,
): EntryRelation {
  const { relationDefinitionId: _ignoredRelationDefinitionId, ...relationInput } = input
  void _ignoredRelationDefinitionId
  return {
    ...relationInput,
    ...(relationDefinitionId === undefined ? {} : { relationDefinitionId }),
    id: input.id ?? generatedId('entry-relation'),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
}

async function inferRelationDefinitionId(fieldDefinitionId: string): Promise<string | undefined> {
  const activeDefinitions = (await db.relationDefinitions
    .where('fieldDefinitionId')
    .equals(fieldDefinitionId)
    .toArray())
    .filter((definition) => !definition.deleted)
  return activeDefinitions.length === 1 ? activeDefinitions[0]?.id : undefined
}

export interface CreateEntryRelationPairInput {
  source: NewEntryRelation
  reciprocal?: NewEntryRelation
}

/**
 * 手动图谱连线写入当前对象的关系，以及可选的对方同名关系。
 *
 * 两行必须在同一个事务里落库：若对方写入失败，不能留下只完成一半的关系。
 * 已存在的活动行按「源 + 字段 + 目标」去重，避免快速重复点击产生重复对象。
 */
export async function createEntryRelationPair(
  input: CreateEntryRelationPairInput,
): Promise<EntryRelation[]> {
  return db.transaction('rw', [db.entryRelations, db.relationDefinitions], async () => {
    const created: EntryRelation[] = []
    const logicalRelationId = input.reciprocal === undefined
      ? undefined
      : generatedId('logical-relation')
    for (const relation of [input.source, input.reciprocal]) {
      if (relation === undefined) continue
      const duplicate = (await db.entryRelations
        .where('sourceEntryId')
        .equals(relation.sourceEntryId)
        .toArray())
        .some((row) =>
          !row.deleted
          && row.fieldDefinitionId === relation.fieldDefinitionId
          && row.targetEntryId === relation.targetEntryId)
      if (duplicate) continue
      const inferredId = await inferRelationDefinitionId(relation.fieldDefinitionId)
      const row = buildEntryRelationRow({
        ...relation,
        ...(logicalRelationId === undefined ? {} : { logicalRelationId }),
      }, inferredId, Date.now())
      await db.entryRelations.add(row)
      created.push(row)
    }
    return created
  })
}

export async function createEntryRelation(input: NewEntryRelation): Promise<EntryRelation> {
  return db.transaction('rw', [db.entryRelations, db.relationDefinitions], async () => {
    const inferredId = await inferRelationDefinitionId(input.fieldDefinitionId)
    const row = buildEntryRelationRow(input, inferredId, Date.now())
    await db.entryRelations.add(row)
    return row
  })
}

export async function updateEntryRelation(
  id: string,
  changes: Partial<Omit<EntryRelation, 'id' | 'createdAt' | 'sourceEntryId' | 'fieldDefinitionId'>>,
): Promise<EntryRelation> {
  const current = await db.entryRelations.get(id)
  if (current === undefined) throw new Error(`Entry relation not found: ${id}`)
  const next: EntryRelation = {
    ...current,
    ...changes,
    id,
    sourceEntryId: current.sourceEntryId,
    fieldDefinitionId: current.fieldDefinitionId,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  }
  await db.entryRelations.put(next)
  return next
}

/**
 * 把一条关系**改接到别的条目上**（拖动连线端点）。
 *
 * `updateEntryRelation` 明确不允许改 `sourceEntryId` / `fieldDefinitionId` —— 那是「改属性」，
 * 而这里是把线从 A 拖到 B，属于「改接」。单独一个函数比放宽那条约束安全：
 * 关系字段（语义）不能被随手改掉，只有两端可以换。
 */
export async function moveEntryRelation(
  id: string,
  next: { sourceEntryId?: string; targetEntryId?: string; targetLabel?: string },
): Promise<EntryRelation> {
  const current = await db.entryRelations.get(id)
  if (current === undefined) throw new Error(`Entry relation not found: ${id}`)
  const updated: EntryRelation = {
    ...current,
    id,
    fieldDefinitionId: current.fieldDefinitionId,
    createdAt: current.createdAt,
    ...(next.sourceEntryId === undefined ? {} : { sourceEntryId: next.sourceEntryId }),
    ...(next.targetEntryId === undefined ? {} : { targetEntryId: next.targetEntryId }),
    ...(next.targetLabel === undefined ? {} : { targetLabel: next.targetLabel }),
    updatedAt: Date.now(),
  }
  // 目标换了 yet 仍带着旧的 unresolved 线索会让人以为链接没修好
  if (next.targetEntryId !== undefined) delete updated.unresolved
  await db.entryRelations.put(updated)
  return updated
}

export interface MoveEntryRelationRowInput {
  id: string
  sourceEntryId: string
  targetEntryId: string
}

/** 原子改接一条图线背后的全部关系行。 */
export async function moveEntryRelations(
  rows: readonly MoveEntryRelationRowInput[],
): Promise<EntryRelation[]> {
  const uniqueRows = [...new Map(rows.map((row) => [row.id, row])).values()]
  return db.transaction('rw', db.entryRelations, async () => {
    const currentRows = await db.entryRelations.bulkGet(uniqueRows.map((row) => row.id))
    const now = Date.now()
    const updated = uniqueRows.map((row, index) => {
      const current = currentRows[index]
      if (current === undefined) throw new Error(`Entry relation not found: ${row.id}`)
      const next: EntryRelation = {
        ...current,
        sourceEntryId: row.sourceEntryId,
        targetEntryId: row.targetEntryId,
        updatedAt: now,
      }
      delete next.unresolved
      return next
    })
    await db.entryRelations.bulkPut(updated)
    return updated
  })
}

export async function softDeleteEntryRelations(ids: readonly string[]): Promise<void> {
  const uniqueIds = [...new Set(ids)]
  await db.transaction('rw', db.entryRelations, async () => {
    const updatedAt = Date.now()
    for (const id of uniqueIds) {
      const updated = await db.entryRelations.update(id, { deleted: true, updatedAt })
      if (updated === 0) throw new Error(`Entry relation not found: ${id}`)
    }
  })
}

export async function softDeleteEntryRelation(id: string): Promise<void> {
  await softDeleteEntryRelations([id])
}

export async function restoreEntryRelation(id: string): Promise<void> {
  const updated = await db.entryRelations.update(id, { deleted: false, updatedAt: Date.now() })
  if (updated === 0) throw new Error(`Entry relation not found: ${id}`)
}

export async function reorderEntryRelations(ids: readonly string[]): Promise<void> {
  await db.transaction('rw', db.entryRelations, async () => {
    await Promise.all(ids.map((id, order) => db.entryRelations.update(id, {
      order,
      updatedAt: Date.now(),
    })))
  })
}

// Catalog terminology remains a supported facade over the same ordinary definitions.
export const listCatalogDefinitions = listEncyclopediaDefinitions
export const getCatalogDefinition = getEncyclopediaDefinition
export const createCatalogDefinition = createEncyclopediaDefinition
export const updateCatalogDefinition = updateEncyclopediaDefinition
export const softDeleteCatalogDefinition = softDeleteEncyclopediaDefinition
export const restoreCatalogDefinition = restoreEncyclopediaDefinition
export const reorderCatalogDefinitions = reorderEncyclopediaDefinitions
