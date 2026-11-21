import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
  StoredFieldValue,
} from '@/lib/encyclopedia/types'
import type {
  CoverFit,
  Character,
  Country,
  Event,
  Period,
  ProjectMeta,
  Tag,
  WorldEntry,
} from '@/types'
import { normalizeTagColor, pickTagColor } from '@/lib/tag-colors'
import {
  CHARACTER_KEYS,
  COUNTRY_KEYS,
  EVENT_KEYS,
  PERIOD_KEYS,
  WORLD_KEYS,
  readBool,
  readImageList,
  readNumber,
  readObjects,
  readPosition,
  readString,
  readStringList,
  readTimestamp,
  type KeyChain,
} from './fields'
import { classifyFolderWithOverrides, type FolderClassification } from './mapping'
import { noteAliases, noteTitle, toNote } from './note'
import { normalizeLinkKey, stripOrderPrefix } from './wikilink'
import { customFieldKeys } from './vault-field-keys'
import { markdownToTiptap, type LinkRef, type ResolvedLink } from './markdown'
import { convertLegacyEntity } from '@/lib/encyclopedia/legacy-values'
import type { CustomCategory } from '@/lib/fields/types'
import { VAULT_AUTHORITY_KEYS, VAULT_AUTHORITY_MARKER_KEY } from './types'
import type {
  LinkResolution,
  LoadedEntity,
  VaultAuthorityDataset,
  VaultAuthorityDiagnostic,
  VaultDataset,
  VaultEntityKind,
  VaultFileEntry,
  VaultFolderRule,
  VaultIndex,
  VaultNote,
  VaultRelationEnvelope,
  VaultScanReport,
  VaultScanResult,
  VaultStorableKind,
  VaultTarget,
  VaultLoadedEntry,
  VaultProvisionalNote,
} from './types'

// ── 扫描：文件集 → 数据集 + 索引 + 报告 ──────────────────────────────────
// 纯函数，不碰磁盘、不碰 Dexie。真正读盘由 Rust 命令负责，
// 因此这一层可以在 Node 里对真实 vault 离线跑（scripts/vault-analyze.ts）。
//
// Legacy compatibility rows still need numeric ids while the old views exist. Those ids are
// deterministically allocated for this in-memory scan only; they are never copied into the
// unified authority dataset and are never written to a Vault. Unified IDs below come solely
// from explicit marker/frontmatter metadata.

const SYNCED = 'synced'

/** 参与 id 分配的实体类型（tag 单独按名字排序分配） */
const STORABLE_KINDS: VaultStorableKind[] = [
  'character',
  'event',
  'country',
  'worldEntry',
  'period',
]

export interface ScanOptions {
  root: string
  files: VaultFileEntry[]
  skippedDirs?: string[]
  /** 目录 → 类型的用户覆盖 */
  overrides?: VaultFolderRule[]
  /** oc-studio.json 的原文（存在时用它承载项目元信息） */
  marker?: string | null
  /** marker 对应的相对路径，缺省 'oc-studio.json' */
  markerPath?: string
  /**
   * 旧分类配置。初始化过的笔记库里，marker 只记「这篇属于哪个条目」，
   * 值要按旧分类的字段映射从 frontmatter 现算（自定义词条分类需要它）。
   */
  categories?: readonly CustomCategory[]
}

function syncStamp(mtimeMs: number): { _syncStatus: string; _lastModified: number } {
  return { _syncStatus: SYNCED, _lastModified: mtimeMs }
}

function baseNameOf(path: string): string {
  const segments = path.replace(/\\/g, '/').split('/')
  return segments[segments.length - 1] ?? ''
}

/**
 * 自定义字段：按登记的键从 frontmatter 读回。
 * 键就是字段名本身（用户加的「境界」→ `境界:`），Obsidian 里直接可读可改。
 * 没登记的键不读 —— 于是「删掉字段」之后数据仍在文件里，加回来还能读到。
 */
function readCustomFields(
  fm: Record<string, unknown>,
  kind: 'character' | 'event' | 'country' | 'worldEntry',
): Record<string, string> | undefined {
  const keys = customFieldKeys(kind)
  if (keys.length === 0) return undefined
  const out: Record<string, string> = {}
  for (const key of keys) {
    const value = readString(fm, { primary: key, alt: [] })
    if (value !== '') out[key] = value
  }
  return Object.keys(out).length === 0 ? undefined : out
}

/** 目标的「文件名解析键」 */
function targetBasenameKey(target: VaultTarget): string {
  return normalizeLinkKey(baseNameOf(target.relPath).replace(/\.md$/i, ''))
}

/** frontmatter 的 tags 字段 → 名字数组（键链由 fields.ts 提供，与写回保持同一张表） */
function tagNamesOf(note: VaultNote, chain: KeyChain): string[] {
  return readStringList(note.frontmatter, chain)
}

/** 按实体类型取它的 tags 键链 */
function tagsChainOf(kind: VaultEntityKind): KeyChain {
  switch (kind) {
    case 'character':
      return CHARACTER_KEYS.tags
    case 'country':
      return COUNTRY_KEYS.tags
    case 'event':
      return EVENT_KEYS.tags
    case 'worldEntry':
      return WORLD_KEYS.tags
    default:
      return { primary: 'tags', alt: [] }
  }
}

interface Slot {
  note: VaultNote
  cls: FolderClassification
}

