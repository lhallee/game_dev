import type { BufferGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { weapons } from '../src/weapons/index.ts'
import { fingerprint, inspect } from './check.ts'

const all = weapons.types.flatMap((type) => weapons.styles(type).map((style) => [type, style] as const))

/** How far a model reaches across at one height: from and to on X, then on Z. Null where there is none of it. */
function across(g: BufferGeometry, y: number): [number, number, number, number] | null {
  const p = g.getAttribute('position')
  const index = g.getIndex()
  const out: [number, number, number, number] = [9, -9, 9, -9]
  const n = index ? index.count : p.count
  const at = (i: number) => (index ? index.getX(i) : i)
  for (let i = 0; i < n; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = at(i + k)
      const b = at(i + ((k + 1) % 3))
      const [ya, yb] = [p.getY(a), p.getY(b)]
      if (ya < y === yb < y) continue
      const t = (y - ya) / (yb - ya)
      const x = p.getX(a) + (p.getX(b) - p.getX(a)) * t
      const z = p.getZ(a) + (p.getZ(b) - p.getZ(a)) * t
      out[0] = Math.min(out[0], x)
      out[1] = Math.max(out[1], x)
      out[2] = Math.min(out[2], z)
      out[3] = Math.max(out[3], z)
    }
  return out[0] > out[1] ? null : out
}

describe('scabbards', () => {
  const sheathed = all.filter(([type, style]) => weapons.sheath({ type, style, seed: 2 }))

  it.each(sheathed)('hold every bit of a %s %s', (type, style) => {
    for (const o of [
      { type, style, seed: 2 },
      { type, style, seed: 5, length: 0.8 },
    ]) {
      const blade = weapons.make(o).geometry
      const case_ = weapons.sheath(o)?.geometry as BufferGeometry
      expect(inspect(weapons.sheath(o) as never).broken).toBe(0)
      blade.computeBoundingBox()
      case_.computeBoundingBox()
      const [mouth, end] = [case_.boundingBox?.min.y ?? 0, case_.boundingBox?.max.y ?? 0]
      expect(end).toBeGreaterThan(blade.boundingBox?.max.y ?? 0)
      // From a finger below the mouth, where the guard ends, to the very tip.
      for (let i = 0; i < 24; i++) {
        const y = mouth + 0.03 + ((end - mouth - 0.03) * i) / 24
        const b = across(blade, y)
        const c = across(case_, y)
        if (!b) continue
        expect(c, `at ${y.toFixed(2)}`).not.toBeNull()
        if (!c) continue
        for (const k of [0, 2]) expect(c[k], `side ${k} at ${y.toFixed(2)}`).toBeLessThan(b[k] + 0.0005)
        for (const k of [1, 3]) expect(c[k], `side ${k} at ${y.toFixed(2)}`).toBeGreaterThan(b[k] - 0.0005)
      }
    }
  })

  it('are only made for blades that fit in one', () => {
    expect(sheathed.length).toBeGreaterThan(10)
    for (const type of ['greatsword', 'axe', 'hammer', 'spear', 'staff', 'bow', 'shield']) expect(weapons.sheath({ type }), type).toBeNull()
  })
})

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
