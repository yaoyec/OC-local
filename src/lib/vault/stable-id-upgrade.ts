import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import { createDefaultEncyclopediaSeed } from '@/lib/encyclopedia/defaults'
import {
  characterToEncyclopediaEntry,
  countryToEncyclopediaEntry,
  eventToEncyclopediaEntry,
  legacyEntryId,
  worldEntryToEncyclopediaEntry,
  type ConvertedLegacyEntry,
  type LegacyEntityTable,
} from '@/lib/encyclopedia/legacy-convert'
import {
  legacyCategoryToEncyclopediaSeed,
  type LegacyCustomCategory,
} from '@/lib/encyclopedia/legacy-category'
import type { FieldConfig } from '@/lib/fields/types'
import type { Character, Country, Event, WorldEntry } from '@/types'
import { parseFrontmatter, setFrontmatterKeys } from './frontmatter'
import { serializeUnifiedEntry } from './serialize'
import { VAULT_AUTHORITY_KEYS, VAULT_AUTHORITY_MARKER_KEY } from './types'

export const STABLE_ID_UPGRADE_BACKUP_PREFIX = '.ocstudio/stable-id-upgrade-'

export const STABLE_ID_UPGRADE_TABLES = [
  'characters',
  'events',
  'countries',
  'worldEntries',
] as const satisfies readonly LegacyEntityTable[]

export interface StableIdUpgradeSource {
  table: LegacyEntityTable
  id: number
  relPath: string
  content: string
  mtimeMs: number
  frontmatter: Record<string, unknown>
  frontmatterKeys: string[]
  frontmatterError: string | null
  entity: Character | Event | Country | WorldEntry
}

export interface StableIdUpgradeExistingRows {
  definitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

export interface StableIdUpgradeNote {
  key: string
  table: LegacyEntityTable
  legacyId: number
  relPath: string
  title: string
  definitionId: string
  entryId: string
  content: string
  nextContent: string
  expectedMtimeMs: number
  relations: EntryRelation[]
  writableKeys: string[]
}

export interface StableIdUpgradePlan {
  notes: StableIdUpgradeNote[]
  rows: StableIdUpgradeExistingRows
}

export interface StableIdUpgradePlanInput {
  sources: readonly StableIdUpgradeSource[]
  fields: FieldConfig
  existing: StableIdUpgradeExistingRows
  now: number
}

export interface StableIdUpgradeIo {
  writeBackup: (relPath: string, bytes: number[]) => Promise<void>
  readBackup: (relPath: string) => Promise<number[]>
  writeNote: (note: StableIdUpgradeNote) => Promise<StableIdUpgradeWriteResult>
  writeMarker: (content: string) => Promise<StableIdUpgradeWriteResult>
  /** Optional post-write read-back used to prove the note now carries the planned authority. */
  readNote?: (relPath: string) => Promise<string>
}

export interface StableIdUpgradeWriteResult {
  ok: boolean
  conflict?: boolean
  error?: string
}

export interface StableIdUpgradeNoteResult {
  key: string
  relPath: string
  entryId: string
  ok: boolean
  conflict: boolean
  error?: string
}

export interface StableIdUpgradeExecutionResult {
  backupRelPath: string
  backupVerified: boolean
  completeSelection: boolean
  noteResults: StableIdUpgradeNoteResult[]
  markerWritten: boolean
  markerError?: string
}

export interface StableIdUpgradeExecutionInput {
  plan: StableIdUpgradePlan
  selectedKeys: ReadonlySet<string>
  backupBytes: number[]
  backupRelPath: string
  markerContent: string | null
  io: StableIdUpgradeIo
}

function sourceKey(table: LegacyEntityTable, id: number): string {
  return `${table}:${id}`
}

function fieldIdsByLegacyKey(category: LegacyCustomCategory): Map<string, string> {
  const result = new Map<string, string>()
  for (const field of category.fields) {
    result.set(field.key ?? field.id, `${category.id}:field:${field.id}`)
  }
  return result
}

function relationDefinition(field: FieldDefinition, now: number): RelationDefinition {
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
    name: id,
    order: Number.MAX_SAFE_INTEGER,
    sections: [],
    createdAt: now,
    updatedAt: now,
    deleted: false,
    legacy: { kind: 'custom-category', id, placeholder: true },
  }
}

