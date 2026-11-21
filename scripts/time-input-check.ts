import assert from 'node:assert/strict'
import {
  TIME_SEGMENTS,
  isSegmentEnabled,
  parseTimeParts,
  resolveSegmentInput,
  segmentDisplay,
  withSegmentText,
  type TimeSegmentKey,
} from '../src/lib/time-parts'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

/**
 * 逐字输入模拟器 —— 与 `TimePartsInput` 一一对应：
 * - 聚焦某段即全选，第一次敲键覆盖旧内容；
 * - 继续敲是在缓冲文字后追加；
 * - `typing` 阶段只在填满位数（或清空）时提交；失焦/回车按 `commit` 阶段提交部分输入。
 */
interface TypingState {
  value: string
  draft: { key: TimeSegmentKey; text: string } | null
}

function focus(state: TypingState, key: TimeSegmentKey): TypingState {
  return { ...state, draft: { key, text: '' } }
}

function type(state: TypingState, key: TimeSegmentKey, char: string): TypingState {
  const current = state.draft?.key === key ? state.draft.text : ''
  const text = current + char
  const { commit } = resolveSegmentInput(parseTimeParts(state.value), key, text, 'typing')
  return {
    draft: { key, text },
    value: commit === null ? state.value : commit,
  }
}

function typeAll(state: TypingState, key: TimeSegmentKey, chars: string): TypingState {
  let current = focus(state, key)
  for (const char of chars) current = type(current, key, char)
  return current
}

/** 失焦：部分输入也提交；不成立的丢弃。 */
function blur(state: TypingState): TypingState {
  if (state.draft === null) return state
  const { commit } = resolveSegmentInput(
    parseTimeParts(state.value), state.draft.key, state.draft.text, 'commit',
  )
  return { value: commit === null ? state.value : commit, draft: null }
}

