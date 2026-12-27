import type { Effect } from '@gf/vfx'
import { ash, cinders, embers, gone, kick, rush, stones } from '@gf/vfx/library/index'

/**
 * The cloud after the end of something: a fireball that lifts, a stem it drags
 * up behind it, and a head that rolls over itself for a long while. Lengths
 * are for a cloud about ten meters tall, so give the effect a scale of 4 to 8.
 * It leaves the ground alone.
 */
export function towering(fx: Effect, o: { smoke?: string } = {}): Effect {
  const { smoke = 'smoke' } = o
  fx.billow({
    count: 22,
    form: 'ball',
    at: [0, 0.9, 0],
    life: 1.5,
    smoke,
    spread: [
      [0, 0.5],
      [0.3, 1.7, 'expoOut'],
      [1, 2],
    ],
    size: [
      [0, 0.8],
      [0.25, 1.5, 'expoOut'],
      [1, 1.7],
    ],
    rise: [
      [0, 0.3],
      [1, 4.6, 'sineInOut'],
    ],
    heat: [
      [0, 1],
      [0.35, 0.86],
      [0.8, 0.5],
      [1, 0.32],
    ],
    erode: [
      [0, 0],
      [0.62, 0],
      [1, 1, 'sineIn'],
    ],
  })
  kick(fx, 8, { life: 4.2, thick: 1.15 })
  return fx
    .ring({
      radius: rush(13),
      height: 0.7,
      width: [
        [0, 0.35],
        [1, 0.08],
      ],
      life: 1.1,
      erode: gone,
    })
    .ring({ style: 'line', radius: rush(19), width: 0.014, life: 1.5, erode: gone })
    .distort({
      look: 'shock',
      at: [0, 1.5, 0],
      size: [
        [0, 2],
        [1, 28, 'expoOut'],
      ],
      life: 0.7,
    })
    .burst(cinders, 40, { size: 1.8, speed: 1.7 })
    .burst(embers, 130, { spread: 10, size: 2, speed: 2 })
    .burst(stones, 44, { size: 2, speed: 1.7, spread: 5 })
    .at(0.35, (f) => {
      f.billow({
        form: 'column',
        count: 26,
        height: 6.4,
        life: 8.4,
        smoke,
        spread: [
          [0, 0.8],
          [0.3, 0.62],
          [1, 0.95],
        ],
        size: [
          [0, 0.5],
          [0.2, 0.92, 'cubicOut'],
          [1, 1.25],
        ],
        heat: [
          [0, 0.72],
          [0.16, 0.42],
          [0.42, 0.06],
          [1, 0],
        ],
        erode: [
          [0, 0.05],
          [0.6, 0.1],
          [1, 1, 'sineIn'],
        ],
        stagger: 0.12,
      })
    })
    .at(0.75, (f) => {
      f.billow({
        form: 'cap',
        count: 44,
        life: 8.4,
        roll: 1.2,
        smoke,
        spread: [
          [0, 1.3],
          [0.3, 2.9, 'cubicOut'],
          [1, 4.1],
        ],
        size: [
          [0, 1.1],
          [0.25, 1.65, 'cubicOut'],
          [1, 2.2],
        ],
        rise: [
          [0, 4.4],
          [0.35, 7, 'cubicOut'],
          [1, 8.8],
        ],
        heat: [
          [0, 0.74],
          [0.2, 0.48],
          [0.5, 0.12],
          [1, 0],
        ],
        erode: [
          [0, 0.02],
          [0.6, 0.08],
          [1, 1, 'sineIn'],
        ],
      }).ring({
        at: [0, 5.6, 0],
        style: 'wave',
        palette: 'snow',
        radius: rush(6.6, 0.2),
        width: 0.16,
        life: 2.4,
        alpha: [
          [0, 0.7],
          [1, 0],
        ],
        glow: 0.25,
        cover: 0.6,
      })
    })
    .at(0.9, (f) => f.stream(ash, 34, 5, { at: [0, 4, 0], spread: 12, size: 2 }))
}
