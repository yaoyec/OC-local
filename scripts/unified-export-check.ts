import assert from 'node:assert/strict'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '../src/lib/encyclopedia/types'
import {
  buildActiveEncyclopediaView,
  orderEncyclopediaRows,
  relationTargetLabel,
  type EncyclopediaExportRows,
} from '../src/lib/export/encyclopedia'
import { buildEncyclopediaMarkdown } from '../src/lib/export/markdown'
import { buildUnifiedSite } from '../src/lib/export/site/unified'
import {
  assertVaultWriteSucceeded,
  composeEncyclopediaNote,
  composeEncyclopediaTrashNote,
} from '../src/lib/vault/export-dir'

const definitions: EncyclopediaDefinition[] = [{
  id: 'def', name: '百科', icon: 'Book', order: 1, createdAt: 1, updatedAt: 2, deleted: false,
  sections: [
    { id: 'second', title: '次节', order: 2 },
    { id: 'first', title: '首节', order: 1 },
  ],
}]
const fields: FieldDefinition[] = [
  { id: 'image', encyclopediaDefinitionId: 'def', sectionId: 'first', label: '图片', type: 'image', cardinality: 'many', order: 2, metadata: { custom: { retain: true } }, createdAt: 1, updatedAt: 2, deleted: false },
  { id: 'text', encyclopediaDefinitionId: 'def', sectionId: 'first', label: '文字', type: 'text', cardinality: 'one', order: 1, createdAt: 1, updatedAt: 2, deleted: false },
  { id: 'rel', encyclopediaDefinitionId: 'def', sectionId: 'second', label: '指向', type: 'relation', cardinality: 'many', order: 1, createdAt: 1, updatedAt: 2, deleted: false },
]
const entries: EncyclopediaEntry[] = [
  { id: 'b', encyclopediaDefinitionId: 'def', title: '已删除目标', aliases: [], body: '', values: {}, tagIds: [], order: 2, createdAt: 1, updatedAt: 2, deleted: true },
  { id: 'a', encyclopediaDefinitionId: 'def', title: '来源', aliases: ['源'], header: 'images/header.png', body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }, { type: 'imageBlock', attrs: { src: 'images/body.png' } }] }), values: { text: { type: 'text', value: '值' }, image: { type: 'image', value: [{ url: 'images/value.png', caption: '图' }] } }, tagIds: ['tag'], order: 1, createdAt: 1, updatedAt: 2, deleted: false },
]
const relationDefinitions: RelationDefinition[] = [{ id: 'rd', encyclopediaDefinitionId: 'def', fieldDefinitionId: 'rel', label: '关联', metadata: { custom: 'keep' }, createdAt: 1, updatedAt: 2, deleted: false }]
const relations: EntryRelation[] = [
  { id: 'r-deleted', sourceEntryId: 'a', fieldDefinitionId: 'rel', relationDefinitionId: 'rd', targetEntryId: 'b', order: 1, createdAt: 1, updatedAt: 2, deleted: false },
  { id: 'r-missing', sourceEntryId: 'a', fieldDefinitionId: 'rel', targetEntryId: 'missing', targetLabel: '失联', order: 2, createdAt: 1, updatedAt: 2, deleted: false },
  { id: 'r-unresolved', sourceEntryId: 'a', fieldDefinitionId: 'rel', targetLabel: '旧对象', unresolved: { targetType: 'legacy', targetId: 77, targetLabel: '旧对象' }, order: 3, createdAt: 1, updatedAt: 2, deleted: false },
]

function shuffled<T>(rows: readonly T[]): T[] { return [...rows].reverse() }
const rows: EncyclopediaExportRows = { definitions, fieldDefinitions: fields, entries, relationDefinitions, entryRelations: relations }
const reversed: EncyclopediaExportRows = { definitions: shuffled(definitions), fieldDefinitions: shuffled(fields), entries: shuffled(entries), relationDefinitions: shuffled(relationDefinitions), entryRelations: shuffled(relations) }

