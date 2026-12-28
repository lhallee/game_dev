import { procgenModule } from '@gf/procgen'
import { landModule, type noisePresets, noiseSource, plantsModule } from '@gf/world'
import { demo } from '../demo.ts'
import { enough, hikerAhead, lookFrom, num, params } from './lib/viewpoint.ts'

/** Extra URL parameters: `preset`, `seed`, `hour`, `person=0`, and those of `lib/viewpoint.ts`. */
export default demo({
  title: 'Land at true scale',
  about:
    'An invented mountain range, from the grass at a hiker’s boots to peaks forty kilometers away. Everything is at real size. The planet curves, and distance fades into air.',
  techniques: ['atmospheric-perspective', 'displacement-mapping', 'procedural-noise'],
  async setup(ctx) {
    const { game, render } = ctx
    const preset = (params.get('preset') ?? 'alpine') as keyof typeof noisePresets
    await game.use(procgenModule(), landModule({ source: noiseSource({ preset, seed: num('seed', 9) }) }))
    const land = game.service('land')
    render.environment.setTimeOfDay(num('hour', 9.5))
    render.environment.rebuildSky()
    const eye = await lookFrom(ctx, { at: [5813, 5156], up: 2.4, yaw: 15, pitch: 0.03 })
    hikerAhead(ctx, eye)
    await land.settled(enough)
    if (params.get('plants') !== '0') await game.use(plantsModule({ biome: 'alpine', seed: 5 }))
    await game.maybe('plants')?.settled()
  },
})
