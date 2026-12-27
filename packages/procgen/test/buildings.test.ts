import { describe, expect, it } from 'vitest'
import { hasSurface } from '../src/surfaces/define.ts'
import '../src/surfaces/recipes/index.ts'
import { buildings, defineBuildingStyle } from '../src/buildings/index.ts'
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
