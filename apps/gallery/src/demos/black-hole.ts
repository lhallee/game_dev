import { demo } from '../demo.ts'
import { at, loop, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

/** Extra URL parameters: `palette`, and `scale`. */
export default demo({
  title: 'Black hole',
  about:
    'Light bends around a black disk ringed by falling fire, and the back of the ring shows over the top. It pulls in stone, leaves, and air, then collapses and gives everything back at once.',
  techniques: ['screen-space', 'particle-systems', 'magic'],
  shotAt: 3.6,
  async setup(ctx) {
    const { look, render } = ctx
    const query = new URLSearchParams(location.search)
    const palette = query.get('palette') ?? 'fire'
    const scale = Number(query.get('scale') ?? 1.7)
    render.environment.clouds.cover = 0.55
    const vfx = await stage(ctx, { hour: 19.6, bias: 0, figure: false })
    render.add(place(traveler('#59304a', '#e6d0a8'), -1.9, 0, 2.6, 1, -0.25))
    look([-0.6, 1.4, 8.2], [0.5, 4, -8], 56)
    const middle = at(1.2, 5.6, -10)
    loop(ctx, 9.5, () => {
      const hole = vfx.play('singularity', { at: middle, scale, palette, pace: 1 })
      const run = vfx.spawn({ at: middle, seconds: 9, pace: 1 })
      run.force({ look: 'swirl', strength: 7, reach: 9, inward: 0.9, lift: 0.1, core: 1.2, life: 6 })
      run.at(6, () => {
        hole.stop(0.05)
        vfx.play('singularity-collapse', { at: middle, scale, palette, pace: 1 })
      })
    })
  },
})
