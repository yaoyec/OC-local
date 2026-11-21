import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRef,
  EntryRelation,
  FieldDefinition,
  FieldSemanticRole,
  LegacyReferenceProvenance,
  RelationDefinition,
  RelationMeaning,
} from './types'
import { catalogDisplayName } from './display'
import { TEMPORAL_ROLES } from './temporal-roles'

export const PROJECTION_FIELD_SEMANTIC_ROLES = [
  'avatar',
  'cover',
  'gallery',
  'flag',
  'header-image',
  'temporal-start',
  'temporal-end',
  'summary',
  'location',
  'major',
] as const satisfies readonly FieldSemanticRole[]

export const PROJECTION_RELATION_MEANINGS = [
  'participants',
  'membership',
  'hierarchy',
  'related',
] as const satisfies readonly RelationMeaning[]

export interface ProjectionSchemaInput {
  definitions: readonly EncyclopediaDefinition[]
  fieldDefinitions: readonly FieldDefinition[]
  relationDefinitions: readonly RelationDefinition[]
}

/**
 * Read-only, deterministic schema indexes used by every encyclopedia projection.
 * Index values are stable IDs so consumers cannot accidentally mutate schema rows through an index.
 */
export interface EncyclopediaProjectionSchema {
  definitions: readonly EncyclopediaDefinition[]
  fieldDefinitions: readonly FieldDefinition[]
  relationDefinitions: readonly RelationDefinition[]
  definitionById: ReadonlyMap<string, EncyclopediaDefinition>
  fieldDefinitionById: ReadonlyMap<string, FieldDefinition>
  relationDefinitionById: ReadonlyMap<string, RelationDefinition>
  fieldDefinitionIdsByDefinitionId: ReadonlyMap<string, readonly string[]>
  relationDefinitionIdsByFieldDefinitionId: ReadonlyMap<string, readonly string[]>
  definitionRankById: ReadonlyMap<string, number>
  fieldDefinitionRankById: ReadonlyMap<string, number>
  fieldDefinitionIdsBySemanticRole: ReadonlyMap<FieldSemanticRole, readonly string[]>
  fieldDefinitionIdsBySemanticRoleByDefinitionId: ReadonlyMap<
    string,
    ReadonlyMap<FieldSemanticRole, readonly string[]>
  >
  fieldDefinitionIdsByRelationMeaning: ReadonlyMap<RelationMeaning, readonly string[]>
  relationDefinitionIdsByMeaning: ReadonlyMap<RelationMeaning, readonly string[]>
}

export interface ProjectedDefinitionReference {
  id: string
  name?: string
  icon?: string
}

export interface ProjectedTemporalValue {
  start?: string
  end?: string
}

export interface ProjectedEntrySummary {
  ref: EntryRef
  title: string
  aliases: readonly string[]
  definition: ProjectedDefinitionReference
  summary?: string
  location?: string
  temporal?: ProjectedTemporalValue
  major?: boolean
  deleted: boolean
  order: number
  updatedAt: number
}

export interface ProjectedResolvedEntryEndpoint {
  state: 'resolved'
  entry: ProjectedEntrySummary
}

export interface ProjectedDeletedEntryEndpoint {
  state: 'deleted'
  entry: ProjectedEntrySummary
}

export interface ProjectedMissingEntryEndpoint {
  state: 'missing'
  entryId: string
  label?: string
  unresolved?: LegacyReferenceProvenance
}

export interface ProjectedUnresolvedEntryEndpoint {
  state: 'unresolved'
  label?: string
  unresolved?: LegacyReferenceProvenance
}

export type ProjectedSourceEndpoint =
  | ProjectedResolvedEntryEndpoint
  | ProjectedDeletedEntryEndpoint
  | ProjectedMissingEntryEndpoint

export type ProjectedTargetEndpoint =
  | ProjectedResolvedEntryEndpoint
  | ProjectedDeletedEntryEndpoint
  | ProjectedMissingEntryEndpoint
  | ProjectedUnresolvedEntryEndpoint