function main(): void {
  // ── 1. 逐位输入（旧实现的两个致命 bug）────────────────────────────
  let s: TypingState = { value: '', draft: null }
  s = typeAll(s, 'year', '2026')
  equal(s.value, '2026', '输入年份')

  s = typeAll(s, 'month', '06')
  equal(s.value, '2026-06', '逐位输入 06（旧实现卡在 00）')

  s = typeAll(s, 'month', '12')
  equal(s.value, '2026-12', '逐位输入 12（旧实现卡在 01）')

  s = typeAll(s, 'day', '05')
  equal(s.value, '2026-12-05', '逐位输入 05')

  // ── 2. 越界输入：原值不动，且中间态不被提交 ──────────────────────
  const beforeInvalidMonth = s.value
  s = typeAll(s, 'month', '13')
  equal(s.value, beforeInvalidMonth, '月份 13 不成立：不得变成 01、也不得改成 12')
  s = blur(s)
  equal(s.value, beforeInvalidMonth, '月份 13 失焦后仍保持原值')

  const beforeInvalidDay = s.value
  s = typeAll(s, 'day', '32')
  equal(s.value, beforeInvalidDay, '日期 32 不成立，值不变')
  s = blur(s)

  const beforeZeroMonth = s.value
  s = typeAll(s, 'month', '0')
  equal(s.value, beforeZeroMonth, '月份 0 不成立，值不变')
  s = blur(s)

  // ── 3. 单位数输入：失焦才提交一个部分值 ──────────────────────────
  let partial: TypingState = { value: '2026', draft: null }
  partial = typeAll(partial, 'month', '1')
  equal(partial.value, '2026', '只敲一位时先不提交（等失焦）')
  partial = blur(partial)
  equal(partial.value, '2026-01', '失焦后提交为 1 月')

  // ── 4. 时/分/秒边界 ─────────────────────────────────────────────
  s = typeAll(s, 'hour', '00')
  equal(s.value, '2026-12-05 00', '时 0 合法')
  s = typeAll(s, 'minute', '30')
  equal(s.value, '2026-12-05 00:30', '分 30')
  s = typeAll(s, 'second', '59')
  equal(s.value, '2026-12-05 00:30:59', '秒 59')

  const beforeHour24 = s.value
  s = typeAll(s, 'hour', '24')
  equal(s.value, beforeHour24, '时 24 不成立')
  s = blur(s)

  const beforeMinute60 = s.value
  s = typeAll(s, 'minute', '60')
  equal(s.value, beforeMinute60, '分 60 不成立')
  s = blur(s)

  const beforeSecond60 = s.value
  s = typeAll(s, 'second', '60')
  equal(s.value, beforeSecond60, '秒 60 不成立')
  s = blur(s)

  // ── 5. 改中间段保留右侧（旧实现会抹掉）───────────────────────────
  s = typeAll(s, 'month', '07')
  equal(s.value, '2026-07-05 00:30:59', '改月份必须保留日/时/分/秒')

  // ── 6. 清空某段 = 截断它和它右侧 ────────────────────────────────
  s = focus(s, 'month')
  s = type(s, 'month', '')
  s = blur(s)
  equal(s.value, '2026', '清空月份要连带丢掉日/时/分/秒')

  s = focus(s, 'year')
  s = type(s, 'year', '')
  s = blur(s)
  equal(s.value, '', '清空年份等于清空整串')

  // ── 7. 左侧没填完时右侧不可填 ───────────────────────────────────
  equal(isSegmentEnabled(null, 'year'), true, '空值时年份可填')
  equal(isSegmentEnabled(null, 'month'), false, '空值时月份不可填')
  const yearOnly = parseTimeParts('2026')
  equal(isSegmentEnabled(yearOnly, 'month'), true, '有年份后月份可填')
  equal(isSegmentEnabled(yearOnly, 'day'), false, '没有月份时日期不可填')
  equal(isSegmentEnabled(yearOnly, 'hour'), false, '没有日时不可填小时')
  const yearMonth = parseTimeParts('2026-06')
  equal(isSegmentEnabled(yearMonth, 'day'), true, '有年+月后日期可填')
  equal(isSegmentEnabled(yearMonth, 'hour'), false, '没有日时仍不可填小时')
  const full = parseTimeParts('2026-06-15 14:30:45')
  for (const segment of TIME_SEGMENTS) {
    equal(isSegmentEnabled(full, segment.key), true, `完整时间下 ${segment.key} 可填`)
  }

  // ── 8. 显示补零 ─────────────────────────────────────────────────
  equal(segmentDisplay(parseTimeParts('2026-6-5'), 'month'), '06', '月份显示补零')
  equal(segmentDisplay(parseTimeParts('2026-6-5'), 'day'), '05', '日期显示补零')
  equal(segmentDisplay(parseTimeParts('2026'), 'year'), '2026', '年份不补零')
  equal(segmentDisplay(parseTimeParts('2026'), 'month'), '', '未填段显示空')
  equal(segmentDisplay(null, 'year'), '', '空值显示空')

  // ── 9. 旧数据兼容 ───────────────────────────────────────────────
  equal(parseTimeParts('2026')?.year, 2026)
  equal(parseTimeParts('2026-06-15 14:30:45')?.second, 45)
  equal(parseTimeParts('元年·春'), null, '自由文本解析失败但不崩')
  equal(withSegmentText(null, 'month', '6'), null, '没有年份时改月份不成立')

  // ── 10. 完整流程：逐段填满 ──────────────────────────────────────
  let step: TypingState = { value: '', draft: null }
  step = typeAll(step, 'year', '2026')
  step = typeAll(step, 'month', '06')
  step = typeAll(step, 'day', '15')
  step = typeAll(step, 'hour', '14')
  step = typeAll(step, 'minute', '30')
  step = typeAll(step, 'second', '45')
  equal(step.value, '2026-06-15 14:30:45', '逐段填完应得到完整时间')

  // ── 11. 月份个位数后接着敲（不先失焦）也应正确 ──────────────────
  let chain: TypingState = { value: '2026', draft: null }
  chain = typeAll(chain, 'month', '1')
  equal(chain.value, '2026', '键入 1 时先不提交')
  chain = type(chain, 'month', '2')
  equal(chain.value, '2026-12', '继续敲 2 → 12 月')

  console.log(`time input check: passed (${assertions} assertions)`)
}

main()
