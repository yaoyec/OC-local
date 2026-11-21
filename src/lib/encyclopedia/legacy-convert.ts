import type { Character, Country, Event, WorldEntry, WorldReference } from '@/types'
import type {
  EncyclopediaEntry,
  EntryReference,
  EntryRelation,
  FieldValue,
  ImageValue,
  StoredFieldValue,
} from './types'

export type LegacyEntityTable = NonNullable<EncyclopediaEntry['legacy']>['table']

const LEGACY_TABLE_DEFINITION_IDS: Record<LegacyEntityTable, string> = {
  characters: 'def_character',
  events: 'def_event',
  countries: 'def_country',
  worldEntries: 'def_world',
}

export interface ConvertedLegacyEntry {
  entry: EncyclopediaEntry
  relations: EntryRelation[]
}

export function legacyEntryId(table: LegacyEntityTable, id: number): string {
  return `legacy:${table}:${id}`
}

function encodeIdPart(value: string): string {
  return encodeURIComponent(value)
}

export function legacyRelationId(
  table: LegacyEntityTable,
  sourceId: number,
  fieldDefinitionId: string,
  order: number,
): string {
  return `legacy-relation:${table}:${sourceId}:${encodeIdPart(fieldDefinitionId)}:${order}`
}

function resolvedReference(
  table: LegacyEntityTable,
  id: number,
  relation?: string,
  label?: string,
): EntryReference {
  return {
    entryId: legacyEntryId(table, id),
    ...(label === undefined || label === '' ? {} : { label }),
    ...(relation === undefined || relation === '' ? {} : { relation }),
  }
}

function unresolvedReference(
  targetType: string | undefined,
  targetId: string | number | undefined,
  targetLabel?: string,
  relation?: string,
): EntryReference {
  return {
    ...(targetLabel === undefined || targetLabel === '' ? {} : { label: targetLabel }),
    ...(relation === undefined || relation === '' ? {} : { relation }),
    unresolved: {
      ...(targetType === undefined || targetType === '' ? {} : { targetType }),
      ...(targetId === undefined ? {} : { targetId }),
      ...(targetLabel === undefined || targetLabel === '' ? {} : { targetLabel }),
    },
  }
}

function text(value: string | number | boolean | null | undefined): FieldValue | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return { type: 'text', value: String(value) }
}

function images(values: ImageValue[]): FieldValue | undefined {
  const normalized = values.filter((value) => value.url !== '')
  return normalized.length === 0 ? undefined : { type: 'image', value: normalized }
}

function relations(values: EntryReference[]): FieldValue | undefined {
  return values.length === 0 ? undefined : { type: 'relation', value: values }
}

