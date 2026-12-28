import { Game, type Impact, MemoryStorage, Player, resetTunables, setTunable, Transform } from '@gf/core'
import { physicsModule } from '@gf/physics'
import { buildPlant, type GrowOptions, plantBody } from '@gf/procgen/flora/grow'
import { type PlantSeason, speciesOf } from '@gf/procgen/flora/species'
import { Canopy, Environment, type RenderService } from '@gf/render'
import { Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { landModule } from '../src/module.ts'
import { defineBiome } from '../src/plants/biomes.ts'
import { PlantField, type PlantFieldOptions } from '../src/plants/field.ts'
import { plantsModule } from '../src/plants/module.ts'
import { tileFrom } from '../src/plants/placement.ts'
import type { LandSource } from '../src/source.ts'

// A plain wood on gentle ground, small enough to grow quickly.
defineBiome({
  name: 'test wood',
  layers: [
    { name: 'canopy', spacing: 7, density: 0.95, light: 'any', plants: [{ species: 'spruce', share: 1, shapes: 1 }] },
    { name: 'floor', spacing: 2.5, density: 0.5, light: 'any', plants: [{ species: 'fern', share: 1, shapes: 1 }] },
  ],
  grass: { amount: 0, tall: 1, dry: 0, flowers: 0 },
})
const options: PlantFieldOptions = { biome: 'test wood', reach: 100, lowReach: 30, grass: false, seed: 5 }
const height = (x: number, z: number) => 20 + Math.sin(x / 50) * 2 + z * 0.02
const at = (x: number, z: number) => new Vector3(x, height(x, z), z)
const source: LandSource = {
  frame: null,
  planetRadius: 6_371_000,
  tile: async (x, z, size, cells) => tileFrom(x, z, size, cells, { height }),
  features: async () => [],
}
const near = (p: PlantField, x: number, z: number, r: number) => p.near(x, z, r).map((t) => t.id)

beforeAll(() => {
  // Fallen trees sink away soon, to keep this quick.
  setTunable('plants.fall.lie', 3)
})
afterAll(resetTunables)

describe('plants without a renderer', () => {
  const game = new Game({ id: 'plants-test', storage: new MemoryStorage() })
  const hero = game.world.spawn(Player(), Transform({ position: at(0, 0) }))
  const land = () => game.service('land')
  const plants = () => game.service('plants')
  const probe = (from: Vector3, way: Vector3, far: number) => game.service('physics').raycast(from, way, far)

  beforeAll(async () => {
    await game.use(physicsModule(), landModule({ source }), plantsModule(options))
    await land().load(0, 0, 70)
  }, 60_000)

  it('grow around the player, and say how far along they are', async () => {
    expect(plants().view).toBeNull()
    expect(plants().progress).toBe(0)
    game.advance(0.05)
    expect(plants().progress).toBeLessThan(1)
    await plants().settled()
    expect(plants().progress).toBe(1)
    const found = plants().near(10, -20, 40)
    expect(found.length).toBeGreaterThan(40)
    expect(new Set(found.map((t) => t.id)).size).toBe(found.length)
    const d = found.map((t) => Math.hypot(t.position.x - 10, t.position.z + 20))
    expect(d).toEqual([...d].sort((a, b) => a - b))
    for (const t of found) expect(Math.abs(t.position.y - height(t.position.x, t.position.z))).toBeLessThan(0.5)
  })

  it('stand in the way, until they are cut', () => {
    const [tree] = plants().near(0, 0, 20)
    const { x, y, z } = tree.position
    game.advance(0.2)
    const hit = () => probe(new Vector3(x - 2, y + 1.2, z), new Vector3(1, 0, 0), 4)?.distance ?? null
    expect(hit()).toBeGreaterThan(2 - tree.girth * 1.6)
    expect(hit()).toBeLessThan(2)
    plants().remove(tree)
    game.advance(0.2)
    expect(hit()).toBeNull()
    plants().regrow(x, z, 1)
  })

  it('fall the way they are pushed, once, and lie there for a while', async () => {
    await plants().settled()
    const tree = plants().near(0, 0, 20)[1]
    const way = new Vector3(0.6, 0, 0.8)
    const crashes: Impact[] = []
    const off = game.events.on('world:impact', (i) => crashes.push(i))
    const others = near(plants(), 0, 0, 60).filter((id) => id !== tree.id)
    plants().fell(tree, { x: 3, z: 4 })
    plants().fell(tree, { x: -3, z: 4 })
    game.advance(0.5)
    expect(crashes).toEqual([])
    game.advance(5)
    // It lands out along its length, too weakly to fell its neighbors.
    expect(crashes.length).toBeGreaterThan(0)
    const landed = crashes[0].at.clone().sub(tree.position)
    expect(landed.dot(way)).toBeGreaterThan(tree.height * 0.3)
    expect(landed.x / landed.z).toBeCloseTo(0.75, 1)
    expect(near(plants(), 0, 0, 60)).toEqual(others)
    // Now it's something to climb over.
    const trunk = tree.position.clone().addScaledVector(way, tree.height * 0.3)
    const onTop = () => probe(trunk.clone().setY(trunk.y + 6), new Vector3(0, -1, 0), 12)?.point.y ?? 0
    const lying = onTop()
    game.advance(8)
    expect(lying - onTop()).toBeGreaterThan(tree.girth)
    off()
    plants().regrow(tree.position.x, tree.position.z, 1)
    await plants().settled()
    expect(near(plants(), 0, 0, 60)).toContain(tree.id)
  })

  it('give way to strong blasts, nearest first, and shrug off weak ones', async () => {
    const spot = at(-30, 20)
    const blast = (power: number) => game.events.emit('world:impact', { at: spot.clone(), radius: 8, power, element: 'physical' })
    const before = plants().near(spot.x, spot.z, 40)
    blast(9)
    expect(plants().near(spot.x, spot.z, 40).length).toBe(before.length)
    blast(70)
    const left = new Set(near(plants(), spot.x, spot.z, 40))
    const lost = before.filter((t) => !left.has(t.id))
    expect(lost.length).toBeGreaterThan(5)
    expect(lost.length).toBeLessThan(before.length)
    expect(Math.max(...lost.map((t) => t.position.distanceTo(spot)))).toBeLessThan(30)
    game.advance(10)
    plants().regrow(spot.x, spot.z, 40)
    await plants().settled()
  })

  it('leave craters, streets, and claimed ground, and nothing else', async () => {
    const all = plants().near(0, 0, 80)
    const expectClear = async (gone: (x: number, z: number) => boolean, kept: (x: number, z: number) => boolean) => {
      await plants().settled()
      const left = plants().near(0, 0, 80)
      expect(left.filter((t) => gone(t.position.x, t.position.z))).toEqual([])
      const ids = new Set(left.map((t) => t.id))
      const missing = all.filter((t) => kept(t.position.x, t.position.z) && !ids.has(t.id))
      expect(missing).toEqual([])
      expect(left.length).toBeLessThan(all.length)
    }
    // Someone took aim at a tree that the crater swallows. Its neighbor must not fall instead.
    const [aimed] = plants().near(40, 30, 20)
    land().deform(40, 30, 14, 3)
    await expectClear(
      (x, z) => Math.hypot(x - 40, z - 30) < 10.5,
      (x, z) => Math.hypot(x - 40, z - 30) > 17,
    )
    const standing = near(plants(), 0, 0, 80)
    plants().fell(aimed, { x: 1, z: 0 })
    expect(near(plants(), 0, 0, 80)).toEqual(standing)
    land().store.setEdits([])

    await land().road(
      [
        { x: -50, z: -30 },
        { x: 50, z: -34 },
      ],
      5,
    )
    // Its ends are round.
    const fromRoad = (x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x) - 50), z + 32 + Math.max(-50, Math.min(50, x)) * 0.04)
    await expectClear(
      (x, z) => fromRoad(x, z) < 2.5,
      (x, z) => fromRoad(x, z) > 8,
    )
    land().store.setEdits([])

    // A house, and a round plaza.
    const inHouse = (x: number, z: number) => x > -40 && x < -20 && z > 10 && z < 30
    const free = [plants().keepOut(-40, 10, -20, 30), plants().keepOut(10, -30, 40, 0, (x, z, r) => Math.hypot(x - 25, z + 15) < 15 + r)]
    const inPlaza = (x: number, z: number, r: number) => Math.hypot(x - 25, z + 15) < r
    await expectClear(
      (x, z) => inHouse(x, z) || inPlaza(x, z, 15),
      (x, z) => !(x > -45 && x < -15 && z > 5 && z < 35) && !inPlaza(x, z, 20),
    )
    for (const give of free) give()
    await plants().settled()
    expect(near(plants(), 0, 0, 80)).toEqual(all.map((t) => t.id))
  })

  it('follow the player across the world, and remember what was cut', async () => {
    const before = near(plants(), 0, 0, 40)
    const [cut] = plants().near(0, 0, 40)
    plants().remove(cut)
    const { position } = game.world.need(hero, Transform)
    position.copy(at(41_000, -26_000))
    game.advance(0.05)
    expect(plants().progress).toBeLessThan(0.5)
    await plants().settled()
    expect(near(plants(), 41_000, -26_000, 40).length).toBeGreaterThan(40)
    expect(near(plants(), 0, 0, 40)).toEqual([])
    position.copy(at(0, 0))
    await plants().settled()
    expect(near(plants(), 0, 0, 40)).toEqual(before.filter((id) => id !== cut.id))

    game.saves.save('a')
    game.saves.reset()
    await plants().settled()
    expect(near(plants(), 0, 0, 40)).toEqual(before)
    game.saves.load('a')
    await plants().settled()
    expect(near(plants(), 0, 0, 40)).not.toContain(cut.id)
    game.saves.reset()
  })
})

