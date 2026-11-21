import { appDataDir } from '@tauri-apps/api/path'
import { exists } from '@tauri-apps/plugin-fs'

import { db } from '@/lib/db'
import { loadProjectionRows } from '@/lib/encyclopedia/projection-queries'
import type { EncyclopediaEntry, EntryRelation } from '@/lib/encyclopedia/types'
import {
  orderEncyclopediaRows,
  type EncyclopediaExportRows,
} from '@/lib/export/encyclopedia'
import { tiptapToMarkdown } from '@/lib/vault/markdown/to-markdown'
import type { Character, Country, Event, Period, ProjectMeta, Tag, WorldEntry } from '@/types'

import { setBody, setFrontmatterKeys, parseFrontmatter } from './frontmatter'
import { createLinkSerializer, serializeBody } from './markdown-bridge'
import { serializeEntity, type SerializeContext } from './serialize'
import { TAG_META_REL_PATH } from './vault-session'
import { DEFAULT_ASSETS_DIR, allocateRelPath, normalizeRelPath, sanitizeFileName, trashRelPath } from './vault-paths'
import { allocateAssetPath } from './vault-assets'
import { serializeTagMeta, tagMetaFromTags } from './vault-tags'
import { MARKER_REL_PATH, buildMarkerContent } from './vault-marker'
import { vaultFs, type VaultWriteResult } from './vault-fs'
import type { MergeStrategy } from '@/lib/import'
import {
  collectEncyclopediaEntryImageRefs,
  collectProjectMetaImageRefs,
  inlineEncyclopediaEntryImageRefs,
} from '@/lib/image-refs'
import {
  VAULT_AUTHORITY_KEYS,
  VAULT_AUTHORITY_MARKER_KEY,
  type VaultEntityKind,
  type VaultRelationEnvelope,
  type VaultStorableKind,
} from './types'

// ── 老数据 → 文件夹（全量物化） ──────────────────────────────────────────
// 把 Dexie 里的东西一次性生成成一份完整的文件夹内容，直接落盘，然后按
// 「打开文件夹」重新载入。
//
// 为什么不走「导出 .ocbak → 导入 Dexie → 靠落盘队列」：
//   1. 笔记库的 id 是**位置 id**（扫描顺序），备份里的自增 id 与它对不上 ——
//      两边一撞，内容会写进别人的文件；
//   2. 完整备份把图片内联成 data URI，靠队列写回去只会把 base64 塞进 frontmatter；
//   3. 字段表（`.ocstudio/fields.json`）不在备份里，自定义字段值会丢。
// 全量物化绕开了这三件事：没有 id 参与、图片重新落地成文件、字段表一并写出。
//
// **目标文件夹可以是空的，也可以已有笔记**（`strategy`）：
//   skip      同名笔记原样不动，只补新条目
//   overwrite 同名笔记就地更新（外科式改写，保留文件里我们不认识的键）
//   keep-both 撞名就另起一个 `名字 (2).md`（默认）
//   replace   先把已有笔记挪进 `.ocstudio/trash/`，再整套写入
// 「不删文件」的底线始终成立：replace 也只是移动，不是删除。

export interface ExportDirReport {
  /** 落下的笔记数 */
  notes: number
  /** 落下的图片数 */
  images: number
  /** 引用了但找不回来的图片（应用数据目录里没有、或 data URI 解析失败） */
  missingImages: string[]
  failedImages: { path: string; message: string }[]
  /** 回收站条目：写进 `.ocstudio/trash/`（不在应用里显示，但字节不丢） */
  trashed: number
  /** 落下的时期数 */
  periods: number
  /** 新建的笔记数 */
  created: number
  /** 就地更新的同名笔记数（overwrite） */
  overwritten: number
  /** 因为同名而跳过的条数（skip） */
  skippedExisting: number
  /** replace 时挪进回收站的旧笔记数 */
  movedToTrash: number
  /** replace 时挪不动的旧笔记（报告用） */
  moveErrors: string[]
}

