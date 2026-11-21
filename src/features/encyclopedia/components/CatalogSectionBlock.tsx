'use client'

import type { ReactNode } from 'react'
import { SECTION_TITLE_BARE } from '@/lib/ui-tokens'

export interface CatalogSectionBlockProps {
  title: string
  action?: ReactNode
  children?: ReactNode
  className?: string
}

/** Writing-surface section shell: title/action only when empty, no card chrome. */
export function CatalogSectionBlock({
  title,
  action,
  children,
  className = '',
}: CatalogSectionBlockProps) {
  return (
    <section className={className}>
      <div className={`flex items-center justify-between gap-3 ${children === undefined ? '' : 'mb-3'}`}>
        <h3 className={SECTION_TITLE_BARE}>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}
