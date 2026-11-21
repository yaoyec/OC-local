import { db } from '@/lib/db'
import { getCategories } from '@/lib/fields'
import { buildUnifiedPlan, commitUnifiedPlan } from '@/lib/encyclopedia/migrate'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import { vaultFs } from './vault-fs'
import { MARKER_REL_PATH } from './vault-marker'
import { VAULT_AUTHORITY_MARKER_KEY } from './types'
import { withVaultSuppressedAsync } from './vault-persist'
import { entityKey, getVaultSession } from './vault-session'
import type { VaultEntryState } from './vault-session'
import type { VaultScanResult } from './types'

export interface VaultInitializationPlan {
  /** 有笔记、但还没有统一图鉴结构 */
  needsInitialization: boolean
  /** 待转换的旧实体数量 */
  legacyCount: number
}

export interface VaultInitializationResult {
  definitions: number
  entries: number
  entryRelations: number
  /** 条目写到 marker 的数量（= 能对应到笔记文件的条目数） */
  persisted: number
}

interface MarkerEntryPayload {
  file: string
  id: string
  definitionId: string
  /** 归属来源：值在每次扫描时按旧字段映射从笔记 frontmatter 现算，marker 不存快照 */
  source: { table: 'characters' | 'events' | 'countries' | 'worldEntries'; id: number }
}

/**
 * 是否需要在打开后询问「初始化图鉴结构」。
 *
 * 判据：库里已有统一分类 → 不需要；只有旧实体、没有分类 → 需要。
 */
export async function planVaultInitialization(
  scan: VaultScanResult | null,
): Promise<VaultInitializationPlan> {
  const definitions = await db.encyclopediaDefinitions.count()
  const legacyCount = scan === null
    ? 0
    : scan.dataset.characters.length
      + scan.dataset.countries.length
      + scan.dataset.events.length
      + scan.dataset.worldEntries.length
  return {
    needsInitialization: definitions === 0 && legacyCount > 0,
    legacyCount,
  }
}

function legacyStateKey(table: string, id: string | number): string {
  return `${table}:${id}`
}

function readProject(session: ReturnType<typeof getVaultSession>): {
  worldName: string
  tagline: string
  cover: string
} {
  const raw = session?.marker?.content
  if (raw !== undefined) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const project = (parsed as Record<string, unknown>).project
        if (project !== null && typeof project === 'object' && !Array.isArray(project)) {
          const record = project as Record<string, unknown>
          return {
            worldName: typeof record.worldName === 'string' ? record.worldName : '',
            tagline: typeof record.tagline === 'string' ? record.tagline : '',
            cover: typeof record.cover === 'string' ? record.cover : '',
          }
        }
      }
    } catch {
      // 标记文件损坏：初始化会覆盖它，项目信息回落到空值
    }
  }
  return { worldName: '', tagline: '', cover: '' }
}

/**
 * 把已扫描到的旧实体转成统一模型，**不改写任何笔记**。
 *
 * 输入是扫描结果（内存），不经过 legacy 四表 —— 那四张表已经退役。
 * 结构（分类 / 字段 / 关系定义）与「这篇属于哪个条目」一起写进 `oc-studio.json`：
 * - 结构走 marker 的 `encyclopedia`（与既有权威数据同一条路径）；
 * - 条目清单走 `encyclopedia.entries`，绑定 `file` 相对路径，重启后按路径认回笔记。
 * 笔记正文与 frontmatter 一个字节都不动；只有用户真正编辑某条时，落盘才会写回那个文件。
 */
export async function initializeVaultUnified(
  scan: VaultScanResult,
): Promise<VaultInitializationResult> {
  const session = getVaultSession()
  if (session === null) throw new Error('笔记库尚未装载，无法初始化')

  // 先把旧实体在磁盘上的位置记下来（统一条目要复用这些路径）
  const legacyByKey = new Map<string, VaultEntryState>()
  for (const state of session.entries.values()) {
    if (state.kind === null) continue
    legacyByKey.set(legacyStateKey(state.table, state.id), state)
  }

  const plan = buildUnifiedPlan({
    characters: scan.dataset.characters.map((row) => row.entity),
    events: scan.dataset.events.map((row) => row.entity),
    countries: scan.dataset.countries.map((row) => row.entity),
    worldEntries: scan.dataset.worldEntries.map((row) => row.entity),
  }, getCategories())

  let entries: EncyclopediaEntry[] = []
  let definitions: EncyclopediaDefinition[] = []
  let fieldDefinitions: FieldDefinition[] = []
  let relationDefinitions: RelationDefinition[] = []
  let entryRelations = 0

  await withVaultSuppressedAsync(async () => {
    await commitUnifiedPlan(plan)
    ;[entries, definitions, fieldDefinitions, relationDefinitions] = await Promise.all([
      db.entries.toArray(),
      db.encyclopediaDefinitions.toArray(),
      db.fieldDefinitions.toArray(),
      db.relationDefinitions.toArray(),
    ])
    entryRelations = await db.entryRelations.count()
  })

  const markerEntries: MarkerEntryPayload[] = []
  const unifiedStates: Array<{ key: string; relPath: string; state: VaultEntryState; entry: EncyclopediaEntry }> = []
  for (const entry of entries) {
    const provenance = entry.legacy
    if (provenance === undefined) continue
    const legacy = legacyByKey.get(legacyStateKey(provenance.table, provenance.id))
    if (legacy === undefined) continue
    markerEntries.push({
      file: legacy.relPath,
      id: entry.id,
      definitionId: entry.encyclopediaDefinitionId,
      source: { table: provenance.table, id: provenance.id },
    })
    unifiedStates.push({
      key: entityKey('entries', entry.id),
      relPath: legacy.relPath,
      entry,
      state: {
        ...legacy,
        table: 'entries',
        id: entry.id,
        kind: null,
        authority: 'writable',
        entity: entry,
        bodyDoc: entry.body,
      },
    })
  }

  const project = readProject(session)
  const markerPayload = {
    app: 'oc-studio',
    schemaVersion: 1,
    project,
    [VAULT_AUTHORITY_MARKER_KEY]: {
      definitions,
      fieldDefinitions,
      relationDefinitions,
      entries: markerEntries,
    },
  }
  const content = `${JSON.stringify(markerPayload, null, 2)}\n`
  const [result] = await vaultFs.writeTexts(session.root, [{
    relPath: MARKER_REL_PATH,
    content,
    ...(session.marker === null ? {} : { expectedMtimeMs: session.marker.mtimeMs }),
  }])
  if (result === undefined || !result.ok) {
    throw new Error(result?.conflict === true ? 'oc-studio.json 已被外部修改，请重新载入后再试' : (result?.error ?? '写入 oc-studio.json 失败'))
  }
  session.marker = {
    relPath: MARKER_REL_PATH,
    content,
    mtimeMs: result.mtimeMs ?? Date.now(),
  }

  // 会话切换到统一条目：旧实体状态移除，新条目复用原笔记路径
  for (const key of [...session.entries.keys()]) {
    const state = session.entries.get(key)
    if (state !== undefined && state.kind !== null) session.entries.delete(key)
  }
  for (const item of unifiedStates) {
    session.entries.set(item.key, item.state)
    session.byPath.set(item.relPath, item.key)
  }

  return {
    definitions: definitions.length,
    entries: entries.length,
    entryRelations,
    persisted: markerEntries.length,
  }
}
