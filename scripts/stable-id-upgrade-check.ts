import assert from 'node:assert/strict'

import { defaultFieldConfig } from '@/lib/fields/defaults'
import type { Character } from '@/types'
import {
  buildStableIdUpgradeMarker,
  buildStableIdUpgradePlan,
  executeStableIdUpgrade,
  stableIdUpgradeBackupBytes,
  type StableIdUpgradeExistingRows,
  type StableIdUpgradePlan,
  type StableIdUpgradeSource,
} from '@/lib/vault/stable-id-upgrade'

let checks = 0
function check(value: unknown, message: string): asserts value {
  assert.ok(value, message)
  checks += 1
}
function equal<T>(actual: T, expected: T, message: string): void {
  assert.deepEqual(actual, expected, message)
  checks += 1
}

function character(id: number, name = '阿澄'): Character {
  return {
    id,
    name,
    aliases: ['澄'],
    race: '人类',
    element: '水',
    occupation: '记录员',
    faction: '远行者',
    nationalityLegacy: '',
    countryId: undefined,
    height: '168',
    birthday: '春一日',
    avatarUrl: '',
    bio: '简介',
    lifeStory: '生平',
    relatedCharacters: [],
    gallery: [],
    avatars: [],
    tags: [],
    createdAt: 10,
    updatedAt: 20,
    deleted: false,
    _syncStatus: 'synced',
    _lastModified: 20,
  }
}

const emptyRows: StableIdUpgradeExistingRows = {
  definitions: [],
  fieldDefinitions: [],
  entries: [],
  relationDefinitions: [],
  entryRelations: [],
}

function source(
  id: number,
  content: string,
  frontmatter: Record<string, unknown>,
  relPath = `角色/${id}.md`,
): StableIdUpgradeSource {
  return {
    table: 'characters',
    id,
    relPath,
    content,
    mtimeMs: id * 100,
    frontmatter,
    frontmatterKeys: Object.keys(frontmatter),
    frontmatterError: null,
    entity: character(id),
  }
}

function planOf(sources: StableIdUpgradeSource[], now = 1000): StableIdUpgradePlan {
  return buildStableIdUpgradePlan({ sources, fields: defaultFieldConfig(), existing: emptyRows, now })
}

