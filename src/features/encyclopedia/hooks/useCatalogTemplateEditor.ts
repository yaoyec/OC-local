'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { BaseFieldConfig } from '@/lib/encyclopedia/types'
import { baseFieldConfiguration } from '../base-fields'
import {
  applyFieldDraft,
  createCatalogField,
  createCatalogSection,
  orderedCatalogFields,
  orderedCatalogSections,
  reorderCatalogItems,
  withFieldOrder,
  withSectionOrder,
} from '../catalog-utils'
import type { CatalogFieldDraft, CatalogTemplateModel } from '../types'

export interface CatalogTemplateEditorOptions {
  model: CatalogTemplateModel
  onChange: (model: CatalogTemplateModel) => void
}

export interface CatalogTemplateEditorState {
  draft: CatalogTemplateModel
  setName: (name: string) => void
  replace: (model: CatalogTemplateModel) => void
  addSection: (title: string, index?: number) => void
  renameSection: (sectionId: string, title: string) => void
  removeSection: (sectionId: string) => void
  reorderSection: (activeId: string, overId: string) => void
  addField: (sectionId: string, field: CatalogFieldDraft, slotIndex?: number) => void
  renameField: (fieldId: string, label: string) => void
  /** 改名 + 改类型（类型变了要连带修好 cardinality / 目标分类 / 时间语义） */
  updateField: (fieldId: string, draft: CatalogFieldDraft) => void
  removeField: (fieldId: string) => void
  reorderField: (sectionId: string, activeId: string, overId: string) => void
  setBaseField: (key: BaseFieldConfig['key'], patch: Partial<Omit<BaseFieldConfig, 'key'>>) => void
}

