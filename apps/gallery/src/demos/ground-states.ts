import { hypot } from '@gf/core'
import { procgenModule } from '@gf/procgen'
import { landModule, noiseSource, plantsModule } from '@gf/world'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { placeHiker } from './lib/hiker.ts'
import { labels } from './lib/labels.ts'
import { enough, num, params } from './lib/viewpoint.ts'

/** Extra URL parameters: `hour`. */
export default demo({
  title: 'What magic does to the ground',
  about:
    'Fire leaves embers and char, frost whitens every blade, rain soaks in, magic makes things grow, and feet press grass flat. A crater is really there: you can walk into it. Any spell can paint these, and grass, snow, and water answer.',
  techniques: ['element-interplay', 'displacement-mapping', 'procedural-noise'],
  async setup(ctx) {
    const { game, render, look } = ctx
    render.environment.setTimeOfDay(num('hour', 9.2))
    render.environment.clouds.cover = 0.3
    render.environment.rebuildSky()
    await game.use(procgenModule(), landModule({ source: noiseSource({ preset: 'temperate', seed: 5 }) }))
    const land = game.service('land')
    const [x, z] = (params.get('at') ?? '-1500,-4300').split(',').map(Number)
    await land.load(x, z, 60)
    render.focus.set(x, land.heightAt(x, z), z)
    const g = render.ground
    const spot = (i: number) => [x + ((i % 3) - 1) * (i < 3 ? 5.4 : 6.4), z + (i < 3 ? 2.2 : -4.2)] as const
    land.deform(...spot(5), 2.3, 1.1)
    look([x, land.heightAt(x, z + 9.4) + 5, z + 9.4], [x, land.heightAt(x, z), z - 0.6], 54)
    placeHiker(render, 'traveler', x + 3.2, land.heightAt(x + 3.2, z - 3.2), z - 3.2, 2.4)
    await land.settled(enough)
    // Grass everywhere, and nothing taller where it would stand in the way.
    const keepOut = (px: number, pz: number, radius: number) => radius > 0 && hypot(px - x, pz - z) < 24
    await game.use(plantsModule({ biome: 'prairie', seed: 5, keepOut, grass: { height: 0.2 } }))
    await game.service('plants').settled()
    // Only now has the ground's memory moved here. Paint from before that is lost.
    const say = labels(ctx)
    const paint = (i: number, name: string, r: number, add: Parameters<typeof g.paint>[3], hard = 0.35) => {
      const [px, pz] = spot(i)
      if (r) g.paint(px, pz, r, add, hard)
      if (name) say(name, new THREE.Vector3(px, land.heightAt(px, pz + 2.9), pz + 2.9))
    }
    paint(0, 'Fire', 2.5, { char: 1 })
    paint(0, '', 1.7, { heat: 0.95 }, 0.2)
    paint(1, 'Frost', 2.5, { frost: 1 }, 0.3)
    paint(2, 'Water', 2.5, { wet: 1 }, 0.4)
    paint(3, 'Growth', 2.5, { growth: 1 }, 0.5)
    // Trodden round and round. Grass is pale where it leans away from the eye, and dark where it leans toward it.
    const [wx, wz] = spot(4)
    for (let k = 0; k < 64; k++) {
      const a = k * 0.62
      const out = 0.4 + (k / 64) * 1.9
      g.paint(wx + Math.cos(a) * out, wz + Math.sin(a) * out, 0.7, { press: 1, push: [-Math.sin(a), Math.cos(a)] }, 0.6)
    }
    paint(4, 'Weight', 0, {})
    paint(5, 'Impact', 2.3, { char: 0.8, press: 1 }, 0.5)
    paint(5, '', 4.2, { press: 0.9, push: 'out' }, 0.4)
  },
})
