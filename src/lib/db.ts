import Dexie, { type EntityTable } from 'dexie'

import type {
  Tag,
  OperationLog,
  Period,
  ProjectMeta,
} from '@/types'
import type {
  EncyclopediaDefinition,
  EncyclopediaEntry,
  EntryRelation,
  FieldDefinition,
  RelationDefinition,
} from '@/lib/encyclopedia/types'

export class OCStudioDB extends Dexie {
  // EntityTable<T, 'id'>：读出来的行 id 必为 number，写入时 id 可省略（由 Dexie 生成）。
  // 这样「落库实体」与「新建草稿」两种状态在类型上分开，不再需要 `id` 之类的断言。
  tags!: EntityTable<Tag, 'id'>
  operationLog!: EntityTable<OperationLog, 'id'>
  periods!: EntityTable<Period, 'id'>
  meta!: EntityTable<ProjectMeta, 'id'>
  // Unified encyclopedia tables use stable string primary keys; these are the only content tables left.
  encyclopediaDefinitions!: EntityTable<EncyclopediaDefinition, 'id'>
  fieldDefinitions!: EntityTable<FieldDefinition, 'id'>
  entries!: EntityTable<EncyclopediaEntry, 'id'>
  relationDefinitions!: EntityTable<RelationDefinition, 'id'>
  entryRelations!: EntityTable<EntryRelation, 'id'>

  constructor() {
    super('OCStudioDB')

    this.version(3).stores({
      characters: '++id, name, race, element, occupation, nationalityLegacy, countryId, deleted, _syncStatus',
      events: '++id, title, time, parentEventId, isMajor, deleted, _syncStatus',
      countries: '++id, name, parentId, deleted, _syncStatus',
      worldEntries: '++id, title, category, parentId, deleted, _syncStatus',
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
    })

    this.version(5).stores({
      characters: '++id, name, race, element, occupation, nationalityLegacy, countryId, deleted, _syncStatus',
      events: '++id, title, time, parentEventId, isMajor, deleted, _syncStatus',
      countries: '++id, name, parentId, deleted, _syncStatus',
      worldEntries: '++id, title, category, parentId, deleted, _syncStatus',
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
      periods: '++id, startTime, deleted',
    })

    // v6：新增项目元信息表（单例）；characters 增加 isMajor 索引（主要角色）
    this.version(6).stores({
      characters: '++id, name, race, element, occupation, nationalityLegacy, countryId, isMajor, deleted, _syncStatus',
      events: '++id, title, time, parentEventId, isMajor, deleted, _syncStatus',
      countries: '++id, name, parentId, deleted, _syncStatus',
      worldEntries: '++id, title, category, parentId, deleted, _syncStatus',
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
      periods: '++id, startTime, deleted',
      meta: 'id',
    })

    // v7：词条增加自定义分类标记（`collectionId`），侧边栏自定义分类按它过滤
    this.version(7).stores({
      characters: '++id, name, race, element, occupation, nationalityLegacy, countryId, isMajor, deleted, _syncStatus',
      events: '++id, title, time, parentEventId, isMajor, deleted, _syncStatus',
      countries: '++id, name, parentId, deleted, _syncStatus',
      worldEntries: '++id, title, category, parentId, deleted, _syncStatus, collectionId',
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
      periods: '++id, startTime, deleted',
      meta: 'id',
    })

    // v8: unified encyclopedia foundation. All five new tables use stable string primary keys.
    this.version(8).stores({
      characters: '++id, name, race, element, occupation, nationalityLegacy, countryId, isMajor, deleted, _syncStatus',
      events: '++id, title, time, parentEventId, isMajor, deleted, _syncStatus',
      countries: '++id, name, parentId, deleted, _syncStatus',
      worldEntries: '++id, title, category, parentId, deleted, _syncStatus, collectionId',
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
      periods: '++id, startTime, deleted',
      meta: 'id',
      encyclopediaDefinitions: 'id, order, deleted, name',
      fieldDefinitions: 'id, encyclopediaDefinitionId, [encyclopediaDefinitionId+deleted], sectionId, order, type',
      entries: 'id, encyclopediaDefinitionId, [encyclopediaDefinitionId+deleted], order, updatedAt, deleted',
      relationDefinitions: 'id, encyclopediaDefinitionId, fieldDefinitionId, deleted',
      entryRelations: 'id, sourceEntryId, fieldDefinitionId, relationDefinitionId, targetEntryId, [sourceEntryId+deleted], deleted, order',
    })

    // v10: legacy four tables retire. Everything is parsed into memory (vault scan / backup import /
    // sample seed) and converted straight into the unified tables; keeping empty stores around only
    // invited new code to write invisible data again.
    //
    // Dexie 的 `stores()` 里**省略**一张表只是"不改动它"，要真正删掉必须显式写 `null`。
    this.version(10).stores({
      characters: null,
      events: null,
      countries: null,
      worldEntries: null,
      encyclopediaMigrationMarkers: null,
      tags: '++id, name, category',
      operationLog: '++id, timestamp, targetType, targetId',
      periods: '++id, startTime, deleted',
      meta: 'id',
      encyclopediaDefinitions: 'id, order, deleted, name',
      fieldDefinitions: 'id, encyclopediaDefinitionId, [encyclopediaDefinitionId+deleted], sectionId, order, type',
      entries: 'id, encyclopediaDefinitionId, [encyclopediaDefinitionId+deleted], order, updatedAt, deleted',
      relationDefinitions: 'id, encyclopediaDefinitionId, fieldDefinitionId, deleted',
      entryRelations: 'id, sourceEntryId, fieldDefinitionId, relationDefinitionId, targetEntryId, [sourceEntryId+deleted], [targetEntryId+deleted], deleted, order',
    })
  }
}

export const db = new OCStudioDB()
