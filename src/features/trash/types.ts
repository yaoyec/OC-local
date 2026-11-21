export type TrashItemType = 'encyclopediaEntry' | 'encyclopediaDefinition'
export type TrashItemId = string

interface TrashItemBase {
  id: string
  name: string
  typeLabel: string
  deletedAt: number
  /** False for entries whose catalog was deleted: they cannot become usable again. */
  canRestore?: boolean
}

export interface EncyclopediaEntryTrashItem extends TrashItemBase {
  type: 'encyclopediaEntry'
  canPermanentlyDelete: true
}

export interface EncyclopediaDefinitionTrashItem extends TrashItemBase {
  type: 'encyclopediaDefinition'
  canPermanentlyDelete: false
}

export type TrashItem = EncyclopediaEntryTrashItem | EncyclopediaDefinitionTrashItem

export type PermanentlyDeletableTrashItem = EncyclopediaEntryTrashItem

export function trashItemKey(item: Pick<TrashItem, 'id' | 'type'>): string {
  return `${item.type}:${item.id}`
}
