import { smoothstep } from '@gf/core'
import { type Builder, greeble, type Model, makeModel, procgenModule, rocks, type V2 } from '@gf/procgen'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { land, place, rolling, traveler } from './lib/props.ts'
import { facing, showroom } from './lib/showroom.ts'
import { pool } from './lib/water.ts'

const q = new URLSearchParams(location.search)

/** The plain block under all of the detail: a stepped foot, a tall shaft, and a shouldered head. */
const block = (surface: string, tint: string, tall: number) => (b: Builder) => {
  b.use({ surface, tint, bevel: 0.05, wear: 0.6 })
  b.box([6.4, 1.1, 4.2], { from: 'base', top: [0.97, 0.96] })
  b.box([5.5, 0.9, 3.4], { from: 'base', at: [0, 1.1, 0], top: [0.97, 0.96] })
  b.box([4.6, tall, 2.5], { from: 'base', at: [0, 2, 0], top: [0.93, 0.9], bevel: 0.07 })
  b.box([4.9, 0.7, 2.8], { from: 'base', at: [0, 2 + tall, 0] })
  const shoulder: V2[] = [
    [-1.9, 0],
    [1.9, 0],
    [1.15, 1.5],
    [-1.15, 1.5],
  ]
  b.extrude(shoulder, 1.9, { at: [0, 2.7 + tall, 0], bevel: 0.05 })
}

/** Left to right: the bare block, then the same block in each style. */
const towers: { style?: string; surface: string; tint: string; x: number; z: number; tall: number; density: number; scale?: number }[] = [
  { surface: 'concrete', tint: '#e8e2d6', x: -12.9, z: -1.2, tall: 7.4, density: 0 },
  { style: 'masonry', surface: 'cut-stone', tint: '#efe4cf', x: -7.6, z: -3.2, tall: 8.6, density: 0.75, scale: 1.5 },
  { style: 'runes', surface: 'basalt', tint: '#b9c0d0', x: 0, z: -6.4, tall: 10.6, density: 0.75, scale: 1.6 },
  { style: 'pipes', surface: 'plate', tint: '#c98f5a', x: 7.6, z: -3.2, tall: 8.6, density: 0.8, scale: 1.4 },
  { style: 'panels', surface: 'plate', tint: '#dfe6ee', x: 12.9, z: -1.2, tall: 7.4, density: 0.8, scale: 1.4 },
]

export default demo({
  title: 'Greebling',
  about:
    'One plain block, five ways: bare, then dressed by greeble() in masonry, runes, pipes, and panels. It finds the flat faces of any mesh and covers them with small instanced parts. Try &density=0.3 or &seed=7.',
  techniques: ['greebling', 'procedural-instancing', 'gpu-instancing'],
  shotAt: 0.6,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule())
    const { put, lamp } = showroom(ctx)
    const surfaces = game.service('surfaces')
    const { environment: env } = render
    const seed = Number(q.get('seed') ?? 3)
    const share = Number(q.get('density') ?? 1)

    for (const t of towers) {
      const base: Model = makeModel(block(t.surface, t.tint, t.tall), { seed: 2, collide: 'none', lods: false })
      const object = put(base, t.x, t.z, { yaw: facing(t.x, t.z, 0, 21), y: -0.35, lods: false })
      if (!t.style) continue
      const details = greeble(base, { style: t.style, density: t.density * share, seed, scale: t.scale })
      const cover = surfaces.copies(details.parts, { distance: 60 })
      cover.position.copy(object.position)
      cover.rotation.copy(object.rotation)
      render.add(cover)
      // The brightest lamps on the near side light their surroundings. The rest only shine.
      const lights = details.anchors
        .filter((a) => a.kind === 'light')
        .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
        .map((a) => ({ a, at: new THREE.Vector3(...a.at).applyMatrix4(object.matrixWorld) }))
        .filter((l) => l.at.z > t.z + 0.5)
      for (const { a, at } of lights.slice(0, 2)) lamp(at, a.color ?? '#ffb66b', (a.power ?? 1) * 1.6, { reach: 8, glow: 0.5 })
    }
    // Light from the carved seal spills onto the water and the traveler.
    lamp(new THREE.Vector3(0, 6.2, -2.6), '#59c8ff', 9, { reach: 20, glow: 0.35 })

    // --- a drowned plain ---
    pool(render, { y: 0, size: 1600, tint: '#20343c', roughness: 0.05, ripple: 0.7, height: 0.02 })
    const height = (x: number, z: number) => {
      const far = Math.hypot(x, z - 10)
      return smoothstep(70, 420, far) * (26 + rolling(x, z, 170, 4) * 60) * smoothstep(60, -80, z) - 1.6 + rolling(x, z, 22, 7) * 1.1
    }
    render.add(land({ size: 1500, segments: 200, height, grass: '#5d7048', dry: '#8b8a58', rock: '#70727a' }))
    for (const [x, z, size, n] of [
      [-4.6, 6.2, 1.5, 3],
      [5.6, 4.6, 1.1, 5],
      [-9.6, 7.4, 2.1, 8],
      [10.4, 8.0, 1.7, 9],
      [3.9, 9.4, 0.7, 12],
    ])
      put(rocks.make({ kind: 'boulder', size, seed: n, surface: 'basalt' }), x, z, { y: -0.2, yaw: n })
    render.add(place(traveler('#8a3b34', '#efe2c4'), 0.7, -0.03, 5.6, 1.05, 0.12))
    put(rocks.make({ kind: 'slab', size: 1.5, seed: 4, surface: 'stone' }), 0.7, 5.6, { y: -0.36, yaw: 0.7 })

    env.setTimeOfDay(Number(q.get('hour') ?? 18.35))
    env.clouds.cover = 0.45
    env.fog.density = 0.0022
    env.fog.height = 60
    env.fog.dust = 0.004
    env.rebuildSky()
    look([0.4, 1.7, 20.5], [0, 5.4, -4], 46)
  },
})
