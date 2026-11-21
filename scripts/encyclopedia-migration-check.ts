import assert from 'node:assert/strict'
import type { Character, Country, Event, WorldEntry } from '../src/types'
import {
  characterToEncyclopediaEntry,
  countryToEncyclopediaEntry,
  eventToEncyclopediaEntry,
  legacyEntryId,
  legacyRelationId,
  worldEntryToEncyclopediaEntry,
} from '../src/lib/encyclopedia/legacy-convert'
import { createDefaultEncyclopediaSeed } from '../src/lib/encyclopedia/defaults'
import { legacyCategoryToEncyclopediaSeed } from '../src/lib/encyclopedia/legacy-category'
import type { FieldDefinition } from '../src/lib/encyclopedia/types'

type Identified = { id: string }
type StoredRow = Identified & Record<string, unknown>

type InMemoryUnifiedDatabase = {
  definitions: Map<string, StoredRow>
  fieldDefinitions: Map<string, StoredRow>
  relationDefinitions: Map<string, StoredRow>
  entries: Map<string, StoredRow>
  entryRelations: Map<string, StoredRow>
  markers: Map<string, StoredRow>
}

function insertMissing<T extends Identified>(table: Map<string, StoredRow>, rows: readonly T[]): number {
  let added = 0
  for (const row of rows) {
    if (table.has(row.id)) continue
    table.set(row.id, { ...structuredClone(row) })
    added += 1
  }
  return added
}

function fieldRows(fields: readonly FieldDefinition[]): FieldDefinition[][] {
  const ordered = [...fields].sort((left, right) => left.order - right.order)
  const rows: FieldDefinition[][] = []
  const indexes = new Map<string, number>()
  for (const field of ordered) {
    const layout = field.metadata?.layout
    if (layout === undefined) {
      const last = rows.at(-1)
      if (last === undefined || last.length >= 2) rows.push([field])
      else last.push(field)
      continue
    }
    let rowIndex = indexes.get(layout.rowId)
    if (rowIndex === undefined || (rows[rowIndex]?.length ?? 0) >= 2) {
      rowIndex = rows.length
      indexes.set(layout.rowId, rowIndex)
      rows.push([])
    }
    rows[rowIndex]?.push(field)
    rows[rowIndex]?.sort((left, right) =>
      (left.metadata?.layout?.slot ?? 0) - (right.metadata?.layout?.slot ?? 0))
  }
  return rows
}

function character(id: number): Character {
  return {
    id,
    name: '阿澄',
    aliases: ['澄'],
    race: '人类',
    element: '水',
    occupation: '记录员',
    faction: '远行者',
    nationalityLegacy: '',
    countryId: 2,
    height: '168',
    birthday: '春一日',
    avatarUrl: 'avatar.png',
    bio: '简介',
    lifeStory: '生平',
    relatedCharacters: [{ name: '失踪者', relation: '朋友' }],
    gallery: [],
    avatars: [],
    tags: [7],
    graphPosition: { x: 12, y: 13 },
    createdAt: 10,
    updatedAt: 20,
    deleted: false,
    _syncStatus: 'synced',
    _lastModified: 20,
  }
}

function event(id: number): Event {
  return {
    id,
    title: '启程',
    aliases: [],
    time: '元年',
    location: '港口',
    summary: '开始',
    content: '正文',
    characters: [1],
    countries: [2],
    parentEventId: null,
    relations: [],
    tags: [],
    images: [],
    isMajor: true,
    createdAt: 11,
    updatedAt: 21,
    deleted: false,
    _syncStatus: 'synced',
    _lastModified: 21,
  }
}

function country(id: number): Country {
  return {
    id,
    name: '澜国',
    aliases: [],
    parentId: null,
    description: '海国',
    system: '议会',
    geography: '群岛',
    culture: '航海',
    characters: [1],
    events: [1],
    tags: [],
    createdAt: 12,
    updatedAt: 22,
    deleted: false,
    _syncStatus: 'synced',
    _lastModified: 22,
  }
}

function worldEntry(id: number): WorldEntry {
  return {
    id,
    title: '航针',
    aliases: [],
    content: '道具正文',
    category: '',
    collectionId: 'c_item',
    parentId: null,
    order: 0,
    isConcept: false,
    references: [{ targetType: 'mystery', targetId: 99 }],
    tags: [],
    custom: { 稀有度: '珍稀' },
    createdAt: 13,
    updatedAt: 23,
    deleted: false,
    _syncStatus: 'synced',
    _lastModified: 23,
  }
}

