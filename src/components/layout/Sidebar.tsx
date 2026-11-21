'use client'

import {
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  House,
  Clock,
  GitBranch,
  Settings,
  Trash2,
  Images,
  Plus,
  Minus,
  type LucideIcon,
} from 'lucide-react'
import { routesEqual, useNavigation } from './NavigationContext'
import { useSettingsTrigger } from './SettingsTriggerContext'
import { useSettings } from '@/lib/settings'
import {
  useCreateEncyclopediaDefinition,
  useEncyclopediaDefinitions,
  useReorderEncyclopediaDefinitions,
  useSoftDeleteEncyclopediaDefinition,
  type EncyclopediaDefinition,
  type WorkspaceRoute,
} from '@/lib/encyclopedia'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import { CategoryIcon } from '@/features/categories/components/category-icon'
import { BTN_DANGER, INPUT_LINE, ROUND_CONTROL } from '@/lib/ui-tokens'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DEFAULT_SIDEBAR_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  clampSidebarWidth,
} from '@/lib/sidebar-width'

const VIEW_ITEMS: Array<{
  view: Extract<WorkspaceRoute, { kind: 'special' }>['view']
  label: string
  icon: LucideIcon
}> = [
  { view: 'timeline', label: '时间线', icon: Clock },
  { view: 'relations', label: '关系图', icon: GitBranch },
  { view: 'album', label: '相册', icon: Images },
]

const ITEM_BASE =
  'relative flex h-8 w-full items-center gap-2 px-4 text-left text-[13px] transition-colors'
const ITEM_OFF = 'text-ink-muted hover:text-ink hover:bg-[var(--oc-hover)]'
const ITEM_ON =
  "text-ink before:absolute before:inset-y-1.5 before:left-0 before:w-[2px] before:bg-ink before:content-['']"
const GROUP_LABEL = 'px-4 pb-1.5 pt-3 text-[11px] tracking-[0.14em] text-ink-faint'

const subscribeNoop = () => () => {}

function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  )
}

