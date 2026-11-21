import type { DBCoreMutateRequest, DBCoreTable } from 'dexie'

import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import { db } from '@/lib/db'
import { frontmatterKeys, parseFrontmatter, setBody, setFrontmatterKeys } from './frontmatter'
import { appendJournal, type JournalDraft } from './journal'
import { tiptapToMarkdown, type TiptapNode } from './markdown'
import {
  serializeEntity,
  serializeUnifiedEntry,
  serializeUnifiedEntryMetadata,
  type FrontmatterUpdates,
  type SerializeContext,
  type UnifiedEntrySnapshot,
} from './serialize'
import { allocateRelPath, normalizeRelPath, originalRelPathFromTrash, pickPreferredFolder, sanitizeFileName, trashRelPath } from './vault-paths'
import {
  entityKey,
  getVaultSession,
  KIND_BY_TABLE,
  type VaultEntryState,
  type VaultEntityId,
  type VaultTableName,
} from './vault-session'
import { vaultFs, type VaultWriteEntry } from './vault-fs'
import { serializeTagMeta } from './vault-tags'
import { createLinkSerializer, documentOfEntity, serializeBody } from './markdown-bridge'
import type { VaultEntityKind, VaultRelationEnvelope, VaultStorableKind } from './types'
import { VAULT_AUTHORITY_MARKER_KEY } from './types'
import type { Tag } from '@/types'

// ── 落盘队列 ────────────────────────────────────────────────────────────
// 「文件是真源」的写半边。设计要点：
//
// 1. **挂在 Dexie 中间件上，而不是逐个改 service。**
//    `db.use({stack:'dbcore'})` 拦的是所有写入路径：service 的 CRUD、
//    批量导入、引用回写、回收站还原、拖拽排序、词条自动保存 —— 一处接线全覆蓋。
//    中间件拿到的 keys 是**已解析完成**的：显式 id 在 request 上，
//    自增主键只有 response 的 results 里才有 —— 两处都要看（见 noteMutation）。
//
// 2. **只在事务外做 IO。** 中间件里只记「(表, id) 脏了」，真正的读行/序列化/写文件
//    都在防抖之后的异步 flush 里做，避免在 Dexie 事务里做文件 IO（事务可能回滚）。
//
// 3. **绝不静默删除文件。** deleteRange（`clear()`）一律忽略 —— 批量导入的
//    `replace` 策略会 clear 全表，若照做就会把整个 vault 的文件删光。
//    单个删除只走「移入回收站」，真正删除文件仅发生在「回收站里彻底删除」时。

const FLUSH_DELAY_MS = 350

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

interface PendingWrite {
  table: VaultTableName
  id: VaultEntityId
  /** Relation rows whose authority is the queued source entry note. */
  relationMutations?: PendingWrite[]
  /** Unified rows roll back to this cache snapshot if their authoritative disk write fails. */
  previousRow?: Record<string, unknown> | null
}

export interface VaultFlushReport {
  written: number
  movedToTrash: number
  restored: number
  removed: number
  conflicts: string[]
  errors: { relPath: string; message: string }[]
}

export interface VaultWriteStatus {
  pending: number
  flushing: boolean
  lastError: string | null
  lastFlushedAt: number | null
}

let installed = false
let suppressed = 0
let pending = new Map<string, PendingWrite>()
let flushing = false
/** 本轮 flush 的开始时间（看门狗用） */
let flushingSince = 0
let flushTimer: ReturnType<typeof setTimeout> | null = null
let watchdog: ReturnType<typeof setInterval> | null = null
let lastError: string | null = null
let lastFlushedAt: number | null = null

const listeners = new Set<(status: VaultWriteStatus) => void>()

export function subscribeVaultWriteStatus(listener: (status: VaultWriteStatus) => void): () => void {
  listeners.add(listener)
  listener(currentStatus())
  return () => {
    listeners.delete(listener)
  }
}

export function currentStatus(): VaultWriteStatus {
  return { pending: pending.size, flushing, lastError, lastFlushedAt }
}

function notify(): void {
  const status = currentStatus()
  for (const listener of listeners) listener(status)
}

/**
 * 挂起落盘。装载 vault、批量导入这类「整库替换」必须包起来，
 * 否则会把成千上万次中间态写进用户文件夹。
 */
export function withVaultSuppressed<T>(run: () => T): T {
  suppressed += 1
  try {
    return run()
  } finally {
    suppressed -= 1
  }
}

/** 异步版本；抛错也保证恢复计数 */
export async function withVaultSuppressedAsync<T>(run: () => Promise<T>): Promise<T> {
  suppressed += 1
  try {
    return await run()
  } finally {
    suppressed -= 1
  }
}

function scheduleFlush(): void {
  if (flushTimer !== null) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushVaultWrites()
  }, FLUSH_DELAY_MS)
}

/**
 * IPC 超时兜底。
 *
 * Rust 侧的命令正常情况下要么成功要么报错，但一旦某个 `invoke` 真的不返回
 * （文件被别的程序锁住、阻塞线程池被占满…），`flushing` 会永远为真，
 * 状态栏就一直是「保存中…」—— 用户看到的是无限转圈。
 * 超时后当错误处理：本轮中止、错误上屏、队列留着等「重试保存」。
 */
const WRITE_TIMEOUT_MS = 20_000

function withTimeout<T>(task: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      console.warn(`[vault] 写盘超时（${WRITE_TIMEOUT_MS / 1000}s）：${label}`)
      reject(new Error(`${label}超时`))
    }, WRITE_TIMEOUT_MS)
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}

