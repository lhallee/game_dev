import type { Game } from '@gf/core'
import { vi } from 'vitest'
import type { VfxService } from '../src/index.ts'

const FPS = 60

/**
 * The most often that light swung up and back down, by a tenth of its peak or
 * more, within any one second. Swings below `faint` don't count. More than
 * three can set off a seizure.
 */
export function flashes(light: number[], faint: number): number {
  const least = Math.max(faint, Math.max(...light) * 0.1)
  const turns: number[] = []
  let [low, high, rising] = [light[0], light[0], true]
  light.forEach((l, i) => {
    if (rising) {
      if (l > high) high = l
      else if (l < high - least) {
        turns.push(i)
        rising = false
        low = l
      }
    } else if (l < low) low = l
    else if (l > low + least) {
      rising = true
      high = l
    }
  })
  return Math.max(0, ...turns.map((t) => turns.filter((u) => u >= t && u < t + FPS).length))
}

interface Pools {
  lights: { request(...a: unknown[]): void }
  strips: { rib(...a: unknown[]): void }
}
export interface Flashes {
  lamps: number
  /** Bolts and ribbons. */
  bolts: number
  sky: number
  /** How often any one bolt took a new path. */
  jumps: number
}

/** Run a game for a while and count how often its light flashed, at worst, in any one second. */
export function watchLight(game: Game, vfx: VfxService, seconds: number): Flashes {
  const { environment } = game.service('render')
  const { gpu } = vfx as unknown as { gpu: Pools }
  let now = { lamps: 0, bolts: 0 }
  let along = 0
  const spies = [
    vi.spyOn(gpu.lights, 'request').mockImplementation((...a) => void (now.lamps += a[5] as number)),
    vi.spyOn(gpu.strips, 'rib').mockImplementation((...a) => {
      const [x0, y0, z0, x1, y1, z1, u, erode, glow] = a as number[]
      // `u` is the way along the ribbon, so this is its area.
      now.bolts += Math.hypot(x1 - x0, y1 - y0, z1 - z0) * Math.max(0, u - along) * glow * (1 - erode)
      along = u
    }),
  ]
  const light = { lamps: [0], bolts: [0], sky: [1] }
  const paths = new Map<unknown, unknown>()
  let jumps = 0
  for (let i = 0; i < seconds * FPS; i++) {
    now = { lamps: 0, bolts: 0 }
    game.tick(1 / FPS)
    light.lamps.push(now.lamps)
    light.bolts.push(now.bolts)
    light.sky.push(2 ** environment.exposureBias * environment.skyTint.g)
    for (const fx of vfx.active)
      for (const s of (fx as unknown as { shapes: { kind: { name: string }; state?: { lines?: unknown } }[] }).shapes) {
        if (s.kind.name !== 'bolt' || !s.state) continue
        if (paths.has(s) && paths.get(s) !== s.state.lines) jumps++
        paths.set(s, s.state.lines)
      }
  }
  for (const s of spies) s.mockRestore()
  return { lamps: flashes(light.lamps, 0.05), bolts: flashes(light.bolts, 0.05), sky: flashes(light.sky, 0.1), jumps: jumps / seconds }
}
export const strobes = (f: Flashes): boolean => f.lamps > 3 || f.bolts > 3 || f.sky > 3 || f.jumps > 3
