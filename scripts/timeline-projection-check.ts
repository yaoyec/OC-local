import assert from 'node:assert/strict'
import { projectTimelineData } from '../src/features/timeline/projection'
import {
  buildProjectionSnapshot,
  type EncyclopediaProjectionRows,
} from '../src/lib/encyclopedia/projections'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
} from '../src/lib/encyclopedia/types'

const NOW = 1_000

function definition(id: string, order: number): EncyclopediaDefinition {
  return {
    id,
    name: `Definition ${id}`,
    order,
    sections: [],
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function field(
  id: string,
  definitionId: string,
  order: number,
  semanticRole: NonNullable<FieldDefinition['metadata']>['semanticRole'],
): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    sectionId: 'details',
    label: `Misleading ${id}`,
    type: 'text',
    cardinality: 'one',
    order,
    metadata: { semanticRole },
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function entry(
  id: string,
  definitionId: string,
  title: string,
  order: number,
  values: EncyclopediaEntry['values'],
): EncyclopediaEntry {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    title,
    aliases: [],
    body: '',
    values,
    tagIds: [],
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function main(): void {
  const rows: EncyclopediaProjectionRows = {
    definitions: [definition('custom_b', 1), definition('custom_a', 0)],
    fieldDefinitions: [
      field('a_start', 'custom_a', 0, 'temporal-start'),
      field('a_end', 'custom_a', 1, 'temporal-end'),
      field('a_location', 'custom_a', 2, 'location'),
      field('a_major', 'custom_a', 3, 'major'),
      field('b_start', 'custom_b', 0, 'temporal-start'),
      field('b_end', 'custom_b', 1, 'temporal-end'),
      field('b_major', 'custom_b', 2, 'major'),
      {
        ...field('looks_like_time', 'custom_b', 3, undefined),
        label: '时间',
        metadata: {},
      },
    ],
    relationDefinitions: [],
    entries: [
      entry('ignored', 'custom_b', 'Ignored label-only entry', 0, {
        looks_like_time: { type: 'text', value: '1' },
      }),
      entry('same', 'custom_b', 'Same', 1, {
        b_start: { type: 'text', value: '50' },
      }),
      entry('end-only', 'custom_a', 'End only', 2, {
        a_end: { type: 'text', value: '40' },
        a_location: { type: 'text', value: 'Harbor' },
      }),
      entry('same', 'custom_a', 'Same', 3, {
        a_start: { type: 'text', value: '50' },
        a_major: { type: 'text', value: '是' },
      }),
      entry('range', 'custom_a', 'Range', 4, {
        a_start: { type: 'text', value: '-10' },
        a_end: { type: 'text', value: '-8' },
      }),
    ],
    entryRelations: [
      {
        id: 'edge',
        sourceEntryId: 'range',
        fieldDefinitionId: 'relation_field',
        targetEntryId: 'end-only',
        order: 0,
        createdAt: NOW,
        updatedAt: NOW,
        deleted: false,
      } satisfies EntryRelation,
    ],
  }

  const forward = projectTimelineData(buildProjectionSnapshot(rows))
  const reversed = projectTimelineData(buildProjectionSnapshot({
    ...rows,
    definitions: [...rows.definitions].reverse(),
    fieldDefinitions: [...rows.fieldDefinitions].reverse(),
    entries: [...rows.entries].reverse(),
    entryRelations: [...rows.entryRelations].reverse(),
  }))

  assert.deepEqual(
    forward.events.map((event) => `${event.ref.definitionId}:${event.ref.entryId}`),
    ['custom_a:range', 'custom_a:end-only', 'custom_a:same', 'custom_b:same'],
  )
  assert.deepEqual(forward, reversed)
  assert.equal(forward.events.some((event) => event.ref.entryId === 'ignored'), false)

  const endOnly = forward.events[1]
  assert.equal(endOnly.startTime, undefined)
  assert.equal(endOnly.endTime, '40')
  assert.equal(endOnly.location, 'Harbor')

  const major = forward.events[2]
  assert.equal(major.isMajor, true)
  assert.deepEqual(major.ref, { definitionId: 'custom_a', entryId: 'same' })

  const range = forward.events[0]
  assert.equal(range.startTime, '-10')
  assert.equal(range.endTime, '-8')
  assert.deepEqual(range.outgoingRelations.map((relation) => relation.id), ['edge'])
  assert.equal(range.incomingRelations.length, 0)

  console.log('timeline projection check: passed (12 assertions)')
}

main()
