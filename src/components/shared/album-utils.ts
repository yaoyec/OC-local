import type {
  EncyclopediaEntry,
  EncyclopediaProjectionSchema,
  EntryRef,
  FieldSemanticRole,
} from '@/lib/encyclopedia'
import {
  collectEncyclopediaEntryImageRefs,
  collectProjectMetaImageRefs,
  type ImageRef,
} from '@/lib/image-refs'
import { resolveImageUrl } from '@/lib/image-service'
import type { ProjectMeta } from '@/types'

export const ALBUM_ALL_KEY = 'all'

export const ALBUM_FIELD_ROLES = [
  'avatar',
  'cover',
  'gallery',
  'flag',
  'header-image',
] as const satisfies readonly FieldSemanticRole[]

export type AlbumFieldRole = (typeof ALBUM_FIELD_ROLES)[number]
export type AlbumRole = AlbumFieldRole | 'body'

interface AlbumEntryBase {
  id: string
  url: string
  sourceName: string
  role: AlbumRole
  updatedAt: number
  tags: Array<string | number>
}

export interface EncyclopediaAlbumEntry extends AlbumEntryBase {
  source: 'entry'
  ref: EntryRef
}

export interface ProjectAlbumEntry extends AlbumEntryBase {
  source: 'project'
}

/** One canonical image occurrence projected into the derived album view. */
export type AlbumEntry = EncyclopediaAlbumEntry | ProjectAlbumEntry

export interface AlbumRoleGroup {
  key: string
  label: string
  role: AlbumRole
  source: AlbumEntry['source']
  definitionId?: string
}

export interface AlbumDefinitionGroup {
  key: string
  label: string
  icon?: string
  source: AlbumEntry['source']
  definitionId?: string
  children: AlbumRoleGroup[]
}

export interface AlbumSource {
  key: string
  name: string
  ref: EntryRef
}

const ROLE_LABELS: Readonly<Record<AlbumRole, string>> = {
  avatar: '头像',
  cover: '封面',
  gallery: '图集',
  flag: '标志',
  'header-image': '头图',
  body: '正文图片',
}

function definitionGroupKey(definitionId: string): string {
  return `definition:${encodeURIComponent(definitionId)}`
}

function roleGroupKey(definitionId: string, role: AlbumRole): string {
  return `${definitionGroupKey(definitionId)}:role:${role}`
}

function projectGroupKey(): string {
  return 'project'
}

function projectRoleKey(role: AlbumRole): string {
  return `${projectGroupKey()}:role:${role}`
}

export function albumRoleLabel(role: AlbumRole): string {
  return ROLE_LABELS[role]
}

export function albumSourceKey(ref: EntryRef): string {
  return `${encodeURIComponent(ref.definitionId)}:${encodeURIComponent(ref.entryId)}`
}

function isAlbumFieldRole(role: FieldSemanticRole | undefined): role is AlbumFieldRole {
  return role !== undefined && (ALBUM_FIELD_ROLES as readonly FieldSemanticRole[]).includes(role)
}

function albumRoleForRef(
  ref: ImageRef,
  entry: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
): AlbumRole | undefined {
  if (ref.category === 'header') return 'header-image'
  if (ref.category === 'body') return 'body'
  if (ref.category !== 'field' || ref.fieldDefinitionId === undefined) return undefined

  const field = schema.fieldDefinitionById.get(ref.fieldDefinitionId)
  if (
    field?.type !== 'image'
    || field.encyclopediaDefinitionId !== entry.encyclopediaDefinitionId
  ) return undefined

  const role = field.metadata?.semanticRole
  return isAlbumFieldRole(role) ? role : undefined
}

function compareEntries(
  left: EncyclopediaEntry,
  right: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
): number {
  const leftRank = schema.definitionRankById.get(left.encyclopediaDefinitionId) ?? Number.MAX_SAFE_INTEGER
  const rightRank = schema.definitionRankById.get(right.encyclopediaDefinitionId) ?? Number.MAX_SAFE_INTEGER
  return leftRank - rightRank || left.order - right.order || left.id.localeCompare(right.id)
}

function orderedRefs(
  entry: EncyclopediaEntry,
  schema: EncyclopediaProjectionSchema,
): Array<{ ref: ImageRef; role: AlbumRole; collectorIndex: number }> {
  return collectEncyclopediaEntryImageRefs(entry)
    .map((ref, collectorIndex) => ({
      ref,
      collectorIndex,
      role: albumRoleForRef(ref, entry, schema),
    }))
    .filter((item): item is { ref: ImageRef; role: AlbumRole; collectorIndex: number } =>
      item.role !== undefined)
    .sort((left, right) => {
      const categoryRank = (item: typeof left): number => {
        if (item.ref.category === 'header') return -1
        if (item.ref.category === 'body') return Number.MAX_SAFE_INTEGER
        return schema.fieldDefinitionRankById.get(item.ref.fieldDefinitionId ?? '') ?? Number.MAX_SAFE_INTEGER - 1
      }
      return categoryRank(left) - categoryRank(right) || left.collectorIndex - right.collectorIndex
    })
}

/**
 * Builds the album strictly from active projection schema + canonical image collectors.
 * Unmarked image fields remain collectable for backup, but are not guessed into semantic album groups.
 */
