import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRef,
  EntryRelation,
  FieldDefinition,
  LegacyReferenceProvenance,
  RelationDefinition,
} from '@/lib/encyclopedia/types'
import type {
  Character,
  Country,
  Event,
  Period,
  ProjectMeta,
  Tag,
  WorldEntry,
} from '@/types'

// ── 输入 ──────────────────────────────────────────────────────────────────

export interface VaultFileEntry {
  /** 相对 vault 根目录，统一用 `/` */
  relPath: string
  /** UTF-8 文本（BOM 已剥离） */
  content: string
  size: number
  mtimeMs: number
}

export interface VaultFolderRule {
  prefix: string
  kind: VaultEntityKind
  category?: string
}

// ── 笔记 ──────────────────────────────────────────────────────────────────

export interface VaultNote {
  relPath: string
  folder: string
  basename: string
  frontmatter: Record<string, unknown>
  /** 原 frontmatter 顶层键（按源码出现顺序，含重复项），不依赖 YAML 成功解析。 */
  frontmatterKeys: string[]
  /** frontmatter 无法解析时的诊断；升级不得向这类笔记追加权威键。 */
  frontmatterError: string | null
  body: string
  links: VaultWikiLink[]
  size: number
  mtimeMs: number
}

export interface VaultWikiLink {
  raw: string
  target: string
  alias?: string
  embed: boolean
  offset?: number
}

/** Backward-compatible name used by the existing wiki-link bridge. */
export type WikiLink = VaultWikiLink

// ── 实体类型 ──────────────────────────────────────────────────────────────

/** 参与旧版文件映射的全部类型；ignore 表示不导入，但仍进扫描报告。 */
export type VaultEntityKind =
  | 'character'
  | 'event'
  | 'country'
  | 'worldEntry'
  | 'tag'
  | 'period'
  | 'ignore'

/** 有旧版独立 Dexie 表的实体类型。 */
export type VaultStorableKind = Exclude<VaultEntityKind, 'ignore'>

export interface LoadedEntity<T> {
  entity: T
  /** 空字符串表示没有独立文件（例如仅由引用推导出的标签）。 */
  relPath: string
  /** 装载时的 Markdown 正文快照。 */
  bodyMarkdown: string
}

/** Canonical namespaced keys owned by the unified Vault authority. */
export const VAULT_AUTHORITY_KEYS = {
  definitionId: 'oc-studio-definition-id',
  entryId: 'oc-studio-entry-id',
  values: 'oc-studio-values',
  relations: 'oc-studio-relations',
} as const

/** Marker member that explicitly opts a Vault into unified authority. */
export const VAULT_AUTHORITY_MARKER_KEY = 'encyclopedia' as const

/**
 * The relation file shape deliberately carries a complete target EntryRef.
 * Dexie's EntryRelation lacks targetDefinitionId, so scan validates this envelope
 * against the note-owned entry map before projecting it into EntryRelation.
 */
export type VaultUnresolvedRelation = LegacyReferenceProvenance

export interface VaultRelationEnvelope {
  id: string
  fieldDefinitionId: string
  relationDefinitionId?: string
  logicalRelationId?: string
  targetDefinitionId?: string
  targetEntryId?: string
  targetLabel?: string
  relation?: string
  unresolved?: VaultUnresolvedRelation
  order: number
  createdAt: number
  updatedAt: number
  deleted: boolean
}

export interface VaultLoadedEntry extends LoadedEntity<EncyclopediaEntry> {
  ref: EntryRef
  relations: VaultRelationEnvelope[]
}

/** Explicit, file-backed unified authority. Empty means a legacy-only Vault. */
export interface VaultAuthorityDataset {
  encyclopediaDefinitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  entries: VaultLoadedEntry[]
  relationDefinitions: RelationDefinition[]
  entryRelations: EntryRelation[]
}

/** A note without a complete valid explicit EntryRef is compatibility-only. */
export interface VaultProvisionalNote {
  relPath: string
  definitionId?: string
  entryId?: string
  reason: 'missing-metadata' | 'invalid-metadata' | 'duplicate-entry-ref'
}