function mergePendingWrite(next: PendingWrite): void {
  const key = entityKey(next.table, next.id)
  const existing = pending.get(key)
  pending.set(key, {
    ...next,
    ...(existing?.previousRow !== undefined ? { previousRow: existing.previousRow } : {}),
    ...((existing?.relationMutations?.length ?? 0) > 0
      ? { relationMutations: existing?.relationMutations }
      : {}),
  })
}

function queueUnifiedEntry(
  entryId: string,
  relationMutations: readonly PendingWrite[] = [],
): void {
  const key = entityKey('entries', entryId)
  const existing = pending.get(key)
  const mergedRelations = [
    ...(existing?.relationMutations ?? []),
    ...relationMutations,
  ]
  pending.set(key, {
    table: 'entries',
    id: entryId,
    ...(existing?.previousRow !== undefined ? { previousRow: existing.previousRow } : {}),
    ...(mergedRelations.length > 0 ? { relationMutations: mergedRelations } : {}),
  })
  notify()
  scheduleFlush()
}

function enqueue(table: VaultTableName, id: VaultEntityId): void {
  if (table === 'entries' && typeof id === 'string') {
    queueUnifiedEntry(id)
    return
  }
  mergePendingWrite({ table, id })
  notify()
  scheduleFlush()
}

/** 记一次写入意图；中间件之外的代码（如装载）也可直接调用 */
export function markVaultDirty(table: VaultTableName, id: VaultEntityId): void {
  if (getVaultSession() === null) return
  enqueue(table, id)
}

interface MutateRequestLike {
  type: string
  trans: DBCoreMutateRequest['trans']
  values?: readonly unknown[]
  keys?: unknown[]
}

interface MutateResponseLike {
  /** add / put 的**生成主键**（自增表在 request 上拿不到，只有 response 里有） */
  results?: unknown[]
}

/** Extract an explicit numeric legacy key or stable string unified key without coercion. */
function asId(value: unknown): VaultEntityId | undefined {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return value
  if (value !== null && typeof value === 'object') {
    const id = (value as { id?: unknown }).id
    if (typeof id === 'number') return id
    if (typeof id === 'string' && id.trim() !== '') return id
  }
  return undefined
}

interface PreMutationContext {
  relationSources: Map<string, string>
  rows: Map<string, Record<string, unknown> | undefined>
}

async function capturePreMutation(
  tableName: string,
  tableCore: DBCoreTable,
  req: MutateRequestLike,
): Promise<PreMutationContext> {
  const relationSources = new Map<string, string>()
  const rows = new Map<string, Record<string, unknown> | undefined>()
  if (suppressed > 0 || req.type === 'deleteRange' || !(tableName in KIND_BY_TABLE)) {
    return { relationSources, rows }
  }
  const ids: VaultEntityId[] = []
  for (const key of req.keys ?? []) {
    const id = asId(key)
    if (id !== undefined) ids.push(id)
  }
  for (const value of req.values ?? []) {
    const id = asId(value)
    if (id !== undefined && !ids.includes(id)) ids.push(id)
  }
  await Promise.all(ids.map(async (id) => {
    const value: unknown = await tableCore.get({ trans: req.trans, key: id })
    const row = value === undefined ? undefined : value as Record<string, unknown>
    rows.set(String(id), row)
    if (tableName === 'entryRelations') {
      const source = row?.sourceEntryId
      if (typeof source === 'string' && source !== '') relationSources.set(String(id), source)
    }
  }))
  return { relationSources, rows }
}

function noteMutation(
  tableName: string,
  req: MutateRequestLike,
  res?: MutateResponseLike,
  before?: PreMutationContext,
): void {
  if (suppressed > 0) return
  if (getVaultSession() === null) return
  // clear() / 整表范围删除：一律不动文件（批量导入的 replace 走这条路）
  if (req.type === 'deleteRange') return
  if (!(tableName in KIND_BY_TABLE)) return

  const table = tableName as VaultTableName

  if (req.type === 'add' || req.type === 'put') {
    const values = req.values ?? []
    const requestKeys = req.keys ?? []
    const responseKeys = res?.results ?? []
    values.forEach((value, index) => {
      // 顺序有讲究：显式 id > request keys > **response 里的自增主键**
      // 最后一项最容易漏 —— 不带 id 的 add / bulkAdd 在 request 上是没有 key 的，
      // 漏了它，新建的实体与「保留两者」导入的行就只在 Dexie 里活着、永不落盘。
      const id = asId((value as { id?: unknown }).id) ?? asId(requestKeys[index]) ?? asId(responseKeys[index])
      if (id !== undefined) {
        const source = table === 'entryRelations'
          && value !== null && typeof value === 'object'
          && typeof (value as { sourceEntryId?: unknown }).sourceEntryId === 'string'
          ? (value as { sourceEntryId: string }).sourceEntryId
          : undefined
        if (table === 'entries' && typeof id === 'string') {
          const key = entityKey(table, id)
          const existing = pending.get(key)
          pending.set(key, {
            table,
            id,
            previousRow: existing?.previousRow !== undefined
              ? existing.previousRow
              : (before === undefined ? undefined : (before.rows.get(String(id)) ?? null)),
            ...(existing?.relationMutations !== undefined
              ? { relationMutations: existing.relationMutations }
              : {}),
          })
        } else if (source === undefined) {
          mergePendingWrite({
            table,
            id,
            previousRow: before === undefined ? undefined : (before.rows.get(String(id)) ?? null),
          })
        } else {
          queueUnifiedEntry(source, [{
            table,
            id,
            previousRow: before === undefined ? undefined : (before.rows.get(String(id)) ?? null),
          }])
        }
      }
    })
    return
  }

  for (const key of req.keys ?? []) {
    const id = asId(key)
    if (id !== undefined) {
      const source = table === 'entryRelations' ? before?.relationSources.get(String(id)) : undefined
      if (table === 'entries' && typeof id === 'string') {
        const entryKey = entityKey(table, id)
        const existing = pending.get(entryKey)
        pending.set(entryKey, {
          table,
          id,
          previousRow: existing?.previousRow !== undefined
            ? existing.previousRow
            : (before === undefined ? undefined : (before.rows.get(String(id)) ?? null)),
          ...(existing?.relationMutations !== undefined
            ? { relationMutations: existing.relationMutations }
            : {}),
        })
      } else if (source === undefined) {
        mergePendingWrite({
          table,
          id,
          previousRow: before === undefined ? undefined : (before.rows.get(String(id)) ?? null),
        })
      } else {
        queueUnifiedEntry(source, [{
          table,
          id,
          previousRow: before === undefined ? undefined : (before.rows.get(String(id)) ?? null),
        }])
      }
    }
  }
}

