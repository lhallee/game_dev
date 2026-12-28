import { landModule, type noisePresets, noiseSource } from '@gf/world'
import { demo } from '../demo.ts'
import { placeHiker } from './lib/hiker.ts'
import { enough, lookFrom, num, params } from './lib/viewpoint.ts'

/** Extra URL parameters: `preset`, `seed`, `hour`, `person=0`, and those of `lib/viewpoint.ts`. */
export default demo({
  title: 'Land at true scale',
  about:
    'An invented mountain range, from the grass at a hiker’s boots to peaks forty kilometers away. Everything is at real size. The planet curves, and distance fades into air.',
  techniques: ['atmospheric-perspective', 'displacement-mapping', 'procedural-noise'],
  async setup(ctx) {
    const { game, render } = ctx
    const preset = (params.get('preset') ?? 'alpine') as keyof typeof noisePresets
    await game.use(landModule({ source: noiseSource({ preset, seed: num('seed', 9) }) }))
    const land = game.service('land')
    render.environment.setTimeOfDay(num('hour', 9.5))
    render.environment.rebuildSky()
    const eye = await lookFrom(ctx, { at: [5813, 5156], up: 2.4, yaw: 15, pitch: 0.03 })
    if (num('person', 1)) {
      // A few steps ahead and to one side, looking out over the land.
      const [ahead, side] = [6.5, -1.7]
      const [x, z] = [
        eye.x + Math.sin(eye.yaw) * ahead + Math.cos(eye.yaw) * side,
        eye.z - Math.cos(eye.yaw) * ahead + Math.sin(eye.yaw) * side,
      ]
      placeHiker(render, 'traveler', x, land.heightAt(x, z), z, -eye.yaw - 0.25)
    }
    await land.settled(enough)
  },
})
