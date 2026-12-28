import { droplets, gone, mist, rush, spray } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Wave } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'

const FOREVER = Number.POSITIVE_INFINITY
const WIDTH = 26
const HEIGHT = 7.5

export const tidecall = defineSpell({
  id: 'tidecall',
  name: 'Tidecall',
  element: 'water',
  school: 'tide',
  tier: 2,
  about: 'The sea has a long memory and longer arms. Everything it passes is wet, moved, and quiet.',
  cost: { mana: 44, cooldown: 15 },
  style: { kind: 'instant' },
  aim: { at: 'direction', reach: 46, radius: WIDTH / 2 },
  timing: { gather: 0.85, hold: 0.15, recover: 0.6 },
  pose: { hold: 'cast-hold', release: 'cast-wave' },
  moving: { speed: 0.4 },
  hints: { use: 'area', range: [6, 44], crowd: 2 },
  on: {
    gather(c) {
      // Water comes up out of the ground behind the caster, higher and higher.
      const fx = c.until(c.fx({ at: c.feet(), dir: c.direction.clone().setY(0), seconds: FOREVER }), 'release')
      fx.wave({
        at: [0, -0.2, 3.4],
        width: 15,
        height: [
          [0, 0],
          [0.5, 4.2, 'cubicOut'],
          [1, 5],
        ],
        enter: 0.85,
        exit: 0.25,
        bend: 40,
      })
        .stream(droplets, 90, FOREVER, { at: [0, 0.2, 3], shape: { kind: 'box', half: [6, 0.1, 0.5] }, speed: 1.2, size: 1.3 })
        .stream(mist, 12, FOREVER, { at: [0, 0.3, 3], shape: { kind: 'box', half: [6, 0.2, 1] }, size: 1.6 })
        .tick(() => void fx.move(c.feet()).aim(new Vector3(c.direction.x, 0, c.direction.z)))
      c.sky({ dark: 0.4, tint: '#9fc6d8', enter: 0.8, leave: 3 }, 'done')
      c.hum('water/loop')
    },
  },
  deliver: [
    {
      kind: 'wave',
      width: WIDTH,
      height: HEIGHT,
      length: 48,
      speed: 17,
      depth: 3.4,
      carry: 0.85,
      hit: { hit: { damage: 46, knockback: 9, launch: 4, poise: 80, hitStop: 0.05, shake: 0.35 }, status: 90 },
      trail: {
        mark: 0.85,
        markRadius: 2.6,
        impact: 9,
        radius: 2.6,
        // The wave is the picture. An empty effect says so, or every spot would add a splash of its own, a hundred at once.
        run: (c, l) => void c.fx({ at: l.at, scale: 2.6, seconds: 0.05 }),
      },
      from: (c) => c.feet().addScaledVector(new Vector3(c.direction.x, 0, c.direction.z).normalize(), 1.2),
      look: roll,
    },
  ],
})

function roll(w: Wave) {
  const c = w.cast
  const half = WIDTH / 2
  const fx = w.wear(c.fx({ at: w.position, dir: w.direction, seconds: FOREVER, pace: 1 }))
  // One great wall with a lower, faster one running at its feet.
  fx.wave({
    width: WIDTH * 1.12,
    height: [
      [0, 2],
      [0.5, HEIGHT, 'quadOut'],
      [1, 0, 'quadIn'],
    ],
    enter: 0.5,
    exit: 0.5,
  })
    .wave({
      at: [0, -0.1, -HEIGHT * 0.52],
      width: WIDTH * 1.04,
      height: [
        [0, 0.4],
        [0.5, HEIGHT * 0.3],
        [1, 0],
      ],
      enter: 0.6,
      exit: 0.6,
    })
    .stream(spray, 130, FOREVER, {
      at: [0, HEIGHT * 0.86, -HEIGHT * 0.3],
      shape: { kind: 'box', half: [half * 0.86, 0.5, 0.6] },
      size: 2.3,
      speed: 1.3,
    })
    .stream(droplets, 240, FOREVER, {
      at: [0, HEIGHT * 0.9, -HEIGHT * 0.35],
      shape: { kind: 'box', half: [half * 0.86, 0.4, 0.4] },
      size: 1.7,
      speed: 1.2,
    })
    .stream(mist, 26, FOREVER, { at: [0, 0.6, -HEIGHT * 0.7], shape: { kind: 'box', half: [half * 0.95, 0.4, 0.8] }, size: 2.4 })
    .stream(spray, 50, FOREVER, {
      at: [0, 0.3, -HEIGHT * 0.75],
      shape: { kind: 'box', half: [half * 0.95, 0.2, 0.5] },
      size: 2,
      speed: 0.8,
    })
    // In the hollow under the crest, well clear of the water. Closer in, wet surfaces reflect more light than a pixel can hold.
    .light({
      at: [0, HEIGHT * 0.4, -HEIGHT * 0.6],
      bright: [
        [0, 0],
        [0.5, 0.6],
        [1, 0],
      ],
      reach: 18,
    })
    .sound('wave/crash')
    .shake(0.5, 2)
    .every(0.35, () => fx.shake(0.2, 0.5))
  w.onEnd(() => {
    const at = w.position.clone()
    const end = c.fx({ at, dir: w.direction, seconds: 2.6 })
    for (let i = -2; i <= 2; i++)
      end.splash({
        at: [i * WIDTH * 0.19, 0, -2 - Math.abs(i) * -0.6],
        radius: 4.6,
        height: 6.5 - Math.abs(i) * 0.9,
        life: 1.5,
        delay: Math.abs(i) * 0.05,
      })
    end
      .ring({ style: 'wave', radius: rush(17), width: 0.22, life: 1.8, erode: gone, glow: 0.5 })
      .burst(spray, 70, { shape: { kind: 'box', half: [half, 0.5, 1] }, size: 3, speed: 2.2 })
      .burst(droplets, 160, { shape: { kind: 'box', half: [half, 0.5, 1] }, size: 2, speed: 1.9 })
      .burst(mist, 40, { shape: { kind: 'box', half: [half, 0.5, 2] }, size: 3, life: 1.8 })
      .decal({
        look: 'splat',
        radius: rush(13, 0.4),
        heat: 0,
        life: 9,
        alpha: [
          [0, 1],
          [0.6, 1],
          [1, 0],
        ],
      })
      .sound('water/impact-big')
      .shake(0.7)
    c.land({ radius: 8, hit: { damage: 24, knockback: 8, poise: 50 }, status: 60, mark: 1, impact: 14 }, at, { direction: w.direction })
  })
}
