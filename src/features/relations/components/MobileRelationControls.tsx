'use client'

import { Minus, Plus, RefreshCw } from 'lucide-react'
import { Panel } from '@xyflow/react'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { ROUND_ITEM } from '@/lib/ui-tokens'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import type { GraphDefinitionFilter } from '../types'
import { MIN_ZOOM } from './relation-graph-utils'

interface RelationControlsProps {
  definitionFilters: readonly GraphDefinitionFilter[]
  hiddenDefinitionIds: ReadonlySet<string>
  onToggleDefinition: (definitionId: string) => void
  zoom: number
  onZoomChange: (value: number) => void
  onRelayout: () => void
}

function RelationFilterButtons({
  definitionFilters,
  hiddenDefinitionIds,
  onToggleDefinition,
}: Pick<RelationControlsProps, 'definitionFilters' | 'hiddenDefinitionIds' | 'onToggleDefinition'>) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto">
      {definitionFilters.map((definition) => {
        const visible = !hiddenDefinitionIds.has(definition.id)
        return (
          <button
            key={definition.id}
            type="button"
            aria-pressed={visible}
            onClick={() => onToggleDefinition(definition.id)}
            className={`flex h-7 shrink-0 items-center gap-1 px-1.5 text-[11px] transition-colors md:h-auto md:px-2 md:py-0.5 md:text-xs ${ROUND_ITEM} ${
              visible
                ? 'border border-line-hover bg-[var(--oc-hover)] text-ink'
                : 'text-ink-faint hover:text-ink-muted active:bg-[var(--oc-hover)]'
            }`}
          >
            <CategoryIcon name={definition.icon ?? 'Box'} size={13} />
            <span>{catalogDisplayName(definition)}</span>
            <span className="text-ink-faint">{definition.entryCount}</span>
          </button>
        )
      })}
    </div>
  )
}

function ZoomSlider({ zoom, onZoomChange }: Pick<RelationControlsProps, 'zoom' | 'onZoomChange'>) {
  const zoomValue = Math.round(zoom * 100)
  const handleZoom = (value: number) => {
    const min = Math.round(MIN_ZOOM * 100)
    onZoomChange(Math.max(min, Math.min(200, value)))
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        aria-label="缩小"
        onClick={() => handleZoom(zoomValue - 10)}
        className={`flex h-6 w-6 items-center justify-center text-ink-faint transition-colors hover:text-ink active:bg-[var(--oc-hover)] ${ROUND_ITEM}`}
      >
        <Minus size={14} strokeWidth={2} />
      </button>
      <input
        type="range"
        aria-label="缩放"
        min={Math.round(MIN_ZOOM * 100)}
        max={200}
        step={1}
        value={zoomValue}
        onChange={(event) => handleZoom(Number(event.target.value))}
        className="h-6 w-24 cursor-pointer appearance-none bg-transparent
          [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-line
          [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:h-3.5
          [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink-muted
          [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-line
          [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line
          [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full
          [&::-moz-range-thumb]:bg-ink-muted [&::-moz-range-thumb]:border-0"
      />
      <button
        type="button"
        aria-label="放大"
        onClick={() => handleZoom(zoomValue + 10)}
        className={`flex h-6 w-6 items-center justify-center text-ink-faint transition-colors hover:text-ink active:bg-[var(--oc-hover)] ${ROUND_ITEM}`}
      >
        <Plus size={14} strokeWidth={2} />
      </button>
    </div>
  )
}

function RelayoutButton({ onRelayout }: Pick<RelationControlsProps, 'onRelayout'>) {
  return (
    <button
      type="button"
      onClick={onRelayout}
      aria-label="重新布局"
      title="重新布局"
      className={`flex h-7 w-7 shrink-0 items-center justify-center text-ink-faint transition-colors hover:text-ink active:bg-[var(--oc-hover)] md:h-6 md:w-6 ${ROUND_ITEM}`}
    >
      <RefreshCw size={14} strokeWidth={2} />
    </button>
  )
}

export function MobileRelationControls(props: RelationControlsProps) {
  return (
    <div className="fixed left-0 right-0 top-[calc(60px+var(--safe-top))] z-30 flex h-10 items-center justify-between gap-2 border-b border-line/50 bg-paper-alt/85 px-4 backdrop-blur-lg md:hidden">
      <div className="flex min-w-0 items-center gap-1">
        <RelationFilterButtons {...props} />
        <RelayoutButton onRelayout={props.onRelayout} />
      </div>
      <ZoomSlider zoom={props.zoom} onZoomChange={props.onZoomChange} />
    </div>
  )
}

export function DesktopRelationPanel(props: RelationControlsProps) {
  return (
    <Panel position="top-left" className="float-shadow m-3 flex max-w-[calc(100%-24px)] items-center gap-4 rounded-control border border-line bg-paper/85 px-3 py-2 backdrop-blur-lg max-md:hidden">
      <RelationFilterButtons {...props} />
      <ZoomSlider zoom={props.zoom} onZoomChange={props.onZoomChange} />
      <RelayoutButton onRelayout={props.onRelayout} />
    </Panel>
  )
}
