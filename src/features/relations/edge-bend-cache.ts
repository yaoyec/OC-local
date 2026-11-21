export interface EdgeBend {
  x: number
  y: number
}

/**
 * 关系线的手动弯曲偏移（会话级，与 `position-cache` 同形）。
 *
 * 关系线原本是纯计算结果，用户无法调整走向。这里记录「线中点相对直线中点的偏移」：
 * 拖一次记一次，数据刷新 / 切视图都保持；「重新布局」时一起清空。
 *
 * 存偏移而不是绝对坐标：节点一移动，线仍然跟着走，不会僵在旧位置。
 */
const bends = new Map<string, EdgeBend>()

export function readBend(edgeId: string): EdgeBend | undefined {
  return bends.get(edgeId)
}

export function rememberBend(edgeId: string, bend: EdgeBend): void {
  bends.set(edgeId, { x: bend.x, y: bend.y })
}

/**
 * 一条单边关系补出对方记录后，渲染 id 会从 `row:` 变成 `pair:` / `legacy-pair:`。
 * 合并前把唯一一致的旧行偏移迁到新 id；别名冲突时不猜测。
 */
export function inheritedBend(
  edgeId: string,
  relationIds: readonly string[],
): EdgeBend | undefined {
  const current = bends.get(edgeId)
  if (current !== undefined) return current
  const candidates = relationIds
    .map((relationId) => bends.get(relationId))
    .filter((bend): bend is EdgeBend => bend !== undefined)
  if (candidates.length === 0) return undefined
  const [first] = candidates
  if (first === undefined) return undefined
  return candidates.every((bend) => bend.x === first.x && bend.y === first.y)
    ? first
    : undefined
}

export function inheritBend(edgeId: string, relationIds: readonly string[]): EdgeBend | undefined {
  const inherited = inheritedBend(edgeId, relationIds)
  if (inherited === undefined) return undefined
  const copy = { x: inherited.x, y: inherited.y }
  bends.set(edgeId, copy)
  return copy
}

export function clearBends(): void {
  bends.clear()
}

/** 丢掉已经不存在的边，避免 map 无限增长。 */
export function pruneBends(
  knownIds: ReadonlySet<string>,
  inheritedIds: ReadonlySet<string> = new Set(),
): void {
  for (const id of bends.keys()) {
    if (!knownIds.has(id) && !inheritedIds.has(id)) bends.delete(id)
  }
}

export function bendCount(): number {
  return bends.size
}
