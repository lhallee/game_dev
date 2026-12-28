import { hypot } from '@gf/core'
export interface Sticks {
  /** +x right, +y down, like the screen. */
  left: { x: number; y: number }
  right: { x: number; y: number }
  /** Right trigger minus left trigger, for zooming. */
  zoom: number
}
const still: Sticks = { left: { x: 0, y: 0 }, right: { x: 0, y: 0 }, zoom: 0 }

const shaped = (x: number, y: number, deadzone: number) => {
  const len = hypot(x, y)
  if (len <= deadzone) return { x: 0, y: 0 }
  // Squaring makes small pushes precise and full pushes fast.
  const k = Math.min(1, (len - deadzone) / (1 - deadzone)) ** 2 / len
  return { x: x * k, y: y * k }
}

/**
 * Raw sticks for menus. The input service reports no movement while a menu is
 * open, which is right for the game but not for panning a map.
 */
export function readSticks(deadzone = 0.18): Sticks {
  for (const p of globalThis.navigator?.getGamepads?.() ?? []) {
    if (!p?.connected) continue
    return {
      left: shaped(p.axes[0] ?? 0, p.axes[1] ?? 0, deadzone),
      right: shaped(p.axes[2] ?? 0, p.axes[3] ?? 0, deadzone),
      zoom: (p.buttons[7]?.value ?? 0) - (p.buttons[6]?.value ?? 0),
    }
  }
  return still
}