/** Immutable editor over canonical definition and field rows; it never receives entry values. */
export function useCatalogTemplateEditor({
  model,
  onChange,
}: CatalogTemplateEditorOptions): CatalogTemplateEditorState {
  const [draft, setDraft] = useState(model)
  const sourceRef = useRef(model)
  const draftRef = useRef(model)
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    if (sourceRef.current === model) return
    sourceRef.current = model
    draftRef.current = model
    setDraft(model)
  }, [model])

  /**
   * Applying the update outside the state updater matters: React may invoke an updater twice
   * (StrictMode) to prove it is pure, and a duplicated add would mint two ids and persist twice.
   */
  const commit = useCallback((update: (current: CatalogTemplateModel) => CatalogTemplateModel) => {
    const next = update(draftRef.current)
    draftRef.current = next
    sourceRef.current = next
    setDraft(next)
    onChangeRef.current(next)
  }, [])

  const replace = useCallback((next: CatalogTemplateModel) => {
    commit(() => next)
  }, [commit])

  const setName = useCallback((name: string) => {
    commit((current) => ({
      ...current,
      definition: { ...current.definition, name, updatedAt: Date.now() },
    }))
  }, [commit])

  const addSection = useCallback((title: string, index?: number) => {
    commit((current) => {
      const sections = orderedCatalogSections(current.definition)
      const insertionIndex = Math.max(0, Math.min(index ?? sections.length, sections.length))
      sections.splice(insertionIndex, 0, createCatalogSection(title, insertionIndex))
      const activeSections = withSectionOrder(sections)
      const activeById = new Map(activeSections.map((section) => [section.id, section]))
      const newIds = new Set(
        activeSections
          .filter((section) => !current.definition.sections.some((existing) => existing.id === section.id))
          .map((section) => section.id),
      )
      return {
        ...current,
        definition: {
          ...current.definition,
          sections: [
            ...current.definition.sections.map((section) => activeById.get(section.id) ?? section),
            ...activeSections.filter((section) => newIds.has(section.id)),
          ],
          updatedAt: Date.now(),
        },
      }
    })
  }, [commit])

  const renameSection = useCallback((sectionId: string, title: string) => {
    commit((current) => ({
      ...current,
      definition: {
        ...current.definition,
        sections: current.definition.sections.map((section) =>
          section.id === sectionId ? { ...section, title } : section,
        ),
        updatedAt: Date.now(),
      },
    }))
  }, [commit])

  const removeSection = useCallback((sectionId: string) => {
    commit((current) => {
      const activeSections = withSectionOrder(
        orderedCatalogSections(current.definition).filter((section) => section.id !== sectionId),
      )
      const activeById = new Map(activeSections.map((section) => [section.id, section]))
      return {
        ...current,
        definition: {
          ...current.definition,
          sections: current.definition.sections.map((section) => {
            if (section.id === sectionId) return { ...section, deleted: true }
            return activeById.get(section.id) ?? section
          }),
          updatedAt: Date.now(),
        },
        fields: current.fields.map((field) =>
          field.sectionId === sectionId && !field.deleted
            ? { ...field, deleted: true, updatedAt: Date.now() }
            : field),
      }
    })
  }, [commit])

  const reorderSection = useCallback((activeId: string, overId: string) => {
    commit((current) => {
      const activeSections = withSectionOrder(
        reorderCatalogItems(orderedCatalogSections(current.definition), activeId, overId),
      )
      const activeById = new Map(activeSections.map((section) => [section.id, section]))
      return {
        ...current,
        definition: {
          ...current.definition,
          sections: current.definition.sections.map((section) => activeById.get(section.id) ?? section),
          updatedAt: Date.now(),
        },
      }
    })
  }, [commit])

  const addField = useCallback((
    sectionId: string,
    fieldDraft: CatalogFieldDraft,
    slotIndex?: number,
  ) => {
    commit((current) => {
      const siblings = orderedCatalogFields(current.fields, sectionId)
      // Labels are unique per section (the dialog enforces it); a repeated add is always an accident.
      if (siblings.some((field) => field.label === fieldDraft.label.trim())) return current
      const insertionIndex = Math.max(0, Math.min(slotIndex ?? siblings.length, siblings.length))
      siblings.splice(
        insertionIndex,
        0,
        createCatalogField(current.definition.id, sectionId, fieldDraft, insertionIndex),
      )
      const orderedSiblings = withFieldOrder(siblings)
      const byId = new Map(orderedSiblings.map((item) => [item.id, item]))
      return {
        ...current,
        fields: [
          ...current.fields.map((item) => byId.get(item.id) ?? item),
          ...orderedSiblings.filter(
            (item) => !current.fields.some((existing) => existing.id === item.id),
          ),
        ],
      }
    })
  }, [commit])

  const renameField = useCallback((fieldId: string, label: string) => {
    commit((current) => ({
      ...current,
      fields: current.fields.map((field) =>
        field.id === fieldId ? { ...field, label, updatedAt: Date.now() } : field,
      ),
    }))
  }, [commit])

  /**
   * 改字段名 + 类型。连带属性（cardinality / targetDefinitionIds / semanticRole）
   * 的统一收敛在 `applyFieldDraft` 里，与模板导入共用同一套规则。
   */
  const updateField = useCallback((fieldId: string, draft: CatalogFieldDraft) => {
    commit((current) => ({
      ...current,
      fields: current.fields.map((field) =>
        field.id === fieldId ? applyFieldDraft(field, draft) : field,
      ),
    }))
  }, [commit])

  const removeField = useCallback((fieldId: string) => {
    commit((current) => {
      const removed = current.fields.find((field) => field.id === fieldId)
      if (removed === undefined || removed.deleted) return current
      const siblings = withFieldOrder(
        orderedCatalogFields(current.fields, removed.sectionId).filter((field) => field.id !== fieldId),
      )
      const byId = new Map(siblings.map((field) => [field.id, field]))
      return {
        ...current,
        fields: current.fields.map((field) => {
          if (field.id === fieldId) return { ...field, deleted: true, updatedAt: Date.now() }
          return byId.get(field.id) ?? field
        }),
      }
    })
  }, [commit])

  const reorderField = useCallback((sectionId: string, activeId: string, overId: string) => {
    commit((current) => {
      const siblings = withFieldOrder(
        reorderCatalogItems(orderedCatalogFields(current.fields, sectionId), activeId, overId),
      )
      const byId = new Map(siblings.map((field) => [field.id, field]))
      return {
        ...current,
        fields: current.fields.map((field) => byId.get(field.id) ?? field),
      }
    })
  }, [commit])

  const setBaseField = useCallback((
    key: BaseFieldConfig['key'],
    patch: Partial<Omit<BaseFieldConfig, 'key'>>,
  ) => {
    commit((current) => {
      // Seed from the resolved defaults so unconfigured rows (e.g. the retired header row) keep
      // their visibility instead of reappearing the first time a sibling is renamed.
      const base = current.definition.baseFields
        ?? baseFieldConfiguration(current.definition)
      const next = base.map((item) => (item.key === key ? { ...item, ...patch } : item))
      return {
        ...current,
        definition: { ...current.definition, baseFields: next, updatedAt: Date.now() },
      }
    })
  }, [commit])

  return {
    draft,
    setName,
    replace,
    addSection,
    renameSection,
    removeSection,
    reorderSection,
    addField,
    renameField,
    updateField,
    removeField,
    reorderField,
    setBaseField,
  }
}
