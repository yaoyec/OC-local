'use client'

import { useEffect, useRef } from 'react'
import { DEFAULT_DEFINITION_ID, useMobileNavigation } from '@/components/layout/MobileNavigationContext'
import { useNavigation } from '@/components/layout/NavigationContext'

export function useBackButton() {
  const { activeItem, setActiveItem } = useNavigation()
  const { setSection } = useMobileNavigation()
  const activeItemRef = useRef(activeItem)

  useEffect(() => {
    activeItemRef.current = activeItem
  }, [activeItem])

  useEffect(() => {
    let cleanup: (() => void) | undefined

    const setup = async () => {
      try {
        const { App } = await import('@capacitor/app')
        const handler = await App.addListener('backButton', () => {
          // 1. 全屏看图优先——点返回退出浏览，不回到上一级
          const fullscreenClose = document.querySelector<HTMLButtonElement>('[data-fullscreen-close]')
          if (fullscreenClose) { fullscreenClose.click(); return }

          // 2. 弹窗打开时，先关弹窗（避免编辑器返回重复触发未保存确认）
          const dialog = document.querySelector<HTMLElement>(
            '[data-slot="alert-dialog-content"][data-state="open"]',
          )
          if (dialog !== null) {
            const cancelButton = dialog.querySelector<HTMLButtonElement>('[data-slot="alert-dialog-cancel"]')
            if (cancelButton !== null) {
              cancelButton.click()
              return
            }
          }

          const route = activeItemRef.current

          // 3. 编辑器返回所属分类列表
          if (route.kind === 'entry-editor') {
            setActiveItem({ kind: 'definition-list', definitionId: route.ref.definitionId })
            return
          }

          // 4. 回收站关闭到 canonical 主页；其他特殊视图回到图鉴
          if (route.kind === 'special') {
            if (route.view === 'trash') {
              setActiveItem({ kind: 'special', view: 'dashboard' })
              return
            }
            if (route.view !== 'dashboard') {
              setSection('gallery')
              return
            }
            App.exitApp()
            return
          }

          // 5. 非默认分类回「角色」
          if (route.definitionId !== DEFAULT_DEFINITION_ID) {
            setActiveItem({ kind: 'definition-list', definitionId: DEFAULT_DEFINITION_ID })
            return
          }

          // 6. 已在根级，退出应用
          App.exitApp()
        })
        cleanup = () => { handler.remove() }
      } catch {
        // 非 Capacitor 环境（浏览器 / Tauri）静默跳过
      }
    }

    void setup()
    return () => { cleanup?.() }
  }, [setActiveItem, setSection])
}
