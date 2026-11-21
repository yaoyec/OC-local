'use client'

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'

export type EntityType = 'character' | 'event' | 'country' | 'world' | 'encyclopedia' | null
export type EditorEntityId = string | number | null

interface EditorState {
  isEditing: boolean
  entityType: EntityType
  entityId: EditorEntityId
}

interface EditorContextValue extends EditorState {
  setEditing: (entityType: EntityType, entityId: EditorEntityId) => void
  clearEditing: () => void
}

const EditorContext = createContext<EditorContextValue>({
  isEditing: false,
  entityType: null,
  entityId: null,
  setEditing: () => {},
  clearEditing: () => {},
})

export function useEditor() {
  return useContext(EditorContext)
}

export function EditorProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<EditorState>({
    isEditing: false,
    entityType: null,
    entityId: null,
  })

  const setEditing = useCallback(
    (entityType: EntityType, entityId: EditorEntityId) => {
      setState({ isEditing: true, entityType, entityId })
    },
    [],
  )

  const clearEditing = useCallback(() => {
    setState({ isEditing: false, entityType: null, entityId: null })
  }, [])

  return (
    <EditorContext.Provider value={{ ...state, setEditing, clearEditing }}>
      {children}
    </EditorContext.Provider>
  )
}
