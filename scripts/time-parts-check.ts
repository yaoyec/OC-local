import assert from 'node:assert/strict'
import {
  formatTimeParts,
  parseTimeParts,
  timeToYearValue,
} from '../src/lib/time-parts'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}

function main(): void {
  // 1. 可截断：只填年份 / 月 / 日 / 时 / 分 / 秒
  equal(parseTimeParts('2026'), { year: 2026 })
  equal(parseTimeParts('2026-06'), { year: 2026, month: 6 })
  equal(parseTimeParts('2026-06-15'), { year: 2026, month: 6, day: 15 })
  equal(parseTimeParts('2026-06-15 14'), { year: 2026, month: 6, day: 15, hour: 14 })
  equal(parseTimeParts('2026-06-15 14:30'), { year: 2026, month: 6, day: 15, hour: 14, minute: 30 })
  equal(
    parseTimeParts('2026-06-15 14:30:45'),
    { year: 2026, month: 6, day: 15, hour: 14, minute: 30, second: 45 },
  )

  // 2. 负数年份（公元前）与空值
  equal(parseTimeParts('-100'), { year: -100 })
  equal(parseTimeParts('公元前100'), { year: -100 })
  equal(parseTimeParts(''), null)
  equal(parseTimeParts('   '), null)

  // 3. 无法识别的自由文本不应崩，返回 null（老数据还有「元年·春」这类）
  equal(parseTimeParts('元年·春'), null)

  // 4. 格式化往返
  equal(formatTimeParts({ year: 2026 }), '2026')
  equal(formatTimeParts({ year: 2026, month: 6 }), '2026-06')
  equal(formatTimeParts({ year: 2026, month: 6, day: 5 }), '2026-06-05')
  equal(formatTimeParts({ year: 2026, month: 6, day: 5, hour: 9 }), '2026-06-05 09')
  equal(formatTimeParts({ year: 2026, month: 6, day: 5, hour: 9, minute: 3 }), '2026-06-05 09:03')
  equal(
    formatTimeParts({ year: 2026, month: 6, day: 5, hour: 9, minute: 3, second: 7 }),
    '2026-06-05 09:03:07',
  )

  // 5. 年值：同一年内按 月/日/时/分/秒 递增
  const jan = timeToYearValue('2026-01')
  const jun = timeToYearValue('2026-06')
  const dec = timeToYearValue('2026-12')
  assert.ok(jan !== null && jun !== null && dec !== null)
  assertions += 1
  assert.ok(jan < jun && jun < dec, '同一年内月份必须递增')
  assertions += 1
  assert.ok(jan >= 2026 && dec < 2027, '年值必须落在 [2026, 2027)')
  assertions += 1

  const earlyHour = timeToYearValue('2026-06-15 08:00')
  const lateHour = timeToYearValue('2026-06-15 20:00')
  assert.ok(earlyHour !== null && lateHour !== null)
  assertions += 1
  assert.ok(earlyHour < lateHour, '同一天内小时必须递增')
  assertions += 1

  const earlySecond = timeToYearValue('2026-06-15 08:00:01')
  const lateSecond = timeToYearValue('2026-06-15 08:00:59')
  assert.ok(earlySecond !== null && lateSecond !== null)
  assertions += 1
  assert.ok(earlySecond < lateSecond, '同一分钟内秒必须递增')
  assertions += 1

  // 6. 只填年份时年值是整数（旧行为不变）
  equal(timeToYearValue('2026'), 2026)
  // 7. 公元前要更早
  const bc = timeToYearValue('公元前100')
  assert.ok(bc !== null && bc < -99, '公元前应早于 -99')
  assertions += 1

  console.log(`time parts check: passed (${assertions} assertions)`)
}

main()
