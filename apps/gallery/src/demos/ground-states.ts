import { landModule, noiseSource } from '@gf/world'
import { demo } from '../demo.ts'
import { enough, num, params } from './lib/viewpoint.ts'

/** Extra URL parameters: `hour`. */
export default demo({
  title: 'What magic does to the ground',
  about:
    'From left to right: embers and char, frost, a soaked patch, sudden growth, a trampled ring, and a crater that is also there when you walk into it. Any spell can paint these.',
  techniques: ['element-interplay', 'displacement-mapping', 'procedural-noise'],
  async setup({ game, render, look }) {
    render.environment.setTimeOfDay(num('hour', 17.6))
    render.environment.rebuildSky()
    await game.use(landModule({ source: noiseSource({ preset: 'temperate', seed: 5 }) }))
    const land = game.service('land')
    const [x, z] = (params.get('at') ?? '-1500,-4300').split(',').map(Number)
    await land.load(x, z, 60)
    render.focus.set(x, land.heightAt(x, z), z)
    const g = render.ground
    const spot = (i: number) => [x + (i - 2.5) * 5.4, z + Math.abs(i - 2.5) * 0.9] as const
    land.deform(...spot(5), 2.1, 0.85)
    look([x, land.heightAt(x, z + 11) + 5.2, z + 11.5], [x, land.heightAt(x, z), z + 0.4], 58)
    await land.settled(enough)
    // Only now has the ground's memory moved here. Paint from before that is lost.
    const paint = (i: number, r: number, add: Parameters<typeof g.paint>[3], hard = 0.35) => g.paint(...spot(i), r, add, hard)
    paint(0, 2.4, { char: 1 })
    paint(0, 1.7, { heat: 0.95 }, 0.2)
    paint(1, 2.4, { frost: 1 }, 0.3)
    paint(2, 2.4, { wet: 1 }, 0.4)
    paint(3, 2.4, { growth: 1 }, 0.3)
    paint(4, 2.3, { press: 1 }, 0.6)
  },
})
