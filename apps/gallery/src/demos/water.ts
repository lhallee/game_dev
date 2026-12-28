import { at, Order, Rng, Transform } from '@gf/core'
import { Body, physicsModule } from '@gf/physics'
import { procgenModule, props } from '@gf/procgen'
import { Floats, landModule, noiseSource } from '@gf/world'
import type * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { enough, lookFrom, num } from './lib/viewpoint.ts'

/** Extra URL parameters: `hour`, `wind` in m/s, `ice` (0..1), `seed`, and those of `lib/viewpoint.ts`. */
export default demo({
  title: 'Sea and shore',
  about:
    'Waves driven by the wind, calm in the lee of islands and in the shallows. Foam, light on the bottom, reflections, and barrels that float on the same waves you see.',
  techniques: ['water', 'planar-reflections', 'screen-space', 'normal-maps'],
  async setup(ctx) {
    const { game, render } = ctx
    render.environment.wind.speed = num('wind', 7)
    render.environment.setTimeOfDay(num('hour', 9.2))
    render.environment.rebuildSky()
    await game.use(procgenModule(), physicsModule())
    const surfaces = game.service('surfaces')
    await game.use(landModule({ source: noiseSource({ preset: 'islands', seed: num('seed', 4) }), water: { sea: 'sea' } }))
    const land = game.service('land')
    land.water.frozen = num('ice', 0)
    const { x, z, yaw } = await lookFrom(ctx, { at: [640, 3766], up: 2.1, yaw: 226, pitch: -0.06 })

    // Barrels and crates, adrift.
    const rng = new Rng(3)
    const things: { entity: number; mesh: THREE.Object3D; lift: number }[] = []
    for (let i = 0; i < 9; i++) {
      // Past the breaking waves, where it is deep enough to float.
      const [ahead, side] = [rng.range(13, 36), rng.range(-4, 13)]
      const [bx, bz] = [x + Math.sin(yaw) * ahead + Math.cos(yaw) * side, z - Math.cos(yaw) * ahead + Math.sin(yaw) * side]
      const round = i % 3 !== 0
      const shape = round
        ? ({ kind: 'cylinder', halfHeight: 0.45, radius: 0.33 } as const)
        : ({ kind: 'box', half: [0.39, 0.34, 0.39] as const } as const)
      const entity = game.world.spawn(
        at(bx, (land.waterAt(bx, bz) ?? land.heightAt(bx, bz)) + 0.4, bz, rng.range(0, 6)),
        Body({ shape, density: rng.range(280, 620) }),
        Floats(),
      )
      const mesh = surfaces.mesh(props.make(round ? 'barrel' : 'crate', { seed: i + 1, wear: rng.range(0.2, 0.6), variant: 'closed' }))
      render.add(mesh)
      // Props stand on their origin, and bodies turn about their middle.
      things.push({ entity, mesh, lift: round ? -0.45 : -0.34 })
    }
    game.system('render', Order.render.prepare - 1, 'demo:drift', () => {
      for (const { entity, mesh, lift } of things) {
        const t = game.world.need(entity as never, Transform)
        mesh.quaternion.copy(t.viewQuaternion)
        mesh.position.set(0, lift, 0).applyQuaternion(t.viewQuaternion).add(t.viewPosition)
      }
    })
    await land.settled(enough)
  },
})
