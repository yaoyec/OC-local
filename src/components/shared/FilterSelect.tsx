'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { MENU, MENU_ITEM_BASE, ROUND_CONTROL } from '@/lib/ui-tokens'

export type FilterValue = string | number

export interface FilterOption<Value extends FilterValue = FilterValue> {
  value: Value
  label: string
}

interface FilterSelectProps<Value extends FilterValue> {
  value: Value
  onChange: (value: Value) => void
  options: FilterOption<Value>[]
  fallbackLabel: string
  triggerClassName: string
  labelClassName?: string
  chevronSize?: number
}

export function FilterSelect<Value extends FilterValue>({
  value,
  onChange,
  options,
  fallbackLabel,
  triggerClassName,
  labelClassName,
  chevronSize = 14,
}: FilterSelectProps<Value>) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0 })
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const currentLabel = options.find((option) => option.value === value)?.label ?? fallbackLabel

  useLayoutEffect(() => {
    if (!open || buttonRef.current === null) return
    const rect = buttonRef.current.getBoundingClientRect()
    setPosition({ top: rect.bottom + 4, left: rect.left, width: rect.width })
  }, [open])

  useEffect(() => {
    if (!open) return
    const closeOnPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', closeOnPointerDown)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      window.removeEventListener('pointerdown', closeOnPointerDown)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`${triggerClassName} ${ROUND_CONTROL}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={labelClassName}>{currentLabel}</span>
        <ChevronDown size={chevronSize} strokeWidth={2} className="shrink-0 text-ink-faint" />
      </button>
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="listbox"
              className={`pointer-events-auto ${MENU} z-[100] max-h-72 overflow-y-auto`}
              style={{
                position: 'fixed',
                top: position.top,
                left: position.left,
                minWidth: Math.max(position.width, 128),
              }}
            >
              {options.map((option) => (
                <button
                  key={`${typeof option.value}:${option.value}`}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  className={`${MENU_ITEM_BASE} flex w-full items-center justify-between gap-3`}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                  }}
                >
                  <span className="truncate">{option.label}</span>
                  {option.value === value ? <Check size={14} strokeWidth={2} className="shrink-0" /> : null}
                </button>
              ))}
            </div>,
            document.getElementById('overlay-root') ?? document.body,
          )
        : null}
    </>
  )
}