/**
 * 装载 Dexie 中间件（幂等）。必须在任何写入之前调用一次。
 *
 * DBCore 的写入入口是 `dbcore.table(name).mutate(req)`，所以覆写点在
 * `table()` 上（`mutate` 不在 DBCore 顶层）。这样所有写入路径都能拦到：
 * service 的 CRUD、批量导入、引用回写、回收站还原、拖拽排序、词条自动保存。
 */
export function installVaultPersist(): void {
  if (installed) return
  installed = true
  db.use({
    stack: 'dbcore',
    name: 'oc-vault-persist',
    level: 1,
    create: (down) => ({
      table: (name: string) => {
        const table = down.table(name)
        return {
          ...table,
          mutate: async (req: DBCoreMutateRequest) => {
            // 挂起期间直接透传：既不排队列，也不进 capturePreMutation。
            // 后者会在批量迁移事务里再发起读，Dexie 的 zone 校验会抛一个与真实原因无关的错误。
            if (suppressed > 0) return table.mutate(req)
            const request = req as unknown as MutateRequestLike
            const before = await capturePreMutation(name, table, request)
            const result = await table.mutate(req)
            noteMutation(
              name,
              request,
              result as unknown as MutateResponseLike,
              before,
            )
            return result
          },
        }
      },
    }),
  })
  startWatchdog()
}

/**
 * 看门狗：`flushing` 卡住时兜底复位。
 *
 * 单次 IPC 已有 `withTimeout`，但整轮 flush 还可能卡在别处（Dexie 读被长事务挡住等）。
 * 这里只做一件事：卡太久就把门闩放开、把错误摆到界面上 —— 宁可报错，也不能让
 * 状态栏永远转圈。
 */
function startWatchdog(): void {
  if (watchdog !== null) return
  watchdog = setInterval(() => {
    if (!flushing || flushingSince === 0) return
    if (Date.now() - flushingSince < WRITE_TIMEOUT_MS + 10_000) return
    console.warn('[vault] 落盘队列卡住，复位门闩')
    flushing = false
    flushingSince = 0
    lastError = '写盘超时，已中止本轮保存'
    notify()
  }, 5_000)
}

async function readRow(table: VaultTableName, id: VaultEntityId): Promise<Record<string, unknown> | undefined> {
  const row = await db.table(table).get(id)
  return row as Record<string, unknown> | undefined
}

async function rollbackUnified(item: PendingWrite): Promise<void> {
  const mutations = [item, ...(item.relationMutations ?? [])]
  if (mutations.every((mutation) => mutation.previousRow === undefined)) return
  await withVaultSuppressedAsync(async () => {
    for (const mutation of mutations) {
      if (mutation.previousRow === undefined) continue
      const table = db.table(mutation.table)
      if (mutation.previousRow === null) await table.delete(mutation.id)
      else await table.put(mutation.previousRow)
    }
  })
}

/** 从会话（而不是旧表）构造 id → 名字 的解析上下文（写回时要把 id 换回名字） */
async function buildSerializeContext(): Promise<SerializeContext> {
  const tags = await db.tags.toArray()
  const tagById = new Map<number, string>(tags.map((item: Tag) => [item.id, item.name]))
  const labelById = new Map<string, string>()
  for (const state of getVaultSession()?.entries.values() ?? []) {
    const entity = state.entity as { title?: unknown; name?: unknown }
    const label = typeof entity.title === 'string' ? entity.title : typeof entity.name === 'string' ? entity.name : ''
    if (label !== '') labelById.set(String(state.id), label)
  }

  return {
    nameOf: (_kind, id) => labelById.get(String(id)),
    tagName: (id) => tagById.get(id) ?? labelById.get(String(id)),
  }
}

/** 实体类型 → 表名（只为回查「这条引用在磁盘上叫什么文件」） */
const TABLE_BY_KIND: Record<VaultStorableKind, VaultTableName> = {
  character: 'characters',
  event: 'events',
  country: 'countries',
  worldEntry: 'worldEntries',
  tag: 'tags',
  period: 'periods',
}

/**
 * 目标实体在磁盘上的文件名（去掉 `.md`），取不到时返回 undefined。
 *
 * 写 `[[ ]]` 用它当目标、标题当别名 —— 词条文件常带 `00.` / `02.` 这类用户自己的排序前缀，
 * 只写标题的话 Obsidian 解析不到（本应用靠 scan 的宽容键能认，Obsidian 不能）。
 */
function fileBaseOf(kind: VaultEntityKind, id: number): string | undefined {
  const table = TABLE_BY_KIND[kind as VaultStorableKind]
  if (table === undefined) return undefined
  const state = getVaultSession()?.entries.get(entityKey(table, id))
  if (state === undefined || state.relPath === '') return undefined
  const name = state.relPath.slice(state.relPath.lastIndexOf('/') + 1)
  return name.replace(/\.md$/i, '')
}

