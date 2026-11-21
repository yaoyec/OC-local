import type { EncyclopediaDefinition, FieldDefinition } from '@/lib/encyclopedia/types'
import { fieldLayoutFor } from '@/lib/encyclopedia/layout'
import { createCatalogId } from './catalog-utils'
import type { CatalogTemplateModel } from './types'

export interface CatalogStructureSource {
  definition: EncyclopediaDefinition
  fields: readonly FieldDefinition[]
}

/**
 * Copies another catalog's structure (sections + fields) onto `target`.
 *
 * IDs are always minted fresh: field/section ids are global keys, so reusing the source ids would
 * collide with the catalog they came from. Values are never copied — this applies a template only.
 */
export function applyCatalogStructure(
  source: CatalogStructureSource,
  target: EncyclopediaDefinition,
  now = Date.now(),
): CatalogTemplateModel {
  const sections = source.definition.sections
    .filter((section) => section.deleted !== true && section.title.trim() !== '')
    .slice()
    .sort((left, right) => left.order - right.order)

  const sectionIdBySourceId = new Map<string, string>()
  const nextSections = sections.map((section, index) => {
    const id = createCatalogId('section')
    sectionIdBySourceId.set(section.id, id)
    return { id, title: section.title, order: index, deleted: false }
  })

  const nextFields: FieldDefinition[] = source.fields
    .filter((field) => field.deleted !== true)
    .filter((field) => sectionIdBySourceId.has(field.sectionId))
    .slice()
    .sort((left, right) => left.order - right.order)
    .map((field, index) => {
      const sectionId = sectionIdBySourceId.get(field.sectionId) ?? ''
      return {
        id: createCatalogId('field'),
        encyclopediaDefinitionId: target.id,
        sectionId,
        label: field.label,
        type: field.type,
        cardinality: field.cardinality,
        order: index,
        ...(field.targetDefinitionIds === undefined
          ? {}
          : { targetDefinitionIds: [...field.targetDefinitionIds] }),
        createdAt: now,
        updatedAt: now,
        deleted: false,
        metadata: {
          ...field.metadata,
          layout: fieldLayoutFor(target.id, sectionId, index),
        },
      }
    })

  return {
    definition: {
      ...target,
      sections: nextSections,
      ...(source.definition.baseFields === undefined
        ? {}
        : { baseFields: source.definition.baseFields.map((field) => ({ ...field })) }),
      updatedAt: now,
    },
    fields: nextFields,
  }
}
