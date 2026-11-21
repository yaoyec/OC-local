import type { Edge, Node } from '@xyflow/react'
import type { EntryRef, ProjectedEntryRelation } from '@/lib/encyclopedia'

/** Generic graph data for one active encyclopedia entry. */
export interface GraphNodeData extends Record<string, unknown> {
  ref: EntryRef
  label: string
  definitionId: string
  definitionName: string
  definitionIcon?: string
  subtitle?: string
}

/** One relation rendered between two graph entries. */
export interface GraphEdgeData extends Record<string, unknown> {
  relation: string
  relationId: string
  onDelete?: (relationIds: readonly string[]) => void
  /**
   * 这条线上真正的关系行 id（双方互相写入时是两条）。
   *
   * `relationId` 是渲染身份（`pair:` / `legacy-pair:` / `row:`），不是数据库行 id；
   * 删除和改接必须按这里逐个处理。
   */
  relationIds: readonly string[]
  /** 底层关系字段，用于同一节点对存在多种关系时准确配对互写行。 */
  fieldDefinitionId?: string
  /** 字段名是自动互写的匹配契约；跨分类时双方的字段 id 本来就不同。 */
  fieldLabel?: string
  relationDefinitionId?: string
  /** 新建互写关系的稳定逻辑 id；用于并行同名关系的精确配对与渲染身份。 */
  logicalRelationId?: string
  /** 每个底层行原本的有向端点，改接合并边时不依赖数组顺序。 */
  relationRows?: readonly {
    id: string
    sourceEntryId: string
    targetEntryId: string
  }[]
  /** 数据刷新导致边 id 合并时，从旧边带到新边的初始弯曲位置。 */
  initialBend?: { x: number; y: number }
  /**
   * 同一对节点之间有多条关系时，这条线在中点处沿垂直方向的偏移（画布 px，可为负）。
   * 由 `routeEdges` 根据关系名尺寸和卡片障碍动态分配：文字始终固定在各自曲线的 t=0.5。
   */
  parallelOffset?: number
  /** 重新布局时递增，通知已挂载的边清零本地弯曲状态。 */
  bendResetRevision?: number
  meaning?: ProjectedEntryRelation['meaning']
  /** 双方互相写入的两条存储行合并成一条关系线时为 true */
  reciprocalPair?: boolean
}

export type GraphNode = Node<GraphNodeData, 'entryNode'>
export type GraphEdge = Edge<GraphEdgeData, 'relationEdge'>

export interface GraphDefinitionFilter {
  id: string
  name: string
  icon?: string
  entryCount: number
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
  definitionFilters: GraphDefinitionFilter[]
}
