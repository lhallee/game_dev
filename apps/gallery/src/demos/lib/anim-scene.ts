/** A meadow to act in: level in the middle, with hills around it and trees at the back. */
import { animModule } from '@gf/anim'
import { simplex2, smoothstep } from '@gf/core'
import { movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import { SurfaceMaterial } from '@gf/render'
import { positionWorld } from '@gf/render/tsl'
import { Grass, GrassMap, grassFloor } from '@gf/world'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { rolling } from './props.ts'
import { showroom } from './showroom.ts'

export interface MeadowStage {
  /** Direction to the sun. */
  sun: [number, number, number]
  hour?: number
  /** Meters around the middle that are perfectly level. */
  level?: number
  /** Where grass grows, 0..1. Bare earth elsewhere. */
  cover?: (x: number, z: number) => number
  /** Height of the grass in meters. */
  grass?: number
  lush?: string
  dry?: string
  earth?: string
  /** Trees as [x, z, height, seed]. */
  trees?: [number, number, number, number][]
  season?: 'spring' | 'summer' | 'autumn' | 'winter'
  /** Meters per second. */
  wind?: number
  /** Share of the sky that is cloud. */
  clouds?: number
}

export const still = new URLSearchParams(location.search).has('shot')

export async function meadowStage(ctx: DemoContext, o: MeadowStage) {
  const { game, render } = ctx
  await game.use(physicsModule(), movementModule(), procgenModule(), animModule())
  const level = o.level ?? 9
  const land = (x: number, z: number) => {
    const d = Math.hypot(x, z)
    const far = smoothstep(level, level + 26, d)
    return far * (rolling(x, z, 26, 4) * 1.5 + 0.4) + smoothstep(40, 240, d) * (rolling(x, z, 120, 9) * 13 + 9)
  }
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [level, 1, level] }, new THREE.Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  meadow(ctx, o, land)
  const flora = new Flora(render)
  for (const [x, z, tall, seed] of o.trees ?? []) {
    const plant = flora.make('maple', { seed, season: o.season ?? 'summer', age: 1 })
    const tree = plant.mesh()
    tree.scale.setScalar(tall / plant.height)
    tree.position.set(x, land(x, z) - 0.05, z)
    tree.rotation.y = seed * 1.7
    render.add(tree)
  }
  const e = render.environment
  e.setTimeOfDay(o.hour ?? 16)
  e.sunDirection.set(...o.sun).normalize()
  e.clouds.cover = o.clouds ?? 0.36
  e.wind.speed = o.wind ?? 2.5
  e.rebuildSky()
  return { ...showroom(ctx), land, anim: game.service('anim'), movement: game.service('movement') }
}

/** Grass and the ground under it, out to the hills. Filled in at once, so that pictures taken right away have no holes. */
function meadow({ render }: DemoContext, o: MeadowStage, land: (x: number, z: number) => number) {
  const [green, straw, bare] = [o.lush ?? '#76983c', o.dry ?? '#b9a857', o.earth ?? '#8a7355'].map((c) => new THREE.Color(c))
  const map = new GrassMap(render, {
    height: land,
    look(x, z, out) {
      const n = simplex2(x / 37, z / 37, 3) * 0.5 + simplex2(x / 11, z / 11, 8) * 0.25 + 0.4
      const k = o.cover?.(x, z) ?? 1
      out.color.copy(bare).lerp(green, smoothstep(0.1, 0.7, k))
      out.color.lerp(straw, smoothstep(0.4, 1.1, n) * 0.6 * smoothstep(0.1, 0.7, k))
      out.amount = k
      out.tall = (0.75 + n * 0.5) * (0.5 + 0.5 * k)
      out.dry = smoothstep(0.3, 1.1, n) * 0.4
      out.flowers = smoothstep(0.7, 0.2, n)
    },
  })
  map.settle(0, 0)
  new Grass(render, map, { height: o.grass ?? 0.16 })
  // Soil barely shines.
  const m = new SurfaceMaterial({ roughness: 0.95, specularIntensity: 0.15, traits: { rim: 0, wrap: 0.3 } })
  m.colorNode = grassFloor(render, map.sample(positionWorld.xz))
  const g = new THREE.PlaneGeometry(2, 2, 200, 200).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    // Vertices crowd toward the middle, where the camera is.
    const [x, z] = [p.getX(i), p.getZ(i)].map((u) => Math.sign(u) * Math.abs(u) ** 2.2 * 700)
    p.setXYZ(i, x, land(x, z), z)
  }
  g.computeVertexNormals()
  const ground = new THREE.Mesh(g, m)
  ground.receiveShadow = true
  render.add(ground)
}