/** A canonical edge. Incoming indexes retain this source-to-target orientation. */
export interface ProjectedEntryRelation {
  id: string
  direction: 'source-to-target'
  sourceEntryId: string
  targetEntryId?: string
  source: ProjectedSourceEndpoint
  target: ProjectedTargetEndpoint
  fieldDefinitionId: string
  fieldLabel?: string
  relationDefinitionId?: string
  logicalRelationId?: string
  relationDefinitionLabel?: string
  meaning?: RelationMeaning
  targetLabel?: string
  relation?: string
  unresolved?: LegacyReferenceProvenance
  order: number
  deleted: boolean
  createdAt: number
  updatedAt: number
}

export interface ProjectedRelationIndexes {
  outgoingByEntryId: ReadonlyMap<string, readonly ProjectedEntryRelation[]>
  incomingByEntryId: ReadonlyMap<string, readonly ProjectedEntryRelation[]>
}

export interface EncyclopediaProjectionRows extends ProjectionSchemaInput {
  entries: readonly EncyclopediaEntry[]
  entryRelations: readonly EntryRelation[]
}

export interface EncyclopediaProjectionSnapshot extends ProjectedRelationIndexes {
  schema: EncyclopediaProjectionSchema
  entries: readonly ProjectedEntrySummary[]
  entryById: ReadonlyMap<string, ProjectedEntrySummary>
  relations: readonly ProjectedEntryRelation[]
  relationById: ReadonlyMap<string, ProjectedEntryRelation>
}

