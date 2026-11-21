'use client'

import { useEffect, useState } from 'react'
import { Plus, Search, Trash2, Settings } from 'lucide-react'
import { MobileSearchOverlay } from './MobileSearchOverlay'
import { useMobileNavigation } from './MobileNavigationContext'
import { useNavigation } from './NavigationContext'
import { useSettingsTrigger } from './SettingsTriggerContext'
import { useMobilePageHeader } from './MobilePageHeaderContext'
import {
  useCreateEncyclopediaDefinition,
  useEncyclopediaDefinitions,
} from '@/lib/encyclopedia'
import { catalogDisplayName } from '@/lib/encyclopedia/display'

const SECTION_TITLES: Record<string, string> = {
  timeline: '时间线',
  relations: '关系图',
  album: '相册',
}

export function MobileTopBar() {
  const { section, gallerySubTab, setGallerySubTab } = useMobileNavigation()
  const { activeItem, setActiveItem, requestTransition } = useNavigation()
  const { openSettings } = useSettingsTrigger()
  const { title: pageTitle } = useMobilePageHeader()
  const [searchOpen, setSearchOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [createError, setCreateError] = useState('')
  const { data: definitions = [] } = useEncyclopediaDefinitions()
  const createDefinition = useCreateEncyclopediaDefinition()

  const isGallery = section === 'gallery'
  const displayTitle = pageTitle ?? (SECTION_TITLES[section] ?? 'OC Studio')

  useEffect(() => {
    if (activeItem.kind !== 'definition-list' || definitions.length === 0) return
    if (!definitions.some((definition) => definition.id === activeItem.definitionId)) {
      setGallerySubTab(definitions[0].id)
    }
  }, [activeItem, definitions, setGallerySubTab])

  const cancelCreate = () => {
    setCreating(false)
    setDraftName('')
    setCreateError('')
  }

  const commitCreate = () => {
    const name = draftName.trim()
    if (name === '') {
      cancelCreate()
      return
    }
    if (definitions.some((definition) => definition.name === name)) {
      setCreateError('名称已存在')
      return
    }

    createDefinition.mutate(
      { name, icon: 'Box', sections: [], order: definitions.length },
      {
        onSuccess: (definition) => {
          cancelCreate()
          setGallerySubTab(definition.id)
        },
        onError: () => setCreateError('创建失败'),
      },
    )
  }

  return (
    <div className="md:hidden fixed top-0 left-0 right-0 z-20 flex h-[calc(60px+var(--safe-top))] items-center justify-between border-b border-line bg-paper/85 px-4 pt-[var(--safe-top)] backdrop-blur-lg">
      <div className="flex min-w-0 items-center gap-2">
        {isGallery ? (
          <div className="flex min-w-0 items-center gap-4 overflow-x-auto pl-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {definitions.map((definition) => {
              const isActive = gallerySubTab === definition.id
              return (
                <button
                  key={definition.id}
                  type="button"
                  onClick={() => setGallerySubTab(definition.id)}
                  className={`shrink-0 px-1 font-serif text-lg transition-colors ${
                    isActive ? 'font-bold text-ink' : 'font-normal text-ink-faint'
                  }`}
                >
                  {catalogDisplayName(definition)}
                </button>
              )
            })}
            {creating ? (
              <div className="flex shrink-0 flex-col gap-0.5">
                <input
                  autoFocus
                  value={draftName}
                  onChange={(event) => {
                    setDraftName(event.target.value)
                    setCreateError('')
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !createDefinition.isPending) commitCreate()
                    if (event.key === 'Escape') cancelCreate()
                  }}
                  onBlur={() => {
                    if (draftName.trim() === '') cancelCreate()
                  }}
                  placeholder="分类名称"
                  className="h-7 w-28 border-b border-line bg-transparent text-sm text-ink placeholder:text-ink-faint focus:border-line-hover focus:outline-none"
                />
                {createError !== '' ? <span className="text-[11px] text-error">{createError}</span> : null}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCreating(true)
                  setCreateError('')
                }}
                aria-label="新建分类"
                className="flex h-8 w-8 shrink-0 items-center justify-center text-ink-faint transition-colors hover:text-ink active:bg-[var(--oc-hover)]"
              >
                <Plus size={16} strokeWidth={2} />
              </button>
            )}
          </div>
        ) : (
          <span className="pl-2 font-serif text-lg font-bold text-ink">{displayTitle}</span>
        )}
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex h-10 w-10 items-center justify-center text-ink-muted transition-colors hover:text-ink active:bg-[var(--oc-hover)]"
          aria-label="搜索"
        >
          <Search size={20} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => setActiveItem({ kind: 'special', view: 'trash' })}
          className="flex h-10 w-10 items-center justify-center text-ink-muted transition-colors hover:text-ink active:bg-[var(--oc-hover)]"
          aria-label="回收站"
        >
          <Trash2 size={20} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => requestTransition(() => openSettings())}
          className="flex h-10 w-10 items-center justify-center text-ink-muted transition-colors hover:text-ink active:bg-[var(--oc-hover)]"
          aria-label="设置"
        >
          <Settings size={20} strokeWidth={2} />
        </button>
      </div>

      <MobileSearchOverlay
        key={searchOpen ? 'open' : 'closed'}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
      />
    </div>
  )
}
