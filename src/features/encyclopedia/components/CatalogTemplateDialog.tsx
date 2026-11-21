'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ADD_ACTION,
  BTN_PRIMARY,
  BTN_QUIET,
  ICON_BTN,
  PAGE_TITLE,
} from '@/lib/ui-tokens'
import { catalogDisplayName } from '@/lib/encyclopedia/display'
import {
  describeTemporalConflicts,
  temporalRoleConflicts,
} from '@/lib/encyclopedia/temporal-roles'
import type { FieldDefinition } from '@/lib/encyclopedia/types'
import {
  CATALOG_FIELD_TYPE_LABELS,
  type CatalogFieldDraft,
  type CatalogTemplateModel,
} from '../types'
import { orderedCatalogFields, orderedCatalogSections } from '../catalog-utils'
import { useCatalogTemplateEditor } from '../hooks/useCatalogTemplateEditor'
import { applyCatalogStructure, type CatalogStructureSource } from '../structure-clone'
import { CatalogFieldDialog } from './CatalogFieldDialog'
import { CatalogNameDialog } from './CatalogNameDialog'
import { CatalogSectionBlock } from './CatalogSectionBlock'

export interface CatalogTemplateDialogProps {
  open: boolean
  model: CatalogTemplateModel
  /** Other catalogs whose structure can be applied as a template. */
  templates?: readonly CatalogStructureSource[]
  /** Persist once on confirm; closing without saving keeps the old structure. */
  onSave: (model: CatalogTemplateModel) => Promise<void> | void
  onOpenChange: (open: boolean) => void
}

/**
 * 模板编辑器的字段格内容。
 *
 * 排序用**上下箭头按钮**，与小节一致：按钮比拖拽更可预期，也不会因为图片字段
 * 独占两格而在拖动时出现落点歧义。`col-span-2` 让图片字段独占整行，两列外观不变。
 */
function FieldCell({
  field,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
  onRename,
  onRemove,
}: {
  field: FieldDefinition
  canMoveUp: boolean
  canMoveDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onRename: (field: FieldDefinition) => void
  onRemove: (fieldId: string) => void
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-24 shrink-0 truncate text-sm text-ink">{field.label}</span>
      <span className="w-8 shrink-0 text-[11px] text-ink-faint">
        {CATALOG_FIELD_TYPE_LABELS[field.type]}
      </span>
      {/* 与小节标题的动作组结构一致：↑ ↓ 编辑 删除 四键同组、紧挨着 */}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onMoveUp}
          disabled={!canMoveUp}
          className={ICON_BTN}
          aria-label={`上移字段「${field.label}」`}
        >
          <ArrowUp size={11} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={onMoveDown}
          disabled={!canMoveDown}
          className={ICON_BTN}
          aria-label={`下移字段「${field.label}」`}
        >
          <ArrowDown size={11} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => onRename(field)}
          className={ICON_BTN}
          aria-label={`编辑字段「${field.label}」`}
        >
          <Pencil size={11} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => onRemove(field.id)}
          className={`${ICON_BTN} hover:text-error`}
          aria-label={`删除字段「${field.label}」`}
        >
          <Trash2 size={11} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}

