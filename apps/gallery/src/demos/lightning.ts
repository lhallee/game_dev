import { demo } from '../demo.ts'
import { at, loop, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

/** Extra URL parameter: `palette`, such as `crimson` or `light`. */
export default demo({
  title: 'Lightning',
  about:
    'A thin leader feels its way down, then the sky cracks: a white core inside a colored glow, forked, and struck again along new paths. Arcs crawl over the ground and leap from stone to stone.',
  techniques: ['magic', 'particle-systems'],
  shotAt: 2.31,
  async setup(ctx) {
    const { look, render } = ctx
    const palette = new URLSearchParams(location.search).get('palette') ?? 'lightning'
    const env = render.environment
    env.clouds.cover = 1
    env.clouds.density = 1.9
    env.wind.speed = 8
    env.fog.density = 0.0025
    env.setWeather({ wetness: 1 })
    const vfx = await stage(ctx, { hour: 19.5, bias: 0.1, figure: false, stones: true })
    vfx.weather.set({ rain: 0.6, storm: 0.7, mist: 0.25 }, 0)
    render.add(place(traveler('#3a3f63', '#cfd6ee'), -2.7, 0, 2.2, 1, -0.35))
    const hand = at(-2.35, 1.95, 1.9)
    const stones = [at(-5.4, 2.2, -7.6), at(0.4, 2.6, -9.4), at(6.3, 2.1, -7.2), at(9.2, 1.7, -2.6)]
    vfx
      .spawn({ at: hand, palette, seconds: Number.POSITIVE_INFINITY })
      .flare({ style: 'star', size: 0.9 })
      .flare({ size: 1.1, glow: 0.7 })
      .light({ bright: 0.6, reach: 5, flicker: 0.6 })
    look([-0.4, 1.35, 7.6], [0.7, 3.1, -6], 60)
    loop(ctx, 3.2, () => {
      const run = vfx.spawn({ at: hand, palette, seconds: 3 })
      // It jumps from stone to stone, and each jump takes a moment.
      const path = [hand, ...stones]
      for (let i = 0; i + 1 < path.length; i++)
        run.at(1.72 + i * 0.09, () => void vfx.play('chain-lightning', { at: path[i], target: path[i + 1], palette, scale: 1.25 }))
      run.at(0.5, () => vfx.play('lightning-strike', { at: at(13, 0, -22), palette, scale: 1.2 }))
      run.at(1.98, () => vfx.play('lightning-strike', { at: at(2.2, 0, -5.4), palette, scale: 1.15 }))
    })
  },
})
