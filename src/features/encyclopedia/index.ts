export {
  CATALOG_FIELD_TYPE_LABELS,
  isEntryReference,
  readCatalogImageMetadata,
} from './types'
export type {
  CatalogFieldDraft,
  CatalogImageMetadata,
  CatalogTemplateModel,
  EncyclopediaBaseValues,
  EncyclopediaFieldValues,
  EncyclopediaRelationOption,
  EncyclopediaRelationOptionsByField,
} from './types'
export type { EntryRef, WorkspaceRoute } from '@/lib/encyclopedia/types'

export {
  createCatalogField,
  createCatalogId,
  createCatalogSection,
  orderedCatalogFields,
  orderedCatalogSections,
  reorderCatalogItems,
  updateCatalogModelDefinition,
  updateCatalogModelFields,
  withFieldOrder,
  withSectionOrder,
} from './catalog-utils'

export { useCatalogTemplateEditor } from './hooks/useCatalogTemplateEditor'
export type {
  CatalogTemplateEditorOptions,
  CatalogTemplateEditorState,
} from './hooks/useCatalogTemplateEditor'

export { CatalogBaseInformation, CatalogEditor } from './components/CatalogEditor'
export type {
  CatalogBaseInformationProps,
  CatalogEditorProps,
} from './components/CatalogEditor'
export { CatalogFieldDialog } from './components/CatalogFieldDialog'
export type { CatalogFieldDialogProps } from './components/CatalogFieldDialog'
export { CatalogFieldGrid } from './components/CatalogFieldGrid'
export type { CatalogFieldGridProps } from './components/CatalogFieldGrid'
export { CatalogFieldRenderer } from './components/CatalogFieldRenderer'
export type { CatalogFieldRendererProps } from './components/CatalogFieldRenderer'
export { CatalogNameDialog } from './components/CatalogNameDialog'
export type { CatalogNameDialogProps } from './components/CatalogNameDialog'
export { CatalogRelationSelector } from './components/CatalogRelationSelector'
export type { CatalogRelationSelectorProps } from './components/CatalogRelationSelector'
export { CatalogSectionBlock } from './components/CatalogSectionBlock'
export type { CatalogSectionBlockProps } from './components/CatalogSectionBlock'
export { CatalogTemplateDialog } from './components/CatalogTemplateDialog'
export type { CatalogTemplateDialogProps } from './components/CatalogTemplateDialog'

export { useEncyclopediaEntryDraft } from './hooks/useEncyclopediaEntryDraft'
export type {
  EncyclopediaEntryDraft,
  EncyclopediaRuntimeSaveDraft,
  UseEncyclopediaEntryDraftOptions,
} from './hooks/useEncyclopediaEntryDraft'
export { EncyclopediaEntryList } from './components/EncyclopediaEntryList'
export type { EncyclopediaEntryListProps } from './components/EncyclopediaEntryList'
export { EncyclopediaEntryEditor } from './components/EncyclopediaEntryEditor'
export type { EncyclopediaEntryEditorProps } from './components/EncyclopediaEntryEditor'
export { EncyclopediaWorkspace } from './components/EncyclopediaWorkspace'
export type { EncyclopediaWorkspaceProps } from './components/EncyclopediaWorkspace'
