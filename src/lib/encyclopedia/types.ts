/**
 * `time` stores the same text value as `text` but is projected onto the timeline through its
 * temporal semantic role, so no separate value shape is introduced.
 */
export type FieldType = 'text' | 'image' | 'relation' | 'time'
export type FieldCardinality = 'one' | 'many'

/** Stable semantics consumed by views without inspecting labels or built-in IDs. */
export type FieldSemanticRole =
  | 'avatar'
  | 'cover'
  | 'gallery'
  | 'flag'
  | 'header-image'
  | 'temporal-start'
  | 'temporal-end'
  | 'summary'
  | 'location'
  | 'major'

/** Stable relation meaning. Direction is always source entry -> target entry. */
export type RelationMeaning =
  | 'participants'
  | 'membership'
  | 'hierarchy'
  | 'related'

/** Optional stable two-slot layout identity; existing fields without it are never rewritten. */
export interface FieldLayoutMetadata {
  rowId: string
  slot: 0 | 1
}

/** Known metadata is typed while custom/legacy metadata remains lossless and extensible. */
export interface FieldDefinitionMetadata {
  semanticRole?: FieldSemanticRole
  relationMeaning?: RelationMeaning
  layout?: FieldLayoutMetadata
  [key: string]: unknown
}

export interface RelationDefinitionMetadata {
  meaning?: RelationMeaning
  [key: string]: unknown
}

/** A named field group embedded in an encyclopedia definition. */
export interface SectionDefinition {
  id: string
  title: string
  order: number
  /** Schema-only tombstone. Existing sections without this property remain active. */
  deleted?: boolean
}

/** One ordinary encyclopedia/catalog definition. */
export type BaseFieldKey = 'title' | 'aliases' | 'header'

/**
 * Per-catalog configuration for the intrinsic base rows.
 * Absent `baseFields` means the historical default: all three rows, default labels.
 * Hiding a row only changes the editor surface; the stored value stays untouched.
 */
export interface BaseFieldConfig {
  key: BaseFieldKey
  label: string
  hidden?: boolean
}

export interface EncyclopediaDefinition {
  id: string
  name: string
  icon?: string
  order: number
  sections: SectionDefinition[]
  baseFields?: BaseFieldConfig[]
  createdAt: number
  updatedAt: number
  deleted: boolean
  legacy?: {
    kind: 'builtin' | 'custom-category'
    id: string
    placeholder?: boolean
  }
}

/** Compatibility vocabulary: catalogs are encyclopedia definitions in the unified model. */
export type CatalogDefinition = EncyclopediaDefinition

/** A separately indexed field belonging to a definition and one of its embedded sections. */
export interface FieldDefinition {
  id: string
  encyclopediaDefinitionId: string
  sectionId: string
  label: string
  type: FieldType
  cardinality: FieldCardinality
  order: number
  targetDefinitionIds?: string[]
  createdAt: number
  updatedAt: number
  deleted: boolean
  metadata?: FieldDefinitionMetadata
}

export interface LegacyReferenceProvenance {
  targetType?: string
  targetId?: string | number
  targetLabel?: string
}

/** Canonical identity for an entry within its definition. */
export interface EntryRef {
  definitionId: string
  entryId: string
}

/** Generic reference projection used by forms and relation fields. */
export interface EntryReference {
  entryId?: string
  label?: string
  relation?: string
  unresolved?: LegacyReferenceProvenance
}

export interface TextFieldValue {
  type: 'text'
  value: string | string[]
}

export interface ImageValue {
  url: string
  caption?: string
  role?: string
}

export interface ImageFieldValue {
  type: 'image'
  value: ImageValue[]
}

/** Relation values are normalized to entryRelations when persisted. */
export interface RelationFieldValue {
  type: 'relation'
  value: EntryReference[]
}

export type FieldValue = TextFieldValue | ImageFieldValue | RelationFieldValue
export type StoredFieldValue = TextFieldValue | ImageFieldValue

