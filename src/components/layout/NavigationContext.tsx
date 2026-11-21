'use client'

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type { WorkspaceRoute } from '@/lib/encyclopedia'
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
import { useEditor } from './EditorContext'
import { useSaveStatus } from './SaveStatusContext'

type TransitionResult = 'committed' | 'pending' | 'noop'

interface NavigationContextValue {
  activeItem: WorkspaceRoute
  setActiveItem: (item: WorkspaceRoute) => TransitionResult
  requestTransition: (transition: () => void) => TransitionResult
}

const DASHBOARD_ROUTE: WorkspaceRoute = { kind: 'special', view: 'dashboard' }

const NavigationContext = createContext<NavigationContextValue>({
  activeItem: DASHBOARD_ROUTE,
  setActiveItem: () => 'noop',
  requestTransition: () => 'noop',
})

export function useNavigation(): NavigationContextValue {
  return useContext(NavigationContext)
}

export function routesEqual(left: WorkspaceRoute, right: WorkspaceRoute): boolean {
  if (left.kind !== right.kind) return false
  if (left.kind === 'definition-list' && right.kind === 'definition-list') {
    return left.definitionId === right.definitionId
  }
  if (left.kind === 'entry-editor' && right.kind === 'entry-editor') {
    return left.ref.definitionId === right.ref.definitionId && left.ref.entryId === right.ref.entryId
  }
  return left.kind === 'special' && right.kind === 'special' && left.view === right.view
}

export function NavigationProvider({ children }: { children: ReactNode }) {
  const [activeItem, commitActiveItem] = useState<WorkspaceRoute>(DASHBOARD_ROUTE)
  const { isEditing } = useEditor()
  const { status } = useSaveStatus()
  const pendingTransitionRef = useRef<(() => void) | null>(null)
  const [confirmationOpen, setConfirmationOpen] = useState(false)

  const requestTransition = useCallback((transition: () => void): TransitionResult => {
    if (!isEditing || status !== 'dirty') {
      pendingTransitionRef.current = null
      transition()
      return 'committed'
    }
    pendingTransitionRef.current = transition
    setConfirmationOpen(true)
    return 'pending'
  }, [isEditing, status])

  const setActiveItem = useCallback((item: WorkspaceRoute): TransitionResult => {
    if (routesEqual(activeItem, item)) return 'noop'
    return requestTransition(() => {
      commitActiveItem((current) => routesEqual(current, item) ? current : item)
    })
  }, [activeItem, requestTransition])

  const handleOpenChange = useCallback((open: boolean) => {
    setConfirmationOpen(open)
    if (!open) pendingTransitionRef.current = null
  }, [])

  const discardAndNavigate = useCallback(() => {
    const transition = pendingTransitionRef.current
    pendingTransitionRef.current = null
    transition?.()
    setConfirmationOpen(false)
  }, [])

  const value = useMemo(
    () => ({ activeItem, setActiveItem, requestTransition }),
    [activeItem, requestTransition, setActiveItem],
  )

  return (
    <NavigationContext.Provider value={value}>
      {children}
      <AlertDialog open={confirmationOpen} onOpenChange={handleOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>有未保存的更改</AlertDialogTitle>
            <AlertDialogDescription>
              离开后这些改动将会丢失。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>继续编辑</AlertDialogCancel>
            <AlertDialogAction onClick={discardAndNavigate}>
              放弃并离开
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </NavigationContext.Provider>
  )
}

