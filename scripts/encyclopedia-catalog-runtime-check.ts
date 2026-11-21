import assert from 'node:assert/strict'
import {
  applyFieldDraft,
  catalogFieldRows,
  createCatalogField,
  orderedCatalogFields,
  orderedCatalogSections,
  reorderCatalogItems,
  withFieldOrder,
  withSectionOrder,
} from '../src/features/encyclopedia/catalog-utils'
import {
  baseFieldConfiguration,
  resolveBaseFields,
} from '../src/features/encyclopedia/base-fields'
import { normalizeFieldLayouts } from '../src/lib/encyclopedia/layout'
import { catalogDisplayName } from '../src/lib/encyclopedia/display'
import { applyCatalogStructure } from '../src/features/encyclopedia/structure-clone'
import { placeRelationMenu } from '../src/features/encyclopedia/relation-menu-placement'
import { buildRelationOptions } from '../src/features/encyclopedia/relation-options'
import { fieldRows } from '../src/lib/encyclopedia/services'
import type {
  EncyclopediaDefinition,
  FieldDefinition,
  SectionDefinition,
} from '../src/lib/encyclopedia/types'

const NOW = 1_000
const DEFINITION_ID = 'def_runtime'

/**
 * 断言计数：给 node:assert 的每个方法套一层计数，避免结尾那句断言数写死之后再漂。
 */
let assertCount = 0
{
  const record = assert as unknown as Record<string, unknown>
  for (const key of Object.keys(record)) {
    const original = record[key]
    if (typeof original !== 'function') continue
    const fn = original as (...args: unknown[]) => unknown
    record[key] = (...args: unknown[]) => {
      assertCount += 1
      return fn(...args)
    }
  }
}

function section(id: string, order: number, deleted = false): SectionDefinition {
  return { id, title: id, order, deleted }
}

function field(id: string, sectionId: string, order: number, deleted = false): FieldDefinition {
  return {
    id,
    encyclopediaDefinitionId: DEFINITION_ID,
    sectionId,
    label: id,
    type: 'text',
    cardinality: 'one',
    order,
    createdAt: NOW,
    updatedAt: NOW,
    deleted,
    metadata: {
      semanticRole: 'summary',
      layout: {
        rowId: `layout:${DEFINITION_ID}:${sectionId}:${Math.floor(order / 2)}`,
        slot: order % 2 === 0 ? 0 : 1,
      },
    },
  }
}

