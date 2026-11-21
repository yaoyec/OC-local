import type { FieldDefinition } from './types'

/** 时间线只会读这两种语义；同一分类里各自最多只能有一个字段。 */
export const TEMPORAL_ROLES = ['temporal-start', 'temporal-end'] as const
export type TemporalRole = typeof TEMPORAL_ROLES[number]

export const TEMPORAL_ROLE_LABELS: Record<TemporalRole, string> = {
  'temporal-start': '开始',
  'temporal-end': '结束',
}

export interface TemporalRoleConflict {
  role: TemporalRole
  /** 该语义下有几个字段（>1 即冲突） */
  count: number
}

type TemporalFieldLike = Pick<FieldDefinition, 'deleted' | 'metadata'>

/**
 * 找出同一个分类里重复的时间语义。
 *
 * 时间线要把一条条目放到轴上，必须能唯一确定「开始」和「结束」。若一个分类里有两个
 * 「开始」字段，就无从判断该用哪个 —— 早先的实现是「按字段顺序取第一个」，于是
 * 另一个字段的值被静默丢弃：实测「国家」有 dd=2026、pp=2999 两个开始字段，
 * 时间线只显示 2026，2999 凭空消失。
 *
 * 现在的口径：**宁可不收录，也不猜**。冲突时该分类的条目全部不进入时间线，
 * 由模板编辑器提示用户修模板。
 */
export function temporalRoleConflicts(
  fields: readonly TemporalFieldLike[],
): readonly TemporalRoleConflict[] {
  const conflicts: TemporalRoleConflict[] = []
  for (const role of TEMPORAL_ROLES) {
    let count = 0
    for (const field of fields) {
      if (field.deleted === true) continue
      if (field.metadata?.semanticRole === role) count += 1
    }
    if (count > 1) conflicts.push({ role, count })
  }
  return conflicts
}

/** 给界面用的一句话，例如「2 个「开始」」。 */
export function describeTemporalConflicts(conflicts: readonly TemporalRoleConflict[]): string {
  return conflicts
    .map((conflict) => `${conflict.count} 个「${TEMPORAL_ROLE_LABELS[conflict.role]}」`)
    .join('、')
}
