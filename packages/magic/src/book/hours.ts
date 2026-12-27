import { defineParticles } from '@gf/vfx'
import { gone, motes, rush, signs } from '@gf/vfx/library/index'
import type { Field } from '../cast/field.ts'
import { defineSpell } from '../cast/spell.ts'
import { shapesReady, veil } from '../stage/shapes.ts'

const FOREVER = Number.POSITIVE_INFINITY
const R = 8
const LAST = 6

/** Dust and light that have stopped where they were. */
const hung = defineParticles({
  id: 'magic-hung',
  sprite: ['glow', 'ember'],
  life: [2.2, 4.2],
  size: [0.025, 0.1],
  shape: { kind: 'dome', radius: 1 },
  aim: 'random',
  speed: [0.01, 0.06],
  glow: 1.5,
  alphaOver: [
    [0, 0],
    [0.12, 1],
    [0.85, 1],
    [1, 0],
  ],
  heatOver: 0.15,
})

export const amberHour = defineSpell({
  id: 'amber-hour',
  name: 'Amber Hour',
  element: 'light',
  school: 'hours',
  tier: 2,
  about: 'A dome where a second takes six. Arrows hang. Falling towers think it over. You walk between them.',
  tags: ['time'],
  cost: { mana: 40, cooldown: 22 },
  style: { kind: 'instant' },
  aim: { at: 'ground', reach: 42, radius: R },
  timing: { gather: 0.6, hold: 0.15, recover: 0.4 },
  pose: { gather: 'cast-chant', hold: 'cast-chant', release: 'cast-circle' },
  moving: { speed: 0.6 },
  hints: { use: 'control', range: [0, 40], crowd: 2 },
  prepare: shapesReady(veil),
  on: {
    gather(c) {
      const fx = c.until(c.fx({ at: c.point, seconds: FOREVER, palette: 'gold' }), 'end')
      fx.rune({ design: 'dial', radius: R * 0.98, ground: true, enter: 0.55, exit: 0.3, spin: 5, fill: 0.2 })
        .stream(motes, 40, FOREVER, { spread: 10 })
        .tick(() => void fx.move(c.point))
      c.hum('magic/gather', 'release')
    },
    hold: (c) => c.hush(0.3, -20),
  },
  deliver: [
    {
      kind: 'field',
      radius: R,
      height: R,
      seconds: LAST,
      slow: 0.15,
      stones: { kind: 'freeze', strength: 1, radius: R },
      payload: { status: 10 },
      every: 1,
      look: stopClock,
    },
  ],
})

function stopClock(f: Field) {
  const c = f.cast
  const at = f.position.clone()
  const fx = f.wear(c.fx({ at, seconds: FOREVER, palette: 'gold', pace: 1 }))
  // A dial on the ground, and an armillary sphere of thin rings around it, barely turning.
  fx.rune({ design: 'dial', radius: R, ground: true, enter: 0.12, exit: 0.3, spin: 0.06, fill: 0.34 }).dome({
    radius: [
      [0, 0.5],
      [0.5, R, 'expoOut'],
      [1, R * 1.12],
    ],
    half: true,
    enter: 0.5,
    exit: 0.3,
    glow: 0.5,
    cover: 0.16,
    rough: 0.05,
    erode: [
      [0, 0.1],
      [0.5, 0.42],
      [1, 1],
    ],
  })
  fx.add(veil, { radius: R, height: 2.4, streaks: 30, flow: 0.04, enter: 0.4, exit: 0.3, glow: 0.8 })
  const hoops = [
    [0, 1, 0],
    [0.9, 0.42, 0.1],
    [-0.35, 0.5, 0.8],
    [0.3, 0.12, -0.95],
  ] as const
  hoops.forEach((up, i) => {
    fx.ring({
      up,
      style: 'line',
      radius: [
        [0, 1],
        [0.5, R * (1.01 + i * 0.012), 'expoOut'],
        [1, R * 1.5],
      ],
      width: 0.012,
      enter: 0.45 + i * 0.08,
      exit: 0.35,
      glow: 1.1,
    })
  })
  // Twelve marks on the rim, struck one after another like a clock.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    fx.at(
      0.05 + i * 0.03,
      (g) =>
        void g.flare({
          at: [Math.sin(a) * R, 0.5, -Math.cos(a) * R],
          style: 'star',
          size: [
            [0, 0],
            [0.5, i % 3 ? 0.9 : 1.7],
            [1, 0],
          ],
          enter: 0.12,
          exit: 0.3,
          glow: 0.8,
        }),
    )
  }
  fx.stream(hung, 70, FOREVER, { shape: { kind: 'dome', radius: R * 0.92 } })
    .stream(signs, 7, FOREVER, { spread: R * 0.9, speed: 0.12, life: 2 })
    .light({
      at: [0, 3, 0],
      bright: [
        [0, 0],
        [0.5, 1],
        [1, 0],
      ],
      reach: 19,
      priority: 1,
    })
    .distort({
      look: 'lens',
      at: [0, 2.5, 0],
      size: [
        [0, 1],
        [0.5, R * 2, 'expoOut'],
        [1, R * 2],
      ],
      power: 0.35,
    })
  const start = c.fx({ at, seconds: 0.9, palette: 'gold' })
  start
    .dome({ radius: rush(R * 1.02, 0.05), half: true, life: 0.5, erode: gone, glow: 0.8 })
    .ring({ radius: rush(R * 1.5), life: 0.6, erode: gone })
    .sound('magic/slow')
    .chroma(0.8, 0.6)
    .shake(0.15)
  c.hum('light/loop', 'done', { volume: 0.25 })
  // A clock that has all day.
  fx.every(0.75, () => fx.sound('switch/click', { volume: 0.3, pitch: 0.62 }))
  f.onEnd(() => {
    // Everything it was owed comes back at once.
    const end = c.fx({ at, seconds: 0.9, palette: 'gold' })
    end
      .dome({
        radius: [
          [0, R],
          [1, R * 1.5, 'expoOut'],
        ],
        half: true,
        life: 0.4,
        erode: gone,
        glow: 0.7,
      })
      .ring({
        radius: [
          [0, R],
          [1, R * 2, 'expoOut'],
        ],
        life: 0.5,
        erode: gone,
      })
      .burst(motes, 90, { shape: { kind: 'dome', radius: R }, aim: 'out', speed: 4 })
      .burst(signs, 24, { spread: R, speed: 2 })
      .sound('magic/resume')
      .chroma(0.6, 0.3)
  })
}
