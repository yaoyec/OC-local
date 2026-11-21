import assert from 'node:assert/strict'
import { describeTemporalConflicts, temporalRoleConflicts } from '../src/lib/encyclopedia/temporal-roles'
import { projectEntrySummary, buildProjectionSnapshot } from '../src/lib/encyclopedia/projections'
import { projectTimelineData } from '../src/features/timeline/projection'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  FieldDefinition,
} from '../src/lib/encyclopedia/types'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

const NOW = 1_000
const DEFINITION_ID = 'def_test'

function field(
  id: string,
  label: string,
  role: 'temporal-start' | 'temporal-end' | undefined,
  order: number,
  deleted = false,
): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: DEFINITION_ID,
    sectionId: 'section_a',
    label,
    type: 'time',
    cardinality: 'one',
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
    metadata: {
      layout: { rowId: `layout:${id}`, slot: 0 },
      ...(role === undefined ? {} : { semanticRole: role }),
    },
  }
}

function definition(): EncyclopediaDefinition {
  return {
    id: DEFINITION_ID,
    name: '测试分类',
    order: 0,
    sections: [{ id: 'section_a', title: '基本信息', order: 0, deleted: false }],
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function entry(id: string, values: EncyclopediaEntry['values']): EncyclopediaEntry {
  return {
    id,
    encyclopediaDefinitionId: DEFINITION_ID,
    title: id,
    aliases: [],
    body: '',
    values,
    tagIds: [],
    order: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function snapshotWith(fieldDefinitions: FieldDefinition[], entries: EncyclopediaEntry[]) {
  return buildProjectionSnapshot({
    definitions: [definition()],
    fieldDefinitions,
    relationDefinitions: [],
    entries,
    entryRelations: [],
  })
}

// ── 1. 冲突检测 ────────────────────────────────────────────────────
equal(
  temporalRoleConflicts([field('a', '开始', 'temporal-start', 0)]),
  [],
  '单个开始字段不算冲突',
)
equal(
  temporalRoleConflicts([
    field('a', '开始', 'temporal-start', 0),
    field('b', '结束', 'temporal-end', 1),
  ]),
  [],
  '一个开始 + 一个结束不算冲突',
)

const startConflict = temporalRoleConflicts([
  field('a', 'dd', 'temporal-start', 0),
  field('b', 'pp', 'temporal-start', 1),
])
equal(startConflict, [{ role: 'temporal-start', count: 2 }], '两个开始字段必须判为冲突')
equal(describeTemporalConflicts(startConflict), '2 个「开始」')

equal(
  temporalRoleConflicts([
    field('a', '开始', 'temporal-start', 0),
    field('b', '旧开始', 'temporal-start', 1, true),
  ]),
  [],
  '已删除字段不参与冲突判定',
)

// ── 2. 冲突时时间线不收录（宁可不显示，也不猜）──────────────────────
const conflictedValues = {
  field_dd: { type: 'text' as const, value: '2026' },
  field_pp: { type: 'text' as const, value: '2999' },
}
const conflicted = snapshotWith(
  [field('field_dd', 'dd', 'temporal-start', 0), field('field_pp', 'pp', 'temporal-start', 1)],
  [entry('entry_baima', conflictedValues)],
)
equal(
  projectEntrySummary(entry('entry_baima', conflictedValues), conflicted.schema).temporal,
  undefined,
  '两个开始字段时不得产出 temporal（不能只取 2026 把 2999 丢掉）',
)
equal(
  projectTimelineData(conflicted).events.length,
  0,
  '冲突分类的条目不得进入时间线',
)

// ── 3. 无冲突时正常收录，起止都保留 ────────────────────────────────
const clean = snapshotWith(
  [field('field_start', '开始', 'temporal-start', 0), field('field_end', '结束', 'temporal-end', 1)],
  [entry('entry_ok', {
    field_start: { type: 'text', value: '2000-01-01' },
    field_end: { type: 'text', value: '2010-01-01' },
  })],
)
const cleanTimeline = projectTimelineData(clean)
equal(cleanTimeline.events.length, 1, '无冲突时必须收录')
equal(cleanTimeline.events[0]?.startTime, '2000-01-01')
equal(cleanTimeline.events[0]?.endTime, '2010-01-01')

// ── 4. 只有一个开始字段（点事件）也正常收录 ────────────────────────
const point = snapshotWith(
  [field('field_start', '开始', 'temporal-start', 0)],
  [entry('entry_point', { field_start: { type: 'text', value: '2026' } })],
)
const pointTimeline = projectTimelineData(point)
equal(pointTimeline.events.length, 1, '单开始字段必须收录为点事件')
equal(pointTimeline.events[0]?.startTime, '2026')
equal(pointTimeline.events[0]?.endTime, undefined, '点事件不得被编造结束时间')

console.log(`temporal roles check: passed (${assertions} assertions)`)
