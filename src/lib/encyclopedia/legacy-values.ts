import type { Character, Country, Event, WorldEntry } from '@/types'
import type { CustomCategory } from '@/lib/fields/types'
import {
  characterToEncyclopediaEntry,
  countryToEncyclopediaEntry,
  eventToEncyclopediaEntry,
  worldEntryToEncyclopediaEntry,
  type ConvertedLegacyEntry,
  type LegacyEntityTable,
} from './legacy-convert'
import type { StoredFieldValue } from './types'
import type { EntryRelation } from './types'

/** legacy 四表里的一行，按表名区分（类型层仍保留这些形状：扫描与导入都要用它解析笔记） */
export type LegacyEntityByTable = {
  characters: Character
  events: Event
  countries: Country
  worldEntries: WorldEntry
}

/** 某个自定义分类里，「frontmatter 键 → 统一字段 id」的映射（词条转换需要它） */
export function fieldIdsByLegacyKey(category: CustomCategory): Map<string, string> {
  const result = new Map<string, string>()
  for (const field of category.fields) {
    result.set(field.key ?? field.id, `${category.id}:field:${field.id}`)
  }
  return result
}

/**
 * 单条 legacy 实体 → 统一值 + 关系（**纯函数**，不碰 Dexie）。
 *
 * 初始化导入时 marker 只记「这篇笔记属于哪个条目」，值每次都由这条路径现算：
 * 用户在 Obsidian 里改了 frontmatter，重新打开就能看到，不需要重新初始化。
 */
export function convertLegacyEntity<T extends LegacyEntityTable>(
  table: T,
  entity: LegacyEntityByTable[T],
  categories: readonly CustomCategory[] = [],
): ConvertedLegacyEntry {
  switch (table) {
    case 'characters':
      return characterToEncyclopediaEntry(entity as Character)
    case 'events':
      return eventToEncyclopediaEntry(entity as Event)
    case 'countries':
      return countryToEncyclopediaEntry(entity as Country)
    case 'worldEntries': {
      const worldEntry = entity as WorldEntry
      const category = worldEntry.collectionId === undefined
        ? undefined
        : categories.find((item) => item.id === worldEntry.collectionId)
      return worldEntryToEncyclopediaEntry(
        worldEntry,
        category === undefined ? undefined : fieldIdsByLegacyKey(category),
      )
    }
    default: {
      const exhaustive: never = table
      throw new Error(`未知的 legacy 表: ${String(exhaustive)}`)
    }
  }
}

/** 只要值/关系时用这个，避免调用方重复解构 */
export function convertedValuesOf(
  table: LegacyEntityTable,
  entry: { values: Record<string, StoredFieldValue>; relations: EntryRelation[] },
): { values: Record<string, StoredFieldValue>; relations: EntryRelation[] } {
  return { values: entry.values, relations: entry.relations }
}