export type VaultAuthorityTableName =
  | 'encyclopediaDefinitions'
  | 'fieldDefinitions'
  | 'entries'
  | 'relationDefinitions'
  | 'entryRelations'

export type VaultAuthorityRow =
  | EncyclopediaDefinition
  | FieldDefinition
  | EncyclopediaEntry
  | RelationDefinition
  | EntryRelation

export interface VaultDataset {
  /** Legacy compatibility projections; IDs here are session-local and never Vault authority. */
  characters: LoadedEntity<Character>[]
  events: LoadedEntity<Event>[]
  countries: LoadedEntity<Country>[]
  worldEntries: LoadedEntity<WorldEntry>[]
  tags: LoadedEntity<Tag>[]
  periods: LoadedEntity<Period>[]
  project: LoadedEntity<ProjectMeta> | null
  ignored: string[]
  authority: VaultAuthorityDataset
  provisional: VaultProvisionalNote[]
}

// ── 解析索引 ──────────────────────────────────────────────────────────────

export interface VaultTarget {
  kind: VaultStorableKind
  relPath: string
  title: string
  /** Legacy compatibility ID, deterministically allocated only for this scan. */
  id: number
}

export interface VaultIndex {
  /** 规范化键（文件名 / 标题 / 别名）→ 候选 */
  byKey: Map<string, VaultTarget[]>
  /** 路径 → 目标 */
  byPath: Map<string, VaultTarget>
}

export interface LinkResolution {
  target: string
  count: number
  resolvedTo: { kind: VaultStorableKind; relPath: string } | null
  via: 'basename' | 'alias' | 'none'
  ambiguous: string[]
  sources: string[]
}

// ── 报告 ──────────────────────────────────────────────────────────────────

export type VaultAuthorityDiagnosticCode =
  | 'invalid-marker-json'
  | 'invalid-marker-schema'
  | 'invalid-definition'
  | 'invalid-field-definition'
  | 'invalid-relation-definition'
  | 'duplicate-definition-id'
  | 'duplicate-field-definition-id'
  | 'duplicate-relation-definition-id'
  | 'missing-entry-metadata'
  | 'invalid-entry-metadata'
  | 'duplicate-entry-ref'
  | 'unknown-entry-definition'
  | 'invalid-entry-values'
  | 'unknown-entry-field'
  | 'invalid-relation-envelope'
  | 'duplicate-relation-id'
  | 'unknown-relation-field'
  | 'unknown-relation-definition'
  | 'invalid-relation-target'
  | 'unknown-relation-target'

export interface VaultAuthorityDiagnostic {
  code: VaultAuthorityDiagnosticCode
  message: string
  relPath?: string
  id?: string
}

export interface VaultScanReport {
  root: string
  noteCount: number
  skippedDirs: string[]
  byKind: Record<VaultEntityKind, number>
  folders: {
    folder: string
    rule: string
    kind: VaultEntityKind
    count: number
  }[]
  links: {
    total: number
    distinct: number
    resolved: number
    viaAlias: number
    unresolved: LinkResolution[]
    ambiguous: LinkResolution[]
  }
  aliases: {
    total: number
    usedByLinks: number
    conflicts: { alias: string; paths: string[] }[]
  }
  unresolvedFactions: { name: string; count: number; sources: string[] }[]
  duplicateKeys: { key: string; paths: string[] }[]
  emptyFiles: string[]
  unmapped: { relPath: string; folder: string }[]
  unparsedFrontmatter: { relPath: string; error: string }[]
  unparsedBodies: { relPath: string; error: string }[]
  frontmatterKeys: { key: string; count: number }[]
  authority: {
    enabled: boolean
    definitions: number
    fieldDefinitions: number
    entries: number
    relationDefinitions: number
    entryRelations: number
    provisionalNotes: number
    diagnostics: VaultAuthorityDiagnostic[]
  }
}

export interface VaultScanResult {
  dataset: VaultDataset
  report: VaultScanReport
  index: VaultIndex
  notes: VaultNote[]
}
