import assert from 'node:assert/strict'
import {
  normalizeYearInput,
  validatePeriodDraft,
  yearOf,
} from '../src/features/periods/validate'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

// ── 1. 年份输入规范化：只留数字与负号，最多 6 位 ──────────────────
equal(normalizeYearInput('2015'), '2015')
equal(normalizeYearInput('20a1b5'), '2015', '非数字必须被剔除')
equal(normalizeYearInput('-100'), '-100', '公元前年份要保留负号')
equal(normalizeYearInput('1234567890'), '123456', '最多 6 位')
equal(normalizeYearInput(''), '')

// ── 2. 严格整数年 ─────────────────────────────────────────────────
equal(yearOf('2015'), 2015)
equal(yearOf(' 2015 '), 2015, '两端空白应被容忍')
equal(yearOf('-100'), -100)
equal(yearOf('12abc'), null, 'parseInt 会读成 12，这里必须拒绝')
equal(yearOf(''), null)
equal(yearOf('2.5'), null, '小数不是整数年')
equal(yearOf('２０１５'), null, '全角数字不认')

// ── 3. 表单校验 ───────────────────────────────────────────────────
equal(
  validatePeriodDraft({ name: '', startTime: '2015', endTime: '2023' }),
  { ok: false, error: '请输入名称' },
)
equal(
  validatePeriodDraft({ name: '   ', startTime: '2015', endTime: '2023' }),
  { ok: false, error: '请输入名称' },
  '只有空白的名称也算空',
)
equal(
  validatePeriodDraft({ name: '时期', startTime: '', endTime: '2023' }),
  { ok: false, error: '起止时间必须是年份' },
)
equal(
  validatePeriodDraft({ name: '时期', startTime: '2015', endTime: 'abc' }),
  { ok: false, error: '起止时间必须是年份' },
)
equal(
  validatePeriodDraft({ name: '时期', startTime: '2030', endTime: '2023' }),
  { ok: false, error: '开始不能晚于结束' },
)
equal(
  validatePeriodDraft({ name: ' 时期 ', startTime: '2015', endTime: '2023' }),
  { ok: true, value: { name: '时期', startTime: '2015', endTime: '2023' } },
  '名称两端空白要去掉',
)
equal(
  validatePeriodDraft({ name: '时期', startTime: '02015', endTime: '2023' }),
  { ok: true, value: { name: '时期', startTime: '2015', endTime: '2023' } },
  '前导零要规范掉',
)
equal(
  validatePeriodDraft({ name: '时期', startTime: '2023', endTime: '2023' }),
  { ok: true, value: { name: '时期', startTime: '2023', endTime: '2023' } },
  '起止相同是合法的（一年期）',
)
equal(
  validatePeriodDraft({ name: '上古', startTime: '-1200', endTime: '-800' }),
  { ok: true, value: { name: '上古', startTime: '-1200', endTime: '-800' } },
  '公元前区间合法',
)

// ── 4. 示例时期那组值必须通过 ─────────────────────────────────────
equal(
  validatePeriodDraft({ name: '示例时期：漫漫长路', startTime: '2015', endTime: '2023' }).ok,
  true,
)

console.log(`period validate check: passed (${assertions} assertions)`)