export function buildAlbumEntries(
  sourceEntries: readonly EncyclopediaEntry[],
  schema: EncyclopediaProjectionSchema,
  meta?: ProjectMeta,
): AlbumEntry[] {
  const result: AlbumEntry[] = []
  const entries = sourceEntries
    .filter((entry) => !entry.deleted && schema.definitionById.has(entry.encyclopediaDefinitionId))
    .sort((left, right) => compareEntries(left, right, schema))

  for (const entry of entries) {
    const ref: EntryRef = {
      definitionId: entry.encyclopediaDefinitionId,
      entryId: entry.id,
    }
    for (const [imageIndex, image] of orderedRefs(entry, schema).entries()) {
      const fieldPart = image.ref.fieldDefinitionId ?? image.ref.category
      result.push({
        id: `entry:${albumSourceKey(ref)}:${encodeURIComponent(fieldPart)}:${imageIndex}:${encodeURIComponent(image.ref.url)}`,
        url: image.ref.url,
        sourceName: entry.title || '未命名条目',
        source: 'entry',
        ref,
        role: image.role,
        updatedAt: entry.updatedAt,
        tags: [...entry.tagIds],
      })
    }
  }

  if (meta !== undefined) {
    for (const [imageIndex, image] of collectProjectMetaImageRefs(meta).entries()) {
      result.push({
        id: `project:${imageIndex}:${encodeURIComponent(image.url)}`,
        url: image.url,
        sourceName: meta.worldName || '项目',
        source: 'project',
        role: 'cover',
        updatedAt: meta.updatedAt,
        tags: [],
      })
    }
  }

  return result
}

/** Active definitions stay in schema order, including definitions that currently have no images. */
export function buildAlbumTree(
  schema: EncyclopediaProjectionSchema,
  entries: readonly AlbumEntry[],
): AlbumDefinitionGroup[] {
  const groups: AlbumDefinitionGroup[] = schema.definitions.map((definition) => {
    const configuredRoles = new Set<AlbumFieldRole>()
    for (const fieldId of schema.fieldDefinitionIdsByDefinitionId.get(definition.id) ?? []) {
      const field = schema.fieldDefinitionById.get(fieldId)
      if (field?.type === 'image' && isAlbumFieldRole(field.metadata?.semanticRole)) {
        configuredRoles.add(field.metadata.semanticRole)
      }
    }

    const roles: AlbumRole[] = [
      'header-image',
      ...ALBUM_FIELD_ROLES.filter((role) => role !== 'header-image' && configuredRoles.has(role)),
      'body',
    ]
    return {
      key: definitionGroupKey(definition.id),
      label: definition.name,
      ...(definition.icon === undefined ? {} : { icon: definition.icon }),
      source: 'entry' as const,
      definitionId: definition.id,
      children: roles.map((role) => ({
        key: roleGroupKey(definition.id, role),
        label: albumRoleLabel(role),
        role,
        source: 'entry' as const,
        definitionId: definition.id,
      })),
    }
  })

  const projectEntry = entries.find((entry) => entry.source === 'project')
  if (projectEntry !== undefined) {
    groups.push({
      key: projectGroupKey(),
      label: projectEntry.sourceName,
      source: 'project',
      children: [{
        key: projectRoleKey('cover'),
        label: albumRoleLabel('cover'),
        role: 'cover',
        source: 'project',
      }],
    })
  }

  return groups
}

function matchesRoleGroup(entry: AlbumEntry, group: AlbumRoleGroup): boolean {
  if (entry.source !== group.source || entry.role !== group.role) return false
  if (entry.source === 'project') return group.definitionId === undefined
  return entry.ref.definitionId === group.definitionId
}

export function getTopCount(entries: readonly AlbumEntry[], group: AlbumDefinitionGroup): number {
  return entries.filter((entry) => group.children.some((child) => matchesRoleGroup(entry, child))).length
}

export function getSubCount(entries: readonly AlbumEntry[], group: AlbumRoleGroup): number {
  return entries.filter((entry) => matchesRoleGroup(entry, group)).length
}

export function albumSourceDefinitionId(
  selectedKey: string,
  tree: readonly AlbumDefinitionGroup[],
): string | null {
  if (selectedKey === ALBUM_ALL_KEY) return null
  for (const group of tree) {
    if (group.key === selectedKey) return group.definitionId ?? null
    if (group.children.some((child) => child.key === selectedKey)) {
      return group.definitionId ?? null
    }
  }
  return null
}

export function albumGroupLabel(
  selectedKey: string,
  tree: readonly AlbumDefinitionGroup[],
): string {
  if (selectedKey === ALBUM_ALL_KEY) return '所有相册'
  for (const group of tree) {
    if (group.key === selectedKey) return group.label
    const child = group.children.find((item) => item.key === selectedKey)
    if (child !== undefined) return child.label
  }
  return '所有相册'
}

export function matchesAlbumCategory(
  entry: AlbumEntry,
  selectedKey: string,
  tree: readonly AlbumDefinitionGroup[],
): boolean {
  if (selectedKey === ALBUM_ALL_KEY) return true
  for (const group of tree) {
    if (group.key === selectedKey) {
      return group.children.some((child) => matchesRoleGroup(entry, child))
    }
    const child = group.children.find((item) => item.key === selectedKey)
    if (child !== undefined) return matchesRoleGroup(entry, child)
  }
  return true
}

export function collectAlbumSources(
  entries: readonly AlbumEntry[],
  definitionId: string,
): AlbumSource[] {
  const sources = new Map<string, AlbumSource>()
  for (const entry of entries) {
    if (entry.source !== 'entry' || entry.ref.definitionId !== definitionId) continue
    const key = albumSourceKey(entry.ref)
    if (!sources.has(key)) sources.set(key, { key, name: entry.sourceName, ref: entry.ref })
  }
  return [...sources.values()].sort((left, right) =>
    left.name.localeCompare(right.name, 'zh-Hans') || left.key.localeCompare(right.key))
}

export function getEntryImageUrl(entry: AlbumEntry): string {
  const fallback = entry.role === 'flag' ? 'flag' : entry.role === 'avatar' ? 'avatar' : 'header'
  return resolveImageUrl(entry.url, fallback)
}
