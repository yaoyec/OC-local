'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  Panel,
  ReactFlow,
  applyNodeChanges,
  type NodeChange,
  type OnConnect,
  type OnMove,
  type OnNodeDrag,
  type OnReconnect,
  type ReactFlowInstance,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'

import type { EntryRef } from '@/lib/encyclopedia'
import {
  useMoveEntryRelations,
  useSoftDeleteEntryRelations,
} from '@/lib/encyclopedia/hooks/useEncyclopediaSchema'
import { toast } from 'sonner'
import { CENTER_STATE, LOADING_TEXT } from '@/lib/ui-tokens'
import { useGraphData } from '../hooks/useGraphData'
import { computeForceLayout } from '../layout'
import {
  clearPositions,
  hasPosition,
  prunePositions,
  readPosition,
  rememberPosition,
} from '../position-cache'
import { clearBends, inheritedBend, pruneBends, rememberBend } from '../edge-bend-cache'
import type { GraphEdge, GraphNode } from '../types'
import { DesktopRelationPanel, MobileRelationControls } from './MobileRelationControls'
import { FitViewOnLoad, ZoomReader } from './RelationGraphHelpers'
import { RelationConnectDialog } from './RelationConnectDialog'
import { MIN_ZOOM, edgeTypes, nodeTypes, routeEdges } from './relation-graph-utils'

interface RelationGraphProps {
  onNavigate?: (ref: EntryRef) => void
  visible?: boolean
}

function visibleEdges(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): GraphEdge[] {
  const visibleNodeIds = new Set(nodes.map((node) => node.id))
  return edges.filter((edge) => visibleNodeIds.has(edge.source) && visibleNodeIds.has(edge.target))
}

