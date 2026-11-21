import { db } from '@/lib/db'
import {
  permanentlyDeleteEntry,
  restoreEncyclopediaDefinition,
  restoreEntry,
} from '@/lib/encyclopedia/services'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import type {
  PermanentlyDeletableTrashItem,
  TrashItem,
} from './types'

function isDeleted(value: boolean): boolean {
  return value === true || (value as unknown) === 1
}

/**
 * Trash is a projection of the unified runtime authority only.
 * Legacy typed tables remain migration inputs and must never become a second live restore/delete path.
 *
 * Entries whose catalog was deleted are unreachable from the UI (no list, no editor), so they are
 * surfaced here as permanently-deletable orphans instead of lingering invisibly.
 */
export async function getDeletedItems(): Promise<TrashItem[]> {
  const [definitions, entries] = await Promise.all([
    db.encyclopediaDefinitions.orderBy('order').toArray(),
    db.entries.orderBy('updatedAt').toArray(),
  ])
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]))
  const items: TrashItem[] = []

  for (const entry of entries) {
    const definition = definitionsById.get(entry.encyclopediaDefinitionId)
    const orphaned = definition === undefined || isDeleted(definition.deleted)
    if (!isDeleted(entry.deleted) && !orphaned) continue
    items.push({
      id: entry.id,
      name: entry.title,
      type: 'encyclopediaEntry',
      typeLabel: orphaned
        ? '所属分类已删除'
        : catalogDisplayName(definition),
      deletedAt: entry.updatedAt,
      canPermanentlyDelete: true,
      ...(orphaned && !isDeleted(entry.deleted) ? { canRestore: false } : {}),
    })
  }

  for (const definition of definitions) {
    if (!isDeleted(definition.deleted)) continue
    items.push({
      id: definition.id,
      name: catalogDisplayName(definition),
      type: 'encyclopediaDefinition',
      typeLabel: '百科定义',
      deletedAt: definition.updatedAt,
      canPermanentlyDelete: false,
    })
  }

  items.sort((left, right) => right.deletedAt - left.deletedAt)
  return items
}

export async function restoreItem(item: TrashItem): Promise<void> {
  if (item.type === 'encyclopediaEntry') {
    await restoreEntry(item.id)
    return
  }
  await restoreEncyclopediaDefinition(item.id)
}

export async function permanentlyDeleteItem(
  item: PermanentlyDeletableTrashItem,
): Promise<void> {
  await permanentlyDeleteEntry(item.id)
}

/**
 * Empties the trash: every soft-deleted entry is permanently removed (with its edges) and every
 * soft-deleted catalog is removed together with its field/relation definitions.
 */
export async function purgeTrash(): Promise<number> {
  const [entries, definitions] = await Promise.all([
    db.entries.filter((entry) => isDeleted(entry.deleted)).toArray(),
    db.encyclopediaDefinitions.filter((definition) => isDeleted(definition.deleted)).toArray(),
  ])

  for (const entry of entries) {
    await permanentlyDeleteEntry(entry.id)
  }

  for (const definition of definitions) {
    await db.transaction(
      'rw',
      [db.encyclopediaDefinitions, db.fieldDefinitions, db.relationDefinitions],
      async () => {
        // Row-by-row deletes: the vault persist middleware ignores `deleteRange`, so a range delete
        // would look successful while leaving the rows (and their files) behind.
        const fieldIds = await db.fieldDefinitions
          .where('encyclopediaDefinitionId')
          .equals(definition.id)
          .primaryKeys()
        for (const fieldId of fieldIds) {
          await db.fieldDefinitions.delete(fieldId)
        }
        const relationIds = await db.relationDefinitions
          .where('encyclopediaDefinitionId')
          .equals(definition.id)
          .primaryKeys()
        for (const relationId of relationIds) {
          await db.relationDefinitions.delete(relationId)
        }
        await db.encyclopediaDefinitions.delete(definition.id)
      },
    )
  }

  return entries.length + definitions.length
}
