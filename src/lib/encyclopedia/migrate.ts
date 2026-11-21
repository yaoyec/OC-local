import { db, type OCStudioDB } from '@/lib/db'
import { getCategories } from '@/lib/fields'
import type { CustomCategory } from '@/lib/fields/types'
import type { Character, Country, Event, WorldEntry } from '@/types'
import { createDefaultEncyclopediaSeed } from './defaults'
import {
  characterToEncyclopediaEntry,
  countryToEncyclopediaEntry,
  eventToEncyclopediaEntry,
  worldEntryToEncyclopediaEntry,
  type ConvertedLegacyEntry,
} from './legacy-convert'
import { legacyCategoryToEncyclopediaSeed, type LegacyCustomCategory } from './legacy-category'
import { fieldIdsByLegacyKey } from './legacy-values'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EncyclopediaMigrationAdded,
  EncyclopediaMigrationConflicts,
  EncyclopediaMigrationReport,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from './types'

/** 转换输入：一律是内存里的旧实体，不再经由 legacy 四表 */
export interface LegacySources {
  characters: Character[]
  events: Event[]
  countries: Country[]
  worldEntries: WorldEntry[]
}

export interface UnifiedPlan {
  definitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  relationDefinitions: RelationDefinition[]
  entries: EncyclopediaEntry[]
  entryRelations: EntryRelation[]
  legacyEntriesRead: number
}

export type EncyclopediaMigrationStatus = 'completed' | 'already-completed' | 'check'

export interface EncyclopediaMigrationResult {
  status: EncyclopediaMigrationStatus
  report: EncyclopediaMigrationReport
  definitionsAdded: number
  fieldDefinitionsAdded: number
  relationDefinitionsAdded: number
  entriesAdded: number
  entryRelationsAdded: number
}

interface ExistingIds {
  definitions: Set<string>
  fieldDefinitions: Set<string>
  relationDefinitions: Set<string>
  entries: Set<string>
  entryRelations: Set<string>
}

function missingRows<T extends { id: string }>(existing: ReadonlySet<string>, rows: readonly T[]): T[] {
  return rows.filter((row) => !existing.has(row.id))
}

function conflictCount<T extends { id: string }>(
  existing: ReadonlySet<string>,
  rows: readonly T[],
): number {
  return rows.filter((row) => existing.has(row.id)).length
}

function normalizeDanglingTargets(
  relations: readonly EntryRelation[],
  entries: readonly EncyclopediaEntry[],
): EntryRelation[] {
  const entryIds = new Set(entries.map((entry) => entry.id))
  return relations.map((relation) => {
    if (relation.targetEntryId === undefined || entryIds.has(relation.targetEntryId)) return relation
    const targetId = relation.targetEntryId
    const parts = targetId.split(':')
    const numericTargetId = Number(parts.at(-1))
    const withoutTarget = { ...relation }
    delete withoutTarget.targetEntryId
    return {
      ...withoutTarget,
      unresolved: {
        ...(relation.unresolved ?? {}),
        ...(relation.unresolved?.targetType !== undefined
          ? {}
          : parts.length >= 3 && parts[1] !== undefined
            ? { targetType: parts[1] }
            : {}),
        ...(relation.unresolved?.targetId !== undefined
          ? {}
          : { targetId: Number.isFinite(numericTargetId) ? numericTargetId : targetId }),
        ...(relation.unresolved?.targetLabel !== undefined || relation.targetLabel === undefined
          ? {}
          : { targetLabel: relation.targetLabel }),
      },
    }
  })
}

function inferredRelationDefinition(field: FieldDefinition, now: number): RelationDefinition {
  return {
    id: `relation-definition:${field.id}`,
    encyclopediaDefinitionId: field.encyclopediaDefinitionId,
    fieldDefinitionId: field.id,
    label: field.label,
    ...(field.targetDefinitionIds === undefined
      ? {}
      : { targetDefinitionIds: [...field.targetDefinitionIds] }),
    ...(field.metadata?.relationMeaning === undefined
      ? {}
      : { metadata: { meaning: field.metadata.relationMeaning } }),
    createdAt: now,
    updatedAt: now,
    deleted: false,
  }
}

function placeholderDefinition(id: string, now: number): EncyclopediaDefinition {
  return {
    id,
    // Never store the stable id as a label; it would leak into the sidebar and relation menus.
    name: '未命名分类',
    order: Number.MAX_SAFE_INTEGER,
    sections: [],
    createdAt: now,
    updatedAt: now,
    deleted: false,
    legacy: { kind: 'custom-category', id, placeholder: true },
  }
}

/**
 * 旧实体 → 统一模型（**纯函数**，不读也不写数据库）。
 *
 * 输入来自笔记扫描或备份文件；legacy 四表已经退役，任何调用方都不再经由 Dexie 中转。
 */
