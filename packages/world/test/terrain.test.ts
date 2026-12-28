import { at, Game, Player, Rng, Transform } from '@gf/core'
import { Layer, physicsModule } from '@gf/physics'
import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { landModule } from '../src/module.ts'
import { type NoisePreset, noisePresets, noiseSource } from '../src/noise-land.ts'
import { DRY, GROUND_KINDS, type LandSource } from '../src/source.ts'
import { CELLS, heightOnGrid, parentHeights, VERTS } from '../src/terrain/grid.ts'
import { packPalette, summerPalette } from '../src/terrain/palette.ts'
import { LATER, type LandNode, LandTree, type Need, NOW } from '../src/terrain/quadtree.ts'
import { Sight } from '../src/terrain/sight.ts'
import { LandStore } from '../src/terrain/store.ts'
import { hills } from './terrain-lands.ts'

const palette = packPalette(summerPalette)

describe('noise land', () => {
  it('gives the same land for the same seed and different land for another', async () => {
    const a = await noiseSource({ preset: 'alpine', seed: 'hollow' }).tile(5000, -3000, 2048, 32)
    const b = await noiseSource({ preset: 'alpine', seed: 'hollow' }).tile(5000, -3000, 2048, 32)
    const c = await noiseSource({ preset: 'alpine', seed: 'crag' }).tile(5000, -3000, 2048, 32)
    expect(b).toEqual(a)
    expect([...c.heights]).not.toEqual([...a.heights])
  })

  it.each(Object.keys(noisePresets) as NoisePreset[])('%s: neighbors agree along their shared edge', async (preset) => {
    const src = noiseSource({ preset, seed: 7 })
    for (const size of [32, 512, 8192]) {
      const a = await src.tile(-size, 0, size, 16)
      const b = await src.tile(0, 0, size, 16)
      for (let j = 0; j <= 16; j++) {
        expect(b.heights[j * 17]).toBe(a.heights[j * 17 + 16])
        expect(b.water[j * 17]).toBe(a.water[j * 17 + 16])
      }
    }
  })

  it('has no broken numbers, and water always lies above its bed', async () => {
    for (const preset of Object.keys(noisePresets) as NoisePreset[]) {
      const t = await noiseSource({ preset, seed: 3 }).tile(-30_000, 12_000, 40_000, 48)
      for (let k = 0; k < t.heights.length; k++) {
        expect(Number.isFinite(t.heights[k])).toBe(true)
        if (t.water[k] !== DRY) expect(t.water[k]).toBeGreaterThan(t.heights[k])
        expect(t.kinds[k]).toBeLessThan(GROUND_KINDS.length)
      }
    }
  })

  it('has steep mountains but no needles', async () => {
    // Crests here once rose hundreds of meters within a few steps.
    for (const [preset, x, z] of [
      ['alpine', 4160, -3120],
      ['fjords', -12_240, 2320],
    ] as const) {
      const t = await noiseSource({ preset, seed: preset === 'alpine' ? 9 : 5 }).tile(x - 256, z - 256, 512, 64)
      let steepest = 0
      for (let j = 0; j < 64; j++)
        for (let i = 0; i < 64; i++) {
          const k = j * 65 + i
          steepest = Math.max(steepest, Math.hypot(t.heights[k + 1] - t.heights[k], t.heights[k + 65] - t.heights[k]) / 8)
        }
      expect(steepest).toBeGreaterThan(1)
      expect(steepest).toBeLessThan(7)
    }
  })

  it('keeps water down in its valley', async () => {
    // In both places it once hung in the air, up to 137 m above the dry ground beside it. Falls and rapids still step a little.
    const n = 129
    for (const [preset, seed, x, z] of [
      ['alpine', 3, 4144, -3432],
      ['mesas', 1, -9398, -14_174],
    ] as const) {
      const t = await noiseSource({ preset, seed }).tile(x - 512, z - 512, 1024, n - 1)
      let [wet, highest] = [0, 0]
      for (let j = 1; j < n - 1; j++)
        for (let i = 1; i < n - 1; i++) {
          const k = j * n + i
          if (t.water[k] === DRY) continue
          wet++
          for (const o of [k - 1, k + 1, k - n, k + n]) if (t.water[o] === DRY) highest = Math.max(highest, t.water[k] - t.heights[o])
        }
      expect(wet).toBeGreaterThan(50)
      expect(highest).toBeLessThan(12)
    }
  })

  it('makes rivers that only ever run downhill, and reach the sea or a lake', async () => {
    const key = (p: { x: number; z: number }) => `${Math.round(p.x)},${Math.round(p.z)}`
    let [toSea, checked] = [0, 0]
    for (const [preset, seed] of [
      ['temperate', 1],
      ['plains', 3],
    ] as const) {
      const src = noiseSource({ preset, seed })
      const rivers = await src.features(-16_000, -16_000, 16_000, 16_000)
      const sources = new Set(rivers.map((r) => key(r.points[0])))
      for (const r of rivers) {
        const { from, to } = r.data as { from: number; to: number }
        expect(to).toBeLessThanOrEqual(from)
        // Follow it to its mouth: the sea, a lake, or the next stretch. Ones that leave the area don't count.
        const mouth = r.points.at(-1) as { x: number; z: number }
        if (Math.max(Math.abs(mouth.x), Math.abs(mouth.z)) > 11_000) continue
        if (to < 0.5) toSea++
        else {
          const t = await src.tile(mouth.x - 4, mouth.z - 4, 8, 2)
          expect(sources.has(key(mouth)) || t.water[4] !== DRY, `${preset} river mouth at ${key(mouth)}`).toBe(true)
          checked++
        }
      }
    }
    expect(toSea).toBeGreaterThan(0)
    expect(checked).toBeGreaterThan(30)
  })
})

