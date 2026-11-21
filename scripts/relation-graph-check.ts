import assert from 'node:assert/strict'
import { buildProjectionSnapshot } from '../src/lib/encyclopedia/projections'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '../src/lib/encyclopedia/types'
import {
  buildGraphData,
  relationConnectCandidates,
  sameNameRelationField,
} from '../src/features/relations/services'
import {
  effectiveRelationFieldSelection,
  toggleRelationFieldSelection,
} from '../src/features/relations/services'
import { computeForceLayout } from '../src/features/relations/layout'
import {
  clearPositions,
  hasPosition,
  positionCount,
  prunePositions,
  readPosition,
  rememberPosition,
} from '../src/features/relations/position-cache'
import {
  bendCount,
  clearBends,
  inheritBend,
  inheritedBend,
  pruneBends,
  readBend,
  rememberBend,
} from '../src/features/relations/edge-bend-cache'
import { routeEdges } from '../src/features/relations/components/relation-graph-utils'
import {
  NODE_FALLBACK_HEIGHT,
  NODE_FALLBACK_WIDTH,
  NODE_SIDES,
  chooseSides,
  parallelOffsetVector,
  quadraticPointAt,
  sidePoint,
  type NodeSideId,
  type Point,
} from '../src/features/relations/components/handle-geometry'
import {
  labelRectAt,
  type Rect,
} from '../src/features/relations/components/label-placement'
import type { GraphEdge, GraphNode } from '../src/features/relations/types'

const NOW = 1_000
let assertions = 0

function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

function ok(value: unknown, message?: string): void {
  assert.ok(value, message)
  assertions += 1
}

