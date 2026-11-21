import type { EncyclopediaEntry } from '@/lib/encyclopedia/types'

/**
 * 「新建条目」点下去但还什么都没编辑时，**不往库里写空行**。
 *
 * 编辑器的所有读写都以 `EncyclopediaEntry` 为输入，所以这里先用一份内存里的占位条目
 * 把界面撑起来；真正 `createEntry` 发生在第一次保存。若用户直接返回，占位条目丢弃，
 * 库里不会留下任何空对象。
 *
 * 用模块级 Map 而不是组件 state：`新建` 会切到 entry-editor 路由并重新挂载 workspace，
 * 组件 state 在这一跳里会丢。
 */
const pendingEntries = new Map<string, EncyclopediaEntry>()

export function registerPendingEntry(entry: EncyclopediaEntry): void {
  pendingEntries.set(entry.id, entry)
}

export function readPendingEntry(id: string): EncyclopediaEntry | undefined {
  return pendingEntries.get(id)
}

export function dropPendingEntry(id: string): void {
  pendingEntries.delete(id)
}

/** 生成与 services.ts 同形的稳定 id，保证「占位 id == 最终落库 id」。 */
export function nextEntryId(): string {
  const suffix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  return `entry_${suffix}`
}