describe('tile grid', () => {
  it('blends each quarter exactly onto its parent', () => {
    const rng = new Rng(4)
    const parent = Float32Array.from({ length: VERTS * VERTS }, () => rng.range(-50, 200))
    for (const [qx, qz] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const up = parentHeights(parent, qx, qz)
      for (let j = 0; j < VERTS; j++)
        for (let i = 0; i < VERTS; i++) {
          const want = heightOnGrid(parent, VERTS, (qx * CELLS + i) / 2, (qz * CELLS + j) / 2)
          expect(Math.abs(up[j * VERTS + i] - want)).toBeLessThan(1e-3)
        }
    }
  })
})

describe('choosing tiles', () => {
  /** Paint the chosen tiles into a grid of the finest cells and count how often each is covered. */
  function coverage(tree: LandTree, chosen: LandNode[], cx: number, cz: number, cells: number) {
    const s = tree.minSize
    const x0 = Math.floor(cx / s) - cells / 2
    const z0 = Math.floor(cz / s) - cells / 2
    const hits = new Uint8Array(cells * cells)
    for (const n of chosen) {
      const k = n.size / s
      for (let z = Math.max(z0, n.iz * k); z < Math.min(z0 + cells, (n.iz + 1) * k); z++)
        for (let x = Math.max(x0, n.ix * k); x < Math.min(x0 + cells, (n.ix + 1) * k); x++) hits[(z - z0) * cells + x - x0]++
    }
    return hits
  }

  it('covers the ground exactly once, however much has loaded', () => {
    const rng = new Rng(11)
    for (let round = 0; round < 25; round++) {
      const tree = new LandTree(32, 9)
      const have = new Map<LandNode, boolean>()
      const share = rng.range(0.3, 1)
      const eye = { x: rng.range(-9000, 9000), y: rng.range(0, 500), z: rng.range(-9000, 9000) }
      const chosen = tree.select({
        ...eye,
        detail: 3.2,
        far: 9000,
        ready: (n) => {
          if (!n.parent) return true
          if (!have.has(n)) have.set(n, rng.chance(share))
          return have.get(n) as boolean
        },
        want: () => {},
      })
      expect([...coverage(tree, chosen, eye.x, eye.z, 256)].every((h) => h === 1)).toBe(true)
    }
  })

  it('never puts tiles two levels apart side by side', () => {
    const tree = new LandTree(32, 10)
    for (const [x, z] of [
      [0, 0],
      [517, -90],
      [12_345, 6789],
    ]) {
      const chosen = tree.select({ x, y: 3, z, detail: 3, far: 30_000, ready: () => true, want: () => {} })
      for (const n of chosen) {
        n.minY = 0
        n.maxY = 50
      }
      for (const a of chosen)
        for (const b of chosen) {
          const touching = a.x <= b.x + b.size && b.x <= a.x + a.size && a.z <= b.z + b.size && b.z <= a.z + a.size
          if (touching) expect(Math.abs(a.level - b.level)).toBeLessThanOrEqual(1)
        }
    }
  })
})

