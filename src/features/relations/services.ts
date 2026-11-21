import type {
  EncyclopediaProjectionSchema,
  EncyclopediaProjectionSnapshot,
  ProjectedEntryRelation,
} from '@/lib/encyclopedia'
import type { FieldDefinition } from '@/lib/encyclopedia/types'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import type {
  GraphData,
  GraphDefinitionFilter,
  GraphEdge,
  GraphNode,
} from './types'

function relationLabel(relation: ProjectedEntryRelation): string {
  return relation.relation
    ?? relation.relationDefinitionLabel
    ?? relation.fieldLabel
    ?? ''
}

/**
 * Relation fields that a manual graph drag may use from `sourceDefinitionId` to `targetDefinitionId`.
 * Pure so the dialog and its regression share one rule set.
 */
export function relationConnectCandidates(
  schema: EncyclopediaProjectionSchema,
  sourceDefinitionId: string,
  targetDefinitionId: string,
  connectedFieldIds: ReadonlySet<string> = new Set(),
): FieldDefinition[] {
  return schema.fieldDefinitions.filter((field) =>
    !field.deleted
    && field.type === 'relation'
    && field.encyclopediaDefinitionId === sourceDefinitionId
    && !connectedFieldIds.has(field.id)
    && (field.targetDefinitionIds === undefined
      || field.targetDefinitionIds.length === 0
      || field.targetDefinitionIds.includes(targetDefinitionId)))
}

/**
 * 找「对方分类里与 `field` 同名的关系字段」，用于手动连线后同时写入对方。
 *
 * 规则来自产品口径：
 * - A 有 a、B 没有 a → 只在 A 的 a 中加入 B，不动 B；
 * - A 有 a、B 也有 a → 在双方的 a 中各自加入对方。
 *
 * 「同名」按 label 去空白后精确比较。还要求该字段允许关联源分类：
 * 否则会出现「B 的『敌人』本来只允许关联国家，却被写进了一个角色」。
 * 同分类的 A/B 共用同一个字段定义 id，这种情况也算双方都有该字段。
 */
export function sameNameRelationField(
  schema: {
    fieldDefinitions: readonly FieldDefinition[]
  },
  field: FieldDefinition,
  targetDefinitionId: string | undefined,
  sourceDefinitionId: string | undefined,
): FieldDefinition | undefined {
  if (targetDefinitionId === undefined || sourceDefinitionId === undefined) return undefined
  const label = field.label.trim()
  if (label === '') return undefined
  return schema.fieldDefinitions.find((candidate) =>
    !candidate.deleted
    && candidate.type === 'relation'
    && candidate.encyclopediaDefinitionId === targetDefinitionId
    && candidate.label.trim() === label
    && (candidate.targetDefinitionIds === undefined
      || candidate.targetDefinitionIds.length === 0
      || candidate.targetDefinitionIds.includes(sourceDefinitionId)),
  )
}

/**
 * 多选关系字段：已选则取消，未选则追加到末尾（保持用户点选顺序）。
 * 纯函数，供连线弹窗与回归共用。
 */
export function toggleRelationFieldSelection(
  current: readonly string[],
  fieldId: string,
): string[] {
  return current.includes(fieldId)
    ? current.filter((id) => id !== fieldId)
    : [...current, fieldId]
}

/**
 * 连线弹窗里实际生效的选中字段。
 *
 * 用户还没动过时默认选中**第一个候选**：「连接」按钮如果一开始就禁用、
 * 而弹窗里又没提示要先点 chip，表现出来的就是「按钮点了没反应」。
 * 一旦用户操作过（包括把选择全部取消），就完全按他的选择来 —— 允许为空。
 * 同时过滤掉已不在候选里的旧 id（分类模板可能在弹窗打开期间变化）。
 */
export function effectiveRelationFieldSelection(
  touched: boolean,
  picked: readonly string[],
  availableIds: readonly string[],
): string[] {
  if (!touched) return availableIds.slice(0, 1)
  return picked.filter((id) => availableIds.includes(id))
}

interface IndexedGraphEdge {
  edge: GraphEdge
  index: number
}

function endpointPairKey(edge: GraphEdge): string {
  return [edge.source, edge.target].sort().join('\u0000')
}

/**
 * 自动互写以字段同名为契约，因此多重关系也按字段名一一配对。
 * 字段定义已丢失的旧数据回落到展示名；仍无法识别时只走单对旧数据兼容。
 */
function explicitPairKey(edge: GraphEdge): string | undefined {
  const logicalRelationId = edge.data?.logicalRelationId
  return logicalRelationId === undefined ? undefined : `logical:${logicalRelationId}`
}

