/**
 * 字段表 —— 决定「表单上有哪些行、什么顺序、叫什么名字」。
 *
 * 三层概念，别混：
 * - **内置字段**：实体本来就有对应的列（`race` / `faction` / …）。字段表只决定它显不显示、排第几、叫什么，
 *   值永远走原来的列 —— 因此隐藏 / 改显示名都**不动数据**，改回来就全在。
 * - **自定义字段**：字段表里新增的行，值存实体的 `custom` 对象（仓库模式写 frontmatter，键 = `key`）。
 * - **正文/关系/图片**（bio、document、relatedCharacters、gallery…）不在字段表里，永远在表单上。
 *
 * 存哪：有文件夹时读写 `.ocstudio/fields.json`（跟文件夹走，永久生效）；没有文件夹（浏览器预览）存 `meta` 表那条单例。
 * 范围：当前库 × 该类实体的**全部条目**（不是只对新条目生效）。
 */

/**
 * 目前开放字段表的实体类型。
 *
 * 全部是「有基本信息表单」的实体：角色 / 事件 / 国家 / 词条。
 * 词条只有标签一个内置行；新增实体类型时这里、defaults 与 vault 的键表一起加。
 */
export const FIELD_KINDS = ['character', 'event', 'country', 'worldEntry'] as const

export type FieldKind = (typeof FIELD_KINDS)[number]

/** 自定义分类的 id 前缀；frontmatter 里写这个（改名不动笔记） */
export const CATEGORY_PREFIX = 'c_'

/**
 * 自定义分类：用户自建的一类条目（装备 / 技能 / 组织…）。
 *
 * 条目复用词条表（`WorldEntry.collectionId` = 本分类 id），
 * 字段值存条目的 `custom[key]`；每个分类有**自己的**字段表，互不影响。
 */
export interface CustomCategory {
  /** 稳定 id（`c_` 前缀）；侧边栏选中态与 frontmatter 都用它，改名不需要动笔记 */
  id: string
  /** 显示名（侧边栏 / 列表页头 / 设置里显示） */
  name: string
  /** lucide 图标名（白名单见 features/categories/category-icon） */
  icon: string
  /** 该分类自己的字段表；全部是自建字段（值存 custom[key]） */
  fields: FieldDef[]
  /** 侧边栏顺序 */
  order: number
}

/** 侧边栏「图鉴」组里自定义分类的选中标识；内置项仍用中文 label */
export const CATEGORY_ITEM_PREFIX = '__cat__:'

export function categoryItemKey(id: string): string {
  return `${CATEGORY_ITEM_PREFIX}${id}`
}

/** 从 activeItem 里解析自定义分类 id；不是分类项返回 null */
export function parseCategoryItemKey(item: string | null): string | null {
  if (item === null || !item.startsWith(CATEGORY_ITEM_PREFIX)) return null
  const id = item.slice(CATEGORY_ITEM_PREFIX.length).trim()
  return id === '' ? null : id
}

/** 移动端图鉴子页签里分类的选中标识（`cat:<id>`；与侧边栏 `__cat__:` 是两个空间） */
export const CATEGORY_SUBTAB_PREFIX = 'cat:'

export function categorySubTabKey(id: string): `cat:${string}` {
  return `${CATEGORY_SUBTAB_PREFIX}${id}` as const
}

/** 从移动端图鉴子页签里解析分类 id；不是分类页签返回 null */
export function parseCategorySubTab(tab: string): string | null {
  if (!tab.startsWith(CATEGORY_SUBTAB_PREFIX)) return null
  const id = tab.slice(CATEGORY_SUBTAB_PREFIX.length).trim()
  return id === '' ? null : id
}

/**
 * 控件类型。`text` 覆盖绝大多数；其余是内置字段专用的特化控件。
 * 自定义字段 v1 只有 `text`（文本框），够用且不需要额外存储结构。
 */
export type FieldType = 'text' | 'bool' | 'tags' | 'country' | 'countryParent'

export interface FieldDef {
  /** 稳定标识：内置字段用列名（race / faction / …），自定义字段用 `f_` 前缀 */
  id: string
  /** 显示名（可改；改它不影响数据） */
  label: string
  type: FieldType
  /** 自定义字段写进 frontmatter / custom 的键；内置字段留空（走实体列） */
  key?: string
}

export interface FieldConfig {
  character: FieldDef[]
  event: FieldDef[]
  country: FieldDef[]
  worldEntry: FieldDef[]
  /** 用户自建分类（每类一张独立字段表） */
  categories: CustomCategory[]
}

export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  character: '角色基本信息',
  event: '事件信息',
  country: '国家基本信息',
  worldEntry: '词条信息',
}

/**
 * 能不能自建字段（往字段表里加一行没有对应列的新字段）。
 * 词条暂时不行：词条的编辑是「标题 + 正文 + 分类/标签」的内联形态，没有表单钩子可挂自定义值。
 * 内置字段的显示/改名/排序对三种实体都生效。
 */
export const FIELD_KIND_SUPPORTS_CUSTOM: Record<FieldKind, boolean> = {
  character: true,
  event: true,
  country: true,
  worldEntry: false,
}

/** 自定义字段的 id 前缀 —— 用它区分「内置」与「自建」 */
export const CUSTOM_FIELD_PREFIX = 'f_'

export function isCustomField(field: FieldDef): boolean {
  return field.id.startsWith(CUSTOM_FIELD_PREFIX)
}
