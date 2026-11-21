'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useNavigation } from './NavigationContext'

export type MobileSection = 'gallery' | 'timeline' | 'relations' | 'album'
/** Stable encyclopedia definition ID (`def_*` or `c_*`). */
export type GallerySubTab = string

interface MobileNavigationState {
  section: MobileSection
  setSection: (section: MobileSection) => void
  gallerySubTab: GallerySubTab
  setGallerySubTab: (definitionId: GallerySubTab) => void
}

export const DEFAULT_DEFINITION_ID = 'def_character'

const MobileNavigationContext = createContext<MobileNavigationState>({
  section: 'gallery',
  setSection: () => {},
  gallerySubTab: DEFAULT_DEFINITION_ID,
  setGallerySubTab: () => {},
})

export function useMobileNavigation(): MobileNavigationState {
  return useContext(MobileNavigationContext)
}

/**
 * Mobile tabs are a presentation of the canonical workspace route, not a second router.
 * The remembered gallery definition only supplies the destination when returning from a special view.
 */
export function MobileNavigationProvider({ children }: { children: ReactNode }) {
  const { activeItem, setActiveItem } = useNavigation()
  const routedDefinitionId = activeItem.kind === 'definition-list'
    ? activeItem.definitionId
    : activeItem.kind === 'entry-editor'
      ? activeItem.ref.definitionId
      : null
  const [rememberedDefinitionId, setRememberedDefinitionId] = useState<GallerySubTab>(
    routedDefinitionId ?? DEFAULT_DEFINITION_ID,
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗/切换数据源时同步重置本地状态是刻意的单次同步；去掉反而会残留上一条数据
    if (routedDefinitionId !== null) setRememberedDefinitionId(routedDefinitionId)
  }, [routedDefinitionId])

  const section: MobileSection = activeItem.kind !== 'special'
    ? 'gallery'
    : activeItem.view === 'timeline' || activeItem.view === 'relations' || activeItem.view === 'album'
      ? activeItem.view
      : 'gallery'

  const setSection = useCallback((nextSection: MobileSection) => {
    if (nextSection === 'gallery') {
      setActiveItem({ kind: 'definition-list', definitionId: rememberedDefinitionId })
      return
    }
    setActiveItem({ kind: 'special', view: nextSection })
  }, [rememberedDefinitionId, setActiveItem])

  const setGallerySubTab = useCallback((definitionId: GallerySubTab) => {
    setActiveItem({ kind: 'definition-list', definitionId })
  }, [setActiveItem])

  const value = useMemo<MobileNavigationState>(() => ({
    section,
    setSection,
    gallerySubTab: routedDefinitionId ?? rememberedDefinitionId,
    setGallerySubTab,
  }), [rememberedDefinitionId, routedDefinitionId, section, setGallerySubTab, setSection])

  return (
    <MobileNavigationContext.Provider value={value}>
      {children}
    </MobileNavigationContext.Provider>
  )
}