/** 把更新表合并进 frontmatter 快照（写成功后用它更新基准） */function mergeFrontmatter(
  current: Record<string, unknown>,
  updates: FrontmatterUpdates,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...current }
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) delete next[key]
    else next[key] = value
  }
  return next
}

/** 实体的展示名（角色/国家/标签/时期用 name，其余用 title）—— 时间线里要用 */
function titleOfRow(table: VaultTableName, entity: unknown): string {
  const record = (entity ?? {}) as Record<string, unknown>
  const name = record.name
  const title = record.title
  if (typeof name === 'string' && name.trim() !== '') return name
  if (typeof title === 'string' && title.trim() !== '') return title
  void table
  return ''
}

/** 某类型既有笔记所在目录（用于给新文件挑目录） */function foldersOfKind(session: NonNullable<ReturnType<typeof getVaultSession>>, kind: string): string[] {
  const folders: string[] = []
  for (const state of session.entries.values()) {
    if (state.kind !== kind) continue
    if (state.relPath === '') continue
    const slash = state.relPath.lastIndexOf('/')
    if (slash > 0) folders.push(state.relPath.slice(0, slash))
  }
  return folders
}

interface PlannedWrite {
  key: string
  table: VaultTableName
  id: VaultEntityId
  relPath: string
  content: string
  expectedMtimeMs?: number
  nextState: VaultEntryState
  /** 时间线用：实体标题、这次改到的键、写之前的原文（算上一版哈希）、是不是新建 */
  title: string
  changedKeys: string[]
  prevContent: string
  isNew: boolean
}

async function planTextWrite(
  table: VaultTableName,
  id: number,
  row: Record<string, unknown>,
  state: VaultEntryState | undefined,
  ctx: SerializeContext,
): Promise<PlannedWrite | null> {
  const session = getVaultSession()
  const kind = KIND_BY_TABLE[table]
  if (session === null || kind === null) return null

  const title = String(row.name ?? row.title ?? '')
  const isNew = state === undefined || state.relPath === ''

  let relPath = state?.relPath ?? ''
  if (isNew) {
    const hint =
      kind === 'character' && typeof row.countryId === 'number'
        ? ctx.nameOf('country', row.countryId)
        : undefined
    const folder = pickPreferredFolder(kind, foldersOfKind(session, kind), hint)
    relPath = allocateRelPath(kind, title, session.occupied, folder)
  }

  // 新文件必须写全字段（快照为 null），否则只会写出「变动过的键」
  const prevEntity = isNew ? null : (state?.entity ?? null)
  const prevFrontmatter = isNew ? {} : (state?.frontmatter ?? {})
  const prevBody = isNew ? '' : (state?.bodyMarkdown ?? '')

  const baseContent = state?.content ?? ''
  const updates = serializeEntity(
    kind,
    row,
    prevEntity,
    { entity: prevEntity, frontmatter: prevFrontmatter },
    ctx,
  )

  // 正文：判据是**文档**有没有变，不是正文文本有没有变。
  // 序列化器会规范化排版，拿文本比较等于「永远算变过」，会让没编辑过的笔记也被重写。
  const nowDocJson = JSON.stringify(documentOfEntity(kind, row) ?? null)
  const docChanged = isNew || nowDocJson !== (state?.bodyDoc ?? 'null')
  const body = docChanged
    ? serializeBody(
        kind,
        row,
        createLinkSerializer(
          (targetKind, targetId) => ctx.nameOf(targetKind, targetId),
          fileBaseOf,
        ),
      )
    : null
  const bodyChanged = body !== null && body.markdown !== prevBody

  if (!isNew && Object.keys(updates).length === 0 && !bodyChanged) return null

  let content = setFrontmatterKeys(baseContent, updates)
  if (bodyChanged && body !== null) content = setBody(content, body.markdown)
  if (!isNew && content === baseContent) return null

  const parsedContent = parseFrontmatter(content)
  const nextState: VaultEntryState = {
    table,
    id,
    kind,
    authority: state?.authority ?? 'compatibility-readonly',
    relPath,
    content,
    mtimeMs: state?.mtimeMs ?? 0,
    entity: row,
    frontmatter: mergeFrontmatter(prevFrontmatter, updates),
    frontmatterKeys: frontmatterKeys(content),
    frontmatterError: parsedContent.error,
    bodyMarkdown: bodyChanged && body !== null ? body.markdown : prevBody,
    bodyDoc: nowDocJson,
    trashed: state?.trashed ?? false,
  }

  return {
    key: entityKey(table, id),
    table,
    id,
    relPath,
    content,
    expectedMtimeMs: state !== undefined && state.mtimeMs > 0 ? state.mtimeMs : undefined,
    nextState,
    title,
    changedKeys: [...Object.keys(updates), ...(bodyChanged ? ['body'] : [])],
    prevContent: baseContent,
    isNew,
  }
}

function allocateUnifiedRelPath(
  title: string,
  occupied: ReadonlySet<string>,
  folder = 'entries',
): string {
  const dir = normalizeRelPath(folder)
  const base = sanitizeFileName(title)
  const build = (suffix: string): string => `${dir}/${base}${suffix}.md`
  let result = build('')
  let counter = 2
  while (occupied.has(result)) {
    result = build(` (${counter})`)
    counter += 1
  }
  return result
}

function unifiedFolder(session: NonNullable<ReturnType<typeof getVaultSession>>): string {
  for (const state of session.entries.values()) {
    if (state.table !== 'entries' || state.relPath === '' || state.trashed) continue
    const slash = state.relPath.lastIndexOf('/')
    if (slash > 0) return state.relPath.slice(0, slash)
  }
  return 'entries'
}

