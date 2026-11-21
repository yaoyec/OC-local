/**
 * 时间值的唯一解析/格式化源。
 *
 * 存储格式是**可截断的文本**：`2026`、`2026-06`、`2026-06-15`、`2026-06-15 14:30`、
 * `2026-06-15 14:30:00` 都合法，缺的段视为未填写。这样：
 * - 老数据（只有年份，甚至「元年·春」这类自由文本）不会失效；
 * - 时间线可以只按已有的精度定位，不必强求用户填满六段。
 *
 * 时间线需要「同一年的时间先后」，所以另给一个 `timeToYearValue()`：把已填的部分
 * 折算成**带小数的年**（月/日/时/分/秒按等分折算），这样 3 月和 9 月不会挤在同一点。
 */

export interface TimeParts {
  year: number
  month?: number
  day?: number
  hour?: number
  minute?: number
  second?: number
}

const WORD_ERA = /^(公元前|前)\s*/

/** 解析成六段结构；年份之外任何一段缺失都允许。完全无法识别时返回 null。 */
export function parseTimeParts(text: string): TimeParts | null {
  const raw = text.trim()
  if (raw === '') return null
  const negative = WORD_ERA.test(raw) || raw.startsWith('-')
  const body = raw.replace(WORD_ERA, '').replace(/^-/, '')
  const match = /^(\d{1,6})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?(?:[ T](\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?)?/.exec(body)
  if (!match) return null
  const year = Number.parseInt(match[1] ?? '', 10)
  if (!Number.isFinite(year)) return null
  const num = (value: string | undefined, max: number): number | undefined => {
    if (value === undefined) return undefined
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= max ? parsed : undefined
  }
  return {
    year: negative ? -year : year,
    ...(num(match[2], 12) === undefined ? {} : { month: num(match[2], 12) }),
    ...(num(match[3], 31) === undefined ? {} : { day: num(match[3], 31) }),
    ...(num(match[4], 23) === undefined ? {} : { hour: num(match[4], 23) }),
    ...(num(match[5], 59) === undefined ? {} : { minute: num(match[5], 59) }),
    ...(num(match[6], 59) === undefined ? {} : { second: num(match[6], 59) }),
  }
}

/** 从「已填到哪一段」拼回文本，保持可截断。 */
export function formatTimeParts(parts: TimeParts): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  let out = String(parts.year)
  if (parts.month !== undefined) {
    out += `-${pad(parts.month)}`
    if (parts.day !== undefined) {
      out += `-${pad(parts.day)}`
      if (parts.hour !== undefined) {
        out += ` ${pad(parts.hour)}`
        if (parts.minute !== undefined) {
          out += `:${pad(parts.minute)}`
          if (parts.second !== undefined) out += `:${pad(parts.second)}`
        }
      }
    }
  }
  return out
}

/**
 * 折算成带小数的年（时间线定位用）。
 * 只填了年份时就是整数年；填到月份就是 `year + (month-1)/12`，以此类推。
 * 用 365.25 天/年与 24 时/日，误差在一个刻度以内，不影响「同一年内的先后顺序」。
 */
export function timeToYearValue(text: string): number | null {
  const parts = parseTimeParts(text)
  if (parts === null) return null
  const month = parts.month ?? 1
  const day = parts.day ?? 1
  const hour = parts.hour ?? 0
  const minute = parts.minute ?? 0
  const second = parts.second ?? 0
  const fractionOfYear =
    (month - 1) / 12
    + (day - 1) / 365.25
    + hour / (365.25 * 24)
    + minute / (365.25 * 24 * 60)
    + second / (365.25 * 24 * 60 * 60)
  // 负年份（公元前）要往「更早」走，所以减而不是加
  return parts.year < 0 ? parts.year - fractionOfYear : parts.year + fractionOfYear
}

export type TimeSegmentKey = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second'

export interface TimeSegmentSpec {
  key: TimeSegmentKey
  label: string
  placeholder: string
  width: string
  /** 允许的最小值（月份/日期是 1 起） */
  min: number
  /** 允许的最大值 */
  max: number
  /** 最多几位数字 */
  digits: number
  /**
   * 输入中就提交（不等填满位数）。
   * 年份是变长字段（`2026` 也可能是 `202`），任何前缀都是合法年份，所以边敲边提交；
   * 月/日/时/分/秒是定长两位，提前提交会把 `13` 的中间态 `1` 抢先写成 `01`。
   */
  commitWhileTyping: boolean
}

/** 6 段输入的字段定义，供表单与测试共用。 */
export const TIME_SEGMENTS: readonly TimeSegmentSpec[] = [
  { key: 'year', label: '年', placeholder: 'YYYY', width: 'w-16', min: 0, max: 999999, digits: 6, commitWhileTyping: true },
  { key: 'month', label: '月', placeholder: 'MM', width: 'w-10', min: 1, max: 12, digits: 2, commitWhileTyping: false },
  { key: 'day', label: '日', placeholder: 'DD', width: 'w-10', min: 1, max: 31, digits: 2, commitWhileTyping: false },
  { key: 'hour', label: '时', placeholder: 'HH', width: 'w-10', min: 0, max: 23, digits: 2, commitWhileTyping: false },
  { key: 'minute', label: '分', placeholder: 'mm', width: 'w-10', min: 0, max: 59, digits: 2, commitWhileTyping: false },
  { key: 'second', label: '秒', placeholder: 'ss', width: 'w-10', min: 0, max: 59, digits: 2, commitWhileTyping: false },
]

const SEGMENT_INDEX: Record<TimeSegmentKey, number> = {
  year: 0,
  month: 1,
  day: 2,
  hour: 3,
  minute: 4,
  second: 5,
}

