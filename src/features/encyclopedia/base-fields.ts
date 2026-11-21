import type { BaseFieldKey, EncyclopediaDefinition } from '@/lib/encyclopedia/types'

export const BASE_FIELD_KEYS: readonly BaseFieldKey[] = ['title', 'aliases', 'header']

/**
 * Rows a catalog shows before anyone configures them.
 *
 * Empty: the entry name is edited as the page heading, and every other row must be added by hand.
 * A catalog that explicitly stored `baseFields` keeps exactly what it saved.
 */
export const DEFAULT_BASE_FIELD_KEYS: readonly BaseFieldKey[] = []

export const DEFAULT_BASE_FIELD_LABELS: Record<BaseFieldKey, string> = {
  title: '标题',
  aliases: '别名',
  header: '头图',
}

export interface ResolvedBaseField {
  key: BaseFieldKey
  label: string
}

/**
 * Resolves the intrinsic rows a catalog shows.
 *
 * `baseFields` absent => only the name-bearing defaults.
 * Present => exactly the configured, non-hidden rows; deletion is permanent.
 */
export function resolveBaseFields(
  definition: Pick<EncyclopediaDefinition, 'baseFields'>,
): ResolvedBaseField[] {
  const configured = definition.baseFields
  if (configured === undefined) {
    return DEFAULT_BASE_FIELD_KEYS.map((key) => ({ key, label: DEFAULT_BASE_FIELD_LABELS[key] }))
  }
  const byKey = new Map(configured.map((field) => [field.key, field]))
  return BASE_FIELD_KEYS.flatMap((key) => {
    const field = byKey.get(key)
    if (field === undefined || field.hidden === true) return []
    const label = field.label.trim() === '' ? DEFAULT_BASE_FIELD_LABELS[key] : field.label
    return [{ key, label }]
  })
}

/** Every key once with its current label/visibility; used to seed edits without losing siblings. */
export function baseFieldConfiguration(
  definition: Pick<EncyclopediaDefinition, 'baseFields'>,
): Array<{ key: BaseFieldKey; label: string; hidden: boolean }> {
  const configured = definition.baseFields
  const byKey = new Map((configured ?? []).map((field) => [field.key, field]))
  return BASE_FIELD_KEYS.map((key) => {
    const field = byKey.get(key)
    return {
      key,
      label: field === undefined || field.label.trim() === ''
        ? DEFAULT_BASE_FIELD_LABELS[key]
        : field.label,
      hidden: field?.hidden === true
        || (configured === undefined && !DEFAULT_BASE_FIELD_KEYS.includes(key)),
    }
  })
}
