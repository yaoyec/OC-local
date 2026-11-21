import assert from 'node:assert/strict'
import { assignLanes, eventCardWidth } from '../src/features/timeline/utils'
import {
  LANE_GAP,
  MAX_CARD_WIDTH,
  MAX_LANES,
  MIN_CARD_WIDTH,
  minBarWidth,
} from '../src/features/timeline/constants'
import type { ComputedEvent, TimelineEvent } from '../src/features/timeline/types'

let assertions = 0
function equal<T>(actual: T, expected: T, message?: string): void {
  assert.deepEqual(actual, expected, message)
  assertions += 1
}
function ok(value: boolean, message: string): void {
  assert.ok(value, message)
  assertions += 1
}

function event(id: string, overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    ref: { definitionId: 'def', entryId: id },
    title: id,
    isMajor: false,
    outgoingRelations: [],
    incomingRelations: [],
    ...overrides,
  }
}

function computed(id: string, x: number, width: number, overrides: Partial<TimelineEvent> = {}): ComputedEvent {
  return { event: event(id, overrides), x, width, lane: 0 }
}

// ── 1. 点事件宽度：与标题长度相关，夹在区间内，8px 对齐 ─────────────
const shortPoint = eventCardWidth(event('短', { startTime: '2026' }), 80)
equal(shortPoint, MIN_CARD_WIDTH, '极短标题取下限')

const longPoint = eventCardWidth(
  event('很长的标题'.repeat(20), { startTime: '2026' }),
  80,
)
equal(longPoint, MAX_CARD_WIDTH, '极长标题取上限')

for (const len of [1, 4, 8, 16, 30]) {
  const width = eventCardWidth(event('字'.repeat(len), { startTime: '2026' }), 80)
  ok(width >= MIN_CARD_WIDTH && width <= MAX_CARD_WIDTH, `标题长度 ${len} 的宽度必须落在区间内`)
  equal(width % 8, 0, `标题长度 ${len} 的宽度必须 8px 对齐`)
}

// ── 2. 宽度与缩放无关（点事件）────────────────────────────────────
equal(
  eventCardWidth(event('点事件', { startTime: '2026' }), 12),
  eventCardWidth(event('点事件', { startTime: '2026' }), 1400),
  '点事件宽度不得随缩放变化（否则布局与渲染又不一致）',
)

// ── 3. 范围事件：宽度随时长变化，且不小于 minBarWidth ──────────────
const range10 = eventCardWidth(
  event('范围', { startTime: '2000', endTime: '2010' }),
  80,
)
ok(range10 >= minBarWidth, '范围条不得短于最小条宽')
ok(range10 > minBarWidth, '10 年范围在 80px/年下必须明显更宽')

const rangeZoomed = eventCardWidth(
  event('范围', { startTime: '2000', endTime: '2010' }),
  160,
)
ok(rangeZoomed > range10, '放大后范围条必须变长')

const zeroRange = eventCardWidth(
  event('零长', { startTime: '2000', endTime: '2000' }),
  80,
)
equal(zeroRange, minBarWidth, '起止相同退化为最小条宽')

// ── 4. 泳道：像素判定，放得下就复用同一条 ─────────────────────────
const sameLane = assignLanes([
  computed('a', 0, 100),
  computed('b', 100 + LANE_GAP, 100), // 右边界 + 间隙正好等于起点
])
equal(sameLane.map((item) => item.lane), [0, 0], '上一条右边界 + 间隙 ≤ 起点时必须复用同一条泳道')

const overlapped = assignLanes([
  computed('a', 0, 100),
  computed('b', 50, 100), // 横向重叠
])
equal(overlapped.map((item) => item.lane), [0, 1], '重叠必须换到下一�条泳道')

// ── 5. 泳道数量有界（不再无限往下堆）──────────────────────────────
const crowded: ComputedEvent[] = []
for (let i = 0; i < 40; i++) crowded.push(computed(`c${i}`, 0, 100)) // 全部重叠
const crowdedLanes = assignLanes(crowded)
ok(
  Math.max(...crowdedLanes.map((item) => item.lane)) < MAX_LANES,
  `泳道数量必须小于 ${MAX_LANES}，实际最大 ${Math.max(...crowdedLanes.map((item) => item.lane))}`,
)

// ── 6. 泳道规则与「年份差」无关（同一位置同一宽度，只要放得下就复用）──
const dense = assignLanes([
  computed('d1', 0, 100),
  computed('d2', 108, 100),
  computed('d3', 216, 100),
])
equal(dense.map((item) => item.lane), [0, 0, 0], '连续相接的卡片必须都放在同一条泳道')

console.log(`timeline layout check: passed (${assertions} assertions)`)