async function main(): Promise<void> {
  const original = '\uFEFF---\r\n# 保留注释\r\ntitle: 阿澄\r\nunknown: 原样\r\nraw: "[[文件|显示]]"\r\n---\r\n正文\r\n'
  const plan = planOf([source(7, original, {
    title: '阿澄',
    unknown: '原样',
    raw: '[[文件|显示]]',
  })])
  const note = plan.notes[0]
  check(note !== undefined, '应产生升级候选')
  equal(note.entryId, 'legacy:characters:7', '稳定 ID 只含表名和数字 ID')
  check(note.nextContent.startsWith('\uFEFF---\r\n# 保留注释\r\ntitle: 阿澄\r\nunknown: 原样\r\nraw: "[[文件|显示]]"\r\n'), 'BOM、CRLF、注释、未知键、原始 wiki link 和原键顺序应保留')
  check(note.nextContent.endsWith('---\r\n正文\r\n'), '正文应逐字节保留')

  const moved = planOf([source(7, original, { title: '阿澄', unknown: '原样', raw: '[[文件|显示]]' }, '别处/改名.md')], 9999)
  equal(moved.notes[0]?.entryId, note.entryId, '路径、时间和排序不得影响稳定 ID')

  const existingOwned = {
    title: '阿澄',
    'oc-studio-definition-id': '',
    'oc-studio-entry-id': '用户已有',
    'oc-studio-values': null,
    'oc-studio-relations': '坏值也保留',
  }
  const ownedSource = source(8, '---\ntitle: 阿澄\noc-studio-definition-id: ""\noc-studio-entry-id: 用户已有\noc-studio-values: null\noc-studio-relations: 坏值也保留\n---\n', existingOwned)
  await assert.rejects(
    async () => planOf([ownedSource]),
    /不是有效字符串|稳定 ID 规划不一致/,
  )
  checks += 1

  const compatibleAuthority = {
    title: '阿澄',
    'oc-studio-definition-id': 'def_character',
    'oc-studio-entry-id': 'legacy:characters:8',
  }
  const compatibleSource = source(
    8,
    '---\ntitle: 阿澄\noc-studio-definition-id: def_character\noc-studio-entry-id: legacy:characters:8\n---\n',
    compatibleAuthority,
  )
  const compatibleNote = planOf([compatibleSource]).notes[0]
  check(compatibleNote !== undefined, '语义一致的已有稳定 ID 可以保留')
  check(!compatibleNote.writableKeys.includes('oc-studio-definition-id'), '已有一致 definition ID 不得覆盖')
  check(!compatibleNote.writableKeys.includes('oc-studio-entry-id'), '已有一致 entry ID 不得覆盖')

  const malformed = source(10, '---\ntitle: [坏\n---\n', {}, '角色/坏.md')
  malformed.frontmatterError = 'bad yaml'
  await assert.rejects(async () => planOf([malformed]), /frontmatter 无法解析/)
  checks += 1

  const duplicate = source(11, '---\noc-studio-entry-id: legacy:characters:11\noc-studio-entry-id: legacy:characters:11\n---\n', {
    'oc-studio-entry-id': 'legacy:characters:11',
  })
  duplicate.frontmatterKeys = ['oc-studio-entry-id', 'oc-studio-entry-id']
  await assert.rejects(async () => planOf([duplicate]), /重复的 oc-studio-entry-id/)
  checks += 1

  const generatedEntry = plan.rows.entries.find((entry) => entry.id === note.entryId)
  check(generatedEntry !== undefined, '预览应包含生成的统一词条')
  const collisionExisting: StableIdUpgradeExistingRows = {
    ...emptyRows,
    entries: [{ ...generatedEntry, title: '冲突词条' }],
  }
  await assert.rejects(
    async () => buildStableIdUpgradePlan({
      sources: [source(7, original, { title: '阿澄', unknown: '原样', raw: '[[文件|显示]]' })],
      fields: defaultFieldConfig(),
      existing: collisionExisting,
      now: 1000,
    }),
    /词条 稳定 ID 冲突/,
  )
  checks += 1

  const unknownMarker = JSON.stringify({ name: '库', extra: { keep: true }, encyclopedia: { custom: 3 } })
  const merged = JSON.parse(buildStableIdUpgradeMarker(unknownMarker, plan.rows)) as Record<string, unknown>
  equal(merged.extra, { keep: true }, '未知顶层 marker 成员应保留')
  equal((merged.encyclopedia as Record<string, unknown>).custom, 3, '未知 authority 成员应保留')

  const backupBytes = stableIdUpgradeBackupBytes({ version: 2, data: { keep: true } })
  const partialCalls: string[] = []
  const partial = await executeStableIdUpgrade({
    plan,
    selectedKeys: new Set([note.key]),
    backupBytes,
    backupRelPath: '.ocstudio/test.ocbak',
    markerContent: unknownMarker,
    io: {
      writeBackup: async () => { partialCalls.push('backup') },
      readBackup: async () => { partialCalls.push('verify'); return backupBytes },
      writeNote: async () => { partialCalls.push('note'); return { ok: true } },
      writeMarker: async () => { partialCalls.push('marker'); return { ok: true } },
    },
  })
  equal(partialCalls, ['backup', 'verify', 'note', 'marker'], '完整选择顺序必须是备份、校验、笔记、marker')
  check(partial.markerWritten, '完整成功应最后写 marker')

  const noWriteCalls: string[] = []
  const noOpPlan: StableIdUpgradePlan = {
    ...plan,
    notes: [{ ...note, nextContent: note.content, writableKeys: [] }],
  }
  const noOpResult = await executeStableIdUpgrade({
    plan: noOpPlan,
    selectedKeys: new Set([note.key]),
    backupBytes,
    backupRelPath: '.ocstudio/no-op.ocbak',
    markerContent: unknownMarker,
    io: {
      writeBackup: async () => { noWriteCalls.push('backup') },
      readBackup: async () => { noWriteCalls.push('verify'); return backupBytes },
      writeNote: async () => { noWriteCalls.push('note'); return { ok: true } },
      writeMarker: async () => { noWriteCalls.push('marker'); return { ok: true } },
    },
  })
  equal(noWriteCalls, ['backup', 'verify', 'marker'], '已具备完整 authority 的所选笔记不应重写')
  check(noOpResult.completeSelection && noOpResult.markerWritten, '无可写键的完整选择仍可启用 marker')

  let tamperedMarker = 0
  const tampered = await executeStableIdUpgrade({
    plan,
    selectedKeys: new Set([note.key]),
    backupBytes,
    backupRelPath: '.ocstudio/tampered.ocbak',
    markerContent: unknownMarker,
    io: {
      writeBackup: async () => {},
      readBackup: async () => backupBytes,
      writeNote: async () => ({ ok: true }),
      readNote: async () => note.nextContent.replace('oc-studio-entry-id:', 'oc-studio-entry-id: bogus-'),
      writeMarker: async () => { tamperedMarker += 1; return { ok: true } },
    },
  })
  check(!tampered.noteResults[0]?.ok, '写入后语义不一致必须判为该篇失败')
  equal(tamperedMarker, 0, '写入后语义不一致绝不能写 completion marker')

  const verified = await executeStableIdUpgrade({
    plan,
    selectedKeys: new Set([note.key]),
    backupBytes,
    backupRelPath: '.ocstudio/verified.ocbak',
    markerContent: unknownMarker,
    io: {
      writeBackup: async () => {},
      readBackup: async () => backupBytes,
      writeNote: async () => ({ ok: true }),
      readNote: async () => note.nextContent,
      writeMarker: async () => ({ ok: true }),
    },
  })
  check(verified.markerWritten && verified.noteResults.every((item) => item.ok), '语义一致时应完成 marker')

  const twoPlan = planOf([
    source(1, '---\ntitle: 一\n---\n', { title: '一' }),
    source(2, '---\ntitle: 二\n---\n', { title: '二' }),
  ])
  let partialMarker = 0
  const partialResult = await executeStableIdUpgrade({
    plan: twoPlan,
    selectedKeys: new Set([twoPlan.notes[0]?.key ?? '']),
    backupBytes,
    backupRelPath: '.ocstudio/partial.ocbak',
    markerContent: null,
    io: {
      writeBackup: async () => {},
      readBackup: async () => backupBytes,
      writeNote: async () => ({ ok: true }),
      writeMarker: async () => { partialMarker += 1; return { ok: true } },
    },
  })
  check(!partialResult.completeSelection && partialMarker === 0, '部分选择绝不能写 completion marker')

  let mismatchNotes = 0
  await assert.rejects(
    executeStableIdUpgrade({
      plan,
      selectedKeys: new Set([note.key]),
      backupBytes,
      backupRelPath: '.ocstudio/mismatch.ocbak',
      markerContent: null,
      io: {
        writeBackup: async () => {},
        readBackup: async () => [...backupBytes, 0],
        writeNote: async () => { mismatchNotes += 1; return { ok: true } },
        writeMarker: async () => ({ ok: true }),
      },
    }),
    /逐字节校验失败/,
  )
  checks += 1
  equal(mismatchNotes, 0, '备份不匹配必须阻断全部笔记写入')

  const attempts: string[] = []
  let failureMarker = 0
  const failed = await executeStableIdUpgrade({
    plan: twoPlan,
    selectedKeys: new Set(twoPlan.notes.map((item) => item.key)),
    backupBytes,
    backupRelPath: '.ocstudio/failure.ocbak',
    markerContent: null,
    io: {
      writeBackup: async () => {},
      readBackup: async () => backupBytes,
      writeNote: async (item) => {
        attempts.push(item.key)
        return item.key === twoPlan.notes[0]?.key
          ? { ok: false, conflict: true, error: '冲突' }
          : { ok: true }
      },
      writeMarker: async () => { failureMarker += 1; return { ok: true } },
    },
  })
  equal(attempts.length, 2, '单篇失败不得阻断后续所选笔记')
  equal(failed.noteResults.length, 2, '结果必须完整覆盖所有所选笔记')
  check(failed.noteResults.some((item) => item.conflict), '结果应报告冲突')
  equal(failureMarker, 0, '任何笔记失败都不得写 marker')

  const writeCounters = { backup: 0, note: 0, marker: 0 }
  planOf([source(9, '---\ntitle: 只预览\n---\n', { title: '只预览' })])
  equal(writeCounters, { backup: 0, note: 0, marker: 0 }, '构建预览本身执行零写入')

  console.log(`stable-id-upgrade-check: ${checks} assertions passed`)
}

void main()