function convertSource(
  source: StableIdUpgradeSource,
  categories: ReadonlyMap<string, LegacyCustomCategory>,
): ConvertedLegacyEntry {
  switch (source.table) {
    case 'characters':
      return characterToEncyclopediaEntry(source.entity as Character)
    case 'events':
      return eventToEncyclopediaEntry(source.entity as Event)
    case 'countries':
      return countryToEncyclopediaEntry(source.entity as Country)
    case 'worldEntries': {
      const entry = source.entity as WorldEntry
      const category = entry.collectionId === undefined ? undefined : categories.get(entry.collectionId)
      return worldEntryToEncyclopediaEntry(
        entry,
        category === undefined ? undefined : fieldIdsByLegacyKey(category),
      )
    }
  }
}

function normalizeDanglingTargets(
  relations: readonly EntryRelation[],
  entryIds: ReadonlySet<string>,
): EntryRelation[] {
  return relations.map((relation) => {
    if (relation.targetEntryId === undefined || entryIds.has(relation.targetEntryId)) return relation
    const targetId = relation.targetEntryId
    const parts = targetId.split(':')
    const numericTargetId = Number(parts.at(-1))
    const next = { ...relation }
    delete next.targetEntryId
    return {
      ...next,
      unresolved: {
        ...(relation.unresolved ?? {}),
        ...(parts.length >= 3 && parts[1] !== undefined ? { targetType: parts[1] } : {}),
        targetId: Number.isFinite(numericTargetId) ? numericTargetId : targetId,
        ...(relation.targetLabel === undefined ? {} : { targetLabel: relation.targetLabel }),
      },
    }
  })
}

