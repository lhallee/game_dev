import { at, clamp, Game, Player, Transform } from '@gf/core'
import { Body, Layer, physicsModule } from '@gf/physics'
import { Vector2, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { landModule } from '../src/module.ts'
import { DRY, type LandSource } from '../src/source.ts'
import { lightLand } from '../src/terrain/far-light.ts'
import { CELLS, VERTS } from '../src/terrain/grid.ts'
import { packPalette, summerPalette } from '../src/terrain/palette.ts'
import { borderedRequest, shapeTile } from '../src/terrain/shape.ts'
import { Floats } from '../src/water/floats.ts'
import { TOUCH_CELL, TouchRipples } from '../src/water/touch.ts'
import { WaveField } from '../src/water/waves.ts'
import { shapeOf } from './terrain-lands.ts'

const palette = packPalette(summerPalette)
const down = new Vector3(0, -1, 0)

/** A round lake 160 m across and up to 12 m deep, on a plain at 50 m. */
const lake = shapeOf(
  (x, z) => 50 - 12 * Math.max(0, 1 - Math.hypot(x, z) / 80) + (Math.hypot(x, z) > 80 ? 1 : 0),
  () => 50,
)

const lakeGame = async () => {
  const game = new Game({ id: 'test' })
  await game.use(physicsModule())
  await game.use(landModule({ source: lake }))
  const land = game.service('land')
  await land.load(0, 0, 60)
  return { game, land, physics: game.service('physics') }
}

describe('waves', () => {
  const windy = { direction: { x: 1, y: 0 }, speed: 12 }
  const blow = (seconds: number, wind = windy) => {
    const w = new WaveField()
    for (let i = 0; i < seconds * 60; i++) w.advance(1 / 60, wind)
    return w
  }

  it('finds the height of the water that is over a point, though waves carry water sideways', () => {
    const w = blow(20)
    const p = new Vector3()
    for (let i = 0; i < 40; i++) {
      const [x, z] = [i * 7.3, i * -4.1]
      w.move(x, z, 1, 100, p)
      expect(w.heightAt(x + p.x, z + p.z, 1, 100)).toBeCloseTo(p.y, 1)
    }
  })

  it('gives slopes that match the shape', () => {
    const w = blow(5)
    const s = new Vector2()
    w.heightAt(10, 20, 1, 100, s)
    expect(Math.hypot(s.x, s.y)).toBeLessThan(1)
    const e = 0.05
    const p = new Vector3()
    w.move(10, 20, 1, 100, p, s)
    const y = p.y
    w.move(10 + e, 20, 1, 100, p)
    expect((p.y - y) / e).toBeCloseTo(s.x, 1)
  })

  it('rises with the wind and dies out in shallows and sheltered water', () => {
    const w = blow(5)
    const top = (exposure: number, depth: number) => {
      let y = 0
      for (let i = 0; i < 300; i++) y = Math.max(y, w.heightAt(i * 3.7, 0, exposure, depth))
      return y
    }
    expect(top(1, 100)).toBeGreaterThan(0.8)
    expect(top(1, 100)).toBeLessThan(5)
    expect(top(0.2, 100)).toBeLessThan(top(1, 100) * 0.3)
    expect(top(1, 0.3)).toBeLessThan(top(1, 100) * 0.35)
    expect(top(1, 0)).toBe(0)
    expect(blow(5, { direction: { x: 1, y: 0 }, speed: 0 }).power).toBe(0)
  })

  it('settles before turning with the wind, so waves never sweep sideways', () => {
    const w = blow(10)
    const first = w.heading
    let y = w.heightAt(500, 900, 1, 100)
    let jump = 0
    for (let i = 0; i < 60 * 60; i++) {
      w.advance(1 / 60, { direction: { x: 0, y: 1 }, speed: 12 })
      const next = w.heightAt(500, 900, 1, 100)
      jump = Math.max(jump, Math.abs(next - y))
      y = next
    }
    expect(w.heading).not.toBe(first)
    expect(w.heading).toBeCloseTo(Math.PI / 2)
    expect(jump).toBeLessThan(0.12)
  })
})

describe('water in tiles', () => {
  const shape = async (src: LandSource, x: number, z: number, size: number) => {
    const r = borderedRequest(x, z, size)
    return shapeTile({ tile: await src.tile(r.x, r.z, r.size, r.cells), parent: null, palette, edits: [] })
  }

  it('needs no extra data for level water', async () => {
    const sea = await shape(
      shapeOf(
        (x) => -20 + x * 0.1,
        () => 0,
      ),
      0,
      0,
      512,
    )
    expect(sea.waterLevel).toBe(0)
    expect(sea.waterVerts).toBeNull()
    expect(sea.maxDepth).toBeCloseTo(20)
  })

  it('never shows water where the ground is dry, even below the level of a lake', async () => {
    // A lake behind a bank, with a plain on the other side that lies lower than the lake.
    const src = shapeOf(
      (x) => (x < 100 ? 40 : x < 110 ? 52 : 45),
      (x) => (x < 105 ? 50 : DRY),
    )
    const t = await shape(src, 0, 0, 256)
    expect(t.waterVerts).not.toBeNull()
    for (let k = 0; k < VERTS * VERTS; k++) {
      const x = ((k % VERTS) / CELLS) * 256
      const y = (t.water as Float32Array)[k]
      if (x > 110) expect(y).toBeLessThan(t.heights[k])
      else if (x < 100) expect(y).toBe(50)
    }
  })

  it('makes rivers flow down their slope', async () => {
    const src = shapeOf(
      (x, z) => 30 - x * 0.02 + Math.min(6, Math.abs(z - 64) * 0.4),
      (x, z) => (Math.abs(z - 64) < 8 ? 32 - x * 0.02 : DRY),
    )
    const t = await shape(src, 0, 0, 128)
    const k = (32 * VERTS + 32) * 4
    const v = t.waterVerts as Float32Array
    expect(v[k + 2]).toBeGreaterThan(0.5)
    expect(v[k + 2]).toBeLessThan(6)
    expect(Math.abs(v[k + 3])).toBeLessThan(0.3)
  })

  it('knows that water behind an island is sheltered from the wind', () => {
    const cells = 128
    const n = cells + 1
    const wet = new Uint8Array(n * n).fill(1)
    for (let j = 50; j < 80; j++) for (let i = 60; i < 70; i++) wet[j * n + i] = 0
    const heights = Float32Array.from(wet, (w) => (w ? 0 : 60))
    const r = lightLand({
      heights,
      cells,
      size: 12_800,
      x: 0,
      z: 0,
      sun: [0, 1, 0],
      outer: null,
      sky: false,
      water: { wet, wind: [1, 0], outer: null },
    })
    const e = r.exposure as Uint8Array
    expect(e[64 * n + 30]).toBeGreaterThan(240)
    expect(e[64 * n + 72]).toBeLessThan(e[64 * n + 30] * 0.4)
    expect(e[64 * n + 120]).toBeGreaterThan(e[64 * n + 72])
  })
})

describe('water module', () => {
  it('answers questions about a lake', async () => {
    const { land } = await lakeGame()
    const s = land.water.surfaceAt(0, 0)
    expect(s?.level).toBeCloseTo(50, 3)
    expect(s?.depth).toBeCloseTo(12, 0)
    expect(land.waterAt(0, 0)).toBeCloseTo(50, 3)
    expect(land.water.surfaceAt(90, 0)).toBeNull()
    expect(land.waterAt(90, 0)).toBeNull()
    expect(land.water.isUnder(0, 49, 0)).toBe(true)
    expect(land.water.isUnder(0, 51, 0)).toBe(false)
  })

  it('floats a crate level at the depth its weight calls for', async () => {
    const { game } = await lakeGame()
    const { world } = game
    const crate = world.spawn(at(10, 52, 5), Body({ shape: { kind: 'box', half: [0.5, 0.5, 0.5] }, density: 500 }), Floats())
    const barrel = world.spawn(at(-10, 52, 5), Body({ shape: { kind: 'sphere', radius: 0.4 }, density: 250 }), Floats())
    const stone = world.spawn(at(0, 52, -12), Body({ shape: { kind: 'box', half: [0.4, 0.4, 0.4] }, density: 2600 }), Floats())
    game.advance(12)
    // Half as dense as water, so half of it is under.
    expect(world.need(crate, Transform).position.y).toBeCloseTo(50, 0)
    expect(world.need(crate, Floats).submerged).toBeGreaterThan(0.35)
    expect(world.need(crate, Floats).submerged).toBeLessThan(0.65)
    expect(Math.abs(new Vector3(0, 1, 0).applyQuaternion(world.need(crate, Transform).quaternion).y)).toBeGreaterThan(0.93)
    expect(world.need(barrel, Transform).position.y).toBeGreaterThan(49.9)
    expect(world.need(stone, Transform).position.y).toBeLessThan(44)
  })

  it('freezes from the shore inward, and the ice holds', async () => {
    const { game, land, physics } = await lakeGame()
    game.world.spawn(at(0, 51, 0), Player())
    const top = (x: number, z: number) => physics.raycast(new Vector3(x, 60, z), down, 40, { layers: Layer.terrain })?.point.y ?? Number.NaN
    game.advance(0.5)
    expect(land.waterAt(3, 0)).not.toBeNull()
    expect(top(3, 0)).toBeLessThan(45)

    land.water.frozen = 0.62
    expect(land.water.iceAt(74, 0)).toBeGreaterThan(land.water.iceAt(0, 0))

    land.water.frozen = 1
    game.advance(0.5)
    expect(land.waterAt(3, 0)).toBeNull()
    expect(land.heightAt(3, 0)).toBeCloseTo(50, 3)
    expect(land.sampleAt(3, 0).kind).toBe('ice')
    expect(top(3, 0)).toBeCloseTo(50, 2)
    expect(physics.raycast(new Vector3(3, 60, 0), down, 40, { layers: Layer.terrain })?.surface).toBe('ice')

    land.water.frozen = 0
    game.advance(0.5)
    expect(land.waterAt(3, 0)).toBeCloseTo(50, 3)
    expect(top(3, 0)).toBeLessThan(45)
  })

  it('carries whoever freezes it with magic, for as long as the frost lasts', async () => {
    const { game, land, physics } = await lakeGame()
    game.world.spawn(at(0, 51, 0), Player())
    const top = (x: number, z: number) => physics.raycast(new Vector3(x, 60, z), down, 40, { layers: Layer.terrain })?.point.y ?? Number.NaN
    // Wide enough to touch every sheet around the player.
    let reach = 26
    land.water._senses = {
      frost: (x, z) => (Math.hypot(x, z) < reach ? 1 : 0),
      frosty: (minX, minZ, maxX, maxZ) => Math.hypot(clamp(0, minX, maxX), clamp(0, minZ, maxZ)) < reach,
    }
    game.advance(0.6)
    for (const [x, z] of [
      [0, 0],
      [17, 0],
      [-17, 3],
      [2, 18],
      [2, -18],
    ])
      expect(top(x, z), `at ${x}, ${z}`).toBeCloseTo(50, 2)
    reach = 8
    game.advance(0.6)
    expect(top(0, 0)).toBeCloseTo(50, 2)
    expect(top(17, 0)).toBeLessThan(45)
    reach = 0
    game.advance(0.6)
    expect(top(0, 0)).toBeLessThan(45)
  })

  it('doesn’t ask about ice in summer, and hardly ever while the cold stays the same', async () => {
    const { game, land } = await lakeGame()
    game.world.spawn(at(0, 51, 0), Player())
    const asked = vi.spyOn(land.water, 'iceAt')
    game.advance(1)
    expect(asked).not.toHaveBeenCalled()
    land.water.frozen = 1
    game.advance(1)
    expect(asked).toHaveBeenCalled()
    asked.mockClear()
    game.advance(2)
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('ripples', () => {
  const height = (t: TouchRipples, x: number, z: number) => {
    const k = ((Math.floor(z / TOUCH_CELL) & 127) * 128 + (Math.floor(x / TOUCH_CELL) & 127)) * 4
    return (t.bytes[k + 2] - 128) / 212
  }

  it('spread outward and then fall still', () => {
    const t = new TouchRipples()
    t.follow(100, -40)
    t.press(100, -40, 0.8, 0.3)
    let reached = 0
    for (let i = 0; i < 90; i++) {
      t.update(1 / 60)
      if (Math.abs(height(t, 103, -40)) > 0.004 && !reached) reached = i
    }
    // 3 m at about 2.4 m/s
    expect(reached).toBeGreaterThan(30)
    expect(reached).toBeLessThan(85)
    for (let i = 0; i < 60 * 12; i++) t.update(1 / 60)
    expect(t.active).toBe(false)
    expect(t.bytes.every((b, k) => (k % 4 < 3 ? b === 128 : b === 0))).toBe(true)
  })

  it('stay in place in the world while the grid follows the player', () => {
    const t = new TouchRipples()
    t.follow(0, 0)
    t.press(5, 5, 1, 0.4)
    t.update(1 / 60)
    const before = height(t, 5, 5)
    t.follow(9, 3)
    expect(height(t, 5, 5)).toBe(before)
    // Leaving and coming back finds calm water.
    t.follow(60, 0)
    t.follow(0, 0)
    t.press(-10, -10, 1, 0.1)
    t.update(1 / 60)
    expect(height(t, 5, 5)).toBe(0)
  })
})