function definition(id: string, name: string, order: number, icon?: string): EncyclopediaDefinition {
  return {
    id,
    name,
    ...(icon === undefined ? {} : { icon }),
    order,
    sections: [],
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function field(id: string, definitionId: string): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    sectionId: 'details',
    label: 'Canonical relation',
    type: 'relation',
    cardinality: 'many',
    order: 0,
    metadata: { relationMeaning: 'related' },
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function relationDefinition(fieldDefinitionId: string): RelationDefinition {
  return {
    id: 'rel_kind',
    encyclopediaDefinitionId: 'catalog_alpha',
    fieldDefinitionId,
    label: 'Points toward',
    metadata: { meaning: 'related' },
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function entry(id: string, definitionId: string, title: string, order: number, deleted = false): EncyclopediaEntry {
  return {
    id,
    encyclopediaDefinitionId: definitionId,
    title,
    aliases: [],
    body: '',
    values: {},
    tagIds: [],
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
  }
}

function relation(
  id: string,
  sourceEntryId: string,
  order: number,
  targetEntryId?: string,
  fieldDefinitionId = 'field_relation',
  relationDefinitionId: string | undefined = 'rel_kind',
  logicalRelationId?: string,
): EntryRelation {
  return {
    id,
    sourceEntryId,
    fieldDefinitionId,
    ...(relationDefinitionId === undefined ? {} : { relationDefinitionId }),
    ...(logicalRelationId === undefined ? {} : { logicalRelationId }),
    ...(targetEntryId === undefined ? {} : { targetEntryId }),
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
}

function edgeData(edge: GraphEdge): NonNullable<GraphEdge['data']> {
  if (edge.data === undefined) throw new Error(`edge 缺少关系数据：${edge.id}`)
  return edge.data
}

function cardBox(node: GraphNode): { x: number; y: number; width: number; height: number } {
  return {
    x: node.position.x,
    y: node.position.y,
    width: NODE_FALLBACK_WIDTH,
    height: NODE_FALLBACK_HEIGHT,
  }
}

function sideOf(handle: string | null | undefined): NodeSideId {
  if (handle === 'top' || handle === 'right' || handle === 'bottom' || handle === 'left') {
    return handle
  }
  throw new Error(`routeEdges 未分配端点：${String(handle)}`)
}

interface EdgeGeometry {
  source: Point
  target: Point
  anchor: Point
  control: Point
}

/** 按 RelationEdge 的算法还原这条线的端点、中点与控制点。 */
function edgeGeometry(nodes: GraphNode[], edge: GraphEdge): EdgeGeometry {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const sourceNode = byId.get(edge.source)
  const targetNode = byId.get(edge.target)
  if (sourceNode === undefined || targetNode === undefined) throw new Error('edge 端点不在节点集里')
  const source = sidePoint(cardBox(sourceNode), sideOf(edge.sourceHandle))
  const target = sidePoint(cardBox(targetNode), sideOf(edge.targetHandle))
  const offset = parallelOffsetVector(source, target, edge.data?.parallelOffset ?? 0)
  const midX = (source.x + target.x) / 2
  const midY = (source.y + target.y) / 2
  const anchor = { x: midX + offset.x, y: midY + offset.y }
  return {
    source,
    target,
    anchor,
    control: { x: 2 * anchor.x - midX, y: 2 * anchor.y - midY },
  }
}

/** 按 RelationEdge 的算法还原关系名文字框：中心永远就是曲线 t=0.5。 */
function labelRectOf(nodes: GraphNode[], edge: GraphEdge): Rect {
  const geometry = edgeGeometry(nodes, edge)
  const point = quadraticPointAt(
    geometry.source,
    geometry.control,
    geometry.target,
    0.5,
  )
  return labelRectAt(point, edge.data?.relation ?? '')
}

function cardRects(nodes: GraphNode[]): Rect[] {
  return nodes.map((node) => {
    const box = cardBox(node)
    return {
      left: box.x,
      top: box.y,
      right: box.x + box.width,
      bottom: box.y + box.height,
    }
  })
}

function rectCenter(rect: Rect): Point {
  return {
    x: (rect.left + rect.right) / 2,
    y: (rect.top + rect.bottom) / 2,
  }
}

function overlaps(first: Rect, second: Rect): boolean {
  return first.left < second.right
    && second.left < first.right
    && first.top < second.bottom
    && second.top < first.bottom
}

function main(): void {
  const definitions = [
    definition('catalog_empty', 'Empty catalog', -1, 'Star'),
    definition('catalog_beta', 'Beta catalog', 2, 'Gem'),
    definition('catalog_alpha', 'Alpha catalog', 1, 'Box'),
  ]
  const entries = [
    entry('entry_alpha', 'catalog_alpha', 'Alpha', 0),
    entry('entry_beta', 'catalog_beta', 'Beta', 0),
    entry('entry_deleted', 'catalog_beta', 'Deleted', 1, true),
  ]
  const relations = [
    relation('edge_resolved', 'entry_alpha', 0, 'entry_beta'),
    relation('edge_reverse', 'entry_beta', 1, 'entry_alpha'),
    relation('edge_deleted_target', 'entry_alpha', 2, 'entry_deleted'),
    relation('edge_missing_target', 'entry_alpha', 3, 'entry_missing'),
    { ...relation('edge_unresolved', 'entry_alpha', 4), targetLabel: 'Legacy label' },
    relation('edge_missing_source', 'entry_missing', 5, 'entry_beta'),
  ]
  const snapshot = buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [field('field_relation', 'catalog_alpha')],
    relationDefinitions: [relationDefinition('field_relation')],
    entries,
    entryRelations: relations,
  })

  const graph = buildGraphData(snapshot)

  equal(graph.nodes.map((node) => node.id), ['entry_alpha', 'entry_beta'])
  equal(graph.nodes[0]?.data.ref, { definitionId: 'catalog_alpha', entryId: 'entry_alpha' })
  equal(graph.nodes[1]?.data.definitionName, 'Beta catalog')
  equal(graph.nodes.every((node) => node.draggable === false && node.connectable === false), true)

  // 双方同名关系的两条存储行合并成一条无方向线，只显示一个关系名。
  equal(graph.edges.map((edge) => edge.id), ['legacy-pair:["edge_resolved","edge_reverse"]'])
  equal(
    graph.edges.map((edge) => [edge.source, edge.target]),
    [['entry_alpha', 'entry_beta']],
  )
  equal(graph.edges[0]?.data?.relation, 'Points toward')
  equal(graph.edges[0]?.data?.reciprocalPair, true)
  equal(
    graph.edges[0]?.data?.relationIds,
    ['edge_resolved', 'edge_reverse'],
    '删除合并边时必须能定位并软删除两条底层关系行',
  )
  equal(
    graph.edges[0]?.data?.relationRows,
    [
      { id: 'edge_resolved', sourceEntryId: 'entry_alpha', targetEntryId: 'entry_beta' },
      { id: 'edge_reverse', sourceEntryId: 'entry_beta', targetEntryId: 'entry_alpha' },
    ],
    '成对改接必须保留每条底层行的原始方向，不能依赖数组下标猜测',
  )
  equal(
    [graph.edges[0]?.markerStart, graph.edges[0]?.markerEnd],
    [undefined, undefined],
    '关系图不得显示方向箭头',
  )
  // 端点可拖动：改接线上端点 = 换连接对象，但关系语义（字段）不变
  equal(graph.edges.every((edge) => edge.reconnectable === true), true, '每条边都必须允许拖动端点')

  // 同一对对象有多个关系时，每个关系的互写行仍应各合成一条，而不是退化成两倍的线。
  const multiRelationFieldAlpha = {
    ...field('field_alpha_ally', 'catalog_alpha'),
    label: '盟友',
    order: 1,
  }
  const multiRelationFieldBeta = {
    ...field('field_beta_ally', 'catalog_beta'),
    label: '盟友',
    order: 1,
  }
  const multiSnapshot = buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      field('field_relation', 'catalog_alpha'),
      multiRelationFieldAlpha,
      multiRelationFieldBeta,
    ],
    relationDefinitions: [
      relationDefinition('field_relation'),
      { ...relationDefinition('field_alpha_ally'), id: 'rel_ally_alpha', label: '盟友' },
      { ...relationDefinition('field_beta_ally'), id: 'rel_ally_beta', label: '盟友' },
    ],
    entries,
    entryRelations: [
      relation('z_edge_resolved', 'entry_alpha', 0, 'entry_beta'),
      relation('a_edge_reverse', 'entry_beta', 1, 'entry_alpha'),
      relation('edge_ally_forward', 'entry_alpha', 2, 'entry_beta', 'field_alpha_ally', 'rel_ally_alpha'),
      relation('edge_ally_reverse', 'entry_beta', 3, 'entry_alpha', 'field_beta_ally', 'rel_ally_beta'),
    ],
  })
  const multiGraph = buildGraphData(multiSnapshot)
  equal(
    multiGraph.edges.map((edge) => edge.id),
    [
      'legacy-pair:["a_edge_reverse","z_edge_resolved"]',
      'legacy-pair:["edge_ally_forward","edge_ally_reverse"]',
    ],
    '两个逻辑关系只应画两条线，已有关系的边 id 不能因新增关系改变',
  )
  equal(multiGraph.edges.map((edge) => edge.data?.relation), ['Points toward', '盟友'])
  equal(
    multiGraph.edges.map((edge) => edge.data?.relationIds),
    [
      ['z_edge_resolved', 'a_edge_reverse'],
      ['edge_ally_forward', 'edge_ally_reverse'],
    ],
    '每条线只绑定自己的一对底层关系行',
  )
  equal(multiGraph.edges.every((edge) => edge.data?.reciprocalPair === true), true)

  // 新数据按共享逻辑 id 配对：即使字段后来改名、输入顺序变化，边身份也不变。
  const explicitRows = [
    relation('explicit_a_1', 'entry_alpha', 0, 'entry_beta', 'field_relation', 'rel_kind', 'logical/a+1'),
    relation('explicit_b_2', 'entry_beta', 1, 'entry_alpha', 'field_beta_ally', 'rel_ally_beta', 'logical/b+2'),
    relation('explicit_b_1', 'entry_beta', 2, 'entry_alpha', 'field_beta_ally', 'rel_ally_beta', 'logical/a+1'),
    relation('explicit_a_2', 'entry_alpha', 3, 'entry_beta', 'field_alpha_ally', 'rel_ally_alpha', 'logical/b+2'),
  ]
  const explicitSchema = {
    definitions,
    fieldDefinitions: [
      field('field_relation', 'catalog_alpha'),
      multiRelationFieldAlpha,
      multiRelationFieldBeta,
    ],
    relationDefinitions: [
      relationDefinition('field_relation'),
      { ...relationDefinition('field_alpha_ally'), id: 'rel_ally_alpha', label: '盟友' },
      { ...relationDefinition('field_beta_ally'), id: 'rel_ally_beta', label: '已改名' },
    ],
    entries,
  }
  const explicitGraph = buildGraphData(buildProjectionSnapshot({
    ...explicitSchema,
    entryRelations: explicitRows,
  }))
  const permutedExplicitGraph = buildGraphData(buildProjectionSnapshot({
    ...explicitSchema,
    entryRelations: [...explicitRows].reverse(),
  }))
  equal(
    new Set(explicitGraph.edges.map((edge) => edge.id)),
    new Set(['pair:"logical/a+1"', 'pair:"logical/b+2"']),
    '共享逻辑 id 优先于已变化的字段名，并生成与存储行 id 无关的稳定边身份',
  )
  equal(
    new Set(permutedExplicitGraph.edges.map((edge) => edge.id)),
    new Set(explicitGraph.edges.map((edge) => edge.id)),
    '改变输入顺序不得改变显式关系对的边身份',
  )

  const malformedExplicitGraph = buildGraphData(buildProjectionSnapshot({
    ...explicitSchema,
    entryRelations: [
      relation('duplicate_forward_1', 'entry_alpha', 0, 'entry_beta', 'field_relation', 'rel_kind', 'duplicate-logical'),
      relation('duplicate_forward_2', 'entry_alpha', 1, 'entry_beta', 'field_relation', 'rel_kind', 'duplicate-logical'),
      relation('duplicate_reverse', 'entry_beta', 2, 'entry_alpha', 'field_beta_ally', 'rel_ally_beta', 'duplicate-logical'),
    ],
  }))
  equal(malformedExplicitGraph.edges.length, 3, '重复逻辑 id 的 2:1 畸形组不得贪心合并')
  equal(
    malformedExplicitGraph.edges.every((edge) => edge.data?.reciprocalPair !== true),
    true,
    '畸形显式组必须保留为独立存储行边',
  )

  // 多关系桶最后剩下的一来一回若名称不同，不能把两个无关关系误合成一条。
  const unrelatedSnapshot = buildProjectionSnapshot({
    ...explicitSchema,
    fieldDefinitions: [
      field('field_relation', 'catalog_alpha'),
      multiRelationFieldAlpha,
      { ...multiRelationFieldBeta, label: '亲属' },
    ],
    entryRelations: [
      relation('matched_forward', 'entry_alpha', 0, 'entry_beta'),
      relation('matched_reverse', 'entry_beta', 1, 'entry_alpha'),
      relation('enemy_forward', 'entry_alpha', 2, 'entry_beta', 'field_alpha_ally', 'rel_ally_alpha'),
      relation('parent_reverse', 'entry_beta', 3, 'entry_alpha', 'field_beta_ally', 'rel_ally_beta'),
    ],
  })
  const unrelatedGraph = buildGraphData(unrelatedSnapshot)
  equal(unrelatedGraph.edges.length, 3, '多关系桶中不同名的剩余反向行必须各自保留')
  equal(
    unrelatedGraph.edges.filter((edge) => edge.data?.reciprocalPair !== true).length,
    2,
    '无关的 enemy / parent 行不得被兜底合并',
  )

  // 如果一条旧单边线随后补出互写行，复合 id 也必须继承原来的手动弯曲位置。
  clearBends()
  rememberBend('edge_resolved', { x: 28, y: -16 })
  const mergedEdge = graph.edges[0]
  ok(mergedEdge !== undefined)
  if (mergedEdge !== undefined) {
    equal(
      inheritBend(mergedEdge.id, mergedEdge.data?.relationIds ?? []),
      { x: 28, y: -16 },
      '单边 id 合成复合 id 时继承原线位置',
    )
    pruneBends(
      new Set(graph.edges.map((edge) => edge.id)),
      new Set(graph.edges.flatMap((edge) => edge.data?.relationIds ?? [])),
    )
    equal(readBend(mergedEdge.id), { x: 28, y: -16 })
    equal(
      readBend('edge_resolved'),
      { x: 28, y: -16 },
      '合并边仍保留底层行的弯曲别名，后续新增互写关系时可继续继承',
    )
    equal(
      inheritBend('legacy-pair:["edge_resolved","edge_third"]', ['edge_resolved', 'edge_third']),
      { x: 28, y: -16 },
      '原线的配对对象改变时，也从共同底层行继承位置',
    )
  }
  clearBends()
  rememberBend('conflict_forward', { x: 10, y: 4 })
  rememberBend('conflict_reverse', { x: -8, y: 2 })
  equal(
    inheritedBend('pair:"conflict"', ['conflict_forward', 'conflict_reverse']),
    undefined,
    '两个底层行别名的偏移冲突时不得猜测迁移到哪一条逻辑边',
  )
  clearBends()
  equal(bendCount(), 0)

  equal(
    graph.definitionFilters.map((filter) => [filter.id, filter.name, filter.entryCount]),
    [
      ['catalog_alpha', 'Alpha catalog', 1],
      ['catalog_beta', 'Beta catalog', 1],
    ],
  )
  equal(graph.definitionFilters.map((filter) => filter.icon), ['Box', 'Gem'])

  const firstLayout = computeForceLayout(graph.nodes, graph.edges)
  const secondLayout = computeForceLayout(graph.nodes, graph.edges)
  equal([...firstLayout], [...secondLayout])
  equal(firstLayout.size, graph.nodes.length)
  ok([...firstLayout.values()].every((position) => Number.isFinite(position.x) && Number.isFinite(position.y)))

  const positioned = graph.nodes.map((node) => ({
    ...node,
    position: firstLayout.get(node.id) ?? node.position,
  }))
  const routedOnce = routeEdges(positioned, graph.edges)
  const routedTwice = routeEdges(positioned, graph.edges)
  equal(routedOnce, routedTwice)
  // 边必须写到 EntryNode 真正渲染的端点 id 上，否则 React Flow 会静默丢弃整条边
  const validSideIds = new Set<string>(NODE_SIDES.map((side) => side.id))
  equal(
    routedOnce.every((edge) =>
      typeof edge.sourceHandle === 'string'
      && typeof edge.targetHandle === 'string'
      && validSideIds.has(edge.sourceHandle)
      && validSideIds.has(edge.targetHandle)),
    true,
    '每条边都必须接到真实存在的四向端点',
  )
  equal(routedOnce.map((edge) => [edge.source, edge.target]), graph.edges.map((edge) => [edge.source, edge.target]))

  // 同一对节点之间的多条关系必须自动错开：单条居中、两条对称、三条以上均匀。
  const parallelFields = [
    { ...field('field_parallel_a', 'catalog_alpha'), label: '甲', order: 1 },
    { ...field('field_parallel_b', 'catalog_alpha'), label: '乙', order: 2 },
    { ...field('field_parallel_c', 'catalog_alpha'), label: '丙', order: 3 },
    { ...field('field_parallel_d', 'catalog_alpha'), label: '丁', order: 4 },
  ]
  const parallelRows = [
    relation('parallel_a', 'entry_alpha', 0, 'entry_beta', 'field_parallel_a', undefined),
    relation('parallel_b', 'entry_alpha', 1, 'entry_beta', 'field_parallel_b', undefined),
    relation('parallel_c', 'entry_alpha', 2, 'entry_beta', 'field_parallel_c', undefined),
    relation('parallel_d', 'entry_alpha', 3, 'entry_beta', 'field_parallel_d', undefined),
  ]
  function parallelGraph(count: number): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const data = buildGraphData(buildProjectionSnapshot({
      definitions,
      fieldDefinitions: parallelFields,
      relationDefinitions: [],
      entries,
      entryRelations: parallelRows.slice(0, count),
    }))
    return {
      edges: data.edges,
      nodes: data.nodes.map((node) => ({
        ...node,
        position: node.id === 'entry_alpha' ? { x: 0, y: 0 } : { x: 300, y: 0 },
      })),
    }
  }
  function routeParallel(count: number): {
    nodes: GraphNode[]
    items: Array<{ edge: GraphEdge; anchor: Point; label: Rect }>
  } {
    const data = parallelGraph(count)
    return {
      nodes: data.nodes,
      items: routeEdges(data.nodes, data.edges).map((edge) => ({
        edge: edge as GraphEdge,
        anchor: edgeGeometry(data.nodes, edge as GraphEdge).anchor,
        label: labelRectOf(data.nodes, edge as GraphEdge),
      })),
    }
  }

  const singleRouting = routeParallel(1)
  equal(singleRouting.items.map((item) => item.anchor.y), [36], '单条关系保持中线，不偏移')
  const singleCenter = singleRouting.items[0]!.anchor
  const singleLabel = singleRouting.items[0]!.label
  equal(
    rectCenter(singleLabel),
    singleCenter,
    '关系名文字框的几何中心必须严格等于曲线 t=0.5',
  )
  const doubleRouting = routeParallel(2)
  equal(doubleRouting.items.map((item) => item.anchor.y), [20, 52], '两条关系以中线为轴对称张开')
  equal(
    doubleRouting.items.map((item) => rectCenter(item.label)),
    doubleRouting.items.map((item) => item.anchor),
    '两条关系的文字框都严格位于各自曲线正中间',
  )
  ok(
    doubleRouting.items.every((item) =>
      cardRects(doubleRouting.nodes).every((card) => !overlaps(item.label, card))),
    '两条关系名不压卡片',
  )
  ok(
    !overlaps(doubleRouting.items[0]!.label, doubleRouting.items[1]!.label),
    '两条关系名不互相遮挡',
  )
  const tripleRouting = routeParallel(3)
  equal(tripleRouting.items.map((item) => item.anchor.y), [4, 36, 68], '三条关系按同一间距均匀铺开')
  equal(
    tripleRouting.items.map((item) => rectCenter(item.label)),
    tripleRouting.items.map((item) => item.anchor),
    '三条关系的文字框都严格位于各自曲线正中间',
  )
  ok(
    tripleRouting.items.every((item) =>
      cardRects(tripleRouting.nodes).every((card) => !overlaps(item.label, card))),
    '三条关系名都不压卡片',
  )
  ok(
    tripleRouting.items.every((item, index) =>
      tripleRouting.items.every((other, otherIndex) =>
        index === otherIndex || !overlaps(item.label, other.label))),
    '三条关系名互不遮挡',
  )

  const quadrupleRouting = routeParallel(4)
  equal(
    quadrupleRouting.items.map((item) => item.anchor.y),
    [-12, 20, 52, 84],
    '四条关系按同一间距均匀铺开并关于中线对称',
  )
  equal(
    quadrupleRouting.items.map((item) => rectCenter(item.label)),
    quadrupleRouting.items.map((item) => item.anchor),
    '四条关系的文字框都严格位于各自曲线正中间',
  )
  ok(
    quadrupleRouting.items.every((item, index) =>
      quadrupleRouting.items.every((other, otherIndex) =>
        index === otherIndex || !overlaps(item.label, other.label))),
    '四条关系名互不遮挡',
  )
  const reversedInput = routeEdges(
    quadrupleRouting.nodes,
    quadrupleRouting.items.map((item) => item.edge).reverse(),
  ) as GraphEdge[]
  equal(
    Object.fromEntries(quadrupleRouting.items.map((item) => [item.edge.id, edgeData(item.edge).parallelOffset])),
    Object.fromEntries(reversedInput.map((edge) => [edge.id, edgeData(edge).parallelOffset])),
    '边输入顺序变化时，每条并行曲线仍分配到同一个稳定槽位',
  )

  // 卡片靠得很近、关系名又长时，文字框必须让到卡片外，不能压在卡片或彼此身上。
  const tightData = buildGraphData(buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      { ...field('field_tight_a', 'catalog_alpha'), label: '同父异母的兄弟', order: 1 },
      { ...field('field_tight_b', 'catalog_alpha'), label: '结拜兄弟', order: 2 },
    ],
    relationDefinitions: [],
    entries,
    entryRelations: [
      relation('tight_a', 'entry_alpha', 0, 'entry_beta', 'field_tight_a', undefined),
      relation('tight_b', 'entry_alpha', 1, 'entry_beta', 'field_tight_b', undefined),
    ],
  }))
  const tightNodes: GraphNode[] = tightData.nodes.map((node) => ({
    ...node,
    position: node.id === 'entry_alpha' ? { x: 0, y: 0 } : { x: 180, y: 0 },
  }))
  const tightEdges = routeEdges(tightNodes, tightData.edges) as GraphEdge[]
  const tightLabels = tightEdges.map((edge) => labelRectOf(tightNodes, edge))
  ok(
    tightLabels.every((label) => cardRects(tightNodes).every((card) => !overlaps(label, card))),
    '窄间隙里的长关系名必须让开卡片',
  )
  ok(!overlaps(tightLabels[0]!, tightLabels[1]!), '两个长关系名不得互相遮挡')
  const tightAnchors = tightEdges.map((edge) => edgeGeometry(tightNodes, edge).anchor)
  equal(
    tightAnchors.map((anchor) => anchor.y),
    [-24, 96],
    '窄间隙里的长关系名通过对称拉开两条曲线避让',
  )
  equal(
    tightAnchors.map((anchor) => Math.abs(anchor.y - 36)),
    [60, 60],
    '两条曲线相对节点中线保持等距对称',
  )
  equal(
    tightLabels.map(rectCenter),
    tightAnchors,
    '拉开曲线后，两个长文字框仍严格位于各自曲线正中间',
  )
  for (const [index, edge] of tightEdges.entries()) {
    const geometry = edgeGeometry(tightNodes, edge)
    equal(
      quadraticPointAt(geometry.source, geometry.control, geometry.target, 0.5),
      tightAnchors[index],
      '每个文字框中心必须严格等于自身曲线的 t=0.5',
    )
  }

  // 上下排列时法向是水平方向，长文字框的宽度主导间距：不能继续只用固定 32px。
  const verticalNodes: GraphNode[] = tightData.nodes.map((node) => ({
    ...node,
    position: node.id === 'entry_alpha' ? { x: 0, y: 0 } : { x: 0, y: 260 },
  }))
  const verticalEdges = routeEdges(verticalNodes, tightData.edges) as GraphEdge[]
  const verticalAnchors = verticalEdges.map((edge) => edgeGeometry(verticalNodes, edge).anchor)
  const verticalLabels = verticalEdges.map((edge) => labelRectOf(verticalNodes, edge))
  equal(
    verticalAnchors.map((anchor) => Math.abs(anchor.x - 72)),
    [44, 44],
    '竖向长标签自动扩大两条曲线的水平间距并保持对称',
  )
  equal(verticalLabels.map(rectCenter), verticalAnchors, '竖向长标签仍严格位于各自曲线中点')
  ok(!overlaps(verticalLabels[0]!, verticalLabels[1]!), '竖向长标签不得互相遮挡')
  ok(
    verticalLabels.every((label) =>
      cardRects(verticalNodes).every((card) => !overlaps(label, card))),
    '竖向长标签不得遮挡卡片',
  )

  // 反向存储的边（B→A）与正向边必须落在不同的侧，方向翻转不能把偏移抵消回同一条线。
  // 用 2 正向 + 1 反向，避开「一来一回」旧数据的兜底合并规则。
  const reversedData = buildGraphData(buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      { ...field('field_reverse_alpha_a', 'catalog_alpha'), label: '甲' },
      { ...field('field_reverse_alpha_b', 'catalog_alpha'), label: '乙' },
      { ...field('field_reverse_beta_c', 'catalog_beta'), label: '丙' },
    ],
    relationDefinitions: [],
    entries,
    entryRelations: [
      relation('reverse_forward_a', 'entry_alpha', 0, 'entry_beta', 'field_reverse_alpha_a', undefined),
      relation('reverse_forward_b', 'entry_alpha', 1, 'entry_beta', 'field_reverse_alpha_b', undefined),
      relation('reverse_backward', 'entry_beta', 2, 'entry_alpha', 'field_reverse_beta_c', undefined),
    ],
  }))
  const reversedNodes: GraphNode[] = reversedData.nodes.map((node) => ({
    ...node,
    position: node.id === 'entry_alpha' ? { x: 0, y: 0 } : { x: 300, y: 0 },
  }))
  equal(reversedData.edges.length, 3, '不同名的对向关系不合并')
  const reversedRouted = routeEdges(reversedNodes, reversedData.edges) as GraphEdge[]
  const reversedLabels = reversedRouted.map((edge) => labelRectOf(reversedNodes, edge))
  equal(
    reversedRouted.map((edge) => edgeGeometry(reversedNodes, edge).anchor),
    [{ x: 222, y: 36 }, { x: 222, y: 68 }, { x: 222, y: 4 }],
    '正向与反向的线共用同一套垂直方向，按槽位错开而不是叠在同侧',
  )
  ok(
    reversedLabels.every((label) =>
      cardRects(reversedNodes).every((card) => !overlaps(label, card))),
    '对向关系名也不压卡片',
  )
  ok(
    reversedLabels.every((label, index) =>
      reversedLabels.every((other, otherIndex) =>
        index === otherIndex || !overlaps(label, other))),
    '对向关系名互不遮挡',
  )

  // 不同节点对的关系名落在同一区域时，后处理组必须弯开实际曲线；输入顺序不能改变结果。
  const crossNodes: GraphNode[] = [
    { ...singleRouting.nodes[0]!, id: 'cross_a', position: { x: 0, y: 0 } },
    { ...singleRouting.nodes[1]!, id: 'cross_b', position: { x: 400, y: 0 } },
    { ...singleRouting.nodes[0]!, id: 'cross_c', position: { x: 0, y: 100 } },
    { ...singleRouting.nodes[1]!, id: 'cross_d', position: { x: 400, y: -100 } },
  ]
  const crossEdges: GraphEdge[] = [
    {
      ...singleRouting.items[0]!.edge,
      id: 'cross_ab',
      source: 'cross_a',
      target: 'cross_b',
      data: { ...edgeData(singleRouting.items[0]!.edge), relation: '第一条关系' },
    },
    {
      ...singleRouting.items[0]!.edge,
      id: 'cross_cd',
      source: 'cross_c',
      target: 'cross_d',
      data: { ...edgeData(singleRouting.items[0]!.edge), relation: '第二条关系' },
    },
  ]
  const crossRouted = routeEdges(crossNodes, crossEdges) as GraphEdge[]
  const crossLabels = crossRouted.map((edge) => labelRectOf(crossNodes, edge))
  ok(!overlaps(crossLabels[0]!, crossLabels[1]!), '不同节点对的关系名互相接近时也不得遮挡')
  ok(
    crossRouted.some((edge) => (edgeData(edge).parallelOffset ?? 0) !== 0),
    '不同节点对发生标签碰撞时必须弯曲实际曲线避让',
  )
  ok(
    crossLabels.every((label, index) => {
      const center = rectCenter(label)
      const anchor = edgeGeometry(crossNodes, crossRouted[index]!).anchor
      return Math.abs(center.x - anchor.x) < 1e-9 && Math.abs(center.y - anchor.y) < 1e-9
    }),
    '跨组避让后，文字框仍严格位于各自曲线中点',
  )
  const crossReversed = routeEdges(crossNodes, [...crossEdges].reverse()) as GraphEdge[]
  equal(
    Object.fromEntries(crossRouted.map((edge) => [edge.id, edgeData(edge).parallelOffset])),
    Object.fromEntries(crossReversed.map((edge) => [edge.id, edgeData(edge).parallelOffset])),
    '不同节点对的输入顺序变化时，跨组避让结果保持稳定',
  )

  // 端点朝向由几何关系决定：右侧的卡片用 right→left，下方的用 bottom→top
  equal(
    chooseSides({ x: 0, y: 0, width: 160, height: 72 }, { x: 400, y: 0, width: 160, height: 72 }),
    { source: 'right', target: 'left' },
    '目标在右侧 → 右出左进',
  )
  equal(
    chooseSides({ x: 400, y: 0, width: 160, height: 72 }, { x: 0, y: 0, width: 160, height: 72 }),
    { source: 'left', target: 'right' },
    '目标在左侧 → 左出右进',
  )
  equal(
    chooseSides({ x: 0, y: 0, width: 160, height: 72 }, { x: 0, y: 300, width: 160, height: 72 }),
    { source: 'bottom', target: 'top' },
    '目标在下方 → 下出上进',
  )
  equal(
    chooseSides({ x: 0, y: 300, width: 160, height: 72 }, { x: 0, y: 0, width: 160, height: 72 }),
    { source: 'top', target: 'bottom' },
    '目标在上方 → 上出下进',
  )

  // 连线弹窗的「关系」是多选：已选则取消，未选则追加（保持点选顺序）
  equal(toggleRelationFieldSelection([], 'a'), ['a'], '空选择时点击 → 追加')
  equal(toggleRelationFieldSelection(['a'], 'b'), ['a', 'b'], '多选追加到末尾')
  equal(toggleRelationFieldSelection(['a', 'b'], 'a'), ['b'], '再次点击已选项 → 取消')
  equal(toggleRelationFieldSelection(['a'], 'a'), [], '取消到空是合法的')
  equal(toggleRelationFieldSelection(['b', 'a'], 'c'), ['b', 'a', 'c'], '保持用户点选顺序')

  // 未操作时默认选中第一个候选，避免「连接」按钮一开始就是灰的
  equal(
    effectiveRelationFieldSelection(false, [], ['x', 'y']),
    ['x'],
    '未操作时默认选中第一个',
  )
  equal(
    effectiveRelationFieldSelection(true, [], ['x', 'y']),
    [],
    '用户主动清空后不得再被默认值填回',
  )
  equal(
    effectiveRelationFieldSelection(true, ['y', 'x'], ['x', 'y']),
    ['y', 'x'],
    '保留用户的顺序',
  )
  equal(
    effectiveRelationFieldSelection(true, ['gone', 'x'], ['x']),
    ['x'],
    '候选里已不存在的旧 id 必须被过滤',
  )
  equal(
    effectiveRelationFieldSelection(false, [], []),
    [],
    '没有候选时默认值为空（按钮禁用）',
  )

  // Manual graph connections may only reuse a relation field that permits the other category.
  const schema = snapshot.schema
  equal(
    relationConnectCandidates(schema, 'catalog_alpha', 'catalog_beta').map((item) => item.id),
    ['field_relation'],
  )
  equal(
    relationConnectCandidates(schema, 'catalog_alpha', 'catalog_beta', new Set(['field_relation'])),
    [],
    '已存在的连线字段不得再次作为候选',
  )
  equal(
    relationConnectCandidates(schema, 'catalog_beta', 'catalog_alpha'),
    [],
    '其它分类的字段不得跨分类使用',
  )
  const restricted = buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      {
        ...field('field_restricted', 'catalog_alpha'),
        targetDefinitionIds: ['catalog_beta'],
      },
      {
        ...field('field_hidden', 'catalog_alpha'),
        targetDefinitionIds: ['catalog_beta'],
        deleted: true,
      },
      {
        ...field('field_text', 'catalog_alpha'),
        type: 'text',
      },
    ],
    relationDefinitions: [],
    entries,
    entryRelations: [],
  })
  equal(
    relationConnectCandidates(restricted.schema, 'catalog_alpha', 'catalog_beta').map((item) => item.id),
    ['field_restricted'],
    '目标受限字段匹配时保留，已删除与非关系字段必须排除',
  )
  equal(
    relationConnectCandidates(restricted.schema, 'catalog_alpha', 'catalog_empty'),
    [],
    '目标不在字段允许范围内时不得作为候选',
  )

  // 手动连线：只有对方分类也有同名关系字段时，才向对方字段补上源对象。
  const forwardField = {
    ...field('field_alpha_a', 'catalog_alpha'),
    label: 'a',
    targetDefinitionIds: ['catalog_beta'],
  }
  const reciprocalField = {
    ...field('field_beta_a', 'catalog_beta'),
    label: 'a',
    targetDefinitionIds: ['catalog_alpha'],
  }
  const reciprocalSchema = buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      forwardField,
      reciprocalField,
      { ...field('field_beta_b', 'catalog_beta'), label: 'b' },
    ],
    relationDefinitions: [],
    entries,
    entryRelations: [],
  }).schema
  equal(
    sameNameRelationField(
      reciprocalSchema,
      forwardField,
      'catalog_beta',
      'catalog_alpha',
    )?.id,
    'field_beta_a',
    'AB 都有 a 时，应找到 B 的 a 字段并写入 A',
  )
  const sharedTemplateField = {
    ...field('field_shared_a', 'catalog_alpha'),
    label: 'a',
    targetDefinitionIds: ['catalog_alpha'],
  }
  equal(
    sameNameRelationField(
      { fieldDefinitions: [sharedTemplateField] },
      sharedTemplateField,
      'catalog_alpha',
      'catalog_alpha',
    )?.id,
    'field_shared_a',
    '同一分类的两个对象共用字段定义时，也必须向对方的 a 字段补写对象',
  )
  equal(
    sameNameRelationField(
      restricted.schema,
      restricted.schema.fieldDefinitionById.get('field_restricted')!,
      'catalog_beta',
      'catalog_alpha',
    ),
    undefined,
    'B 没有同名字段时，只写 A，不改 B',
  )
  const wrongTargetSchema = buildProjectionSnapshot({
    definitions,
    fieldDefinitions: [
      forwardField,
      { ...reciprocalField, targetDefinitionIds: ['catalog_empty'] },
    ],
    relationDefinitions: [],
    entries,
    entryRelations: [],
  }).schema
  equal(
    sameNameRelationField(
      wrongTargetSchema,
      forwardField,
      'catalog_beta',
      'catalog_alpha',
    ),
    undefined,
    '同名但不允许关联 A 分类时，不得写入 B',
  )

  // Positions must survive relation add/delete: only the layout input changes, not the cache.
  clearPositions()
  const firstId = graph.nodes[0]?.id ?? ''
  const layoutA = computeForceLayout(graph.nodes, graph.edges)
  const layoutB = computeForceLayout(graph.nodes, graph.edges.slice(0, -1))
  const stored = layoutA.get(firstId)
  if (stored !== undefined) {
    rememberPosition(firstId, stored)
    equal(readPosition(firstId), stored)
    ok(hasPosition(firstId))
    // A later recompute (different edge set) must not move a card that already has a position.
    void layoutB
    equal(readPosition(firstId), stored)
  }
  rememberPosition('stale-node', { x: 1, y: 2 })
  prunePositions(new Set(graph.nodes.map((node) => node.id)))
  ok(!hasPosition('stale-node'))
  ok(hasPosition(firstId))
  clearPositions()
  equal(positionCount(), 0)

  console.log(`relation graph check: passed (${assertions} assertions)`)
}

main()