describe('loading a view', () => {
  const eye = new Vector3(5100, 40, -2300)
  const far = 60_000
  const sight = new Sight()
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100_000)
  camera.lookAt(100, 5, -60)
  camera.updateMatrixWorld()
  sight.aim(camera, eye, eye)

  /** Choose tiles when only `have` has loaded, and list what is still wanted, most urgent first. */
  function look(tree: LandTree, have: { has(n: LandNode): boolean }) {
    const missing: { n: LandNode; need: Need; priority: number }[] = []
    const chosen = tree.select({
      x: eye.x,
      y: eye.y,
      z: eye.z,
      detail: 3.4,
      far,
      sees: (n) => sight.sees(n),
      ready: (n) => have.has(n),
      want: (n, need) => have.has(n) || missing.push({ n, need, priority: n.priority }),
    })
    missing.sort((a, b) => a.priority - b.priority)
    return { chosen, missing }
  }

  it('shows everything after a few coarse tiles, and is complete long before it is finished', () => {
    const tree = new LandTree(32, 11)
    const have = new Set<LandNode>()
    let [whole, complete] = [0, 0]
    for (;;) {
      const { chosen, missing } = look(tree, have)
      if (!whole && !missing.some((m) => !m.n.parent)) {
        whole = have.size
        // From here on there is never a hole, even behind the camera.
        expect(chosen.reduce((sum, n) => sum + n.size ** 2, 0)).toBeGreaterThan(Math.PI * far ** 2)
      }
      if (!complete && !missing.some((m) => m.need === NOW)) {
        complete = have.size
        const shown = new Set(chosen)
        for (const ideal of look(tree, { has: () => true }).chosen) {
          if (!ideal.seen && ideal.away > 60) continue
          const near = ideal.away < 60
          expect(shown.has(ideal) || (!near && shown.has(ideal.parent as LandNode))).toBe(true)
        }
      }
      if (missing.length === 0) break
      for (const m of missing.slice(0, 8)) have.add(m.n)
    }
    expect(whole).toBeLessThan(40)
    expect(complete).toBeLessThan(have.size * 0.4)
  })

  it('loads what is behind the camera last', () => {
    const tree = new LandTree(32, 11)
    const { missing } = look(tree, new Set())
    const later = missing.findIndex((m) => m.need === LATER)
    expect(later).toBeGreaterThan(0)
    expect(missing.slice(later).every((m) => m.need === LATER)).toBe(true)
  })

  it('sees what is ahead, and mountains whose foot is below the horizon', () => {
    const tree = new LandTree(32, 11)
    const at = (level: number, ahead: number, minY: number, maxY: number) => {
      const n = tree.node(level, eye.x + (ahead * 100) / 117, eye.z - (ahead * 60) / 117)
      n.minY = minY
      n.maxY = maxY
      return sight.sees(n)
    }
    expect(at(2, 1000, 0, 30)).toBe(true)
    expect(at(2, -1000, 0, 30)).toBe(false)
    expect(at(6, 58_000, 0, 10)).toBe(false)
    expect(at(6, 58_000, 0, 1500)).toBe(true)
  })
})