export function scanVault(options: ScanOptions): VaultScanResult {
  const { root, files, skippedDirs = [], overrides = [], marker = null } = options
  const markerPath = options.markerPath ?? 'oc-studio.json'

  // ── 1. 逐文件解析 ────────────────────────────────────────────────
  const notes: VaultNote[] = []
  const emptyFiles: string[] = []
  const unparsedFrontmatter: { relPath: string; error: string }[] = []
  const keyCount = new Map<string, number>()

  for (const file of files) {
    if (file.content.trim() === '') {
      emptyFiles.push(file.relPath.replace(/\\/g, '/'))
      continue
    }
    const { note, error } = toNote(file)
    if (error !== null) unparsedFrontmatter.push({ relPath: note.relPath, error })
    for (const key of Object.keys(note.frontmatter)) {
      keyCount.set(key, (keyCount.get(key) ?? 0) + 1)
    }
    notes.push(note)
  }

  // ── 2. 目录分类 ──────────────────────────────────────────────────
  const slots: Slot[] = notes.map((note) => ({
    note,
    cls: classifyFolderWithOverrides(note.folder, overrides),
  }))
  const mapped = slots.filter((slot) => slot.cls.kind !== 'ignore')
  const unmappedSlots = slots.filter((slot) => slot.cls.kind === 'ignore')

  // ── 3. 标签优先（tag 的 id 按名字排序分配，与文件顺序无关） ─────────
  const tagDefs = new Map<string, { display: string; relPath: string; color: string }>()

  for (const slot of mapped) {
    if (slot.cls.kind !== 'tag') continue
    const display = noteTitle(slot.note)
    const key = normalizeLinkKey(display)
    if (key === '' || tagDefs.has(key)) continue
    tagDefs.set(key, {
      display,
      relPath: slot.note.relPath,
      color: normalizeTagColor(slot.note.frontmatter.color, display),
    })
  }

  for (const slot of mapped) {
    if (slot.cls.kind === 'tag') continue
    for (const name of tagNamesOf(slot.note, tagsChainOf(slot.cls.kind))) {
      const key = normalizeLinkKey(name)
      if (key === '' || tagDefs.has(key)) continue
      tagDefs.set(key, { display: name, relPath: '', color: pickTagColor(name) })
    }
  }

  const sortedTagDefs = [...tagDefs.values()].sort((a, b) =>
    a.display.localeCompare(b.display, 'zh-Hans'),
  )
  const tagIdByName = new Map<string, number>()
  const tagRows: LoadedEntity<Tag>[] = sortedTagDefs.map((def, index) => {
    const id = index + 1
    tagIdByName.set(normalizeLinkKey(def.display), id)
    return {
      entity: { id, name: def.display, category: '', color: def.color },
      relPath: def.relPath,
      bodyMarkdown: '',
    }
  })

  const tagIdsOf = (note: VaultNote, chain: KeyChain): number[] => {
    const ids: number[] = []
    for (const name of tagNamesOf(note, chain)) {
      const id = tagIdByName.get(normalizeLinkKey(name))
      if (id !== undefined && !ids.includes(id)) ids.push(id)
    }
    return ids
  }

  // ── 4. 分配 id（同类按路径排序，确定性） ──────────────────────────
  const idByPath = new Map<string, number>()
  const grouped = new Map<VaultStorableKind, Slot[]>()
  for (const kind of STORABLE_KINDS) grouped.set(kind, [])

  for (const slot of mapped) {
    if (slot.cls.kind === 'tag') continue
    if (slot.cls.kind === 'ignore') continue
    grouped.get(slot.cls.kind)?.push(slot)
  }

  for (const [, list] of grouped) {
    list.sort((a, b) => a.note.relPath.localeCompare(b.note.relPath, 'zh-Hans'))
    list.forEach((slot, index) => idByPath.set(slot.note.relPath, index + 1))
  }

  // ── 5. 解析索引：解析键 → 目标 ────────────────────────────────────
  const entityTargets: VaultTarget[] = []
  for (const slot of mapped) {
    if (slot.cls.kind === 'tag' || slot.cls.kind === 'ignore') continue
    const id = idByPath.get(slot.note.relPath)
    if (id === undefined) continue
    entityTargets.push({
      kind: slot.cls.kind,
      relPath: slot.note.relPath,
      title: noteTitle(slot.note),
      id,
    })
  }

  const tagTargets: VaultTarget[] = tagRows
    .filter((row) => row.relPath !== '')
    .map((row) => ({
      kind: 'tag' as const,
      relPath: row.relPath,
      title: row.entity.name,
      id: row.entity.id,
    }))

  const allTargets = [...entityTargets, ...tagTargets]
  const byPath = new Map(allTargets.map((target) => [target.relPath, target]))

  const byKey = new Map<string, VaultTarget[]>()
  /** 键 → 声明了该键为别名的文件（用于报告别名冲突） */
  const aliasDeclaredBy = new Map<string, Set<string>>()

  const addKey = (key: string, target: VaultTarget): void => {
    if (key === '') return
    const list = byKey.get(key)
    if (list === undefined) {
      byKey.set(key, [target])
      return
    }
    if (!list.some((item) => item.relPath === target.relPath)) list.push(target)
  }

  for (const slot of mapped) {
    const target = byPath.get(slot.note.relPath)
    if (target === undefined) continue
    // 同一个实体登记三种键 —— 仓库里这三种写法真实共存：
    //   1. 文件名（Obsidian 的解析规则；`02.元素与生命树`）
    //   2. frontmatter 标题（应用在编辑器里插入 [[ ]] 时写的就是标题；`元素与生命树`）
    //   3. 去掉 `NN.` 序号的文件名（人手写链接时通常不带序号；`元素与生命树`）
    // 只登记文件名会让「明明有笔记」的链接被判成未知，正文里还会退化成纯文本。
    addKey(normalizeLinkKey(slot.note.basename), target)
    addKey(normalizeLinkKey(stripOrderPrefix(slot.note.basename).label), target)
    addKey(normalizeLinkKey(noteTitle(slot.note)), target)
    for (const alias of noteAliases(slot.note)) {
      const key = normalizeLinkKey(alias)
      addKey(key, target)
      const owners = aliasDeclaredBy.get(key) ?? new Set<string>()
      owners.add(slot.note.relPath)
      aliasDeclaredBy.set(key, owners)
    }
  }

  // 目录里的标签文件也要能被 [[标签名]] 指到
  for (const row of tagRows) {
    if (row.relPath === '') continue
    const target = byPath.get(row.relPath)
    if (target === undefined) continue
    addKey(normalizeLinkKey(row.entity.name), target)
    addKey(normalizeLinkKey(baseNameOf(row.relPath).replace(/\.md$/i, '')), target)
  }

  const duplicateKeys = [...byKey.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({ key, paths: list.map((item) => item.relPath) }))
    .sort((a, b) => b.paths.length - a.paths.length)

  const lookupTarget = (name: string, kind: VaultEntityKind): VaultTarget | undefined => {
    if (name.trim() === '') return undefined
    const list = byKey.get(normalizeLinkKey(name))
    if (list === undefined) return undefined
    return list.find((item) => item.kind === kind) ?? list[0]
  }

  /**
   * 软引用解析：不限实体类型，优先取「文件名正好等于该名字」的那个。
   * 用于 `阵营` 这类自由文本字段 —— 名字对得上就建立跳转，对不上就保持纯文本。
   */
  const lookupAny = (name: string): VaultTarget | undefined => {
    const key = normalizeLinkKey(name)
    if (key === '') return undefined
    const list = byKey.get(key)
    if (list === undefined) return undefined
    return list.find((item) => targetBasenameKey(item) === key) ?? list[0]
  }

  /** 阵营名 → 出现次数与来源（用于「哪些阵营还没有对应词条」的报告） */
  const factionRefs: { name: string; relPath: string }[] = []

  // ── 6. 构造实体 ──────────────────────────────────────────────────
  const characters: LoadedEntity<Character>[] = []
  const countries: LoadedEntity<Country>[] = []
  const events: LoadedEntity<Event>[] = []
  const worldEntries: LoadedEntity<WorldEntry>[] = []
  const periods: LoadedEntity<Period>[] = []

  // worldEntry 的 order：优先用文件名里的 `NN.` 序号，否则取所在目录内的顺序。
  // 注意不要写回 frontmatter —— 那份对象会在写盘时被原样合并回去。
  const orderByPath = new Map<string, number>()
  const folderCursor = new Map<string, number>()
  for (const slot of grouped.get('worldEntry') ?? []) {
    const cursor = folderCursor.get(slot.note.folder) ?? 0
    folderCursor.set(slot.note.folder, cursor + 1)
    orderByPath.set(slot.note.relPath, cursor)
  }

  for (const slot of grouped.get('character') ?? []) {
    const note = slot.note
    const fm = note.frontmatter
    const id = idByPath.get(note.relPath) ?? 0
    const countryName = readString(fm, CHARACTER_KEYS.country)
    const countryId = lookupTarget(countryName, 'country')?.id
    const factionName = readString(fm, CHARACTER_KEYS.faction)
    if (factionName !== '') factionRefs.push({ name: factionName, relPath: note.relPath })

    characters.push({
      entity: {
        id,
        name: noteTitle(note),
        aliases: noteAliases(note),
        race: readString(fm, CHARACTER_KEYS.race),
        element: readString(fm, CHARACTER_KEYS.element),
        occupation: readString(fm, CHARACTER_KEYS.occupation),
        faction: factionName,
        factionId: lookupAny(factionName)?.id,
        nationalityLegacy: countryName,
        countryId,
        height: readString(fm, CHARACTER_KEYS.height),
        birthday: readString(fm, CHARACTER_KEYS.birthday),
        avatarUrl: readString(fm, CHARACTER_KEYS.avatar),
        headerUrl: readString(fm, CHARACTER_KEYS.header) || undefined,
        bio: readString(fm, CHARACTER_KEYS.bio),
        lifeStory: readString(fm, CHARACTER_KEYS.lifeStory),
        relatedCharacters: readObjects(fm, CHARACTER_KEYS.relations).map((item) => {
          const name = typeof item.name === 'string' ? item.name : ''
          const relation = typeof item.relation === 'string' ? item.relation : ''
          return { characterId: lookupTarget(name, 'character')?.id, name, relation }
        }),
        gallery: readImageList(fm, CHARACTER_KEYS.gallery).map((item) => ({
          url: item.url,
          caption: item.caption,
        })),
        avatars: readImageList(fm, CHARACTER_KEYS.avatars).map((item) => ({
          url: item.url,
          type: 'portrait' as const,
        })),
        tags: tagIdsOf(note, CHARACTER_KEYS.tags),
        isMajor: readBool(fm, CHARACTER_KEYS.isMajor),
        order: readNumber(fm, CHARACTER_KEYS.order),
        graphPosition: readPosition(fm, CHARACTER_KEYS.graphPosition),
        custom: readCustomFields(fm, 'character'),
        createdAt: readTimestamp(fm, CHARACTER_KEYS.date, note.mtimeMs),
        updatedAt: note.mtimeMs,
        deleted: false,
        ...syncStamp(note.mtimeMs),
      },
      relPath: note.relPath,
      bodyMarkdown: note.body,
    })
  }

  for (const slot of grouped.get('country') ?? []) {
    const note = slot.note
    const fm = note.frontmatter
    const parentName = readString(fm, COUNTRY_KEYS.parent)
    countries.push({
      entity: {
        id: idByPath.get(note.relPath) ?? 0,
        name: noteTitle(note),
        aliases: noteAliases(note),
        parentId: lookupTarget(parentName, 'country')?.id ?? null,
        description: readString(fm, COUNTRY_KEYS.description),
        system: readString(fm, COUNTRY_KEYS.system),
        geography: readString(fm, COUNTRY_KEYS.geography),
        culture: readString(fm, COUNTRY_KEYS.culture),
        flagUrl: readString(fm, COUNTRY_KEYS.flag) || undefined,
        headerUrl: readString(fm, COUNTRY_KEYS.header) || undefined,
        characters: readStringList(fm, COUNTRY_KEYS.characters)
          .map((name) => lookupTarget(name, 'character')?.id)
          .filter((id): id is number => id !== undefined),
        events: readStringList(fm, COUNTRY_KEYS.events)
          .map((name) => lookupTarget(name, 'event')?.id)
          .filter((id): id is number => id !== undefined),
        tags: tagIdsOf(note, COUNTRY_KEYS.tags),
        order: readNumber(fm, COUNTRY_KEYS.order),
        graphPosition: readPosition(fm, COUNTRY_KEYS.graphPosition),
        custom: readCustomFields(fm, 'country'),
        createdAt: readTimestamp(fm, COUNTRY_KEYS.date, note.mtimeMs),
        updatedAt: note.mtimeMs,
        deleted: false,
        ...syncStamp(note.mtimeMs),
      },
      relPath: note.relPath,
      bodyMarkdown: note.body,
    })
  }

  for (const slot of grouped.get('event') ?? []) {
    const note = slot.note
    const fm = note.frontmatter
    const parentName = readString(fm, EVENT_KEYS.parent)
    events.push({
      entity: {
        id: idByPath.get(note.relPath) ?? 0,
        title: noteTitle(note),
        aliases: noteAliases(note),
        time: readString(fm, EVENT_KEYS.time),
        endTime: readString(fm, EVENT_KEYS.endTime) || undefined,
        location: readString(fm, EVENT_KEYS.location),
        summary: readString(fm, EVENT_KEYS.summary),
        content: '',
        characters: readStringList(fm, EVENT_KEYS.characters)
          .map((name) => lookupTarget(name, 'character')?.id)
          .filter((id): id is number => id !== undefined),
        countries: readStringList(fm, EVENT_KEYS.countries)
          .map((name) => lookupTarget(name, 'country')?.id)
          .filter((id): id is number => id !== undefined),
        headerUrl: readString(fm, EVENT_KEYS.header) || undefined,
        parentEventId: lookupTarget(parentName, 'event')?.id ?? null,
        relations: readObjects(fm, EVENT_KEYS.relations)
          .map((item) => ({
            targetId: lookupTarget(typeof item.name === 'string' ? item.name : '', 'event')?.id ?? 0,
            relation: typeof item.relation === 'string' ? item.relation : '',
          }))
          .filter((item) => item.targetId !== 0),
        tags: tagIdsOf(note, EVENT_KEYS.tags),
        images: readImageList(fm, EVENT_KEYS.images).map((item) => ({
          url: item.url,
          caption: item.caption,
        })),
        isMajor: readBool(fm, EVENT_KEYS.isMajor),
        order: readNumber(fm, EVENT_KEYS.order),
        graphPosition: readPosition(fm, EVENT_KEYS.graphPosition),
        custom: readCustomFields(fm, 'event'),
        createdAt: readTimestamp(fm, EVENT_KEYS.date, note.mtimeMs),
        updatedAt: note.mtimeMs,
        deleted: false,
        ...syncStamp(note.mtimeMs),
      },
      relPath: note.relPath,
      bodyMarkdown: note.body,
    })
  }

  for (const slot of grouped.get('worldEntry') ?? []) {
    const note = slot.note
    const fm = note.frontmatter
    const { order } = stripOrderPrefix(note.basename)
    const folderOrder = orderByPath.get(note.relPath) ?? 0
    const parentName = readString(fm, WORLD_KEYS.parent)
    worldEntries.push({
      entity: {
        id: idByPath.get(note.relPath) ?? 0,
        title: noteTitle(note),
        aliases: noteAliases(note),
        content: '',
        // `分类` 已废弃（层级只由 parentId 表达），界面不再编辑；
        // 但老笔记里已有的值仍然读回来 —— 迁移时不至于把它弄丢。
        category: readString(fm, WORLD_KEYS.category),
        collectionId: readString(fm, WORLD_KEYS.collection) || undefined,
        headerUrl: readString(fm, WORLD_KEYS.header) || undefined,
        parentId: lookupTarget(parentName, 'worldEntry')?.id ?? null,
        order: readNumber(fm, WORLD_KEYS.order) ?? order ?? folderOrder,
        isConcept: readBool(fm, WORLD_KEYS.isConcept),
        references: readObjects(fm, WORLD_KEYS.references)
          .map((item) => {
            const type = typeof item.type === 'string' ? item.type.trim() : ''
            const name = typeof item.name === 'string' ? item.name : ''
            const target = name !== '' && type !== '' ? lookupTarget(name, type as VaultEntityKind) : undefined
            return target === undefined ? null : { targetType: type, targetId: target.id }
          })
          .filter((item): item is { targetType: string; targetId: number } => item !== null),
        tags: tagIdsOf(note, WORLD_KEYS.tags),
        custom: readCustomFields(fm, 'worldEntry'),
        graphPosition: readPosition(fm, WORLD_KEYS.graphPosition),
        createdAt: readTimestamp(fm, WORLD_KEYS.date, note.mtimeMs),
        updatedAt: note.mtimeMs,
        deleted: false,
        ...syncStamp(note.mtimeMs),
      },
      relPath: note.relPath,
      bodyMarkdown: note.body,
    })
  }

  // 时期：`时期/xxx.md` 里只有四条属性，正文为空。以前这里是空的（时期只活在 Dexie 里，
  // 一旦切到文件夹就丢），迁移要「无损」就必须能读回来。
  for (const slot of grouped.get('period') ?? []) {
    const note = slot.note
    const fm = note.frontmatter
    periods.push({
      entity: {
        id: idByPath.get(note.relPath) ?? 0,
        name: noteTitle(note),
        startTime: readString(fm, PERIOD_KEYS.startTime),
        endTime: readString(fm, PERIOD_KEYS.endTime),
        color: readString(fm, PERIOD_KEYS.color),
        deleted: false,
        ...syncStamp(note.mtimeMs),
      },
      relPath: note.relPath,
      bodyMarkdown: note.body,
    })
  }

  // ── 7. 项目元信息与显式统一权威 ─────────────────────────────────────
  const markerResult = parseMarker(marker)
  const markerData = markerResult.project
  // marker 条目只记归属，值按 legacy 形状现算：把四类实体按文件路径索引一份
  const legacyByPath = new Map<string, { table: 'characters' | 'events' | 'countries' | 'worldEntries'; entity: unknown }>()
  for (const row of characters) legacyByPath.set(row.relPath, { table: 'characters', entity: row.entity })
  for (const row of events) legacyByPath.set(row.relPath, { table: 'events', entity: row.entity })
  for (const row of countries) legacyByPath.set(row.relPath, { table: 'countries', entity: row.entity })
  for (const row of worldEntries) legacyByPath.set(row.relPath, { table: 'worldEntries', entity: row.entity })
  const authorityResult = scanAuthority(
    notes,
    markerResult.authority,
    byKey,
    legacyByPath,
    options.categories ?? [],
  )
  const fallbackName = baseNameOf(root.replace(/[\\/]+$/, '')) || '未命名世界'
  const project: LoadedEntity<ProjectMeta> = {
    entity: {
      id: 1,
      worldName: markerData.worldName ?? fallbackName,
      tagline: markerData.tagline ?? '',
      coverUrl: markerData.cover ?? '',
      ...(markerData.coverFit === undefined ? {} : { coverFit: markerData.coverFit }),
      ...(markerData.coverPositionY === undefined ? {} : { coverPositionY: markerData.coverPositionY }),
      updatedAt: Date.now(),
      _syncStatus: SYNCED,
      _lastModified: Date.now(),
    },
    relPath: marker === null ? '' : markerPath,
    bodyMarkdown: '',
  }

  // ── 8. 链接解析与报告 ────────────────────────────────────────────
  const occurrences = new Map<string, { display: string; count: number; sources: Set<string> }>()
  for (const note of notes) {
    for (const link of note.links) {
      if (link.embed) continue
      const key = normalizeLinkKey(link.target)
      if (key === '') continue
      const entry = occurrences.get(key) ?? { display: link.target.trim(), count: 0, sources: new Set<string>() }
      entry.count += 1
      entry.sources.add(note.relPath)
      occurrences.set(key, entry)
    }
  }

  const unresolved: LinkResolution[] = []
  const ambiguous: LinkResolution[] = []
  let totalLinks = 0
  let resolvedLinks = 0
  let aliasLinks = 0

  for (const [key, entry] of occurrences) {
    totalLinks += entry.count
    const candidates = byKey.get(key) ?? []
    const base: LinkResolution = {
      target: entry.display,
      count: entry.count,
      resolvedTo: null,
      via: 'none',
      ambiguous: candidates.map((item) => item.relPath),
      sources: [...entry.sources].slice(0, 8),
    }

    if (candidates.length === 0) {
      unresolved.push(base)
      continue
    }

    resolvedLinks += entry.count
    const first = candidates[0]
    const via: 'basename' | 'alias' = targetBasenameKey(first) === key ? 'basename' : 'alias'
    if (via === 'alias') aliasLinks += entry.count
    const resolution: LinkResolution = {
      ...base,
      via,
      resolvedTo: { kind: first.kind, relPath: first.relPath },
    }
    // 指向多个文件的链接不自动选边，进报告等人工裁决
    if (candidates.length > 1) ambiguous.push(resolution)
  }

  const aliasConflicts = [...aliasDeclaredBy.entries()]
    .filter(([key, owners]) => owners.size > 1 || (byKey.get(key)?.length ?? 0) > owners.size)
    .map(([key, owners]) => ({ alias: key, paths: [...owners] }))

  // 阵营软引用：名字对不上任何词条的，按名字聚合成「待创建」清单
  const factionAgg = new Map<string, { name: string; count: number; sources: Set<string> }>()
  for (const ref of factionRefs) {
    if (lookupAny(ref.name) !== undefined) continue
    const key = normalizeLinkKey(ref.name)
    const entry = factionAgg.get(key) ?? { name: ref.name, count: 0, sources: new Set<string>() }
    entry.count += 1
    entry.sources.add(ref.relPath)
    factionAgg.set(key, entry)
  }
  const unresolvedFactions = [...factionAgg.values()]
    .map((entry) => ({ name: entry.name, count: entry.count, sources: [...entry.sources].slice(0, 8) }))
    .sort((a, b) => b.count - a.count)

  const folderStats = new Map<string, { rule: string; kind: VaultEntityKind; count: number }>()
  for (const slot of mapped) {
    const folder = slot.note.folder === '' ? '(根目录)' : slot.note.folder
    const key = `${folder}\u0000${slot.cls.kind}`
    const entry = folderStats.get(key) ?? {
      rule: slot.cls.matched ?? '(未匹配)',
      kind: slot.cls.kind,
      count: 0,
    }
    entry.count += 1
    folderStats.set(key, entry)
  }

  const byKind = {} as Record<VaultEntityKind, number>
  for (const kind of [...STORABLE_KINDS, 'tag', 'ignore'] as VaultEntityKind[]) byKind[kind] = 0
  for (const slot of slots) byKind[slot.cls.kind] += 1

  const report: VaultScanReport = {
    root,
    noteCount: notes.length,
    skippedDirs: [...skippedDirs],
    byKind,
    folders: [...folderStats.entries()]
      .map(([key, value]) => ({ folder: key.split('\u0000')[0], ...value }))
      .sort((a, b) => b.count - a.count),
    links: {
      total: totalLinks,
      distinct: occurrences.size,
      resolved: resolvedLinks,
      viaAlias: aliasLinks,
      unresolved: unresolved.sort((a, b) => b.count - a.count),
      ambiguous: ambiguous.sort((a, b) => b.count - a.count),
    },
    aliases: {
      total: aliasDeclaredBy.size,
      usedByLinks: [...aliasDeclaredBy.keys()].filter((key) => occurrences.has(key)).length,
      conflicts: aliasConflicts,
    },
    unresolvedFactions,
    duplicateKeys,
    emptyFiles,
    unmapped: unmappedSlots.map((slot) => ({ relPath: slot.note.relPath, folder: slot.note.folder })),
    unparsedFrontmatter,
    authority: {
      enabled: markerResult.authority !== null,
      definitions: authorityResult.dataset.encyclopediaDefinitions.length,
      fieldDefinitions: authorityResult.dataset.fieldDefinitions.length,
      entries: authorityResult.dataset.entries.length,
      relationDefinitions: authorityResult.dataset.relationDefinitions.length,
      entryRelations: authorityResult.dataset.entryRelations.length,
      provisionalNotes: authorityResult.provisional.length,
      diagnostics: [...markerResult.diagnostics, ...authorityResult.diagnostics],
    },
    // 正文层的解析错误由 markdown 桥在装载时补进来（见 markdown-bridge）
    unparsedBodies: [],
    frontmatterKeys: [...keyCount.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)),
  }

  const dataset: VaultDataset = {
    characters,
    events,
    countries,
    worldEntries,
    tags: tagRows,
    periods,
    project,
    ignored: unmappedSlots.map((slot) => slot.note.relPath),
    authority: authorityResult.dataset,
    provisional: authorityResult.provisional,
  }

  const index: VaultIndex = { byKey, byPath }

  return { dataset, report, index, notes }
}