/** Read-only relation view over canonical unified encyclopedia entries and edges. */
export function RelationGraph({ onNavigate, visible = true }: RelationGraphProps) {
  const {
    nodes: rawNodes,
    edges: rawEdges,
    definitionFilters,
    loading,
    error,
    refresh,
  } = useGraphData()
  const moveRelations = useMoveEntryRelations()
  const deleteRelations = useSoftDeleteEntryRelations()
  const [hiddenDefinitionIds, setHiddenDefinitionIds] = useState<Set<string>>(() => new Set())
  const [zoom, setZoom] = useState(1)
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null)
  const [layoutRevision, setLayoutRevision] = useState(0)
  const [positionRevision, setPositionRevision] = useState(0)
  const [connection, setConnection] = useState<{
    sourceEntryId: string
    targetEntryId: string
  } | null>(null)
  const reactFlowRef = useRef<ReactFlowInstance<GraphNode, GraphEdge> | null>(null)
  const wasVisible = useRef(false)
  const draggedAtRef = useRef(0)

  useEffect(() => {
    if (visible && !wasVisible.current) void refresh()
    wasVisible.current = visible
  }, [refresh, visible])

  // Forget positions of entries that no longer exist in the graph at all.
  useEffect(() => {
    prunePositions(new Set(rawNodes.map((node) => node.id)))
  }, [rawNodes])
  const bendReadyEdges = useMemo<GraphEdge[]>(() => rawEdges.map((edge) => {
    const bend = inheritedBend(edge.id, edge.data?.relationIds ?? [])
    if (bend === undefined || edge.data === undefined) return edge
    return { ...edge, data: { ...edge.data, initialBend: bend } }
  }), [rawEdges])

  // 数据刷新可能把单边 `row:` 合成稳定的 `pair:`；先继承旧位置，再清理真正消失的边。
  useEffect(() => {
    for (const edge of bendReadyEdges) {
      if (edge.data?.initialBend !== undefined) rememberBend(edge.id, edge.data.initialBend)
    }
    const edgeIds = new Set(bendReadyEdges.map((edge) => edge.id))
    const relationIds = new Set(bendReadyEdges.flatMap((edge) => edge.data?.relationIds ?? []))
    pruneBends(edgeIds, relationIds)
  }, [bendReadyEdges])

  const filteredNodes = useMemo(
    () => rawNodes.filter((node) => !hiddenDefinitionIds.has(node.data.definitionId)),
    [hiddenDefinitionIds, rawNodes],
  )
  const filteredEdges = useMemo(
    () => visibleEdges(filteredNodes, bendReadyEdges).map((edge) => edge.data === undefined
      ? edge
      : { ...edge, data: { ...edge.data, bendResetRevision: layoutRevision } }),
    [bendReadyEdges, filteredNodes, layoutRevision],
  )
  const layoutedNodes = useMemo(() => {
    void layoutRevision
    void positionRevision
    const missing = filteredNodes.filter((node) => !hasPosition(node.id))
    if (missing.length > 0) {
      // Only new cards are laid out; existing ones keep the position the user left them at.
      const positions = computeForceLayout(filteredNodes, filteredEdges)
      for (const node of filteredNodes) {
        if (hasPosition(node.id)) continue
        rememberPosition(node.id, positions.get(node.id) ?? node.position)
      }
    }
    return filteredNodes.map((node) => ({
      ...node,
      position: readPosition(node.id) ?? node.position,
      draggable: true,
      connectable: true,
    }))
  }, [filteredEdges, filteredNodes, layoutRevision, positionRevision])
  const handleDeleteRelation = useCallback((relationIds: readonly string[]) => {
    if (relationIds.length === 0) return
    void (async () => {
      try {
        await deleteRelations.mutateAsync(relationIds)
      } catch (error) {
        console.error('[RelationGraph] delete relation failed:', error)
        toast.error('删除关系失败')
      }
    })()
  }, [deleteRelations])
  const deletableEdges = useMemo(
    () => filteredEdges.map((edge) => ({
      ...edge,
      data: edge.data === undefined
        ? edge.data
        : { ...edge.data, onDelete: handleDeleteRelation },
    })),
    [filteredEdges, handleDeleteRelation],
  )
  const routedEdges = useMemo(
    () => routeEdges(layoutedNodes, deletableEdges) as GraphEdge[],
    [deletableEdges, layoutedNodes],
  )

  // Controlled nodes need their own state: React Flow reports every pointer move through
  // `onNodesChange`, and dropping those changes makes the card sit still until the drop.
  const [flowNodes, setFlowNodes] = useState<GraphNode[]>(layoutedNodes)
  useEffect(() => {
    // 数据重载 / 重新布局时把新节点集合同步进拖拽状态；拖拽过程中 layoutedNodes 不变，不会打断拖拽
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 单向重置：只有 layoutedNodes 变化时才整体替换
    setFlowNodes(layoutedNodes)
  }, [layoutedNodes])
  const handleNodesChange = useCallback((changes: NodeChange<GraphNode>[]) => {
    setFlowNodes((current) => applyNodeChanges(changes, current) as GraphNode[])
  }, [])

  const connected = useMemo(() => {
    const nodeIds = new Set<string>()
    const edgeIds = new Set<string>()
    if (hoveredNodeId !== null) {
      nodeIds.add(hoveredNodeId)
      for (const edge of routedEdges) {
        if (edge.source === hoveredNodeId || edge.target === hoveredNodeId) {
          nodeIds.add(edge.source)
          nodeIds.add(edge.target)
          edgeIds.add(edge.id)
        }
      }
    }
    return { nodeIds, edgeIds }
  }, [hoveredNodeId, routedEdges])

  const displayNodes = useMemo(() => hoveredNodeId === null
    ? flowNodes
    : flowNodes.map((node) => ({
        ...node,
        style: { ...node.style, opacity: connected.nodeIds.has(node.id) ? 1 : 0.2 },
      })), [connected.nodeIds, flowNodes, hoveredNodeId])
  const displayEdges = useMemo(() => hoveredNodeId === null
    ? routedEdges
    : routedEdges.map((edge) => ({
        ...edge,
        style: { ...edge.style, opacity: connected.edgeIds.has(edge.id) ? 1 : 0.1 },
      })), [connected.edgeIds, hoveredNodeId, routedEdges])

  const toggleDefinition = useCallback((definitionId: string) => {
    setHiddenDefinitionIds((current) => {
      const next = new Set(current)
      if (next.has(definitionId)) next.delete(definitionId)
      else next.add(definitionId)
      return next
    })
  }, [])
  const handleZoomChange = useCallback((value: number) => {
    reactFlowRef.current?.zoomTo(value / 100, { duration: 0 })
  }, [])
  const handleInstance = useCallback((instance: ReactFlowInstance<GraphNode, GraphEdge>) => {
    reactFlowRef.current = instance
  }, [])
  const handleMove = useCallback<OnMove>((_event, viewport) => {
    setZoom(viewport.zoom)
  }, [])
  const handleRelayout = useCallback(() => {
    clearPositions()
    clearBends()
    setLayoutRevision((revision) => revision + 1)
    window.requestAnimationFrame(() => {
      void reactFlowRef.current?.fitView({ padding: 0.2, duration: 200, minZoom: MIN_ZOOM })
    })
  }, [])
  const handleNodeDragStop = useCallback<OnNodeDrag<GraphNode>>((_event, node) => {
    draggedAtRef.current = Date.now()
    rememberPosition(node.id, { x: node.position.x, y: node.position.y })
    // Re-render so the controlled `nodes` array carries the dropped position instead of snapping back.
    setPositionRevision((revision) => revision + 1)
  }, [])
  /** Dragging must not open the card: a finished drag still emits a click. */
  const handleNodeClick = useCallback((_event: React.MouseEvent, node: GraphNode) => {
    if (Date.now() - draggedAtRef.current < 250) return
    onNavigate?.({ ...node.data.ref })
  }, [onNavigate])
  const handleConnect = useCallback<OnConnect>((params) => {
    if (params.source === params.target) return
    setConnection({ sourceEntryId: params.source, targetEntryId: params.target })
  }, [])

  /**
   * 拖动连线端点：关系字段 / 语义不变，全部底层行在同一事务内改接。
   * `relationRows` 保留每行原始方向，因此不依赖 `relationIds` 的数组顺序。
   */
  const handleReconnect = useCallback<OnReconnect>((oldEdge, connection) => {
    const relationEdge = oldEdge as GraphEdge
    const rows = relationEdge.data?.relationRows
    if (rows == null || rows.length === 0) return
    if (connection.source === connection.target) return
    const oldSource = relationEdge.source
    const oldTarget = relationEdge.target

    void (async () => {
      try {
        await moveRelations.mutateAsync(rows.map((row) => {
          const reversed = row.sourceEntryId === oldTarget && row.targetEntryId === oldSource
          return {
            id: row.id,
            sourceEntryId: reversed ? connection.target : connection.source,
            targetEntryId: reversed ? connection.source : connection.target,
          }
        }))
      } catch (error) {
        console.error('[RelationGraph] reconnect relation failed:', error)
        toast.error('改接连线失败')
      }
    })()
  }, [moveRelations])

  if (loading) {
    return <div className={CENTER_STATE}><span className={LOADING_TEXT}>加载中…</span></div>
  }
  if (error !== null) {
    return <div className={CENTER_STATE}><span className="text-sm text-danger">{error}</span></div>
  }
  if (rawNodes.length === 0) {
    return <div className={CENTER_STATE}><span className="font-serif text-sm text-ink-faint">暂无条目</span></div>
  }

  const controlProps = {
    definitionFilters,
    hiddenDefinitionIds,
    onToggleDefinition: toggleDefinition,
    zoom,
    onZoomChange: handleZoomChange,
    onRelayout: handleRelayout,
  }

  return (
    <div className="relative h-full w-full max-md:pt-10">
      <ReactFlow<GraphNode, GraphEdge>
        nodes={displayNodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable
        nodesConnectable
        connectionMode={ConnectionMode.Loose}
        elementsSelectable={false}
        deleteKeyCode={null}
        minZoom={MIN_ZOOM}
        maxZoom={2}
        onMove={handleMove}
        onNodesChange={handleNodesChange}
        onConnect={handleConnect}
        onReconnect={handleReconnect}
        onNodeDragStop={handleNodeDragStop}
        onNodeMouseEnter={(_event, node) => setHoveredNodeId(node.id)}
        onNodeMouseLeave={() => setHoveredNodeId(null)}
        onNodeClick={handleNodeClick}
        fitView
        fitViewOptions={{ padding: 0.3, minZoom: MIN_ZOOM }}
        proOptions={{ hideAttribution: true }}
      >
        <ZoomReader<GraphNode, GraphEdge> onInstance={handleInstance} />
        <FitViewOnLoad ready={displayNodes.length > 0} />
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--color-line)" />
        <MiniMap
          pannable
          zoomable
          nodeColor="var(--color-paper-card)"
          nodeStrokeColor="var(--color-line-hover)"
          maskColor="color-mix(in srgb, var(--color-paper) 85%, transparent)"
          className="!rounded-item !border !border-line !bg-paper"
        />
        {displayNodes.length === 0 ? (
          <Panel position="top-center" className="rounded-control border border-line bg-paper/85 px-3 py-2 text-sm text-ink-faint backdrop-blur-lg">
            当前筛选下没有条目
          </Panel>
        ) : null}
        <DesktopRelationPanel {...controlProps} />
      </ReactFlow>
      <MobileRelationControls {...controlProps} />
      {connection === null ? null : (
        <RelationConnectDialog
          key={`${connection.sourceEntryId}->${connection.targetEntryId}`}
          connection={connection}
          onClose={() => setConnection(null)}
        />
      )}
    </div>
  )
}
