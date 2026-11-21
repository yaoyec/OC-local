import { useSyncExternalStore } from 'react'
import { db } from '@/lib/db'
import { isVaultSupported, vaultFs } from '@/lib/vault/vault-fs'
import { getVaultSession } from '@/lib/vault/vault-session'
import { defaultFieldConfig, defaultFields } from './defaults'
import {
  CATEGORY_PREFIX,
  CUSTOM_FIELD_PREFIX,
  FIELD_KINDS,
  type CustomCategory,
  type FieldConfig,
  type FieldDef,
  type FieldKind,
} from './types'

// ── 字段配置的读写 ───────────────────────────────────────────────────────
// 有文件夹：`.ocstudio/fields.json`（跟文件夹走 —— 修真库和校园库各配一套）
// 内置数据库模式：`meta` 表那条单例记录（一个库只有一条，天然是「全局」）
//
// 读失败一律回落默认配置：配置文件坏了不能让编辑器打不开 ——
// 字段表坏了最坏情况只是「全部字段又冒出来」，不会丢数据。

export const FIELDS_REL_PATH = '.ocstudio/fields.json'
/** v2：新增自定义分类（categories）。v1 老配置照常读，categories 落空 */
const FIELDS_VERSION = 2

let snapshot: FieldConfig = defaultFieldConfig()
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

/** 分类字段全部是自建字段：缺少稳定 id 的坏条目直接丢弃；key 仍可确定性回落到 label */
function normalizeCategoryFields(raw: unknown): FieldDef[] {
  if (!Array.isArray(raw)) return []
  const out: FieldDef[] = []
  const seenIds = new Set<string>()
  const seenKeys = new Set<string>()
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const label = typeof record.label === 'string' ? record.label.trim() : ''
    const key = typeof record.key === 'string' ? record.key.trim() : ''
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (id === '' || seenIds.has(id)) continue
    const finalKey = key !== '' ? key : label
    if (finalKey === '' || seenKeys.has(finalKey)) continue
    seenIds.add(id)
    seenKeys.add(finalKey)
    out.push({ id, label: label !== '' ? label : finalKey, type: 'text', key: finalKey })
  }
  return out
}

/** 分类配置清洗：坏条目丢弃；老配置没有 categories 时返回空数组 */
function normalizeCategories(raw: unknown): CustomCategory[] {
  if (!Array.isArray(raw)) return []
  const out: CustomCategory[] = []
  const seen = new Set<string>()
  let nextOrder = 0
  for (const item of raw) {
    if (item === null || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (id === '' || seen.has(id)) continue
    seen.add(id)
    const name =
      typeof record.name === 'string' && record.name.trim() !== '' ? record.name.trim() : '未命名分类'
    const icon = typeof record.icon === 'string' && record.icon.trim() !== '' ? record.icon.trim() : 'Box'
    const order =
      typeof record.order === 'number' && Number.isFinite(record.order) ? record.order : nextOrder
    nextOrder = Math.max(nextOrder, order + 1)
    out.push({ id, name, icon, order, fields: normalizeCategoryFields(record.fields) })
  }
  return out.sort((a, b) => a.order - b.order)
}

/** 把任意来源的数据收成合法配置：纯函数；坏条目丢弃、内置字段补回默认 label/type */
export function normalizeFieldConfig(raw: unknown): FieldConfig {
  const config = defaultFieldConfig()
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return config

  const source = raw as Record<string, unknown>
  for (const kind of FIELD_KINDS) {
    const list = source[kind]
    if (!Array.isArray(list)) continue

    const builtins = new Map(defaultFields(kind).map((field) => [field.id, field]))
    const out: FieldDef[] = []
    const seen = new Set<string>()

    for (const item of list) {
      if (item === null || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const id = typeof record.id === 'string' ? record.id.trim() : ''
      if (id === '' || seen.has(id)) continue
      seen.add(id)

      const builtin = builtins.get(id)
      const fallbackLabel = builtin?.label ?? (typeof record.key === 'string' ? record.key : id)
      const label =
        typeof record.label === 'string' && record.label.trim() !== '' ? record.label.trim() : fallbackLabel
      const field: FieldDef = { id, label, type: builtin?.type ?? 'text' }
      if (builtin === undefined) {
        const key = typeof record.key === 'string' && record.key.trim() !== '' ? record.key.trim() : id
        field.key = key
      }
      out.push(field)
    }
    // 允许空数组（= 这一类字段全被删光），只有「不是数组」才回落默认
    config[kind] = out
  }
  config.categories = normalizeCategories(source.categories)
  return config
}

/** 字段表 → `.ocstudio/fields.json` 的原文（迁移时也要用它，所以导出） */
export function serializeFieldConfig(config: FieldConfig): string {
  const payload: Record<string, unknown> = { version: FIELDS_VERSION }
  for (const kind of FIELD_KINDS) {
    payload[kind] = config[kind].map((field) =>
      field.key === undefined
        ? { id: field.id, label: field.label }
        : { id: field.id, label: field.label, key: field.key },
    )
  }
  payload.categories = config.categories.map((category) => ({
    id: category.id,
    name: category.name,
    icon: category.icon,
    order: category.order,
    fields: category.fields.map((field) => ({
      id: field.id,
      label: field.label,
      key: field.key ?? field.label,
    })),
  }))
  return `${JSON.stringify(payload, null, 2)}\n`
}

export interface VaultFieldConfigReader {
  exists: (root: string, relPath: string) => Promise<boolean>
  readBytes: (root: string, relPath: string) => Promise<number[]>
}

/** 只读指定 Vault 根目录里的字段配置；缺失/损坏都回落默认，绝不建目录或写文件 */
export async function readVaultFieldConfig(
  root: string,
  reader: VaultFieldConfigReader = vaultFs,
): Promise<FieldConfig> {
  try {
    if (!(await reader.exists(root, FIELDS_REL_PATH))) {
      return defaultFieldConfig()
    }
    const bytes = await reader.readBytes(root, FIELDS_REL_PATH)
    const raw = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)))
    return normalizeFieldConfig(raw)
  } catch {
    return defaultFieldConfig()
  }
}

