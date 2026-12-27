import { type Effect, runeDesigns } from '@gf/vfx'
import { demo } from '../demo.ts'
import { at, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

/** Colors that suit each design. Any design works in any palette. */
const colors: Record<string, string> = {
  spark: 'fire',
  seal: 'arcane',
  sun: 'light',
  snow: 'frost',
  storm: 'lightning',
  abyss: 'void',
  bloom: 'nature',
  gate: 'crimson',
  dial: 'gold',
}

/** Extra URL parameters: `t=designs` for all of them side by side, or `design` and `palette` for one. */
export default demo({
  title: 'Rune circles',
  about:
    'Circles drawn from data: rings, bands of writing, stars, and spokes that draw themselves on and turn against each other. The same shader makes one in a palm, a seal that hugs the ground, and one that fills the sky.',
  techniques: ['magic'],
  shotAt: 3.2,
  async setup(ctx) {
    const { look, render } = ctx
    const query = new URLSearchParams(location.search)
    const one = query.get('design')
    const sheet = query.get('t') === 'designs'
    const vfx = await stage(ctx, { hour: 20.4, bias: -0.3, figure: false, stones: !sheet && !one })
    const forever = Number.POSITIVE_INFINITY
    const board = (design: string, x: number, y: number, r: number, palette = colors[design]) =>
      vfx
        .spawn({ at: at(x, y, 0), seconds: forever, palette })
        .rune({ design, up: [0, 0, 1], radius: r, enter: 1.4 })
        .light({ bright: 0.4, reach: r * 3 })

    if (one) {
      board(one, 0, 2.6, 2.1, query.get('palette') ?? undefined)
      look([0, 2.5, 6.2], [0, 2.55, 0], 48)
      return
    }
    if (sheet) {
      runeDesigns.forEach((d, i) => void board(d.id, ((i % 5) - (i < 5 ? 2 : 1.5)) * 2.7, i < 5 ? 4.25 : 1.55, 1.2))
      look([0, 2.9, 11.6], [0, 2.9, 0], 40)
      return
    }

    // Someone very small, calling something very large.
    render.add(place(traveler('#2c3550', '#d9c58f'), 0, 0, 1.6, 1, 0))
    vfx
      .spawn({ at: at(0.05, 1.42, 0.95), seconds: forever, palette: 'light' })
      .rune({ design: 'spark', up: [0, 0, 1], radius: 0.34, enter: 0.5 })
      .rune({ design: 'dial', up: [0, 0, 1], at: [0, 0, -0.16], radius: 0.22, enter: 0.7, spin: -2 })
      .light({ bright: 0.5, reach: 3 })
    const middle = at(0, 0, -8)
    vfx.play('ritual', { at: middle, scale: 1.55, palette: 'arcane', pace: 1 })
    vfx
      .spawn({ at: middle, seconds: forever, palette: 'arcane' })
      .rune({ design: 'seal', radius: 9.5, ground: true, enter: 1.8, fill: 0.12, alpha: 0.75 })
    const sky: Effect = vfx.spawn({
      at: at(-60, 330, -1000),
      normal: at(0.05, -0.93, 0.42),
      seconds: forever,
      palette: 'light',
      scale: 340,
      pace: 1,
    })
    sky
      .rune({ design: 'gate', radius: 1, enter: 2.6 })
      .rune({ design: 'seal', radius: 0.62, at: [0, 0.16, 0], enter: 2.2, spin: -1 })
      .rune({ design: 'dial', radius: 0.36, at: [0, 0.32, 0], enter: 1.8 })
    sky.beam({
      radius: [
        [0, 0],
        [0.5, 0.012],
        [1, 0],
      ],
      length: 1.1,
      enter: 2.8,
      flares: false,
    })
    look([1.1, 1.35, 6.4], [-0.35, 3.3, -8], 58)
  },
})
