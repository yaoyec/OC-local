import { catalogDisplayName } from '@/lib/encyclopedia/display'
import type { EncyclopediaEntry } from '@/lib/encyclopedia/types'
import { loadProjectionRows } from '@/lib/encyclopedia/projection-queries'
import { tiptapToMarkdown, type TiptapNode } from '@/lib/vault/markdown'
import {
  buildActiveEncyclopediaView,
  fieldValueText,
  relationLabel,
  relationTargetLabel,
  sectionKey,
  unresolvedProvenanceText,
  type EncyclopediaExportRows,
} from './encyclopedia'

function parseBody(value: string): unknown | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function bodyMarkdown(entry: EncyclopediaEntry): string {
  const document = parseBody(entry.body)
  if (document === null) return entry.body.trim()
  try {
    return tiptapToMarkdown(document, {
      serializeLink(node: TiptapNode): string | null {
        const raw = node.attrs?.raw
        if (typeof raw === 'string' && raw !== '') return `[[${raw}]]`
        const label = node.attrs?.label
        return typeof label === 'string' && label !== '' ? `[[${label}]]` : null
      },
      serializeImage(node: TiptapNode): string | null {
        const src = node.attrs?.src
        if (typeof src !== 'string' || src === '') return null
        const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''
        return `![${alt}](${src})`
      },
    }).markdown
  } catch {
    return entry.body.trim()
  }
}

/** Pure deterministic renderer used by the export action and focused checks. */
export function buildEncyclopediaMarkdown(
  rows: EncyclopediaExportRows,
  options: { title?: string; date?: string } = {},
): string {
  const view = buildActiveEncyclopediaView(rows)
  const lines = [`# ${options.title ?? 'OC Studio 导出'}${options.date ? ` — ${options.date}` : ''}`, '']

  for (const definition of view.definitions) {
    const entries = view.entriesByDefinitionId.get(definition.id) ?? []
    lines.push(`## ${catalogDisplayName(definition)}`, '')
    for (const entry of entries) {
      lines.push(`### ${entry.title}`, '', `- 稳定 ID：\`${entry.id}\``)
      if (entry.aliases.length > 0) lines.push(`- 别名：${entry.aliases.join('、')}`)
      if (entry.header) lines.push(`- 头图：${entry.header}`)

      for (const section of view.sectionsByDefinitionId.get(definition.id) ?? []) {
        const values: string[] = []
        for (const field of view.fieldsBySectionKey.get(sectionKey(definition.id, section.id)) ?? []) {
          const value = entry.values[field.id]
          if (value === undefined) continue
          const text = fieldValueText(value)
          if (text !== '') values.push(`- ${field.label}：${text}`)
        }
        const relations = (view.outgoingByEntryId.get(entry.id) ?? []).filter((relation) => {
          return view.fieldById.get(relation.fieldDefinitionId)?.sectionId === section.id
        })
        if (values.length === 0 && relations.length === 0) continue
        lines.push('', `#### ${section.title}`, '', ...values)
        for (const relation of relations) {
          const provenance = unresolvedProvenanceText(relation)
          lines.push(`- ${relationLabel(relation, view)} → ${relationTargetLabel(relation, view.entryById, view.allEntryById)}${provenance ? `（未解析来源：${provenance}）` : ''}`)
        }
      }

      const orphanValues = Object.keys(entry.values)
        .filter((fieldId) => !view.fieldById.has(fieldId))
        .sort()
      if (orphanValues.length > 0) {
        lines.push('', '#### 未识别字段', '')
        for (const fieldId of orphanValues) {
          const value = entry.values[fieldId]
          if (value !== undefined) lines.push(`- ${fieldId}：${fieldValueText(value)}`)
        }
      }
      const activeSectionIds = new Set((view.sectionsByDefinitionId.get(definition.id) ?? []).map((section) => section.id))
      const unsectionedRelations = (view.outgoingByEntryId.get(entry.id) ?? []).filter((relation) => {
        const field = view.fieldById.get(relation.fieldDefinitionId)
        return field === undefined || !activeSectionIds.has(field.sectionId)
      })
      if (unsectionedRelations.length > 0) {
        lines.push('', '#### 关系', '')
        for (const relation of unsectionedRelations) {
          const provenance = unresolvedProvenanceText(relation)
          lines.push(`- ${relationLabel(relation, view)} → ${relationTargetLabel(relation, view.entryById, view.allEntryById)}${provenance ? `（未解析来源：${provenance}）` : ''}`)
        }
      }
      const body = bodyMarkdown(entry)
      if (body !== '') lines.push('', '#### 正文', '', body)
      lines.push('')
    }
  }

  const orphanEntries = view.entries.filter((entry) => !view.definitionById.has(entry.encyclopediaDefinitionId))
  if (orphanEntries.length > 0) {
    lines.push('## 未识别百科', '')
    for (const entry of orphanEntries) lines.push(`### ${entry.title}`, '', `- 稳定 ID：\`${entry.id}\``, '', bodyMarkdown(entry), '')
  }
  return lines.join('\n').trimEnd()
}

/** Pure text renderer; strips Markdown punctuation only after the unified structure is rendered. */
export function buildEncyclopediaTxt(
  rows: EncyclopediaExportRows,
  options: { title?: string; date?: string } = {},
): string {
  const markdown = buildEncyclopediaMarkdown(rows, options)
  return markdown
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^-\s+/gm, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '$1 $2')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
}

export async function exportToMarkdown(): Promise<string> {
  const rows = await loadProjectionRows()
  const date = new Date().toISOString().slice(0, 10)
  return buildEncyclopediaMarkdown(rows, { date })
}

export async function exportToTxt(): Promise<string> {
  const rows = await loadProjectionRows()
  const date = new Date().toISOString().slice(0, 10)
  return buildEncyclopediaTxt(rows, { date })
}
