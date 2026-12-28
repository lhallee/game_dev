import { hash01, hypot, simplex2, smoothstep } from '@gf/core'
import { type Building, type BuildingOptions, buildings, makeModel, type PropOptions, procgenModule, props, type V3 } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { place, rolling, traveler } from './lib/props.ts'
import { field, showroom } from './lib/showroom.ts'

const q = new URLSearchParams(location.search)

/** The middle of the street, which bends so the houses at the far end close the view. */
const bend = (z: number) => 2.6 * Math.sin(Math.max(0, -z - 6) * 0.035) ** 2 * 3
const HALF = 3.5
const rise = (z: number) => smoothstep(-8, -62, z) * 3.4

/** One lot: which style, how far down the street, which side, and how much garden in front. */
interface Lot extends Partial<BuildingOptions> {
  style: string
  z: number
  side: -1 | 1
  back?: number
}
const street: Lot[] = [
  { style: 'inn', z: -4, side: -1, seed: 4 },
  { style: 'painted-houses', z: -20.8, side: -1, seed: 3 },
  { style: 'cottage', z: -36, side: -1, seed: 6, back: 1 },
  { style: 'plank-house', z: -47.5, side: -1, seed: 2, back: 1.4 },
  { style: 'painted-houses', z: -5.5, side: 1, seed: 9 },
  { style: 'workshop', z: -23, side: 1, seed: 5, back: 0.4 },
  { style: 'cottage', z: -36, side: 1, seed: 11, back: 0.8 },
  { style: 'townhouses', z: -49, side: 1, seed: 8 },
]
/** Every style in one valley, each in its own corner. */
const valley: [style: string, x: number, z: number, yaw: number][] = [
  ['keep', 0, -78, Math.PI],
  ['round-tower', 21, -73, Math.PI + 0.3],
  ['chapel', -24, -64, Math.PI - 0.4],
  ['painted-houses', -9, -44, Math.PI - 0.12],
  ['inn', 12.5, -45, Math.PI + 0.25],
  ['cottage', -29, -37, Math.PI - 0.7],
  ['plank-house', 29, -41, Math.PI + 0.6],
  ['workshop', 45, -52, Math.PI + 0.5],
  ['villa', 46, -29, Math.PI + 0.8],
  ['adobe-house', -46, -50, Math.PI - 0.6],
  ['barn', -48, -27, Math.PI - 0.9],
  ['paper-house', -21, -15, Math.PI - 0.5],
  ['stilt-house', 25, -21, Math.PI + 0.7],
  ['longhall', 7, -20, Math.PI + 0.35],
  ['log-cabin', -36, -7, Math.PI - 0.9],
  ['turf-house', 39, -7, Math.PI + 1],
  ['bark-longhouse', -15, 3.5, Math.PI - 1],
  ['bark-lodge', -5.6, -3.4, Math.PI - 0.3],
  ['watchtower', 17.5, -2.5, Math.PI + 0.5],
  ['bell-tower', -37, -61, Math.PI - 0.5],
  ['market-stall', 6.2, 1.2, Math.PI + 0.4],
]