function unifiedLinkSerializer(node: TiptapNode): string | null {
  const raw = node.attrs?.raw
  if (typeof raw === 'string' && raw !== '') return `[[${raw}]]`
  const label = node.attrs?.label
  return typeof label === 'string' && label !== '' ? `[[${label}]]` : null
}

async function planUnifiedEntryWrite(
  id: string,
  row: EncyclopediaEntry,
  state: VaultEntryState | undefined,
): Promise<PlannedWrite | null> {
  const session = getVaultSession()
  if (session === null) return null
  if (row.id !== id || row.id.trim() === '' || row.encyclopediaDefinitionId.trim() === '') {
    throw new Error('Unified Vault entries require explicit stable definitionId and entryId')
  }
  if (state !== undefined && state.authority !== 'writable') {
    throw new Error(`Unified Vault entry ${id} is read-only because it lacks valid explicit authority metadata`)
  }
  const isNew = state === undefined || state.relPath === ''
  const relPath = isNew
    ? allocateUnifiedRelPath(row.title, session.occupied, unifiedFolder(session))
    : state.relPath
  const relations = (await db.entryRelations.where('sourceEntryId').equals(id).toArray()) as EntryRelation[]
  const entries = (await db.entries.toArray()) as EncyclopediaEntry[]
  const definitionByEntry = new Map(entries.map((entry) => [entry.id, entry.encyclopediaDefinitionId]))
  const snapshot: UnifiedEntrySnapshot | null = isNew ? null : {
    entry: state.entity as EncyclopediaEntry,
    relations: relationEnvelopesFromFrontmatter(state.frontmatter),
    frontmatter: state.frontmatter,
  }
  const authority = serializeUnifiedEntry(row, relations, (targetId) => definitionByEntry.get(targetId), snapshot)
  const metadata = serializeUnifiedEntryMetadata(row, snapshot)
  const updates = { ...metadata, ...authority.updates }
  const baseContent = state?.content ?? ''
  let content = setFrontmatterKeys(baseContent, updates)

  const previousBody = state?.bodyMarkdown ?? ''
  const docChanged = isNew || row.body !== (state?.bodyDoc ?? '')
  let nextBody = previousBody
  let bodyChanged = false
  if (docChanged) {
    let doc: unknown
    try {
      doc = JSON.parse(row.body)
    } catch (error) {
      throw new Error(`Unified Vault entry ${id} body is not serialized TipTap JSON: ${errorText(error)}`)
    }
    const serialized = tiptapToMarkdown(doc, { serializeLink: unifiedLinkSerializer })
    nextBody = serialized.markdown
    bodyChanged = isNew || nextBody !== previousBody
    if (bodyChanged) content = setBody(content, nextBody)
  }
  if (!isNew && content === baseContent) return null

  const parsedContent = parseFrontmatter(content)
  const nextState: VaultEntryState = {
    table: 'entries',
    id,
    kind: null,
    authority: 'writable',
    relPath,
    content,
    mtimeMs: state?.mtimeMs ?? 0,
    entity: row,
    frontmatter: mergeFrontmatter(state?.frontmatter ?? {}, updates),
    frontmatterKeys: frontmatterKeys(content),
    frontmatterError: parsedContent.error,
    bodyMarkdown: nextBody,
    bodyDoc: row.body,
    trashed: false,
  }
  return {
    key: entityKey('entries', id),
    table: 'entries',
    id,
    relPath,
    content,
    expectedMtimeMs: state !== undefined && state.mtimeMs > 0 ? state.mtimeMs : undefined,
    nextState,
    title: row.title,
    changedKeys: [...Object.keys(updates), ...(bodyChanged ? ['body'] : [])],
    prevContent: baseContent,
    isNew,
  }
}

function relationEnvelopesFromFrontmatter(frontmatter: Record<string, unknown>): VaultRelationEnvelope[] {
  const value = frontmatter['oc-studio-relations']
  if (typeof value !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed as VaultRelationEnvelope[] : []
  } catch {
    return []
  }
}

async function authorityMarkerContent(markerContent: string): Promise<string> {
  const parsedValue: unknown = JSON.parse(markerContent)
  if (parsedValue === null || typeof parsedValue !== 'object' || Array.isArray(parsedValue)) {
    throw new Error('oc-studio.json top level must be an object')
  }
  const parsed = parsedValue as Record<string, unknown>
  const [definitions, fieldDefinitions, relationDefinitions] = await Promise.all([
    db.encyclopediaDefinitions.toArray(),
    db.fieldDefinitions.toArray(),
    db.relationDefinitions.toArray(),
  ])
  const next = {
    ...parsed,
    [VAULT_AUTHORITY_MARKER_KEY]: {
      definitions: definitions as EncyclopediaDefinition[],
      fieldDefinitions: fieldDefinitions as FieldDefinition[],
      relationDefinitions: relationDefinitions as RelationDefinition[],
    },
  }
  return `${JSON.stringify(next, null, 2)}\n`
}

async function flushUnifiedMarker(report: VaultFlushReport): Promise<boolean> {
  const session = getVaultSession()
  if (session === null || session.marker === null) return false
  const marker = session.marker
  const content = await authorityMarkerContent(marker.content)
  if (content === marker.content) return true
  const [result] = await withTimeout(
    vaultFs.writeTexts(session.root, [{
      relPath: marker.relPath,
      content,
      expectedMtimeMs: marker.mtimeMs,
    }]),
    '写入统一 Vault schema',
  )
  if (result === undefined || !result.ok) {
    const message = result?.error ?? '写入失败'
    if (result?.conflict === true) {
      report.conflicts.push(marker.relPath)
    } else {
      report.errors.push({ relPath: marker.relPath, message })
    }
    return false
  }
  if (result.mtimeMs === null) {
    report.errors.push({ relPath: marker.relPath, message: '写入成功但没有返回修改时间' })
    return false
  }
  session.marker = { relPath: marker.relPath, content, mtimeMs: result.mtimeMs }
  report.written += 1
  return true
}