interface MarkerProjectData {
  worldName?: string
  tagline?: string
  cover?: string
  /** 封面显示方式 / 垂直焦点；缺省时读回用默认值 */
  coverFit?: CoverFit
  coverPositionY?: number
}

interface MarkerAuthorityData {
  definitions: unknown
  fieldDefinitions: unknown
  relationDefinitions: unknown
  /**
   * 初始化导入时写入的条目清单：`{ file, id, definitionId, values }`。
   *
   * 为什么条目要放在 marker 而不是笔记里：导入普通 Obsidian 文件夹时**不改写用户笔记**，
   * 但重启后必须还能认出"这篇属于哪个图鉴、是哪个条目"，否则每次打开都会重新生成。
   * 笔记一旦在应用里被编辑，落盘会写入权威 frontmatter，此时 marker 条目只作为兜底。
   */
  entries: unknown
}

interface MarkerParseResult {
  project: MarkerProjectData
  authority: MarkerAuthorityData | null
  diagnostics: VaultAuthorityDiagnostic[]
}

interface AuthorityScanResult {
  dataset: VaultAuthorityDataset
  provisional: VaultProvisionalNote[]
  diagnostics: VaultAuthorityDiagnostic[]
}

function parseMarker(marker: string | null): MarkerParseResult {
  const empty: MarkerParseResult = { project: {}, authority: null, diagnostics: [] }
  if (marker === null) return empty
  try {
    const parsed: unknown = JSON.parse(marker)
    if (!isRecord(parsed)) {
      return {
        ...empty,
        diagnostics: [{ code: 'invalid-marker-json', message: 'oc-studio.json 顶层必须是对象' }],
      }
    }
    const project = isRecord(parsed.project) ? parsed.project : {}
    const authorityValue = parsed[VAULT_AUTHORITY_MARKER_KEY]
    let authority: MarkerAuthorityData | null = null
    const diagnostics: VaultAuthorityDiagnostic[] = []
    if (authorityValue !== undefined) {
      if (!isRecord(authorityValue)) {
        diagnostics.push({ code: 'invalid-marker-schema', message: 'encyclopedia 必须是对象' })
      } else {
        authority = {
          definitions: authorityValue.definitions,
          fieldDefinitions: authorityValue.fieldDefinitions,
          relationDefinitions: authorityValue.relationDefinitions,
          entries: authorityValue.entries,
        }
      }
    }
    return {
      project: {
        worldName: str(project.worldName) ?? str(parsed.worldName),
        tagline: str(project.tagline) ?? str(parsed.tagline),
        cover: str(project.cover) ?? str(parsed.cover),
        coverFit: project.coverFit === 'tile' || project.coverFit === 'cover'
          ? project.coverFit
          : undefined,
        coverPositionY: boundedCoverPosition(project.coverPositionY),
      },
      authority,
      diagnostics,
    }
  } catch (error) {
    return {
      ...empty,
      diagnostics: [{
        code: 'invalid-marker-json',
        message: error instanceof Error ? error.message : String(error),
      }],
    }
  }
}

