'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { ArrowLeft, Save } from 'lucide-react'
import { EditorCore } from '@/components/editor/EditorCore'
import { useEditor } from '@/components/layout/EditorContext'
import { useSaveStatus } from '@/components/layout/SaveStatusContext'
import { useEditorDirty } from '@/components/layout/useEditorDirty'
import { sameDocIgnoringTrailingSpacer } from '@/lib/dirty'
import type { EncyclopediaEntry, EntryRelation } from '@/lib/encyclopedia/types'
import { BTN_PRIMARY, EDITOR_BODY, EDITOR_HEADER, ICON_BTN_MD, PAGE_TITLE } from '@/lib/ui-tokens'
import { useEncyclopediaEntryDraft } from '../hooks/useEncyclopediaEntryDraft'
import type {
  CatalogTemplateModel,
  EncyclopediaRelationOptionsByField,
} from '../types'
import { CatalogEditor } from './CatalogEditor'

const EMPTY_BODY_DOCUMENT = { type: 'doc', content: [{ type: 'paragraph' }] }

function editorBody(body: string): string | object {
  if (body.trim() === '') return EMPTY_BODY_DOCUMENT
  try {
    const parsed: unknown = JSON.parse(body)
    if (parsed !== null && typeof parsed === 'object' && 'type' in parsed) return parsed
  } catch {
    // Legacy body text is accepted by EditorCore and becomes a paragraph.
  }
  return body
}

function storedBody(editor: Editor): string {
  return JSON.stringify(editor.getJSON())
}

export interface EncyclopediaEntryEditorProps {
  entry: EncyclopediaEntry
  model: CatalogTemplateModel
  relations: EntryRelation[]
  relationOptionsByField: EncyclopediaRelationOptionsByField
  saving?: boolean
  onBack: () => void
  onSave: Parameters<typeof useEncyclopediaEntryDraft>[0]['onSave']
  onNavigateRelation?: (id: string) => void
}

/** Runtime entry editor over the controlled CatalogEditor object model. */
export function EncyclopediaEntryEditor({
  entry,
  model,
  relations,
  relationOptionsByField,
  saving = false,
  onBack,
  onSave,
  onNavigateRelation,
}: EncyclopediaEntryEditorProps) {
  const draft = useEncyclopediaEntryDraft({
    entry,
    fields: model.fields,
    relations,
    saving,
    onSave,
  })
  const bodyEditorRef = useRef<Editor | null>(null)
  const bodyBaselineRef = useRef<Editor['state']['doc'] | null>(null)
  const [bodyDirty, setBodyDirty] = useState(false)
  const { setEditing, clearEditing } = useEditor()
  const { markSaving, registerSaveHandler, setActiveEntity } = useSaveStatus()
  const editorIdentity = `encyclopedia:${entry.encyclopediaDefinitionId}:${entry.id}`
  const dirty = draft.fieldsDirty || bodyDirty

  const handleBodyReady = useCallback((editor: Editor) => {
    bodyEditorRef.current = editor
    bodyBaselineRef.current = editor.state.doc
    setBodyDirty(false)
  }, [])

  const handleBodyChange = useCallback(() => {
    const editor = bodyEditorRef.current
    const baseline = bodyBaselineRef.current
    if (editor === null || baseline === null) return
    let next = !editor.state.doc.eq(baseline)
    if (next) next = !sameDocIgnoringTrailingSpacer(editor.getJSON(), baseline.toJSON())
    setBodyDirty(next)
  }, [])

  const save = useCallback(async () => {
    if (saving || !dirty) return
    markSaving()
    const editor = bodyEditorRef.current
    const submittedDoc = editor?.state.doc ?? null
    const nextBody = editor === null ? draft.baseInformation.body : storedBody(editor)
    await draft.save(nextBody)
    if (submittedDoc !== null) bodyBaselineRef.current = submittedDoc
    const currentEditor = bodyEditorRef.current
    if (currentEditor === null || submittedDoc === null) {
      setBodyDirty(false)
      return
    }
    let nextDirty = !currentEditor.state.doc.eq(submittedDoc)
    if (nextDirty) {
      nextDirty = !sameDocIgnoringTrailingSpacer(
        currentEditor.getJSON(),
        submittedDoc.toJSON(),
      )
    }
    setBodyDirty(nextDirty)
  }, [dirty, draft, markSaving, saving])

  useEditorDirty('encyclopedia', entry.id, dirty, saving)

  useEffect(() => {
    setEditing('encyclopedia', entry.id)
    setActiveEntity(editorIdentity)
    return () => {
      clearEditing()
      setActiveEntity(null)
    }
  }, [clearEditing, editorIdentity, entry.id, setActiveEntity, setEditing])

  useEffect(() => {
    registerSaveHandler(editorIdentity, () => void save())
    return () => registerSaveHandler(editorIdentity, null)
  }, [editorIdentity, registerSaveHandler, save])

  return (
    <div className="flex min-h-full flex-col">
      <div className={EDITOR_HEADER}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button type="button" onClick={onBack} className={ICON_BTN_MD} aria-label="返回条目列表">
            <ArrowLeft size={17} strokeWidth={2} />
          </button>
          <input
            type="text"
            value={draft.baseInformation.title}
            onChange={(event) => draft.setBaseInformation({
              ...draft.baseInformation,
              title: event.target.value,
            })}
            placeholder="未命名条目"
            aria-label="条目名称"
            className={`${PAGE_TITLE} min-w-0 flex-1 bg-transparent focus:outline-none`}
          />
        </div>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className={BTN_PRIMARY}
        >
          <Save size={15} strokeWidth={2} />
          <span>{saving ? '保存中…' : '保存'}</span>
        </button>
      </div>
      <div className={`${EDITOR_BODY} overflow-y-auto`}>
        <div className="mx-auto w-full max-w-4xl px-4 py-6 md:px-8">
          <CatalogEditor
            model={model}
            baseInformation={draft.baseInformation}
            values={draft.values}
            onBaseInformationChange={draft.setBaseInformation}
            onValueChange={draft.setValue}
            relationOptionsByField={relationOptionsByField}
            onNavigateRelation={onNavigateRelation}
          />
          {/* 字段区与正文之间：留白 + 一条贯穿内容区的浅色分割线，明确两个区块的边界 */}
          <div className="mt-8 border-t border-line pt-6">
            <EditorCore
              key={entry.id}
              plain
              content={editorBody(draft.baseInformation.body)}
              onReady={handleBodyReady}
              onContentChange={handleBodyChange}
              placeholder="开始编写正文…"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
