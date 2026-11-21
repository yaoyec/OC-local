'use client'

import { useNavigation } from '@/components/layout/NavigationContext'
import { useProjectMeta } from '@/features/project'
import { MenuBarSearch } from './MenuBarSearch'
import { MenuBarMenus } from './MenuBarMenus'
import { WindowControls } from './WindowControls'

/**
 * 顶栏外壳：品牌按钮 + 菜单（`MenuBarMenus`）+ 搜索（`MenuBarSearch`）+ 窗口控制（`WindowControls`）。
 */
export function MenuBar() {
  const { setActiveItem, requestTransition } = useNavigation()
  const { meta } = useProjectMeta()

  return (
    <nav
      data-menubar
      data-tauri-drag-region
      className="max-md:hidden relative flex h-8 shrink-0 items-center justify-between bg-transparent px-3"
    >
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => requestTransition(() => setActiveItem({ kind: 'special', view: 'dashboard' }))}
          title="回到主页"
          className="bg-transparent font-serif text-[13px] text-ink transparent-text transition-colors hover:bg-transparent hover:text-ink-muted"
        >
          {meta.worldName.trim() || 'OC Studio'}
        </button>
        <MenuBarMenus />
      </div>

      <MenuBarSearch />

      <WindowControls />
    </nav>
  )
}
