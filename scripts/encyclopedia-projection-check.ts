import assert from 'node:assert/strict'
import {
  buildProjectionSnapshot,
  compileProjectionSchema,
  indexProjectedRelations,
  projectEntrySummary,
  projectNormalizedRelations,
} from '../src/lib/encyclopedia/projections'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '../src/lib/encyclopedia/types'

const NOW = 1_000

function definition(
  id: string,
  order: number,
  deleted = false,
): EncyclopediaDefinition {
  return {
    id,
    name: `Definition ${id}`,
    order,
    sections: [],
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
  }
}

function field(
  id: string,
  definitionId: string,
  order: number,
  metadata: FieldDefinition['metadata'] = {},
  deleted = false,
): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    sectionId: 'details',
    label: `Field ${id}`,
    type: metadata.relationMeaning === undefined ? 'text' : 'relation',
    cardinality: 'one',
    order,
    metadata,
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
  }
}

function relationDefinition(
  id: string,
  fieldDefinitionId: string,
  meaning: NonNullable<RelationDefinition['metadata']>['meaning'],
): RelationDefinition {
  return {
    id,
    encyclopediaDefinitionId: 'def_a',
    fieldDefinitionId,
    label: `Relation ${id}`,
    metadata: { meaning },
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function entry(
  id: string,
  definitionId: string,
  order: number,
  values: EncyclopediaEntry['values'] = {},
  deleted = false,
): EncyclopediaEntry {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    title: `Entry ${id}`,
    aliases: [`Alias ${id}`],
    body: '',
    values,
    tagIds: [],
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
  }
}

function edge(
  id: string,
  sourceEntryId: string,
  order: number,
  targetEntryId?: string,
): EntryRelation {
  return {
    id,
    sourceEntryId,
    fieldDefinitionId: 'field_relation',
    relationDefinitionId: 'relation_related',
    ...(targetEntryId === undefined ? {} : { targetEntryId }),
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function main(): void {
  const definitions = [definition('def_b', 0), definition('def_a', 0)]
  const fields = [
    field('field_unmarked_summary_label', 'def_a', -1),
    field('field_summary_z', 'def_a', 1, { semanticRole: 'summary' }),
    field('field_summary_a', 'def_a', 1, { semanticRole: 'summary' }),
    field('field_location', 'def_a', 2, { semanticRole: 'location' }),
    field('field_start', 'def_a', 3, { semanticRole: 'temporal-start' }),
    field('field_end', 'def_a', 4, { semanticRole: 'temporal-end' }),
    field('field_major', 'def_a', 5, { semanticRole: 'major' }),
    field('field_relation', 'def_a', 6, { relationMeaning: 'membership' }),
  ]
  const relationDefinitions = [
    relationDefinition('relation_related', 'field_relation', 'related'),
  ]

  const schema = compileProjectionSchema({
    definitions,
    fieldDefinitions: fields,
    relationDefinitions,
  })
  assert.deepEqual(schema.definitions.map((item) => item.id), ['def_a', 'def_b'])
  assert.deepEqual(
    schema.fieldDefinitionIdsBySemanticRole.get('summary'),
    ['field_summary_a', 'field_summary_z'],
  )
  assert.deepEqual(
    schema.fieldDefinitionIdsByRelationMeaning.get('membership'),
    ['field_relation'],
  )
  assert.deepEqual(
    schema.relationDefinitionIdsByMeaning.get('related'),
    ['relation_related'],
  )

  const reorderedSchema = compileProjectionSchema({
    definitions: [...definitions].reverse(),
    fieldDefinitions: [...fields].reverse(),
    relationDefinitions: [...relationDefinitions].reverse(),
  })
  assert.deepEqual(
    reorderedSchema.definitions.map((item) => item.id),
    schema.definitions.map((item) => item.id),
  )
  assert.deepEqual(
    reorderedSchema.fieldDefinitions.map((item) => item.id),
    schema.fieldDefinitions.map((item) => item.id),
  )

  const source = entry('source', 'def_a', 0, {
    field_unmarked_summary_label: { type: 'text', value: 'must not be inferred' },
    field_summary_a: { type: 'text', value: 'Explicit summary' },
    field_summary_z: { type: 'text', value: 'Second summary' },
    field_location: { type: 'text', value: 'Harbor' },
    field_start: { type: 'text', value: '1203' },
    field_end: { type: 'text', value: '1204' },
    field_major: { type: 'text', value: 'true' },
  })
  const target = entry('target', 'def_b', 1)
  const deletedTarget = entry('deleted-target', 'def_b', 2, {}, true)
  const summary = projectEntrySummary(source, schema)
  assert.deepEqual(summary.ref, { definitionId: 'def_a', entryId: 'source' })
  assert.equal(summary.summary, 'Explicit summary')
  assert.equal(summary.location, 'Harbor')
  assert.deepEqual(summary.temporal, { start: '1203', end: '1204' })
  assert.equal(summary.major, true)

  const relations: EntryRelation[] = [
    edge('edge_resolved', 'source', 0, 'target'),
    edge('edge_deleted', 'source', 1, 'deleted-target'),
    { ...edge('edge_missing', 'source', 2, 'missing-target'), targetLabel: 'Missing' },
    {
      ...edge('edge_unresolved', 'source', 3),
      targetLabel: 'Unknown',
      unresolved: { targetType: 'legacy', targetId: 7, targetLabel: 'Unknown' },
    },
    edge('edge_missing_source', 'missing-source', 4, 'target'),
  ]
  const projectedRelations = projectNormalizedRelations(
    [...relations].reverse(),
    schema,
    [source, target, deletedTarget],
  )
  assert.deepEqual(
    projectedRelations.map((relation) => relation.id),
    ['edge_missing_source', 'edge_resolved', 'edge_deleted', 'edge_missing', 'edge_unresolved'],
  )
  assert.equal(projectedRelations[1]?.direction, 'source-to-target')
  assert.equal(projectedRelations[1]?.meaning, 'related')
  assert.equal(projectedRelations[1]?.target.state, 'resolved')
  assert.equal(projectedRelations[2]?.target.state, 'deleted')
  assert.equal(projectedRelations[3]?.target.state, 'missing')
  assert.equal(projectedRelations[4]?.target.state, 'unresolved')
  assert.equal(projectedRelations[0]?.source.state, 'missing')

  const indexes = indexProjectedRelations(projectedRelations)
  assert.deepEqual(
    indexes.outgoingByEntryId.get('source')?.map((relation) => relation.id),
    ['edge_resolved', 'edge_deleted', 'edge_missing', 'edge_unresolved'],
  )
  assert.deepEqual(
    indexes.incomingByEntryId.get('target')?.map((relation) => relation.id),
    ['edge_missing_source', 'edge_resolved'],
  )
  assert.equal(indexes.incomingByEntryId.has('missing-target'), true)
  assert.equal(indexes.incomingByEntryId.has('Unknown'), false)

  const snapshot = buildProjectionSnapshot({
    definitions: [...definitions, definition('deleted-def', 9, true)],
    fieldDefinitions: [...fields, field('deleted-field', 'def_a', 9, {}, true)],
    relationDefinitions,
    entries: [source, target, deletedTarget],
    entryRelations: [
      ...relations,
      { ...edge('deleted-edge', 'source', 9, 'target'), deleted: true },
    ],
  })
  assert.deepEqual(snapshot.entries.map((item) => item.ref.entryId), ['source', 'target'])
  assert.equal(snapshot.schema.definitionById.has('deleted-def'), false)
  assert.equal(snapshot.schema.fieldDefinitionById.has('deleted-field'), false)
  assert.equal(snapshot.relationById.has('deleted-edge'), false)
  assert.equal(snapshot.relationById.get('edge_deleted')?.target.state, 'deleted')

  console.log('encyclopedia projection check: passed (31 assertions)')
}

main()