export function buildUnifiedPlan(
  sources: LegacySources,
  categories: readonly LegacyCustomCategory[] = getCategories(),
  now: number = Date.now(),
): UnifiedPlan {
  const { characters, events, countries, worldEntries } = sources
  // Preset vocabulary is only justified where legacy rows exist; untouched catalogs stay empty.
  const defaults = createDefaultEncyclopediaSeed(now, {
    includeFieldVocabularyFor: (definitionId) => {
      switch (definitionId) {
        case 'def_character':
          return characters.length > 0
        case 'def_event':
          return events.length > 0
        case 'def_country':
          return countries.length > 0
        case 'def_world':
          return worldEntries.length > 0
      }
    },
  })
  const categorySeeds = categories.map((category) => legacyCategoryToEncyclopediaSeed(category, now))
  const definitions: EncyclopediaDefinition[] = [
    ...defaults.definitions,
    ...categorySeeds.map((seed) => seed.definition),
  ]

  const categoriesById = new Map(categories.map((category) => [category.id, category]))
  const converted: ConvertedLegacyEntry[] = [
    ...characters.map(characterToEncyclopediaEntry),
    ...events.map(eventToEncyclopediaEntry),
    ...countries.map(countryToEncyclopediaEntry),
    ...worldEntries.map((entry) => {
      const category = entry.collectionId === undefined ? undefined : categoriesById.get(entry.collectionId)
      return worldEntryToEncyclopediaEntry(
        entry,
        category === undefined ? undefined : fieldIdsByLegacyKey(category as unknown as CustomCategory),
      )
    }),
  ]

  // Only fields that actually carry data survive: an empty preset is noise, not information.
  const usedFieldIds = new Set<string>()
  for (const item of converted) {
    for (const fieldId of Object.keys(item.entry.values)) usedFieldIds.add(fieldId)
    for (const relation of item.relations) usedFieldIds.add(relation.fieldDefinitionId)
  }
  const seededFieldDefinitions = [
    ...defaults.fieldDefinitions,
    ...categorySeeds.flatMap((seed) => seed.fieldDefinitions),
  ]
  const fieldDefinitions = seededFieldDefinitions.filter((field) => usedFieldIds.has(field.id))
  const retainedFieldIds = new Set(fieldDefinitions.map((field) => field.id))
  const retainedSectionIds = new Set(fieldDefinitions.map((field) => field.sectionId))
  const retainedDefinitions = definitions.map((definition) => ({
    ...definition,
    sections: definition.sections.filter((section) => retainedSectionIds.has(section.id)),
  }))
  const relationDefinitionsById = new Map<string, RelationDefinition>()
  for (const field of fieldDefinitions) {
    if (field.type !== 'relation' || !retainedFieldIds.has(field.id)) continue
    const definition = inferredRelationDefinition(field, now)
    if (!relationDefinitionsById.has(definition.id)) relationDefinitionsById.set(definition.id, definition)
  }

  const knownDefinitionIds = new Set(retainedDefinitions.map((definition) => definition.id))
  for (const item of converted) {
    const id = item.entry.encyclopediaDefinitionId
    if (!knownDefinitionIds.has(id)) {
      retainedDefinitions.push(placeholderDefinition(id, now))
      knownDefinitionIds.add(id)
    }
  }
  const entries = converted.map((item) => item.entry)
  return {
    definitions: retainedDefinitions,
    fieldDefinitions,
    relationDefinitions: [...relationDefinitionsById.values()],
    entries,
    entryRelations: normalizeDanglingTargets(converted.flatMap((item) => item.relations), entries),
    legacyEntriesRead: characters.length + events.length + countries.length + worldEntries.length,
  }
}

async function readExistingIds(database: OCStudioDB): Promise<ExistingIds> {
  const [definitions, fieldDefinitions, relationDefinitions, entries, entryRelations] = await Promise.all([
    database.encyclopediaDefinitions.toCollection().primaryKeys(),
    database.fieldDefinitions.toCollection().primaryKeys(),
    database.relationDefinitions.toCollection().primaryKeys(),
    database.entries.toCollection().primaryKeys(),
    database.entryRelations.toCollection().primaryKeys(),
  ])
  return {
    definitions: new Set(definitions),
    fieldDefinitions: new Set(fieldDefinitions),
    relationDefinitions: new Set(relationDefinitions),
    entries: new Set(entries),
    entryRelations: new Set(entryRelations),
  }
}

function emptyAdded(): EncyclopediaMigrationAdded {
  return {
    definitions: 0,
    fieldDefinitions: 0,
    relationDefinitions: 0,
    entries: 0,
    entryRelations: 0,
  }
}

