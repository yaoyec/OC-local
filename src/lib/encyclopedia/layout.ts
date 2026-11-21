import type { FieldDefinition, FieldLayoutMetadata } from './types'

/**
 * Editor rows are derived from field type and order, never from stored layout metadata.
 *
 * - `image` fields are tall (uploader grid) and always occupy a full row.
 * - `text`, `relation`, and `time` fields are packed two per row.
 *
 * Stale rowId/slot values used to scatter fields one-per-row or collide as React keys; keeping
 * this rule in one pure function makes the editor, exports, and checks agree.
 */
export function groupFieldRows<T extends FieldDefinition>(fields: readonly T[]): T[][] {
  const ordered = [...fields].sort((left, right) =>
    left.order - right.order || left.id.localeCompare(right.id))
  const rows: T[][] = []
  for (const field of ordered) {
    if (field.type === 'image') {
      rows.push([field])
      continue
    }
    const last = rows.at(-1)
    if (last !== undefined && last.length === 1 && last[0]?.type !== 'image') {
      last.push(field)
    } else {
      rows.push([field])
    }
  }
  return rows
}

/**
 * De-duplicate field IDs and assign contiguous order per section. Layout metadata is kept as a
 * backward-compatible hint only; visual rows always come from `groupFieldRows`.
 */
export function normalizeFieldLayouts<T extends FieldDefinition>(fields: readonly T[]): T[] {
  const bySection = new Map<string, Map<string, T>>()
  for (const field of fields) {
    let section = bySection.get(field.sectionId)
    if (section === undefined) {
      section = new Map()
      bySection.set(field.sectionId, section)
    }
    if (!section.has(field.id)) section.set(field.id, field)
  }

  const result: T[] = []
  for (const section of bySection.values()) {
    const sorted = [...section.values()].sort((left, right) =>
      left.order - right.order || left.id.localeCompare(right.id))
    sorted.forEach((field, index) => {
      result.push({
        ...field,
        order: index,
        metadata: {
          ...field.metadata,
          layout: fieldLayoutFor(field.encyclopediaDefinitionId, field.sectionId, index),
        },
      })
    })
  }
  return result
}

/** Two-slot layout identity kept for old exports/tests; it no longer controls rendering. */
export function fieldLayoutFor(
  definitionId: string,
  sectionId: string,
  order: number,
): FieldLayoutMetadata {
  return {
    rowId: `layout:${definitionId}:${sectionId}:${Math.floor(order / 2)}`,
    slot: order % 2 === 0 ? 0 : 1,
  }
}