function unifiedBodyResolver(
  unifiedEntries: ReadonlyMap<string, { id: string; title: string }>,
  legacyTargets: ReadonlyMap<string, VaultTarget[]>,
): (ref: LinkRef) => ResolvedLink {
  return (ref) => {
    if (ref.target === '') {
      return { type: 'wikiLink', attrs: { id: '', label: ref.alias ?? ref.raw, raw: ref.raw } }
    }
    const key = normalizeLinkKey(ref.target)
    const unified = unifiedEntries.get(key)
    if (unified !== undefined) {
      return {
        type: 'wikiLink',
        attrs: { id: unified.id, label: ref.alias ?? ref.target, raw: ref.raw },
      }
    }
    const legacy = legacyTargets.get(key)?.find((target) => target.kind !== 'tag')
    if (legacy !== undefined) {
      if (legacy.kind === 'worldEntry') {
        return { type: 'wikiLink', attrs: { id: String(legacy.id), label: ref.alias ?? ref.target, raw: ref.raw } }
      }
      return {
        type: 'mention',
        attrs: {
          id: String(legacy.id),
          label: ref.alias ?? ref.target,
          entityType: legacy.kind,
          raw: ref.raw,
        },
      }
    }
    // Unknown links deliberately remain link nodes. `attrs.raw` makes this lossless and avoids
    // deleting a user's unresolved [[...]] spelling if the body is edited later.
    return { type: 'wikiLink', attrs: { id: '', label: ref.alias ?? ref.target, raw: ref.raw } }
  }
}

