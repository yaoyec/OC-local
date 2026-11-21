import { db } from '@/lib/db'
import { exportFullBackup } from '@/lib/export'
import { getFieldConfig } from '@/lib/fields/store'
import type { Character, Country, Event, WorldEntry } from '@/types'
import { vaultFs } from './vault-fs'
import { MARKER_REL_PATH } from './vault-marker'
import { getVaultSession, type VaultSession } from './vault-session'
import {
  buildStableIdUpgradePlan,
  executeStableIdUpgrade,
  stableIdUpgradeBackupBytes,
  stableIdUpgradeBackupPath,
  STABLE_ID_UPGRADE_TABLES,
  type StableIdUpgradeExecutionResult,
  type StableIdUpgradeExistingRows,
  type StableIdUpgradePlan,
  type StableIdUpgradeSource,
} from './stable-id-upgrade'

export interface StableIdUpgradePreview {
  plan: StableIdUpgradePlan
  markerContent: string | null
  markerMtimeMs?: number
  /** Exact root/session/config/source/row identity that confirmation authorizes. */
  identity: string
}

function activeSession(): VaultSession {
  const session = getVaultSession()
  if (session === null) throw new Error('没有已载入的笔记库')
  return session
}

function isSourceEntity(
  table: StableIdUpgradeSource['table'],
  entity: unknown,
): entity is Character | Event | Country | WorldEntry {
  if (entity === null || typeof entity !== 'object') return false
  const id = (entity as { id?: unknown }).id
  if (typeof id !== 'number') return false
  return STABLE_ID_UPGRADE_TABLES.includes(table)
}

async function existingRows(): Promise<StableIdUpgradeExistingRows> {
  const [definitions, fieldDefinitions, entries, relationDefinitions, entryRelations] = await Promise.all([
    db.encyclopediaDefinitions.toArray(),
    db.fieldDefinitions.toArray(),
    db.entries.toArray(),
    db.relationDefinitions.toArray(),
    db.entryRelations.toArray(),
  ])
  // Sort by primary key so the preview identity never depends on Dexie iteration order.
  const byId = <T extends { id: string }>(rows: T[]): T[] =>
    [...rows].sort((left, right) => left.id.localeCompare(right.id))
  return {
    definitions: byId(definitions),
    fieldDefinitions: byId(fieldDefinitions),
    entries: byId(entries),
    relationDefinitions: byId(relationDefinitions),
    entryRelations: byId(entryRelations),
  }
}

function canonicalSnapshot(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalSnapshot).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalSnapshot(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function previewIdentity(input: {
  root: string
  markerContent: string | null
  markerMtimeMs: number | null
  fields: ReturnType<typeof getFieldConfig>
  sources: readonly StableIdUpgradeSource[]
  existing: StableIdUpgradeExistingRows
}): string {
  return canonicalSnapshot(input)
}

/** Derives a preview from the current loaded session and Dexie cache; performs zero writes. */
export async function previewStableIdUpgrade(now = Date.now()): Promise<StableIdUpgradePreview> {
  const session = activeSession()
  const sources: StableIdUpgradeSource[] = []
  for (const state of session.entries.values()) {
    if (state.authority !== 'compatibility-readonly') continue
    if (typeof state.id !== 'number') continue
    if (!STABLE_ID_UPGRADE_TABLES.includes(state.table as StableIdUpgradeSource['table'])) continue
    const table = state.table as StableIdUpgradeSource['table']
    if (!isSourceEntity(table, state.entity)) continue
    sources.push({
      table,
      id: state.id,
      relPath: state.relPath,
      content: state.content,
      mtimeMs: state.mtimeMs,
      frontmatter: state.frontmatter,
      frontmatterKeys: state.frontmatterKeys,
      frontmatterError: state.frontmatterError,
      entity: state.entity,
    })
  }
  const fields = getFieldConfig()
  const existing = await existingRows()
  // Session map order is not content; sort so the identity only reflects real state.
  sources.sort((left, right) =>
    left.table.localeCompare(right.table)
    || left.id - right.id
    || left.relPath.localeCompare(right.relPath))
  const markerContent = session.marker?.content ?? null
  const markerMtimeMs = session.marker?.mtimeMs ?? null
  return {
    plan: buildStableIdUpgradePlan({
      sources,
      fields,
      existing,
      now,
    }),
    markerContent,
    ...(markerMtimeMs === null ? {} : { markerMtimeMs }),
    identity: previewIdentity({
      // Deliberately excludes generated rows/timestamps: only durable inputs identify a preview.
      root: session.root,
      markerContent,
      markerMtimeMs,
      fields,
      sources,
      existing,
    }),
  }
}

export function sameStableIdUpgradePreview(
  left: StableIdUpgradePreview,
  right: StableIdUpgradePreview,
): boolean {
  return left.identity === right.identity
}

async function firstWrite(
  root: string,
  entry: { relPath: string; content: string; expectedMtimeMs?: number; mustBeAbsent?: boolean },
): Promise<{ ok: boolean; conflict: boolean; error?: string }> {
  const result = (await vaultFs.writeTexts(root, [entry]))[0]
  if (result === undefined) {
    return { ok: false, conflict: false, error: '写入没有返回结果' }
  }
  return {
    ok: result.ok,
    conflict: result.conflict,
    ...(result.error === null ? {} : { error: result.error }),
  }
}

/** Runtime adapter. Call only after the user confirms the selected preview rows. */
export async function runStableIdUpgrade(
  preview: StableIdUpgradePreview,
  selectedKeys: ReadonlySet<string>,
  now = new Date(),
): Promise<StableIdUpgradeExecutionResult> {
  const session = activeSession()
  const freshPreview = await previewStableIdUpgrade()
  if (!sameStableIdUpgradePreview(preview, freshPreview)) {
    throw new Error('笔记库在确认后已变化，请重新预览并确认')
  }
  const payload = await exportFullBackup()
  if (payload.version !== 3) throw new Error('升级备份必须使用 .ocbak v3')
  const backupBytes = stableIdUpgradeBackupBytes(payload)
  const backupRelPath = stableIdUpgradeBackupPath(now)

  return executeStableIdUpgrade({
    plan: freshPreview.plan,
    selectedKeys,
    backupBytes,
    backupRelPath,
    markerContent: freshPreview.markerContent,
    io: {
      writeBackup: async (relPath, bytes) => {
        await vaultFs.writeBytes(session.root, relPath, bytes)
      },
      readBackup: (relPath) => vaultFs.readBytes(session.root, relPath),
      readNote: async (relPath) => new TextDecoder('utf-8', { ignoreBOM: true })
        .decode(new Uint8Array(await vaultFs.readBytes(session.root, relPath))),
      writeNote: async (note) => firstWrite(session.root, {
        relPath: note.relPath,
        content: note.nextContent,
        expectedMtimeMs: note.expectedMtimeMs,
      }),
      writeMarker: async (content) => firstWrite(session.root, {
        relPath: MARKER_REL_PATH,
        content,
        ...(freshPreview.markerMtimeMs === undefined
          ? { mustBeAbsent: true }
          : { expectedMtimeMs: freshPreview.markerMtimeMs }),
      }),
    },
  })
}