/** Boxes in the shape of a plant. Painting real leaves takes a canvas and a while, and the flora tests cover it. */
function boxes(species: string, how: GrowOptions & { season: PlantSeason }) {
  const sp = speciesOf(species)
  const box = { geometry: new THREE.BoxGeometry(), material: new THREE.MeshStandardNodeMaterial() }
  return {
    ...plantBody(sp, how.season, buildPlant(sp, how)),
    lods: [{ wood: box.geometry, leaves: [box] }],
    mesh: () => new THREE.Group(),
    model: () => ({ name: species, lods: [{ parts: [box], until: 80 }], center: [0, 1, 0], radius: 1 }),
  }
}

/** Replaces a flora's own ways of growing. `asked` lists what was sent off to grow. */
const asked: string[] = []
const quick = {
  make: boxes,
  grow: async (species: string, how: GrowOptions) => {
    asked.push(`${species}:${how.seed}`)
  },
}

/** Everything the field asks of a renderer, without one. Culling runs on the CPU. */
function stage(game: Game): RenderService {
  const root = new THREE.Group()
  return {
    game,
    root,
    isWebGPU: false,
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(50, 1.6, 0.1, 5000),
    view: { position: new Vector3(0, 24, 0), quaternion: new Quaternion(), fov: 50 },
    environment: new Environment(),
    quality: { name: 'low', density: 1, viewDistance: 1, aa: 'fxaa' },
    sun: new THREE.DirectionalLight(),
    ground: { paint: () => {} },
    canopy: new Canopy(),
    add: (...o: THREE.Object3D[]) => root.add(...o),
    remove: (...o: THREE.Object3D[]) => root.remove(...o),
  } as unknown as RenderService
}