/** Fixed base information plus non-relation configurable values. */
export interface EncyclopediaEntry {
  id: string
  encyclopediaDefinitionId: string
  title: string
  aliases: string[]
  header?: string
  body: string
  values: Record<string, StoredFieldValue>
  tagIds: Array<string | number>
  graphPosition?: { x: number; y: number }
  order: number
  createdAt: number
  updatedAt: number
  deleted: boolean
  legacy?: {
    table: 'characters' | 'events' | 'countries' | 'worldEntries'
    id: number
  }
}

/** Optional semantics shared by relation edges produced by one relation field. */
export interface RelationDefinition {
  id: string
  encyclopediaDefinitionId: string
  fieldDefinitionId: string
  label: string
  targetDefinitionIds?: string[]
  metadata?: RelationDefinitionMetadata
  createdAt: number
  updatedAt: number
  deleted: boolean
}

/**
 * A normalized relation edge. fieldDefinitionId always identifies the field that produced it.
 * An unresolved legacy target keeps provenance instead of being discarded or guessed.
 */
export interface EntryRelation {
  id: string
  sourceEntryId: string
  fieldDefinitionId: string
  relationDefinitionId?: string
  /** 两条自动互写关系行共享的稳定逻辑关系 id；旧数据可以没有。 */
  logicalRelationId?: string
  targetEntryId?: string
  targetLabel?: string
  relation?: string
  unresolved?: LegacyReferenceProvenance
  order: number
  createdAt: number
  updatedAt: number
  deleted: boolean
  legacy?: {
    sourceTable: 'characters' | 'events' | 'countries' | 'worldEntries'
    sourceId: number
  }
}

export interface EntryAggregate {
  entry: EncyclopediaEntry
  outgoingRelations: EntryRelation[]
}

export interface DefinitionBundle {
  definition: EncyclopediaDefinition
  fieldDefinitions: FieldDefinition[]
  relationDefinitions: RelationDefinition[]
}

/** Canonical workspace routing contract; special views remain explicitly named. */
export type WorkspaceRoute =
  | { kind: 'definition-list'; definitionId: string }
  | { kind: 'entry-editor'; ref: EntryRef }
  | { kind: 'special'; view: 'dashboard' | 'timeline' | 'relations' | 'album' | 'trash' }

export interface EncyclopediaMigrationMarker {
  id: string
  version: number
  completedAt: number
  report: EncyclopediaMigrationReport
}

export interface EncyclopediaMigrationConservation {
  legacyEntriesRead: number
  definitionsPlanned: number
  fieldDefinitionsPlanned: number
  relationDefinitionsPlanned: number
  entriesPlanned: number
  entryRelationsPlanned: number
  definitionsExisting: number
  fieldDefinitionsExisting: number
  relationDefinitionsExisting: number
  entriesExisting: number
  entryRelationsExisting: number
  existingRowsRetained: number
  unresolvedRelationEdges: number
  nonRelationValuesPlanned: number
  orphanValuesRetained: number
}

export interface EncyclopediaMigrationConflicts {
  definitions: number
  fieldDefinitions: number
  relationDefinitions: number
  entries: number
  entryRelations: number
}

export interface EncyclopediaMigrationAdded {
  definitions: number
  fieldDefinitions: number
  relationDefinitions: number
  entries: number
  entryRelations: number
}

export interface EncyclopediaMigrationReport {
  conservation: EncyclopediaMigrationConservation
  conflicts: EncyclopediaMigrationConflicts
  added: EncyclopediaMigrationAdded
}

export type NewEncyclopediaDefinition = Omit<
  EncyclopediaDefinition,
  'id' | 'createdAt' | 'updatedAt' | 'deleted'
> & { id?: string }

export type NewFieldDefinition = Omit<
  FieldDefinition,
  'id' | 'createdAt' | 'updatedAt' | 'deleted'
> & { id?: string }

export type NewEncyclopediaEntry = Omit<
  EncyclopediaEntry,
  'id' | 'createdAt' | 'updatedAt' | 'deleted'
> & { id?: string }

export type NewRelationDefinition = Omit<
  RelationDefinition,
  'id' | 'createdAt' | 'updatedAt' | 'deleted'
> & { id?: string }

export type NewEntryRelation = Omit<
  EntryRelation,
  'id' | 'createdAt' | 'updatedAt' | 'deleted'
> & { id?: string }
