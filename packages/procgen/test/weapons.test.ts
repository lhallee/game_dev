import { describe, expect, it } from 'vitest'
import { weapons } from '../src/weapons/index.ts'
import { fingerprint, inspect } from './check.ts'

const all = weapons.types.flatMap((type) => weapons.styles(type).map((style) => [type, style] as const))

describe('weapons', () => {
  it.each(all)('%s %s is sound', (type, style) => {
    const w = weapons.make({ type, style, seed: 2 })
    const f = inspect(w)
    expect(f.broken).toBe(0)
    expect(f.stretched).toBeLessThan(0.1)
    expect(f.flipped).toBeLessThan(0.015)
    expect(f.triangles[0]).toBeLessThan(16_000)
    // The hand holds the origin, and trails run along the part that hurts.
    for (let k = 0; k < 3; k++) {
      expect(f.min[k]).toBeLessThan(0.05)
      expect(f.max[k]).toBeGreaterThan(-0.05)
      for (const p of [w.base, w.tip]) {
        expect(p[k]).toBeGreaterThan(f.min[k] - 0.05)
        expect(p[k]).toBeLessThan(f.max[k] + 0.05)
      }
    }
    expect(Math.hypot(w.tip[0] - w.base[0], w.tip[1] - w.base[1], w.tip[2] - w.base[2])).toBeGreaterThan(0.04)
    if (w.hands === 2 && type !== 'bow') expect(w.grip2).not.toBeNull()
  })

  it('are as long as asked', () => {
    for (const [type, length] of [
      ['sword', 0.9],
      ['spear', 2.4],
      ['staff', 1.9],
      ['greatsword', 1.8],
      ['hammer', 1.45],
    ] as const) {
      const f = inspect(weapons.make({ type, length, seed: 1 }))
      expect((f.max[1] - f.min[1]) / length, type).toBeCloseTo(1, 0.8)
    }
  })

  it('answer to the names that combat uses', () => {
    for (const type of ['longsword', 'sabre', 'greatsword', 'hammer', 'spear', 'staff', 'bow', 'dagger', 'shield', 'halberd'])
      expect(inspect(weapons.make({ type, seed: 1 })).broken, type).toBe(0)
  })

  it('look the same for the same seed, and different for another', () => {
    for (const type of ['sword', 'axe', 'staff', 'shield']) {
      const [a, b, c] = [7, 7, 8].map((seed) => fingerprint(weapons.make({ type, seed })))
      expect(b, type).toBe(a)
      expect(c, type).not.toBe(a)
    }
  })
})