it('draws the same plants, their fires and their stumps, through saves and a change of season', async () => {
  const game = new Game({ id: 'plants-test', storage: new MemoryStorage() })
  await game.use(landModule({ source }))
  await game.service('land').load(0, 0, 40)
  const render = stage(game)
  const grow = async (o: Partial<PlantFieldOptions> = {}) => {
    const plants = new PlantField(game, { ...options, ...o })
    if (!plants.view) throw new Error('nothing to draw with')
    Object.assign(plants.view.flora, quick)
    await plants.settled(true)
    return Object.assign(plants, { view: plants.view })
  }

  // First unseen, for comparison.
  const hidden = new PlantField(game, options)
  const stop = hidden.track(at(0, 0))
  await hidden.settled()
  const plain = hidden.near(0, 0, 60).map(({ art: _, plant, ...t }) => ({ ...t, collider: plant.collider }))
  stop()
  hidden.dispose()

  game.provide('render', render)
  let plants = await grow()
  expect(plants.near(0, 0, 60).map(({ art: _, plant, ...t }) => ({ ...t, collider: plant.collider }))).toEqual(plain)
  expect(plants.stats.low).toBeGreaterThan(200)

  // Felling puts a stump in place and tips a mesh over.
  const { scatter } = plants.view
  const drawn = scatter.stats.instances
  const [tree] = plants.near(20, -30, 30)
  plants.fell(tree, { x: 3, z: 4 })
  expect(scatter.stats.instances).toBe(drawn + 1)
  const group = render.root.children.find((c) => c.position.distanceTo(tree.position) < 0.01) as THREE.Group
  const top = () => new Vector3(0, 1, 0).applyQuaternion(group.quaternion)
  game.advance(0.5)
  expect(top().y).toBeGreaterThan(0.8)
  game.advance(5)
  expect(top().y).toBeLessThan(0.2)
  expect(top().dot(new Vector3(0.6, 0, 0.8))).toBeGreaterThan(0.95)
  game.advance(8)
  expect(group.parent).toBeNull()

  const scorched = () => {
    let n = 0
    plants.view.scatter.near(-20, -20, 12, (_, i) => {
      if (i.state > 0.5) n++
    })
    return n
  }
  expect(scorched()).toBe(0)
  plants.burn(-20, -20, 14, 1)
  const burnt = scorched()
  expect(burnt).toBeGreaterThan(5)
  game.saves.save('a')
  game.saves.reset()
  await plants.settled()
  expect(scorched()).toBe(0)
  expect(near(plants, 20, -30, 30)).toContain(tree.id)
  game.saves.load('a')
  await plants.settled()
  expect(scorched()).toBe(burnt)

  plants.dispose()
  asked.length = 0
  plants = await grow({ season: 'winter', snow: 0.8 })
  expect(near(plants, 20, -30, 30)).not.toContain(tree.id)
  expect(scorched()).toBe(burnt)
  plants.dispose()
}, 60_000)

