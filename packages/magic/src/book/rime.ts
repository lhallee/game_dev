import { crack, drawIn, flakes, gather, gone, mist, rush, scar, shards, shock } from '@gf/vfx/library/index'
import type { Cast } from '../cast/cast.ts'
import type { Field } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'

const FOREVER = Number.POSITIVE_INFINITY
/** How long the crown stands. The frost stays until something melts it. */
const STAND = 9

export const stillwater = defineSpell({
  id: 'stillwater',
  name: 'Stillwater',
  element: 'frost',
  school: 'rime',
  tier: 2,
  about: 'One drop falls, and everything it ripples through stops. Lakes can be walked on. Fires forget themselves.',
  cost: { mana: 38, cooldown: 9 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 44, radius: 14 },
  timing: { gather: 0.7, hold: 0.22, recover: 0.5 },
  pose: { hold: 'cast-gather', release: 'cast-slam' },
  hints: { use: 'control', range: [0, 40], crowd: 2 },
  on: {
    gather(c) {
      // A single drop, hanging over the place.
      const fx = c.until(c.fx({ at: c.point, seconds: FOREVER }), 'end')
      fx.flare({
        at: [0, 5.5, 0],
        size: [
          [0, 0],
          [0.5, 1.5],
          [1, 0],
        ],
        enter: 0.5,
      })
        .flare({
          at: [0, 5.5, 0],
          style: 'star',
          size: [
            [0, 0],
            [0.5, 3.4],
            [1, 0],
          ],
          enter: 0.6,
        })
        .rune({ design: 'snow', radius: 5.2, ground: true, enter: 0.65, exit: 0.3, fill: 0.2 })
        .stream(gather, 60, FOREVER, { at: [0, 5.5, 0], spread: 2.6, size: 1.5 })
        .stream(flakes, 26, FOREVER, { at: [0, 4, 0], spread: 9, speed: 0.4 })
        .tick(() => void fx.move(c.point))
      c.sky({ dark: 0.35, tint: '#a9c8ff', enter: 0.6, leave: 2.4 }, 'done')
    },
    hold: (c) => c.hush(0.5, -22),
    release(c) {
      const fx = c.fx({ at: c.point, seconds: 0.3 })
      fx.beam({
        at: [0, 5.5, 0],
        up: [0, -1, 0],
        length: 5.5,
        radius: [
          [0, 0.12],
          [1, 0],
        ],
        life: 0.16,
        flares: false,
      })
    },
  },
  deliver: [
    {
      kind: 'field',
      radius: 14,
      height: 6,
      seconds: 1.3,
      spread: 0.95,
      every: 0.1,
      payload: { mark: 0.34 },
      touch: { hit: { damage: 38, knockback: 0, poise: 60, hitStop: 0.04, shake: 0.12 }, status: 110 },
      look: freeze,
    },
  ],
})

function freeze(f: Field) {
  const c: Cast = f.cast
  const fx = c.fx({ at: f.position, seconds: STAND + 1 })
  const T = STAND
  // Held in every track below, then let go all at once.
  const stand = [
    [0, 0],
    [0.035, 1.08, 'expoOut'],
    [0.06, 1],
    [0.93, 1],
    [1, 1],
  ] as const
  const shatter = [
    [0, 0],
    [0.955, 0],
    [1, 1, 'quadIn'],
  ] as const
  crack(fx, 7, { at: [0, 0.8, 0] })
  shock(fx, 17, 0.95, { height: 0.3 })
  scar(fx, 'frost', 14, T + 8, { heat: 0 })
  // Petals: tall and upright in the middle, lower and more open toward the outside.
  fx.crystals({
    form: 'cluster',
    count: 5,
    radius: 0.5,
    height: 5.6,
    girth: 0.2,
    lean: 7,
    life: T,
    grow: stand,
    erode: shatter,
    inner: 0.5,
  })
    .crystals({
      form: 'ring',
      count: 8,
      radius: 1.5,
      height: 4.4,
      girth: 0.3,
      lean: 20,
      delay: 0.05,
      life: T - 0.05,
      grow: stand,
      erode: shatter,
      inner: 0.42,
    })
    .crystals({
      form: 'ring',
      count: 13,
      radius: 3,
      height: 3.3,
      girth: 0.34,
      lean: 38,
      delay: 0.12,
      life: T - 0.12,
      grow: stand,
      erode: shatter,
    })
    .crystals({
      form: 'ring',
      count: 19,
      radius: 4.8,
      height: 2.2,
      girth: 0.36,
      lean: 54,
      delay: 0.2,
      life: T - 0.2,
      grow: stand,
      erode: shatter,
    })
    .crystals({
      form: 'ring',
      count: 34,
      radius: 11.5,
      height: 0.9,
      lean: 34,
      delay: 0.5,
      life: T - 0.5,
      grow: stand,
      erode: shatter,
      stagger: 0.02,
    })
    .dome({ radius: rush(14, 0.06), half: true, life: 0.7, erode: gone, glow: 0.55, cover: 0 })
    .ring({ style: 'line', radius: rush(22, 0.03), width: 0.03, life: 1.2, erode: gone })
    .burst(flakes, 150, { spread: 20, speed: 0.7, size: 1.5, life: 1.8 })
    .burst(mist, 26, { spread: 11, size: 2, life: 1.5 })
    .stream(flakes, 16, T, { at: [0, 3, 0], spread: 16, speed: 0.4 })
    .stream(mist, 5, T, { spread: 12, size: 1.6 })
    // Above the flower. Among the crystals it would burn the nearest ones out.
    .light({
      at: [0, 8.5, 0],
      bright: [
        [0, 1.8],
        [0.05, 0.6],
        [0.9, 0.4],
        [1, 0],
      ],
      reach: 24,
      life: T,
      priority: 2,
    })
    .sound('frost/impact-big')
    .shake(0.3)
    .at(0.5, (g) => g.sound('ice/groan', { volume: 0.8 }))
    .at(T * 0.95, (g) =>
      g
        .burst(shards, 90, { shape: { kind: 'disc', radius: 5 }, size: 1.6, speed: 0.9 })
        .burst(flakes, 60, { spread: 12 })
        .sound('ice/crackle'),
    )
  drawIn(fx, 0.12, 3, { at: [0, 0.6, 0] })
}
