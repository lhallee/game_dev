import { hypot } from '@gf/core'
export interface TouchButton {
  /** Input action to hold while the button is held. */
  action: string
  icon: string
}

/** Which buttons a phone shows, and where. Change `ui.touch` when the controls change, such as while driving. */
export interface TouchLayout {
  /** The large one under the right thumb. */
  main: TouchButton
  /** Around it, from the bottom edge up. */
  near: TouchButton[]
  /** A wider arc, ahead of the abilities on the HUD, which follow by themselves. */
  far: TouchButton[]
  /** Above the arcs, by the right edge. */
  side: TouchButton[]
  /** The top corner. */
  top: TouchButton[]
}

export const defaultTouchLayout: TouchLayout = {
  main: { action: 'attack', icon: 'attack' },
  near: [
    { action: 'jump', icon: 'jump' },
    { action: 'dodge', icon: 'dodge' },
    { action: 'guard', icon: 'guard' },
    { action: 'heavy', icon: 'heavy' },
  ],
  far: [{ action: 'slide', icon: 'slide' }],
  side: [{ action: 'lockOn', icon: 'mark' }],
  top: [
    { action: 'map', icon: 'map' },
    { action: 'inventory', icon: 'bag' },
    { action: 'pause', icon: 'pause' },
  ],
}

/** Even angles in degrees for a row of buttons on an arc. 0 points to the middle of the screen, 90 points up. */
export function fan(count: number, from: number, to: number): number[] {
  if (count <= 1) return count === 1 ? [(from + to) / 2] : []
  return Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1))
}

/** Turn a thumb's offset from where it landed into a stick push. +y is forward. `far` is how many radii out it is. */
export function stickPush(dx: number, dy: number, radius: number): { x: number; y: number; far: number } {
  const len = hypot(dx, dy)
  const far = radius > 0 ? len / radius : 0
  // A little slack in the middle, so a resting thumb doesn't creep.
  if (far < 0.12) return { x: 0, y: 0, far }
  const k = Math.min(1, (far - 0.12) / 0.75) / len
  return { x: dx * k, y: -dy * k, far }
}
