import type { EncyclopediaDefinition, FieldDefinition, SectionDefinition } from './types'

/** Minimal shape accepted from the legacy field/category configuration. */
export interface LegacyCustomCategory {
  id: string
  name: string
  icon?: string
  order: number
  fields: ReadonlyArray<{
    id: string
    label: string
    key?: string
  }>
}

export interface LegacyCategorySeed {
  definition: EncyclopediaDefinition
  fieldDefinitions: FieldDefinition[]
}

export function legacyCategoryToEncyclopediaSeed(
  category: LegacyCustomCategory,
  now = Date.now(),
): LegacyCategorySeed {
  const section: SectionDefinition = {
    id: `${category.id}:section:details`,
    title: '基本信息',
    order: 0,
  }
  const fieldDefinitions: FieldDefinition[] = category.fields.map((legacyField, order) => ({
    id: `${category.id}:field:${legacyField.id}`,
    encyclopediaDefinitionId: category.id,
    sectionId: section.id,
    label: legacyField.label,
    type: 'text',
    cardinality: 'one',
    order,
    createdAt: now,
    updatedAt: now,
    deleted: false,
    metadata: {
      legacyFieldId: legacyField.id,
      legacyKey: legacyField.key ?? legacyField.id,
      layout: {
        rowId: `layout:${category.id}:${section.id}:${Math.floor(order / 2)}`,
        slot: order % 2 === 0 ? 0 : 1,
      },
    },
  }))

  return {
    definition: {
      // Stable c_* IDs remain the definition IDs so existing links do not need remapping.
      id: category.id,
      name: category.name,
      ...(category.icon === undefined ? {} : { icon: category.icon }),
      order: category.order,
      sections: fieldDefinitions.length === 0 ? [] : [section],
      createdAt: now,
      updatedAt: now,
      deleted: false,
      legacy: { kind: 'custom-category', id: category.id },
    },
    fieldDefinitions,
  }
}

export function legacyCategoryToCatalogDefinition(
  category: LegacyCustomCategory,
  now = Date.now(),
): EncyclopediaDefinition {
  return legacyCategoryToEncyclopediaSeed(category, now).definition
}