/** 把项目元信息写进标记文件（只在标记文件已存在时写，不替外来 vault 创建它） */
async function flushProjectMeta(
  row: Record<string, unknown>,
  report: VaultFlushReport,
): Promise<void> {
  const session = getVaultSession()
  if (session === null) return
  const marker = session.marker
  if (marker === null) return

  let parsed: Record<string, unknown> = {}
  try {
    const value: unknown = JSON.parse(marker.content)
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      parsed = value as Record<string, unknown>
    }
  } catch {
    report.errors.push({ relPath: marker.relPath, message: '标记文件不是合法 JSON，已跳过写入' })
    return
  }

  const project: Record<string, unknown> = {
    ...(typeof parsed.project === 'object' && parsed.project !== null ? parsed.project : {}),
    worldName: row.worldName,
    tagline: row.tagline,
    cover: row.coverUrl,
  }
  // 缺省值不必写：标记文件保持精简，旧数据读回时按默认铺满 / 居中处理
  if (row.coverFit !== undefined) project.coverFit = row.coverFit
  else delete project.coverFit
  if (typeof row.coverPositionY === 'number' && Number.isFinite(row.coverPositionY)) {
    project.coverPositionY = Math.min(100, Math.max(0, Math.round(row.coverPositionY)))
  } else delete project.coverPositionY
  const next = { ...parsed, app: 'oc-studio', schemaVersion: 1, project }
  // Project and unified schema share one marker; never write stale marker-owned authority arrays.
  if (parsed[VAULT_AUTHORITY_MARKER_KEY] !== undefined) {
    const unifiedContent = await authorityMarkerContent(JSON.stringify(next))
    const unifiedParsed = JSON.parse(unifiedContent) as Record<string, unknown>
    Object.assign(next, unifiedParsed)
  }
  const content = `${JSON.stringify(next, null, 2)}\n`
  if (content === marker.content) return

  const results = await withTimeout(
    vaultFs.writeTexts(session.root, [
      { relPath: marker.relPath, content, expectedMtimeMs: marker.mtimeMs },
    ]),
    '写入 oc-studio.json',
  )
  const result = results[0]
  if (result === undefined || !result.ok) {
    const message = result?.error ?? '写入失败'
    if (result?.conflict === true) report.conflicts.push(marker.relPath)
    else report.errors.push({ relPath: marker.relPath, message })
    return
  }
  if (result.mtimeMs === null) {
    report.errors.push({ relPath: marker.relPath, message: '写入成功但没有返回修改时间' })
    return
  }
  session.marker = {
    relPath: marker.relPath,
    content,
    mtimeMs: result.mtimeMs,
  }
  report.written += 1
}

/**
 * 标签改名后，把引用它的实体全部排进队列。
 * 下一次 flush 会用新名字重写它们的 frontmatter `tags` 数组 ——
 * 否则磁盘上会同时存在新旧两个标签名。
 */
async function enqueueTagReferences(tagId: number): Promise<void> {
  const tables: VaultTableName[] = ['characters', 'events', 'countries', 'worldEntries']
  for (const table of tables) {
    const rows = (await db.table(table).toArray()) as { id?: unknown; tags?: unknown }[]
    for (const row of rows) {
      if (!Array.isArray(row.tags) || !row.tags.includes(tagId)) continue
      if (typeof row.id === 'number') pending.set(entityKey(table, row.id), { table, id: row.id })
    }
  }
  notify()
}

/** 写 .ocstudio/tags.json（标签颜色/分类） */
async function flushTagMeta(report: VaultFlushReport): Promise<void> {
  const session = getVaultSession()
  if (session === null || !session.tagMeta.dirty) return

  const content = serializeTagMeta(session.tagMeta.entries)
  session.tagMeta.dirty = false
  if (content === session.tagMeta.content) return

  try {
    await withTimeout(vaultFs.mkdir(session.root, '.ocstudio'), '创建 .ocstudio')
  } catch {
    // 目录已存在
  }

  const results = await withTimeout(
    vaultFs.writeTexts(session.root, [{ relPath: session.tagMeta.relPath, content }]),
    '写入 tags.json',
  )
  const result = results[0]
  if (result !== undefined && !result.ok) {
    report.errors.push({ relPath: session.tagMeta.relPath, message: result.error ?? '写入失败' })
    session.tagMeta.dirty = true
    return
  }
  session.tagMeta.content = content
  report.written += 1
}

/**
 * 把队列里的脏实体写回磁盘。
 * 串行执行（flushing 门闩）：同一时刻只允许一轮，避免两次 flush 交叉写同一文件。
 */