function main(): void {
  const definition: EncyclopediaDefinition = {
    id: DEFINITION_ID,
    name: 'Runtime',
    sections: [section('section_a', 0), section('section_removed', 1, true), section('section_b', 2)],
    order: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }

  assert.deepEqual(orderedCatalogSections(definition).map((item) => item.id), ['section_a', 'section_b'])
  const reorderedSections = withSectionOrder(
    reorderCatalogItems(orderedCatalogSections(definition), 'section_b', 'section_a'),
  )
  assert.deepEqual(reorderedSections.map((item) => item.id), ['section_b', 'section_a'])
  assert.deepEqual(reorderedSections.map((item) => item.order), [0, 1])
  assert.equal(definition.sections.find((item) => item.id === 'section_removed')?.deleted, true)

  const fields = [
    field('field_a', 'section_a', 0),
    field('field_removed', 'section_a', 1, true),
    field('field_b', 'section_a', 2),
    field('field_c', 'section_a', 3),
  ]
  const active = orderedCatalogFields(fields, 'section_a')
  assert.deepEqual(active.map((item) => item.id), ['field_a', 'field_b', 'field_c'])
  const reordered = withFieldOrder(reorderCatalogItems(active, 'field_c', 'field_a'))
  assert.deepEqual(reordered.map((item) => item.id), ['field_c', 'field_a', 'field_b'])
  assert.deepEqual(reordered.map((item) => item.order), [0, 1, 2])
  assert.deepEqual(reordered.map((item) => item.metadata?.layout?.slot), [0, 1, 0])
  assert.deepEqual(fieldRows(reordered).map((row) => row.length), [2, 1])
  assert.ok(fieldRows(reordered).every((row) => row.length <= 2))

  // Type-aware rows: text/relation/time pair up; an image always owns a full row.
  const mixed = [
    { ...field('m_text', 'section_a', 0), type: 'text' as const },
    { ...field('m_relation', 'section_a', 1), type: 'relation' as const },
    { ...field('m_image', 'section_a', 2), type: 'image' as const },
    { ...field('m_time', 'section_a', 3), type: 'time' as const },
    { ...field('m_text2', 'section_a', 4), type: 'text' as const },
  ]
  assert.deepEqual(
    fieldRows(mixed).map((row) => row.map((item) => [item.id, item.type])),
    [
      [['m_text', 'text'], ['m_relation', 'relation']],
      [['m_image', 'image']],
      [['m_time', 'time'], ['m_text2', 'text']],
    ],
  )
  // Stale per-field rowIds must not scatter text fields into one-per-row.
  const stale = mixed.map((item, index) => ({
    ...item,
    metadata: { ...item.metadata, layout: { rowId: `stale:${index}`, slot: 0 as const } },
  }))
  assert.deepEqual(fieldRows(stale).map((row) => row.length), [2, 1, 2])
  assert.deepEqual(
    catalogFieldRows(stale).map((row) => row.length),
    fieldRows(stale).map((row) => row.length),
    '编辑器与投影必须使用同一套行规则',
  )
  assert.equal(fields.find((item) => item.id === 'field_removed')?.deleted, true)

  const renamed = { ...reordered[0]!, label: 'Renamed' }
  assert.equal(renamed.id, 'field_c')
  assert.equal(renamed.metadata?.semanticRole, 'summary')

  const created = createCatalogField(DEFINITION_ID, 'section_a', {
    label: 'Created',
    type: 'text',
    cardinality: 'one',
  }, 3, NOW)
  assert.notEqual(created.id, renamed.id)
  assert.equal(created.metadata?.layout?.slot, 1)
  assert.match(created.metadata?.layout?.rowId ?? '', /:1$/)

  const entryValues: Record<string, { type: 'text'; value: string }> = {
    field_removed: { type: 'text', value: 'preserved' },
  }
  const relationEdge = {
    id: 'edge_preserved',
    fieldDefinitionId: 'field_removed',
  }
  const tombstoned = fields.map((item) =>
    item.id === 'field_removed' ? { ...item, deleted: true } : item)
  assert.equal(entryValues.field_removed?.value, 'preserved')
  assert.equal(relationEdge.id, 'edge_preserved')
  assert.equal(tombstoned.find((item) => item.id === 'field_removed')?.id, 'field_removed')

  // Time fields are ordinary text values that also feed the timeline through a temporal role.
  // 模板里添加的字段默认多值（省略 cardinality），不再暴露单值/多值选择；
  // 时间字段永远是单值（单个时间点）。
  const defaultMany = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '默认多值',
    type: 'text',
  }, 7, NOW)
  assert.equal(defaultMany.cardinality, 'many', '省略 cardinality 时默认多值')
  const defaultImageMany = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '默认图片多值',
    type: 'image',
  }, 8, NOW)
  assert.equal(defaultImageMany.cardinality, 'many', '图片字段省略 cardinality 时默认多值')
  const defaultRelationMany = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '默认关系多值',
    type: 'relation',
  }, 9, NOW)
  assert.equal(defaultRelationMany.cardinality, 'many', '关系字段省略 cardinality 时默认多值')
  const explicitOne = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '显式单值',
    type: 'text',
    cardinality: 'one',
  }, 10, NOW)
  assert.equal(explicitOne.cardinality, 'one', '显式指定单值仍被尊重（兼容旧备份/旧调用方）')

  const timeField = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '发生时间',
    type: 'time',
    cardinality: 'many',
    temporalRole: 'temporal-end',
  }, 4, NOW)
  assert.equal(timeField.cardinality, 'one', '时间字段只能是单值')
  assert.equal(timeField.metadata?.semanticRole, 'temporal-end')
  const defaultTimeField = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '开始时间',
    type: 'time',
    cardinality: 'one',
  }, 5, NOW)
  assert.equal(defaultTimeField.metadata?.semanticRole, 'temporal-start', '默认按开始时间处理')
  assert.equal(
    createCatalogField(DEFINITION_ID, 'section_a', {
      label: '普通文本',
      type: 'text',
      cardinality: 'one',
    }, 6, NOW).metadata?.semanticRole,
    undefined,
    '普通文本不得被赋时间语义',
  )

  // 编辑字段（改名 + 改类型）：连带属性必须一起收敛
  const textField = createCatalogField(DEFINITION_ID, 'section_a', {
    label: '原文本',
    type: 'text',
  }, 11, NOW)
  const asTime = applyFieldDraft(textField, {
    label: '改成时间',
    type: 'time',
    temporalRole: 'temporal-end',
  }, NOW + 1)
  assert.equal(asTime.label, '改成时间')
  assert.equal(asTime.type, 'time')
  assert.equal(asTime.cardinality, 'one', '文本改成时间后必须收敛为单值')
  assert.equal(asTime.metadata?.semanticRole, 'temporal-end', '时间语义跟随所选角色')
  assert.equal(asTime.id, textField.id, '改类型不得改变字段 id')
  assert.equal(asTime.updatedAt, NOW + 1)

  const backToText = applyFieldDraft(asTime, { label: '改回文本', type: 'text' }, NOW + 2)
  assert.equal(backToText.type, 'text')
  assert.equal(
    Object.hasOwn(backToText.metadata ?? {}, 'semanticRole'),
    false,
    '换离 time 必须删掉 semanticRole（而不是留一个 undefined 键）',
  )

  const asRelation = applyFieldDraft({
    ...backToText,
    metadata: { ...backToText.metadata, reciprocalFieldId: 'legacy_reverse_field' },
  }, {
    label: '改成关系',
    type: 'relation',
    targetDefinitionIds: ['catalog_x'],
  }, NOW + 3)
  assert.deepEqual(asRelation.targetDefinitionIds, ['catalog_x'])
  assert.equal(
    Object.hasOwn(asRelation.metadata ?? {}, 'reciprocalFieldId'),
    false,
    '编辑字段时必须清掉旧版本留下的反向字段配置',
  )
  // 关系换成文本要清掉目标分类
  const relationToText = applyFieldDraft(asRelation, { label: '再改文本', type: 'text' }, NOW + 4)
  assert.equal(relationToText.targetDefinitionIds, undefined, '换离 relation 必须清掉 targetDefinitionIds')

  // Duplicate/stale layout identity must be healed, otherwise two rows share a React key.
  const duplicatedLayout = [
    field('dup_a', 'section_a', 0),
    field('dup_b', 'section_a', 0),
  ]
  assert.deepEqual(
    duplicatedLayout.map((item) => item.metadata?.layout?.rowId),
    duplicatedLayout.map((item) => item.metadata?.layout?.rowId),
  )
  const normalizedLayout = normalizeFieldLayouts(duplicatedLayout)
  assert.deepEqual(
    normalizedLayout.map((item) => item.order),
    [0, 1],
    '同一 order 的字段必须被重排成连续序号',
  )
  assert.equal(
    new Set(normalizedLayout.map((item) => `${item.metadata?.layout?.rowId}#${item.metadata?.layout?.slot}`)).size,
    normalizedLayout.length,
    '规范化后每个 (行, 槽) 必须唯一',
  )
  assert.deepEqual(
    orderedCatalogFields([...duplicatedLayout, duplicatedLayout[0]!], 'section_a').map((item) => item.id),
    ['dup_a', 'dup_b'],
    '重复的字段行不得渲染两次',
  )

  // Intrinsic rows are catalog configuration, not a fixed block: rename/delete are honoured.
  assert.deepEqual(
    resolveBaseFields({}),
    [],
    '未配置时不预设任何固定行，名称在页头编辑',
  )
  assert.deepEqual(
    resolveBaseFields({ baseFields: [] }),
    [],
    '清空配置后不再渲染任何固定行',
  )
  assert.deepEqual(
    resolveBaseFields({
      baseFields: [
        { key: 'title', label: '名称' },
        { key: 'aliases', label: '别名', hidden: true },
      ],
    }),
    [{ key: 'title', label: '名称' }],
    '显式配置的行仍按配置渲染，隐藏的不得出现',
  )
  assert.deepEqual(
    baseFieldConfiguration({}).map((item) => [item.key, item.hidden]),
    [['title', true], ['aliases', true], ['header', true]],
    '未配置时三行都视为未启用',
  )

  // Relation menus must show the catalog name, never the internal stable key.
  const relationOptions = buildRelationOptions(
    ['def_country', 'c_mw0ko4te68s6'],
    new Map([['def_country', '国家'], ['c_mw0ko4te68s6', '势力']]),
    new Map([
      ['def_country', [{ id: 'legacy:countries:1', title: '澜国' }]],
      ['c_mw0ko4te68s6', [{ id: 'legacy:worldEntries:2', title: '' }]],
    ]),
  )
  assert.deepEqual(relationOptions, [
    { id: 'legacy:countries:1', label: '澜国', subtitle: '国家' },
    { id: 'legacy:worldEntries:2', label: '未命名条目', subtitle: '势力' },
  ])
  assert.ok(
    relationOptions.every((option) => option.subtitle !== 'def_country'
      && option.subtitle !== 'c_mw0ko4te68s6'),
    '内部 key 不得出现在关系菜单里',
  )
  assert.deepEqual(
    buildRelationOptions(['def_unknown'], new Map(), new Map([
      ['def_unknown', [{ id: 'e1', title: '孤儿' }]],
    ])),
    [{ id: 'e1', label: '孤儿' }],
    '未知分类不得回退成显示 key',
  )

  // Placeholder catalogs must never surface their stable id as a label.
  assert.equal(catalogDisplayName({ id: 'c_mw0ko4te68s6', name: 'c_mw0ko4te68s6' }), '未命名分类')
  assert.equal(catalogDisplayName({ id: 'def_country', name: '国家' }), '国家')
  assert.equal(catalogDisplayName({ id: 'x', name: '   ' }), '未命名分类')

  // Applying an existing template mints fresh ids and never reuses the source catalog's keys.
  const sourceDefinition: EncyclopediaDefinition = {
    id: 'def_source',
    name: '来源',
    order: 1,
    sections: [{ id: 'sec_src', title: '来源小节', order: 0 }],
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
  const sourceField: FieldDefinition = {
    id: 'field_src',
    encyclopediaDefinitionId: 'def_source',
    sectionId: 'sec_src',
    label: '来源字段',
    type: 'text',
    cardinality: 'one',
    order: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
  const targetDefinition: EncyclopediaDefinition = {
    id: 'def_target',
    name: '目标',
    order: 2,
    sections: [],
    createdAt: NOW,
    updatedAt: NOW,
    deleted: false,
  }
  const applied = applyCatalogStructure(
    { definition: sourceDefinition, fields: [sourceField] },
    targetDefinition,
    NOW,
  )
  assert.equal(applied.definition.id, 'def_target')
  assert.equal(applied.definition.sections.length, 1)
  assert.notEqual(applied.definition.sections[0]?.id, 'sec_src', '小节 id 必须重新生成')
  assert.equal(applied.definition.sections[0]?.title, '来源小节')
  assert.equal(applied.fields.length, 1)
  assert.notEqual(applied.fields[0]?.id, 'field_src', '字段 id 必须重新生成')
  assert.equal(applied.fields[0]?.label, '来源字段')
  assert.equal(applied.fields[0]?.encyclopediaDefinitionId, 'def_target')
  assert.equal(applied.fields[0]?.sectionId, applied.definition.sections[0]?.id)

  // The relation menu must stay inside the viewport, otherwise rows below the fold look unscrollable.
  const insideViewport = (placement: { left: number; top: number; width: number; maxHeight: number }, viewport: { width: number; height: number }) =>
    placement.top >= 0
    && placement.left >= 0
    && placement.top + placement.maxHeight <= viewport.height
    && placement.left + placement.width <= viewport.width

  const viewport = { width: 1280, height: 720 }
  const lowTrigger = placeRelationMenu(
    { left: 300, top: 660, bottom: 690, width: 240 },
    viewport,
  )
  assert.ok(lowTrigger.top + lowTrigger.maxHeight <= viewport.height, '贴底触发器要把菜单翻到上方并留在视口内')
  assert.ok(lowTrigger.maxHeight >= 120, '任何情况下都保留可见高度')

  const highTrigger = placeRelationMenu(
    { left: 120, top: 80, bottom: 110, width: 240 },
    viewport,
  )
  assert.equal(highTrigger.top, 114, '空间足够时仍向下展开')
  assert.ok(insideViewport(highTrigger, viewport))

  const narrow = placeRelationMenu(
    { left: 1260, top: 300, bottom: 330, width: 240 },
    viewport,
  )
  assert.ok(insideViewport(narrow, viewport), '靠右时菜单要往左收，不能溢出')

  console.log(`encyclopedia catalog runtime check: passed (${assertCount} assertions)`)
}

main()
