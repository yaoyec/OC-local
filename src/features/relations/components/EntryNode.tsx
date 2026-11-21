'use client'

import { Handle, type NodeProps } from '@xyflow/react'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { NODE_WRAPPER, ROUND_CONTROL } from '@/lib/ui-tokens'
import { NODE_SIDES } from './handle-geometry'
import type { GraphNode } from '../types'

/**
 * 图节点。
 *
 * 四向端点（上 / 右 / 下 / 左），配合 `ConnectionMode.Loose` 使用：
 * 任一侧都能起线也能落线，`routeEdges` 再按两张卡片的相对位置挑最近的一对端点，
 * 所以「卡片只有左右两个点」不再是限制。
 *
 * 端点 id 是边的契约（`routeEdges` 按名字寻址）；改了名字 React Flow 会静默丢弃边。
 */
const HANDLE_CLASS = '!h-2.5 !w-2.5 !border-0 !bg-line-hover'

export function EntryNode({ data }: NodeProps<GraphNode>) {
  return (
    <div className={NODE_WRAPPER}>
      {NODE_SIDES.map((side) => (
        <Handle
          key={side.id}
          id={side.id}
          type="source"
          position={side.position}
          className={HANDLE_CLASS}
        />
      ))}
      <div className={`flex min-h-14 w-36 flex-col justify-center border border-line bg-paper-card px-3 py-2 transition-colors hover:border-line-hover ${ROUND_CONTROL}`}>
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-ink-faint">
          <CategoryIcon name={data.definitionIcon ?? 'Box'} size={13} />
          <span className="truncate">{data.definitionName}</span>
        </span>
        <span className="mt-0.5 truncate text-xs text-ink">{data.label || '未命名条目'}</span>
        {data.subtitle ? (
          <span className="mt-0.5 truncate text-[10px] text-ink-faint">{data.subtitle}</span>
        ) : null}
      </div>
    </div>
  )
}
