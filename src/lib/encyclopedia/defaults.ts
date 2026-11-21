import type {
  EncyclopediaDefinition,
  FieldCardinality,
  FieldDefinition,
  FieldDefinitionMetadata,
  FieldSemanticRole,
  FieldType,
  RelationDefinition,
  RelationMeaning,
  SectionDefinition,
} from './types'

interface FieldSeed {
  id: string
  label: string
  type?: FieldType
  cardinality?: FieldCardinality
  targetDefinitionIds?: string[]
  semanticRole?: FieldSemanticRole
  relationMeaning?: RelationMeaning
}

interface SectionSeed {
  id: string
  title: string
  fields: FieldSeed[]
}

interface DefinitionSeed {
  id: 'def_character' | 'def_event' | 'def_country' | 'def_world'
  name: string
  icon: string
  order: number
  sections: SectionSeed[]
}

const DEFAULT_DEFINITION_SEEDS: DefinitionSeed[] = [
  {
    id: 'def_character',
    name: '角色',
    icon: 'User',
    order: 0,
    sections: [
      {
        id: 'section_character_details',
        title: '基本信息',
        fields: [
          { id: 'field_character_race', label: '种族' },
          { id: 'field_character_element', label: '元素' },
          { id: 'field_character_occupation', label: '职业' },
          { id: 'field_character_faction', label: '阵营' },
          {
            id: 'field_character_nationality',
            label: '国籍',
            type: 'relation',
            targetDefinitionIds: ['def_country'],
            relationMeaning: 'membership',
          },
          { id: 'field_character_nationality_legacy', label: '旧国籍' },
          { id: 'field_character_height', label: '身高' },
          { id: 'field_character_birthday', label: '生日' },
          { id: 'field_character_is_major', label: '主要角色', semanticRole: 'major' },
        ],
      },
      {
        id: 'section_character_relations',
        title: '关系',
        fields: [
          {
            id: 'field_character_related_characters',
            label: '相关角色',
            type: 'relation',
            cardinality: 'many',
            targetDefinitionIds: ['def_character'],
            relationMeaning: 'related',
          },
        ],
      },
      {
        id: 'section_character_images',
        title: '图片',
        fields: [
          { id: 'field_character_avatar', label: '头像', type: 'image', semanticRole: 'avatar' },
          {
            id: 'field_character_avatars',
            label: '立绘',
            type: 'image',
            cardinality: 'many',
            semanticRole: 'cover',
          },
          {
            id: 'field_character_gallery',
            label: '相册',
            type: 'image',
            cardinality: 'many',
            semanticRole: 'gallery',
          },
        ],
      },
    ],
  },
  {
    id: 'def_event',
    name: '事件',
    icon: 'CalendarDays',
    order: 1,
    sections: [
      {
        id: 'section_event_details',
        title: '基本信息',
        fields: [
          // 时间语义的字段必须是 time 类型，才会渲染六段（年/月/日/时/分/秒）选择器；
          // 建成 text 只能手打日期，时间线上也就读不到可靠的起止时间。
          { id: 'field_event_time', label: '开始', type: 'time', semanticRole: 'temporal-start' },
          { id: 'field_event_end_time', label: '结束', type: 'time', semanticRole: 'temporal-end' },
          { id: 'field_event_location', label: '地点', semanticRole: 'location' },
          { id: 'field_event_summary', label: '简介', semanticRole: 'summary' },
          { id: 'field_event_is_major', label: '重大事件', semanticRole: 'major' },
        ],
      },
      {
        id: 'section_event_relations',
        title: '关系',
        fields: [
          {
            id: 'field_event_characters',
            label: '参与角色',
            type: 'relation',
            cardinality: 'many',
            targetDefinitionIds: ['def_character'],
            relationMeaning: 'participants',
          },
          {
            id: 'field_event_countries',
            label: '相关国家',
            type: 'relation',
            cardinality: 'many',
            targetDefinitionIds: ['def_country'],
            relationMeaning: 'participants',
          },
          {
            id: 'field_event_parent',
            label: '上级事件',
            type: 'relation',
            targetDefinitionIds: ['def_event'],
            relationMeaning: 'hierarchy',
          },
          {
            id: 'field_event_related_events',
            label: '相关事件',
            type: 'relation',
            cardinality: 'many',
            targetDefinitionIds: ['def_event'],
            relationMeaning: 'related',
          },
        ],
      },
      {
        id: 'section_event_images',
        title: '图片',
        fields: [
          {
            id: 'field_event_images',
            label: '图片',
            type: 'image',
            cardinality: 'many',
            semanticRole: 'gallery',
          },
        ],
      },
    ],
  },
  {
    id: 'def_country',
    name: '国家',
    icon: 'Flag',
    order: 2,
    sections: [
      {
        id: 'section_country_details',
        title: '基本信息',
        fields: [
          { id: 'field_country_system', label: '体制' },
          { id: 'field_country_geography', label: '地理', semanticRole: 'location' },
          { id: 'field_country_culture', label: '文化' },
          { id: 'field_country_description', label: '简介', semanticRole: 'summary' },
        ],
      },
      {
        id: 'section_country_relations',
        title: '关系',
        fields: [
          {
            id: 'field_country_parent',
            label: '上级国家',
            type: 'relation',
            targetDefinitionIds: ['def_country'],
            relationMeaning: 'hierarchy',
          },
        ],
      },
      {
        id: 'section_country_images',
        title: '图片',
        fields: [
          { id: 'field_country_flag', label: '旗帜', type: 'image', semanticRole: 'flag' },
        ],
      },
    ],
  },
  {
    id: 'def_world',
    name: '世界观',
    icon: 'BookOpen',
    order: 3,
    sections: [
      {
        id: 'section_world_details',
        title: '基本信息',
        fields: [{ id: 'field_world_is_concept', label: '概念' }],
      },
      {
        id: 'section_world_relations',
        title: '关系',
        fields: [
          {
            id: 'field_world_parent',
            label: '上级词条',
            type: 'relation',
            targetDefinitionIds: ['def_world'],
            relationMeaning: 'hierarchy',
          },
          {
            id: 'field_world_references',
            label: '关联',
            type: 'relation',
            cardinality: 'many',
            relationMeaning: 'related',
          },
        ],
      },
    ],
  },
]