function reciprocalMatchKey(edge: GraphEdge): string | undefined {
  const fieldLabel = edge.data?.fieldLabel?.trim()
  if (fieldLabel) return `field-label:${fieldLabel}`
  const relation = edge.data?.relation.trim()
  if (relation) return `relation-label:${relation}`
  const fieldDefinitionId = edge.data?.fieldDefinitionId
  return fieldDefinitionId ? `field-id:${fieldDefinitionId}` : undefined
}

function encodedRowPairId(firstId: string, secondId: string): string {
  return `legacy-pair:${JSON.stringify([firstId, secondId].sort())}`
}

function reciprocalEdgeId(first: GraphEdge, second: GraphEdge): string {
  const logicalRelationId = first.data?.logicalRelationId
  if (logicalRelationId !== undefined && logicalRelationId === second.data?.logicalRelationId) {
    return `pair:${JSON.stringify(logicalRelationId)}`
  }
  const firstRowId = first.data?.relationIds[0] ?? first.id
  const secondRowId = second.data?.relationIds[0] ?? second.id
  return encodedRowPairId(firstRowId, secondRowId)
}

function mergeReciprocalPair(forward: GraphEdge, reverse: GraphEdge): GraphEdge {
  const forwardLabel = forward.data?.relation ?? ''
  const reverseLabel = reverse.data?.relation ?? ''
  const id = reciprocalEdgeId(forward, reverse)
  return {
    ...forward,
    id,
    data: {
      ...forward.data,
      relation: forwardLabel || reverseLabel,
      relationId: id,
      // 合并边代表两条关系行：删除或改接时必须一起处理。
      relationIds: [
        ...(forward.data?.relationIds ?? [forward.id]),
        ...(reverse.data?.relationIds ?? [reverse.id]),
      ],
      relationRows: [
        ...(forward.data?.relationRows ?? []),
        ...(reverse.data?.relationRows ?? []),
      ],
      reciprocalPair: true,
    } as GraphEdge['data'],
  }
}

/**
 * 双方互相写入的关系行合并成一条线。
 *
 * 同一对对象可以同时有多种关系；每一种同名关系分别把两条存储行配成一条线，
 * 不能因为这个节点对有第三条关系就放弃整个节点对的合并。合并 id 只由这一对
 * 存储行组成，所以后来新增另一种关系时，已有线的 React Flow 身份与手动弯曲位置不变。
 *
 * 单边存储仍可保留，但关系图不表达方向。
 */
function mergeReciprocalEdges(edges: readonly GraphEdge[]): GraphEdge[] {
  const byPair = new Map<string, IndexedGraphEdge[]>()
  edges.forEach((edge, index) => {
    const key = endpointPairKey(edge)
    const bucket = byPair.get(key)
    const indexed = { edge, index }
    if (bucket === undefined) byPair.set(key, [indexed])
    else bucket.push(indexed)
  })

  const output: IndexedGraphEdge[] = []
  for (const bucket of byPair.values()) {
    const first = bucket[0]?.edge
    if (first === undefined) continue
    // 手动连线禁止自连；旧数据里的自连也没有可辨认的“另一方向”，保持原样。
    if (first.source === first.target) {
      output.push(...bucket)
      continue
    }

    const [canonicalSource] = [first.source, first.target].sort()
    const forward = bucket.filter(({ edge }) => edge.source === canonicalSource)
    const reverse = bucket.filter(({ edge }) => edge.source !== canonicalSource)
    const usedReverse = new Set<number>()
    const pairedForward = new Set<number>()
    const pairs: Array<{ forward: IndexedGraphEdge; reverse: IndexedGraphEdge }> = []

    const pairMatching = (
      keyOf: (edge: GraphEdge) => string | undefined,
      candidates: readonly IndexedGraphEdge[],
    ): void => {
      for (const candidate of candidates) {
        if (pairedForward.has(candidate.index)) continue
        const key = keyOf(candidate.edge)
        if (key === undefined) continue
        const reverseIndex = reverse.findIndex((item, index) =>
          !usedReverse.has(index) && keyOf(item.edge) === key)
        if (reverseIndex < 0) continue
        const counterpart = reverse[reverseIndex]
        if (counterpart === undefined) continue
        pairedForward.add(candidate.index)
        usedReverse.add(reverseIndex)
        pairs.push({ forward: candidate, reverse: counterpart })
      }
    }

    const explicitForwardCounts = new Map<string, number>()
    const explicitReverseCounts = new Map<string, number>()
    for (const item of forward) {
      const key = explicitPairKey(item.edge)
      if (key !== undefined) explicitForwardCounts.set(key, (explicitForwardCounts.get(key) ?? 0) + 1)
    }
    for (const item of reverse) {
      const key = explicitPairKey(item.edge)
      if (key !== undefined) explicitReverseCounts.set(key, (explicitReverseCounts.get(key) ?? 0) + 1)
    }
    const validExplicitPairKey = (edge: GraphEdge): string | undefined => {
      const key = explicitPairKey(edge)
      return key !== undefined
        && explicitForwardCounts.get(key) === 1
        && explicitReverseCounts.get(key) === 1
        ? key
        : undefined
    }

    pairMatching(validExplicitPairKey, forward)
    pairMatching(
      (edge) => explicitPairKey(edge) === undefined ? reciprocalMatchKey(edge) : undefined,
      forward,
    )

    const remainingForward = forward.filter((item) => !pairedForward.has(item.index))
    const remainingReverse = reverse.filter((_item, index) => !usedReverse.has(index))
    // 兼容旧版本只有一来一回、但字段或展示名已经改得不一致的数据。
    if (forward.length === 1 && reverse.length === 1
      && remainingForward.length === 1 && remainingReverse.length === 1) {
      const legacyForward = remainingForward[0]
      const legacyReverse = remainingReverse[0]
      if (legacyForward !== undefined && legacyReverse !== undefined) {
        pairedForward.add(legacyForward.index)
        const reverseIndex = reverse.indexOf(legacyReverse)
        if (reverseIndex >= 0) usedReverse.add(reverseIndex)
        pairs.push({ forward: legacyForward, reverse: legacyReverse })
      }
    }

    for (const pair of pairs) {
      output.push({
        index: Math.min(pair.forward.index, pair.reverse.index),
        edge: mergeReciprocalPair(pair.forward.edge, pair.reverse.edge),
      })
    }
    output.push(...forward.filter((item) => !pairedForward.has(item.index)))
    output.push(...reverse.filter((_item, index) => !usedReverse.has(index)))
  }

  return output
    .sort((left, right) => left.index - right.index)
    .map(({ edge }) => edge)
}