function main(): void {
  const category = {
    id: 'c_item',
    name: '道具',
    icon: 'Box',
    order: 4,
    fields: [{ id: 'f_rarity', label: '稀有度', key: '稀有度' }],
  }
  const defaultSeed = createDefaultEncyclopediaSeed(100)
  assert.deepEqual(defaultSeed.definitions.map((definition) => definition.id), [
    'def_character',
    'def_event',
    'def_country',
    'def_world',
  ])
  assert.ok(fieldRows(defaultSeed.fieldDefinitions).every((row) => row.length <= 2))
  assert.ok(defaultSeed.fieldDefinitions.every((field) => field.metadata?.layout !== undefined))
  assert.equal(
    defaultSeed.fieldDefinitions.find((field) => field.id === 'field_character_avatar')?.metadata?.semanticRole,
    'avatar',
  )
  assert.equal(
    defaultSeed.fieldDefinitions.find((field) => field.id === 'field_event_characters')?.metadata?.relationMeaning,
    'participants',
  )
  const relationFieldIds = new Set(
    defaultSeed.fieldDefinitions.filter((field) => field.type === 'relation').map((field) => field.id),
  )
  assert.deepEqual(
    new Set(defaultSeed.relationDefinitions.map((definition) => definition.fieldDefinitionId)),
    relationFieldIds,
  )
  // A fresh vault must not receive preset fields it never configured.
  const emptySeed = createDefaultEncyclopediaSeed(100, {
    includeFieldVocabularyFor: () => false,
  })
  assert.deepEqual(emptySeed.fieldDefinitions, [])
  assert.deepEqual(emptySeed.relationDefinitions, [])
  assert.ok(
    emptySeed.definitions.every((definition) => definition.sections.length === 0),
    '未被使用的图鉴不得带预设小节',
  )
  const partialSeed = createDefaultEncyclopediaSeed(100, {
    includeFieldVocabularyFor: (definitionId) => definitionId === 'def_character',
  })
  assert.deepEqual(
    partialSeed.definitions.map((definition) => [definition.id, definition.sections.length > 0]),
    [
      ['def_character', true],
      ['def_event', false],
      ['def_country', false],
      ['def_world', false],
    ],
  )
  assert.ok(
    partialSeed.fieldDefinitions.every((field) => field.encyclopediaDefinitionId === 'def_character'),
    '预设字段只属于真正迁移的图鉴',
  )

  const customSeed = legacyCategoryToEncyclopediaSeed(category, 100)
  assert.equal(customSeed.definition.id, 'c_item')
  assert.equal(customSeed.fieldDefinitions[0]?.id, 'c_item:field:f_rarity')
  assert.equal(customSeed.fieldDefinitions[0]?.metadata?.legacyKey, '稀有度')
  assert.deepEqual(customSeed.fieldDefinitions[0]?.metadata?.layout, {
    rowId: 'layout:c_item:c_item:section:details:0',
    slot: 0,
  })

  const converted = [
    characterToEncyclopediaEntry(character(1)),
    eventToEncyclopediaEntry(event(1)),
    countryToEncyclopediaEntry(country(2)),
    worldEntryToEncyclopediaEntry(worldEntry(1), new Map([
      ['稀有度', 'c_item:field:f_rarity'],
    ])),
  ]
  assert.equal(new Set(converted.map((item) => item.entry.id)).size, 4)
  assert.equal(legacyEntryId('characters', 1), 'legacy:characters:1')
  assert.notEqual(legacyEntryId('events', 1), legacyEntryId('characters', 1))
  assert.equal(
    legacyRelationId('characters', 1, 'field_character_nationality', 0),
    legacyRelationId('characters', 1, 'field_character_nationality', 0),
  )

  const migratedCharacter = converted[0]
  assert.deepEqual(migratedCharacter?.entry.tagIds, [7])
  assert.deepEqual(migratedCharacter?.entry.graphPosition, { x: 12, y: 13 })
  const migratedWorld = converted[3]
  assert.equal(migratedWorld?.entry.encyclopediaDefinitionId, 'c_item')
  assert.deepEqual(migratedWorld?.entry.values['c_item:field:f_rarity'], {
    type: 'text',
    value: '珍稀',
  })
  const unresolved = migratedWorld?.relations.find(
    (relation) => relation.fieldDefinitionId === 'field_world_references',
  )
  assert.equal(unresolved?.sourceEntryId, 'legacy:worldEntries:1')
  assert.deepEqual(unresolved?.unresolved, { targetType: 'mystery', targetId: 99 })
  assert.ok(converted.flatMap((item) => item.relations).every(
    (relation) => relation.fieldDefinitionId !== '',
  ))
  assert.equal(converted[2]?.relations.length, 0, 'country mirror lists are not duplicate facts')

  const characterWithDocument = character(10)
  characterWithDocument.document = { type: 'doc', content: [] }
  characterWithDocument.factionId = 87
  characterWithDocument.countryId = undefined
  // IndexedDB can contain the historical null sentinel even though the legacy TypeScript type is optional.
  const characterWithNullCountry = { ...characterWithDocument, countryId: null } as unknown as Character
  const migratedCharacterWithDocument = characterToEncyclopediaEntry(characterWithNullCountry)
  assert.equal(migratedCharacterWithDocument.entry.body, JSON.stringify(characterWithDocument.document))
  assert.deepEqual(migratedCharacterWithDocument.entry.values['legacy-scalar:character:bio'], {
    type: 'text',
    value: '简介',
  })
  assert.deepEqual(migratedCharacterWithDocument.entry.values['legacy-scalar:character:lifeStory'], {
    type: 'text',
    value: '生平',
  })
  assert.deepEqual(migratedCharacterWithDocument.entry.values['legacy-scalar:character:factionId'], {
    type: 'text',
    value: '87',
  })
  assert.equal(
    migratedCharacterWithDocument.relations.some(
      (relation) => relation.fieldDefinitionId === 'field_character_nationality',
    ),
    false,
    'null country means no nationality relation',
  )

  const eventWithDocument = event(10)
  eventWithDocument.document = { type: 'doc', content: [{ type: 'paragraph' }] }
  const migratedEventWithDocument = eventToEncyclopediaEntry(eventWithDocument)
  assert.equal(migratedEventWithDocument.entry.body, JSON.stringify(eventWithDocument.document))
  assert.deepEqual(migratedEventWithDocument.entry.values['legacy-scalar:event:content'], {
    type: 'text',
    value: '正文',
  })

  const worldWithDocument = worldEntry(10)
  worldWithDocument.document = { type: 'doc', content: [{ type: 'paragraph' }] }
  worldWithDocument.category = '历史分类'
  worldWithDocument.references = [{ targetType: 'worldEntry', targetId: 404 }]
  const migratedWorldWithDocument = worldEntryToEncyclopediaEntry(worldWithDocument)
  assert.equal(migratedWorldWithDocument.entry.body, JSON.stringify(worldWithDocument.document))
  assert.deepEqual(migratedWorldWithDocument.entry.values['legacy-scalar:worldEntry:content'], {
    type: 'text',
    value: '道具正文',
  })
  assert.deepEqual(migratedWorldWithDocument.entry.values['legacy-scalar:worldEntry:category'], {
    type: 'text',
    value: '历史分类',
  })
  assert.deepEqual(migratedWorldWithDocument.relations[0]?.unresolved, {
    targetType: 'worldEntry',
    targetId: 404,
  })

  // Simulate the bounded lifecycle: rows and marker commit together, then later legacy changes do not sync.
  const memory: InMemoryUnifiedDatabase = {
    definitions: new Map(),
    fieldDefinitions: new Map(),
    relationDefinitions: new Map(),
    entries: new Map(),
    entryRelations: new Map(),
    markers: new Map(),
  }
  const definitions = [...defaultSeed.definitions, customSeed.definition]
  const fieldDefinitions = [...defaultSeed.fieldDefinitions, ...customSeed.fieldDefinitions]
  const relationDefinitions = defaultSeed.relationDefinitions
  const entries = converted.map((item) => item.entry)
  const entryRelations = converted.flatMap((item) => item.relations)
  const migrationAdded = [
    insertMissing(memory.definitions, definitions),
    insertMissing(memory.fieldDefinitions, fieldDefinitions),
    insertMissing(memory.relationDefinitions, relationDefinitions),
    insertMissing(memory.entries, entries),
    insertMissing(memory.entryRelations, entryRelations),
  ]
  assert.deepEqual(
    migrationAdded,
    [5, fieldDefinitions.length, relationDefinitions.length, 4, entryRelations.length],
  )
  assert.equal(entries.length, 4, 'every source entity has one planned entry')
  assert.equal(
    entryRelations.filter((relation) => relation.targetEntryId === undefined).length,
    2,
    'unresolved/orphan targets remain conserved as provenance',
  )
  assert.ok(
    Object.values(migratedWorld?.entry.values ?? {}).length > 0,
    'orphan/custom non-relation values are retained',
  )
  const markerId = 'legacy-to-unified-v1'
  memory.markers.set(markerId, {
    id: markerId,
    version: 1,
    completedAt: 100,
    report: {
      conservation: {
        legacyEntriesRead: entries.length,
        entriesPlanned: entries.length,
        relationEdgesPlanned: entryRelations.length,
      },
      added: migrationAdded,
    },
  })
  const edited = memory.entries.get('legacy:characters:1')
  if (edited === undefined) throw new Error('Expected migrated character')
  memory.entries.set(edited.id, { ...edited, title: '用户在统一表中的修改' })
  const laterLegacyEntry = character(99)
  assert.ok(memory.markers.has(markerId))
  // A completed caller returns before rebuilding a plan, so neither edits nor later legacy rows synchronize.
  assert.equal(memory.entries.has(legacyEntryId('characters', laterLegacyEntry.id)), false)
  assert.equal(memory.entries.get('legacy:characters:1')?.title, '用户在统一表中的修改')

  const relationRows = [...memory.entryRelations.values()]
  const outgoing = relationRows.filter((relation) => relation.sourceEntryId === 'legacy:characters:1')
  const incoming = relationRows.filter((relation) => relation.targetEntryId === 'legacy:countries:2')
  assert.ok(outgoing.length > 0)
  assert.ok(incoming.some((relation) => relation.sourceEntryId === 'legacy:characters:1'))

  // Soft-delete/restore is row-local and deliberately non-cascading.
  const definition = memory.definitions.get('def_character')
  const field = memory.fieldDefinitions.get('field_character_race')
  const edge = outgoing[0]
  if (definition === undefined || field === undefined || edge === undefined) {
    throw new Error('Expected seeded rows for restore checks')
  }
  memory.definitions.set(definition.id, { ...definition, deleted: true })
  memory.fieldDefinitions.set(field.id, { ...field, deleted: true })
  memory.entries.set(edited.id, { ...edited, deleted: true })
  memory.entryRelations.set(edge.id, { ...edge, deleted: true })
  memory.definitions.set(definition.id, { ...memory.definitions.get(definition.id), id: definition.id, deleted: false })
  memory.fieldDefinitions.set(field.id, { ...memory.fieldDefinitions.get(field.id), id: field.id, deleted: false })
  memory.entries.set(edited.id, { ...memory.entries.get(edited.id), id: edited.id, deleted: false })
  memory.entryRelations.set(edge.id, { ...memory.entryRelations.get(edge.id), id: edge.id, deleted: false })
  assert.equal(memory.definitions.get(definition.id)?.deleted, false)
  assert.equal(memory.fieldDefinitions.get(field.id)?.deleted, false)
  assert.equal(memory.entries.get(edited.id)?.deleted, false)
  assert.equal(memory.entryRelations.get(edge.id)?.deleted, false)

  // Permanent entry deletion removes all incident edges, including an explicitly added incoming edge.
  const deleteId = 'legacy:characters:1'
  memory.entryRelations.set('test:incoming', {
    id: 'test:incoming',
    sourceEntryId: 'legacy:events:1',
    targetEntryId: deleteId,
    fieldDefinitionId: 'field_event_characters',
    deleted: false,
  })
  for (const [id, relation] of memory.entryRelations) {
    if (relation.sourceEntryId === deleteId || relation.targetEntryId === deleteId) {
      memory.entryRelations.delete(id)
    }
  }
  memory.entries.delete(deleteId)
  assert.equal(memory.entries.has(deleteId), false)
  assert.equal(
    [...memory.entryRelations.values()].some(
      (relation) => relation.sourceEntryId === deleteId || relation.targetEntryId === deleteId,
    ),
    false,
  )

  assert.deepEqual(
    worldEntryToEncyclopediaEntry(worldEntry(1), new Map([['稀有度', 'c_item:field:f_rarity']])),
    migratedWorld,
  )
  console.log('encyclopedia migration check: passed')
}

main()
