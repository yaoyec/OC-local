import { db } from '@/lib/db'
import type { Tag } from '@/types'

export async function getAllTags(): Promise<Tag[]> {
  return db.tags.orderBy('name').toArray()
}

export async function createTag(data: { name: string; category: string; color: string }): Promise<number> {
  return db.tags.add({
    name: data.name.trim(),
    category: data.category.trim(),
    color: data.color,
  })
}

export async function updateTag(id: number, data: Partial<{ name: string; category: string; color: string }>): Promise<void> {
  const updates: Record<string, string> = {}
  if (data.name !== undefined) updates.name = data.name.trim()
  if (data.category !== undefined) updates.category = data.category.trim()
  if (data.color !== undefined) updates.color = data.color
  await db.tags.update(id, updates)
}

/** 删除标签并摘除条目上的引用（统一条目是唯一的标签所有者） */
export async function deleteTag(id: number): Promise<void> {
  await db.transaction('rw', [db.entries, db.tags], async () => {
    const canonicalId = String(id)
    const rows = await db.entries.toArray()
    const writes: Promise<unknown>[] = []
    for (const row of rows) {
      const tagIds = Array.isArray(row.tagIds) ? row.tagIds : []
      const nextTagIds = tagIds.filter((value) => String(value) !== canonicalId)
      if (nextTagIds.length !== tagIds.length) {
        writes.push(db.entries.update(row.id, { tagIds: nextTagIds }))
      }
    }
    await Promise.all(writes)
    await db.tags.delete(id)
  })
}