export interface DefaultEncyclopediaSeed {
  definitions: EncyclopediaDefinition[]
  fieldDefinitions: FieldDefinition[]
  relationDefinitions: RelationDefinition[]
}

function seedMetadata(
  definitionId: string,
  sectionId: string,
  field: FieldSeed,
  fieldOrder: number,
): FieldDefinitionMetadata {
  return {
    layout: {
      rowId: `layout:${definitionId}:${sectionId}:${Math.floor(fieldOrder / 2)}`,
      slot: fieldOrder % 2 === 0 ? 0 : 1,
    },
    ...(field.semanticRole === undefined ? {} : { semanticRole: field.semanticRole }),
    ...(field.relationMeaning === undefined ? {} : { relationMeaning: field.relationMeaning }),
  }
}

export interface DefaultEncyclopediaSeedOptions {
  /**
   * Legacy field vocabulary is only materialized for definitions that actually receive legacy rows.
   * A fresh vault therefore starts with empty catalogs instead of unconfigured preset fields.
   * Omitted => every built-in definition receives its vocabulary (historical behaviour).
   */
  includeFieldVocabularyFor?: (definitionId: DefinitionSeed['id']) => boolean
}

export function createDefaultEncyclopediaSeed(
  now = Date.now(),
  options: DefaultEncyclopediaSeedOptions = {},
): DefaultEncyclopediaSeed {
  const definitions: EncyclopediaDefinition[] = []
  const fieldDefinitions: FieldDefinition[] = []
  const relationDefinitions: RelationDefinition[] = []

  for (const definitionSeed of DEFAULT_DEFINITION_SEEDS) {
    const withVocabulary = options.includeFieldVocabularyFor?.(definitionSeed.id) ?? true
    const sections: SectionDefinition[] = withVocabulary
      ? definitionSeed.sections.map((section, order) => ({
          id: section.id,
          title: section.title,
          order,
        }))
      : []
    definitions.push({
      id: definitionSeed.id,
      name: definitionSeed.name,
      icon: definitionSeed.icon,
      order: definitionSeed.order,
      sections,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      legacy: { kind: 'builtin', id: definitionSeed.id },
    })

    if (!withVocabulary) continue
    definitionSeed.sections.forEach((section, sectionOrder) => {
      section.fields.forEach((field, fieldOrder) => {
        const row: FieldDefinition = {
          id: field.id,
          encyclopediaDefinitionId: definitionSeed.id,
          sectionId: section.id,
          label: field.label,
          type: field.type ?? 'text',
          cardinality: field.cardinality ?? 'one',
          order: sectionOrder * 1_000 + fieldOrder,
          ...(field.targetDefinitionIds === undefined
            ? {}
            : { targetDefinitionIds: field.targetDefinitionIds }),
          metadata: seedMetadata(definitionSeed.id, section.id, field, fieldOrder),
          createdAt: now,
          updatedAt: now,
          deleted: false,
        }
        fieldDefinitions.push(row)
        if (row.type === 'relation') {
          relationDefinitions.push({
            id: `relation-definition:${row.id}`,
            encyclopediaDefinitionId: row.encyclopediaDefinitionId,
            fieldDefinitionId: row.id,
            label: row.label,
            ...(row.targetDefinitionIds === undefined
              ? {}
              : { targetDefinitionIds: [...row.targetDefinitionIds] }),
            ...(field.relationMeaning === undefined
              ? {}
              : { metadata: { meaning: field.relationMeaning } }),
            createdAt: now,
            updatedAt: now,
            deleted: false,
          })
        }
      })
    })
  }

  return { definitions, fieldDefinitions, relationDefinitions }
}

export function createDefaultCatalogDefinitions(now = Date.now()): EncyclopediaDefinition[] {
  return createDefaultEncyclopediaSeed(now).definitions
}