const ordered = orderEncyclopediaRows(rows)
const orderedReversed = orderEncyclopediaRows(reversed)
assert.deepEqual(ordered, orderedReversed)
assert.deepEqual(ordered.definitions[0]?.sections.map((section) => section.id), ['first', 'second'])
assert.deepEqual(ordered.fieldDefinitions.map((field) => field.id), ['text', 'image', 'rel'])
assert.equal((ordered.fieldDefinitions[1]?.metadata?.custom as { retain: boolean }).retain, true)
assert.equal(ordered.relationDefinitions[0]?.metadata?.custom, 'keep')

const view = buildActiveEncyclopediaView(rows)
assert.deepEqual(view.entries.map((entry) => entry.id), ['a'])
assert.equal(view.entryRelations.length, 3)
assert.equal(relationTargetLabel(relations[0]!, view.entryById, view.allEntryById), '已删除目标（已删除）')
assert.equal(relationTargetLabel(relations[1]!, view.entryById, view.allEntryById), '失联（缺失）')
assert.equal(view.outgoingByEntryId.get('b'), undefined, 'must not synthesize reverse edges')

const markdown = buildEncyclopediaMarkdown(rows, { title: '固定', date: '2000-01-01' })
assert.equal(markdown, buildEncyclopediaMarkdown(reversed, { title: '固定', date: '2000-01-01' }))
for (const token of ['`a`', '值', 'images/value.png', '已删除目标（已删除）', '失联（缺失）', '类型=legacy', '正文']) assert.ok(markdown.includes(token), token)

const site = buildUnifiedSite(rows, { images: new Map(), title: '固定', exportedAt: 946684800000 })
assert.equal(site, buildUnifiedSite(reversed, { images: new Map(), title: '固定', exportedAt: 946684800000 }))
for (const token of ['稳定 ID', '已删除目标（已删除）', '失联（缺失）', '未解析来源', 'images/value.png', 'images/body.png']) assert.ok(site.includes(token), token)

const note = composeEncyclopediaNote(entries[1]!, relations, entries)
for (const token of ['oc-studio-definition-id: def', 'oc-studio-entry-id: a', 'targetId\\\":77', 'targetId\\\":\\\"missing', 'images/value.png', 'images/body.png', '正文']) assert.ok(note.includes(token), token)
assert.equal(note.includes('targetEntryId\\\":\\\"missing'), false, 'missing target must remain provenance, not an invalid resolved EntryRef')

const deletedOutgoing: EntryRelation[] = [
  { id: 'r-from-trash-active', sourceEntryId: 'b', fieldDefinitionId: 'rel', targetEntryId: 'a', order: 1, createdAt: 1, updatedAt: 2, deleted: false },
  { id: 'r-from-trash-deleted', sourceEntryId: 'b', fieldDefinitionId: 'rel', targetEntryId: 'a', order: 2, createdAt: 1, updatedAt: 2, deleted: true },
]
const trashNote = composeEncyclopediaTrashNote(entries[0]!, deletedOutgoing, entries, definitions[0]!.name, new Set())
assert.ok(trashNote.relPath.startsWith('.ocstudio/trash/百科/'), trashNote.relPath)
assert.ok(trashNote.content.includes('r-from-trash-active'))
assert.ok(trashNote.content.includes('r-from-trash-deleted'))
assert.throws(
  () => assertVaultWriteSucceeded('写入笔记库标记', 'oc-studio.json', undefined),
  /没有返回写入结果/,
)
assert.throws(
  () => assertVaultWriteSucceeded('写入笔记库标记', 'oc-studio.json', {
    relPath: 'oc-studio.json', ok: false, conflict: false, mtimeMs: null, error: 'disk full',
  }),
  /disk full/,
)
assert.doesNotThrow(() => assertVaultWriteSucceeded('写入笔记库标记', 'oc-studio.json', {
  relPath: 'oc-studio.json', ok: true, conflict: false, mtimeMs: 1, error: null,
}))

console.log('unified export check: passed (determinism, IDs, metadata, values, directed/unresolved edges, tombstones/trash, marker writes, images)')