function compareStableId(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function compareOrder(left: number, right: number): number {
  const normalizedLeft = Number.isFinite(left) ? left : Number.POSITIVE_INFINITY
  const normalizedRight = Number.isFinite(right) ? right : Number.POSITIVE_INFINITY
  return normalizedLeft - normalizedRight
}

function compareDefinition(
  left: EncyclopediaDefinition,
  right: EncyclopediaDefinition,
): number {
  return compareOrder(left.order, right.order) || compareStableId(left.id, right.id)
}

function compareRankedId(
  left: string,
  right: string,
  rankById: ReadonlyMap<string, number>,
): number {
  const leftRank = rankById.get(left)
  const rightRank = rankById.get(right)
  if (leftRank !== undefined && rightRank !== undefined) return leftRank - rightRank
  if (leftRank !== undefined) return -1
  if (rightRank !== undefined) return 1
  return compareStableId(left, right)
}

function compareFieldDefinition(
  left: FieldDefinition,
  right: FieldDefinition,
  definitionRankById: ReadonlyMap<string, number>,
): number {
  return compareRankedId(
    left.encyclopediaDefinitionId,
    right.encyclopediaDefinitionId,
    definitionRankById,
  ) || compareOrder(left.order, right.order) || compareStableId(left.id, right.id)
}

function compareRelationDefinition(
  left: RelationDefinition,
  right: RelationDefinition,
  fieldRankById: ReadonlyMap<string, number>,
): number {
  return compareRankedId(left.fieldDefinitionId, right.fieldDefinitionId, fieldRankById)
    || compareStableId(left.id, right.id)
}

function createStringArrayIndex<Key extends string>(
  keys: readonly Key[],
): Map<Key, string[]> {
  return new Map(keys.map((key) => [key, []]))
}

function appendIndexValue<Key>(index: Map<Key, string[]>, key: Key, value: string): void {
  const values = index.get(key)
  if (values === undefined) index.set(key, [value])
  else values.push(value)
}

function readonlyStringArrayIndex<Key>(
  index: ReadonlyMap<Key, readonly string[]>,
): ReadonlyMap<Key, readonly string[]> {
  return new Map([...index].map(([key, values]) => [key, [...values]]))
}

/**
 * Compiles schema rows without I/O or label/ID inference. Callers choose which rows are active;
 * the query layer supplies non-deleted rows. All ordering ties are resolved by stable IDs.
 */
export function compileProjectionSchema(
  input: ProjectionSchemaInput,
): EncyclopediaProjectionSchema {
  const definitions = [...input.definitions].sort(compareDefinition)
  const definitionRankById = new Map(definitions.map((definition, index) => [definition.id, index]))
  const fieldDefinitions = [...input.fieldDefinitions].sort((left, right) =>
    compareFieldDefinition(left, right, definitionRankById))
  const fieldRankById = new Map(fieldDefinitions.map((field, index) => [field.id, index]))
  const relationDefinitions = [...input.relationDefinitions].sort((left, right) =>
    compareRelationDefinition(left, right, fieldRankById))

  const definitionById = new Map(definitions.map((definition) => [definition.id, definition]))
  const fieldDefinitionById = new Map(fieldDefinitions.map((field) => [field.id, field]))
  const relationDefinitionById = new Map(
    relationDefinitions.map((definition) => [definition.id, definition]),
  )

  const fieldDefinitionIdsByDefinitionId = new Map<string, string[]>()
  const roleIds = createStringArrayIndex(PROJECTION_FIELD_SEMANTIC_ROLES)
  const roleIdsByDefinition = new Map<string, Map<FieldSemanticRole, string[]>>()
  const fieldIdsByMeaning = createStringArrayIndex(PROJECTION_RELATION_MEANINGS)

  for (const definition of definitions) {
    fieldDefinitionIdsByDefinitionId.set(definition.id, [])
    roleIdsByDefinition.set(
      definition.id,
      createStringArrayIndex(PROJECTION_FIELD_SEMANTIC_ROLES),
    )
  }

  for (const field of fieldDefinitions) {
    appendIndexValue(
      fieldDefinitionIdsByDefinitionId,
      field.encyclopediaDefinitionId,
      field.id,
    )
    const role = field.metadata?.semanticRole
    if (role !== undefined) {
      appendIndexValue(roleIds, role, field.id)
      let scopedRoles = roleIdsByDefinition.get(field.encyclopediaDefinitionId)
      if (scopedRoles === undefined) {
        scopedRoles = createStringArrayIndex(PROJECTION_FIELD_SEMANTIC_ROLES)
        roleIdsByDefinition.set(field.encyclopediaDefinitionId, scopedRoles)
      }
      appendIndexValue(scopedRoles, role, field.id)
    }
    const meaning = field.metadata?.relationMeaning
    if (meaning !== undefined) appendIndexValue(fieldIdsByMeaning, meaning, field.id)
  }

  const relationDefinitionIdsByFieldDefinitionId = new Map<string, string[]>()
  const relationDefinitionIdsByMeaning = createStringArrayIndex(PROJECTION_RELATION_MEANINGS)
  for (const field of fieldDefinitions) relationDefinitionIdsByFieldDefinitionId.set(field.id, [])
  for (const definition of relationDefinitions) {
    appendIndexValue(
      relationDefinitionIdsByFieldDefinitionId,
      definition.fieldDefinitionId,
      definition.id,
    )
    const meaning = definition.metadata?.meaning
    if (meaning !== undefined) {
      appendIndexValue(relationDefinitionIdsByMeaning, meaning, definition.id)
    }
  }

  return {
    definitions,
    fieldDefinitions,
    relationDefinitions,
    definitionById,
    fieldDefinitionById,
    relationDefinitionById,
    fieldDefinitionIdsByDefinitionId: readonlyStringArrayIndex(
      fieldDefinitionIdsByDefinitionId,
    ),
    relationDefinitionIdsByFieldDefinitionId: readonlyStringArrayIndex(
      relationDefinitionIdsByFieldDefinitionId,
    ),
    definitionRankById,
    fieldDefinitionRankById: fieldRankById,
    fieldDefinitionIdsBySemanticRole: readonlyStringArrayIndex(roleIds),
    fieldDefinitionIdsBySemanticRoleByDefinitionId: new Map(
      [...roleIdsByDefinition].map(([definitionId, roles]) => [
        definitionId,
        readonlyStringArrayIndex(roles),
      ]),
    ),
    fieldDefinitionIdsByRelationMeaning: readonlyStringArrayIndex(fieldIdsByMeaning),
    relationDefinitionIdsByMeaning: readonlyStringArrayIndex(relationDefinitionIdsByMeaning),
  }
}

function fieldIdsForRole(
  schema: EncyclopediaProjectionSchema,
  definitionId: string,
  role: FieldSemanticRole,
): readonly string[] {
  return schema.fieldDefinitionIdsBySemanticRoleByDefinitionId.get(definitionId)?.get(role) ?? []
}

function textValues(entry: EncyclopediaEntry, fieldDefinitionId: string): readonly string[] {
  const value = entry.values[fieldDefinitionId]
  if (value?.type !== 'text') return []
  const values = Array.isArray(value.value) ? value.value : [value.value]
  return values.filter((item) => item.trim() !== '')
}

function firstRoleText(
  entry: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
  role: FieldSemanticRole,
): string | undefined {
  for (const fieldDefinitionId of fieldIdsForRole(
    schema,
    entry.encyclopediaDefinitionId,
    role,
  )) {
    const first = textValues(entry, fieldDefinitionId)[0]
    if (first !== undefined) return first
  }
  return undefined
}

function parseBooleanText(value: string): boolean | undefined {
  switch (value.trim().toLocaleLowerCase()) {
    case 'true':
    case '1':
    case 'yes':
    case 'y':
    case '是':
      return true
    case 'false':
    case '0':
    case 'no':
    case 'n':
    case '否':
      return false
    default:
      return undefined
  }
}

function firstRoleBoolean(
  entry: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
  role: FieldSemanticRole,
): boolean | undefined {
  for (const fieldDefinitionId of fieldIdsForRole(
    schema,
    entry.encyclopediaDefinitionId,
    role,
  )) {
    for (const value of textValues(entry, fieldDefinitionId)) {
      const parsed = parseBooleanText(value)
      if (parsed !== undefined) return parsed
    }
  }
  return undefined
}

/**
 * Projects only explicit semanticRole metadata; labels and built-in IDs are never inspected.
 *
 * 时间语义重复（同一分类里有 2 个「开始」或 2 个「结束」）时**不产出 temporal**：
 * 时间线要把条目放到轴上必须能唯一确定起止，猜一个是最糟的选择 —— 早先「取第一个」
 * 会把另一个字段的值静默丢掉。
 */
export function projectEntrySummary(
  entry: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
): ProjectedEntrySummary {
  const definition = schema.definitionById.get(entry.encyclopediaDefinitionId)
  const summary = firstRoleText(entry, schema, 'summary')
  const location = firstRoleText(entry, schema, 'location')
  const ambiguousTemporal = TEMPORAL_ROLES.some(
    (role) => fieldIdsForRole(schema, entry.encyclopediaDefinitionId, role).length > 1,
  )
  const temporalStart = ambiguousTemporal
    ? undefined
    : firstRoleText(entry, schema, 'temporal-start')
  const temporalEnd = ambiguousTemporal
    ? undefined
    : firstRoleText(entry, schema, 'temporal-end')
  const major = firstRoleBoolean(entry, schema, 'major')
  const temporal = temporalStart === undefined && temporalEnd === undefined
    ? undefined
    : {
        ...(temporalStart === undefined ? {} : { start: temporalStart }),
        ...(temporalEnd === undefined ? {} : { end: temporalEnd }),
      }

  return {
    ref: {
      definitionId: entry.encyclopediaDefinitionId,
      entryId: entry.id,
    },
    title: entry.title,
    aliases: [...entry.aliases],
    definition: {
      id: entry.encyclopediaDefinitionId,
      ...(definition === undefined ? {} : { name: catalogDisplayName(definition) }),
      ...(definition?.icon === undefined ? {} : { icon: definition.icon }),
    },
    ...(summary === undefined ? {} : { summary }),
    ...(location === undefined ? {} : { location }),
    ...(temporal === undefined ? {} : { temporal }),
    ...(major === undefined ? {} : { major }),
    deleted: entry.deleted,
    order: entry.order,
    updatedAt: entry.updatedAt,
  }
}

function compareEntry(
  left: EncyclopediaEntry,
  right: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
): number {
  return compareRankedId(
    left.encyclopediaDefinitionId,
    right.encyclopediaDefinitionId,
    schema.definitionRankById,
  ) || compareOrder(left.order, right.order) || compareStableId(left.id, right.id)
}

export function projectEntrySummaries(
  entries: readonly EncyclopediaEntry[],
  schema: EncyclopediaProjectionSchema,
): readonly ProjectedEntrySummary[] {
  return [...entries]
    .sort((left, right) => compareEntry(left, right, schema))
    .map((entry) => projectEntrySummary(entry, schema))
}

function endpointForEntryId(
  entryId: string,
  entriesById: ReadonlyMap<string, EncyclopediaEntry>,
  schema: EncyclopediaProjectionSchema,
  missing: Omit<ProjectedMissingEntryEndpoint, 'state' | 'entryId'> = {},
): ProjectedSourceEndpoint {
  const entry = entriesById.get(entryId)
  if (entry === undefined) return { state: 'missing', entryId, ...missing }
  const summary = projectEntrySummary(entry, schema)
  return entry.deleted
    ? { state: 'deleted', entry: summary }
    : { state: 'resolved', entry: summary }
}

function targetEndpoint(
  relation: EntryRelation,
  entriesById: ReadonlyMap<string, EncyclopediaEntry>,
  schema: EncyclopediaProjectionSchema,
): ProjectedTargetEndpoint {
  if (relation.targetEntryId === undefined) {
    return {
      state: 'unresolved',
      ...(relation.targetLabel === undefined ? {} : { label: relation.targetLabel }),
      ...(relation.unresolved === undefined ? {} : { unresolved: relation.unresolved }),
    }
  }
  return endpointForEntryId(relation.targetEntryId, entriesById, schema, {
    ...(relation.targetLabel === undefined ? {} : { label: relation.targetLabel }),
    ...(relation.unresolved === undefined ? {} : { unresolved: relation.unresolved }),
  })
}

function relationDefinitionFor(
  relation: EntryRelation,
  schema: EncyclopediaProjectionSchema,
): RelationDefinition | undefined {
  if (relation.relationDefinitionId !== undefined) {
    return schema.relationDefinitionById.get(relation.relationDefinitionId)
  }
  const candidateIds = schema.relationDefinitionIdsByFieldDefinitionId.get(
    relation.fieldDefinitionId,
  ) ?? []
  return candidateIds.length === 1
    ? schema.relationDefinitionById.get(candidateIds[0] ?? '')
    : undefined
}

/** Preserves the stored source -> target direction and every target resolution state. */
export function projectNormalizedRelation(
  relation: EntryRelation,
  schema: EncyclopediaProjectionSchema,
  entriesById: ReadonlyMap<string, EncyclopediaEntry>,
): ProjectedEntryRelation {
  const fieldDefinition = schema.fieldDefinitionById.get(relation.fieldDefinitionId)
  const relationDefinition = relationDefinitionFor(relation, schema)
  const meaning = relationDefinition?.metadata?.meaning
    ?? fieldDefinition?.metadata?.relationMeaning

  return {
    id: relation.id,
    direction: 'source-to-target',
    sourceEntryId: relation.sourceEntryId,
    ...(relation.targetEntryId === undefined ? {} : { targetEntryId: relation.targetEntryId }),
    source: endpointForEntryId(relation.sourceEntryId, entriesById, schema),
    target: targetEndpoint(relation, entriesById, schema),
    fieldDefinitionId: relation.fieldDefinitionId,
    ...(fieldDefinition === undefined ? {} : { fieldLabel: fieldDefinition.label }),
    ...(relation.relationDefinitionId === undefined
      ? {}
      : { relationDefinitionId: relation.relationDefinitionId }),
    ...(relation.logicalRelationId === undefined
      ? {}
      : { logicalRelationId: relation.logicalRelationId }),
    ...(relationDefinition === undefined
      ? {}
      : { relationDefinitionLabel: relationDefinition.label }),
    ...(meaning === undefined ? {} : { meaning }),
    ...(relation.targetLabel === undefined ? {} : { targetLabel: relation.targetLabel }),
    ...(relation.relation === undefined ? {} : { relation: relation.relation }),
    ...(relation.unresolved === undefined ? {} : { unresolved: relation.unresolved }),
    order: relation.order,
    deleted: relation.deleted,
    createdAt: relation.createdAt,
    updatedAt: relation.updatedAt,
  }
}

/** Short compatibility name for consumers that do not need to mention normalization. */
export function projectRelation(
  relation: EntryRelation,
  schema: EncyclopediaProjectionSchema,
  entriesById: ReadonlyMap<string, EncyclopediaEntry>,
): ProjectedEntryRelation {
  return projectNormalizedRelation(relation, schema, entriesById)
}

function compareRawRelation(
  left: EntryRelation,
  right: EntryRelation,
  schema: EncyclopediaProjectionSchema,
): number {
  return compareStableId(left.sourceEntryId, right.sourceEntryId)
    || compareRankedId(
      left.fieldDefinitionId,
      right.fieldDefinitionId,
      schema.fieldDefinitionRankById,
    )
    || compareOrder(left.order, right.order)
    || compareStableId(left.id, right.id)
}

export function projectNormalizedRelations(
  relations: readonly EntryRelation[],
  schema: EncyclopediaProjectionSchema,
  entries: readonly EncyclopediaEntry[],
): readonly ProjectedEntryRelation[] {
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]))
  return [...relations]
    .sort((left, right) => compareRawRelation(left, right, schema))
    .map((relation) => projectNormalizedRelation(relation, schema, entriesById))
}

