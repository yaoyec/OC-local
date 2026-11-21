/**
 * 空回收站 / 永久删除的**落盘契约**自检。
 *
 * 为什么需要它：vault 落盘中间件忽略 `deleteRange`（绝不成批删文件），所以任何
 * `where(...).delete()` 在笔记库模式下都会被静默跳过 —— 界面上「已删除」，磁盘上还在，
 * 重新扫描就复活。这里用替身替换 Dexie 的读写方法，断言我们只走**逐条**删除。
 *
 * 用法：npx tsx scripts/trash-purge-check.ts
 */
import assert from 'node:assert/strict'
import { db } from '../src/lib/db'
import { permanentlyDeleteEntry } from '../src/lib/encyclopedia/services'
import { purgeTrash } from '../src/features/trash/services'

let checks = 0
function ok(value: unknown, message: string): void {
  assert.ok(value, message)
  checks += 1
}

function equal<T>(actual: T, expected: T, message: string): void {
  assert.deepEqual(actual, expected, message)
  checks += 1
}

interface Calls {
  entryDeletes: string[]
  relationDeletes: string[]
  fieldDeletes: string[]
  relationDefinitionDeletes: string[]
  definitionDeletes: string[]
  rangeDeletes: number
  bulkDeletes: number
}

const calls: Calls = {
  entryDeletes: [],
  relationDeletes: [],
  fieldDeletes: [],
  relationDefinitionDeletes: [],
  definitionDeletes: [],
  rangeDeletes: 0,
  bulkDeletes: 0,
}

type Row = Record<string, unknown>

function fakeCollection(rows: Row[], key: string, onDelete: (id: string) => void, ids: string[]) {
  return {
    where: (field: string) => ({
      equals: (value: string) => ({
        primaryKeys: async () => rows
          .filter((row) => row[field] === value)
          .map((row) => String(row.id)),
        toArray: async () => rows.filter((row) => row[field] === value),
        delete: async () => {
          calls.rangeDeletes += 1
          void ids
        },
      }),
    }),
    filter: (predicate: (row: Row) => boolean) => ({
      toArray: async () => rows.filter(predicate),
    }),
    toArray: async () => rows,
    get: async (id: string) => rows.find((row) => String(row.id) === id),
    delete: async (id: string) => { onDelete(String(id)); void key },
  }
}

const entriesRows: Row[] = [
  { id: 'entry_a', title: 'A', deleted: true, encyclopediaDefinitionId: 'def_a' },
  { id: 'entry_b', title: 'B', deleted: true, encyclopediaDefinitionId: 'def_a' },
  { id: 'entry_live', title: 'Live', deleted: false, encyclopediaDefinitionId: 'def_a' },
]
const relationRows: Row[] = [
  { id: 'rel_1', sourceEntryId: 'entry_a', targetEntryId: 'entry_live', fieldDefinitionId: 'f1' },
  { id: 'rel_2', sourceEntryId: 'entry_live', targetEntryId: 'entry_a', fieldDefinitionId: 'f1' },
]
const definitionRows: Row[] = [
  { id: 'def_gone', deleted: true },
  { id: 'def_a', deleted: false },
]
const fieldRows: Row[] = [
  { id: 'field_1', encyclopediaDefinitionId: 'def_gone' },
  { id: 'field_2', encyclopediaDefinitionId: 'def_gone' },
]
const definitionRelationRows: Row[] = [{ id: 'fieldrel_1', encyclopediaDefinitionId: 'def_gone' }]

// Replace the Dexie surface that the delete paths touch. `bulkDelete`/`deleteRange` are counted so a
// regression that reintroduces them fails loudly instead of silently skipping files.
const originalTransaction = db.transaction.bind(db)
const originalTables = {
  entries: db.entries,
  entryRelations: db.entryRelations,
  encyclopediaDefinitions: db.encyclopediaDefinitions,
  fieldDefinitions: db.fieldDefinitions,
  relationDefinitions: db.relationDefinitions,
}

async function main(): Promise<void> {
try {
  const patch = <T extends object>(target: T, value: Record<string, unknown>): void => {
    Object.assign(target, value)
  }
  patch(db, {
    transaction: async (...args: unknown[]) => {
      const callback = args[args.length - 1]
      if (typeof callback === 'function') return (callback as () => Promise<unknown>)()
      return originalTransaction(args[0] as never, args[1] as never, args[2] as never)
    },
  })
  patch(db.entries, fakeCollection(
    entriesRows,
    'id',
    (id) => { calls.entryDeletes.push(id) },
    [],
  ) as never)
  patch(db.entries, {
    get: async (id: string) => entriesRows.find((row) => row.id === id),
  })
  patch(db.entryRelations, fakeCollection(
    relationRows,
    'id',
    (id) => { calls.relationDeletes.push(id) },
    [],
  ) as never)
  patch(db.entryRelations, {
    where: (field: string) => ({
      equals: (value: string) => ({
        primaryKeys: async () => relationRows
          .filter((row) => row[field] === value)
          .map((row) => String(row.id)),
      }),
    }),
    bulkDelete: async () => { calls.bulkDeletes += 1 },
  } as never)
  patch(db.encyclopediaDefinitions, fakeCollection(
    definitionRows,
    'id',
    (id) => { calls.definitionDeletes.push(id) },
    [],
  ) as never)
  patch(db.fieldDefinitions, fakeCollection(
    fieldRows,
    'id',
    (id) => { calls.fieldDeletes.push(id) },
    [],
  ) as never)
  patch(db.relationDefinitions, fakeCollection(
    definitionRelationRows,
    'id',
    (id) => { calls.relationDefinitionDeletes.push(id) },
    [],
  ) as never)

  await permanentlyDeleteEntry('entry_a')
  equal(calls.entryDeletes, ['entry_a'], '永久删除必须逐条删除条目')
  equal(calls.relationDeletes.sort(), ['rel_1', 'rel_2'], '两条边都必须是逐条删除（含入边）')
  equal(calls.bulkDeletes, 0, '不得使用 bulkDelete：vault 中间件会忽略它')

  calls.entryDeletes = []
  calls.relationDeletes = []
  await purgeTrash()
  equal(calls.entryDeletes.sort(), ['entry_a', 'entry_b'], '空回收站只删已进回收站的条目')
  ok(!calls.entryDeletes.includes('entry_live'), '未删除的条目绝不能被清空操作带走')
  equal(calls.fieldDeletes.sort(), ['field_1', 'field_2'], '已删分类的字段必须逐条删除')
  equal(calls.relationDefinitionDeletes, ['fieldrel_1'], '已删分类的关系定义必须逐条删除')
  equal(calls.definitionDeletes, ['def_gone'], '只删除已软删的分类')
  equal(calls.rangeDeletes, 0, '任何路径都不得走 where().delete()（deleteRange 会被忽略）')
} finally {
  Object.assign(db, originalTables)
  Object.assign(db, { transaction: originalTransaction })
}

console.log(`trash purge contract check: ${checks} 项断言通过`)
}

void main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
