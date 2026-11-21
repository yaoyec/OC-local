import type { Point } from './handle-geometry'

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** 关系名文字框之间至少留下的画布间距。 */
export const LABEL_GAP = 4
/** 关系名（含右上角删除按钮）与节点卡片之间至少留下的画布间距。 */
export const NODE_LABEL_GAP = 4

/** 删除按钮超出主文字框右侧和上侧的实际距离。 */
const DELETE_BUTTON_OVERFLOW = 6

/** 主文字框的估算尺寸。 */
export function estimateLabelSize(text: string): { width: number; height: number } {
  let textWidth = 0
  for (const char of text) {
    textWidth += (char.codePointAt(0) ?? 0) > 0x2e7f ? 10 : 6
  }
  return {
    width: Math.max(24, Math.round(textWidth) + 22),
    height: 22,
  }
}

/** 可见主文字框：其几何中心严格等于曲线中点 `center`。 */
export function labelRectAt(center: Point, text: string): Rect {
  const size = estimateLabelSize(text)
  return {
    left: center.x - size.width / 2,
    top: center.y - size.height / 2,
    right: center.x + size.width / 2,
    bottom: center.y + size.height / 2,
  }
}

/** 路由碰撞框：主文字框居中不变，另计删除按钮真实的右上溢出区域。 */
export function labelCollisionRectAt(center: Point, text: string): Rect {
  const rect = labelRectAt(center, text)
  return {
    left: rect.left,
    top: rect.top - DELETE_BUTTON_OVERFLOW,
    right: rect.right + DELETE_BUTTON_OVERFLOW,
    bottom: rect.bottom,
  }
}

/** 两个矩形在额外留出 `gap` 后是否仍然相交；边界相切不算遮挡。 */
export function rectsOverlap(first: Rect, second: Rect, gap = 0): boolean {
  return first.left < second.right + gap
    && second.left < first.right + gap
    && first.top < second.bottom + gap
    && second.top < first.bottom + gap
}
