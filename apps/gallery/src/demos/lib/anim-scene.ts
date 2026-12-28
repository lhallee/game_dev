/** A meadow to act in: level in the middle, with hills around it and trees at the back. */
import { animModule } from '@gf/anim'
import { hypot, smoothstep } from '@gf/core'
import { movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { rolling } from './props.ts'
import { field, showroom } from './showroom.ts'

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
    const d = hypot(x, z)
    const far = smoothstep(level, level + 26, d)
    return far * (rolling(x, z, 26, 4) * 1.5 + 0.4) + smoothstep(40, 240, d) * (rolling(x, z, 120, 9) * 13 + 9)
  }
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [level, 1, level] }, new THREE.Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  field(ctx, {
    land,
    cover: o.cover,
    height: o.grass ?? 0.16,
    lush: o.lush ?? '#76983c',
    dry: o.dry ?? '#b9a857',
    earth: o.earth ?? '#8a7355',
  })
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
