import { notifyDataUpdated } from '@/lib/data-events'
import { applyLegacySources } from '@/lib/encyclopedia/migrate'
import * as data from './data'

const {
  CHAR_A_AVATAR,
  CHAR_A_GALLERY,
  CHAR_A_HEADER,
  CHAR_A_PORTRAIT1,
  CHAR_A_PORTRAIT2,
  CHAR_B_AVATAR,
  CHAR_B_GALLERY,
  CHAR_B_HEADER,
  CHAR_B_PORTRAIT1,
  CHAR_B_PORTRAIT2,
  CHAR_C_AVATAR,
  CHAR_C_GALLERY,
  CHAR_C_HEADER,
  CHAR_C_PORTRAIT1,
  CHAR_C_PORTRAIT2,
  COUNTRY1_FLAG,
  COUNTRY1_HEADER,
  COUNTRY2_FLAG,
  COUNTRY2_HEADER,
  EVENT1_HEADER,
  EVENT1_IMAGE1,
  EVENT1_IMAGE2,
  EVENT2_HEADER,
  EVENT2_IMAGE1,
  EVENT2_IMAGE2,
  SAMPLE_HTML,
  SAMPLE_TEXT_P1,
  SAMPLE_TEXT_P2,
} = data

/**
 * 向空库播种示例内容（角色 / 事件 / 国家 / 词条 / 时期）。
 *
 * 幂等：库内已有图鉴条目时直接返回。
 * 只写统一五表 —— legacy 四表已经退役，示例数据不再经过它们。
 */