export function projectRelations(
  relations: readonly EntryRelation[],
  schema: EncyclopediaProjectionSchema,
  entries: readonly EncyclopediaEntry[],
): readonly ProjectedEntryRelation[] {
  return projectNormalizedRelations(relations, schema, entries)
}

function appendRelationIndex(
  index: Map<string, ProjectedEntryRelation[]>,
  entryId: string,
  relation: ProjectedEntryRelation,
): void {
  const values = index.get(entryId)
  if (values === undefined) index.set(entryId, [relation])
  else values.push(relation)
}

/** Builds incoming edges from canonical outgoing rows; it performs no database reads. */
export function indexProjectedRelations(
  relations: readonly ProjectedEntryRelation[],
  schema?: Pick<EncyclopediaProjectionSchema, 'fieldDefinitionRankById'>,
): ProjectedRelationIndexes {
  const ordered = [...relations].sort((left, right) =>
    compareStableId(left.sourceEntryId, right.sourceEntryId)
    || (schema === undefined
      ? compareStableId(left.fieldDefinitionId, right.fieldDefinitionId)
      : compareRankedId(
          left.fieldDefinitionId,
          right.fieldDefinitionId,
          schema.fieldDefinitionRankById,
        ))
    || compareOrder(left.order, right.order)
    || compareStableId(left.id, right.id))
  const outgoing = new Map<string, ProjectedEntryRelation[]>()
  const incoming = new Map<string, ProjectedEntryRelation[]>()
  for (const relation of ordered) {
    appendRelationIndex(outgoing, relation.sourceEntryId, relation)
    if (relation.targetEntryId !== undefined) {
      appendRelationIndex(incoming, relation.targetEntryId, relation)
    }
  }
  return {
    outgoingByEntryId: new Map(
      [...outgoing].map(([entryId, values]) => [entryId, [...values]]),
    ),
    incomingByEntryId: new Map(
      [...incoming].map(([entryId, values]) => [entryId, [...values]]),
    ),
  }
}

