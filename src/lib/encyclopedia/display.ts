export const UNNAMED_CATALOG = '未命名分类'

/**
 * User-facing catalog name.
 *
 * Migrated placeholder catalogs were stored with `name === id` (`c_mw0ko4te68s6`), which used to
 * leak the internal key into the sidebar and relation menus. The id is never a label.
 */
export function catalogDisplayName(definition: { id: string; name?: string | undefined }): string {
  const name = definition.name?.trim() ?? ''
  if (name === '' || name === definition.id) return UNNAMED_CATALOG
  return name
}
