/**
 * 时期（时间轴上方彩色条）的表单校验。
 *
 * 时期条按**整年**定位（`parseYear` 只读前导整数），所以起止必须是整数年；
 * 单纯依赖输入框的 `inputMode` 不够 —— 粘贴或输入法都能塞进非数字。
 */

export interface PeriodDraftInput {
  name: string
  startTime: string
  endTime: string
}

export interface PeriodDraftValue {
  name: string
  startTime: string
  endTime: string
}

export type PeriodValidation =
  | { ok: true; value: PeriodDraftValue }
  | { ok: false; error: string }

/** 只保留数字与负号，最多 6 位（够表示公元前年份） */
export function normalizeYearInput(raw: string): string {
  return raw.replace(/[^\d-]/g, '').slice(0, 6)
}

/** 严格整数年；不合法返回 null（`parseInt` 会把 `12abc` 读成 12，这里不允许） */
export function yearOf(text: string): number | null {
  const trimmed = text.trim()
  if (!/^-?\d+$/.test(trimmed)) return null
  const value = Number.parseInt(trimmed, 10)
  return Number.isFinite(value) ? value : null
}

export function validatePeriodDraft(input: PeriodDraftInput): PeriodValidation {
  const name = input.name.trim()
  if (name === '') return { ok: false, error: '请输入名称' }
  const start = yearOf(input.startTime)
  const end = yearOf(input.endTime)
  if (start === null || end === null) return { ok: false, error: '起止时间必须是年份' }
  if (start > end) return { ok: false, error: '开始不能晚于结束' }
  // 统一成规范整数文本，避免 `02015` 这类写法进入存储
  return { ok: true, value: { name, startTime: String(start), endTime: String(end) } }
}
