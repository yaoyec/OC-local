import { db } from '@/lib/db'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRef,
  FieldDefinition,
} from '@/lib/encyclopedia/types'

/** A searchable/referenceable encyclopedia entry with its owning definition metadata. */
export interface ReferableEntity extends EntryRef {
  name: string
  keywords: string[]
  definitionName: string
  definitionIcon?: string
  definitionOrder: number
  entryOrder: number
  imageUrl?: string
}

const IMAGE_SEMANTIC_ROLES = new Set(['avatar', 'flag', 'cover', 'header-image'])

function firstImage(
  entry: EncyclopediaEntry,
  fieldDefinitions: readonly FieldDefinition[],
): string | undefined {
  if (entry.header) return entry.header

  for (const field of fieldDefinitions) {
    if (!IMAGE_SEMANTIC_ROLES.has(String(field.metadata?.semanticRole ?? ''))) continue
    const value = entry.values[field.id]
    if (value?.type !== 'image') continue
    const image = value.value.find((candidate) => candidate.url !== '')
    if (image !== undefined) return image.url
  }

  return undefined
}

function searchableText(entry: EncyclopediaEntry): string {
  const fieldText = Object.values(entry.values).flatMap((value) =>
    value.type === 'text'
      ? (Array.isArray(value.value) ? value.value : [value.value])
      : value.value.flatMap((image) => [image.caption ?? '', image.url]))
  return [entry.title, ...entry.aliases, entry.body, ...fieldText]
    .join('\n')
    .toLocaleLowerCase()
}

function compareDefinitions(left: EncyclopediaDefinition, right: EncyclopediaDefinition): number {
  return left.order - right.order || left.id.localeCompare(right.id)
}

function compareEntries(left: EncyclopediaEntry, right: EncyclopediaEntry): number {
  return left.order - right.order || left.title.localeCompare(right.title) || left.id.localeCompare(right.id)
}

/**
 * Searches the unified encyclopedia runtime. Every active definition is eligible by default and
 * results follow definition/entry order rather than legacy entity kinds or catalog labels.
 */
export async function searchAllEntitiesFlat(query: string): Promise<ReferableEntity[]> {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const [definitions, entries, fieldDefinitions] = await Promise.all([
    db.encyclopediaDefinitions.orderBy('order').toArray(),
    db.entries.toArray(),
    db.fieldDefinitions.toArray(),
  ])

  const activeDefinitions = definitions
    .filter((definition) => !definition.deleted)
    .sort(compareDefinitions)
  const entriesByDefinition = new Map<string, EncyclopediaEntry[]>()
  const imageFieldsByDefinition = new Map<string, FieldDefinition[]>()

  for (const entry of entries) {
    if (entry.deleted) continue
    const bucket = entriesByDefinition.get(entry.encyclopediaDefinitionId) ?? []
    bucket.push(entry)
    entriesByDefinition.set(entry.encyclopediaDefinitionId, bucket)
  }
  for (const field of fieldDefinitions) {
    if (field.deleted || field.type !== 'image') continue
    const bucket = imageFieldsByDefinition.get(field.encyclopediaDefinitionId) ?? []
    bucket.push(field)
    imageFieldsByDefinition.set(field.encyclopediaDefinitionId, bucket)
  }
  for (const bucket of entriesByDefinition.values()) bucket.sort(compareEntries)
  for (const bucket of imageFieldsByDefinition.values()) bucket.sort((left, right) => left.order - right.order)

  const result: ReferableEntity[] = []
  for (const definition of activeDefinitions) {
    const candidates = (entriesByDefinition.get(definition.id) ?? [])
      .filter((entry) => normalizedQuery === '' || searchableText(entry).includes(normalizedQuery))
      .slice(0, 4)
    const imageFields = imageFieldsByDefinition.get(definition.id) ?? []

    for (const entry of candidates) {
      const imageUrl = firstImage(entry, imageFields)
      result.push({
        definitionId: definition.id,
        entryId: entry.id,
        name: entry.title,
        keywords: entry.aliases,
        definitionName: catalogDisplayName(definition),
        ...(definition.icon === undefined ? {} : { definitionIcon: definition.icon }),
        definitionOrder: definition.order,
        entryOrder: entry.order,
        ...(imageUrl === undefined ? {} : { imageUrl }),
      })
    }
  }

  return result.slice(0, 16)
}

type LegacyTable = NonNullable<EncyclopediaEntry['legacy']>['table']

const LEGACY_TABLE_BY_TYPE: Record<string, LegacyTable> = {
  character: 'characters',
  event: 'events',
  country: 'countries',
  world: 'worldEntries',
}

function legacyTypeMatches(
  table: LegacyTable | undefined,
  legacyType: string | undefined,
): boolean {
  if (legacyType === undefined) return true
  return table === legacyType || table === LEGACY_TABLE_BY_TYPE[legacyType]
}

/** Resolve canonical attrs first, with a read-only bridge for pre-unification TipTap attrs. */
export async function resolveEntryRef(attrs: Record<string, unknown>): Promise<EntryRef | null> {
  const definitionId = typeof attrs.definitionId === 'string' ? attrs.definitionId : ''
  const entryId = typeof attrs.entryId === 'string' ? attrs.entryId : ''
  if (definitionId !== '' && entryId !== '') {
    const entry = await db.entries.get(entryId)
    return entry !== undefined
      && !entry.deleted
      && entry.encyclopediaDefinitionId === definitionId
      ? { definitionId, entryId }
      : null
  }

  const legacyId = typeof attrs.id === 'string' || typeof attrs.id === 'number'
    ? Number(attrs.id)
    : Number.NaN
  if (!Number.isFinite(legacyId)) return null

  const legacyType = typeof attrs.entityType === 'string' && attrs.entityType !== ''
    ? attrs.entityType
    : undefined
  const matches = await db.entries
    .filter((entry) => !entry.deleted
      && entry.legacy?.id === legacyId
      && legacyTypeMatches(entry.legacy?.table, legacyType))
    .toArray()
  if (matches.length !== 1) return null

  return {
    definitionId: matches[0].encyclopediaDefinitionId,
    entryId: matches[0].id,
  }
}
