import { describe, expect, it } from 'vitest'
import { VERTS } from '../src/terrain/grid.ts'
import { LandNode } from '../src/terrain/quadtree.ts'
import type { ShapedTile } from '../src/terrain/shape.ts'
import { WaterSight } from '../src/water/in-sight.ts'

/** A lake at 10 m that lies 400 m ahead, on ground that a formula gives. */
function lake(ground: (x: number, z: number) => number) {
  const n = new LandNode(3, 0, -3, 256, null)
  const heights = new Float32Array(VERTS * VERTS)
  const cell = n.size / (VERTS - 1)
  for (let i = 0; i < heights.length; i++) heights[i] = ground(n.x + (i % VERTS) * cell, n.z + Math.floor(i / VERTS) * cell)
  n.data = { heights, water: new Float32Array(heights.length).fill(10), waterLevel: 10 } as ShapedTile
  let asked = 0
  const sight = new WaterSight((x, z) => {
    asked++
    return ground(x, z)
  })
  const look = (x: number, y: number, z: number, frames = 1) => {
    let open = false
    for (let i = 0; i < frames; i++) {
      sight.tick()
      open = sight.open(n, { x, y, z })
    }
    return open
  }
  return { n, sight, look, asked: () => asked }
}
/** Flat land with a basin in it, and a ridge of some height between the basin and the player. */
const land = (ridge: number) => (_x: number, z: number) => (z < -500 ? 6 : 12 + ridge * Math.max(0, 1 - Math.abs(z + 200) / 60))

describe('water in sight', () => {
  it('shows across open land, and hides behind a ridge until the player climbs above it', () => {
    expect(lake(land(0)).look(100, 14, 0)).toBe(true)
    const behind = lake(land(40))
    expect(behind.look(100, 14, 0)).toBe(false)
    expect(behind.look(100, 90, 0, 9)).toBe(true)
  })

  it('counts as shown until there was time to look', () => {
    const { n, sight } = lake(land(40))
    const others = Array.from({ length: 5 }, () => Object.assign(new LandNode(3, 0, -3, 256, null), { data: n.data }))
    const eye = { x: 100, y: 14, z: 0 }
    sight.tick()
    expect(others.map((o) => sight.open(o, eye))).toEqual([false, false, false, true, true])
    sight.tick()
    expect(others.map((o) => sight.open(o, eye))).toEqual([false, false, false, false, false])
  })

  it('looks at a tile only now and then', () => {
    const l = lake(land(0))
    l.look(100, 14, 0)
    const once = l.asked()
    expect(once).toBeLessThanOrEqual(12 * 19)
    l.look(100, 14, 0, 28)
    expect(l.asked()).toBe(once)
  })

  it('knows land without water', () => {
    const l = lake(land(0))
    ;(l.n.data as ShapedTile).water = null
    expect(l.look(100, 14, 0)).toBe(false)
  })
})
