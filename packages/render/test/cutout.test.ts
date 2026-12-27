import { describe, expect, it } from 'vitest'
import { Cutout, outlineAt, ridgeLine } from '../src/cutout.ts'

describe('ridgeLine', () => {
  const o = ridgeLine({ width: 100, height: 20, seed: 4, peaks: 6, roughness: 0.7 })
  it('fits the size asked for', () => {
    expect(Math.max(...o.y)).toBeCloseTo(20, 1)
    expect(Math.min(...o.y)).toBeGreaterThanOrEqual(0)
  })
  it('is the same for the same seed and different for another', () => {
    expect(ridgeLine({ width: 100, height: 20, seed: 4, peaks: 6, roughness: 0.7 }).y).toEqual(o.y)
    expect(ridgeLine({ width: 100, height: 20, seed: 5, peaks: 6, roughness: 0.7 }).y).not.toEqual(o.y)
  })
  it('gives heights between its points, and holds the ends', () => {
    const step = 100 / (o.y.length - 1)
    const x = -50 + step * 10.5
    expect(outlineAt(o, x)).toBeCloseTo((o.y[10] + o.y[11]) / 2, 3)
    expect(outlineAt(o, -500)).toBeCloseTo(o.y[0], 5)
    expect(outlineAt(o, 500)).toBeCloseTo(o.y.at(-1) as number, 5)
  })
})

describe('Cutout', () => {
  it('fills the ground under a ridge, exactly', () => {
    const c = new Cutout()
    const o = ridgeLine({ width: 10, height: 2, seed: 1, points: 80 })
    c.ridge(o, -1)
    const g = c.build()
    const p = g.attributes.position
    const index = g.index as NonNullable<typeof g.index>
    let area = 0
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, d] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      const twice = (p.getX(b) - p.getX(a)) * (p.getY(d) - p.getY(a)) - (p.getX(d) - p.getX(a)) * (p.getY(b) - p.getY(a))
      // Every triangle faces the viewer.
      expect(twice).toBeGreaterThanOrEqual(-1e-6)
      area += twice / 2
    }
    let expected = 0
    for (let i = 1; i < o.y.length; i++) expected += (10 / (o.y.length - 1)) * ((o.y[i] + o.y[i - 1]) / 2 + 1)
    expect(area).toBeCloseTo(expected, 3)
  })

  it('writes one set of attributes per point, with no broken numbers', () => {
    const c = new Cutout()
    c.point(0, 0)
    c.point(1, 0, { bend: 1, rise: 0 })
    c.point(0, 1, { sway: 0.4 })
    c.triangle(0, 1, 2)
    const g = c.build()
    for (const name of ['position', 'normal', 'edge', 'facet', 'motion']) {
      expect(g.attributes[name].count).toBe(3)
      expect([...g.attributes[name].array].every(Number.isFinite)).toBe(true)
    }
    const n = g.attributes.normal
    expect(Math.hypot(n.getX(1), n.getY(1), n.getZ(1))).toBeCloseTo(1, 5)
  })
})