export function CatalogTemplateDialog({
  open,
  model,
  templates = [],
  onSave,
  onOpenChange,
}: CatalogTemplateDialogProps) {
  const editor = useCatalogTemplateEditor({ model, onChange: () => undefined })
  const [saving, setSaving] = useState(false)
  const [applyOpen, setApplyOpen] = useState(false)
  const [sectionDialog, setSectionDialog] = useState<
    { mode: 'add' } | { mode: 'rename'; sectionId: string; title: string } | null
  >(null)
  const [fieldDialog, setFieldDialog] = useState<{ sectionId: string } | null>(null)
  const [editingField, setEditingField] = useState<FieldDefinition | null>(null)

  useEffect(() => {
    if (!open) return
    editor.replace(model)
    // Reseed only when the dialog opens or switches catalog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, model.definition.id])

  const sections = orderedCatalogSections(editor.draft.definition)
  const sectionFields = (sectionId: string) =>
    orderedCatalogFields(editor.draft.fields, sectionId)
  /** 时间语义重复时时间线不收录本分类，这里必须让用户看见原因。 */
  const temporalConflicts = temporalRoleConflicts(editor.draft.fields)

  const moveSection = (sectionId: string, delta: -1 | 1) => {
    const ids = sections.map((section) => section.id)
    const from = ids.indexOf(sectionId)
    const to = from + delta
    if (from < 0 || to < 0 || to >= ids.length) return
    editor.reorderSection(sectionId, ids[to] ?? sectionId)
  }

  /** 与 `moveSection` 同一套语义：在所属小节内与相邻字段换位。 */
  const moveField = (sectionId: string, fieldId: string, delta: -1 | 1) => {
    const ids = sectionFields(sectionId).map((field) => field.id)
    const from = ids.indexOf(fieldId)
    const to = from + delta
    if (from < 0 || to < 0 || to >= ids.length) return
    editor.reorderField(sectionId, fieldId, ids[to] ?? fieldId)
  }

  const confirmSave = async () => {
    setSaving(true)
    try {
      await onSave(editor.draft)
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  const availableTemplates = templates.filter(
    (template) => template.definition.id !== editor.draft.definition.id,
  )

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
        <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="shrink-0 px-5 pt-5 pb-2">
            <DialogTitle className={PAGE_TITLE}>{catalogDisplayName(editor.draft.definition)}</DialogTitle>
          </DialogHeader>

          <div className="main-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4">
            <div className="flex flex-col gap-6">
              {sections.length === 0 ? (
                <p className="py-8 text-center text-[12px] text-ink-faint">还没有小节</p>
              ) : null}

              {sections.map((section, index) => {
                const fields = sectionFields(section.id)
                return (
                  <CatalogSectionBlock
                    key={section.id}
                    title={section.title}
                    action={(
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveSection(section.id, -1)}
                          disabled={index === 0}
                          className={ICON_BTN}
                          aria-label={`上移小节「${section.title}」`}
                        >
                          <ArrowUp size={12} strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSection(section.id, 1)}
                          disabled={index === sections.length - 1}
                          className={ICON_BTN}
                          aria-label={`下移小节「${section.title}」`}
                        >
                          <ArrowDown size={12} strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSectionDialog({ mode: 'rename', sectionId: section.id, title: section.title })}
                          className={ICON_BTN}
                          aria-label={`重命名小节「${section.title}」`}
                        >
                          <Pencil size={12} strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          onClick={() => editor.removeSection(section.id)}
                          className={`${ICON_BTN} hover:text-error`}
                          aria-label={`删除小节「${section.title}」`}
                        >
                          <Trash2 size={12} strokeWidth={2} />
                        </button>
                      </div>
                    )}
                  >
                    <div className="flex flex-col">
                      {fields.length > 0 ? (
                        /* 扁平 grid：图片字段 col-span-2 独占整行，其余两列 */
                        <div className="grid grid-cols-2 gap-x-4">
                          {fields.map((field, fieldIndex) => (
                            <div
                              key={field.id}
                              className={`${field.type === 'image' ? 'col-span-2' : ''} flex min-w-0 items-center rounded-item border border-transparent px-2 py-1`}
                            >
                              <FieldCell
                                field={field}
                                canMoveUp={fieldIndex > 0}
                                canMoveDown={fieldIndex < fields.length - 1}
                                onMoveUp={() => moveField(section.id, field.id, -1)}
                                onMoveDown={() => moveField(section.id, field.id, 1)}
                                onRename={setEditingField}
                                onRemove={(fieldId) => editor.removeField(fieldId)}
                              />
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setFieldDialog({ sectionId: section.id })}
                          className={ADD_ACTION}
                          aria-label={`在「${section.title}」添加字段`}
                        >
                          <Plus size={12} strokeWidth={2} />
                          <span>添加字段</span>
                        </button>
                      </div>
                    </div>
                  </CatalogSectionBlock>
                )
              })}

              <button
                type="button"
                onClick={() => setSectionDialog({ mode: 'add' })}
                className={ADD_ACTION}
                aria-label="添加小节"
              >
                <Plus size={12} strokeWidth={2} />
                <span>添加小节</span>
              </button>

              {temporalConflicts.length > 0 ? (
                <p className="-mt-3 text-[12px] text-error">
                  {describeTemporalConflicts(temporalConflicts)}时间字段，时间线不会收录本分类
                </p>
              ) : null}
            </div>
          </div>

          <DialogFooter className="shrink-0 border-t border-line px-5 py-3">
            <div className="flex w-full items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setApplyOpen(true)}
                disabled={saving || availableTemplates.length === 0}
                className={BTN_QUIET}
              >
                应用已有模板
              </button>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  disabled={saving}
                  className={BTN_QUIET}
                >
                  取消
                </button>
                <button type="button" onClick={() => void confirmSave()} disabled={saving} className={BTN_PRIMARY}>
                  {saving ? '保存中…' : '保存模板'}
                </button>
              </div>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={applyOpen} onOpenChange={setApplyOpen}>
        <DialogContent className="max-w-sm p-5">
          <DialogHeader>
            <DialogTitle className={PAGE_TITLE}>应用已有模板</DialogTitle>
          </DialogHeader>
          <div className="flex max-h-64 flex-col overflow-y-auto">
            {availableTemplates.map((template) => {
              const sectionCount = template.definition.sections
                .filter((section) => section.deleted !== true).length
              const fieldCount = template.fields.filter((field) => !field.deleted).length
              return (
                <button
                  key={template.definition.id}
                  type="button"
                  onClick={() => {
                    const cloned = applyCatalogStructure(template, editor.draft.definition)
                    editor.replace(cloned)
                    setApplyOpen(false)
                  }}
                  className="flex items-center gap-3 border-b border-line px-1 py-2 text-left text-[13px] text-ink last:border-b-0 hover:bg-[var(--oc-hover)]"
                >
                  <span className="min-w-0 flex-1 truncate">{catalogDisplayName(template.definition)}</span>
                  <span className="shrink-0 text-[11px] text-ink-faint">
                    {sectionCount} 小节 · {fieldCount} 字段
                  </span>
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-ink-faint">应用后仍需保存模板才会生效。</p>
        </DialogContent>
      </Dialog>

      <CatalogNameDialog
        open={sectionDialog !== null}
        title={sectionDialog?.mode === 'rename' ? '重命名小节' : '添加小节'}
        initialValue={sectionDialog?.mode === 'rename' ? sectionDialog.title : ''}
        confirmLabel={sectionDialog?.mode === 'rename' ? '保存' : '添加'}
        existingNames={sections.map((section) => section.title)}
        onOpenChange={(next) => { if (!next) setSectionDialog(null) }}
        onSubmit={(title) => {
          if (sectionDialog === null) return
          if (sectionDialog.mode === 'add') editor.addSection(title)
          else editor.renameSection(sectionDialog.sectionId, title)
          setSectionDialog(null)
        }}
      />

      {/* 新增字段 */}
      <CatalogFieldDialog
        open={fieldDialog !== null}
        existingLabels={fieldDialog === null ? [] : sectionFields(fieldDialog.sectionId).map((field) => field.label)}
        targetOptions={templates.map((template) => ({
          id: template.definition.id,
          name: catalogDisplayName(template.definition),
        }))}
        onOpenChange={(next) => { if (!next) setFieldDialog(null) }}
        onSubmit={(field: CatalogFieldDraft) => {
          if (fieldDialog !== null) editor.addField(fieldDialog.sectionId, field)
        }}
      />

      {/* 编辑字段：改名字 + 改类型（同一个对话框，复用了「添加字段」那套控件） */}
      <CatalogFieldDialog
        open={editingField !== null}
        editing={editingField === null ? null : {
          label: editingField.label,
          type: editingField.type,
          // `semanticRole` 取值域比时间角色宽（还含 avatar/cover 等），这里只认时间语义
          ...(editingField.metadata?.semanticRole === 'temporal-start'
            || editingField.metadata?.semanticRole === 'temporal-end'
            ? { temporalRole: editingField.metadata.semanticRole }
            : {}),
          ...(editingField.targetDefinitionIds === undefined
            ? {}
            : { targetDefinitionIds: editingField.targetDefinitionIds }),
        }}
        existingLabels={editingField === null
          ? []
          : sectionFields(editingField.sectionId).map((field) => field.label)}
        targetOptions={templates.map((template) => ({
          id: template.definition.id,
          name: catalogDisplayName(template.definition),
        }))}
        onOpenChange={(next) => { if (!next) setEditingField(null) }}
        onSubmit={(field: CatalogFieldDraft) => {
          if (editingField !== null) editor.updateField(editingField.id, field)
          setEditingField(null)
        }}
      />
    </>
  )
}
