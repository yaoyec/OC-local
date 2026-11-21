/**
 * 初始化契约自检：marker 里的条目清单必须能认回笔记，且笔记原文不被改写。
 *
 * 运行：npx tsx scripts/vault-initialize-check.ts
 */
import { createDefaultEncyclopediaSeed } from '../src/lib/encyclopedia/defaults'
import { scanVault } from '../src/lib/vault/scan'
import type { EncyclopediaDefinition, FieldDefinition } from '../src/lib/encyclopedia/types'

let passed = 0
function check(label: string, condition: boolean, detail?: unknown): void {
  if (condition) {
    passed += 1
    return
  }
  console.error(`FAIL ${label}`, detail ?? '')
  process.exitCode = 1
}

const now = 1_700_000_000_000
const seed = createDefaultEncyclopediaSeed(now, { includeFieldVocabularyFor: () => true })
const definition = seed.definitions.find((item: EncyclopediaDefinition) => item.id === 'def_character')
const field = seed.fieldDefinitions.find(
  (item: FieldDefinition) => item.encyclopediaDefinitionId === 'def_character' && item.type === 'text',
)
if (definition === undefined || field === undefined) throw new Error('默认种子缺少角色分类/文本字段')

const note = [
  '---',
  'title: 测试角色',
  '---',
  '',
  '正文内容。',
  '',
].join('\n')

function markerWith(entries: unknown[]): string {
  return `${JSON.stringify({
    app: 'oc-studio',
    schemaVersion: 1,
    project: { worldName: '测试世界', tagline: '', cover: '' },
    encyclopedia: {
      definitions: [definition],
      fieldDefinitions: [field],
      relationDefinitions: [],
      entries,
    },
  }, null, 2)}\n`
}

const files = [
  { relPath: '角色/01.测试角色.md', content: note, size: note.length, mtimeMs: now },
]

// 基线：没有 marker 条目时，普通笔记不会变成条目（这正是 P0）
const baseline = scanVault({ root: 'D:/vault', files })
check('baseline 无条目', baseline.dataset.authority.entries.length === 0, baseline.dataset.authority.entries.length)

const marker = markerWith([{
  file: '角色/01.测试角色.md',
  id: 'entry_test',
  definitionId: 'def_character',
  source: { table: 'characters', id: 1 },
}])

const withMarker = scanVault({ root: 'D:/vault', files, marker })

const entries = withMarker.dataset.authority.entries
check('marker 条目被识别', entries.length === 1, entries.length)
check('条目 id 正确', entries[0]?.entity.id === 'entry_test', entries[0]?.entity.id)
check('定义 id 正确', entries[0]?.entity.encyclopediaDefinitionId === 'def_character')
check('路径绑定正确', entries[0]?.relPath === '角色/01.测试角色.md', entries[0]?.relPath)
check('字段值由转换器现算', entries[0]?.entity.values !== undefined, entries[0]?.entity.values)
check('标题取自笔记', entries[0]?.entity.title === '测试角色', entries[0]?.entity.title)
check('正文被转成文档', (entries[0]?.entity.body ?? '').includes('"doc"') || (entries[0]?.entity.body ?? '').includes('"paragraph"'), entries[0]?.entity.body?.slice(0, 60))
check('没有缺元数据的告警', !withMarker.dataset.provisional.some((item) => item.reason === 'missing-metadata'), withMarker.dataset.provisional)

// 关键：marker 不存值快照 —— 在 Obsidian 里改 frontmatter，重新扫描必须立刻反映出来
const editedNote = note.replace('title: 测试角色', 'title: 测试角色\n阵营: 新阵营')
const editedFiles = [{ ...files[0]!, content: editedNote, size: editedNote.length }]
const afterExternalEdit = scanVault({ root: 'D:/vault', files: editedFiles, marker })
const faction = afterExternalEdit.dataset.authority.entries[0]?.entity.values.field_character_faction
check(
  '外部改 frontmatter 立即生效（无快照）',
  faction?.type === 'text' && faction.value.includes('新阵营'),
  faction,
)

// 幂等：同一输入两次结果一致（不写回笔记、不产生副作用）
const again = scanVault({ root: 'D:/vault', files, marker })
check('重复扫描条目数稳定', again.dataset.authority.entries.length === entries.length)
check('重复扫描 id 稳定', again.dataset.authority.entries[0]?.entity.id === entries[0]?.entity.id)

// 笔记原文：扫描是纯函数，不产生任何写回
check('笔记原文未变', files[0]?.content === note)

console.log(`vault initialization check: passed (${passed} assertions)`)