export function Sidebar() {
  const { activeItem, setActiveItem, requestTransition } = useNavigation()
  const { openSettings } = useSettingsTrigger()
  const { settings, updateSetting } = useSettings()
  const { data: definitions = [] } = useEncyclopediaDefinitions()
  const createDefinition = useCreateEncyclopediaDefinition()
  const reorderDefinitions = useReorderEncyclopediaDefinitions()
  const softDeleteDefinition = useSoftDeleteEncyclopediaDefinition()
  const [creating, setCreating] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [createError, setCreateError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<EncyclopediaDefinition | null>(null)
  const [draggedDefinitionId, setDraggedDefinitionId] = useState<string | null>(null)

  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const hydrated = useHydrated()
  const width = hydrated
    ? dragWidth ?? clampSidebarWidth(settings.sidebarWidth)
    : DEFAULT_SIDEBAR_WIDTH
  const dragRef = useRef<{ startX: number; startWidth: number; last: number } | null>(null)

  const commitWidth = (next: number) => {
    setDragWidth(null)
    updateSetting('sidebarWidth', clampSidebarWidth(next))
  }

  const endDrag = () => {
    const drag = dragRef.current
    dragRef.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    setDragWidth(null)
    if (drag) updateSetting('sidebarWidth', clampSidebarWidth(drag.last))
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { startX: event.clientX, startWidth: width, last: width }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    setDragWidth(width)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    drag.last = clampSidebarWidth(drag.startWidth + (event.clientX - drag.startX))
    setDragWidth(drag.last)
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    endDrag()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const step = event.shiftKey ? 16 : 4
    commitWidth(width + (event.key === 'ArrowRight' ? step : -step))
  }

  const renderSpecialItem = (
    route: Extract<WorkspaceRoute, { kind: 'special' }>,
    label: string,
    Icon: LucideIcon,
  ) => {
    const isActive = routesEqual(activeItem, route)
    return (
      <button
        key={route.view}
        type="button"
        onClick={() => setActiveItem(route)}
        className={`${ITEM_BASE} ${isActive ? ITEM_ON : ITEM_OFF}`}
      >
        <Icon size={16} strokeWidth={2} className="shrink-0" />
        <span className="transparent-text">{label}</span>
      </button>
    )
  }

  const renderDefinition = (definition: EncyclopediaDefinition) => {
    const route: WorkspaceRoute = { kind: 'definition-list', definitionId: definition.id }
    const isActive =
      (activeItem.kind === 'definition-list' && activeItem.definitionId === definition.id) ||
      (activeItem.kind === 'entry-editor' && activeItem.ref.definitionId === definition.id)
    return (
      <div
        key={definition.id}
        className="group relative"
        draggable
        onDragStart={() => setDraggedDefinitionId(definition.id)}
        onDragEnd={() => setDraggedDefinitionId(null)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={() => {
          if (draggedDefinitionId === null || draggedDefinitionId === definition.id) return
          const ids = definitions.map((item) => item.id)
          const from = ids.indexOf(draggedDefinitionId)
          const to = ids.indexOf(definition.id)
          if (from < 0 || to < 0) return
          const [moved] = ids.splice(from, 1)
          if (moved === undefined) return
          ids.splice(to, 0, moved)
          reorderDefinitions.mutate(ids)
          setDraggedDefinitionId(null)
        }}
      >
        <button
          type="button"
          onClick={() => setActiveItem(route)}
          className={`${ITEM_BASE} pr-7 ${isActive ? ITEM_ON : ITEM_OFF}`}
        >
          <CategoryIcon name={definition.icon ?? 'Box'} className="shrink-0" />
          <span className="transparent-text">{catalogDisplayName(definition)}</span>
        </button>
        <button
          type="button"
          aria-label={`删除分类「${catalogDisplayName(definition)}」`}
          title="删除分类"
          onClick={() => setDeleteTarget(definition)}
          className={`absolute right-1 top-1/2 z-10 flex h-6 w-5 -translate-y-1/2 items-center justify-center text-ink-faint opacity-0 transition-opacity hover:text-error group-hover:opacity-100 ${ROUND_CONTROL}`}
        >
          <Minus size={14} strokeWidth={2} />
        </button>
      </div>
    )
  }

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
          setActiveItem({ kind: 'definition-list', definitionId: definition.id })
        },
        onError: () => setCreateError('创建失败'),
      },
    )
  }

  const confirmDelete = () => {
    const target = deleteTarget
    if (target === null) return
    softDeleteDefinition.mutate(target.id, {
      onSuccess: () => {
        const targetIsActive =
          (activeItem.kind === 'definition-list' && activeItem.definitionId === target.id) ||
          (activeItem.kind === 'entry-editor' && activeItem.ref.definitionId === target.id)
        if (targetIsActive) setActiveItem({ kind: 'special', view: 'dashboard' })
        setDeleteTarget(null)
      },
    })
  }

  return (
    <div className="relative flex shrink-0 max-md:hidden" style={{ width }}>
      <aside
        data-sidebar
        className="flex h-full w-full flex-col overflow-y-auto bg-transparent aside-scroll"
      >
        <nav className="flex flex-1 flex-col py-2">
          {renderSpecialItem({ kind: 'special', view: 'dashboard' }, '主页', House)}

          <div className={GROUP_LABEL}>百科</div>
          {definitions.map(renderDefinition)}
          {creating ? (
            <div className="flex flex-col gap-1 px-4 py-1">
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
                className={`h-7 text-[12px] ${INPUT_LINE}`}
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
              className={`${ITEM_BASE} ${ITEM_OFF}`}
            >
              <Plus size={16} strokeWidth={2} className="shrink-0" />
              <span className="transparent-text">新建分类</span>
            </button>
          )}

          <div className={GROUP_LABEL}>视图</div>
          {VIEW_ITEMS.map((item) =>
            renderSpecialItem({ kind: 'special', view: item.view }, item.label, item.icon),
          )}
        </nav>

        <div className="flex flex-col border-t border-line py-2">
          {renderSpecialItem({ kind: 'special', view: 'trash' }, '回收站', Trash2)}
          <button type="button" onClick={() => requestTransition(() => openSettings())} className={`${ITEM_BASE} ${ITEM_OFF}`}>
            <Settings size={16} strokeWidth={2} className="shrink-0" />
            <span className="transparent-text">设置</span>
          </button>
        </div>
      </aside>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整侧边栏宽度"
        aria-valuemin={SIDEBAR_MIN_WIDTH}
        aria-valuemax={SIDEBAR_MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => commitWidth(DEFAULT_SIDEBAR_WIDTH)}
        onKeyDown={handleKeyDown}
        className={`absolute inset-y-0 right-0 w-1.5 cursor-col-resize touch-none transition-colors focus:outline-none ${
          dragWidth !== null ? 'bg-[var(--oc-hover)]' : 'hover:bg-[var(--oc-hover)]'
        }`}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除分类「{deleteTarget?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              只会移除图鉴设置，已有条目与关联会保留。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className={BTN_DANGER}>
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
