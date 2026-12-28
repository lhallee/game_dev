import { Game, MemoryStorage } from '@gf/core'
import { looksOf } from '@gf/procgen/flora/index'
import { renderModule } from '@gf/render'
import { beforeAll, expect, it } from 'vitest'
import { pretendGpu } from '../../render/test/pretend-gpu.ts'
import { landModule } from '../src/module.ts'
import { defineBiome } from '../src/plants/biomes.ts'
import { plantsModule } from '../src/plants/module.ts'
import { tileFrom } from '../src/plants/placement.ts'

// Kinds enough to tell a cost for each kind from a cost for each material.
const trees = ['oak', 'spruce', 'birch', 'willow', 'dead tree']
defineBiome({
  name: 'test mixture',
  layers: [
    { name: 'canopy', spacing: 7, density: 0.9, light: 'any', plants: trees.map((species) => ({ species, share: 1, shapes: 2 })) },
    {
      name: 'floor',
      spacing: 4,
      density: 0.5,
      light: 'any',
      plants: ['fern', 'bush'].map((species) => ({ species, share: 1, shapes: 2 })),
    },
  ],
  grass: { amount: 0.8, tall: 1, dry: 0, flowers: 0.4 },
})

const gpu = pretendGpu(640, 360)
const game = new Game({ id: 'plants-cost', storage: new MemoryStorage() })
const builds: string[] = []
const mine = (name: string) => /flora|impostor|grass|scatter/.test(name)
/** Three draws the scene once for each frame of the browser, however often the game ticks. */
const frame = async () => {
  await new Promise(requestAnimationFrame)
  game.tick(1 / 60)
}
const view = () => {
  const { view } = game.service('plants')
  if (!view) throw new Error('nothing to draw with')
  return view
}

beforeAll(async () => {
  await game.use(renderModule({ canvas: gpu.canvas, quality: 'high' }))
  const render = game.service('render')
  ;(render.renderer as any).debug.onNodeBuilderCreated = (_: unknown, of: any) => {
    const m = of?.material
    builds.push(m?.isShadowPassMaterial ? `shadow of ${of.object.material.name}` : (m?.name ?? of?.name ?? ''))
  }
  const source = {
    frame: null,
    planetRadius: 6_371_000,
    tile: async (x: number, z: number, size: number, cells: number) => tileFrom(x, z, size, cells, { height: () => 5 }),
    features: async () => [],
  }
  render.view.position.set(0, 7, 0)
  await game.use(landModule({ source }))
  await game.service('land').load(0, 0, 40)
  await game.use(plantsModule({ biome: 'test mixture', reach: 500 }))
  game.tick(1 / 60)
  const plants = game.service('plants')
  // Draw while kinds still arrive, so their geometry has to join buffers that are already in use.
  for (let i = 0; i < 4 || plants.progress < 1; i++) await frame()
  await render.warm()
  await frame()
}, 120_000)

it('needs few shaders and few meshes, however many kinds of plants there are', () => {
  const made = builds.filter(mine)
  // Wood, leaves, their depth, far pictures, grass, and flowers, for the view and shadows, plus culling and taking the pictures.
  expect(made.length, made.join('\n')).toBeLessThanOrEqual(24)
  expect(made).toContain('flora leaves')
  expect(made).toContain('impostor')
  const { stats } = view().scatter
  expect(stats.models).toBeGreaterThanOrEqual(14)
  expect(stats.draws).toBeGreaterThan(90)
  expect(stats.meshes).toBeLessThan(25)
})

it('asks for nothing a device could refuse', () => {
  expect(gpu.pipelines.filter(mine).length).toBeGreaterThan(8)
  expect(gpu.refused).toEqual([])
})

/** What the GPU has of an attribute, in the attribute's own numbers. */
const uploaded = (a: any) => {
  const { bytes } = (game.service('render').renderer as any).backend.get(a).buffer
  return new a.array.constructor(bytes.buffer, 0, a.array.length)
}

it('photographs every tree in its own colors, however many arrive in one frame', () => {
  const { renderer, environment } = game.service('render')
  const { buffer } = looksOf(environment)
  const photos: number[][] = []
  const render = renderer.render
  renderer.render = function (this: typeof renderer, scene: any, camera: any) {
    render.call(this, scene, camera)
    if (!camera.isArrayCamera) return
    const looks = new Set<number>()
    scene.traverse(({ geometry }: any) => {
      if (geometry) looks.add(geometry.getAttribute('gfLook')?.getX(0) ?? geometry.getAttribute('gfBits').getZ(0))
    })
    // The colors that were there when the picture was taken. A black tree would stay black.
    const rows = uploaded(buffer)
    photos.push([...looks].map((n) => rows.subarray(n * 52, n * 52 + 52).reduce((sum: number, v: number) => sum + Math.abs(v), 0)))
  }
  try {
    for (const species of ['maple', 'fir', 'cherry']) view().flora.make(species).model()
  } finally {
    renderer.render = render
  }
  expect(photos).toHaveLength(3)
  for (const sums of photos) for (const sum of sums) expect(sum).toBeGreaterThan(1)
})

it('has sent every plant to the GPU whole', () => {
  const pages = new Map<unknown, any>()
  game.service('render').scene.traverse((o: any) => {
    if (o.name.startsWith('scatter ') && o.visible) pages.set(o.geometry.index, o.geometry)
  })
  expect(pages.size).toBeGreaterThanOrEqual(3)
  for (const g of pages.values()) {
    const used = [g.index, ...['position', 'gfMark', 'gfLook', 'gfBits', 'gfCard', 'gfSheet'].map((k) => g.attributes[k]).filter(Boolean)]
    expect(used.length).toBeGreaterThanOrEqual(4)
    for (const a of used)
      expect(Buffer.compare(Buffer.from(uploaded(a).buffer, 0, a.array.byteLength), Buffer.from(a.array.buffer))).toBe(0)
  }
})

it('repaints a species when its look changes', async () => {
  const look = view().flora.look('oak')
  const table = looksOf(game.service('render').environment)
  const row = () => Array.from(uploaded(table.buffer).slice(table.add(look) * 52, table.add(look) * 52 + 3)) as number[]
  const was = row()
  look.setLeaves({ shade: '#ff0000', base: '#00ff00', light: '#0000ff' })
  await frame()
  expect(was).not.toEqual([1, 0, 0])
  expect(row()).toEqual([1, 0, 0])
})
