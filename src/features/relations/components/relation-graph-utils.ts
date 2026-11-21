import type { Edge, Node } from '@xyflow/react'
import { EntryNode } from './EntryNode'
import { RelationEdge } from './RelationEdge'
import {
  NODE_FALLBACK_HEIGHT,
  NODE_FALLBACK_WIDTH,
  chooseSides,
  parallelOffsetVector,
  sidePoint,
  type NodeSideId,
  type Point,
  type SideChoice,
} from './handle-geometry'
import {
  LABEL_GAP,
  NODE_LABEL_GAP,
  labelCollisionRectAt,
  rectsOverlap,
  type Rect,
} from './label-placement'
import type { GraphEdge } from '../types'

export const nodeTypes = {
  entryNode: EntryNode,
}

export const edgeTypes = {
  relationEdge: RelationEdge,
}

/** Smallest readable graph scale, shared by viewport controls and fitView. */
export const MIN_ZOOM = 0.6

/** 相邻平行线中点的默认间距；文字较宽时会自动增大。 */
export const PARALLEL_EDGE_GAP = 32
/** 为躲开其它卡片而搜索整组曲线位置时，每次增加的中点偏移。 */
const GROUP_SHIFT_STEP = 8
/** 自动扩大相邻曲线中点距离时的搜索步长。 */
const EDGE_GAP_STEP = 8
/** 自动曲线偏移的搜索半径；只移动线，不移动线上的文字。 */
const MAX_GROUP_SHIFT = 256

/** Handle ids rendered by `EntryNode`. */
export const NODE_SIDE_IDS: readonly NodeSideId[] = ['top', 'right', 'bottom', 'left']

type Box = { x: number; y: number; width: number; height: number }

interface RoutedEdge {
  sides: SideChoice
  parallelOffset: number
}

interface GroupGeometry {
  edge: GraphEdge
  source: Point
  target: Point
  sides: SideChoice
  /** 把统一的视觉偏移换算到实际 source→target 法向。 */
  directionSign: 1 | -1
}

interface GroupPlacement {
  shift: number
  rects: Rect[]
  score: number
}

function boxOf(node: Node): Box {
  const measured = node.measured
  return {
    x: node.position.x,
    y: node.position.y,
    width: measured?.width ?? node.width ?? NODE_FALLBACK_WIDTH,
    height: measured?.height ?? node.height ?? NODE_FALLBACK_HEIGHT,
  }
}

/** 方向无关的节点对 key：同一条关系的两个存储方向必须落进同一组。 */
function endpointPairKey(edge: Edge): string {
  return edge.source < edge.target
    ? `${edge.source}\u0000${edge.target}`
    : `${edge.target}\u0000${edge.source}`
}

function boxRect(box: Box): Rect {
  return {
    left: box.x,
    top: box.y,
    right: box.x + box.width,
    bottom: box.y + box.height,
  }
}

function labelRectFor(geometry: GroupGeometry, offset: number): Rect | undefined {
  const relation = geometry.edge.data?.relation?.trim() ?? ''
  if (relation === '') return undefined
  const mid = {
    x: (geometry.source.x + geometry.target.x) / 2,
    y: (geometry.source.y + geometry.target.y) / 2,
  }
  const parallel = parallelOffsetVector(geometry.source, geometry.target, offset)
  return labelCollisionRectAt({ x: mid.x + parallel.x, y: mid.y + parallel.y }, relation)
}

function groupRects(group: readonly GroupGeometry[], visualOffsets: readonly number[]): Rect[] {
  const rects: Rect[] = []
  for (const [index, geometry] of group.entries()) {
    const visualOffset = visualOffsets[index]
    if (visualOffset === undefined) continue
    const rect = labelRectFor(
      geometry,
      visualOffset * geometry.directionSign,
    )
    if (rect !== undefined) rects.push(rect)
  }
  return rects
}

function intersectsAny(rects: readonly Rect[], obstacles: readonly Rect[]): boolean {
  return rects.some((rect) => obstacles.some((obstacle) =>
    rectsOverlap(rect, obstacle, NODE_LABEL_GAP)))
}

function labelCollisionCount(rects: readonly Rect[], placed: readonly Rect[]): number {
  let collisions = 0
  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index]!
    for (let otherIndex = index + 1; otherIndex < rects.length; otherIndex += 1) {
      if (rectsOverlap(rect, rects[otherIndex]!, LABEL_GAP)) collisions += 1
    }
    for (const other of placed) {
      if (rectsOverlap(rect, other, LABEL_GAP)) collisions += 1
    }
  }
  return collisions
}

function placementScore(
  rects: readonly Rect[],
  obstacles: readonly Rect[],
  placed: readonly Rect[],
  shift: number,
): number {
  const nodeCollisions = rects.reduce((count, rect) => count
    + obstacles.filter((obstacle) => rectsOverlap(rect, obstacle, NODE_LABEL_GAP)).length, 0)
  const labelCollisions = labelCollisionCount(rects, placed)
  return nodeCollisions * 1_000_000 + labelCollisions * 10_000 + Math.abs(shift)
}