export interface ExportDirOptions {
  /** 目标文件夹已有笔记时的处理方式；默认 keep-both */
  strategy?: MergeStrategy
}

export interface LegacyRows {
  characters: Character[]
  countries: Country[]
  events: Event[]
  worldEntries: WorldEntry[]
  tags: Tag[]
  periods: Period[]
  meta: ProjectMeta | null
}

/** 各表 → 序列化类型（顺序即落盘顺序：国家先写，角色挑目录时才有国家名可用） */


/** 引用解析上下文：写盘时要把 id 换回名字（磁盘上没有 id） */
export function buildContext(rows: LegacyRows): SerializeContext {
  const nameOf = (kind: VaultEntityKind, id: number): string | undefined => {
    switch (kind) {
      case 'character':
        return rows.characters.find((item) => item.id === id)?.name
      case 'country':
        return rows.countries.find((item) => item.id === id)?.name
      case 'event':
        return rows.events.find((item) => item.id === id)?.title
      case 'worldEntry':
        return rows.worldEntries.find((item) => item.id === id)?.title
      case 'tag':
        return rows.tags.find((item) => item.id === id)?.name
      case 'period':
        return rows.periods.find((item) => item.id === id)?.name
      default:
        return undefined
    }
  }
  return {
    nameOf,
    tagName: (id) => rows.tags.find((item) => item.id === id)?.name,
  }
}

/** 文件所在目录（根目录返回空串） */
function folderOf(relPath: string): string {
  const slash = relPath.lastIndexOf('/')
  return slash >= 0 ? relPath.slice(0, slash) : ''
}

/**
 * 一个实体 → 一份 .md 原文。
 * 传 `base` 表示**覆盖已有文件**：以原文件为底稿，只改我们拥有的那几个键与正文，
 * 用户自己加的键、注释、键顺序都原样留着（与落盘队列同一套外科式语义）。
 */
export function composeNote(
  kind: VaultStorableKind,
  row: unknown,
  ctx: SerializeContext,
  base?: string,
): string {
  const snapshot =
    base === undefined
      ? { entity: null, frontmatter: {} }
      : { entity: null, frontmatter: parseFrontmatter(base).data }
  const updates = serializeEntity(kind, row, null, snapshot, ctx)
  const head = setFrontmatterKeys(base ?? '', updates)
  const body = serializeBody(kind, row, createLinkSerializer(ctx.nameOf))
  const text = body === null ? head : setBody(head, body.markdown)
  // setBody 会吃掉定性行后的空行，这里补一个文件末尾换行（编辑器与 git 都指望它）
  return text.endsWith('\n') ? text : `${text}\n`
}

// ── 图片 ────────────────────────────────────────────────────────────────

interface ImageRef {
  /** 实体里存的原始引用 */
  raw: string
  /** 直接落字节（data URI）或从磁盘复制（路径） */
  bytes?: number[]
  source?: string
  /** 目标文件名（撞名时由 allocateAssetPath 加后缀） */
  fileName: string
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
}

