import assert from 'node:assert/strict'
import { buildYearTicks, parseTimelineValue } from '../src/features/timeline/utils'
import { MAX_PX_PER_YEAR, MIN_PX_PER_YEAR, TARGET_DEFAULT_PX_PER_YEAR } from '../src/features/timeline/constants'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

/** 标签宽度估算：12px 字号下，中文约 12px、数字约 7px。（实测「1500年」= 38px） */
function labelWidth(label: string): number {
  let width = 0
  for (const char of label) width += /[\u4e00-\u9fa5]/.test(char) ? 12 : 7
  return width
}

/** 相邻刻度必须不重叠：排序后每个标签的左边界不能小于前一个的右边界。 */
function assertNoOverlap(ticks: { label: string; x: number }[], where: string): void {
  const sorted = [...ticks].sort((left, right) => left.x - right.x)
  let worst = -Infinity
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1]!
    const current = sorted[i]!
    worst = Math.max(worst, previous.x + labelWidth(previous.label) - current.x)
  }
  assert.ok(worst <= 0.51, `${where}: 相邻刻度重叠，最大重叠 ${worst.toFixed(1)}px`)
  assertions += 1
}

// ── 1. 刻度标签必须是整数年（曾出现 `2025.1683222108145年`）──────────
for (const pxPerYear of [5, 12, 40, 80, 120, 300, 672, 1000, 1400]) {
  const ticks = buildYearTicks('year', 2025.1683222108145, 3, pxPerYear, 64)
  for (const tick of ticks) {
    assert.ok(
      /^前?\d+年$|^\d+月$/.test(tick.label),
      `pxPerYear=${pxPerYear} 出现非整数标签「${tick.label}」`,
    )
    assertions += 1
    assert.ok(Number.isInteger(tick.year), `pxPerYear=${pxPerYear} 的 year 必须是整数`)
    assertions += 1
  }
}

// ── 2. 任何缩放级别下标签都不重叠 ───────────────────────────────────
for (const pxPerYear of [5, 8, 12, 20, 40, 56, 80, 120, 240, 300, 480, 672, 900, 1200, 1400]) {
  for (const totalYears of [1, 3, 12, 120, 500, 5000]) {
    const ticks = buildYearTicks('year', 1500.5, totalYears, pxPerYear, 64)
    assertNoOverlap(ticks, `pxPerYear=${pxPerYear}, totalYears=${totalYears}`)
  }
}

// ── 3. 月刻度只在「每月够宽」时出现 ─────────────────────────────────
const shy = buildYearTicks('year', 2025, 2, 300, 64) // 300/12 = 25px/月，不够
equal(shy.filter((tick) => tick.label.endsWith('月')).length, 0, '每月 25px 时不该出现月刻度')
const roomy = buildYearTicks('year', 2025, 2, 720, 64) // 60px/月，够
assert.ok(roomy.some((tick) => tick.label.endsWith('月')), '每月 60px 必须出现月刻度')
assertions += 1
assertNoOverlap(roomy, '月刻度')

// ── 4. 年步长自适应：越放大越密，但始终可读 ─────────────────────────
const sparse = buildYearTicks('year', 1500, 100, 6, 64)
const dense = buildYearTicks('year', 1500, 100, 120, 64)
assert.ok(dense.length > sparse.length, '放大后刻度必须变多')
assertions += 1
const sparseYears = sparse.filter((tick) => tick.label.endsWith('年'))
assert.ok(sparseYears.length < 100, '每年 6px 时必须抽稀，不能画满 100 个年刻度')
assertions += 1

// ── 5. 负数年份标签 ───────────────────────────────────────────────
const bc = buildYearTicks('year', -101, 2, 120, 64)
equal(bc[0]?.label, '前101年')

// ── 6. 月/日/时/分/秒 折算成带小数的年，同一年内严格递增 ────────────
const values = [
  '2026-01-01 00:00:00',
  '2026-03-01 00:00:00',
  '2026-03-15 00:00:00',
  '2026-03-15 12:00:00',
  '2026-03-15 12:30:00',
  '2026-03-15 12:30:45',
].map((time) => parseTimelineValue(time))
for (const value of values) {
  assert.ok(value !== null, '合法时间必须解析出年值')
  assertions += 1
}
for (let i = 1; i < values.length; i++) {
  assert.ok(
    (values[i - 1] ?? 0) < (values[i] ?? 0),
    `${values[i - 1]} 必须早于 ${values[i]}`,
  )
  assertions += 1
}

// ── 7. 默认缩放的可读密度必须落在刻度可分辨的区间 ──────────────────
assert.ok(TARGET_DEFAULT_PX_PER_YEAR >= 56, '默认密度必须 ≥ 最小刻度间距 56px，否则标签会重叠')
assertions += 1
assert.ok(MIN_PX_PER_YEAR < TARGET_DEFAULT_PX_PER_YEAR, '默认密度必须高于最小缩放')
assertions += 1
assert.ok(MAX_PX_PER_YEAR >= TARGET_DEFAULT_PX_PER_YEAR, '最大缩放必须能容纳默认密度')
assertions += 1
// 默认密度下必须能看清年刻度（步长为 1）
const atDefault = buildYearTicks('year', 1500, 500, TARGET_DEFAULT_PX_PER_YEAR, 64)
const defaultYears = atDefault.filter((tick) => tick.label.endsWith('年'))
equal(defaultYears.length, 501, '默认密度下应逐年显示刻度')
assertNoOverlap(defaultYears, '默认密度')

console.log(`timeline time-scale check: passed (${assertions} assertions)`)
