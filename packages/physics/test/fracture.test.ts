import { Rng } from '@gf/core'
import { describe, expect, it } from 'vitest'
import {
  boundsOf,
  boxSolid,
  type Cell,
  type ConvexSolid,
  clip,
  type FracturePattern,
  faceArea,
  fracture,
  hullSolid,
  INNER,
  measure,
  moveSolid,
  OUTER,
  slice,
  solidOf,
  solidPoints,
  voronoi,
} from '../src/fracture.ts'

const patterns: FracturePattern[] = ['blocks', 'shards', 'radial', 'grain', 'plates', 'crumbs']

/** Every edge must be walked once in each direction, by two faces, with identical corners. */
function openEdges(s: ConvexSolid): number {
  const edges = new Map<string, number>()
  const key = (l: number[], i: number) => `${l[i]},${l[i + 1]},${l[i + 2]}`
  for (const { loop: l } of s.faces)
    for (let i = 0; i < l.length; i += 3) {
      const a = key(l, i)
      const b = key(l, (i + 3) % l.length)
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1)
    }
  let open = 0
  for (const [k, n] of edges) {
    const [a, b] = k.split('|')
    if (edges.get(`${b}|${a}`) !== n) open++
  }
  return open
}

function convexError(s: ConvexSolid): number {
  let worst = 0
  for (const f of s.faces)
    for (const { loop: l } of s.faces)
      for (let i = 0; i < l.length; i += 3) worst = Math.max(worst, l[i] * f.nx + l[i + 1] * f.ny + l[i + 2] * f.nz - f.d)
  return worst
}

const total = (cells: Cell[]) => cells.reduce((v, c) => v + measure(c.solid).volume, 0)

describe('solids', () => {
  it('measures a box', () => {
    const m = measure(moveSolid(boxSolid(1, 2, 0.5), 3, -1, 2))
    expect(m.volume).toBeCloseTo(8, 9)
    expect([m.x, m.y, m.z].map((v) => +v.toFixed(6))).toEqual([3, -1, 2])
    expect(m.radius).toBeCloseTo(Math.hypot(1, 2, 0.5), 9)
  })
  it('builds hulls with flat faces merged', () => {
    const pts = solidPoints(boxSolid(1, 1, 1))
    const h = hullSolid([...pts, 0, 0, 0, 0.5, 1, 0.2])
    expect(h.faces.length).toBe(6)
    expect(measure(h).volume).toBeCloseTo(8, 6)
  })
  it('turns round shapes into solids of about the right size', () => {
    expect(measure(solidOf({ kind: 'cylinder', halfHeight: 1, radius: 0.5 })).volume).toBeGreaterThan(Math.PI * 0.25 * 2 * 0.93)
    expect(measure(solidOf({ kind: 'sphere', radius: 1 })).volume).toBeGreaterThan((4 / 3) * Math.PI * 0.8)
  })
})

describe('cutting', () => {
  it('splits exactly and leaves both halves closed', () => {
    const [a, b] = slice(boxSolid(1, 1, 1), 0.6, 0.8, 0, 0.1)
    expect(measure(a!).volume + measure(b!).volume).toBeCloseTo(8, 10)
    expect(openEdges(a!)).toBe(0)
    expect(openEdges(b!)).toBe(0)
    expect(a!.faces.filter((f) => f.tag === INNER).length).toBe(1)
  })
  it('handles planes that only touch', () => {
    const s = boxSolid(1, 1, 1)
    expect(clip(s, 1, 0, 0, 1, INNER)).toBe(s)
    expect(clip(s, 1, 0, 0, -1, INNER)).toBeNull()
  })
  it('survives a thousand random cuts through the same solid', () => {
    const rng = new Rng(4)
    for (let k = 0; k < 40; k++) {
      let s: ConvexSolid | null = boxSolid(1, 0.4, 0.7)
      let lost = 0
      for (let i = 0; i < 25 && s; i++) {
        const u = rng.range(-1, 1)
        const a = rng.range(0, 7)
        const r = Math.sqrt(1 - u * u)
        const n = [Math.cos(a) * r, u, Math.sin(a) * r] as const
        const d = rng.range(0, 0.5)
        const cut: ConvexSolid | null = clip(s, -n[0], -n[1], -n[2], -d, INNER)
        if (cut) lost += measure(cut).volume
        s = clip(s, ...n, d, INNER)
      }
      expect((s ? measure(s).volume : 0) + lost).toBeCloseTo(8 * 0.28, 8)
      if (s) expect(openEdges(s)).toBe(0)
    }
  })
})

