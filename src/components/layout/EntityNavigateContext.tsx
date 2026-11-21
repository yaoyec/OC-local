'use client'

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'
import type { EntryRef } from '@/lib/encyclopedia'

type EntryNavigateHandler = (ref: EntryRef) => void

interface EntityNavigateContextValue {
  navigateToEntity: EntryNavigateHandler
  setNavigateHandler: (fn: EntryNavigateHandler) => void
}

const EntityNavigateContext = createContext<EntityNavigateContextValue>({
  navigateToEntity: () => {},
  setNavigateHandler: () => {},
})

export function EntityNavigateProvider({ children }: { children: ReactNode }) {
  const [handler, setHandler] = useState<EntryNavigateHandler | null>(null)

  const navigateToEntity = useCallback(
    (ref: EntryRef) => {
      handler?.(ref)
    },
    [handler],
  )

  const setNavigateHandler = useCallback((fn: EntryNavigateHandler) => {
    setHandler(() => fn)
  }, [])

  return (
    <EntityNavigateContext.Provider value={{ navigateToEntity, setNavigateHandler }}>
      {children}
    </EntityNavigateContext.Provider>
  )
}

export function useEntityNavigate() {
  return useContext(EntityNavigateContext)
}
