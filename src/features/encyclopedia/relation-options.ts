import type { EncyclopediaRelationOption } from './types'

export interface RelationOptionEntry {
  id: string
  title: string
}

/**
 * Builds relation menu options for one field.
 *
 * The right-hand subtitle is the target **catalog name**, never its stable key:
 * stored ids such as `def_country` or `c_mw0ko4te68s6` are internal and must not reach the UI.
 */
export function buildRelationOptions(
  definitionIds: readonly string[],
  definitionNameById: ReadonlyMap<string, string>,
  entriesByDefinition: ReadonlyMap<string, readonly RelationOptionEntry[]>,
): EncyclopediaRelationOption[] {
  return definitionIds.flatMap((definitionId) => {
    const definitionName = definitionNameById.get(definitionId)
    return (entriesByDefinition.get(definitionId) ?? []).map((entry) => ({
      id: entry.id,
      label: entry.title || '未命名条目',
      ...(definitionName === undefined ? {} : { subtitle: definitionName }),
    }))
  })
}
