import { demo } from '../demo.ts'
import { at, loop, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

/** Extra URL parameters: `fx` for one of `firecracker`, `explosion`, `meteor`, `mushroom-cloud`, and `scale`. */
export default demo({
  title: 'Explosions',
  about:
    'A firecracker, a bomb, and the end of a city, timed to peak together. Each goes white flash, rolling fireball, black smoke, and embers, and larger ones move more slowly.',
  techniques: ['particle-systems', 'hit-stop'],
  shotAt: 8.15,
  async setup(ctx) {
    const { look, render } = ctx
    const query = new URLSearchParams(location.search)
    const vfx = await stage(ctx, { hour: 19.3, bias: -0.2, figure: false })
    const one = query.get('fx')
    if (one) {
      const scale = Number(query.get('scale') ?? { firecracker: 1, explosion: 1.5, meteor: 1.1, 'mushroom-cloud': 14 }[one] ?? 1)
      const far = one === 'mushroom-cloud' ? 34 * scale : (vfx.library.get(one)?.reach ?? 5) * scale * 1.6
      render.add(place(traveler(), -1.6, 0, 2.4, 1, 0.2))
      look([0, 1.6, 6.5], [0, far * 0.2, -far], 56)
      loop(ctx, 9, () => void vfx.play(one, { at: at(0, 0, 1 - far), scale }))
      return
    }
    render.add(place(traveler(), -2.1, 0, 1.4, 1, -0.5))
    look([0.6, 1.5, 7.4], [0.4, 3.3, -8], 60)
    loop(ctx, 16, () => {
      vfx.play('mushroom-cloud', { at: at(150, 0, -560), scale: 17 })
      const later = vfx.spawn({ at: at(0, 0, 0), seconds: 9, pace: 1 })
      later.at(7.62, () => vfx.play('explosion', { at: at(-1.6, 0, -13), scale: 1.5 }))
      later.at(8.02, () => vfx.play('firecracker', { at: at(1.9, 0.05, 2.1), scale: 0.8 }))
    })
  },
})
