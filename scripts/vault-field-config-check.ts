import assert from 'node:assert/strict'

import {
  getFieldConfig,
  installFieldConfig,
  normalizeFieldConfig,
  readVaultFieldConfig,
  serializeFieldConfig,
  subscribeFieldConfig,
} from '../src/lib/fields/store'

const malformed = {
  character: [
    { id: 'race', label: '族裔' },
    { id: 'f_rank', label: '境界', key: 'rank' },
    { id: 'f_rank', label: '重复', key: 'duplicate' },
  ],
  categories: [
    {
      id: 'c_items',
      name: '道具',
      icon: 'Box',
      order: 4,
      fields: [
        { id: 'f_rarity', label: '稀有度', key: 'rarity' },
        { id: '', label: '缺少 ID', key: 'unstable' },
        { label: '也缺少 ID', key: 'unstable-2' },
        { id: 'f_no_key', label: '缺少 key' },
        { id: 'f_duplicate_key', label: '重复 key', key: 'rarity' },
      ],
    },
    { name: '缺少 ID 的分类', fields: [] },
    { id: '', name: '空 ID 的分类', fields: [] },
    { id: 'c_items', name: '重复 ID 的分类', fields: [] },
  ],
}

async function main(): Promise<void> {
  const first = normalizeFieldConfig(malformed)
  const second = normalizeFieldConfig(structuredClone(malformed))

  assert.deepEqual(second, first, '同一份坏配置每次规范化都必须得到同一个结果')
  assert.equal(serializeFieldConfig(second), serializeFieldConfig(first), '规范化后的序列化必须稳定')
  assert.deepEqual(first.character, [
    { id: 'race', label: '族裔', type: 'text' },
    { id: 'f_rank', label: '境界', type: 'text', key: 'rank' },
  ])
  assert.deepEqual(first.categories, [
    {
      id: 'c_items',
      name: '道具',
      icon: 'Box',
      order: 4,
      fields: [
        { id: 'f_rarity', label: '稀有度', type: 'text', key: 'rarity' },
        { id: 'f_no_key', label: '缺少 key', type: 'text', key: '缺少 key' },
      ],
    },
  ])

  let notifications = 0
  const unsubscribe = subscribeFieldConfig(() => {
    notifications += 1
  })
  installFieldConfig(first)
  unsubscribe()
  assert.strictEqual(getFieldConfig(), first, 'install 只安装传入快照，不再次规范化或复制')
  assert.equal(notifications, 1, 'install 应恰好通知一次')

  const ioCalls: string[] = []
  const encoded = [...new TextEncoder().encode(JSON.stringify(malformed))]
  const fromRoot = await readVaultFieldConfig('X:/selected-vault', {
    async exists(root, relPath) {
      ioCalls.push(`exists:${root}:${relPath}`)
      return true
    },
    async readBytes(root, relPath) {
      ioCalls.push(`read:${root}:${relPath}`)
      return encoded
    },
  })
  assert.deepEqual(fromRoot, first, '显式 root 的只读结果应与纯规范化一致')
  assert.deepEqual(ioCalls, [
    'exists:X:/selected-vault:.ocstudio/fields.json',
    'read:X:/selected-vault:.ocstudio/fields.json',
  ])

  console.log('✓ 字段配置 Stage 1 自检通过（确定性清洗 + 显式 root 只读 + 纯内存安装）')
}

void main().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
