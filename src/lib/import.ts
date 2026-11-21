import { db } from '@/lib/db'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import { loadFieldConfigFromRaw } from '@/lib/fields/store'
import { buildUnifiedPlan, type UnifiedPlan } from '@/lib/encyclopedia/migrate'
import type { Character, Country, Event, WorldEntry } from '@/types'
import type { QueryClient } from '@tanstack/react-query'
import type { EntityTable, Table } from 'dexie'

type LegacyRequiredTable = 'characters' | 'events' | 'countries' | 'worldEntries' | 'tags'
type UnifiedTableKey =
  | 'encyclopediaDefinitions'
  | 'fieldDefinitions'
  | 'entries'
  | 'relationDefinitions'
  | 'entryRelations'

interface LegacyImportData {
  characters: Record<string, unknown>[]
  events: Record<string, unknown>[]
  countries: Record<string, unknown>[]
  worldEntries: Record<string, unknown>[]
  tags: Record<string, unknown>[]
  periods: Record<string, unknown>[]
  meta: Record<string, unknown>[]
  fields?: unknown
}

interface ImportPayloadV1 {
  version: 1
  exportedAt?: string
  data: LegacyImportData
}

interface ImportPayloadV2 {
  version: 2
  exportedAt?: string
  data: LegacyImportData
  fields?: unknown
  encyclopediaDefinitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

/**
 * `.ocbak` v3 dropped the legacy typed tables: the unified model is the only authority, so an
 * importer must never resurrect stale `characters/events/countries/worldEntries` copies.
 */
interface ImportPayloadV3 {
  version: 3
  exportedAt?: string
  data: LegacyImportData
  encyclopediaDefinitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

type ValidatedImportPayload = ImportPayloadV1 | ImportPayloadV2 | ImportPayloadV3

export interface ImportSummary {
  version: 1 | 2 | 3
  characters: number
  events: number
  countries: number
  worldEntries: number
  tags: number
  periods: number
  encyclopediaDefinitions: number
  fieldDefinitions: number
  entries: number
  relationDefinitions: number
  entryRelations: number
}

export type MergeStrategy = 'skip' | 'overwrite' | 'keep-both' | 'replace'

export interface ImportResult {
  added: number
  skipped: number
  overwritten: number
}

type LooseLegacyTable = Table<Record<string, unknown>, number>
type LooseUnifiedTable = Table<Record<string, unknown>, string>

/** 合并统一计划时用到的表操作（String 主键表的公共子集） */
interface UnlockedTable {
  clear: () => Promise<void>
  toCollection: () => { primaryKeys: () => Promise<string[]> }
  bulkPut: (rows: Record<string, unknown>[]) => Promise<unknown>
  bulkAdd: (rows: Record<string, unknown>[]) => Promise<unknown>
}

function looseLegacyTable<T extends { id: number }>(table: EntityTable<T, 'id'>): LooseLegacyTable {
  return table as unknown as LooseLegacyTable
}

function looseUnifiedTable<T extends { id: string }>(table: EntityTable<T, 'id'>): LooseUnifiedTable {
  return table as unknown as LooseUnifiedTable
}

const LEGACY_TABLE_CONFIG: Array<{
  key: 'tags' | 'periods'
  table: LooseLegacyTable
  nameField: string
}> = [
  { key: 'tags', table: looseLegacyTable(db.tags), nameField: 'name' },
  { key: 'periods', table: looseLegacyTable(db.periods), nameField: 'name' },
]

const UNIFIED_TABLE_CONFIG: Array<{
  key: UnifiedTableKey
  table: LooseUnifiedTable
}> = [
  { key: 'encyclopediaDefinitions', table: looseUnifiedTable(db.encyclopediaDefinitions) },
  { key: 'fieldDefinitions', table: looseUnifiedTable(db.fieldDefinitions) },
  { key: 'entries', table: looseUnifiedTable(db.entries) },
  { key: 'relationDefinitions', table: looseUnifiedTable(db.relationDefinitions) },
  { key: 'entryRelations', table: looseUnifiedTable(db.entryRelations) },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Only object elements are accepted; malformed rows are rejected during validation. */
function rowsAt(record: Record<string, unknown>, key: string, required: boolean): Record<string, unknown>[] {
  const value = record[key]
  if (value === undefined && !required) return []
  if (!Array.isArray(value)) throw new Error(`缺少 ${key} 数组`)
  if (!value.every(isRecord)) throw new Error(`${key} 包含无效条目`)
  return value
}

function validateLegacyData(value: unknown): LegacyImportData {
  if (!isRecord(value)) throw new Error('缺少 data 字段')
  const requiredRows = (key: LegacyRequiredTable): Record<string, unknown>[] => {
    const rows = value[key]
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error(`缺少 data.${key} 数组`)
    return rows
  }
  const optionalRows = (key: 'periods' | 'meta'): Record<string, unknown>[] => {
    const rows = value[key]
    if (rows === undefined) return []
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error(`data.${key} 必须是对象数组`)
    return rows
  }
  return {
    characters: requiredRows('characters'),
    events: requiredRows('events'),
    countries: requiredRows('countries'),
    worldEntries: requiredRows('worldEntries'),
    tags: requiredRows('tags'),
    periods: optionalRows('periods'),
    meta: optionalRows('meta'),
    ...(value.fields === undefined ? {} : { fields: value.fields }),
  }
}

function requireStringIdRows(
  payload: Record<string, unknown>,
  key: UnifiedTableKey,
): Record<string, unknown>[] {
  const rows = rowsAt(payload, key, true)
  const seen = new Set<string>()
  for (const row of rows) {
    const id = row.id
    if (typeof id !== 'string' || id.trim() === '') throw new Error(`${key} 条目缺少稳定字符串 id`)
    if (seen.has(id)) throw new Error(`${key} 包含重复 id：${id}`)
    seen.add(id)
  }
  return rows
}

function normalizeImportedEntryRelations(
  relations: readonly EntryRelation[],
  entryIds: ReadonlySet<string>,
): EntryRelation[] {
  return relations.map((relation) => {
    if (relation.targetEntryId === undefined || entryIds.has(relation.targetEntryId)) return relation
    const missingTargetId = relation.targetEntryId
    const normalized = { ...relation }
    delete normalized.targetEntryId
    return {
      ...normalized,
      unresolved: {
        ...(relation.unresolved ?? {}),
        targetId: relation.unresolved?.targetId ?? missingTargetId,
        ...(relation.targetLabel === undefined ? {} : { targetLabel: relation.targetLabel }),
      },
    }
  })
}

interface UnifiedTables {
  encyclopediaDefinitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

function validateUnifiedReferences(payload: UnifiedTables): void {
  const definitionIds = new Set(payload.encyclopediaDefinitions.map((row) => row.id))
  const fieldIds = new Set(payload.fieldDefinitions.map((row) => row.id))
  const entryIds = new Set(payload.entries.map((row) => row.id))
  const relationDefinitionIds = new Set(payload.relationDefinitions.map((row) => row.id))

  for (const field of payload.fieldDefinitions) {
    if (!definitionIds.has(field.encyclopediaDefinitionId)) {
      throw new Error(`fieldDefinitions.${field.id} 引用了不存在的图鉴定义`)
    }
  }
  for (const entry of payload.entries) {
    if (!definitionIds.has(entry.encyclopediaDefinitionId)) {
      throw new Error(`entries.${entry.id} 引用了不存在的图鉴定义`)
    }
  }
  for (const definition of payload.relationDefinitions) {
    if (!definitionIds.has(definition.encyclopediaDefinitionId) || !fieldIds.has(definition.fieldDefinitionId)) {
      throw new Error(`relationDefinitions.${definition.id} 引用了不存在的定义或字段`)
    }
  }
  for (const relation of payload.entryRelations) {
    if (!entryIds.has(relation.sourceEntryId)) {
      throw new Error(`entryRelations.${relation.id} 引用了不存在的来源条目`)
    }
    if (!fieldIds.has(relation.fieldDefinitionId)) {
      throw new Error(`entryRelations.${relation.id} 引用了不存在的关系字段`)
    }
    if (relation.relationDefinitionId !== undefined && !relationDefinitionIds.has(relation.relationDefinitionId)) {
      throw new Error(`entryRelations.${relation.id} 引用了不存在的关系定义`)
    }
    // A missing target is valid only when the edge preserves enough unresolved provenance.
    if (relation.targetEntryId === undefined && relation.unresolved === undefined) {
      throw new Error(`entryRelations.${relation.id} 缺少目标或 unresolved 来源信息`)
    }
  }
}

function parseImportPayload(json: unknown): ValidatedImportPayload {
  if (!isRecord(json)) throw new Error('无效的数据格式：数据不是 JSON 对象')
  if (json.version !== 1 && json.version !== 2 && json.version !== 3) {
    throw new Error(`不支持的版本：${String(json.version)}，仅支持 version 1 / 2 / 3`)
  }
  const unifiedTables = (): Omit<ImportPayloadV3, 'version' | 'exportedAt' | 'data'> => ({
    encyclopediaDefinitions: requireStringIdRows(json, 'encyclopediaDefinitions') as unknown as EncyclopediaDefinition[],
    fieldDefinitions: requireStringIdRows(json, 'fieldDefinitions') as unknown as FieldDefinition[],
    entries: requireStringIdRows(json, 'entries') as unknown as EncyclopediaEntry[],
    relationDefinitions: requireStringIdRows(json, 'relationDefinitions') as unknown as RelationDefinition[],
    entryRelations: requireStringIdRows(json, 'entryRelations') as unknown as EntryRelation[],
  })

  // v3: legacy tables no longer exist in the file; tags/periods/meta moved to the top level.
  if (json.version === 3) {
    const tables = unifiedTables()
    const payload: ImportPayloadV3 = {
      version: 3,
      exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : undefined,
      data: {
        characters: [],
        events: [],
        countries: [],
        worldEntries: [],
        tags: rowsAt(json, 'tags', false),
        periods: rowsAt(json, 'periods', false),
        meta: rowsAt(json, 'meta', false),
      },
      ...tables,
      entryRelations: normalizeImportedEntryRelations(
        tables.entryRelations,
        new Set(tables.entries.map((entry) => entry.id)),
      ),
    }
    validateUnifiedReferences(payload)
    return payload
  }

  const data = validateLegacyData(json.data)
  if (json.version === 1) return { version: 1, exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : undefined, data }

  const tables = unifiedTables()
  const entryRelations = normalizeImportedEntryRelations(
    tables.entryRelations,
    new Set(tables.entries.map((entry) => entry.id)),
  )
  const payload: ImportPayloadV2 = {
    version: 2,
    exportedAt: typeof json.exportedAt === 'string' ? json.exportedAt : undefined,
    data,
    ...(json.fields === undefined ? {} : { fields: json.fields }),
    ...tables,
    entryRelations,
  }
  validateUnifiedReferences(payload)
  return payload
}

export function validateImportData(json: unknown): ImportSummary {
  const payload = parseImportPayload(json)
  const tables: UnifiedTables | null = payload.version === 1 ? null : payload
  return {
    version: payload.version,
    characters: payload.data.characters.length,
    events: payload.data.events.length,
    countries: payload.data.countries.length,
    worldEntries: payload.data.worldEntries.length,
    tags: payload.data.tags.length,
    periods: payload.data.periods.length,
    encyclopediaDefinitions: tables === null ? 0 : tables.encyclopediaDefinitions.length,
    fieldDefinitions: tables === null ? 0 : tables.fieldDefinitions.length,
    entries: tables === null ? 0 : tables.entries.length,
    relationDefinitions: tables === null ? 0 : tables.relationDefinitions.length,
    entryRelations: tables === null ? 0 : tables.entryRelations.length,
  }
}

async function bulkAddLegacyRows(table: LooseLegacyTable, rows: Record<string, unknown>[]): Promise<void> {
  if (rows.length > 0) await table.bulkAdd(rows)
}

async function processLegacyTableMerge(
  table: LooseLegacyTable,
  records: Record<string, unknown>[],
  strategy: MergeStrategy,
  nameField: string,
): Promise<ImportResult> {
  if (records.length === 0) return { added: 0, skipped: 0, overwritten: 0 }
  if (strategy === 'keep-both') {
    const rows = records.map(({ id: ignored, ...rest }) => {
      void ignored
      return rest
    })
    await bulkAddLegacyRows(table, rows)
    return { added: rows.length, skipped: 0, overwritten: 0 }
  }

  const existingByName = new Map<string, Record<string, unknown>>()
  for (const item of await table.toArray()) {
    const name = item[nameField]
    if (typeof name === 'string') existingByName.set(name.toLowerCase().trim(), item)
  }

  let added = 0
  let skipped = 0
  let overwritten = 0
  const rowsToAdd: Record<string, unknown>[] = []
  for (const record of records) {
    const name = record[nameField]
    const existing = typeof name === 'string'
      ? existingByName.get(name.toLowerCase().trim())
      : undefined
    if (existing === undefined) {
      const { id: ignored, ...rest } = record
      void ignored
      rowsToAdd.push(rest)
      added += 1
    } else if (strategy === 'overwrite') {
      const { id: ignored, ...rest } = record
      void ignored
      await table.put({ ...rest, id: existing.id })
      overwritten += 1
    } else {
      skipped += 1
    }
  }
  await bulkAddLegacyRows(table, rowsToAdd)
  return { added, skipped, overwritten }
}

function addResult(total: ImportResult, next: ImportResult): void {
  total.added += next.added
  total.skipped += next.skipped
  total.overwritten += next.overwritten
}

async function importLegacyRows(payload: ValidatedImportPayload, strategy: MergeStrategy): Promise<ImportResult> {
  const records = payload.data
  const result: ImportResult = { added: 0, skipped: 0, overwritten: 0 }

  // v1/v2 的四个旧实体表已经退役：一律在内存里转成统一模型，再按同样的合并策略落库。
  const plan = buildUnifiedPlan({
    characters: records.characters as unknown as Character[],
    events: records.events as unknown as Event[],
    countries: records.countries as unknown as Country[],
    worldEntries: records.worldEntries as unknown as WorldEntry[],
  })
  if (records.characters.length + records.events.length + records.countries.length + records.worldEntries.length > 0) {
    addResult(result, await mergeUnifiedPlan(plan, strategy))
  }

  await db.transaction('rw', [db.tags, db.periods, db.meta], async () => {
    if (strategy === 'replace') {
      await Promise.all([db.tags.clear(), db.periods.clear(), db.meta.clear()])
      await Promise.all([
        bulkAddLegacyRows(looseLegacyTable(db.tags), records.tags),
        bulkAddLegacyRows(looseLegacyTable(db.periods), records.periods),
        bulkAddLegacyRows(looseLegacyTable(db.meta), records.meta),
      ])
      result.added += records.tags.length + records.periods.length + records.meta.length
      return
    }

    for (const config of LEGACY_TABLE_CONFIG) {
      addResult(result, await processLegacyTableMerge(
        config.table,
        records[config.key],
        strategy,
        config.nameField,
      ))
    }
    if (records.meta.length > 0) {
      const meta = records.meta[0]
      const hadMeta = (await db.meta.get(1)) !== undefined
      await looseLegacyTable(db.meta).put(meta)
      if (hadMeta) result.overwritten += 1
      else result.added += 1
    }
  })
  return result
}

async function mergeUnifiedPlan(plan: UnifiedPlan, strategy: MergeStrategy): Promise<ImportResult> {
  const tables = [
    { table: db.encyclopediaDefinitions as unknown as UnlockedTable, rows: plan.definitions },
    { table: db.fieldDefinitions as unknown as UnlockedTable, rows: plan.fieldDefinitions },
    { table: db.relationDefinitions as unknown as UnlockedTable, rows: plan.relationDefinitions },
    { table: db.entries as unknown as UnlockedTable, rows: plan.entries },
    { table: db.entryRelations as unknown as UnlockedTable, rows: plan.entryRelations },
  ]
  return db.transaction(
    'rw',
    [db.encyclopediaDefinitions, db.fieldDefinitions, db.relationDefinitions, db.entries, db.entryRelations],
    async () => {
      const result: ImportResult = { added: 0, skipped: 0, overwritten: 0 }
      if (strategy === 'replace') {
        for (const { table } of [...tables].reverse()) await table.clear()
        for (const { table, rows } of tables) {
          if (rows.length === 0) continue
          await table.bulkPut(rows as unknown as Record<string, unknown>[])
          result.added += rows.length
        }
        return result
      }
      for (const { table, rows } of tables) {
        if (rows.length === 0) continue
        const existing = new Set(await table.toCollection().primaryKeys())
        const fresh = rows.filter((row) => !existing.has(row.id))
        const collisions = rows.filter((row) => existing.has(row.id))
        if (fresh.length > 0) await table.bulkAdd(fresh as unknown as Record<string, unknown>[])
        result.added += fresh.length
        if (strategy === 'overwrite') {
          if (collisions.length > 0) await table.bulkPut(collisions as unknown as Record<string, unknown>[])
          result.overwritten += collisions.length
        } else {
          result.skipped += collisions.length
        }
      }
      return result
    },
  )
}

function unifiedRecords(payload: ImportPayloadV2, key: UnifiedTableKey): Record<string, unknown>[] {
  return payload[key] as unknown as Record<string, unknown>[]
}

async function importUnifiedRows(payload: ImportPayloadV2, strategy: MergeStrategy): Promise<ImportResult> {
  return db.transaction(
    'rw',
    [db.encyclopediaDefinitions, db.fieldDefinitions, db.entries, db.relationDefinitions, db.entryRelations],
    async () => {
      const result: ImportResult = { added: 0, skipped: 0, overwritten: 0 }
      if (strategy === 'replace') {
        // Put first so Dexie validates every incoming key/value before destructive clears. Because
        // all five operations share this transaction, any failure rolls the pre-import state back.
        for (const config of UNIFIED_TABLE_CONFIG) {
          const rows = unifiedRecords(payload, config.key)
          if (rows.length > 0) await config.table.bulkPut(rows)
        }
        const importedIdsByTable = new Map<UnifiedTableKey, Set<string>>()
        for (const config of UNIFIED_TABLE_CONFIG) {
          importedIdsByTable.set(
            config.key,
            new Set(unifiedRecords(payload, config.key).map((row) => String(row.id))),
          )
        }
        for (const config of [...UNIFIED_TABLE_CONFIG].reverse()) {
          const importedIds = importedIdsByTable.get(config.key) ?? new Set<string>()
          const staleIds = (await config.table.toCollection().primaryKeys())
            .filter((id) => !importedIds.has(id))
          if (staleIds.length > 0) await config.table.bulkDelete(staleIds)
          result.added += importedIds.size
        }
        return result
      }

      // Stable IDs are the unified merge identity. `keep-both` cannot mint replacement IDs without
      // rewriting every schema/reference edge, so an ID collision is deliberately skipped.
      for (const config of UNIFIED_TABLE_CONFIG) {
        const rows = unifiedRecords(payload, config.key)
        if (rows.length === 0) continue
        const existingIds = new Set(await config.table.toCollection().primaryKeys())
        const fresh = rows.filter((row) => typeof row.id === 'string' && !existingIds.has(row.id))
        const collisions = rows.filter((row) => typeof row.id === 'string' && existingIds.has(row.id))
        if (fresh.length > 0) await config.table.bulkAdd(fresh)
        result.added += fresh.length
        if (strategy === 'overwrite') {
          if (collisions.length > 0) await config.table.bulkPut(collisions)
          result.overwritten += collisions.length
        } else {
          result.skipped += collisions.length
        }
      }
      return result
    },
  )
}

export async function importData(
  json: unknown,
  strategy: MergeStrategy,
  queryClient?: QueryClient,
): Promise<ImportResult> {
  const payload = parseImportPayload(json)
  const result = await importLegacyRows(payload, strategy)
  if (payload.version === 2) addResult(result, await importUnifiedRows(payload, strategy))

  const fields = payload.version === 2 ? (payload.fields ?? payload.data.fields) : payload.data.fields
  if (fields !== undefined && fields !== null) await loadFieldConfigFromRaw(fields).catch(() => {})
  queryClient?.invalidateQueries()
  return result
}