/** 只读浏览器 Mock 的字段配置（meta）；不创建/更新任何行 */
export async function readBrowserFieldConfig(): Promise<FieldConfig> {
  try {
    const row = await db.meta.get(1)
    return row?.fields === undefined ? defaultFieldConfig() : normalizeFieldConfig(row.fields)
  } catch {
    return defaultFieldConfig()
  }
}

/** 只安装内存快照并通知订阅者；没有任何文件系统或 Dexie I/O */
export function installFieldConfig(config: FieldConfig): void {
  snapshot = config
  emit()
}

/**
 * 兼容旧调用：有显式 root 时从该根目录只读；否则沿用当前会话，浏览器 Mock 读 meta。
 * 新的 Vault 装载路径应传 root，避免依赖尚未建立或属于上一库的全局 session。
 */
export async function loadFieldConfig(root?: string): Promise<void> {
  const selectedRoot = root ?? getVaultSession()?.root ?? null
  const config = selectedRoot !== null && isVaultSupported()
    ? await readVaultFieldConfig(selectedRoot)
    : await readBrowserFieldConfig()
  installFieldConfig(config)
}

/** 从外部数据（`.ocbak` 里的 `data.fields`）恢复配置：清洗后落盘 */
export async function loadFieldConfigFromRaw(raw: unknown): Promise<void> {
  await saveFieldConfig(normalizeFieldConfig(raw))
}

/** 写配置：先更新内存（界面立刻生效），再落盘；落盘失败抛出给调用方提示 */
export async function saveFieldConfig(next: FieldConfig): Promise<void> {
  snapshot = next
  emit()

  const session = getVaultSession()
  if (session !== null && isVaultSupported()) {
    try {
      await vaultFs.mkdir(session.root, '.ocstudio')
    } catch {
      // 目录已存在时可能抛错，忽略；写文件时还会再报一次
    }
    const results = await vaultFs.writeTexts(session.root, [
      { relPath: FIELDS_REL_PATH, content: serializeFieldConfig(next) },
    ])
    const failed = results.find((result) => !result.ok)
    if (failed !== undefined) throw new Error(failed.error ?? '写入字段配置失败')
    return
  }

  const row = await db.meta.get(1)
  if (row === undefined) {
    await db.meta.put({
      id: 1,
      worldName: '',
      tagline: '',
      coverUrl: '',
      updatedAt: Date.now(),
      fields: next as unknown as Record<string, unknown>,
    })
    return
  }
  await db.meta.update(1, { fields: next as unknown as Record<string, unknown> })
}

export function getFieldConfig(): FieldConfig {
  return snapshot
}

export function subscribeFieldConfig(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 订阅字段表；改了配置的界面会立刻重渲染 */
export function useFieldConfig(): FieldConfig {
  return useSyncExternalStore(subscribeFieldConfig, getFieldConfig, getFieldConfig)
}

/** 某类实体当前的字段表（已可见的那部分） */
export function useFields(kind: FieldKind): FieldDef[] {
  return useFieldConfig()[kind]
}

/** 整体替换某类实体的字段表（增删改序都走它） */
export async function replaceFields(kind: FieldKind, fields: FieldDef[]): Promise<void> {
  await saveFieldConfig({ ...snapshot, [kind]: fields })
}

// ── 自定义分类 ──────────────────────────────────────────────────────────

/** 订阅自定义分类；设置页与侧边栏共用这一份快照 */
export function useCategories(): CustomCategory[] {
  return useFieldConfig().categories
}

export function getCategories(): CustomCategory[] {
  return snapshot.categories
}

/** 整体替换分类列表（新建 / 改名 / 删字段 / 排序都走它） */
export async function replaceCategories(categories: CustomCategory[]): Promise<void> {
  await saveFieldConfig({ ...snapshot, categories })
}

export function newCustomFieldId(): string {
  return `${CUSTOM_FIELD_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function newCategoryId(): string {
  return `${CATEGORY_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
