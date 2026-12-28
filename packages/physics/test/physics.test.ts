import { at, Game, MemoryStorage, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { beforeEach, describe, expect, it } from 'vitest'
import { Body, Layer, type PhysicsService, physicsModule } from '../src/index.ts'

let game: Game
let p: PhysicsService
const down = new Vector3(0, -1, 0)

beforeEach(async () => {
  game = new Game({ id: 't', storage: new MemoryStorage() })
  await game.use(physicsModule())
  p = game.service('physics')
})

/** A slope that rises along +X and ripples along Z, so swapped axes can't pass. */
const height = (x: number, z: number) => x * 0.2 + Math.sin(z * 0.3) * 0.8
function terrain(cx: number, cz: number) {
  const cells = 32
  const size = 64
  const heights = new Float32Array((cells + 1) ** 2)
  for (let j = 0; j <= cells; j++)
    for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = height((i / cells - 0.5) * size, (j / cells - 0.5) * size)
  return p.addStatic({ kind: 'heightfield', cells, size, heights }, new Vector3(cx, 0, cz), null, {
    layer: Layer.terrain,
    surface: 'grass',
  })
}

describe('queries', () => {
  it('can be asked in the middle of one another', () => {
    for (let i = 0; i < 4; i++) p.addStatic({ kind: 'box', half: [1, 0.5, 1] }, new Vector3(0, i * 2, 0))
    const drops: number[] = []
    // Every candidate asks what lies below it, which uses the same few vectors inside Rapier.
    const top = p.raycast(new Vector3(0, 20, 0), down, 40, {
      accept: (_e, c) => {
        const { x, y, z } = c.translation()
        const below = p.raycast(new Vector3(x, y - 0.6, z), down, 40)
        drops.push(y - (below?.point.y ?? 0))
        return y < 5
      },
    })
    expect(top?.point.y).toBeCloseTo(4.5)
    expect(top?.normal.toArray()).toEqual([0, 1, 0])
    expect(drops.length).toBeGreaterThan(1)
    for (const d of drops) expect(d).toBeCloseTo(1.5)
  })
  it('reads heightfields with the documented axes', () => {
    terrain(0, 0)
    for (const [x, z] of [
      [4, 6],
      [-12, 10],
      [20, -20],
    ]) {
      const h = p.raycast(new Vector3(x, 50, z), down, 100)
      expect(h?.point.y).toBeCloseTo(height(x, z), 1)
      expect(h?.layer).toBe(Layer.terrain)
      expect(h?.surface).toBe('grass')
      expect(h?.normal.y).toBeGreaterThan(0.8)
    }
  })
  it('sees colliders added this instant, and forgets removed ones', () => {
    const s = p.addStatic({ kind: 'box', half: [1, 1, 1] }, new Vector3(0, 0, 0))
    expect(p.raycast(new Vector3(0, 5, 0), down, 10)?.distance).toBeCloseTo(4, 3)
    s.remove()
    s.remove()
    expect(p.raycast(new Vector3(0, 5, 0), down, 10)).toBeNull()
  })
  it('makes do with what the last step knew when told to', () => {
    const wall = (x: number) => p.addStatic({ kind: 'box', half: [1, 1, 1] }, new Vector3(x, 0, 0))
    const open = (x: number, stale: boolean) => p.clear(new Vector3(x, 5, 0), new Vector3(x, -5, 0), { stale })
    const old = wall(0)
    game.advance(0.1)
    wall(10)
    expect(open(0, true)).toBe(false)
    // This one went up after the last step, so only a proper look finds it.
    expect(open(10, true)).toBe(true)
    expect(open(10, false)).toBe(false)
    old.remove()
    expect(open(0, true)).toBe(true)
  })
  it('never loses ground that was already there when more is added or removed', () => {
    for (let i = 0; i < 4; i++) game.world.spawn(at(i * 9, 4, 3), Body({ type: 'dynamic', shape: { kind: 'sphere', radius: 0.4 } }))
    const tile = (n: number) => ({ n, h: p.addStatic({ kind: 'box', half: [16, 1, 16] }, new Vector3(n * 32, 0, 0)) })
    const tiles = Array.from({ length: 24 }, (_, n) => tile(n))
    game.advance(0.1)
    const missing: string[] = []
    for (let n = 24; n < 84; n++) {
      if (n % 2) tiles.push(tile(n))
      else tiles.splice(12, 1)[0]?.h.remove()
      // Asking twice in a row, and after a few frames, are the cases that used to fail.
      for (let k = 0; k < 3; k++) {
        ;(p as unknown as { stale: boolean }).stale = true
        for (const t of tiles)
          if (!p.raycast(new Vector3(t.n * 32 + 3, 9, 12), down, 20, { layers: Layer.static }))
            missing.push(`tile ${t.n} at change ${n}, look ${k}`)
      }
      game.advance(0.1)
    }
    expect(missing).toEqual([])
  })
  it('can leave out whatever moves', () => {
    const above = new Vector3(0, 9, 0)
    p.addStatic({ kind: 'box', half: [1, 1, 1] }, new Vector3(0, 0, 0))
    game.world.spawn(at(0, 3, 0), Body({ type: 'dynamic', gravityScale: 0 }))
    game.world.spawn(at(0, 5, 0), Body({ type: 'kinematic' }))
    const fixed = game.world.spawn(at(0, 2, 0), Body({ type: 'fixed', shape: { kind: 'box', half: [0.5, 0.25, 0.5] } }))
    expect(p.raycast(above, down, 20)?.point.y).toBeCloseTo(5.5)
    expect(p.raycast(above, down, 20, { still: true })?.entity).toBe(fixed)
    expect(p.capsuleFits(new Vector3(0, 4, 0), 0.5, 0.3)).toBe(false)
    expect(p.capsuleFits(new Vector3(0, 4, 0), 0.5, 0.3, { still: true })).toBe(true)
    expect(p.overlapSphere(new Vector3(0, 3, 0), 6, { still: true })).toEqual([fixed])
  })
  it('filters by layer, entity, and predicate', () => {
    const e = game.world.spawn(at(0, 0, 0), Body({ type: 'fixed', layer: Layer.character }))
    expect(p.raycast(new Vector3(0, 5, 0), down, 10)).toBeNull()
    expect(p.raycast(new Vector3(0, 5, 0), down, 10, { layers: Layer.character })?.entity).toBe(e)
    expect(p.raycast(new Vector3(0, 5, 0), down, 10, { layers: Layer.character, ignore: e })).toBeNull()
    expect(p.overlapSphere(new Vector3(0, 0, 1), 1, { layers: Layer.character })).toEqual([e])
  })
  it('sweeps a capsule to the surface', () => {
    p.addStatic({ kind: 'box', half: [5, 1, 5] }, new Vector3(0, -1, 0))
    const h = p.capsuleCast(new Vector3(0, 5, 0), 0.5, 0.4, down, 10)
    expect(h?.distance).toBeCloseTo(4.1, 2)
    expect(h?.normal.y).toBeCloseTo(1, 3)
    expect(p.capsuleFits(new Vector3(0, 0.95, 0), 0.5, 0.4)).toBe(true)
    expect(p.capsuleFits(new Vector3(0, 0.5, 0), 0.5, 0.4)).toBe(false)
  })
})

describe('bodies', () => {
  it('fall, land, and drive their transforms', () => {
    p.addStatic({ kind: 'box', half: [20, 1, 20] }, new Vector3(0, -1, 0))
    const e = game.world.spawn(at(0, 4, 0), Body({ shape: { kind: 'sphere', radius: 0.5 } }))
    game.advance(3)
    expect(game.world.need(e, Transform).position.y).toBeCloseTo(0.5, 1)
  })
  it('wait where they are while there is no ground under them', () => {
    const flat = (n = 9) => ({ kind: 'heightfield' as const, cells: n - 1, size: 64, heights: new Float32Array(n * n).fill(3) })
    const lay = () => p.addStatic(flat(), new Vector3(0, 0, 0), null, { layer: Layer.terrain, surface: 'ground' })
    let ground = lay()
    const crate = (x: number, y: number) => game.world.spawn(at(x, y, 0), Body({ shape: { kind: 'box', half: [0.5, 0.5, 0.5] } }))
    const [below, above, falling] = [crate(4, 3.5), crate(4, 4.5), crate(-9, 14)]
    const leg = (x: number, z: number) => ({
      shape: { kind: 'box' as const, half: [0.05, 0.4, 0.05] as const },
      position: [x, -0.4, z] as const,
    })
    const top = { shape: { kind: 'box' as const, half: [0.8, 0.05, 0.5] as const } }
    const table = game.world.spawn(at(-20, 12, 0), Body({ parts: [top, leg(0.7, 0.4), leg(-0.7, 0.4), leg(0.7, -0.4), leg(-0.7, -0.4)] }))
    const y = (e: number) => game.world.need(e, Transform).position.y
    game.provide('land' as never, { heightAt: () => 3 } as never)
    game.advance(0.5)
    // The player walks away, and the land there is no longer solid.
    ground.remove()
    game.advance(20)
    expect(y(below)).toBeCloseTo(3.5, 1)
    expect(y(above)).toBeCloseTo(4.5, 1)
    expect(y(falling)).toBeCloseTo(3.5, 1)
    expect(y(table)).toBeCloseTo(3.8, 1)
    // The player comes back.
    ground = lay()
    game.advance(4)
    expect(y(below)).toBeCloseTo(3.5, 1)
    expect(y(above)).toBeCloseTo(4.5, 1)
    expect(y(falling)).toBeCloseTo(3.5, 1)
    expect(y(table)).toBeCloseTo(3.8, 1)
    p.push(below, new Vector3(6, 0, 0))
    game.advance(0.5)
    expect(game.world.need(below, Transform).position.x).toBeGreaterThan(4.3)
  })
  it('are removed with their entity', () => {
    const e = game.world.spawn(at(0, 4, 0), Body())
    game.world.destroy(e)
    game.world.flush()
    expect(p.world.bodies.len()).toBe(0)
  })
  it('are thrown by explosions, nearest hardest', () => {
    const near = game.world.spawn(at(1, 0, 0), Body({ shape: { kind: 'sphere', radius: 0.3 } }))
    const far = game.world.spawn(at(4, 0, 0), Body({ shape: { kind: 'sphere', radius: 0.3 } }))
    p.explode(new Vector3(0, 0, 0), 6, 20)
    game.advance(1 / 60)
    const v = (e: number) => game.world.need(e, Body).velocity.x
    expect(v(near)).toBeGreaterThan(v(far))
    expect(v(far)).toBeGreaterThan(1)
  })
})

describe('far from zero', () => {
  it('stays exact two thousand kilometers out, and across an origin shift', () => {
    const X = 2_000_000
    game.setOrigin(X, 0, 0)
    p.addStatic({ kind: 'box', half: [5, 1, 5] }, new Vector3(X + 3, -1, 0))
    const e = game.world.spawn(at(X + 3, 2, 0), Body({ shape: { kind: 'sphere', radius: 0.5 } }))
    game.advance(1)
    const before = game.world.need(e, Transform).position.clone()
    expect(before.y).toBeCloseTo(0.5, 1)
    game.setOrigin(X + 1024, 0, 512)
    game.advance(0.5)
    expect(game.world.need(e, Transform).position.distanceTo(before)).toBeLessThan(0.02)
    expect(p.raycast(new Vector3(X, 5, 0), down, 10)?.distance).toBeCloseTo(5, 2)
  })
})