function comparableRow(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(comparableRow).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([key]) => key !== 'createdAt' && key !== 'updatedAt')
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${comparableRow(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function assertNoConflictingIds<T extends { id: string }>(
  label: string,
  existing: readonly T[],
  planned: readonly T[],
): void {
  const byId = new Map(existing.map((row) => [row.id, row]))
  for (const row of planned) {
    const current = byId.get(row.id)
    if (current !== undefined && comparableRow(current) !== comparableRow(row)) {
      throw new Error(`${label} 稳定 ID 冲突：${row.id}`)
    }
  }
}

function retainById<T extends { id: string }>(
  existing: readonly T[],
  planned: readonly T[],
): T[] {
  const result = [...existing]
  const ids = new Set(existing.map((row) => row.id))
  for (const row of planned) {
    if (ids.has(row.id)) continue
    result.push(row)
    ids.add(row.id)
  }
  return result
}

function authorityKeyCounts(source: StableIdUpgradeSource): Map<string, number> {
  const counts = new Map<string, number>()
  for (const key of source.frontmatterKeys) {
    if (!Object.values(VAULT_AUTHORITY_KEYS).includes(key as typeof VAULT_AUTHORITY_KEYS[keyof typeof VAULT_AUTHORITY_KEYS])) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function assertSafeAuthorityMetadata(
  source: StableIdUpgradeSource,
  generated: Record<string, unknown>,
): void {
  if (source.frontmatterError !== null) {
    throw new Error(`${source.relPath} 的 frontmatter 无法解析：${source.frontmatterError}`)
  }
  const counts = authorityKeyCounts(source)
  for (const key of Object.values(VAULT_AUTHORITY_KEYS)) {
    const count = counts.get(key) ?? 0
    if (count > 1) throw new Error(`${source.relPath} 含重复的 ${key}，无法安全升级`)
    if (count === 0) continue
    const current = source.frontmatter[key]
    const planned = generated[key]
    if (typeof current !== 'string' || current.trim() === '') {
      throw new Error(`${source.relPath} 的 ${key} 不是有效字符串`)
    }
    if (typeof planned !== 'string' || current !== planned) {
      throw new Error(`${source.relPath} 的 ${key} 与稳定 ID 规划不一致`)
    }
  }
}

function ownedKeyUpdates(
  source: StableIdUpgradeSource,
  converted: ConvertedLegacyEntry,
  relations: EntryRelation[],
  targetDefinitionOf: (entryId: string) => string | undefined,
): Record<string, unknown> {
  const generated = serializeUnifiedEntry(converted.entry, relations, targetDefinitionOf, null).updates
  assertSafeAuthorityMetadata(source, generated)
  const updates: Record<string, unknown> = {}
  const existingKeys = new Set(source.frontmatterKeys)
  for (const key of Object.values(VAULT_AUTHORITY_KEYS)) {
    if (!existingKeys.has(key) && key in generated) updates[key] = generated[key]
  }
  return updates
}

/**
 * Pure preview planner. It never performs I/O and only accepts caller-vetted compatibility rows.
 * Existing explicit unified rows win by ID; planned rows are appended only when absent.
 */
export function buildStableIdUpgradePlan(input: StableIdUpgradePlanInput): StableIdUpgradePlan {
  const categories = new Map(input.fields.categories.map((category) => [category.id, category]))
  const sourceTables = new Set(input.sources.map((source) => source.table))
  const defaults = createDefaultEncyclopediaSeed(input.now, {
    // Preset vocabulary is only written for catalogs that actually receive rows from this upgrade.
    includeFieldVocabularyFor: (definitionId) => {
      switch (definitionId) {
        case 'def_character':
          return sourceTables.has('characters')
        case 'def_event':
          return sourceTables.has('events')
        case 'def_country':
          return sourceTables.has('countries')
        case 'def_world':
          return sourceTables.has('worldEntries')
      }
    },
  })
  const categorySeeds = input.fields.categories.map((category) =>
    legacyCategoryToEncyclopediaSeed(category, input.now))
  const plannedDefinitions = [
    ...defaults.definitions,
    ...categorySeeds.map((seed) => seed.definition),
  ]
  const seededFields = [
    ...defaults.fieldDefinitions,
    ...categorySeeds.flatMap((seed) => seed.fieldDefinitions),
  ]

  const sortedSources = [...input.sources].sort((left, right) =>
    left.table.localeCompare(right.table) || left.id - right.id || left.relPath.localeCompare(right.relPath))
  const seenKeys = new Set<string>()
  const converted = sortedSources.map((source) => {
    const key = sourceKey(source.table, source.id)
    if (seenKeys.has(key)) throw new Error(`重复的旧版来源：${key}`)
    seenKeys.add(key)
    const item = convertSource(source, categories)
    const expectedId = legacyEntryId(source.table, source.id)
    if (item.entry.id !== expectedId) throw new Error(`稳定 ID 规划失败：${key}`)
    return { source, item }
  })

  const plannedEntries = converted.map(({ item }) => item.entry)

  // Only fields that carry upgraded data are written into the authority; empty presets are noise.
  const usedFieldIds = new Set<string>()
  for (const { item } of converted) {
    for (const fieldId of Object.keys(item.entry.values)) usedFieldIds.add(fieldId)
    for (const relation of item.relations) usedFieldIds.add(relation.fieldDefinitionId)
  }
  const plannedFields = seededFields.filter((field) => usedFieldIds.has(field.id))
  const plannedRelationsById = new Map<string, RelationDefinition>()
  for (const field of plannedFields) {
    if (field.type !== 'relation') continue
    const row = relationDefinition(field, input.now)
    if (!plannedRelationsById.has(row.id)) plannedRelationsById.set(row.id, row)
  }
  const retainedSectionIds = new Set(plannedFields.map((field) => field.sectionId))
  for (let index = 0; index < plannedDefinitions.length; index += 1) {
    const definition = plannedDefinitions[index]
    plannedDefinitions[index] = {
      ...definition,
      sections: definition.sections.filter((section) => retainedSectionIds.has(section.id)),
    }
  }

  assertNoConflictingIds('词条', input.existing.entries, plannedEntries)
  const allEntries = retainById(input.existing.entries, plannedEntries)
  const entryById = new Map(allEntries.map((entry) => [entry.id, entry]))
  const allEntryIds = new Set(entryById.keys())
  const normalizedRelations = normalizeDanglingTargets(
    converted.flatMap(({ item }) => item.relations),
    allEntryIds,
  )
  const relationsBySource = new Map<string, EntryRelation[]>()
  for (const relation of normalizedRelations) {
    const list = relationsBySource.get(relation.sourceEntryId) ?? []
    list.push(relation)
    relationsBySource.set(relation.sourceEntryId, list)
  }

  const definitionIds = new Set([
    ...input.existing.definitions.map((row) => row.id),
    ...plannedDefinitions.map((row) => row.id),
  ])
  for (const entry of plannedEntries) {
    if (definitionIds.has(entry.encyclopediaDefinitionId)) continue
    plannedDefinitions.push(placeholderDefinition(entry.encyclopediaDefinitionId, input.now))
    definitionIds.add(entry.encyclopediaDefinitionId)
  }
  assertNoConflictingIds('图鉴', input.existing.definitions, plannedDefinitions)
  assertNoConflictingIds('字段', input.existing.fieldDefinitions, plannedFields)
  assertNoConflictingIds(
    '关联定义',
    input.existing.relationDefinitions,
    [...plannedRelationsById.values()],
  )
  assertNoConflictingIds('关联边', input.existing.entryRelations, normalizedRelations)

  const notes = converted.map(({ source, item }): StableIdUpgradeNote => {
    const relations = relationsBySource.get(item.entry.id) ?? []
    const updates = ownedKeyUpdates(
      source,
      item,
      relations,
      (entryId) => entryById.get(entryId)?.encyclopediaDefinitionId,
    )
    return {
      key: sourceKey(source.table, source.id),
      table: source.table,
      legacyId: source.id,
      relPath: source.relPath,
      title: item.entry.title,
      definitionId: item.entry.encyclopediaDefinitionId,
      entryId: item.entry.id,
      content: source.content,
      nextContent: setFrontmatterKeys(source.content, updates),
      expectedMtimeMs: source.mtimeMs,
      relations,
      writableKeys: Object.keys(updates),
    }
  })

  return {
    notes,
    rows: {
      definitions: retainById(input.existing.definitions, plannedDefinitions),
      fieldDefinitions: retainById(input.existing.fieldDefinitions, plannedFields),
      entries: allEntries,
      relationDefinitions: retainById(
        input.existing.relationDefinitions,
        [...plannedRelationsById.values()],
      ),
      entryRelations: retainById(input.existing.entryRelations, normalizedRelations),
    },
  }
}

function markerObject(raw: string | null): Record<string, unknown> {
  if (raw === null) return {}
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new Error('标记文件不是合法 JSON，无法安全启用统一权威')
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('标记文件顶层必须是对象')
  }
  return value as Record<string, unknown>
}

/** Losslessly merges unknown top-level/authority members while replacing only the three schema arrays. */
export function buildStableIdUpgradeMarker(
  raw: string | null,
  rows: StableIdUpgradeExistingRows,
): string {
  const parsed = markerObject(raw)
  const oldAuthority = parsed[VAULT_AUTHORITY_MARKER_KEY]
  if (oldAuthority !== undefined
    && (oldAuthority === null || typeof oldAuthority !== 'object' || Array.isArray(oldAuthority))) {
    throw new Error('标记文件的 encyclopedia 成员必须是对象')
  }
  const authority = oldAuthority === undefined
    ? {}
    : oldAuthority as Record<string, unknown>
  return `${JSON.stringify({
    ...parsed,
    [VAULT_AUTHORITY_MARKER_KEY]: {
      ...authority,
      definitions: rows.definitions,
      fieldDefinitions: rows.fieldDefinitions,
      relationDefinitions: rows.relationDefinitions,
    },
  }, null, 2)}\n`
}

export function stableIdUpgradeBackupPath(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `${STABLE_ID_UPGRADE_BACKUP_PREFIX}${stamp}.ocbak`
}

export function stableIdUpgradeBackupBytes(payload: unknown): number[] {
  return [...new TextEncoder().encode(`${JSON.stringify(payload, null, 2)}\n`)]
}

function equalBytes(left: readonly number[], right: readonly number[]): boolean {
  if (left.length !== right.length) return false
  return left.every((value, index) => value === right[index])
}

/**
 * Post-write proof that a note really carries the planned authority.
 * Returns null when the on-disk content is exactly the plan and parses back to the same identity.
 */
function verifyWrittenNote(note: StableIdUpgradeNote, contents: string): string | null {
  if (contents !== note.nextContent) return '写入后内容与预期不一致'
  const parsed = parseFrontmatter(contents)
  if (parsed.error !== null) return `写入后 frontmatter 无法解析：${parsed.error}`
  const definitionId = parsed.data[VAULT_AUTHORITY_KEYS.definitionId]
  const entryId = parsed.data[VAULT_AUTHORITY_KEYS.entryId]
  if (definitionId !== note.definitionId) return '写入后图鉴 ID 不一致'
  if (entryId !== note.entryId) return '写入后词条 ID 不一致'
  for (const key of [VAULT_AUTHORITY_KEYS.values, VAULT_AUTHORITY_KEYS.relations]) {
    const raw = parsed.data[key]
    if (raw === undefined) continue
    if (typeof raw !== 'string') return `写入后 ${key} 不是 JSON 字符串`
    try {
      JSON.parse(raw)
    } catch {
      return `写入后 ${key} 不是合法 JSON`
    }
  }
  return null
}

/** Backup → byte verification → isolated note writes → optional marker-last commit. */
export async function executeStableIdUpgrade(
  input: StableIdUpgradeExecutionInput,
): Promise<StableIdUpgradeExecutionResult> {
  const selected = input.plan.notes.filter((note) => input.selectedKeys.has(note.key))
  const completeSelection = input.plan.notes.every((note) => input.selectedKeys.has(note.key))
    && input.selectedKeys.size === input.plan.notes.length
  const markerContent = completeSelection
    ? buildStableIdUpgradeMarker(input.markerContent, input.plan.rows)
    : null

  await input.io.writeBackup(input.backupRelPath, input.backupBytes)
  const readBack = await input.io.readBackup(input.backupRelPath)
  if (!equalBytes(input.backupBytes, readBack)) {
    throw new Error('备份逐字节校验失败，未改动任何笔记')
  }

  const noteResults: StableIdUpgradeNoteResult[] = []
  for (const note of selected) {
    if (note.nextContent === note.content) {
      noteResults.push({
        key: note.key,
        relPath: note.relPath,
        entryId: note.entryId,
        ok: true,
        conflict: false,
      })
      continue
    }
    try {
      const result = await input.io.writeNote(note)
      let failure: string | null = null
      if (result.ok && input.io.readNote !== undefined) {
        try {
          failure = verifyWrittenNote(note, await input.io.readNote(note.relPath))
        } catch (error) {
          failure = `写入后复核失败：${error instanceof Error ? error.message : String(error)}`
        }
      }
      noteResults.push({
        key: note.key,
        relPath: note.relPath,
        entryId: note.entryId,
        ok: result.ok && failure === null,
        conflict: result.conflict === true,
        ...(result.ok
          ? (failure === null ? {} : { error: failure })
          : { error: result.error ?? (result.conflict ? '磁盘文件已变化' : '写入失败') }),
      })
    } catch (error) {
      noteResults.push({
        key: note.key,
        relPath: note.relPath,
        entryId: note.entryId,
        ok: false,
        conflict: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  let markerWritten = false
  let markerError: string | undefined
  if (completeSelection && markerContent !== null && noteResults.every((result) => result.ok)) {
    try {
      const marker = await input.io.writeMarker(markerContent)
      markerWritten = marker.ok
      if (!marker.ok) markerError = marker.error ?? (marker.conflict ? '标记文件已变化' : '标记写入失败')
    } catch (error) {
      markerError = error instanceof Error ? error.message : String(error)
    }
  }

  return {
    backupRelPath: input.backupRelPath,
    backupVerified: true,
    completeSelection,
    noteResults,
    markerWritten,
    ...(markerError === undefined ? {} : { markerError }),
  }
}