function definedValues(values: Record<string, FieldValue | undefined>): Record<string, FieldValue> {
  const result: Record<string, FieldValue> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

// Stable orphan keys preserve source columns that may coexist with the unified body. Keeping them
// outside the catalog schema prevents duplicate editor controls while retaining them for export/recovery.
const LEGACY_SCALAR_FIELD_IDS = {
  characterBio: 'legacy-scalar:character:bio',
  characterLifeStory: 'legacy-scalar:character:lifeStory',
  characterFactionId: 'legacy-scalar:character:factionId',
  eventContent: 'legacy-scalar:event:content',
  worldContent: 'legacy-scalar:worldEntry:content',
  worldCategory: 'legacy-scalar:worldEntry:category',
} as const

function withCustomValues(
  base: Record<string, FieldValue>,
  custom: Record<string, string> | undefined,
  fieldIdsByLegacyKey?: ReadonlyMap<string, string>,
): Record<string, FieldValue> {
  if (custom === undefined) return base
  const result = { ...base }
  for (const [key, value] of Object.entries(custom)) {
    const fieldId = fieldIdsByLegacyKey?.get(key) ?? `legacy-custom:${key}`
    const destination = result[fieldId] === undefined ? fieldId : `legacy-custom:${key}`
    result[destination] = { type: 'text', value }
  }
  return result
}

function bodyFromDocument(document: unknown, fallback: string): string {
  if (typeof document === 'string') return document
  if (document !== undefined) return JSON.stringify(document)
  return fallback
}

function worldReference(reference: WorldReference): EntryReference {
  const rawTargetType = reference.targetType
  const normalizedTargetType = rawTargetType.trim()
  const tableByTargetType: Partial<Record<string, LegacyEntityTable>> = {
    character: 'characters',
    characters: 'characters',
    event: 'events',
    events: 'events',
    country: 'countries',
    countries: 'countries',
    world: 'worldEntries',
    worldEntry: 'worldEntries',
    worldEntries: 'worldEntries',
  }
  const table = tableByTargetType[normalizedTargetType]
  return table === undefined
    ? unresolvedReference(rawTargetType, reference.targetId)
    : {
        ...resolvedReference(table, reference.targetId),
        unresolved: { targetType: rawTargetType, targetId: reference.targetId },
      }
}

function normalizeRelations(
  entry: EncyclopediaEntry,
  allValues: Record<string, FieldValue>,
  sourceTable: LegacyEntityTable,
  sourceId: number,
): ConvertedLegacyEntry {
  const storedValues: Record<string, StoredFieldValue> = {}
  const normalizedRelations: EntryRelation[] = []

  for (const [fieldDefinitionId, fieldValue] of Object.entries(allValues)) {
    if (fieldValue.type !== 'relation') {
      storedValues[fieldDefinitionId] = fieldValue
      continue
    }
    fieldValue.value.forEach((reference, order) => {
      normalizedRelations.push({
        id: legacyRelationId(sourceTable, sourceId, fieldDefinitionId, order),
        sourceEntryId: entry.id,
        fieldDefinitionId,
        relationDefinitionId: `relation-definition:${fieldDefinitionId}`,
        ...(reference.entryId === undefined ? {} : { targetEntryId: reference.entryId }),
        ...(reference.label === undefined ? {} : { targetLabel: reference.label }),
        ...(reference.relation === undefined ? {} : { relation: reference.relation }),
        ...(reference.unresolved === undefined ? {} : { unresolved: reference.unresolved }),
        order,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        deleted: entry.deleted,
        legacy: { sourceTable, sourceId },
      })
    })
  }

  return { entry: { ...entry, values: storedValues }, relations: normalizedRelations }
}

export function characterToEncyclopediaEntry(character: Character): ConvertedLegacyEntry {
  const allValues = withCustomValues(definedValues({
    field_character_race: text(character.race),
    field_character_element: text(character.element),
    field_character_occupation: text(character.occupation),
    field_character_faction: text(character.faction),
    [LEGACY_SCALAR_FIELD_IDS.characterFactionId]: text(character.factionId),
    [LEGACY_SCALAR_FIELD_IDS.characterBio]: text(character.bio),
    [LEGACY_SCALAR_FIELD_IDS.characterLifeStory]: text(character.lifeStory),
    field_character_nationality: relations(character.countryId == null
      ? []
      : [resolvedReference('countries', character.countryId)]),
    field_character_nationality_legacy: text(character.nationalityLegacy),
    field_character_height: text(character.height),
    field_character_birthday: text(character.birthday),
    field_character_is_major: text(character.isMajor),
    field_character_related_characters: relations(character.relatedCharacters.map((reference) =>
      reference.characterId === undefined
        ? unresolvedReference('character', undefined, reference.name, reference.relation)
        : resolvedReference('characters', reference.characterId, reference.relation, reference.name))),
    field_character_avatar: images([{ url: character.avatarUrl, role: 'avatar' }]),
    field_character_avatars: images(character.avatars.map((image) => ({
      url: image.url,
      role: image.type,
    }))),
    field_character_gallery: images(character.gallery.map((image) => ({
      url: image.url,
      ...(image.caption === undefined ? {} : { caption: image.caption }),
    }))),
  }), character.custom)

  const entry: EncyclopediaEntry = {
    id: legacyEntryId('characters', character.id),
    encyclopediaDefinitionId: LEGACY_TABLE_DEFINITION_IDS.characters,
    title: character.name,
    aliases: [...character.aliases],
    ...(character.headerUrl === undefined || character.headerUrl === '' ? {} : { header: character.headerUrl }),
    body: bodyFromDocument(character.document, [character.bio, character.lifeStory].filter(Boolean).join('\n\n')),
    values: {},
    tagIds: [...character.tags],
    ...(character.graphPosition === undefined ? {} : { graphPosition: { ...character.graphPosition } }),
    order: character.order ?? character.id,
    createdAt: character.createdAt,
    updatedAt: character.updatedAt,
    deleted: character.deleted,
    legacy: { table: 'characters', id: character.id },
  }
  return normalizeRelations(entry, allValues, 'characters', character.id)
}

export function eventToEncyclopediaEntry(event: Event): ConvertedLegacyEntry {
  const allValues = withCustomValues(definedValues({
    field_event_time: text(event.time),
    field_event_end_time: text(event.endTime),
    field_event_location: text(event.location),
    field_event_summary: text(event.summary),
    [LEGACY_SCALAR_FIELD_IDS.eventContent]: text(event.content),
    field_event_is_major: text(event.isMajor),
    field_event_characters: relations(event.characters.map((id) => resolvedReference('characters', id))),
    field_event_countries: relations((event.countries ?? []).map((id) => resolvedReference('countries', id))),
    field_event_parent: relations(event.parentEventId === null
      ? []
      : [resolvedReference('events', event.parentEventId)]),
    field_event_related_events: relations(event.relations.map((item) =>
      resolvedReference('events', item.targetId, item.relation))),
    field_event_images: images(event.images.map((image) => ({ url: image.url, caption: image.caption }))),
  }), event.custom)

  const entry: EncyclopediaEntry = {
    id: legacyEntryId('events', event.id),
    encyclopediaDefinitionId: LEGACY_TABLE_DEFINITION_IDS.events,
    title: event.title,
    aliases: [...(event.aliases ?? [])],
    ...(event.headerUrl === undefined || event.headerUrl === '' ? {} : { header: event.headerUrl }),
    body: bodyFromDocument(event.document, event.content),
    values: {},
    tagIds: [...event.tags],
    ...(event.graphPosition === undefined ? {} : { graphPosition: { ...event.graphPosition } }),
    order: event.order ?? event.id,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    deleted: event.deleted,
    legacy: { table: 'events', id: event.id },
  }
  return normalizeRelations(entry, allValues, 'events', event.id)
}

export function countryToEncyclopediaEntry(country: Country): ConvertedLegacyEntry {
  // country.characters/events are legacy mirrors, so they intentionally do not become source facts.
  const allValues = withCustomValues(definedValues({
    field_country_system: text(country.system),
    field_country_geography: text(country.geography),
    field_country_culture: text(country.culture),
    field_country_description: text(country.description),
    field_country_parent: relations(country.parentId === null
      ? []
      : [resolvedReference('countries', country.parentId)]),
    field_country_flag: images(country.flagUrl === undefined ? [] : [{ url: country.flagUrl }]),
  }), country.custom)

  const entry: EncyclopediaEntry = {
    id: legacyEntryId('countries', country.id),
    encyclopediaDefinitionId: LEGACY_TABLE_DEFINITION_IDS.countries,
    title: country.name,
    aliases: [...(country.aliases ?? [])],
    ...(country.headerUrl === undefined || country.headerUrl === '' ? {} : { header: country.headerUrl }),
    body: bodyFromDocument(country.document, country.description),
    values: {},
    tagIds: [...country.tags],
    ...(country.graphPosition === undefined ? {} : { graphPosition: { ...country.graphPosition } }),
    order: country.order ?? country.id,
    createdAt: country.createdAt,
    updatedAt: country.updatedAt,
    deleted: country.deleted,
    legacy: { table: 'countries', id: country.id },
  }
  return normalizeRelations(entry, allValues, 'countries', country.id)
}

export function worldEntryToEncyclopediaEntry(
  worldEntry: WorldEntry,
  fieldIdsByLegacyKey?: ReadonlyMap<string, string>,
): ConvertedLegacyEntry {
  const encyclopediaDefinitionId = worldEntry.collectionId ?? 'def_world'
  const allValues = withCustomValues(definedValues({
    field_world_is_concept: text(worldEntry.isConcept),
    [LEGACY_SCALAR_FIELD_IDS.worldContent]: text(worldEntry.content),
    [LEGACY_SCALAR_FIELD_IDS.worldCategory]: text(worldEntry.category),
    field_world_parent: relations(worldEntry.parentId === null
      ? []
      : [resolvedReference('worldEntries', worldEntry.parentId)]),
    field_world_references: relations(worldEntry.references.map(worldReference)),
  }), worldEntry.custom, fieldIdsByLegacyKey)

  const entry: EncyclopediaEntry = {
    id: legacyEntryId('worldEntries', worldEntry.id),
    encyclopediaDefinitionId,
    title: worldEntry.title,
    aliases: [...(worldEntry.aliases ?? [])],
    ...(worldEntry.headerUrl === undefined || worldEntry.headerUrl === '' ? {} : { header: worldEntry.headerUrl }),
    body: bodyFromDocument(worldEntry.document, worldEntry.content),
    values: {},
    tagIds: [...worldEntry.tags],
    ...(worldEntry.graphPosition === undefined ? {} : { graphPosition: { ...worldEntry.graphPosition } }),
    order: worldEntry.order,
    createdAt: worldEntry.createdAt,
    updatedAt: worldEntry.updatedAt,
    deleted: worldEntry.deleted,
    legacy: { table: 'worldEntries', id: worldEntry.id },
  }
  return normalizeRelations(entry, allValues, 'worldEntries', worldEntry.id)
}
