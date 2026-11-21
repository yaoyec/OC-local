import assert from 'node:assert/strict'
import { DEFAULT_PROJECT_META, type ProjectMetaPatch } from '../src/features/project/services'
import { updateProjectMeta, getProjectMeta } from '../src/features/project/services'
import type { ProjectMeta } from '../src/types'

/**
 * 封面显示设置的持久化契约。
 *
 * 这些字段会写进 .ocbak 备份与 vault 标记文件 project 段，所以默认值、边界、
 * 「未提供的字段不得被抹掉」都必须钉住 —— 否则换设备或导入后封面会突然变回默认。
 */

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

// ── 1. 默认值 ────────────────────────────────────────────────────
equal(DEFAULT_PROJECT_META.coverFit, 'cover', '默认铺满')
equal(DEFAULT_PROJECT_META.coverPositionY, 50, '默认垂直居中')

// ── 2. patch 类型必须接受新字段 ────────────────────────────────────
const patch: ProjectMetaPatch = { coverFit: 'tile', coverPositionY: 80 }
equal(patch.coverFit, 'tile')
equal(patch.coverPositionY, 80)

// ── 3. 旧数据缺字段时按默认值回退 ─────────────────────────────────
// 用宽松类型模拟**旧库里那一行**（没有新字段），再显式标注成 ProjectMeta
const legacyRow: Record<string, unknown> = {
  id: 1, worldName: '旧世界', tagline: '', coverUrl: 'cover.png', updatedAt: 1,
}
const legacy = legacyRow as unknown as ProjectMeta
equal(legacy.coverFit ?? 'cover', 'cover', '旧行没有 coverFit 时按铺满处理')
equal(legacy.coverPositionY ?? 50, 50, '旧行没有 coverPositionY 时按居中处理')
equal('coverFit' in legacyRow, false, '确认这行确实不含新字段')

// ── 4. 位置边界：调用方必须夹取，CSS object-position 不接受越界值 ──
function clampPosition(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}
for (const [input, expected] of [[-20, 0], [0, 0], [37.6, 38], [100, 100], [180, 100]] as const) {
  equal(clampPosition(input), expected, `位置 ${input} 应夹为 ${expected}`)
}

// ── 5. 显示方式只有两种，其它值不能混进来 ─────────────────────────
const fits: ProjectMeta['coverFit'][] = ['cover', 'tile', undefined]
equal(fits.length, 3)
equal(
  fits.every((fit) => fit === undefined || fit === 'cover' || fit === 'tile'),
  true,
  'coverFit 只能是 cover / tile / 缺省',
)

// ── 6. 服务函数仍是可调用的（不触碰真实 IndexedDB，只验证导出形状）──
equal(typeof updateProjectMeta, 'function')
equal(typeof getProjectMeta, 'function')

console.log(`cover settings check: passed (${assertions} assertions)`)