describe('land store', () => {
  it('agrees with itself across tile edges at every level', async () => {
    const store = new LandStore(noiseSource({ preset: 'alpine', seed: 2 }), { palette, minSize: 32, levels: 6 })
    for (let level = 5; level >= 0; level--) {
      const s = 32 * 2 ** level
      const [a, b, c] = [store.tree.node(level, 32_767, 5), store.tree.node(level, 32_769, 5), store.tree.node(level, 32_769, 5 - s)]
      await Promise.all([a, b, c].map((n) => store.ensure(n)))
      for (let k = 0; k < VERTS; k++) {
        for (const side of [0, 1]) {
          expect(b.data!.verts[k * VERTS * 2 + side]).toBe(a.data!.verts[(k * VERTS + CELLS) * 2 + side])
          expect(b.data!.verts[k * 2 + side]).toBe(c.data!.verts[(CELLS * VERTS + k) * 2 + side])
        }
      }
      // Slopes come from shared samples too, or lighting would show the seams.
      for (let k = 0; k <= CELLS * 2; k++)
        for (const axis of [0, 1]) {
          const w = CELLS * 2 + 1
          expect(Math.abs(b.data!.pixels[k * w * 4 + axis] - a.data!.pixels[(k * w + w - 1) * 4 + axis])).toBeLessThanOrEqual(1)
        }
    }
  })

  it('retries, then explains, when a source keeps failing', async () => {
    let calls = 0
    const source: LandSource = {
      frame: null,
      planetRadius: 6_371_000,
      tile: async () => {
        calls++
        throw new Error('no signal')
      },
      features: async () => [],
    }
    const store = new LandStore(source, { palette, levels: 1 })
    await expect(store.ensure(store.tree.node(0, 5, 5))).rejects.toThrow(/no signal/)
    expect(calls).toBe(3)
  })

  it('forgets old tiles but never a parent before its quarters', async () => {
    const store = new LandStore(hills, { palette, levels: 4, capacity: 20 })
    for (let k = 0; k < 5; k++) {
      await Promise.all(store.around(k * 900, 0, 30).map((n) => store.ensure(n)))
      for (let i = 0; i < 40; i++) store.update()
    }
    expect(store.loaded).toBeLessThanOrEqual(20)
    for (const n of store.tree.all()) if (n.data && n.parent) expect(n.parent.data).not.toBeNull()
  })
})

