'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { snapshotKey, useDirtySnapshot } from '@/lib/dirty'
import type {
  EncyclopediaEntry,
  EntryReference,
  EntryRelation,
  FieldDefinition,
  FieldValue,
  StoredFieldValue,
} from '@/lib/encyclopedia/types'
import type { EncyclopediaBaseValues, EncyclopediaFieldValues } from '../types'

interface RuntimeDraft {
  baseInformation: EncyclopediaBaseValues
  values: Record<string, FieldValue | undefined>
}

type RuntimeFieldsDraft = Omit<RuntimeDraft, 'baseInformation'> & {
  baseInformation: Omit<EncyclopediaBaseValues, 'body'>
}

function fieldsDraft(
  baseInformation: EncyclopediaBaseValues,
  values: Record<string, FieldValue | undefined>,
): RuntimeFieldsDraft {
  const { body: _body, ...baseFields } = baseInformation
  return { baseInformation: baseFields, values }
}

function baseFromEntry(entry: EncyclopediaEntry): EncyclopediaBaseValues {
  return {
    title: entry.title,
    aliases: [...entry.aliases],
    header: entry.header,
    body: entry.body,
  }
}

function relationReference(relation: EntryRelation): EntryReference {
  return {
    ...(relation.targetEntryId === undefined ? {} : { entryId: relation.targetEntryId }),
    ...(relation.targetLabel === undefined ? {} : { label: relation.targetLabel }),
    ...(relation.relation === undefined ? {} : { relation: relation.relation }),
    ...(relation.unresolved === undefined ? {} : { unresolved: relation.unresolved }),
  }
}

function draftFromEntry(
  entry: EncyclopediaEntry,
  fields: readonly FieldDefinition[],
  relations: readonly EntryRelation[],
): RuntimeDraft {
  const values: Record<string, FieldValue | undefined> = { ...entry.values }
  for (const field of fields) {
    if (field.type !== 'relation') continue
    values[field.id] = {
      type: 'relation',
      value: relations
        .filter((relation) => relation.fieldDefinitionId === field.id && !relation.deleted)
        .sort((left, right) => left.order - right.order)
        .map(relationReference),
    }
  }
  return { baseInformation: baseFromEntry(entry), values }
}

export interface EncyclopediaRuntimeSaveDraft {
  baseInformation: EncyclopediaBaseValues
  values: Record<string, StoredFieldValue>
  relations: Array<{ fieldDefinitionId: string; references: EntryReference[] }>
}

function saveDraft(
  draft: RuntimeDraft,
  fields: readonly FieldDefinition[],
): EncyclopediaRuntimeSaveDraft {
  const values: Record<string, StoredFieldValue> = {}
  for (const [fieldId, value] of Object.entries(draft.values)) {
    if (value?.type === 'text' || value?.type === 'image') values[fieldId] = value
  }
  const relationFieldIds = new Set<string>()
  const relations = fields
    .filter((field) => field.type === 'relation')
    .map((field) => {
      if (relationFieldIds.has(field.id)) throw new Error(`Duplicate relation field: ${field.id}`)
      relationFieldIds.add(field.id)
      const value = draft.values[field.id]
      return {
        fieldDefinitionId: field.id,
        references: value?.type === 'relation' ? [...value.value] : [],
      }
    })
  return { baseInformation: draft.baseInformation, values, relations }
}

export interface UseEncyclopediaEntryDraftOptions {
  entry: EncyclopediaEntry
  fields: readonly FieldDefinition[]
  relations: readonly EntryRelation[]
  saving: boolean
  onSave: (draft: EncyclopediaRuntimeSaveDraft) => Promise<void>
}

/** Controlled runtime form with snapshot-derived dirty state and external-update rebasing. */
export function useEncyclopediaEntryDraft({
  entry,
  fields,
  relations,
  saving,
  onSave,
}: UseEncyclopediaEntryDraftOptions) {
  const initial = draftFromEntry(entry, fields, relations)
  const [baseInformation, setBaseInformation] = useState(initial.baseInformation)
  const [values, setValues] = useState<Record<string, FieldValue | undefined>>(initial.values)

  const snapshot = useMemo(
    () => fieldsDraft(baseInformation, values),
    [baseInformation, values],
  )
  const { dirty: fieldsDirty, markClean } = useDirtySnapshot(snapshot)
  const lastLoadedKeyRef = useRef(snapshotKey({
    entryUpdatedAt: entry.updatedAt,
    fields: fields.map((field) => [field.id, field.updatedAt, field.deleted]),
    relations: relations.map((relation) => [relation.id, relation.updatedAt, relation.deleted]),
  }))

  useEffect(() => {
    if (saving || fieldsDirty) return
    const loadedKey = snapshotKey({
      entryUpdatedAt: entry.updatedAt,
      fields: fields.map((field) => [field.id, field.updatedAt, field.deleted]),
      relations: relations.map((relation) => [relation.id, relation.updatedAt, relation.deleted]),
    })
    if (loadedKey === lastLoadedKeyRef.current) return
    const next = draftFromEntry(entry, fields, relations)
    setBaseInformation(next.baseInformation)
    setValues(next.values)
    markClean(snapshotKey(fieldsDraft(next.baseInformation, next.values)))
    lastLoadedKeyRef.current = loadedKey
  }, [entry, fields, fieldsDirty, markClean, relations, saving])

  const setValue = (fieldId: string, value: FieldValue) => {
    setValues((current) => ({ ...current, [fieldId]: value }))
  }

  const save = async (nextBody: string = baseInformation.body) => {
    const submittedBaseInformation = { ...baseInformation, body: nextBody }
    const submittedValues = values
    const next = saveDraft({
      baseInformation: submittedBaseInformation,
      values: submittedValues,
    }, fields)
    await onSave(next)
    markClean(snapshotKey(fieldsDraft(submittedBaseInformation, submittedValues)))
  }

  return {
    baseInformation,
    setBaseInformation,
    values: values as EncyclopediaFieldValues,
    setValue,
    fieldsDirty,
    save,
  }
}

export type EncyclopediaEntryDraft = ReturnType<typeof useEncyclopediaEntryDraft>