function reportFor(
  plan: UnifiedPlan,
  existing: ExistingIds,
  added: EncyclopediaMigrationAdded,
): EncyclopediaMigrationReport {
  const definedFieldIds = new Set(plan.fieldDefinitions.map((field) => field.id))
  const orphanValuesRetained = plan.entries.reduce(
    (count, entry) => count + Object.keys(entry.values).filter((fieldId) => !definedFieldIds.has(fieldId)).length,
    0,
  )
  const conflictsReport: EncyclopediaMigrationConflicts = {
    definitions: conflictCount(existing.definitions, plan.definitions),
    fieldDefinitions: conflictCount(existing.fieldDefinitions, plan.fieldDefinitions),
    relationDefinitions: conflictCount(existing.relationDefinitions, plan.relationDefinitions),
    entries: conflictCount(existing.entries, plan.entries),
    entryRelations: conflictCount(existing.entryRelations, plan.entryRelations),
  }
  return {
    conservation: {
      legacyEntriesRead: plan.legacyEntriesRead,
      definitionsPlanned: plan.definitions.length,
      fieldDefinitionsPlanned: plan.fieldDefinitions.length,
      relationDefinitionsPlanned: plan.relationDefinitions.length,
      entriesPlanned: plan.entries.length,
      entryRelationsPlanned: plan.entryRelations.length,
      definitionsExisting: existing.definitions.size,
      fieldDefinitionsExisting: existing.fieldDefinitions.size,
      relationDefinitionsExisting: existing.relationDefinitions.size,
      entriesExisting: existing.entries.size,
      entryRelationsExisting: existing.entryRelations.size,
      existingRowsRetained:
        conflictsReport.definitions
        + conflictsReport.fieldDefinitions
        + conflictsReport.relationDefinitions
        + conflictsReport.entries
        + conflictsReport.entryRelations,
      unresolvedRelationEdges: plan.entryRelations.filter((relation) => relation.targetEntryId === undefined).length,
      nonRelationValuesPlanned: plan.entries.reduce(
        (count, entry) => count + Object.keys(entry.values).length,
        0,
      ),
      orphanValuesRetained,
    },
    conflicts: conflictsReport,
    added,
  }
}

function resultFor(
  status: EncyclopediaMigrationStatus,
  report: EncyclopediaMigrationReport,
): EncyclopediaMigrationResult {
  return {
    status,
    report,
    definitionsAdded: report.added.definitions,
    fieldDefinitionsAdded: report.added.fieldDefinitions,
    relationDefinitionsAdded: report.added.relationDefinitions,
    entriesAdded: report.added.entries,
    entryRelationsAdded: report.added.entryRelations,
  }
}

/**
 * 把计划写进统一表（**幂等**：已存在的 id 跳过）。
 *
 * 语义上等价于原来的 `ensureEncyclopediaData`，但不再读 legacy 表、也不再写迁移标记表。
 */
export async function commitUnifiedPlan(
  plan: UnifiedPlan,
  database: OCStudioDB = db,
): Promise<EncyclopediaMigrationResult> {
  return database.transaction(
    'rw',
    [
      database.encyclopediaDefinitions,
      database.fieldDefinitions,
      database.relationDefinitions,
      database.entries,
      database.entryRelations,
    ],
    async () => {
      const existing = await readExistingIds(database)
      const newDefinitions = missingRows(existing.definitions, plan.definitions)
      const newFieldDefinitions = missingRows(existing.fieldDefinitions, plan.fieldDefinitions)
      const newRelationDefinitions = missingRows(existing.relationDefinitions, plan.relationDefinitions)
      const newEntries = missingRows(existing.entries, plan.entries)
      const newEntryRelations = missingRows(existing.entryRelations, plan.entryRelations)
      const added: EncyclopediaMigrationAdded = {
        definitions: newDefinitions.length,
        fieldDefinitions: newFieldDefinitions.length,
        relationDefinitions: newRelationDefinitions.length,
        entries: newEntries.length,
        entryRelations: newEntryRelations.length,
      }
      const report = reportFor(plan, existing, added)
      if (newDefinitions.length > 0) await database.encyclopediaDefinitions.bulkAdd(newDefinitions)
      if (newFieldDefinitions.length > 0) await database.fieldDefinitions.bulkAdd(newFieldDefinitions)
      if (newRelationDefinitions.length > 0) await database.relationDefinitions.bulkAdd(newRelationDefinitions)
      if (newEntries.length > 0) await database.entries.bulkAdd(newEntries)
      if (newEntryRelations.length > 0) await database.entryRelations.bulkAdd(newEntryRelations)
      return resultFor('completed', report)
    },
  )
}

/**
 * 旧数据 → 统一模型的一站式入口（内存转换 + 幂等落库）。
 *
 * 备份导入、笔记库初始化、示例数据播种都走这一个函数，不再有第二条转换路径。
 */
export async function applyLegacySources(
  sources: LegacySources,
  categories: readonly LegacyCustomCategory[] = getCategories(),
  database: OCStudioDB = db,
  now: number = Date.now(),
): Promise<EncyclopediaMigrationResult> {
  return commitUnifiedPlan(buildUnifiedPlan(sources, categories, now), database)
}

/** 兼容旧签名：只读检查（不写库） */
export function previewUnifiedPlan(
  sources: LegacySources,
  categories: readonly LegacyCustomCategory[] = getCategories(),
  now: number = Date.now(),
): EncyclopediaMigrationReport {
  const plan = buildUnifiedPlan(sources, categories, now)
  const empty: ExistingIds = {
    definitions: new Set(),
    fieldDefinitions: new Set(),
    relationDefinitions: new Set(),
    entries: new Set(),
    entryRelations: new Set(),
  }
  return reportFor(plan, empty, emptyAdded())
}

export type { CustomCategory }