function scanAuthority(
  notes: VaultNote[],
  marker: MarkerAuthorityData | null,
  legacyTargets: Map<string, VaultTarget[]>,
  legacyByPath: Map<string, { table: 'characters' | 'events' | 'countries' | 'worldEntries'; entity: unknown }>,
  categories: readonly CustomCategory[],
): AuthorityScanResult {
  const diagnostics: VaultAuthorityDiagnostic[] = []
  const definitions = parseDefinitions(marker?.definitions, diagnostics)
  const definitionById = new Map(definitions.map((row) => [row.id, row]))
  const fields = parseFieldDefinitions(marker?.fieldDefinitions, definitionById, diagnostics)
  const fieldById = new Map(fields.map((row) => [row.id, row]))
  const relationDefinitions = parseRelationDefinitions(
    marker?.relationDefinitions,
    definitionById,
    fieldById,
    diagnostics,
  )
  const relationDefinitionById = new Map(relationDefinitions.map((row) => [row.id, row]))

  const candidates: Array<{
    note: VaultNote
    definitionId: string
    entryId: string
    values: Record<string, StoredFieldValue>
    relations: VaultRelationEnvelope[]
  }> = []
  const provisional: VaultProvisionalNote[] = []
  /** 由 marker 条目覆盖的笔记：它们没有 frontmatter 元数据，但不是"未知笔记" */
  const markerCovered = new Set<string>()

  for (const note of notes) {
    const rawDefinitionId = note.frontmatter[VAULT_AUTHORITY_KEYS.definitionId]
    const rawEntryId = note.frontmatter[VAULT_AUTHORITY_KEYS.entryId]
    const definitionId = explicitId(rawDefinitionId)
    const entryId = explicitId(rawEntryId)
    if (rawDefinitionId === undefined && rawEntryId === undefined) {
      provisional.push({ relPath: note.relPath, reason: 'missing-metadata' })
      diagnostics.push({
        code: 'missing-entry-metadata',
        relPath: note.relPath,
        message: '笔记没有显式 definitionId/entryId，仅作为只读兼容笔记装载',
      })
      continue
    }
    if (definitionId === undefined || entryId === undefined) {
      provisional.push({
        relPath: note.relPath,
        definitionId,
        entryId,
        reason: 'invalid-metadata',
      })
      diagnostics.push({
        code: 'invalid-entry-metadata',
        relPath: note.relPath,
        message: '笔记的 definitionId 和 entryId 必须同时是非空字符串',
      })
      continue
    }
    if (!definitionById.has(definitionId)) {
      provisional.push({ relPath: note.relPath, definitionId, entryId, reason: 'invalid-metadata' })
      diagnostics.push({
        code: 'unknown-entry-definition',
        relPath: note.relPath,
        id: definitionId,
        message: `笔记引用了 marker 中不存在的 definitionId: ${definitionId}`,
      })
      continue
    }
    const values = parseStoredValues(
      note.frontmatter[VAULT_AUTHORITY_KEYS.values],
      definitionId,
      fieldById,
      note.relPath,
      diagnostics,
    )
    const relations = parseRelationEnvelopes(
      note.frontmatter[VAULT_AUTHORITY_KEYS.relations],
      definitionId,
      fieldById,
      relationDefinitionById,
      note.relPath,
      diagnostics,
    )
    candidates.push({ note, definitionId, entryId, values, relations })
  }

  const duplicateRefs = new Set<string>()
  const candidatePaths = new Set(candidates.map((candidate) => candidate.note.relPath))
  const noteByRelPath = new Map(notes.map((note) => [note.relPath, note]))
  const markerEntries = Array.isArray(marker?.entries) ? marker.entries : []
  for (const raw of markerEntries) {
    if (!isRecord(raw)) continue
    const file = str(raw.file)
    const entryId = explicitId(raw.id)
    const definitionId = explicitId(raw.definitionId)
    if (file === undefined || entryId === undefined || definitionId === undefined) continue
    const note = noteByRelPath.get(file)
    if (note === undefined || candidatePaths.has(note.relPath)) continue
    if (!definitionById.has(definitionId)) {
      diagnostics.push({
        code: 'unknown-entry-definition',
        relPath: note.relPath,
        id: definitionId,
        message: `marker 条目引用了不存在的 definitionId: ${definitionId}`,
      })
      continue
    }
    // 值不落 marker：按 source（legacy 表 + 实体）从这条笔记的 frontmatter 现算。
    // 兼容旧 marker：没有 source 时退回读取快照 values。
    const values = (() => {
      const source = isRecord(raw.source) ? raw.source : null
      const sourceTable = source === null ? undefined : explicitString(source.table)
      const legacy = legacyByPath.get(note.relPath)
      if (
        sourceTable !== undefined
        && legacy !== undefined
        && legacy.table === sourceTable
      ) {
        try {
          const converted = convertLegacyEntity(
            legacy.table,
            legacy.entity as never,
            categories,
          )
          return converted.entry.values
        } catch {
          diagnostics.push({
            code: 'invalid-entry-values',
            relPath: note.relPath,
            message: '无法按旧字段映射换算条目值',
          })
          return {}
        }
      }
      return parseStoredValues(raw.values, definitionId, fieldById, note.relPath, diagnostics)
    })()
    const relations = parseRelationEnvelopes(
      note.frontmatter[VAULT_AUTHORITY_KEYS.relations],
      definitionId,
      fieldById,
      relationDefinitionById,
      note.relPath,
      diagnostics,
    )
    candidates.push({ note, definitionId, entryId, values, relations })
    candidatePaths.add(note.relPath)
    markerCovered.add(note.relPath)
  }
  if (markerCovered.size > 0) {
    // 这些笔记由 marker 条目认领，不算"未知笔记"：从 provisional 里摘掉，避免概览把它们报成异常
    for (let index = provisional.length - 1; index >= 0; index -= 1) {
      const item = provisional[index]
      if (item !== undefined && item.reason === 'missing-metadata' && markerCovered.has(item.relPath)) {
        provisional.splice(index, 1)
      }
    }
    for (let index = diagnostics.length - 1; index >= 0; index -= 1) {
      const item = diagnostics[index]
      if (item !== undefined && item.code === 'missing-entry-metadata' && item.relPath !== undefined && markerCovered.has(item.relPath)) {
        diagnostics.splice(index, 1)
      }
    }
  }
  const candidateByRef = new Map<string, typeof candidates>()
  for (const candidate of candidates) {
    const key = entryRefKey(candidate.definitionId, candidate.entryId)
    const list = candidateByRef.get(key) ?? []
    list.push(candidate)
    candidateByRef.set(key, list)
  }
  for (const [key, list] of candidateByRef) {
    if (list.length < 2) continue
    duplicateRefs.add(key)
    for (const candidate of list) {
      provisional.push({
        relPath: candidate.note.relPath,
        definitionId: candidate.definitionId,
        entryId: candidate.entryId,
        reason: 'duplicate-entry-ref',
      })
      diagnostics.push({
        code: 'duplicate-entry-ref',
        relPath: candidate.note.relPath,
        id: candidate.entryId,
        message: `重复的显式 EntryRef: ${candidate.definitionId}/${candidate.entryId}`,
      })
    }
  }

  const entries: VaultLoadedEntry[] = []
  const entryByRef = new Map<string, VaultLoadedEntry>()
  const entryIdOwners = new Map<string, string>()
  const unifiedLinkTargets = new Map<string, { id: string; title: string }>()
  for (const candidate of candidates) {
    if (duplicateRefs.has(entryRefKey(candidate.definitionId, candidate.entryId))) continue
    const title = noteTitle(candidate.note)
    const target = { id: candidate.entryId, title }
    const names = [candidate.note.basename, stripOrderPrefix(candidate.note.basename).label, title, ...noteAliases(candidate.note)]
    for (const name of names) {
      const key = normalizeLinkKey(name)
      if (key !== '' && !unifiedLinkTargets.has(key)) unifiedLinkTargets.set(key, target)
    }
  }
  const resolveUnifiedBodyLink = unifiedBodyResolver(unifiedLinkTargets, legacyTargets)
  for (const candidate of candidates) {
    const refKey = entryRefKey(candidate.definitionId, candidate.entryId)
    if (duplicateRefs.has(refKey)) continue
    const otherDefinition = entryIdOwners.get(candidate.entryId)
    if (otherDefinition !== undefined && otherDefinition !== candidate.definitionId) {
      provisional.push({
        relPath: candidate.note.relPath,
        definitionId: candidate.definitionId,
        entryId: candidate.entryId,
        reason: 'duplicate-entry-ref',
      })
      diagnostics.push({
        code: 'duplicate-entry-ref',
        relPath: candidate.note.relPath,
        id: candidate.entryId,
        message: `Dexie entry 主键跨 definition 重复: ${candidate.entryId}`,
      })
      continue
    }
    entryIdOwners.set(candidate.entryId, candidate.definitionId)
    let body: string
    try {
      body = JSON.stringify(markdownToTiptap(candidate.note.body, { resolveLink: resolveUnifiedBodyLink }))
    } catch (error) {
      provisional.push({
        relPath: candidate.note.relPath,
        definitionId: candidate.definitionId,
        entryId: candidate.entryId,
        reason: 'invalid-metadata',
      })
      diagnostics.push({
        code: 'invalid-entry-metadata',
        relPath: candidate.note.relPath,
        id: candidate.entryId,
        message: `正文无法转换为编辑器文档: ${error instanceof Error ? error.message : String(error)}`,
      })
      continue
    }
    const entry: EncyclopediaEntry = {
      id: candidate.entryId,
      encyclopediaDefinitionId: candidate.definitionId,
      title: noteTitle(candidate.note),
      aliases: noteAliases(candidate.note),
      header: explicitString(candidate.note.frontmatter.header),
      body,
      values: candidate.values,
      tagIds: explicitTagIdArray(candidate.note.frontmatter.tags),
      graphPosition: explicitPosition(candidate.note.frontmatter.graph_position),
      order: finiteNumber(candidate.note.frontmatter.order) ?? 0,
      createdAt: finiteNumber(candidate.note.frontmatter.createdAt)
        ?? finiteNumber(candidate.note.frontmatter.date)
        ?? candidate.note.mtimeMs,
      updatedAt: finiteNumber(candidate.note.frontmatter.updatedAt) ?? candidate.note.mtimeMs,
      deleted: candidate.note.relPath.startsWith('.ocstudio/trash/'),
    }
    const loaded: VaultLoadedEntry = {
      entity: entry,
      ref: { definitionId: candidate.definitionId, entryId: candidate.entryId },
      relations: candidate.relations,
      relPath: candidate.note.relPath,
      bodyMarkdown: candidate.note.body,
    }
    entries.push(loaded)
    entryByRef.set(refKey, loaded)
  }

  const entryRelations: EntryRelation[] = []
  const relationOwners = new Map<string, string>()
  for (const loaded of entries) {
    for (const envelope of loaded.relations) {
      const owner = relationOwners.get(envelope.id)
      if (owner !== undefined) {
        diagnostics.push({
          code: 'duplicate-relation-id',
          relPath: loaded.relPath,
          id: envelope.id,
          message: `关系 id 已由 ${owner} 使用`,
        })
        continue
      }
      if (envelope.targetEntryId !== undefined) {
        if (envelope.targetDefinitionId === undefined) {
          diagnostics.push({
            code: 'invalid-relation-target',
            relPath: loaded.relPath,
            id: envelope.id,
            message: '已解析关系必须同时携带 targetDefinitionId 与 targetEntryId',
          })
          continue
        }
        const target = entryByRef.get(entryRefKey(envelope.targetDefinitionId, envelope.targetEntryId))
        if (target === undefined) {
          diagnostics.push({
            code: 'unknown-relation-target',
            relPath: loaded.relPath,
            id: envelope.id,
            message: `关系目标不存在: ${envelope.targetDefinitionId}/${envelope.targetEntryId}`,
          })
          continue
        }
      } else if (envelope.targetDefinitionId !== undefined) {
        diagnostics.push({
          code: 'invalid-relation-target',
          relPath: loaded.relPath,
          id: envelope.id,
          message: 'targetDefinitionId 不能脱离 targetEntryId 单独存在',
        })
        continue
      }
      relationOwners.set(envelope.id, loaded.relPath)
      entryRelations.push({
        id: envelope.id,
        sourceEntryId: loaded.entity.id,
        fieldDefinitionId: envelope.fieldDefinitionId,
        relationDefinitionId: envelope.relationDefinitionId,
        logicalRelationId: envelope.logicalRelationId,
        targetEntryId: envelope.targetEntryId,
        targetLabel: envelope.targetLabel,
        relation: envelope.relation,
        unresolved: envelope.unresolved,
        order: envelope.order,
        createdAt: envelope.createdAt,
        updatedAt: envelope.updatedAt,
        deleted: envelope.deleted,
      })
    }
  }

  return {
    dataset: {
      encyclopediaDefinitions: definitions,
      fieldDefinitions: fields,
      entries,
      relationDefinitions,
      entryRelations,
    },
    provisional,
    diagnostics,
  }
}