describe('room for tiles', () => {
  it('goes to what is needed first, and only what is left to the rest', async () => {
    const capacity = 40
    const store = new LandStore(hills, { palette, levels: 4, capacity })
    const chain = (x: number) =>
      store.around(x, 0, 60).flatMap((n) => [n, n.parent as LandNode, n.parent?.parent as LandNode, n.parent?.parent?.parent as LandNode])
    /** Ask for land the way a view does, until nothing more arrives. */
    const run = async (needed: LandNode[], spare: LandNode[]) => {
      for (let i = 0; i < 60; i++) {
        for (const n of needed) store.want(n)
        for (const n of spare) store.want(n, false)
        store.update()
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    const [here, there] = [chain(0), chain(5000)]
    await run([], [...here, ...there, ...chain(-5000)])
    expect(store.loaded).toBeGreaterThan(capacity / 2)
    expect(store.loaded).toBeLessThanOrEqual(capacity)
    // The camera turned: this must fit now, and the rest makes way.
    await run(there, here)
    expect(there.every((n) => n.data)).toBe(true)
    expect(store.loaded).toBeLessThanOrEqual(capacity)
  })
})

async function world(o: Partial<Parameters<typeof landModule>[0]> = {}) {
  const game = new Game({ id: 'test' })
  await game.use(physicsModule(), landModule({ source: hills, ...o }))
  return { game, land: game.service('land'), physics: game.service('physics') }
}

/** Off the grid's corners, so tiles meet somewhere inside. */
const SPOT = { x: 4100, z: 2300 }
const DOWN = new Vector3(0, -1, 0)

describe('land module', () => {
  it('says it does not know heights before they load, and runs without a screen or physics', async () => {
    const game = new Game({ id: 'test' })
    await game.use(landModule({ source: hills }))
    const land = game.service('land')
    expect(land.heightAt(SPOT.x, SPOT.z)).toBeNaN()
    expect(land.sampleAt(SPOT.x, SPOT.z).height).toBeNaN()
    expect(land.waterAt(SPOT.x, SPOT.z)).toBeNull()
    await land.load(SPOT.x, SPOT.z, 30)
    await land.settled()
    expect(land.progress).toBe(1)
    expect(land.heightAt(SPOT.x, SPOT.z)).toBeGreaterThan(50)
    // Beside land that hasn't loaded, slopes are still numbers.
    expect(land.normalAt(0.1, 0.1).length()).toBeCloseTo(1)

    // Land follows the player, even far away and with nothing to draw it.
    const there = { x: -70_000, z: 81_000 }
    expect(land.heightAt(there.x, there.z)).toBeNaN()
    game.world.spawn(Player(), at(there.x, 0, there.z))
    game.advance(0.1)
    await expect.poll(() => land.store.resolutionAt(there.x, there.z)).toBe(0.5)
    expect(land.heightAt(there.x, there.z)).toBeGreaterThan(50)
  })

  it('makes ground that matches heightAt to the centimeter', async () => {
    const { land, physics } = await world()
    await land.load(SPOT.x, SPOT.z, 60)
    const rng = new Rng(1)
    let worst = 0
    for (let k = 0; k < 400; k++) {
      const x = SPOT.x + rng.range(-55, 55)
      const z = SPOT.z + rng.range(-55, 55)
      const y = land.heightAt(x, z)
      const hit = physics.raycast(new Vector3(x, y + 50, z), DOWN, 100, { layers: Layer.terrain })
      expect(hit, `ground at ${x}, ${z}`).not.toBeNull()
      worst = Math.max(worst, Math.abs(hit!.point.y - y))
    }
    expect(worst).toBeLessThan(0.01)
  })

  it('keeps ground under a player who runs, and drops what is behind', async () => {
    const { game, land, physics } = await world()
    await land.load(SPOT.x, SPOT.z, 60)
    const player = game.world.spawn(Player(), at(SPOT.x, 0, SPOT.z))
    const p = game.world.need(player, Transform).position
    for (let k = 0; k < 25; k++) {
      p.set(SPOT.x + k * 12, 0, SPOT.z)
      game.advance(0.2)
      await new Promise((r) => setTimeout(r, 0))
      const y = land.heightAt(p.x, p.z)
      expect(physics.raycast(new Vector3(p.x, y + 50, p.z), DOWN, 100, { layers: Layer.terrain })).not.toBeNull()
    }
    game.advance(2)
    let near = 0
    physics.world.forEachCollider(() => near++)
    expect(near).toBeLessThan(40)
  })

  it('leaves nothing behind when the origin moves', async () => {
    const { game, land, physics } = await world()
    await land.load(SPOT.x, SPOT.z, 40)
    const before = land.heightAt(SPOT.x + 3.3, SPOT.z - 7.1)
    game.setOrigin(4096, 0, 2048)
    game.advance(0.1)
    expect(land.heightAt(SPOT.x + 3.3, SPOT.z - 7.1)).toBe(before)
    const hit = physics.raycast(new Vector3(SPOT.x + 3.3, before + 20, SPOT.z - 7.1), DOWN, 60, { layers: Layer.terrain })
    expect(hit!.point.y).toBeCloseTo(before, 2)
  })

  it('digs craters that are solid, and remembers them in saves', async () => {
    const { game, land, physics } = await world()
    await land.load(SPOT.x, SPOT.z, 50)
    const y = land.heightAt(SPOT.x, SPOT.z)
    land.deform(SPOT.x, SPOT.z, 6, 3)
    await new Promise((r) => setTimeout(r, 30))
    game.advance(0.1)
    expect(land.heightAt(SPOT.x, SPOT.z)).toBeCloseTo(y - 3, 1)
    const hit = physics.raycast(new Vector3(SPOT.x, y + 20, SPOT.z), DOWN, 60, { layers: Layer.terrain })
    expect(hit!.point.y).toBeCloseTo(land.heightAt(SPOT.x, SPOT.z), 2)
    // Fully faded edges must still sit on the parent's surface.
    for (const n of land.store.around(SPOT.x, SPOT.z, 40)) {
      const up = parentHeights(n.parent!.data!.heights, n.qx, n.qz)
      for (let v = 0; v < up.length; v++) expect(n.data!.verts[v * 2 + 1]).toBe(up[v])
    }
    game.saves.save('a')
    game.saves.load('nothing-here')
  })

  it('levels pads and lays roads', async () => {
    const { land } = await world()
    const h = await land.flatten(SPOT.x, SPOT.z, 12, { ground: 'cobble' })
    await land.load(SPOT.x, SPOT.z, 80)
    for (const [dx, dz] of [
      [0, 0],
      [8, 3],
      [-6, -8],
    ])
      expect(land.heightAt(SPOT.x + dx, SPOT.z + dz)).toBeCloseTo(h, 2)
    expect(land.sampleAt(SPOT.x, SPOT.z).kind).toBe('cobble')
    await land.road(
      [
        { x: SPOT.x + 20, z: SPOT.z - 50 },
        { x: SPOT.x + 40, z: SPOT.z + 60 },
      ],
      4,
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(land.sampleAt(SPOT.x + 30, SPOT.z + 5).kind).toBe('road')
  })
})
