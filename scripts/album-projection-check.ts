import assert from 'node:assert/strict'
import { buildAlbumEntries, buildAlbumTree } from '../src/components/shared/album-utils'
import { buildProjectionSnapshot } from '../src/lib/encyclopedia/projections'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  FieldDefinition,
} from '../src/lib/encyclopedia/types'
import type { ProjectMeta } from '../src/types'

const NOW = 10_000
let assertions = 0

function equal(actual: unknown, expected: unknown, label: string): void {
  assert.deepEqual(actual, expected, label)
  assertions += 1
}

function definition(id: string, name: string, order: number, deleted = false): EncyclopediaDefinition {
  return {
    id,
    name,
    icon: order === 1 ? 'Gem' : 'BookOpen',
    order,
    sections: [{ id: 'images', title: 'Images', order: 0 }],
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
  }
}

function imageField(
  id: string,
  definitionId: string,
  order: number,
  semanticRole?: FieldDefinition['metadata'] extends infer Metadata
    ? Metadata extends { semanticRole?: infer Role } ? Role : never
    : never,
): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    sectionId: 'images',
    label: id === 'unmarked' ? '头像' : id,
    type: 'image',
    cardinality: 'many',
    order,
    ...(semanticRole === undefined ? {} : { metadata: { semanticRole } }),
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function entry(
  id: string,
  definitionId: string,
  order: number,
  values: EncyclopediaEntry['values'],
  options: Partial<Pick<EncyclopediaEntry, 'header' | 'body' | 'tagIds' | 'updatedAt' | 'deleted'>> = {},
): EncyclopediaEntry {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    title: `Entry ${id}`,
    aliases: [],
    body: options.body ?? '',
    values,
    tagIds: options.tagIds ?? [],
    order,
    createdAt: NOW,
    updatedAt: options.updatedAt ?? NOW,
    deleted: options.deleted ?? false,
    ...(options.header === undefined ? {} : { header: options.header }),
  }
}

function main(): void {
  const rows = {
    definitions: [
      definition('catalog-z', 'Z Catalog', 2),
      definition('catalog-a', 'A Catalog', 1),
      definition('catalog-empty', 'Empty Catalog', 3),
      definition('catalog-deleted', 'Deleted Catalog', 0, true),
    ],
    fieldDefinitions: [
      imageField('gallery-b', 'catalog-a', 2, 'gallery'),
      imageField('avatar', 'catalog-a', 0, 'avatar'),
      imageField('gallery-a', 'catalog-a', 1, 'gallery'),
      imageField('unmarked', 'catalog-a', 3),
      imageField('cover-z', 'catalog-z', 0, 'cover'),
      imageField('deleted-cover', 'catalog-deleted', 0, 'cover'),
    ],
    relationDefinitions: [],
    entries: [
      entry('entry-z', 'catalog-z', 0, {
        'cover-z': { type: 'image', value: [{ url: 'z-cover.png' }] },
      }),
      entry('entry-a', 'catalog-a', 0, {
        avatar: { type: 'image', value: [{ url: 'avatar.png' }] },
        'gallery-a': { type: 'image', value: [{ url: 'gallery-a-1.png' }, { url: 'gallery-a-2.png' }] },
        'gallery-b': { type: 'image', value: [{ url: 'gallery-b.png' }] },
        unmarked: { type: 'image', value: [{ url: 'must-not-infer.png' }] },
      }, {
        header: 'header.png',
        body: JSON.stringify({
          type: 'doc',
          content: [
            { type: 'imageBlock', attrs: { src: 'body-1.png' } },
            { type: 'paragraph', content: [{ type: 'imageBlock', attrs: { src: 'body-2.png' } }] },
          ],
        }),
        tagIds: [4, 'tag-stable'],
        updatedAt: NOW + 5,
      }),
      entry('entry-deleted', 'catalog-a', 1, {
        avatar: { type: 'image', value: [{ url: 'deleted-entry.png' }] },
      }, { deleted: true }),
      entry('entry-deleted-definition', 'catalog-deleted', 0, {
        'deleted-cover': { type: 'image', value: [{ url: 'deleted-definition.png' }] },
      }),
    ],
    entryRelations: [],
  }

  const snapshot = buildProjectionSnapshot(rows)
  const meta: ProjectMeta = {
    id: 1,
    worldName: 'Arbitrary Project',
    tagline: '',
    coverUrl: 'project-cover.png',
    updatedAt: NOW + 10,
  }
  const album = buildAlbumEntries(rows.entries, snapshot.schema, meta)
  const tree = buildAlbumTree(snapshot.schema, album)

  equal(snapshot.schema.definitions.map((item) => item.id), ['catalog-a', 'catalog-z', 'catalog-empty'], 'active schema order')
  equal(tree.map((item) => item.definitionId ?? 'project'), ['catalog-a', 'catalog-z', 'catalog-empty', 'project'], 'all active definitions and project')
  equal(tree.map((item) => item.label), ['A Catalog', 'Z Catalog', 'Empty Catalog', 'Arbitrary Project'], 'generic definition labels')
  equal(tree[0]?.icon, 'Gem', 'definition icon preserved')
  equal(tree[2]?.children.map((item) => item.role), ['header-image', 'body'], 'empty definition retained with fixed image groups')
  equal(tree[0]?.children.map((item) => item.role), ['header-image', 'avatar', 'gallery', 'body'], 'only explicit semantic field groups')
  equal(album.map((item) => item.url), [
    'header.png',
    'avatar.png',
    'gallery-a-1.png',
    'gallery-a-2.png',
    'gallery-b.png',
    'body-1.png',
    'body-2.png',
    'z-cover.png',
    'project-cover.png',
  ], 'deterministic definition/entry/field/image order')
  equal(album.some((item) => item.url === 'must-not-infer.png'), false, 'unmarked label is not inferred')
  equal(album.some((item) => item.url === 'deleted-entry.png'), false, 'deleted entry omitted')
  equal(album.some((item) => item.url === 'deleted-definition.png'), false, 'deleted definition omitted')
  equal(album.filter((item) => item.url.startsWith('gallery')).map((item) => item.role), ['gallery', 'gallery', 'gallery'], 'multiple fields aggregate by semantic role')
  equal(album[0]?.source === 'entry' ? album[0].ref : undefined, { definitionId: 'catalog-a', entryId: 'entry-a' }, 'stable EntryRef navigation')
  equal(album.at(-1)?.source, 'project', 'project cover is non-entry source')
  equal('ref' in (album.at(-1) ?? {}), false, 'project cover has no navigable EntryRef')
  equal(new Set(album.map((item) => item.id)).size, album.length, 'deterministic image identities are unique')

  console.log(`album projection check: ${assertions} assertions passed`)
}

main()
