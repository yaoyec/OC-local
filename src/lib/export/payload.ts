import { db } from '@/lib/db'
import { encryptBackupVerified } from './encrypt'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import type { FieldConfig } from '@/lib/fields/types'
import type {
  Character,
  Country,
  Event,
  Period,
  ProjectMeta,
  Tag,
  WorldEntry,
} from '@/types'
import { orderEncyclopediaRows } from './encyclopedia'
import { downloadJson } from './download'
import { resolveImageUrl } from '../image-service'
import {
  collectEncyclopediaEntryImageRefs,
  collectProjectMetaImageRefs,
  inlineEncyclopediaEntryImageRefs,
  inlineProjectMetaImageRefs,
} from '../image-refs'

export interface LegacyExportData {
  characters: Character[]
  events: Event[]
  countries: Country[]
  worldEntries: WorldEntry[]
  tags: Tag[]
  periods: Period[]
  meta: ProjectMeta[]
  /** Legacy editor field configuration and custom-category definitions. */
  fields: FieldConfig
}

/**
 * `.ocbak` v3 keeps a single source of truth: the unified encyclopedia tables plus the project
 * metadata that still lives outside them (tags / periods / meta).
 *
 * v1/v2 also serialized the legacy typed tables. Those rows are migration input only and are stale
 * by definition once the unified model owns the data, so keeping them in backups would duplicate
 * every record and let an importer resurrect deleted content.
 */
export interface ExportPayloadV3 {
  version: 3
  exportedAt: string
  tags: Tag[]
  periods: Period[]
  meta: ProjectMeta[]
  encyclopediaDefinitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: EncyclopediaEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

export type ExportPayload = ExportPayloadV3

export async function exportAllData(): Promise<ExportPayloadV3> {
  const [
    tags,
    periods,
    meta,
    encyclopediaDefinitions,
    fieldDefinitions,
    entries,
    relationDefinitions,
    entryRelations,
  ] = await Promise.all([
    db.tags.toArray(),
    db.periods.filter((row) => !row.deleted).toArray(),
    db.meta.toArray(),
    db.encyclopediaDefinitions.toArray(),
    db.fieldDefinitions.toArray(),
    db.entries.toArray(),
    db.relationDefinitions.toArray(),
    db.entryRelations.toArray(),
  ])
  const orderedEncyclopedia = orderEncyclopediaRows({
    definitions: encyclopediaDefinitions,
    fieldDefinitions,
    entries,
    relationDefinitions,
    entryRelations,
  })

  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    tags,
    periods,
    meta,
    encyclopediaDefinitions: orderedEncyclopedia.definitions,
    fieldDefinitions: orderedEncyclopedia.fieldDefinitions,
    entries: orderedEncyclopedia.entries,
    relationDefinitions: orderedEncyclopedia.relationDefinitions,
    entryRelations: orderedEncyclopedia.entryRelations,
  }
}

function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export async function urlToDataUri(url: string): Promise<string | null> {
  if (!url || url.startsWith('data:')) return null
  try {
    const resolved = resolveImageUrl(url, 'avatar')
    const resp = await fetch(resolved)
    if (!resp.ok) return null
    const blob = await resp.blob()
    return await blobToDataUri(blob)
  } catch {
    return null
  }
}

/** 完整备份：导出 v3 数据 + 将 meta/entries 的全部图片内联为 data URI。 */
export async function exportFullBackup(): Promise<ExportPayloadV3> {
  const payload = await exportAllData()
  const urls = new Set<string>()
  for (const entry of payload.entries) {
    for (const ref of collectEncyclopediaEntryImageRefs(entry)) urls.add(ref.url)
  }
  for (const project of payload.meta) {
    for (const ref of collectProjectMetaImageRefs(project)) urls.add(ref.url)
  }

  const map = new Map<string, string>()
  for (const url of urls) {
    if (url.startsWith('data:')) continue
    const dataUri = await urlToDataUri(url)
    if (dataUri !== null) map.set(url, dataUri)
  }

  payload.meta = payload.meta.map((row) => inlineProjectMetaImageRefs(row, map))
  payload.entries = payload.entries.map((entry) => inlineEncyclopediaEntryImageRefs(entry, map))
  return payload
}

/** `passphrase` 非空时导出 AES-256-GCM 加密备份（写入前会自检一次解密）。 */
export async function downloadFullBackup(passphrase?: string, hint?: string): Promise<string> {
  const payload = await exportFullBackup()
  const date = new Date().toISOString().slice(0, 10)
  const file = passphrase === undefined || passphrase === ''
    ? payload
    : await encryptBackupVerified(payload, passphrase, hint)
  return downloadJson(file, `oc-full-backup-${date}.ocbak`)
}