/**
 * 某一段现在能不能编辑。
 *
 * 存储格式是 `Y-M-D H:m:s` 的**截断**文本，「有日没有月」「有秒没有日」都表达不出来，
 * 所以规则是：**左边的段都填了，这一段才可填**。
 * 早先只判断「有没有年份」，于是「只填年就填时」会被静默丢弃（格式化时截断回年份）。
 */
export function isSegmentEnabled(parts: TimeParts | null, key: TimeSegmentKey): boolean {
  const index = SEGMENT_INDEX[key]
  if (index === 0) return true
  if (parts === null) return false
  for (let i = 1; i < index; i++) {
    if (parts[TIME_SEGMENTS[i]!.key] === undefined) return false
  }
  return true
}

/** 某一段在输入框里显示的文字：年份不补零，其余补到两位；未填为空。 */
export function segmentDisplay(parts: TimeParts | null, key: TimeSegmentKey): string {
  const raw = parts?.[key]
  if (raw === undefined) return ''
  return key === 'year' ? String(raw) : String(raw).padStart(2, '0')
}

/**
 * 把「某一段的输入文本」应用到整个时间值上，返回**新的完整文本**。
 *
 * 返回 `null` 表示这次输入不成立（例如月份 13、月份 0），调用方应保持原值不变 ——
 * 不静默改写成别的数字，避免「我输入 13 结果变成 12」这种莫名其妙的行为。
 *
 * 两条与旧实现的关键差别：
 * 1. 取**后** N 位而不是前 N 位。旧实现先 `slice(0, 2)` 再去掉补零，
 *    导致月份已经是 `01` 时再敲 `2` 得到 `012` → 截成 `01` → 永远输不进 12；
 *    同理 `0` + `6` 也永远当不成 06。
 * 2. 修改某一段时**保留它右侧已填的段**（只有清空才截断），不会因为改月份把日/时/分/秒抹掉。
 */
export function withSegmentText(
  parts: TimeParts | null,
  key: TimeSegmentKey,
  rawText: string,
): string | null {
  const spec = TIME_SEGMENTS[SEGMENT_INDEX[key]]
  if (spec === undefined) return null
  // 年份是整串的根：没有年份时其它段一律不成立（否则会拼出 `0-06` 这种非法串）
  if (parts === null && key !== 'year') return null
  // 只留数字；超过位数的保留最后几位（追加输入的语义）
  const digitsOnly = rawText.replace(/\D/g, '')
  const digits = digitsOnly.length > spec.digits ? digitsOnly.slice(-spec.digits) : digitsOnly

  const left: TimeParts = { year: parts?.year ?? 0 }
  const index = SEGMENT_INDEX[key]
  for (let i = 1; i < index; i++) {
    const segmentKey = TIME_SEGMENTS[i]!.key
    const existing = parts?.[segmentKey]
    if (existing !== undefined) left[segmentKey] = existing
  }
  const right: Partial<Record<TimeSegmentKey, number>> = {}
  for (let i = index + 1; i < TIME_SEGMENTS.length; i++) {
    const segmentKey = TIME_SEGMENTS[i]!.key
    const existing = parts?.[segmentKey]
    if (existing !== undefined) right[segmentKey] = existing
  }

  // 清空这一段：它自己与右侧一起丢弃（否则会留下「有日没有月」这种非法组合）
  if (digits === '') {
    if (key === 'year') return ''
    return formatTimeParts(left)
  }

  const value = Number.parseInt(digits, 10)
  if (!Number.isFinite(value) || value < spec.min || value > spec.max) return null

  const next: TimeParts = { ...left }
  if (key === 'year') next.year = value
  else next[key] = value
  // 改值时保留右侧；清空时已经在上面截断了
  for (const [segmentKey, existing] of Object.entries(right)) {
    if (next[segmentKey as TimeSegmentKey] === undefined) {
      next[segmentKey as TimeSegmentKey] = existing
    }
  }
  return formatTimeParts(next)
}

/**
 * 判定「这一段现在的输入文字」要不要立即写回外层值。
 *
 * `phase`：
 * - `typing`：用户还在敲。只有**填满位数**（如月份两位）或**清空**时才立刻提交。
 *   这是关键：早先每敲一键就提交，输入 `13` 时第一键 `1` 已合法变成 `01`，
 *   第二键 `3` 越界被丢，结果停在 `01` —— 用户看到的「输入 13 变成 1」。
 * - `commit`：失焦 / 回车。此时部分输入也提交（敲 `1` 就是 1 月）。
 *
 * 返回 `{ commit, invalid }`：`commit` 为 string 时写回，null 表示先不写；
 * `invalid` 表示当前文字越界，界面可据此提示，失焦时丢弃。
 */
export function resolveSegmentInput(
  parts: TimeParts | null,
  key: TimeSegmentKey,
  rawText: string,
  phase: 'typing' | 'commit',
): { commit: string | null; invalid: boolean } {
  const spec = TIME_SEGMENTS[SEGMENT_INDEX[key]]
  if (spec === undefined) return { commit: null, invalid: false }
  const digitsOnly = rawText.replace(/\D/g, '')
  const digits = digitsOnly.length > spec.digits ? digitsOnly.slice(-spec.digits) : digitsOnly
  const next = withSegmentText(parts, key, rawText)
  if (next === null) return { commit: null, invalid: true }
  // 清空视为明确意图，任何阶段都立即生效
  if (digits === '') return { commit: next, invalid: false }
  if (phase === 'commit') return { commit: next, invalid: false }
  // 输入中：变长字段（年）随时提交；定长字段填满位数才提交，避免中间态被当成最终值
  if (spec.commitWhileTyping) return { commit: next, invalid: false }
  return { commit: digits.length >= spec.digits ? next : null, invalid: false }
}
