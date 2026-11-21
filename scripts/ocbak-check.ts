import assert from 'node:assert/strict'
import {
  collectEncyclopediaEntryImageRefs,
  inlineEncyclopediaEntryImageRefs,
} from '../src/lib/image-refs'
import { validateImportData } from '../src/lib/import'
import { decryptBackup, encryptBackup } from '../src/lib/export/encrypt'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '../src/lib/encyclopedia/types'

const imageDoc = JSON.stringify({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'keep me' }] },
    { type: 'imageBlock', attrs: { src: 'images/body.png', alt: 'body alt' } },
  ],
})

const entry: EncyclopediaEntry = {
  id: 'entry_one',
  encyclopediaDefinitionId: 'def_one',
  title: 'Entry',
  aliases: [],
  header: 'images/header.png',
  body: imageDoc,
  values: {
    field_text: { type: 'text', value: ['alpha', 'beta'] },
    field_image: {
      type: 'image',
      value: [
        { url: 'images/field.png', caption: 'caption', role: 'portrait' },
        { url: 'images/untouched.png', caption: 'untouched' },
      ],
    },
  },
  tagIds: [],
  order: 0,
  createdAt: 1,
  updatedAt: 2,
  deleted: false,
}

assert.deepEqual(
  collectEncyclopediaEntryImageRefs(entry).map((ref) => [ref.category, ref.url]),
  [
    ['header', 'images/header.png'],
    ['field', 'images/field.png'],
    ['field', 'images/untouched.png'],
    ['body', 'images/body.png'],
  ],
)

const rewritten = inlineEncyclopediaEntryImageRefs(entry, new Map([
  ['images/header.png', 'data:image/png;base64,HEADER'],
  ['images/field.png', 'data:image/png;base64,FIELD'],
  ['images/body.png', 'data:image/png;base64,BODY'],
]))
assert.equal(rewritten.header, 'data:image/png;base64,HEADER')
assert.deepEqual(rewritten.values.field_text, entry.values.field_text)
assert.deepEqual(rewritten.values.field_image, {
  type: 'image',
  value: [
    { url: 'data:image/png;base64,FIELD', caption: 'caption', role: 'portrait' },
    { url: 'images/untouched.png', caption: 'untouched' },
  ],
})
assert.match(rewritten.body, /data:image\/png;base64,BODY/)
assert.match(rewritten.body, /keep me/)
assert.equal(entry.header, 'images/header.png', 'rewriter must not mutate its input')

const definition: EncyclopediaDefinition = {
  id: 'def_one',
  name: 'One',
  order: 0,
  sections: [{ id: 'section_one', title: 'Main', order: 0 }],
  createdAt: 1,
  updatedAt: 2,
  deleted: false,
}
const fieldText: FieldDefinition = {
  id: 'field_text',
  encyclopediaDefinitionId: 'def_one',
  sectionId: 'section_one',
  label: 'Text',
  type: 'text',
  cardinality: 'one',
  order: 0,
  createdAt: 1,
  updatedAt: 2,
  deleted: false,
}
const fieldRelation: FieldDefinition = {
  ...fieldText,
  id: 'field_relation',
  label: 'Relation',
  type: 'relation',
  order: 1,
}
const relationDefinition: RelationDefinition = {
  id: 'relation_definition_one',
  encyclopediaDefinitionId: 'def_one',
  fieldDefinitionId: 'field_relation',
  label: 'Related',
  createdAt: 1,
  updatedAt: 2,
  deleted: false,
}
const unresolvedRelation: EntryRelation = {
  id: 'edge_one',
  sourceEntryId: 'entry_one',
  fieldDefinitionId: 'field_relation',
  relationDefinitionId: 'relation_definition_one',
  targetLabel: 'Missing',
  unresolved: { targetType: 'legacy-kind', targetId: 7, targetLabel: 'Missing' },
  order: 0,
  createdAt: 1,
  updatedAt: 2,
  deleted: false,
}

