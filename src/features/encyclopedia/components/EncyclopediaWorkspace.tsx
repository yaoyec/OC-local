'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  useCreateEncyclopediaEntry,
  useEncyclopediaDefinition,
  useEncyclopediaEntries,
  useEncyclopediaEntriesByDefinitionIds,
  useEncyclopediaDefinitions,
  useEncyclopediaEntry,
  useReorderEncyclopediaEntries,
  useSaveEncyclopediaCatalogRuntime,
  useSaveEncyclopediaEntryRuntime,
  useSoftDeleteEncyclopediaEntry,
} from '@/lib/encyclopedia/hooks/useEncyclopedia'
import {
  useAllFieldDefinitions,
  useEntryRelations,
  useFieldDefinitions,
} from '@/lib/encyclopedia/hooks/useEncyclopediaSchema'
import type {
  EncyclopediaEntry,
  EntryRef,
  EntryRelation,
  FieldDefinition,
  WorkspaceRoute,
} from '@/lib/encyclopedia/types'
import { CENTER_STATE, EMPTY_HINT, LOADING_TEXT } from '@/lib/ui-tokens'
import {
  dropPendingEntry,
  nextEntryId,
  readPendingEntry,
  registerPendingEntry,
} from '../pending-entry'
import type {
  CatalogTemplateModel,
  EncyclopediaRelationOptionsByField,
} from '../types'
import type { EncyclopediaRuntimeSaveDraft } from '../hooks/useEncyclopediaEntryDraft'
import { buildRelationOptions } from '../relation-options'
import { catalogDisplayName } from '@/lib/encyclopedia/display'

import { EncyclopediaEntryEditor } from './EncyclopediaEntryEditor'
import { EncyclopediaEntryList } from './EncyclopediaEntryList'
import { CatalogTemplateDialog } from './CatalogTemplateDialog'

const EMPTY_FIELDS: FieldDefinition[] = []
const EMPTY_RELATIONS: EntryRelation[] = []

export interface EncyclopediaWorkspaceProps {
  definitionId: string
  selectedEntryId?: string | null
  onNavigateEntry?: (entry: EntryRef) => void
  onRouteChange?: (route: WorkspaceRoute) => unknown
}