function parseDefinitions(
  value: unknown,
  diagnostics: VaultAuthorityDiagnostic[],
): EncyclopediaDefinition[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    diagnostics.push({ code: 'invalid-marker-schema', message: 'encyclopedia.definitions 必须是数组' })
    return []
  }
  const rows: EncyclopediaDefinition[] = []
  const ids = new Set<string>()
  for (const raw of value) {
    const row = parseDefinition(raw)
    if (row === null) {
      diagnostics.push({ code: 'invalid-definition', message: '忽略无效的 encyclopedia definition' })
      continue
    }
    if (ids.has(row.id)) {
      diagnostics.push({ code: 'duplicate-definition-id', id: row.id, message: `重复 definition id: ${row.id}` })
      continue
    }
    ids.add(row.id)
    rows.push(row)
  }
  return rows
}

function parseDefinition(value: unknown): EncyclopediaDefinition | null {
  if (!isRecord(value)) return null
  const id = explicitId(value.id)
  const name = explicitString(value.name)
  if (id === undefined || name === undefined || !Array.isArray(value.sections)) return null
  const sections = value.sections.flatMap((raw) => {
    if (!isRecord(raw)) return []
    const sectionId = explicitId(raw.id)
    const title = explicitString(raw.title)
    const order = finiteNumber(raw.order)
    return sectionId === undefined || title === undefined || order === undefined
      ? []
      : [{ id: sectionId, title, order }]
  })
  if (sections.length !== value.sections.length || new Set(sections.map((row) => row.id)).size !== sections.length) {
    return null
  }
  const order = finiteNumber(value.order)
  const createdAt = finiteNumber(value.createdAt)
  const updatedAt = finiteNumber(value.updatedAt)
  if (order === undefined || createdAt === undefined || updatedAt === undefined || typeof value.deleted !== 'boolean') {
    return null
  }
  const legacy: EncyclopediaDefinition['legacy'] = isRecord(value.legacy)
    && (value.legacy.kind === 'builtin' || value.legacy.kind === 'custom-category')
    && explicitString(value.legacy.id) !== undefined
    ? {
        kind: value.legacy.kind,
        id: explicitString(value.legacy.id) as string,
        ...(typeof value.legacy.placeholder === 'boolean' ? { placeholder: value.legacy.placeholder } : {}),
      }
    : undefined
  return {
    id,
    name,
    icon: explicitString(value.icon),
    order,
    sections,
    createdAt,
    updatedAt,
    deleted: value.deleted,
    legacy,
  }
}

