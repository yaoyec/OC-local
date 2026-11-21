import { Position } from '@xyflow/react'

/**
 * 节点的四个端点。
 *
 * id 是**边的契约**：`routeEdges` 按 id 给每条边分配 source/target 端点，id 对不上
 * React Flow 会静默丢掉这条边。所以这里集中定义，避免散落在两处各写一遍字符串。
 */
export const NODE_SIDES = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left },
] as const

export type NodeSideId = typeof NODE_SIDES[number]['id']

/** 卡片尺寸估算：节点尚未 measured 时用它算端点朝向（w-36 ≈ 144×72）。 */
export const NODE_FALLBACK_WIDTH = 144
export const NODE_FALLBACK_HEIGHT = 72

export interface SideChoice {
  source: NodeSideId
  target: NodeSideId
}

export interface Point {
  x: number
  y: number
}

/** 卡片某一侧的端点坐标（端点圆点就落在这个点上）。 */
export function sidePoint(
  box: { x: number; y: number; width: number; height: number },
  side: NodeSideId,
): Point {
  if (side === 'top') return { x: box.x + box.width / 2, y: box.y }
  if (side === 'bottom') return { x: box.x + box.width / 2, y: box.y + box.height }
  if (side === 'left') return { x: box.x, y: box.y + box.height / 2 }
  return { x: box.x + box.width, y: box.y + box.height / 2 }
}

/**
 * 并行关系线在中点处的垂直偏移向量。
 *
 * 端点仍留在同一个手柄上，只有中段向两侧张开：多条关系的线不会完全重合，
 * 线头又不会脱离端点小圆。offset 为带符号的标量（画布 px），正负决定张开的哪一侧。
 */
export function parallelOffsetVector(source: Point, target: Point, offset: number): Point {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const length = Math.hypot(dx, dy)
  if (length === 0 || offset === 0) return { x: 0, y: 0 }
  return { x: (-dy / length) * offset, y: (dx / length) * offset }
}

/** 二次贝塞尔曲线上参数 t 处的点（t=0.5 就是中点）。 */
export function quadraticPointAt(source: Point, control: Point, target: Point, t: number): Point {
  const rest = 1 - t
  return {
    x: rest * rest * source.x + 2 * rest * t * control.x + t * t * target.x,
    y: rest * rest * source.y + 2 * rest * t * control.y + t * t * target.y,
  }
}

/**
 * 按两张卡片的相对位置挑「最近的一对端点」。
 *
 * 早先固定「右边出、左边进」，所以左边连进来的线要绕整个卡片；四向端点之后，
 * 端点应当由几何关系决定：横向差为主就走左右，纵向差为主就走上下。
 */
export function chooseSides(
  source: { x: number; y: number; width: number; height: number },
  target: { x: number; y: number; width: number; height: number },
): SideChoice {
  const sourceCenterX = source.x + source.width / 2
  const sourceCenterY = source.y + source.height / 2
  const targetCenterX = target.x + target.width / 2
  const targetCenterY = target.y + target.height / 2
  const dx = targetCenterX - sourceCenterX
  const dy = targetCenterY - sourceCenterY

  // 比较「中心距」而不是原始坐标差：卡片高度远小于宽度，直接比 dx/dy 会让上下关系几乎选不中
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { source: 'right', target: 'left' }
      : { source: 'left', target: 'right' }
  }
  return dy >= 0
    ? { source: 'bottom', target: 'top' }
    : { source: 'top', target: 'bottom' }
}