export async function seedSampleData(): Promise<void> {
  const { db } = await import('@/lib/db')
  const existing = await db.entries.count()
  if (existing > 0) return

  const now = Date.now()
  const stamp = {
    createdAt: now,
    updatedAt: now,
    deleted: false,
    _syncStatus: 'pending',
    _lastModified: now,
  } as const

  // --- 角色 ---
  const characters = [
    {
      id: 1,
      name: '示例角色A',
      aliases: ['烈焰使者'],
      race: '人类',
      element: '火',
      occupation: '冒险者',
      faction: '',
      nationalityLegacy: '晨曦共和国',
      height: '175cm',
      birthday: '',
      avatarUrl: CHAR_A_AVATAR,
      avatars: [
        { url: CHAR_A_PORTRAIT1, type: 'portrait' as const },
        { url: CHAR_A_PORTRAIT2, type: 'portrait' as const },
      ],
      gallery: CHAR_A_GALLERY,
      headerUrl: CHAR_A_HEADER,
      bio: SAMPLE_HTML,
      lifeStory: SAMPLE_HTML,
      relatedCharacters: [
        { characterId: 2, name: '示例角色B', relation: '挚友' },
        { characterId: 3, name: '示例角色C', relation: '旧识' },
      ],
      tags: [],
      ...stamp,
    },
    {
      id: 2,
      name: '示例角色B',
      aliases: ['紫电使者'],
      race: '精灵',
      element: '雷',
      occupation: '学者',
      faction: '',
      nationalityLegacy: '暮光联邦',
      height: '168cm',
      birthday: '',
      avatarUrl: CHAR_B_AVATAR,
      avatars: [
        { url: CHAR_B_PORTRAIT1, type: 'portrait' as const },
        { url: CHAR_B_PORTRAIT2, type: 'portrait' as const },
      ],
      gallery: CHAR_B_GALLERY,
      headerUrl: CHAR_B_HEADER,
      bio: SAMPLE_HTML,
      lifeStory: SAMPLE_HTML,
      relatedCharacters: [{ characterId: 1, name: '示例角色A', relation: '挚友' }],
      tags: [],
      ...stamp,
    },
    {
      id: 3,
      name: '示例角色C',
      aliases: ['翠风行者'],
      race: '半精灵',
      element: '风',
      occupation: '游侠',
      faction: '',
      nationalityLegacy: '暮光联邦',
      height: '180cm',
      birthday: '',
      avatarUrl: CHAR_C_AVATAR,
      avatars: [
        { url: CHAR_C_PORTRAIT1, type: 'portrait' as const },
        { url: CHAR_C_PORTRAIT2, type: 'portrait' as const },
      ],
      gallery: CHAR_C_GALLERY,
      headerUrl: CHAR_C_HEADER,
      bio: SAMPLE_HTML,
      lifeStory: SAMPLE_HTML,
      relatedCharacters: [
        { characterId: 1, name: '示例角色A', relation: '旧识' },
        { characterId: 2, name: '示例角色B', relation: '师徒' },
      ],
      tags: [],
      ...stamp,
    },
  ]

  // --- 事件 ---
  const events = [
    {
      id: 1,
      title: '示例事件：转折之路',
      time: '2018',
      endTime: '2021',
      location: '落基山脉',
      summary: SAMPLE_TEXT_P1.slice(0, 100),
      content: SAMPLE_HTML,
      isMajor: true,
      characters: [1, 2],
      countries: [],
      images: [
        { url: EVENT1_IMAGE1, caption: '' },
        { url: EVENT1_IMAGE2, caption: '' },
      ],
      parentEventId: null,
      relations: [],
      tags: [],
      headerUrl: EVENT1_HEADER,
      ...stamp,
    },
    {
      id: 2,
      title: '示例事件：柳暗花明',
      time: '2022',
      location: '盘山公路',
      summary: SAMPLE_TEXT_P2.slice(0, 100),
      content: SAMPLE_HTML,
      isMajor: false,
      characters: [2, 3],
      countries: [],
      images: [
        { url: EVENT2_IMAGE1, caption: '' },
        { url: EVENT2_IMAGE2, caption: '' },
      ],
      parentEventId: null,
      relations: [],
      tags: [],
      headerUrl: EVENT2_HEADER,
      ...stamp,
    },
  ]

  // --- 国家 ---
  const countries = [
    {
      id: 1,
      name: '示例国家：晨曦共和国',
      parentId: null,
      description: '',
      system: SAMPLE_HTML,
      geography: SAMPLE_HTML,
      culture: SAMPLE_HTML,
      flagUrl: COUNTRY1_FLAG,
      headerUrl: COUNTRY1_HEADER,
      characters: [1],
      events: [],
      tags: [],
      ...stamp,
    },
    {
      id: 2,
      name: '示例国家：暮光联邦',
      parentId: null,
      description: '',
      system: SAMPLE_HTML,
      geography: SAMPLE_HTML,
      culture: SAMPLE_HTML,
      flagUrl: COUNTRY2_FLAG,
      headerUrl: COUNTRY2_HEADER,
      characters: [2, 3],
      events: [],
      tags: [],
      ...stamp,
    },
  ]

  // --- 词条 ---
  const entry2Doc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '关于' },
          { type: 'wikiLink', attrs: { id: 'legacy:worldEntries:1', label: '示例词条：转弯' } },
          { type: 'text', text: '中提到的人生智慧，在' },
          { type: 'mention', attrs: { id: 'legacy:characters:1', label: '示例角色A', entityType: 'character' } },
          { type: 'text', text: '的旅途中得到了印证。' },
        ],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: '详见事件' },
          { type: 'mention', attrs: { id: 'legacy:events:1', label: '示例事件：转折之路', entityType: 'event' } },
          { type: 'text', text: '，以及' },
          { type: 'mention', attrs: { id: 'legacy:countries:1', label: '示例国家：晨曦共和国', entityType: 'country' } },
          { type: 'text', text: '的背景设定。' },
        ],
      },
    ],
  }
  const worldEntries = [
    {
      id: 1,
      title: '示例词条：转弯',
      content: SAMPLE_HTML,
      category: '',
      parentId: null,
      order: 0,
      isConcept: true,
      references: [],
      tags: [],
      ...stamp,
    },
    {
      id: 2,
      title: '示例词条：引用演示',
      content: JSON.stringify(entry2Doc),
      category: '',
      parentId: null,
      order: 1,
      isConcept: true,
      references: [
        { targetType: 'world', targetId: 1 },
        { targetType: 'character', targetId: 1 },
        { targetType: 'event', targetId: 1 },
        { targetType: 'country', targetId: 1 },
      ],
      tags: [],
      ...stamp,
    },
  ]

  await applyLegacySources({ characters, events, countries, worldEntries } as never)

  await db.periods.add({
    name: '示例时期：漫漫长路',
    startTime: '2015',
    endTime: '2023',
    color: '#C68D44',
    _syncStatus: 'pending',
    _lastModified: now,
    deleted: false,
  })

  notifyDataUpdated()
}