function shiftCandidates(): number[] {
  const values = [0]
  for (let value = GROUP_SHIFT_STEP; value <= MAX_GROUP_SHIFT; value += GROUP_SHIFT_STEP) {
    values.push(-value, value)
  }
  return values
}

const GROUP_SHIFTS = shiftCandidates()

/**
 * 只通过改变整条曲线的中点偏移来避让障碍；关系名始终固定在曲线 t=0.5。
 *
 * 同一节点对的一组边先按关于 0 对称的槽位铺开。若组内关系名太宽导致重叠，
 * 就同时增大相邻曲线间距；若对称扩距到上限仍有障碍，再把整组曲线沿法向平移。
 * 整体平移保持组内等距，只用于没有纯对称可行解的挤压场景。
 */
function placeGroup(
  group: readonly GroupGeometry[],
  baseVisualOffsets: readonly number[],
  obstacles: readonly Rect[],
  placed: readonly Rect[],
): GroupPlacement {
  let best: GroupPlacement | undefined
  for (const shift of GROUP_SHIFTS) {
    const rects = groupRects(group, baseVisualOffsets.map((offset) => offset + shift))
    const score = placementScore(rects, obstacles, placed, shift)
    const candidate = { shift, rects, score }
    if (best === undefined || score < best.score) best = candidate
    if (!intersectsAny(rects, obstacles) && labelCollisionCount(rects, placed) === 0) {
      return candidate
    }
  }
  return best ?? { shift: 0, rects: [], score: 0 }
}

/**
 * 把每条边接到最近的一对端点，并为同一节点对的多条关系分配对称曲线。
 *
 * 核心不变量：关系名没有独立落位。它永远位于自身二次贝塞尔的 t=0.5；
 * 发生遮挡时只增大曲线间距或平移整组曲线，所以文字和线永远不会分离。
 */
export function routeEdges(nodes: Node[], edges: GraphEdge[]): GraphEdge[] {
  if (nodes.length === 0) return edges
  const byId = new Map(nodes.map((node) => [node.id, boxOf(node)]))
  const groups = new Map<string, GraphEdge[]>()
  for (const edge of edges) {
    if (edge.source === edge.target) continue
    const key = endpointPairKey(edge)
    const group = groups.get(key)
    if (group === undefined) groups.set(key, [edge])
    else group.push(edge)
  }

  const routed = new Map<string, RoutedEdge>()
  const placedLabels: Rect[] = []
  const obstacles = [...byId.values()].map(boxRect)

  // 节点对按稳定 key 处理；输入边顺序变化时，跨组标签避让结果也不能漂移。
  const orderedGroups = [...groups.entries()].sort(([firstKey], [secondKey]) =>
    firstKey.localeCompare(secondKey))
  for (const [, groupEdges] of orderedGroups) {
    const geometries: GroupGeometry[] = []

    for (const edge of groupEdges) {
      const sourceBox = byId.get(edge.source)
      const targetBox = byId.get(edge.target)
      if (sourceBox === undefined || targetBox === undefined) continue
      const sides = chooseSides(sourceBox, targetBox)
      const source = sidePoint(sourceBox, sides.source)
      const target = sidePoint(targetBox, sides.target)
      geometries.push({
        edge,
        source,
        target,
        sides,
        directionSign: edge.source < edge.target ? 1 : -1,
      })
      routed.set(edge.id, { sides, parallelOffset: 0 })
    }

    geometries.sort((first, second) => first.edge.id.localeCompare(second.edge.id))
    const middle = (geometries.length - 1) / 2

    // 多条关系保持共同等间距并逐步拉开；单条关系直接由后续平移搜索避障。
    let visualOffsets: number[] = geometries.map(() => 0)
    if (geometries.length > 1) {
      for (let gap = PARALLEL_EDGE_GAP; gap <= MAX_GROUP_SHIFT * 2; gap += EDGE_GAP_STEP) {
        visualOffsets = geometries.map((_geometry, index) => (index - middle) * gap)
        const rects = groupRects(geometries, visualOffsets)
        if (!intersectsAny(rects, obstacles)
          && labelCollisionCount(rects, placedLabels) === 0) break
      }
    }

    const placement = placeGroup(geometries, visualOffsets, obstacles, placedLabels)
    placedLabels.push(...placement.rects)
    for (const [index, geometry] of geometries.entries()) {
      const item = routed.get(geometry.edge.id)
      const visualOffset = visualOffsets[index]
      if (item === undefined || visualOffset === undefined) continue
      item.parallelOffset = (visualOffset + placement.shift) * geometry.directionSign
    }
  }

  return edges.map((edge) => {
    const item = routed.get(edge.id)
    if (item === undefined) return edge
    return {
      ...edge,
      sourceHandle: item.sides.source,
      targetHandle: item.sides.target,
      data: edge.data === undefined
        ? undefined
        : {
            ...edge.data,
            parallelOffset: item.parallelOffset,
          },
    }
  })
}
