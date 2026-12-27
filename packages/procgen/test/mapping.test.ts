import { ORIGIN_TILE } from '@gf/render'
import { describe, expect, it } from 'vitest'
import { surfaceNames, surfaceSize } from '../src/surfaces/define.ts'
import '../src/surfaces/recipes/index.ts'
import { shuffleRepeat, worldNoise, worldRepeat } from '../src/surfaces/mapping.ts'
import { CLOTH_WAVE } from '../src/surfaces/model.ts'

const scales = [0.3, 0.5, 0.8, 1, 1.25, 1.5, 2, 3, 7]
const sizes = [...new Set(surfaceNames().map(surfaceSize))]

/** How far a pattern slides, in repeats, when the render origin moves by one tile. */
const slide = (repeat: number) => {
  const laps = ORIGIN_TILE / repeat
  return Math.abs(laps - Math.round(laps))
}

describe('patterns laid over the world', () => {
  it('stay put when the render origin moves', () => {
    for (const size of sizes)
      for (const scale of scales) {
        expect(slide(worldRepeat(size * scale)), `texture of ${size} m at scale ${scale}`).toBeLessThan(1e-9)
        expect(slide(shuffleRepeat(size * scale)), `reshuffle of ${size} m at scale ${scale}`).toBe(0)
      }
    for (const [name, repeat] of Object.entries(worldNoise)) expect(slide(repeat), name).toBe(0)
    expect(slide((2 * Math.PI) / CLOTH_WAVE), 'cloth').toBeLessThan(1e-9)
  })

  it('keep the size that was asked for', () => {
    for (const size of sizes) {
      expect(worldRepeat(size)).toBe(size)
      for (const scale of scales) expect(worldRepeat(size * scale) / (size * scale)).toBeCloseTo(1, 1.7)
    }
  })

  it('reshuffle over regions several repeats wide', () => {
    for (const size of sizes)
      for (const scale of scales) {
        const wide = shuffleRepeat(size * scale) / (size * scale)
        expect(wide).toBeGreaterThan(4)
        expect(wide).toBeLessThan(9)
      }
  })
})
