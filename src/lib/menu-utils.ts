const GAP = 8

export interface AdjustedPosition {
  x: number
  y: number
}

export interface MenuTriggerRect {
  left: number
  top: number
  bottom: number
  width: number
}

export interface MenuPlacement {
  left: number
  top: number
  width: number
  maxHeight: number
}

const MENU_EDGE = 8
const MENU_GAP = 4
const MENU_MIN_WIDTH = 220
const MENU_MIN_HEIGHT = 120
const MENU_PREFERRED_HEIGHT = 320
const MENU_FLIP_THRESHOLD = 160

/**
 * Shared placement for anchor menus (`@` mentions, relation pickers).
 *
 * Naive anchoring below the trigger lets a menu opened near the bottom extend past the window,
 * which reads as "the list cannot be scrolled" because the remaining rows are simply off-screen.
 */
export function placeMenu(
  trigger: MenuTriggerRect,
  viewport: { width: number; height: number },
  preferredMaxHeight = MENU_PREFERRED_HEIGHT,
): MenuPlacement {
  const spaceBelow = viewport.height - trigger.bottom - MENU_EDGE
  const spaceAbove = trigger.top - MENU_EDGE
  const openUp = spaceBelow < MENU_FLIP_THRESHOLD && spaceAbove > spaceBelow
  const available = Math.max(0, (openUp ? spaceAbove : spaceBelow) - MENU_GAP)
  const maxHeight = Math.max(MENU_MIN_HEIGHT, Math.min(preferredMaxHeight, available))
  const top = openUp ? trigger.top - maxHeight - MENU_GAP : trigger.bottom + MENU_GAP
  const width = Math.max(MENU_MIN_WIDTH, trigger.width)

  return {
    left: Math.max(MENU_EDGE, Math.min(trigger.left, viewport.width - width - MENU_EDGE)),
    top: Math.max(MENU_EDGE, Math.min(top, viewport.height - maxHeight - MENU_EDGE)),
    width,
    maxHeight,
  }
}

export function adjustSuggestionPosition(
  rect: { left: number; bottom: number; top: number },
  popupWidth: number,
  popupHeight: number,
): AdjustedPosition {
  const vw = window.innerWidth
  const vh = window.innerHeight

  let x = rect.left
  let y = rect.bottom + 4

  // horizontal overflow: shift left
  if (x + popupWidth > vw - GAP) {
    x = Math.max(GAP, vw - popupWidth - GAP)
  }
  if (x < GAP) {
    x = GAP
  }

  // vertical overflow: try above cursor first, otherwise pin inside the viewport
  // （以前直接甩到 GAP，光标贴底时菜单会「闪到左上角」）
  if (y + popupHeight > vh - GAP) {
    const aboveY = rect.top - popupHeight - 4
    y = aboveY >= GAP ? aboveY : Math.max(GAP, vh - popupHeight - GAP)
  }
  if (y < GAP) {
    y = GAP
  }

  return { x, y }
}

export function adjustContextMenuPosition(
  mouseX: number,
  mouseY: number,
  menuWidth: number,
  menuHeight: number,
): AdjustedPosition {
  const vw = window.innerWidth
  const vh = window.innerHeight

  let x = mouseX
  let y = mouseY

  if (x + menuWidth > vw - GAP) {
    x = Math.max(GAP, mouseX - menuWidth)
  }
  if (x < GAP) {
    x = GAP
  }

  if (y + menuHeight > vh - GAP) {
    y = Math.max(GAP, mouseY - menuHeight)
  }
  if (y < GAP) {
    y = GAP
  }

  return { x, y }
}

export function adjustSubMenuPosition(
  parentRect: DOMRect,
  subMenuWidth: number,
  subMenuHeight: number,
): { xOffset: number; yOffset: number; xViewport: number; yViewport: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight

  const defaultX = parentRect.right + 4
  const defaultY = parentRect.top

  let x = defaultX
  let y = defaultY

  if (x + subMenuWidth > vw - GAP) {
    x = parentRect.left - subMenuWidth - 4
    if (x < GAP) {
      x = GAP
    }
  }

  if (y + subMenuHeight > vh - GAP) {
    y = Math.max(GAP, vh - subMenuHeight - GAP)
  }

  return { xOffset: x - parentRect.left, yOffset: y - parentRect.top, xViewport: x, yViewport: y }
}
