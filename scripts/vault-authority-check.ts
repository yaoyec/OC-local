import assert from 'node:assert/strict'

import { scanVault } from '../src/lib/vault/scan'
import { serializeUnifiedEntry, serializeUnifiedEntryMetadata } from '../src/lib/vault/serialize'
import { setFrontmatterKeys } from '../src/lib/vault/frontmatter'
import type { EncyclopediaEntry, EntryRelation } from '../src/lib/encyclopedia/types'

const marker = JSON.stringify({
  project: { worldName: '权威测试' },
  keep: { untouched: true },
  encyclopedia: {
    definitions: [{
      id: 'def_people', name: '人物', order: 0,
      sections: [{ id: 'sec_base', title: '基础', order: 0 }],
      createdAt: 1, updatedAt: 1, deleted: false,
    }],
    fieldDefinitions: [
      {
        id: 'field_summary', encyclopediaDefinitionId: 'def_people', sectionId: 'sec_base',
        label: '简介', type: 'text', cardinality: 'one', order: 0,
        createdAt: 1, updatedAt: 1, deleted: false,
      },
      {
        id: 'field_friend', encyclopediaDefinitionId: 'def_people', sectionId: 'sec_base',
        label: '好友', type: 'relation', cardinality: 'many', order: 1,
        targetDefinitionIds: ['def_people'], createdAt: 1, updatedAt: 1, deleted: false,
      },
    ],
    relationDefinitions: [{
      id: 'rel_friend', encyclopediaDefinitionId: 'def_people', fieldDefinitionId: 'field_friend',
      label: '好友', targetDefinitionIds: ['def_people'], createdAt: 1, updatedAt: 1, deleted: false,
    }],
  },
})

const relation: EntryRelation = {
  id: 'edge_alice_bob', sourceEntryId: 'entry_alice', fieldDefinitionId: 'field_friend',
  relationDefinitionId: 'rel_friend', logicalRelationId: 'logical_alice_bob',
  targetEntryId: 'entry_bob', targetLabel: 'Bob', relation: '好友',
  unresolved: { targetType: 'old-person', targetId: 42, targetLabel: '旧名' },
  order: 0, createdAt: 2, updatedAt: 2, deleted: false,
}

const baseEntry = (id: string, title: string): EncyclopediaEntry => ({
  id, encyclopediaDefinitionId: 'def_people', title, aliases: [], body: `# ${title}`,
  values: { field_summary: { type: 'text', value: `${title} 简介` } }, tagIds: [], order: 0,
  createdAt: 2, updatedAt: 2, deleted: false,
})

const alice: EncyclopediaEntry = {
  ...baseEntry('entry_alice', 'Alice'),
  tagIds: [7, 'tag_custom'],
}
const bob = baseEntry('entry_bob', 'Bob')
const aliceAuthority = serializeUnifiedEntry(alice, [relation], () => 'def_people', null)
const bobAuthority = serializeUnifiedEntry(bob, [], () => undefined, null)
const aliceUpdates = { ...serializeUnifiedEntryMetadata(alice, null), ...aliceAuthority.updates }
const bobUpdates = { ...serializeUnifiedEntryMetadata(bob, null), ...bobAuthority.updates }
assert.deepEqual(aliceUpdates.tags, [7, 'tag_custom'])

const makeNote = (path: string, title: string, updates: Record<string, unknown>): string => setFrontmatterKeys(
  '\ufeff---\r\n# keep-comment\r\ntitle: ' + title + '\r\nunknown: keep\r\n---\r\n\r\n# ' + title,
  updates,
)
const aliceText = makeNote('people/Alice.md', 'Alice', aliceUpdates)
const bobText = makeNote('people/Bob.md', 'Bob', bobUpdates)
const legacyText = '---\ntitle: Legacy\n---\nlegacy body'

assert.ok(aliceText.startsWith('\ufeff---\r\n# keep-comment\r\n'))
assert.match(aliceText, /unknown: keep\r\n/)
assert.match(aliceText, /oc-studio-entry-id: entry_alice/)
assert.match(aliceText, /targetDefinitionId/)
assert.match(aliceText, /logicalRelationId/)

const scan = scanVault({
  root: 'C:/fixture', marker, skippedDirs: [],
  files: [
    { relPath: 'people/Alice.md', content: aliceText, size: aliceText.length, mtimeMs: 10 },
    { relPath: 'people/Bob.md', content: bobText, size: bobText.length, mtimeMs: 11 },
    { relPath: 'legacy/No IDs.md', content: legacyText, size: legacyText.length, mtimeMs: 12 },
  ],
})
assert.equal(scan.dataset.authority.encyclopediaDefinitions.length, 1)
assert.equal(scan.dataset.authority.fieldDefinitions.length, 2)
assert.equal(scan.dataset.authority.entries.length, 2)
assert.deepEqual(
  scan.dataset.authority.entries.find((row) => row.entity.id === 'entry_alice')?.entity.tagIds,
  [7, 'tag_custom'],
)
assert.equal(scan.dataset.authority.entryRelations.length, 1)
assert.equal(scan.dataset.authority.entryRelations[0]?.sourceEntryId, 'entry_alice')
assert.equal(scan.dataset.authority.entryRelations[0]?.targetEntryId, 'entry_bob')
assert.equal(scan.dataset.authority.entryRelations[0]?.logicalRelationId, 'logical_alice_bob')
assert.deepEqual(scan.dataset.authority.entryRelations[0]?.unresolved, relation.unresolved)
assert.equal(scan.dataset.provisional.some((row) => row.relPath === 'legacy/No IDs.md'), true)
assert.equal(scan.dataset.authority.entries.some((row) => row.entity.id.includes('No IDs')), false)

const duplicate = scanVault({
  root: 'C:/fixture', marker, skippedDirs: [],
  files: [
    { relPath: 'people/Alice.md', content: aliceText, size: aliceText.length, mtimeMs: 10 },
    { relPath: 'other/Alice.md', content: aliceText, size: aliceText.length, mtimeMs: 11 },
  ],
})
assert.equal(duplicate.dataset.authority.entries.length, 0)
assert.equal(duplicate.report.authority.diagnostics.some((row) => row.code === 'duplicate-entry-ref'), true)

const noMarker = scanVault({
  root: 'C:/legacy', marker: null, skippedDirs: [],
  files: [{ relPath: '人物/Legacy.md', content: legacyText, size: legacyText.length, mtimeMs: 1 }],
})
assert.equal(noMarker.dataset.authority.entries.length, 0)
assert.equal(noMarker.report.authority.enabled, false)

console.log('✓ Unified Vault authority checks passed (24 assertions)')