describe('fracture', () => {
  const solids: [string, ConvexSolid][] = [
    ['block', boxSolid(0.4, 0.25, 0.3)],
    ['beam', boxSolid(0.1, 1.8, 0.1)],
    ['pane', boxSolid(0.6, 0.9, 0.01)],
    ['boulder', solidOf({ kind: 'sphere', radius: 0.8 })],
  ]
  for (const [name, solid] of solids)
    for (const pattern of patterns)
      it(`fills a ${name} exactly with ${pattern}`, () => {
        const cells = fracture(solid, { pattern, count: 14, seed: 9 })
        const whole = measure(solid).volume
        expect(cells.length).toBeGreaterThan(3)
        expect(Math.abs(total(cells) / whole - 1)).toBeLessThan(1e-6)
        for (const c of cells) {
          expect(openEdges(c.solid)).toBe(0)
          expect(convexError(c.solid)).toBeLessThan(1e-6)
        }
      })

  it('agrees on contacts from both sides', () => {
    const cells = fracture(boxSolid(1, 1, 1), { pattern: 'blocks', count: 40, seed: 3 })
    let pairs = 0
    cells.forEach((c, i) => {
      for (const n of c.neighbors) {
        const back = cells[n.cell].neighbors.find((m) => m.cell === i)
        expect(back?.area).toBeCloseTo(n.area, 6)
        pairs++
      }
    })
    expect(pairs).toBeGreaterThan(cells.length * 4)
  })
  it('keeps the original surface area on the outside', () => {
    const solid = boxSolid(0.5, 0.3, 0.2)
    const outside = (s: ConvexSolid) => s.faces.reduce((a, f) => a + (f.tag === OUTER ? faceArea(f) : 0), 0)
    const cells = fracture(solid, { pattern: 'shards', count: 12, seed: 5 })
    expect(cells.reduce((a, c) => a + outside(c.solid), 0)).toBeCloseTo(outside(solid), 6)
  })
  it('gives the same pieces for the same seed, and others for another', () => {
    const f = (seed: number) => fracture(boxSolid(1, 1, 1), { pattern: 'blocks', count: 10, seed }).map((c) => measure(c.solid).volume)
    expect(f(1)).toEqual(f(1))
    expect(f(1)).not.toEqual(f(2))
  })
  it('makes big, medium, and small pieces rather than gravel', () => {
    const v = fracture(boxSolid(1, 1, 1), { pattern: 'blocks', count: 16, seed: 8 })
      .map((c) => measure(c.solid).volume)
      .sort((a, b) => b - a)
    expect(v[0] / v[v.length - 1]).toBeGreaterThan(12)
    expect(v[0]).toBeGreaterThan(8 * 0.15)
  })
  it('breaks finest where it was hit', () => {
    const cells = fracture(boxSolid(1, 1, 1), { pattern: 'blocks', count: 24, seed: 2, at: { x: 1, y: 1, z: 1 } }).map((c) =>
      measure(c.solid),
    )
    const d = (m: { x: number; y: number; z: number }) => Math.hypot(m.x - 1, m.y - 1, m.z - 1)
    const avg = (l: { volume: number }[]) => l.reduce((a, c) => a + c.volume, 0) / l.length
    const near = cells.filter((m) => d(m) < 1)
    const far = cells.filter((m) => d(m) > 1.7)
    expect(near.length).toBeGreaterThan(3)
    expect(avg(far)).toBeGreaterThan(avg(near) * 3)
  })
  it('splits wood along the grain', () => {
    const cells = fracture(boxSolid(0.1, 1.5, 0.1), { pattern: 'grain', count: 10, seed: 6 })
    const long = cells.map((c) => {
      const { min, max } = boundsOf(c.solid)
      return (max[1] - min[1]) / Math.max(max[0] - min[0], max[2] - min[2])
    })
    expect(long.sort((a, b) => a - b)[Math.floor(long.length / 2)]).toBeGreaterThan(3)
  })
  it('breaks pieces again', () => {
    const [first] = fracture(boxSolid(1, 1, 1), { pattern: 'blocks', count: 4, seed: 1 })
    const again = fracture(first.solid, { pattern: 'crumbs', count: 9, seed: 2 })
    expect(total(again)).toBeCloseTo(measure(first.solid).volume, 8)
    expect(again.some((c) => c.solid.faces.some((f) => f.tag === OUTER))).toBe(true)
  })
  it('is quick enough to do on impact', () => {
    const t0 = process.cpuUsage()
    for (let i = 0; i < 100; i++) fracture(boxSolid(0.4, 0.25, 0.3), { pattern: 'blocks', count: 8, seed: i })
    const { user, system } = process.cpuUsage(t0)
    // Takes 0.1 to 0.5 ms. The limit leaves room for a busy machine.
    expect((user + system) / 1000 / 100).toBeLessThan(6)
  })
  it('copes with sites in the same place', () => {
    const cells = voronoi(boxSolid(1, 1, 1), [0.2, 0, 0, 0.2, 0, 0, -0.5, 0, 0])
    expect(cells.length).toBe(2)
    expect(total(cells)).toBeCloseTo(8, 9)
  })
})