function parseFieldDefinitions(
  value: unknown,
  definitions: Map<string, EncyclopediaDefinition>,
  diagnostics: VaultAuthorityDiagnostic[],
): FieldDefinition[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    diagnostics.push({ code: 'invalid-marker-schema', message: 'encyclopedia.fieldDefinitions 必须是数组' })
    return []
  }
  const rows: FieldDefinition[] = []
  const ids = new Set<string>()
  for (const raw of value) {
    const row = parseFieldDefinition(raw)
    if (row === null || !definitions.has(row.encyclopediaDefinitionId)) {
      diagnostics.push({ code: 'invalid-field-definition', message: '忽略无效或无所属 definition 的字段' })
      continue
    }
    const definition = definitions.get(row.encyclopediaDefinitionId)
    if (!definition?.sections.some((section) => section.id === row.sectionId)) {
      diagnostics.push({ code: 'invalid-field-definition', id: row.id, message: '字段 sectionId 不属于其 definition' })
      continue
    }
    if (ids.has(row.id)) {
      diagnostics.push({ code: 'duplicate-field-definition-id', id: row.id, message: `重复 field id: ${row.id}` })
      continue
    }
    ids.add(row.id)
    rows.push(row)
  }
  return rows
}

function parseFieldDefinition(value: unknown): FieldDefinition | null {
  if (!isRecord(value)) return null
  const id = explicitId(value.id)
  const definitionId = explicitId(value.encyclopediaDefinitionId)
  const sectionId = explicitId(value.sectionId)
  const label = explicitString(value.label)
  const type = value.type === 'text' || value.type === 'image' || value.type === 'relation' ? value.type : undefined
  const cardinality = value.cardinality === 'one' || value.cardinality === 'many' ? value.cardinality : undefined
  const order = finiteNumber(value.order)
  const createdAt = finiteNumber(value.createdAt)
  const updatedAt = finiteNumber(value.updatedAt)
  if (id === undefined || definitionId === undefined || sectionId === undefined || label === undefined
    || type === undefined || cardinality === undefined || order === undefined || createdAt === undefined
    || updatedAt === undefined || typeof value.deleted !== 'boolean') return null
  const targets = explicitStringArray(value.targetDefinitionIds)
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    sectionId,
    label,
    type,
    cardinality,
    order,
    ...(targets.length > 0 ? { targetDefinitionIds: targets } : {}),
    createdAt,
    updatedAt,
    deleted: value.deleted,
    ...(isRecord(value.metadata) ? { metadata: { ...value.metadata } } : {}),
  }
}

function parseRelationDefinitions(
  value: unknown,
  definitions: Map<string, EncyclopediaDefinition>,
  fields: Map<string, FieldDefinition>,
  diagnostics: VaultAuthorityDiagnostic[],
): RelationDefinition[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    diagnostics.push({ code: 'invalid-marker-schema', message: 'encyclopedia.relationDefinitions 必须是数组' })
    return []
  }
  const rows: RelationDefinition[] = []
  const ids = new Set<string>()
  for (const raw of value) {
    const row = parseRelationDefinition(raw)
    const field = row === null ? undefined : fields.get(row.fieldDefinitionId)
    if (row === null || !definitions.has(row.encyclopediaDefinitionId)
      || field?.encyclopediaDefinitionId !== row.encyclopediaDefinitionId || field.type !== 'relation') {
      diagnostics.push({ code: 'invalid-relation-definition', message: '忽略无效或字段不匹配的 relation definition' })
      continue
    }
    if (ids.has(row.id)) {
      diagnostics.push({ code: 'duplicate-relation-definition-id', id: row.id, message: `重复 relation definition id: ${row.id}` })
      continue
    }
    ids.add(row.id)
    rows.push(row)
  }
  return rows
}

