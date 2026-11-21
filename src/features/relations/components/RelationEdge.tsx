'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { BaseEdge, EdgeLabelRenderer, useViewport, type EdgeProps } from '@xyflow/react'
import { X } from 'lucide-react'
import { RELATION_EDGE_DELETE, RELATION_EDGE_LABEL } from '@/lib/ui-tokens'
import { inheritBend, rememberBend } from '../edge-bend-cache'
import type { GraphEdge } from '../types'
import { parallelOffsetVector } from './handle-geometry'

/**
 * 关系线（可拖中点）。
 *
 * 用**二次贝塞尔**而不是 React Flow 默认的三次曲线，是因为二次曲线的 t=0.5 点就是我们要的
 * 中点：给定期望中点 M，控制点 C = 2M − mid₀（mid₀ 为两端直线中点），曲线必然穿过 M。
 * 拖动关系名文字框（没有关系名时退回中点小圆点）→ 记录相对直线中点的偏移
 * （`edge-bend-cache`），节点移动时线仍然跟着走。
 *
 * 同一对节点的多条关系由 `routeEdges` 分配 `parallelOffset`：中点沿垂直方向张开，
 * 两条对称、更多条均匀；关系名始终固定在每条曲线的 t=0.5，重叠时扩大曲线间距。
 */
export function RelationEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps<GraphEdge>) {
  const { zoom } = useViewport()
  const relationIds = data?.relationIds
  const [bend, setBend] = useState(() =>
    data?.initialBend ?? inheritBend(id, relationIds ?? []) ?? { x: 0, y: 0 })
  const dragRef = useRef<{
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)
  const resetRevision = data?.bendResetRevision ?? 0
  const previousResetRevision = useRef(resetRevision)

  useEffect(() => {
    if (previousResetRevision.current === resetRevision) return
    previousResetRevision.current = resetRevision
    if (dragRef.current !== null) return
    setBend({ x: 0, y: 0 })
  }, [resetRevision])

  // 同一对节点之间有多条关系时，中点沿垂直方向向两侧张开；单条时偏移为 0。
  // 端点保持在原手柄上，只有中段错开，所以线头不会离开端点小圆。
  const parallel = parallelOffsetVector(
    { x: sourceX, y: sourceY },
    { x: targetX, y: targetY },
    data?.parallelOffset ?? 0,
  )
  const midX = (sourceX + targetX) / 2
  const midY = (sourceY + targetY) / 2
  const anchorX = midX + bend.x + parallel.x
  const anchorY = midY + bend.y + parallel.y
  // 二次贝塞尔控制点：保证 t=0.5 落在期望中点
  const controlX = 2 * anchorX - midX
  const controlY = 2 * anchorY - midY
  const path = `M ${sourceX},${sourceY} Q ${controlX},${controlY} ${targetX},${targetY}`
  // `anchor` 就是这条二次贝塞尔的 t=0.5；关系名不得再独立偏移。
  const labelX = anchorX
  const labelY = anchorY
  const relation = data?.relation ?? ''
  const deleteRelation = data?.onDelete

  const handleDelete = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (relationIds === undefined || relationIds.length === 0) return
    deleteRelation?.(relationIds)
  }, [deleteRelation, relationIds])

  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: bend.x,
      originY: bend.y,
    }
  }, [bend.x, bend.y])

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag === null) return
    event.preventDefault()
    event.stopPropagation()
    // 屏幕位移 ÷ 缩放 = 画布位移；关系名就是曲线中点，二者一比一跟随。
    const scale = zoom
    setBend({
      x: drag.originX + (event.clientX - drag.startX) / scale,
      y: drag.originY + (event.clientY - drag.startY) / scale,
    })
  }, [zoom])

  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.releasePointerCapture(event.pointerId)
    dragRef.current = null
    setBend((current) => {
      rememberBend(id, current)
      for (const relationId of relationIds ?? []) rememberBend(relationId, current)
      return current
    })
  }, [id, relationIds])

  /** 关系名整块也能拖线；删除按钮自己处理点击，不启动拖拽。 */
  const handleLabelPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('button') !== null) return
    handlePointerDown(event)
  }, [handlePointerDown])

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        className="!stroke-line-hover"
      />
      <EdgeLabelRenderer>
        {relation ? (
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
              touchAction: 'none',
            }}
            className={RELATION_EDGE_LABEL}
            onPointerDown={handleLabelPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            title="拖动调整关系线"
          >
            {relation}
            <button
              type="button"
              className={RELATION_EDGE_DELETE}
              onPointerDown={(event) => event.stopPropagation()}
             onClick={handleDelete}
              disabled={deleteRelation === undefined || relationIds === undefined || relationIds.length === 0}
              aria-label={`删除关系：${relation}`}
              title="删除关系"
            >
              <X size={10} strokeWidth={2} />
            </button>
          </div>
        ) : (
          // 没有关系名时才保留中点小圆点；有文字时文字框本身就是拖拽柄
          <div
            className="nodrag nopan absolute flex cursor-grab items-center justify-center active:cursor-grabbing"
            style={{
              transform: `translate(-50%, -50%) translate(${anchorX}px,${anchorY}px)`,
              pointerEvents: 'all',
              touchAction: 'none',
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            role="button"
            tabIndex={-1}
            aria-label="拖动调整关系线"
            title="拖动调整关系线"
          >
            <span className="block h-2 w-2 rounded-full border border-line-hover bg-paper" />
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  )
}
