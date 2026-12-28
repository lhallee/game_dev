import { describe, expect, it } from 'vitest'
import { hasSurface } from '../src/surfaces/define.ts'
import '../src/surfaces/recipes/index.ts'
import { buildings, defineBuildingStyle } from '../src/buildings/index.ts'
import { block, cells, type Run } from '../src/buildings/walls.ts'
import { faceTriangles } from '../src/geo/poly.ts'
import { cross3, dot3, len3, sub, type V3 } from '../src/geo/shapes.ts'
import { fingerprint, inspect, loosePieces } from './check.ts'

describe('buildings', () => {
  it.each(buildings.styles)('%s is sound', (style) => {
    const b = buildings.make({ style, seed: 2 })
    const f = inspect(b)
    expect(f.broken).toBe(0)
    expect(f.stretched).toBeLessThan(0.1)
    expect(f.flipped).toBeLessThan(0.015)
    expect(b.surfaces.filter((s) => !hasSurface(s))).toEqual([])
    // It can be taken apart piece by piece, and stands until it is.
    expect(b.plan?.pieces.length).toBeGreaterThan(20)
    expect(b.plan?.pieces.some((p) => p.anchored)).toBe(true)
    expect(loosePieces(b)).toBe(0)
    expect(b.colliders.length).toBeGreaterThan(0)
    // Foundations reach into the ground, and nothing hovers over it.
    expect(f.min[1]).toBeLessThanOrEqual(0.02)
    expect(f.min[1]).toBeGreaterThan(-1)
    // Far away it costs little.
    expect(f.triangles[0]).toBeLessThan(260_000)
    expect(f.triangles[1]).toBeLessThan(30_000)
    expect(f.triangles[f.triangles.length - 1]).toBeLessThan(15_000)
  })

  // Old walls are bent, which moves corners and leaves edges straight. Where a corner
  // touched the middle of an edge, the wall would open up and show the dark inside.
  it('have panels that share every corner', () => {
    const run: Run = {
      length: 6.4,
      height: 2.7,
      openings: [
        { x: -1.5, y: 0.95, w: 0.9, h: 1.2, style: { kind: 'window', size: [0.9, 1.2] }, key: 'a' },
        { x: 1.3, y: 0, w: 1.1, h: 2.2, style: { kind: 'door', size: [1.1, 2.2], top: 'round' }, key: 'b' },
      ],
      bays: [-3.2, -1, 1, 3.2],
      floor: 0,
      corners: true,
      above: true,
      lip: true,
    }
    const fronts = cells(run, 1.35, 1.05).map((c) => {
      const p = block(run, c, -0.2, 0)
      return p ? p.faces[4].map((i) => p.verts[i]) : []
    })
    let missing = 0
    let crowded = 0
    for (const loop of fronts)
      loop.forEach((a, i) => {
        const b = loop[(i + 1) % loop.length]
        const long = len3(sub(b, a))
        for (const p of fronts.flat()) {
          const t = dot3(sub(p, a), sub(b, a)) / long
          if (t > 1e-3 && t < long - 1e-3 && len3(cross3(sub(p, a), sub(b, a))) / long < 1e-6) missing++
        }
        if (loop.length > 4) crowded++
      })
    expect(crowded).toBeGreaterThan(10)
    expect(missing).toBe(0)
  })

  it('cover a panel without flat triangles', () => {
    // Two corners along the left side and one along the right.
    const verts: V3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1.1, 0],
      [1, 2, 0],
      [0, 2, 0],
      [0, 1.4, 0],
      [0, 0.6, 0],
    ]
    const t = faceTriangles(
      verts,
      verts.map((_, i) => i),
    )
    const areas = Array.from({ length: t.length / 3 }, (_, k) => {
      const [a, b, c] = [0, 1, 2].map((j) => verts[t[k * 3 + j]])
      return cross3(sub(b, a), sub(c, a))[2] / 2
    })
    expect(areas).toHaveLength(5)
    expect(Math.min(...areas)).toBeGreaterThan(0.1)
    expect(areas.reduce((s, v) => s + v, 0)).toBeCloseTo(2, 9)
  })

  it('look the same for the same seed, and different for another', () => {
    const [a, b, c] = [3, 3, 4].map((seed) => fingerprint(buildings.make({ style: 'bark-lodge', seed })))
    expect(b).toBe(a)
    expect(c).not.toBe(a)
  })

  it('take their size and changes from the caller', () => {
    const b = buildings.make({ style: 'cottage', seed: 1, width: 7.5, depth: 5, floors: 1, with: { chimney: undefined } })
    // Eaves and steps stand out past the walls.
    for (const [size, asked] of [
      [b.width, 7.5],
      [b.depth, 5],
    ]) {
      expect(size).toBeGreaterThan(asked)
      expect(size).toBeLessThan(asked + 2.2)
    }
    expect(b.chimneys.length).toBe(0)
    expect(b.doors.length).toBeGreaterThan(0)
    expect(b.windows.length).toBeGreaterThan(0)
  })

  it('can be a style of the game’s own', () => {
    defineBuildingStyle({
      name: 'test-boathouse',
      about: 'A shed over the water.',
      tags: ['water', 'work'],
      width: [4, 5],
      depth: [6, 8],
      base: { kind: 'posts', height: 0.8, surface: 'wood-weathered' },
      walls: { kind: 'upright', surface: 'planks', thick: 0.12 },
      bays: { width: 1.4, front: ['g'], back: ['.'], sides: ['.w.'] },
      openings: { g: { kind: 'door', size: [2.6, 2.4], fill: 'none' }, w: { kind: 'window', size: [0.7, 0.8] } },
      roof: { kind: 'gable', cover: 'shingles', pitch: [40, 45] },
    })
    const b = buildings.make({ style: 'test-boathouse', seed: 1 })
    expect(inspect(b).broken).toBe(0)
    expect(loosePieces(b)).toBe(0)
  })
})