function parseRelationDefinition(value: unknown): RelationDefinition | null {
  if (!isRecord(value)) return null
  const id = explicitId(value.id)
  const definitionId = explicitId(value.encyclopediaDefinitionId)
  const fieldId = explicitId(value.fieldDefinitionId)
  const label = explicitString(value.label)
  const createdAt = finiteNumber(value.createdAt)
  const updatedAt = finiteNumber(value.updatedAt)
  if (id === undefined || definitionId === undefined || fieldId === undefined || label === undefined
    || createdAt === undefined || updatedAt === undefined || typeof value.deleted !== 'boolean') return null
  const targets = explicitStringArray(value.targetDefinitionIds)
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    fieldDefinitionId: fieldId,
    label,
    ...(targets.length > 0 ? { targetDefinitionIds: targets } : {}),
    ...(isRecord(value.metadata) ? { metadata: { ...value.metadata } } : {}),
    createdAt,
    updatedAt,
    deleted: value.deleted,
  }
}

function parseStoredValues(
  value: unknown,
  definitionId: string,
  fields: Map<string, FieldDefinition>,
  relPath: string,
  diagnostics: VaultAuthorityDiagnostic[],
): Record<string, StoredFieldValue> {
  const decoded = decodeAuthorityJson(value)
  if (decoded === undefined) return {}
  if (!isRecord(decoded)) {
    diagnostics.push({ code: 'invalid-entry-values', relPath, message: 'oc-studio-values 必须是以 field id 为键的对象或其 JSON 表示' })
    return {}
  }
  const result: Record<string, StoredFieldValue> = {}
  for (const [fieldId, raw] of Object.entries(decoded)) {
    const field = fields.get(fieldId)
    if (field === undefined || field.encyclopediaDefinitionId !== definitionId || field.type === 'relation') {
      diagnostics.push({ code: 'unknown-entry-field', relPath, id: fieldId, message: `忽略未知或非存储字段: ${fieldId}` })
      continue
    }
    const stored = parseStoredValue(raw, field.type === 'image' ? 'image' : 'text')
    if (stored === null) {
      diagnostics.push({ code: 'invalid-entry-values', relPath, id: fieldId, message: `字段值形状无效: ${fieldId}` })
      continue
    }
    result[fieldId] = stored
  }
  return result
}

function parseStoredValue(value: unknown, type: 'text' | 'image'): StoredFieldValue | null {
  if (!isRecord(value) || value.type !== type) return null
  if (type === 'text') {
    if (typeof value.value === 'string') return { type, value: value.value }
    if (Array.isArray(value.value) && value.value.every((item) => typeof item === 'string')) {
      return { type, value: [...value.value] }
    }
    return null
  }
  if (!Array.isArray(value.value)) return null
  const images = value.value.flatMap((raw) => {
    if (!isRecord(raw)) return []
    const url = explicitString(raw.url)
    if (url === undefined) return []
    return [{
      url,
      ...(explicitString(raw.caption) !== undefined ? { caption: explicitString(raw.caption) } : {}),
      ...(explicitString(raw.role) !== undefined ? { role: explicitString(raw.role) } : {}),
    }]
  })
  return images.length === value.value.length ? { type, value: images } : null
}

function parseRelationEnvelopes(
  value: unknown,
  definitionId: string,
  fields: Map<string, FieldDefinition>,
  relationDefinitions: Map<string, RelationDefinition>,
  relPath: string,
  diagnostics: VaultAuthorityDiagnostic[],
): VaultRelationEnvelope[] {
  const decoded = decodeAuthorityJson(value)
  if (decoded === undefined) return []
  if (!Array.isArray(decoded)) {
    diagnostics.push({ code: 'invalid-relation-envelope', relPath, message: 'oc-studio-relations 必须是数组或其 JSON 表示' })
    return []
  }
  const rows: VaultRelationEnvelope[] = []
  const ids = new Set<string>()
  for (const raw of decoded) {
    const row = parseRelationEnvelope(raw)
    if (row === null) {
      diagnostics.push({ code: 'invalid-relation-envelope', relPath, message: '忽略无效关系 envelope' })
      continue
    }
    const field = fields.get(row.fieldDefinitionId)
    if (field?.encyclopediaDefinitionId !== definitionId || field.type !== 'relation') {
      diagnostics.push({ code: 'unknown-relation-field', relPath, id: row.id, message: `关系字段无效: ${row.fieldDefinitionId}` })
      continue
    }
    if (row.relationDefinitionId !== undefined) {
      const relationDefinition = relationDefinitions.get(row.relationDefinitionId)
      if (relationDefinition?.fieldDefinitionId !== row.fieldDefinitionId) {
        diagnostics.push({ code: 'unknown-relation-definition', relPath, id: row.id, message: '关系 definition 与字段不匹配' })
        continue
      }
    }
    if (ids.has(row.id)) {
      diagnostics.push({ code: 'duplicate-relation-id', relPath, id: row.id, message: `同一笔记内关系 id 重复: ${row.id}` })
      continue
    }
    ids.add(row.id)
    rows.push(row)
  }
  return rows
}

function parseRelationEnvelope(value: unknown): VaultRelationEnvelope | null {
  if (!isRecord(value)) return null
  const id = explicitId(value.id)
  const fieldDefinitionId = explicitId(value.fieldDefinitionId)
  const order = finiteNumber(value.order)
  const createdAt = finiteNumber(value.createdAt)
  const updatedAt = finiteNumber(value.updatedAt)
  if (id === undefined || fieldDefinitionId === undefined || order === undefined
    || createdAt === undefined || updatedAt === undefined || typeof value.deleted !== 'boolean') return null
  const targetDefinitionId = explicitId(value.targetDefinitionId)
  const targetEntryId = explicitId(value.targetEntryId)
  if ((targetDefinitionId === undefined) !== (targetEntryId === undefined)) return null
  const unresolved = isRecord(value.unresolved) ? { ...value.unresolved } : undefined
  if (targetEntryId === undefined && unresolved === undefined && explicitString(value.targetLabel) === undefined) return null
  return {
    id,
    fieldDefinitionId,
    relationDefinitionId: explicitId(value.relationDefinitionId),
    logicalRelationId: explicitId(value.logicalRelationId),
    targetDefinitionId,
    targetEntryId,
    targetLabel: explicitString(value.targetLabel),
    relation: explicitString(value.relation),
    unresolved,
    order,
    createdAt,
    updatedAt,
    deleted: value.deleted,
  }
}

function decodeAuthorityJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function entryRefKey(definitionId: string, entryId: string): string {
  return `${definitionId}\u0000${entryId}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function explicitId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function explicitString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function explicitStringArray(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? [...value] : []
}

function explicitTagIdArray(value: unknown): Array<string | number> {
  return Array.isArray(value)
    ? value.filter((item): item is string | number =>
        typeof item === 'string' || (typeof item === 'number' && Number.isFinite(item)))
    : []
}

function explicitPosition(value: unknown): { x: number; y: number } | undefined {
  if (!isRecord(value)) return undefined
  const x = finiteNumber(value.x)
  const y = finiteNumber(value.y)
  return x === undefined || y === undefined ? undefined : { x, y }
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** 标记文件里的封面焦点值必须夹在 0–100，否则 CSS object-position 会算出离谱的位置。 */
function boundedCoverPosition(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(100, Math.max(0, Math.round(value)))
}