function base64ToBytes(base64: string): number[] {
  const binary = atob(base64)
  const bytes: number[] = new Array<number>(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** `data:image/png;base64,xxx` → 字节 + 扩展名；不是图片就返回 null */
function parseDataUri(raw: string): { bytes: number[]; ext: string } | null {
  const comma = raw.indexOf(',')
  if (comma < 0) return null
  const header = raw.slice(5, comma)
  const payload = raw.slice(comma + 1)
  const mime = header.split(';')[0]?.trim().toLowerCase() ?? ''
  const ext = MIME_EXT[mime]
  if (ext === undefined) return null
  try {
    if (header.includes(';base64')) return { bytes: base64ToBytes(payload), ext }
    // 非 base64 的 data URI（内联 svg 常见）按 URL 编码文本处理
    const text = decodeURIComponent(payload)
    return { bytes: [...new TextEncoder().encode(text)], ext }
  } catch {
    return null
  }
}

function fileNameOf(path: string): string {
  const clean = path.split('?')[0] ?? path
  const slash = clean.lastIndexOf('/')
  const name = slash >= 0 ? clean.slice(slash + 1) : clean
  return name === '' ? '图片' : name
}

/** 该实体是否算「本地文件 / data URI」图片引用（http、blob、已有相对素材一律不碰） */
function isLocalImageRef(value: string): boolean {
  if (value.startsWith('data:') || value.startsWith('images/')) return true
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\')
}

/** 收集所有实体里指向「本地文件 / data URI」的图片引用（字段 + 正文） */

/**
 * 老数据里的图片引用 → 磁盘上的源文件（`data:` 引用不走这里）。
 *
 * `LocalAdapter.upload()` 存进实体的值是 `images/<file>`，字节在
 * `<appData>/images/<file>`。这条拼接**曾经少掉中间那层目录**：把 `images/`
 * 裁掉直接接 appData，于是每一张都 `exists() === false`，全被记成「找不到原件」——
 * 笔记照写、图全丢，提示还只有一行字。`scripts/vault-migrate-check.ts` 现在钉住了它。
 */
export function legacyImageSourcePath(raw: string, appData: string): string {
  return raw.startsWith('images/') ? `${appData}/${raw}` : raw
}

/** 把图片引用变成目标文件夹里的素材文件，并返回 旧引用 → 新相对路径 */
async function materializeRefs(
  root: string,
  refs: readonly string[],
  occupied: Set<string>,
  report: ExportDirReport,
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (refs.length === 0) return map

  const assetsDir = normalizeRelPath(DEFAULT_ASSETS_DIR)
  const appData = (await appDataDir()).replace(/\\/g, '/').replace(/\/+$/, '')

  const plans: ImageRef[] = []
  for (const raw of refs) {
    if (raw.startsWith('data:')) {
      const parsed = parseDataUri(raw)
      if (parsed === null) {
        report.missingImages.push('data URI（无法识别的格式）')
        continue
      }
      plans.push({ raw, bytes: parsed.bytes, fileName: `图片.${parsed.ext}` })
      continue
    }

    // 老数据的图片引用是 `images/<file>`，字节在 `<appData>/images/<file>`，
    // 拼接规则见 legacyImageSourcePath（那条路径曾被裁掉一层目录过）。
    const source = legacyImageSourcePath(raw, appData)
    try {
      if (!(await exists(source))) {
        report.missingImages.push(raw)
        continue
      }
    } catch {
      report.missingImages.push(raw)
      continue
    }
    plans.push({ raw, source, fileName: fileNameOf(raw) })
  }

  for (const plan of plans) {
    try {
      const target = allocateAssetPath(assetsDir, plan.fileName, occupied)
      if (plan.bytes !== undefined) {
        await vaultFs.writeBytes(root, target, plan.bytes)
      } else if (plan.source !== undefined) {
        await vaultFs.importFile(root, plan.source, target)
      } else {
        continue
      }
      occupied.add(target)
      map.set(plan.raw, target)
      report.images += 1
    } catch (err) {
      report.failedImages.push({
        path: plan.raw.startsWith('data:') ? 'data URI' : plan.raw,
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return map
}

/** Apply the sole shared image-rewrite authority to every legacy row. */

// ── 主流程 ──────────────────────────────────────────────────────────────

async function readLegacyRows(): Promise<LegacyRows> {
  // legacy 四表已退役：统一导出只需要标签、时期、项目元信息
  const [tags, periods, metaRow] = await Promise.all([
    db.tags.toArray(),
    db.periods.toArray(),
    db.meta.get(1),
  ])
  return {
    characters: [],
    countries: [],
    events: [],
    worldEntries: [],
    tags,
    periods,
    meta: metaRow ?? null,
  }
}

function folderNameOf(root: string): string {
  const clean = root.replace(/\\/g, '/').replace(/\/+$/, '')
  const slash = clean.lastIndexOf('/')
  return slash >= 0 ? clean.slice(slash + 1) : clean
}

function stableJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJsonValue)
  if (value === null || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, stableJsonValue(record[key])]))
}

function stableJsonStringify(value: unknown, space?: number): string {
  return JSON.stringify(stableJsonValue(value), null, space)
}

function unifiedMarkerContent(
  worldName: string,
  tagline: string,
  cover: string,
  rows: EncyclopediaExportRows,
): string {
  const base = JSON.parse(buildMarkerContent(worldName, tagline, cover)) as Record<string, unknown>
  const ordered = orderEncyclopediaRows(rows)
  base[VAULT_AUTHORITY_MARKER_KEY] = {
    definitions: ordered.definitions,
    fieldDefinitions: ordered.fieldDefinitions,
    relationDefinitions: ordered.relationDefinitions,
  }
  return `${stableJsonStringify(base, 2)}\n`
}

function relationEnvelope(
  relation: EntryRelation,
  entryById: ReadonlyMap<string, EncyclopediaEntry>,
): VaultRelationEnvelope {
  const target = relation.targetEntryId === undefined ? undefined : entryById.get(relation.targetEntryId)
  const unresolved = target === undefined && relation.targetEntryId !== undefined
    ? {
        ...(relation.unresolved ?? {}),
        targetId: relation.unresolved?.targetId ?? relation.targetEntryId,
        targetLabel: relation.unresolved?.targetLabel ?? relation.targetLabel,
      }
    : relation.unresolved
  return {
    id: relation.id,
    fieldDefinitionId: relation.fieldDefinitionId,
    ...(relation.relationDefinitionId === undefined ? {} : { relationDefinitionId: relation.relationDefinitionId }),
    ...(relation.logicalRelationId === undefined ? {} : { logicalRelationId: relation.logicalRelationId }),
    ...(target === undefined ? {} : {
      targetDefinitionId: target.encyclopediaDefinitionId,
      targetEntryId: relation.targetEntryId,
    }),
    ...(relation.targetLabel === undefined ? {} : { targetLabel: relation.targetLabel }),
    ...(relation.relation === undefined ? {} : { relation: relation.relation }),
    ...(unresolved === undefined ? {} : { unresolved }),
    order: relation.order,
    createdAt: relation.createdAt,
    updatedAt: relation.updatedAt,
    deleted: relation.deleted,
  }
}

export function composeEncyclopediaNote(
  entry: EncyclopediaEntry,
  relations: readonly EntryRelation[],
  allEntries: readonly EncyclopediaEntry[],
  base?: string,
): string {
  let parsedBody: unknown = null
  try {
    parsedBody = JSON.parse(entry.body) as unknown
  } catch {
    parsedBody = null
  }
  const body = parsedBody === null
    ? entry.body
    : tiptapToMarkdown(parsedBody, {
      serializeLink: (node) => {
        const raw = node.attrs?.raw
        if (typeof raw === 'string' && raw !== '') return raw.startsWith('[[') ? raw : `[[${raw}]]`
        const label = node.attrs?.label
        return typeof label === 'string' && label !== '' ? `[[${label}]]` : null
      },
      serializeImage: (node) => {
        const src = node.attrs?.src
        if (typeof src !== 'string' || src === '') return null
        const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
        return `![${alt}](${src})`
      },
    }).markdown
  const entryById = new Map(allEntries.map((row) => [row.id, row]))
  const updates: Record<string, unknown> = {
    title: entry.title,
    aliases: entry.aliases,
    header: entry.header,
    tags: entry.tagIds.map(String),
    order: entry.order,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    graph_position: entry.graphPosition,
    [VAULT_AUTHORITY_KEYS.definitionId]: entry.encyclopediaDefinitionId,
    [VAULT_AUTHORITY_KEYS.entryId]: entry.id,
    [VAULT_AUTHORITY_KEYS.values]: stableJsonStringify(entry.values),
    [VAULT_AUTHORITY_KEYS.relations]: stableJsonStringify(relations.map((relation) => relationEnvelope(relation, entryById))),
  }
  const head = setFrontmatterKeys(base ?? '', updates)
  const text = setBody(head, body)
  return text.endsWith('\n') ? text : `${text}\n`
}

export function assertVaultWriteSucceeded(
  action: string,
  expectedRelPath: string,
  result: VaultWriteResult | undefined,
): void {
  if (result === undefined) throw new Error(`${action}失败：没有返回写入结果`)
  if (normalizeRelPath(result.relPath) !== normalizeRelPath(expectedRelPath)) {
    throw new Error(`${action}失败：返回了意外路径 ${result.relPath}`)
  }
  if (!result.ok) throw new Error(`${action}失败：${result.error ?? '未知错误'}`)
}

export function composeEncyclopediaTrashNote(
  entry: EncyclopediaEntry,
  relations: readonly EntryRelation[],
  allEntries: readonly EncyclopediaEntry[],
  definitionName: string,
  occupied: ReadonlySet<string>,
): { relPath: string; content: string } {
  const relPath = allocateRelPath(
    'worldEntry',
    entry.title.trim(),
    occupied,
    `.ocstudio/trash/${sanitizeFileName(definitionName || '百科')}`,
  )
  return {
    relPath,
    content: composeEncyclopediaNote(entry, relations, allEntries),
  }
}

async function exportUnifiedToFolder(
  root: string,
  rows: EncyclopediaExportRows,
  legacy: LegacyRows,
  options?: ExportDirOptions,
): Promise<ExportDirReport> {
  const strategy: MergeStrategy = options?.strategy ?? 'keep-both'
  const report: ExportDirReport = {
    notes: 0,
    images: 0,
    missingImages: [],
    failedImages: [],
    trashed: 0,
    periods: 0,
    created: 0,
    overwritten: 0,
    skippedExisting: 0,
    movedToTrash: 0,
    moveErrors: [],
  }
  const ordered = orderEncyclopediaRows(rows)
  const occupied = new Set<string>()
  const existing = await vaultFs.scan(root)
  const contentByPath = new Map<string, string>()
  const byBaseName = new Map<string, string>()
  for (const file of existing.files) {
    const relPath = normalizeRelPath(file.relPath)
    if (relPath.startsWith('.ocstudio/')) continue
    occupied.add(relPath)
    contentByPath.set(relPath, file.content)
    const base = relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.md$/i, '').toLowerCase()
    if (!byBaseName.has(base)) byBaseName.set(base, relPath)
  }
  for (const path of existing.otherFiles) occupied.add(normalizeRelPath(path))
  if (strategy === 'replace') {
    for (const relPath of contentByPath.keys()) {
      try {
        const target = trashRelPath(relPath)
        await vaultFs.move(root, relPath, target)
        occupied.delete(relPath)
        occupied.add(target)
        report.movedToTrash += 1
      } catch (error) {
        report.moveErrors.push(`${relPath}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    contentByPath.clear()
    byBaseName.clear()
  }

  const refs = new Set<string>()
  for (const entry of ordered.entries) {
    for (const ref of collectEncyclopediaEntryImageRefs(entry)) {
      if (isLocalImageRef(ref.url)) refs.add(ref.url)
    }
  }
  if (legacy.meta !== null) {
    for (const ref of collectProjectMetaImageRefs(legacy.meta)) {
      if (isLocalImageRef(ref.url)) refs.add(ref.url)
    }
  }
  const imageMap = await materializeRefs(root, [...refs].sort(), occupied, report)
  const rewrittenEntries = ordered.entries.map((entry) => inlineEncyclopediaEntryImageRefs(entry, imageMap))
  const rewrittenActiveEntries = rewrittenEntries.filter((entry) => !entry.deleted)
  const rewrittenDeletedEntries = rewrittenEntries.filter((entry) => entry.deleted)
  const relationsBySource = new Map<string, EntryRelation[]>()
  for (const relation of ordered.entryRelations) {
    const list = relationsBySource.get(relation.sourceEntryId) ?? []
    list.push(relation)
    relationsBySource.set(relation.sourceEntryId, list)
  }
  const definitionById = new Map(ordered.definitions.map((definition) => [definition.id, definition]))
  const texts: { relPath: string; content: string }[] = []
  for (const entry of rewrittenActiveEntries) {
    const title = entry.title.trim()
    const hit = byBaseName.get(sanitizeFileName(title).toLowerCase())
    if (hit !== undefined && strategy === 'skip') {
      report.skippedExisting += 1
      continue
    }
    let relPath: string
    if (hit !== undefined && strategy === 'overwrite') {
      relPath = hit
      texts.push({ relPath, content: composeEncyclopediaNote(entry, relationsBySource.get(entry.id) ?? [], rewrittenEntries, contentByPath.get(hit)) })
      report.overwritten += 1
    } else {
      const folder = hit === undefined
        ? sanitizeFileName(definitionById.get(entry.encyclopediaDefinitionId)?.name ?? '百科')
        : folderOf(hit)
      relPath = allocateRelPath('worldEntry', title, occupied, folder)
      texts.push({ relPath, content: composeEncyclopediaNote(entry, relationsBySource.get(entry.id) ?? [], rewrittenEntries) })
      report.created += 1
    }
    occupied.add(relPath)
    report.notes += 1
  }
  for (const entry of rewrittenDeletedEntries) {
    const trashNote = composeEncyclopediaTrashNote(
      entry,
      relationsBySource.get(entry.id) ?? [],
      rewrittenEntries,
      definitionById.get(entry.encyclopediaDefinitionId)?.name ?? '百科',
      occupied,
    )
    occupied.add(trashNote.relPath)
    texts.push(trashNote)
    report.trashed += 1
  }
  if (texts.length > 0) {
    const results = await vaultFs.writeTexts(root, texts)
    const failed = results.filter((result) => !result.ok)
    if (failed.length > 0) throw new Error(`写了 ${texts.length - failed.length} 篇，${failed.length} 篇失败：${failed[0]?.error ?? '未知错误'}`)
  }
  const worldName = (legacy.meta?.worldName ?? '').trim() || folderNameOf(root)
  const marker = unifiedMarkerContent(
    worldName,
    (legacy.meta?.tagline ?? '').trim(),
    imageMap.get((legacy.meta?.coverUrl ?? '').trim()) ?? (legacy.meta?.coverUrl ?? '').trim(),
    ordered,
  )
  const markerResults = await vaultFs.writeTexts(root, [{ relPath: MARKER_REL_PATH, content: marker }])
  assertVaultWriteSucceeded('写入笔记库标记', MARKER_REL_PATH, markerResults[0])
  if (legacy.tags.length > 0) {
    await vaultFs.writeTexts(root, [{ relPath: TAG_META_REL_PATH, content: serializeTagMeta(tagMetaFromTags(legacy.tags)) }])
  }
  return report
}

/** 把当前权威模型（统一五表）物化成文件夹里的笔记 + 图片 + 标签 + 标记文件。 */
export async function exportToFolder(
  root: string,
  options?: ExportDirOptions,
): Promise<ExportDirReport> {
  const [rows, legacy] = await Promise.all([loadProjectionRows(), readLegacyRows()])
  return exportUnifiedToFolder(root, rows, legacy, options)
}

/** Compatibility API retained for callers; it now obeys unified authority selection. */
export async function exportLegacyToFolder(
  root: string,
  options?: ExportDirOptions,
): Promise<ExportDirReport> {
  return exportToFolder(root, options)
}
