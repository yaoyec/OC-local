'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import type { EntryReference } from '@/lib/encyclopedia/types'
import { ADD_ACTION, CHIP, MENU, MENU_ITEM_BASE } from '@/lib/ui-tokens'
import { placeRelationMenu } from '../relation-menu-placement'
import type { EncyclopediaRelationOption } from '../types'

export interface CatalogRelationSelectorProps {
  options: EncyclopediaRelationOption[]
  value: EntryReference[]
  onChange: (value: EntryReference[]) => void
  onNavigate?: (id: string) => void
  maxItems?: number
}

/** String-id relation selector whose menu always portals to the global overlay root. */
export function CatalogRelationSelector({
  options,
  value,
  onChange,
  onNavigate,
  maxItems,
}: CatalogRelationSelectorProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [position, setPosition] = useState({ left: 0, top: 0, width: 220, maxHeight: 320 })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const selectedIds = useMemo(
    () => new Set(value.flatMap((reference) => reference.entryId ?? [])),
    [value],
  )
  const selected = value.map((reference) => {
    const option = options.find((candidate) => candidate.id === reference.entryId)
    return {
      reference,
      // 实时标题优先：目标条目改名后，这里要立刻跟着变，而不是显示选择当时的旧快照。
      label: option?.label ?? reference.label ?? reference.unresolved?.targetLabel ?? reference.entryId ?? '',
    }
  })
  const filtered = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (rect !== undefined) {
      setPosition(placeRelationMenu(
        { left: rect.left, top: rect.top, bottom: rect.bottom, width: rect.width },
        { width: window.innerWidth, height: window.innerHeight },
      ))
    }
    setSearch('')
    setOpen(true)
  }

  const select = (option: EncyclopediaRelationOption) => {
    const reference: EntryReference = { entryId: option.id, label: option.label }
    onChange(maxItems === 1 ? [reference] : [...value, reference])
    setOpen(false)
  }

  const isFull = maxItems !== undefined && value.length >= maxItems

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {selected.map(({ reference, label }, index) => (
        <span key={reference.entryId ?? `${label}-${index}`} className={`${CHIP} text-ink`}>
          <button
            type="button"
            onClick={() => {
              if (reference.entryId !== undefined) onNavigate?.(reference.entryId)
            }}
            className="transition-colors hover:text-ink"
          >
            {label}
          </button>
          <button
            type="button"
            onClick={() => onChange(value.filter((_, valueIndex) => valueIndex !== index))}
            className="ml-0.5 shrink-0 text-ink-faint transition-colors hover:text-error"
            aria-label={`移除 ${label}`}
          >
            <X size={11} strokeWidth={2} />
          </button>
        </span>
      ))}

      <button ref={triggerRef} type="button" onClick={openMenu} className={ADD_ACTION}>
        <Plus size={12} strokeWidth={2} />
        <span>{isFull ? '更换' : maxItems === 1 ? '选择' : '添加'}</span>
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              className={`pointer-events-auto fixed z-[80] flex flex-col overflow-hidden ${MENU}`}
              style={{
                left: position.left,
                top: position.top,
                width: position.width,
                maxHeight: position.maxHeight,
              }}
              data-overlay
            >
              <input
                autoFocus
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setOpen(false)
                }}
                placeholder="搜索"
                className="mx-3 h-7 w-[calc(100%-1.5rem)] shrink-0 border-b border-line bg-transparent text-[12px] text-ink placeholder:text-ink-faint focus:border-line-hover focus:outline-none"
              />
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {filtered.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    disabled={selectedIds.has(option.id) && maxItems !== 1}
                    onClick={() => select(option)}
                    className={`${MENU_ITEM_BASE} text-ink-muted hover:bg-[var(--oc-hover)] hover:text-ink disabled:opacity-40`}
                  >
                    <span>{option.label}</span>
                    {option.subtitle !== undefined ? (
                      <span className="ml-auto text-[11px] text-ink-faint">{option.subtitle}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>,
            document.getElementById('overlay-root') ?? document.body,
          )
        : null}
    </div>
  )
}
