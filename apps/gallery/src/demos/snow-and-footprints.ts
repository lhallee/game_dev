import { hypot } from '@gf/core'
import { physicsModule } from '@gf/physics'
import { landModule, noiseSource } from '@gf/world'
import { demo } from '../demo.ts'
import { placeHiker } from './lib/hiker.ts'
import { enough, num, params } from './lib/viewpoint.ts'

/** Extra URL parameters: `hour`, `snow` (0..1), and `season`. */
export default demo({
  title: 'Snow and footprints',
  about:
    'Snow settles on level ground first, fills hollows, and slides off what is steep. Boots press sharp prints into it, a dragged sled leaves furrows, and fire melts it to wet ground.',
  techniques: ['displacement-mapping', 'normal-maps', 'procedural-noise'],
  async setup({ game, render, look }) {
    const env = render.environment
    env.setTimeOfDay(num('hour', 8.6))
    env.setWeather({ snow: num('snow', 0.85) })
    env.rebuildSky()
    await game.use(physicsModule())
    await game.use(landModule({ source: noiseSource({ preset: 'alpine', seed: 9 }), palette: 'winter', water: { inland: 'glacial' } }))
    const land = game.service('land')
    const prints = land.view?.prints
    const [x, z] = (params.get('at') ?? '1875,2695').split(',').map(Number)
    await land.load(x, z, 60)
    render.focus.set(x, land.heightAt(x, z), z)

    // A walk that wanders in from the right and ends where the walker stands.
    const path = (t: number) => ({ x: x + 11 * Math.sin(t * 2.1) * t + t * 3, z: z - 4 + t * 17 })
    let left = false
    for (let t = 1.35; t > 0.02; ) {
      const [a, b] = [path(t), path(t - 0.01)]
      const step = hypot(b.x - a.x, b.z - a.z)
      const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z))
      left = !left
      const side = left ? -0.11 : 0.11
      prints?.stamp(a.x + Math.cos(yaw) * side, a.z - Math.sin(yaw) * side, yaw + side * 0.9)
      t -= (0.01 * 0.66) / step
    }
    // Two runners of a sled.
    for (let i = 0; i < 90; i++) {
      const at = (k: number) => ({ x: x - 9 + k * 0.17 + Math.sin(k * 0.045) * 2, z: z + 14 - k * 0.32 })
      const [a, b] = [at(i), at(i + 1)]
      for (const o of [-0.28, 0.28]) prints?.line(a.x + o, a.z, b.x + o, b.z, 0.09, 0.07)
    }
    land.deform(x + 5.5, z - 3.5, 1.7, 0.5)

    placeHiker(render, 'traveler', path(0).x, land.heightAt(path(0).x, path(0).z) - 0.03, path(0).z, 0.25)
    const from = { x: x + 0.6, z: z + 6.5 }
    look([from.x, land.heightAt(from.x, from.z) + 1.75, from.z], [x + 0.2, land.heightAt(x, z) + 0.75, z - 6], 58)
    await land.settled(enough)
    // Where a campfire burned. The ground's memory has only now moved here, and paint from before that is lost.
    render.ground.paint(x - 3.4, z - 1.5, 1.5, { heat: 0.75, char: 0.7 }, 0.35)
    render.ground.paint(x - 3.4, z - 1.5, 2.6, { wet: 0.7 }, 0.2)
  },
})