it('keeps the sky out where trees stand, and lets it in where they are cut or burnt', async () => {
  const game = new Game({ id: 'plants-test', storage: new MemoryStorage() })
  await game.use(landModule({ source }))
  await game.service('land').load(0, 0, 40)
  const render = stage(game)
  game.provide('render', render)
  const plants = new PlantField(game, options)
  if (!plants.view) throw new Error('nothing to draw with')
  Object.assign(plants.view.flora, quick)
  await plants.settled(true)
  const { canopy } = render
  const under = (x: number, z: number, y = 1.7) => {
    canopy._update(1, { x: 0, y: 24, z: 0 }, { x: 0, y: 0, z: 0 }, 100, 1)
    return canopy.under(x, height(x, z) + y, z)
  }
  expect(under(10, 10)).toBeGreaterThan(0.35)
  expect(under(10, 10, 60)).toBeLessThan(0.01)
  expect(under(60, -40)).toBeGreaterThan(0.35)

  for (const t of plants.near(10, 10, 26)) plants.remove(t)
  expect(under(10, 10)).toBeLessThan(0.1)
  const before = under(60, -40)
  plants.burn(60, -40, 40, 1)
  expect(under(60, -40)).toBeLessThan(before * 0.6)

  plants.dispose()
  expect(canopy.sources.size).toBe(0)
}, 60_000)

it('plants what the camera sees first, and the rest while the game runs', async () => {
  const game = new Game({ id: 'plants-test', storage: new MemoryStorage() })
  await game.use(landModule({ source }))
  await game.service('land').load(0, 0, 40)
  const render = stage(game)
  game.provide('render', render)
  const plants = new PlantField(game, { ...options, reach: 700 })
  if (!plants.view) throw new Error('nothing to draw with')
  asked.length = 0
  Object.assign(plants.view.flora, quick)
  await plants.settled()
  expect(plants.progress).toBe(1)
  expect(plants.stats.loading).toBeGreaterThan(20)
  expect(new Set(asked).size).toBe(asked.length)
  const wooded = (x: number, z: number) => plants.near(x, z, 20).length > 3
  // The camera looks north. Trees also stand close behind it, in case it turns.
  for (const [x, z] of [
    [0, -640],
    [-300, -500],
    [300, -500],
    [0, -100],
    [0, 60],
  ])
    expect(wooded(x, z), `${x}, ${z}`).toBe(true)
  const behind = () => [wooded(0, 640), wooded(-500, 400), wooded(500, 400)].filter(Boolean).length
  expect(behind()).toBeLessThan(3)

  // Turning around, the wait is for the other side.
  render.view.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)
  await plants.settled()
  expect(behind()).toBe(3)
  await plants.settled(true)
  expect(plants.stats.loading).toBe(0)
  expect(wooded(-640, 0) && wooded(640, 0)).toBe(true)
  plants.dispose()
}, 60_000)