const legacyData = {
  characters: [],
  events: [],
  countries: [],
  worldEntries: [],
  tags: [],
  periods: [],
  meta: [],
  fields: {},
}

assert.deepEqual(validateImportData({ version: 1, exportedAt: '', data: legacyData }), {
  version: 1,
  characters: 0,
  events: 0,
  countries: 0,
  worldEntries: 0,
  tags: 0,
  periods: 0,
  encyclopediaDefinitions: 0,
  fieldDefinitions: 0,
  entries: 0,
  relationDefinitions: 0,
  entryRelations: 0,
})

const v2 = {
  version: 2,
  exportedAt: '',
  data: legacyData,
  fields: {},
  encyclopediaDefinitions: [definition],
  fieldDefinitions: [fieldText, fieldRelation],
  entries: [entry],
  relationDefinitions: [relationDefinition],
  entryRelations: [unresolvedRelation],
}
assert.deepEqual(validateImportData(v2), {
  version: 2,
  characters: 0,
  events: 0,
  countries: 0,
  worldEntries: 0,
  tags: 0,
  periods: 0,
  encyclopediaDefinitions: 1,
  fieldDefinitions: 2,
  entries: 1,
  relationDefinitions: 1,
  entryRelations: 1,
})

assert.throws(
  () => validateImportData({ ...v2, entries: [{ ...entry, id: '' }] }),
  /稳定字符串 id/,
)
assert.throws(
  () => validateImportData({
    ...v2,
    entryRelations: [{ ...unresolvedRelation, unresolved: undefined, targetLabel: undefined }],
  }),
  /缺少目标或 unresolved/,
)

// A legacy-style dangling target remains conversion-compatible: validation normalizes it to
// unresolved provenance internally rather than rejecting the complete v2 backup.
assert.equal(validateImportData({
  ...v2,
  entryRelations: [{ ...unresolvedRelation, unresolved: undefined, targetEntryId: 'missing_entry' }],
}).entryRelations, 1)

// v3 drops the stale legacy tables and keeps project metadata at the top level.
const v3 = {
  version: 3,
  exportedAt: '',
  tags: [],
  periods: [],
  meta: [],
  encyclopediaDefinitions: [definition],
  fieldDefinitions: [fieldText, fieldRelation],
  entries: [entry],
  relationDefinitions: [relationDefinition],
  entryRelations: [unresolvedRelation],
}
assert.deepEqual(validateImportData(v3), {
  version: 3,
  characters: 0,
  events: 0,
  countries: 0,
  worldEntries: 0,
  tags: 0,
  periods: 0,
  encyclopediaDefinitions: 1,
  fieldDefinitions: 2,
  entries: 1,
  relationDefinitions: 1,
  entryRelations: 1,
})
assert.throws(
  () => validateImportData({ ...v3, entries: [{ ...entry, encyclopediaDefinitionId: 'missing' }] }),
  /不存在的图鉴定义/,
  'v3 仍必须校验统一表之间的引用',
)
assert.equal(
  Object.hasOwn(validateImportData(v3) as object, 'data'),
  false,
  'v3 摘要不再包含 legacy 数据段',
)

// Encrypted backups must round-trip with the exact same passphrase and refuse a wrong one.
async function checkEncryption(): Promise<void> {
  const encrypted = await encryptBackup(v3, 'correct horse battery staple')
  assert.equal(encrypted.format, 'ocbak-encrypted')
  assert.notEqual(encrypted.ciphertext, JSON.stringify(v3))
  const decrypted = await decryptBackup(encrypted, 'correct horse battery staple')
  assert.deepEqual(decrypted, v3, 'encrypted backup must decrypt to the original payload')
  await assert.rejects(
    () => decryptBackup(encrypted, 'wrong passphrase'),
    'a wrong passphrase must fail instead of returning garbage',
  )
}

void checkEncryption()
  .then(() => {
    console.log('ocbak v2/v3 + encryption foundation check: passed')
  })
  .catch((error: unknown) => {
    console.error(error)
    process.exit(1)
  })