/** Unified runtime for seeded definitions and c_* definitions; all rows come from entries. */
export function EncyclopediaWorkspace({
  definitionId,
  selectedEntryId,
  onNavigateEntry,
  onRouteChange,
}: EncyclopediaWorkspaceProps) {
  const [uncontrolledSelectedId, setUncontrolledSelectedId] = useState<string | null>(selectedEntryId ?? null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const selectedId = selectedEntryId === undefined ? uncontrolledSelectedId : selectedEntryId
  const definitionQuery = useEncyclopediaDefinition(definitionId)
  const definitionsQuery = useEncyclopediaDefinitions()
  const fieldsQuery = useFieldDefinitions(definitionId)
  const entriesQuery = useEncyclopediaEntries(definitionId)
  // 尚未落库的新条目只活在内存里，查库必然查不到 —— 直接不查（enabled: false），
  // 否则 queryFn 拿到空结果，TanStack Query 会报「Query data cannot be undefined」。
  const selectedEntryQuery = useEncyclopediaEntry(
    selectedId !== null && readPendingEntry(selectedId) !== undefined ? null : selectedId,
  )
  const relationQuery = useEntryRelations(selectedId ?? '')
  const allFieldsQuery = useAllFieldDefinitions()
  const createEntry = useCreateEncyclopediaEntry()
  const saveCatalog = useSaveEncyclopediaCatalogRuntime()
  const saveEntry = useSaveEncyclopediaEntryRuntime()
  const deleteEntry = useSoftDeleteEncyclopediaEntry()
  const reorderEntries = useReorderEncyclopediaEntries()
  const pendingCatalogSave = useRef<Promise<unknown>>(Promise.resolve())

  const fields = fieldsQuery.data ?? EMPTY_FIELDS
  const relationFields = useMemo(
    () => fields.filter((field) => field.type === 'relation'),
    [fields],
  )
  const targetDefinitionIds = useMemo(() => {
    const allDefinitionIds = (definitionsQuery.data ?? []).map((definition) => definition.id)
    return [...new Set(relationFields.flatMap((field) =>
      field.targetDefinitionIds === undefined || field.targetDefinitionIds.length === 0
        ? allDefinitionIds
        : field.targetDefinitionIds))]
  }, [definitionsQuery.data, relationFields])
  const targetEntryQueries = useEncyclopediaEntriesByDefinitionIds(targetDefinitionIds)
  const targetEntriesByDefinition = useMemo(
    () => targetDefinitionIds.map((targetDefinitionId, index) => ({
      definitionId: targetDefinitionId,
      entries: targetEntryQueries[index]?.data ?? [],
    })),
    [targetDefinitionIds, targetEntryQueries],
  )

  const relationOptionsByField = useMemo<EncyclopediaRelationOptionsByField>(() => {
    const allDefinitionIds = (definitionsQuery.data ?? []).map((definition) => definition.id)
    const definitionNameById = new Map(
      (definitionsQuery.data ?? []).map((definition) =>
        [definition.id, catalogDisplayName(definition)] as const),
    )
    const entriesByDefinition = new Map(
      targetEntriesByDefinition.map(({ definitionId: targetDefinitionId, entries }) =>
        [targetDefinitionId, entries] as const),
    )
    return Object.fromEntries(relationFields.map((field) => {
      const allowedDefinitionIds = field.targetDefinitionIds === undefined || field.targetDefinitionIds.length === 0
        ? allDefinitionIds
        : field.targetDefinitionIds
      return [
        field.id,
        buildRelationOptions(allowedDefinitionIds, definitionNameById, entriesByDefinition),
      ]
    }))
  }, [definitionsQuery.data, relationFields, targetEntriesByDefinition])

  const selectEntry = useCallback((entryId: string) => {
    const route: WorkspaceRoute = {
      kind: 'entry-editor',
      ref: { definitionId, entryId },
    }
    if (onRouteChange !== undefined) {
      onRouteChange(route)
      return
    }
    setUncontrolledSelectedId(entryId)
  }, [definitionId, onRouteChange])

  const showDefinitionList = useCallback(() => {
    if (onRouteChange !== undefined) {
      onRouteChange({ kind: 'definition-list', definitionId })
      return
    }
    setUncontrolledSelectedId(null)
  }, [definitionId, onRouteChange])

  const create = useCallback(async () => {
    const entries = entriesQuery.data ?? []
    try {
      // A just-added field lives on the catalog; wait for that save so the new entry cannot miss it.
      await pendingCatalogSave.current
      const previous = [...entries].sort((left, right) => left.order - right.order).at(-1)
      const now = Date.now()
      // 先只在内存里占一个位；用户真的保存时才写库，避免「点一下就多一条空条目」。
      const pending: EncyclopediaEntry = {
        id: nextEntryId(),
        encyclopediaDefinitionId: definitionId,
        title: '',
        aliases: [],
        body: '',
        values: {},
        tagIds: [],
        order: previous === undefined ? entries.length : previous.order + 1,
        createdAt: now,
        updatedAt: now,
        deleted: false,
      }
      registerPendingEntry(pending)
      selectEntry(pending.id)
    } catch (error) {
      console.error('[EncyclopediaWorkspace] create failed:', error)
      toast.error('创建失败')
    }
  }, [definitionId, entriesQuery.data, selectEntry])

  const save = useCallback(async (draft: EncyclopediaRuntimeSaveDraft) => {
    if (selectedId === null) return
    const { baseInformation } = draft
    const pending = readPendingEntry(selectedId)
    try {
      if (pending !== undefined) {
        // 首次保存才把占位条目落库，然后用同一 id 走统一的运行时保存（值 + 关系）。
        await createEntry.mutateAsync({
          ...pending,
          title: baseInformation.title,
          aliases: baseInformation.aliases,
          ...(baseInformation.header === undefined ? {} : { header: baseInformation.header }),
          body: baseInformation.body,
        })
        dropPendingEntry(selectedId)
      }
      await saveEntry.mutateAsync({
        id: selectedId,
        title: baseInformation.title,
        aliases: baseInformation.aliases,
        header: baseInformation.header,
        body: baseInformation.body,
        values: draft.values,
        relations: draft.relations,
      })
      toast('已保存')
    } catch (error) {
      console.error('[EncyclopediaWorkspace] save failed:', error)
      toast.error('保存失败')
      throw error
    }
  }, [createEntry, saveEntry, selectedId])

  /** Persist the structure edited in「创建模板」; the entry form no longer changes the schema. */
  const saveTemplate = useCallback(async (model: CatalogTemplateModel) => {
    pendingCatalogSave.current = saveCatalog.mutateAsync(model).catch((error: unknown) => {
      console.error('[EncyclopediaWorkspace] catalog save failed:', error)
      toast.error('模板保存失败')
    })
    await pendingCatalogSave.current
  }, [saveCatalog])

  const remove = useCallback(async (id: string) => {
    try {
      await deleteEntry.mutateAsync(id)
      if (selectedId === id) showDefinitionList()
      toast('已移至回收站')
    } catch (error) {
      console.error('[EncyclopediaWorkspace] delete failed:', error)
      toast.error('删除失败')
    }
  }, [deleteEntry, selectedId, showDefinitionList])

  const reorder = useCallback(async (ids: string[]) => {
    try {
      await reorderEntries.mutateAsync(ids)
    } catch (error) {
      console.error('[EncyclopediaWorkspace] reorder failed:', error)
      toast.error('排序失败')
    }
  }, [reorderEntries])

  const navigateRelation = useCallback((entryId: string) => {
    const local = (entriesQuery.data ?? []).some((entry) => entry.id === entryId)
    if (local) {
      selectEntry(entryId)
      return
    }
    const target = targetEntriesByDefinition.find(({ entries }) =>
      entries.some((entry) => entry.id === entryId))
    if (target !== undefined) {
      const ref = { definitionId: target.definitionId, entryId }
      if (onRouteChange !== undefined) {
        onRouteChange({ kind: 'entry-editor', ref })
      } else {
        onNavigateEntry?.(ref)
      }
    }
  }, [entriesQuery.data, onNavigateEntry, onRouteChange, selectEntry, targetEntriesByDefinition])

  if (definitionQuery.isLoading || definitionsQuery.isLoading || fieldsQuery.isLoading || entriesQuery.isLoading) {
    return <div className={CENTER_STATE}><span className={LOADING_TEXT}>加载中…</span></div>
  }
  if (definitionQuery.isError || definitionsQuery.isError || fieldsQuery.isError || entriesQuery.isError) {
    return <div className={CENTER_STATE}><span className="text-sm text-error">百科数据加载失败</span></div>
  }
  const definition = definitionQuery.data
  if (definition === null || definition === undefined || definition.deleted) {
    return <div className={CENTER_STATE}><span className={EMPTY_HINT}>百科定义不存在或已删除</span></div>
  }

  if (selectedId !== null) {
    const pendingEntry = readPendingEntry(selectedId)
    if (pendingEntry !== undefined) {
      // 尚未落库的新条目：直接用内存占位渲染，不查库（查也是空的）。
      return (
        <EncyclopediaEntryEditor
          key={pendingEntry.id}
          entry={pendingEntry}
          model={{ definition, fields }}
          relations={EMPTY_RELATIONS}
          relationOptionsByField={relationOptionsByField}
          saving={saveEntry.isPending || createEntry.isPending}
          onBack={() => { dropPendingEntry(pendingEntry.id); showDefinitionList() }}
          onSave={save}
          onNavigateRelation={navigateRelation}
        />
      )
    }
    if (selectedEntryQuery.isLoading || relationQuery.isLoading) {
      return <div className={CENTER_STATE}><span className={LOADING_TEXT}>加载中…</span></div>
    }
    const entry = selectedEntryQuery.data
    if (entry === null || entry === undefined || entry.deleted || entry.encyclopediaDefinitionId !== definitionId) {
      return (
        <div className={CENTER_STATE}>
          <span className="text-sm text-ink-muted">条目不存在或已删除</span>
          <button type="button" onClick={showDefinitionList} className={EMPTY_HINT}>返回列表</button>
        </div>
      )
    }
    return (
      <EncyclopediaEntryEditor
        key={entry.id}
        entry={entry}
        model={{ definition, fields }}
        relations={relationQuery.data ?? []}
        relationOptionsByField={relationOptionsByField}
        saving={saveEntry.isPending}
        onBack={showDefinitionList}
        onSave={save}
        onNavigateRelation={navigateRelation}
      />
    )
  }

  return (
    <>
      <EncyclopediaEntryList
        definitionName={catalogDisplayName(definition)}
        entries={entriesQuery.data ?? []}
        loading={entriesQuery.isLoading}
        creating={createEntry.isPending}
        reordering={reorderEntries.isPending}
        onSelect={selectEntry}
        onCreate={() => void create()}
        onOpenTemplate={() => setTemplateOpen(true)}
        onDelete={(id) => void remove(id)}
        onReorder={(ids) => void reorder(ids)}
      />
      <CatalogTemplateDialog
        open={templateOpen}
        model={{ definition, fields }}
        templates={(definitionsQuery.data ?? []).map((candidate) => ({
          definition: candidate,
          fields: (allFieldsQuery.data ?? []).filter(
            (field) => field.encyclopediaDefinitionId === candidate.id),
        }))}
        onSave={saveTemplate}
        onOpenChange={setTemplateOpen}
      />
    </>
  )
}
