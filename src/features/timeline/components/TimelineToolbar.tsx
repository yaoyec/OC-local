'use client'

import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { BTN_QUIET, PAGE_TITLE } from '@/lib/ui-tokens'
import { MobileFilterBar } from '@/components/layout/MobileFilterBar'
import { MAX_ZOOM_RATIO } from '../constants'

interface TimelineToolbarProps {
  filterMajor: boolean
  setFilterMajor: (value: boolean) => void
  showNav: boolean
  onPrev: () => void
  onNext: () => void
  isFirst: boolean
  isLast: boolean
  showZoom: boolean
  zoomRatio: number
  onZoomChange: (value: number) => void
  onZoomCommit: (value: number) => void
  /** 传入即显示「＋ 时期」入口 */
  onAddPeriod?: (() => void) | undefined
}

export function TimelineToolbar({
  filterMajor,
  setFilterMajor,
  showNav,
  onPrev,
  onNext,
  isFirst,
  isLast,
  showZoom,
  zoomRatio,
  onZoomChange,
  onZoomCommit,
  onAddPeriod,
}: TimelineToolbarProps) {
  return (
    <>
      <div className="max-md:hidden flex h-12 items-center justify-between sticky top-0 z-10 border-b border-line px-6 bg-paper/85 backdrop-blur-lg">
        <div className="flex items-center gap-3">
          <h2 className={PAGE_TITLE}>时间线</h2>
          <div className="-mx-1.5 ml-1 flex items-center gap-1">
            <button
              onClick={() => setFilterMajor(true)}
              className={`h-8 px-1.5 text-[13px] transition-colors ${
                filterMajor ? 'text-ink' : 'text-ink-faint hover:text-ink-muted'
              }`}
            >
              大事表
            </button>
            <span className="text-[13px] text-ink-faint/50">/</span>
            <button
              onClick={() => setFilterMajor(false)}
              className={`h-8 px-1.5 text-[13px] transition-colors ${
                !filterMajor ? 'text-ink' : 'text-ink-faint hover:text-ink-muted'
              }`}
            >
              全部条目
            </button>
          </div>
          {showNav ? (
            <>
              <button
                onClick={onPrev}
                disabled={isFirst}
                className={`flex h-8 w-8 items-center justify-center transition-colors ${isFirst ? 'cursor-default text-ink-faint' : 'text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink'}`}
                title="上一个条目"
              >
                <ChevronLeft size={16} strokeWidth={2} />
              </button>
              <button
                onClick={onNext}
                disabled={isLast}
                className={`flex h-8 w-8 items-center justify-center transition-colors ${isLast ? 'cursor-default text-ink-faint' : 'text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink'}`}
                title="下一个条目"
              >
                <ChevronRight size={16} strokeWidth={2} />
              </button>
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {showZoom ? (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-ink-faint">百年</span>
              <input
                type="range"
                min={10}
                max={MAX_ZOOM_RATIO * 100}
                step={1}
                value={Math.round(zoomRatio * 100)}
                onChange={(event) => onZoomChange(Number(event.target.value))}
                onMouseUp={(event) => onZoomCommit(Number((event.target as HTMLInputElement).value))}
                onTouchEnd={(event) => onZoomCommit(Number((event.target as HTMLInputElement).value))}
                className="h-8 w-32 cursor-pointer appearance-none bg-transparent
                  [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-line
                  [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:h-3.5
                  [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-ink-muted
                  [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-line
                  [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line
                  [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:rounded-full
                  [&::-moz-range-thumb]:bg-ink-muted [&::-moz-range-thumb]:border-0"
              />
              <span className="text-[10px] text-ink-faint">年</span>
            </div>
          ) : null}
          {onAddPeriod !== undefined ? (
            <button type="button" onClick={onAddPeriod} className={BTN_QUIET} title="添加时期">
              <Plus size={14} strokeWidth={2} />
              <span>时期</span>
            </button>
          ) : null}
        </div>
      </div>

      <MobileFilterBar>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setFilterMajor(true)}
            className={`h-7 text-[12px] transition-colors ${filterMajor ? 'text-ink' : 'text-ink-faint'}`}
          >
            大事表
          </button>
          <span className="text-[12px] text-ink-faint/50">/</span>
          <button
            onClick={() => setFilterMajor(false)}
            className={`h-7 text-[12px] transition-colors ${!filterMajor ? 'text-ink' : 'text-ink-faint'}`}
          >
            全部条目
          </button>
        </div>
        {onAddPeriod !== undefined ? (
          <button
            type="button"
            onClick={onAddPeriod}
            className="flex h-7 items-center gap-1 text-[12px] text-ink-muted"
          >
            <Plus size={12} strokeWidth={2} />
            时期
          </button>
        ) : null}
      </MobileFilterBar>
    </>
  )
}