export default demo({
  title: 'Modular facades',
  about:
    'Every house is built from a floor plan, a list of parts, and a seed: walls, doors, windows, braces, dormers, and roofs. Double-click to build the street again. Add &show=valley to see every style.',
  techniques: ['modular-facades', 'pbr-textures', 'procedural-instancing'],
  shotAt: 0.2,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule())
    const { put, light, floor } = showroom(ctx)
    const { environment: env } = render
    const flora = new Flora(render)
    const all = q.get('show') === 'valley'
    const height = (x: number, z: number) => {
      const far = hypot(x, z + 30)
      const hills = smoothstep(75, 420, far) * (30 + rolling(x, z, 190, 5) * 40)
      if (all) return smoothstep(-28, -74, z) * 9 * smoothstep(40, 12, Math.abs(x)) + rolling(x, z, 60, 3) * 0.5 + hills
      return rise(z) + smoothstep(9, 60, Math.abs(x)) * rolling(x, z, 70, 2) * 2 + hills
    }

    if (all) {
      const spots = valley.map(([style, x, z, yaw], i) => {
        const b = buildings.make({ style, seed: Number(q.get('seed') ?? 1) + i })
        put(b, x, z, { y: height(x, z) - 0.05, yaw })
        return { x, z, r: Math.max(b.width, b.depth) * 0.62 }
      })
      const trail = (x: number, z: number) => {
        const main = Math.abs(x - Math.sin(z * 0.06) * 5)
        const ring = Math.abs(hypot(x, (z + 26) * 1.25) - 27)
        return Math.min(main, ring)
      }
      field(ctx, {
        land: height,
        reach: 90,
        cover: (x, z) =>
          Math.min(
            smoothstep(0.9, 1.7, trail(x, z) + simplex2(x / 3, z / 3, 1) * 0.3),
            ...spots.map((s) => smoothstep(s.r - 0.6, s.r + 0.8, hypot(x - s.x, z - s.z))),
          ),
      })
      for (let i = 0; i < 46; i++) {
        const a = i * 2.39996
        const r = 58 + hash01(i, 1) * 46
        const [x, z] = [Math.cos(a) * r, Math.sin(a) * r * 0.9 - 34]
        if (z > 0 && Math.abs(x) < 34) continue
        const tree = flora.make(['oak', 'linden', 'birch', 'white pine', 'maple'][i % 5], { seed: (i % 3) + 1 }).mesh(1)
        render.add(place(tree, x, height(x, z) - 0.1, z, 0.85 + hash01(i, 2) * 0.35, i))
      }
      env.setTimeOfDay(Number(q.get('hour') ?? 16.2))
      env.clouds.cover = 0.34
      env.rebuildSky()
      look([6, 25, 44], [0, 3.5, -30], 44)
      return
    }

    // --- the street ---
    const town = new THREE.Group()
    render.add(town)
    let round = Number(q.get('seed') ?? 0)
    const build = () => {
      for (const o of [...town.children]) o.removeFromParent()
      for (const { z, side, back = 0, seed, ...lot } of street) {
        const b: Building = buildings.make({ ...lot, seed: Number(seed) + round * 31 })
        // Rows run along the street; houses with their gable to the street are turned by their own style.
        const x = bend(z) + side * (HALF + 0.9 + back + b.depth / 2)
        const o = put(b, x, z, { y: rise(z) - 0.04, yaw: side * (Math.PI / 2) })
        town.attach(o)
      }
      const chapel = buildings.make({ style: 'chapel', seed: 5 + round * 31 })
      town.attach(put(chapel, bend(-78) - 0.5, -80, { y: rise(-80) - 0.05, yaw: Math.PI + 0.14 }))
    }
    build()

    // Cobbles between two rows of curb stones.
    const road = floor('cobble', 1, 1, { breakup: 'full' })
    road.geometry.dispose()
    road.geometry = ribbon(HALF)
    const curbs = makeModel(
      (b) => {
        b.use({ surface: 'cut-stone', bevel: 0.02, loose: 0.01 })
        for (const s of [-1, 1])
          for (let i = 0; i < 74; i++) {
            const z = 11 - i * 1.02
            const to: V3 = [bend(z - 1) + s * (HALF + 0.1), rise(z - 1) + 0.06, z - 1]
            b.beam([bend(z) + s * (HALF + 0.1), rise(z) + 0.06, z], to, 0.26, 0.2, { front: [0, 1, 0] })
          }
      },
      { seed: 2, collide: 'none', lods: false, small: [0, 0] },
    )
    put(curbs, 0, 0, { lods: false })
    for (const s of [-1, 1]) {
      const walk = floor('cut-stone', 1, 1, { breakup: 'macro' })
      walk.geometry.dispose()
      walk.geometry = ribbon(0.75, s * (HALF + 0.92), 0.09)
    }
    field(ctx, {
      land: (x, z) => height(x, z) - 0.05,
      reach: 60,
      cover: (x, z) => smoothstep(HALF + 1.2, HALF + 2.4, Math.abs(x - bend(z)) + simplex2(x / 2, z / 2, 4) * 0.2),
    })

    // --- people's things ---
    const thing = (name: string, x: number, z: number, o: PropOptions & { yaw?: number; y?: number } = {}) => {
      const { yaw = 0, y = 0, ...rest } = o
      const model = props.make(name, { seed: Math.round(x * 7 + z * 13), ...rest })
      return { model, object: put(model, x, z, { yaw, y: rise(z) + y }) }
    }
    const stall = buildings.make({ style: 'market-stall', seed: 7 })
    put(stall, 2.05, -11.4, { y: rise(-11), yaw: Math.PI / 2 + 0.12 })
    thing('cart', -1.9, -15.2, { variant: 'hay', yaw: 0.35 })
    thing('barrel', -3.0, -8.2, {})
    thing('barrel', -2.75, -7.5, { variant: 'open' })
    thing('crate', -3.0, -6.6, { yaw: 0.3 })
    thing('basket', -2.6, -6.05, { variant: 'full' })
    thing('sack', 3.0, -8.9, {})
    thing('sack', 2.8, -8.3, {})
    thing('bench', 3.15, -17.2, { yaw: Math.PI / 2 })
    thing('well', bend(-60) - 0.6, -61, { yaw: 0.3 })
    thing('signpost', 3.2, 3.1, { yaw: -0.5 })
    thing('wheelbarrow', -2.5, -27, { yaw: 1.9 })
    for (const [x, z, side] of [
      [-3.1, -1.6, -1],
      [3.1, -19.5, 1],
      [-3.1, -31, -1],
      [3.1, -44, 1],
    ]) {
      const post = thing('lamp-post', bend(z) + x, z, { variant: 'iron', yaw: side * (Math.PI / 2) * -1 })
      light(post.model, post.object, { gain: 1.6, reach: 12, glow: 0.45 })
    }
    for (const [z, y, seed] of [
      [-9.5, 5.6, 1],
      [-26, 5.9, 2],
      [-41, 6.4, 3],
    ]) {
      const b = props.make('bunting', { seed, length: 9.6 } as PropOptions)
      put(b, bend(z), z, { y: rise(z) + y })
    }
    const walkers = [
      ['#7c3f38', '#e9dcc0', -0.7, -10.5, 2.6],
      ['#3f5f7c', '#efe2c4', 0.2, -10.1, -0.6],
      ['#5c6b3a', '#e9dcc0', 1.4, -25.5, 0.4],
      ['#6b4a78', '#efe2c4', -1.2, -38, 3.4],
    ] as const
    for (const [cloak, trim, x, z, yaw] of walkers) render.add(place(traveler(cloak, trim), bend(z) + x, rise(z), z, 1, yaw))
    for (const [species, x, z, seed, k] of [
      ['linden', -12, -66, 2, 1],
      ['oak', 15, -64, 3, 0.9],
      ['birch', 22, -30, 1, 1],
      ['maple', -21, -31, 2, 1],
      ['linden', 26, -8, 4, 1],
    ] as const)
      render.add(place(flora.make(species, { seed }).mesh(1), x, height(x, z) - 0.1, z, k, seed))
    for (let i = 0; i < 40; i++) {
      const a = Math.PI * (0.12 + 0.76 * hash01(i, 3))
      const r = 110 + hash01(i, 4) * 170
      const [x, z] = [Math.cos(a) * r, -Math.sin(a) * r - 10]
      render.add(place(flora.make(['white pine', 'oak', 'birch'][i % 3], { seed: (i % 2) + 1 }).mesh(2), x, height(x, z), z, 1.1, i))
    }

    env.setTimeOfDay(Number(q.get('hour') ?? 17.7))
    // The last of the sun, straight down the street from behind the chapel.
    if (!q.has('hour')) env.sunDirection.set(-0.2, 0.04, -1).normalize()
    env.clouds.cover = 0.42
    env.fog.dust = 0.002
    env.setWeather({ wetness: 0.35 })
    env.exposureBias = 0.4
    env.rebuildSky()
    look([0.55, 1.95, 9.4], [-0.15, 3.0, -14], 50)
    render.canvas.addEventListener('dblclick', () => {
      round++
      build()
    })
  },
})

/** A strip that follows the street. */
function ribbon(half: number, off = 0, up = 0.02): THREE.BufferGeometry {
  const n = 70
  const g = new THREE.PlaneGeometry(1, 1, 4, n).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const z = -29 + p.getZ(i) * 84
    const across = p.getX(i) * 2
    // Crowned in the middle, so rain runs to the sides.
    p.setXYZ(i, bend(z) + off + across * half, rise(z) + up + (1 - across * across) * 0.05 * Math.min(1, half / 3), z)
  }
  g.computeVertexNormals()
  return g
}