/**
 * Builds the read-only relation graph from one unified projection snapshot.
 * Only resolved active endpoints become edges; relation row identity is preserved
 * internally even though the graph does not display direction.
 */
export function buildGraphData(snapshot: EncyclopediaProjectionSnapshot): GraphData {
  const nodes = snapshot.entries.map<GraphNode>((entry) => ({
    id: entry.ref.entryId,
    type: 'entryNode',
    position: { x: 0, y: 0 },
    draggable: false,
    connectable: false,
    data: {
      ref: { ...entry.ref },
      label: entry.title,
      definitionId: entry.ref.definitionId,
      definitionName: entry.definition.name ?? '',
      ...(entry.definition.icon === undefined
        ? {}
        : { definitionIcon: entry.definition.icon }),
      ...(entry.summary === undefined ? {} : { subtitle: entry.summary }),
    },
  }))

  const nodeIds = new Set(nodes.map((node) => node.id))
  const relationEdges = snapshot.relations.flatMap<GraphEdge>((relation) => {
    const targetEntryId = relation.targetEntryId
    if (
      relation.source.state !== 'resolved'
      || relation.target.state !== 'resolved'
      || targetEntryId === undefined
      || !nodeIds.has(relation.sourceEntryId)
      || !nodeIds.has(targetEntryId)
    ) {
      return []
    }

    return [{
      id: `row:${JSON.stringify(relation.id)}`,
      source: relation.sourceEntryId,
      target: targetEntryId,
      type: 'relationEdge',
      selectable: false,
      // 端点可拖：拖动线头能改接到别的卡片（语义由关系字段决定，不随端点变化）
      reconnectable: true,
      data: {
        relation: relationLabel(relation),
        relationId: relation.id,
        relationIds: [relation.id],
        fieldDefinitionId: relation.fieldDefinitionId,
        ...(relation.fieldLabel === undefined ? {} : { fieldLabel: relation.fieldLabel }),
        ...(relation.logicalRelationId === undefined ? {} : { logicalRelationId: relation.logicalRelationId }),
        relationRows: [{
          id: relation.id,
          sourceEntryId: relation.sourceEntryId,
          targetEntryId,
        }],
        ...(relation.relationDefinitionId === undefined
          ? {}
          : { relationDefinitionId: relation.relationDefinitionId }),
        ...(relation.meaning === undefined ? {} : { meaning: relation.meaning }),
      },
    }]
  })
  const edges = mergeReciprocalEdges(relationEdges)

  const entryCountByDefinitionId = new Map<string, number>()
  for (const node of nodes) {
    entryCountByDefinitionId.set(
      node.data.definitionId,
      (entryCountByDefinitionId.get(node.data.definitionId) ?? 0) + 1,
    )
  }

  const definitionFilters = snapshot.schema.definitions.flatMap<GraphDefinitionFilter>((definition) => {
    const entryCount = entryCountByDefinitionId.get(definition.id) ?? 0
    return entryCount === 0
      ? []
      : [{
          id: definition.id,
          name: catalogDisplayName(definition),
          ...(definition.icon === undefined ? {} : { icon: definition.icon }),
          entryCount,
        }]
  })

  return { nodes, edges, definitionFilters }
}
