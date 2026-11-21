/**
 * 时间线画布几何常量。
 * 单独成文件：布局计算（hooks/组件）与渲染都依赖这些数值，集中一处便于调整比例。
 */

export const LEFT_PADDING = 64
export const RIGHT_PADDING = 64
export const TOP_AXIS_Y = 40
export const LANE_HEIGHT = 48
export const YEAR_TICK_HEIGHT = 8
export const MAX_LANES = 8
export const DEFAULT_PX_PER_YEAR = 120
export const MIN_PX_PER_YEAR = 12
// 上限抬到能看清月份（月刻度按「每月 ≥ 56px」判定）
export const MAX_PX_PER_YEAR = 1400
export const ZOOM_SNAP_STEP = 10
/** 范围条的最小宽度（太短就看不出「有长度」） */
export const minBarWidth = 80

/** 点事件卡片的宽度区间：布局与渲染共用同一个值，避免「测量一套、渲染一套」。
 *  两端都取 8 的整数倍，保证「取整后夹取」不会再越界。 */
export const MIN_CARD_WIDTH = 72
export const MAX_CARD_WIDTH = 216
/** 同一条泳道内相邻卡片之间留的横向间隙 */
export const LANE_GAP = 8

/**
 * 默认缩放至少要保证的可读密度（每年像素）。
 *
 * 原来的默认是「把整段时间铺满可视宽度」：跨度一大，每年只剩几个像素，
 * 事件标题全挤在一起。时间线本身可以横向滚动，所以默认应当**可读**而不是「全部塞进一屏」。
 */
export const TARGET_DEFAULT_PX_PER_YEAR = 80

/** 缩放比上限（1 = 自适应铺满）。长跨度靠滚动查看，不再无限压缩。 */
export const MAX_ZOOM_RATIO = 20