export async function flushVaultWrites(): Promise<VaultFlushReport> {
  const report: VaultFlushReport = {
    written: 0,
    movedToTrash: 0,
    restored: 0,
    removed: 0,
    conflicts: [],
    errors: [],
  }

  const session = getVaultSession()
  if (session === null || flushing || pending.size === 0) return report

  flushing = true
  flushingSince = Date.now()
  notify()

  // 单条记录的序列化失败不能连坐整批：坏行留在队列里等「重试保存」，
  // 其余行照常落盘（旧备份缺字段时最容易走到这里，见 fields.writeString）
  let itemErrors = 0

  try {
    const batch = [...pending.values()]
    pending = new Map()
    const ctx = await buildSerializeContext()

    const texts: VaultWriteEntry[] = []
    const planned: PlannedWrite[] = []
    const moves: { key: string; item: PendingWrite; from: string; to: string; kind: 'trash' | 'restore'; title: string; state: VaultEntryState; row: Record<string, unknown> }[] = []
    const removals: { key: string; item: PendingWrite; relPath: string; title: string; state: VaultEntryState }[] = []
    let unifiedMarkerDirty = false
    /** 时间线：本轮真正写成功的改动 */
    const journalDrafts: JournalDraft[] = []

    for (const item of batch) {
      const kind = KIND_BY_TABLE[item.table]
      const key = entityKey(item.table, item.id)
      const state = session.entries.get(key)
      const row = await readRow(item.table, item.id)

      // 项目元信息是单例特例；其他 null-kind 表是统一 authority，不能误写 marker.project。
      if (item.table === 'meta') {
        if (row !== undefined) {
          try {
            await flushProjectMeta(row, report)
          } catch (err) {
            itemErrors += 1
            report.errors.push({ relPath: '', message: errorText(err) })
            pending.set(key, item)
          }
        }
        continue
      }
      if (kind === null && item.table !== 'entries') {
        unifiedMarkerDirty = true
        continue
      }

      // 标签：名字写在各实体的 frontmatter 里，颜色/分类是 app 侧元数据。
      // 没有独立文件的标签**不建文件**（一个 187 标签的 vault 会撒出 187 个碎文件），
      // 元数据统一进 .ocstudio/tags.json。
      if (kind === 'tag' && (state === undefined || state.relPath === '')) {
        const before = state === undefined ? null : String((state.entity as Tag).name ?? '')
        if (row === undefined) {
          if (before !== null) session.tagMeta.entries.delete(before)
          session.tagMeta.dirty = true
          session.entries.delete(key)
          continue
        }
        const nextName = String(row.name ?? '')
        if (before !== null && before !== nextName && nextName !== '') {
          session.tagMeta.entries.delete(before)
          // 标签改名要改写**所有引用它的实体**的 frontmatter，否则磁盘上会同时出现新旧两个名字
          const tagId = item.id
          if (typeof tagId !== 'number') throw new Error('Legacy tag ids must be numeric')
          await enqueueTagReferences(tagId)
        }
        if (nextName !== '') {
          session.tagMeta.entries.set(nextName, {
            color: String(row.color ?? ''),
            category: String(row.category ?? ''),
          })
        }
        session.tagMeta.dirty = true
        continue
      }

      // 行没了 = 被彻底删除（或整表被换掉）。只回收站里的文件才真删。
      if (row === undefined) {
        if (state === undefined) continue
        if (state.trashed) {
          removals.push({ key, item, relPath: state.relPath, title: titleOfRow(state.table, state.entity), state })
        } else if (state.relPath !== '') {
          moves.push({ key, item, from: state.relPath, to: trashRelPath(state.relPath), kind: 'trash', title: titleOfRow(state.table, state.entity), state, row: state.entity as Record<string, unknown> })
        }
        continue
      }

      const nowTrashed = row.deleted === true
      const wasTrashed = state?.trashed === true

      if (nowTrashed && !wasTrashed && state !== undefined && state.relPath !== '') {
        const target = trashRelPath(state.relPath)
        moves.push({ key, item, from: state.relPath, to: target, kind: 'trash', title: titleOfRow(state.table, row), state, row })
        continue
      }

      if (!nowTrashed && wasTrashed && state !== undefined) {
        const restored = originalRelPathFromTrash(state.relPath)
        if (restored !== null) {
          moves.push({ key, item, from: state.relPath, to: restored, kind: 'restore', title: titleOfRow(state.table, row), state, row })
          continue
        }
      }

      if (nowTrashed) {
        // 仍在回收站：只更新内存基准，不去改回收站里的文件
        if (state !== undefined) state.entity = row
        continue
      }

      let write: PlannedWrite | null = null
      try {
        if (item.table === 'entries') {
          if (typeof item.id !== 'string') throw new Error('Unified Vault entry ids must be strings')
          write = await planUnifiedEntryWrite(item.id, row as unknown as EncyclopediaEntry, state)
        } else {
          if (typeof item.id !== 'number') throw new Error(`Legacy Vault table ${item.table} requires numeric ids`)
          write = await planTextWrite(item.table, item.id, row, state, ctx)
        }
      } catch (err) {
        itemErrors += 1
        report.errors.push({
          relPath: state?.relPath ?? '',
          message: errorText(err),
        })
        if (item.table === 'entries') await rollbackUnified(item)
        else pending.set(key, item)
        continue
      }
      if (write === null) continue
      texts.push({
        relPath: write.relPath,
        content: write.content,
        expectedMtimeMs: write.expectedMtimeMs,
      })
      planned.push(write)
    }

    // 移动与删除先做：它们会改变后续路径占用
    for (const move of moves) {
      try {
        await withTimeout(vaultFs.move(session.root, move.from, move.to), `移动 ${move.from}`)
        if (move.kind === 'trash') report.movedToTrash += 1
        else report.restored += 1
        session.byPath.delete(move.from)
        session.byPath.set(move.to, move.key)
        session.occupied.delete(move.from)
        session.occupied.add(move.to)
        move.state.relPath = move.to
        move.state.trashed = move.kind === 'trash'
        move.state.entity = move.row
        session.entries.set(move.key, move.state)
        // 历史永远记「规范路径」：进回收站也记原标题，否则还原之后这段就查不到了
        journalDrafts.push({
          kind: move.kind === 'trash' ? 'trash' : 'restore',
          relPath: move.kind === 'trash' ? move.from : move.to,
          title: move.title,
          keys: [],
          // 移动没有新内容，用「标题 + 时间」占位，让哈希仍能区分不同条目
          content: `${move.to}@${Date.now()}`,
          prevContent: '',
        })
      } catch (err) {
        report.errors.push({ relPath: move.from, message: err instanceof Error ? err.message : String(err) })
        if (move.item.table === 'entries') await rollbackUnified(move.item)
        else pending.set(move.key, move.item)
      }
    }

    for (const removal of removals) {
      try {
        await withTimeout(vaultFs.remove(session.root, removal.relPath), `删除 ${removal.relPath}`)
        report.removed += 1
        session.entries.delete(removal.key)
        session.byPath.delete(removal.relPath)
        session.occupied.delete(removal.relPath)
        journalDrafts.push({
          kind: 'remove',
          relPath: originalRelPathFromTrash(removal.relPath) ?? removal.relPath,
          title: removal.title,
          keys: [],
          content: `${removal.relPath}@${Date.now()}`,
          prevContent: '',
        })
      } catch (err) {
        report.errors.push({ relPath: removal.relPath, message: err instanceof Error ? err.message : String(err) })
        if (removal.item.table === 'entries') await rollbackUnified(removal.item)
        else pending.set(removal.key, removal.item)
      }
    }

    if (texts.length > 0) {
      const results = await withTimeout(vaultFs.writeTexts(session.root, texts), '写入笔记')
      for (let index = 0; index < planned.length; index += 1) {
        const result = results[index]
        const write = planned[index]
        if (write === undefined) continue
        const source = batch.find((item) => item.table === write.table && item.id === write.id)
        if (result === undefined) {
          itemErrors += 1
          report.errors.push({ relPath: write.relPath, message: '写入未返回结果' })
          if (source !== undefined && write.table === 'entries') await rollbackUnified(source)
          else pending.set(write.key, { table: write.table, id: write.id })
          continue
        }
        if (result.ok) {
          report.written += 1
          write.nextState.mtimeMs = result.mtimeMs ?? 0
          session.entries.set(write.key, write.nextState)
          session.byPath.set(write.relPath, write.key)
          session.occupied.add(write.relPath)
          journalDrafts.push({
            kind: write.isNew ? 'create' : 'update',
            relPath: write.relPath,
            title: write.title,
            keys: write.changedKeys,
            content: write.content,
            prevContent: write.prevContent,
          })
          continue
        }
        if (result.conflict) {
          // Disk won optimistic concurrency; unified cache yields back to the pre-mutation snapshot.
          report.conflicts.push(result.relPath)
          if (source !== undefined && write.table === 'entries') await rollbackUnified(source)
          else pending.set(write.key, { table: write.table, id: write.id })
          continue
        }
        report.errors.push({ relPath: result.relPath, message: result.error ?? '写入失败' })
        if (source !== undefined && write.table === 'entries') await rollbackUnified(source)
        else pending.set(write.key, { table: write.table, id: write.id })
      }
    }

    if (unifiedMarkerDirty) {
      try {
        const ok = await flushUnifiedMarker(report)
        if (!ok) {
          itemErrors += 1
          for (const item of batch) {
            if (item.table === 'encyclopediaDefinitions' || item.table === 'fieldDefinitions' || item.table === 'relationDefinitions') {
              await rollbackUnified(item)
            }
          }
        }
      } catch (err) {
        itemErrors += 1
        report.errors.push({ relPath: session.marker?.relPath ?? '', message: errorText(err) })
        for (const item of batch) {
          if (item.table === 'encyclopediaDefinitions' || item.table === 'fieldDefinitions' || item.table === 'relationDefinitions') {
            await rollbackUnified(item)
          }
        }
      }
    }

    await withTimeout(flushTagMeta(report), '写入 tags.json')

    // 时间线：只追加。**绝不能拖住保存** —— 即便 IPC 不返回也只等 20 秒就放弃（见 journal.ts）
    try {
      await withTimeout(appendJournal(journalDrafts), '写入时间线')
    } catch (err) {
      console.warn('[vault] 时间线写入超时，已跳过:', err)
    }

    lastFlushedAt = Date.now()
    lastError =
      report.errors.length > 0
        ? report.errors[0].message
        : report.conflicts.length > 0
          ? `${report.conflicts.length} 个文件在磁盘上被外部修改，已跳过未覆盖`
          : null
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err)
    report.errors.push({ relPath: '', message: lastError })
  } finally {
    flushing = false
    flushingSince = 0
    notify()
    // 本轮产生的后续工作（标签改名带来的引用改写、冲突重排）不能就此搁置。
    // 但已经确定「写不了」的行不自动重试 —— 否则每 350ms 撞一次同一个错。
    if (pending.size > 0 && flushTimer === null && itemErrors === 0) scheduleFlush()
  }

  return report
}

/** 切 vault / 关窗之前调用：把队列排干 */
export async function drainVaultWrites(): Promise<VaultFlushReport> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  return flushVaultWrites()
}

/** 会话结束时清空队列状态 */
export function resetVaultWriteState(): void {
  pending = new Map()
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  lastError = null
  lastFlushedAt = null
  notify()
}

/** 供冲突处理用：放弃本地版本，改为采纳磁盘版本 */
export function discardConflict(relPath: string): void {
  const session = getVaultSession()
  if (session === null) return
  const key = session.byPath.get(normalizeRelPath(relPath))
  if (key === undefined) return
  session.entries.delete(key)
  pending.delete(key)
  notify()
}