/**
 * Pure snapshot compiler. Public entries and edges are active; all entry rows remain available
 * during edge projection so a deleted target is distinct from an absent target.
 */
export function buildProjectionSnapshot(
  rows: EncyclopediaProjectionRows,
): EncyclopediaProjectionSnapshot {
  const schema = compileProjectionSchema({
    definitions: rows.definitions.filter((definition) => !definition.deleted),
    fieldDefinitions: rows.fieldDefinitions.filter((field) => !field.deleted),
    relationDefinitions: rows.relationDefinitions.filter((definition) => !definition.deleted),
  })
  // Entries of a deleted catalog must not surface anywhere: they lose their definition, so the
  // graph would otherwise show orphan cards with an empty category name.
  const activeDefinitionIds = new Set(schema.definitions.map((definition) => definition.id))
  const activeEntries = rows.entries.filter(
    (entry) => !entry.deleted && activeDefinitionIds.has(entry.encyclopediaDefinitionId),
  )
  const entries = projectEntrySummaries(activeEntries, schema)
  const entryById = new Map(entries.map((entry) => [entry.ref.entryId, entry]))
  const relations = projectNormalizedRelations(
    rows.entryRelations.filter((relation) => !relation.deleted),
    schema,
    rows.entries,
  )
  const relationById = new Map(relations.map((relation) => [relation.id, relation]))
  const indexes = indexProjectedRelations(relations, schema)

  return {
    schema,
    entries,
    entryById,
    relations,
    relationById,
    ...indexes,
  }
}
