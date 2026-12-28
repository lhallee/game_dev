import { defineEffect } from '../effect.ts'
import { flare } from '../shapes/index.ts'
import {
  ash,
  bubbles,
  climbers,
  crackle,
  embers,
  feathers,
  flakes,
  gather,
  glints,
  hearthSmoke,
  inflow,
  leaves,
  mist,
  motes,
  petals,
  pluses,
  rising,
  shards,
  signs,
  wisps,
} from './particles.ts'
import { crack, drawIn, gone, kick, rays, rush, scar, shock } from './phrases.ts'

const FOREVER = Number.POSITIVE_INFINITY
const swell = [
  [0, 0],
  [0.2, 1, 'sineOut'],
  [0.65, 0.9],
  [1, 0, 'sineIn'],
] as const

export const blessings = [
  defineEffect({
    id: 'heal',
    about: 'Green light climbs in ribbons, with small crosses rising. Attach it.',
    palette: 'heal',
    reach: 1.6,
    peak: 0.7,
    seconds: 1.5,
    build: (fx) =>
      void fx
        .rune({
          design: 'bloom',
          radius: 1.05,
          ground: true,
          life: 1.5,
          draw: [
            [0, 0],
            [0.25, 1, 'sineOut'],
            [1, 1],
          ],
          erode: [
            [0, 0],
            [0.7, 0],
            [1, 1],
          ],
          fill: 0.5,
        })
        .ring({ style: 'wave', radius: rush(1.5), width: 0.35, life: 0.7, erode: gone, glow: 0.7 })
        .stream(climbers, 26, 0.8)
        .stream(pluses, 16, 1)
        .stream(motes, 24, 1)
        .flare({
          at: [0, 1, 0],
          size: [
            [0, 0.5],
            [0.2, 2.4, 'sineOut'],
            [1, 1.6],
          ],
          alpha: swell,
          life: 1.1,
          glow: 0.5,
        })
        .light({ at: [0, 1, 0], bright: swell, reach: 6, life: 1.4 })
        .sound('heal/small'),
  }),
  defineEffect({
    id: 'buff',
    about: 'Strength rises from the ground in a tightening column. Attach it.',
    palette: 'gold',
    reach: 1.6,
    peak: 0.7,
    seconds: 1.3,
    build(fx) {
      fx.rune({
        design: 'sun',
        radius: [
          [0, 1.5],
          [0.35, 1, 'cubicOut'],
          [1, 0.95],
        ],
        ground: true,
        life: 1.3,
        draw: [
          [0, 0],
          [0.22, 1],
          [1, 1],
        ],
        erode: [
          [0, 0],
          [0.65, 0],
          [1, 1],
        ],
      })
        .stream(climbers, 34, 0.7, { speed: 1.5 })
        .stream(motes, 26, 0.8, { speed: 1.6 })
        .stream(signs, 7, 0.6)
        .funnel({
          radius: [
            [0, 1.3],
            [0.5, 0.8, 'cubicOut'],
            [1, 0.7],
          ],
          height: rush(2.6, 0.2),
          foot: 1,
          flare: 1,
          spin: 1.3,
          sway: 0,
          layers: 2,
          lit: 0,
          glow: 0.5,
          cover: 0.05,
          life: 1,
          erode: [
            [0, 0.6],
            [0.3, 0.45],
            [1, 1],
          ],
        })
        .at(0.42, (f) =>
          f
            .ring({ at: [0, 1, 0], style: 'line', radius: rush(1.3), width: 0.1, life: 0.4, erode: gone })
            .flare({
              at: [0, 1.2, 0],
              style: 'star',
              size: [
                [0, 0.4],
                [0.2, 2.6, 'expoOut'],
                [1, 0],
              ],
              life: 0.4,
            })
            .burst(glints, 8, { at: [0, 1, 0] }),
        )
        .light({ at: [0, 1, 0], bright: swell, reach: 6, life: 1.2 })
        .sound('magic/bless')
    },
  }),
  defineEffect({
    id: 'debuff',
    about: 'A dark circle sinks over someone and drains the light around them. Attach it.',
    palette: 'poison',
    reach: 1.6,
    peak: 0.7,
    seconds: 1.4,
    build: (fx) =>
      void fx
        .rune({
          design: 'abyss',
          at: [0, 2.3, 0],
          radius: 0.75,
          life: 1.3,
          draw: [
            [0, 0],
            [0.2, 1],
            [1, 1],
          ],
          erode: [
            [0, 0],
            [0.6, 0],
            [1, 1],
          ],
          spin: 2,
        })
        .ring({
          style: 'wave',
          radius: [
            [0, 1.6],
            [1, 0.3, 'quadIn'],
          ],
          width: 0.5,
          life: 0.8,
          alpha: [
            [0, 0],
            [0.3, 1],
            [1, 0.8],
          ],
          glow: 0.7,
        })
        .stream(motes, 34, 0.9, { at: [0, 2.2, 0], up: [0, -1, 0], speed: 1.4 })
        .stream(climbers, 12, 0.7, { at: [0, 2.2, 0], up: [0, -1, 0] })
        .burst(mist, 6, { palette: 'shadow' })
        .tendrils({
          count: 7,
          length: 1,
          thick: 0.08,
          radius: 0.7,
          form: 'cage',
          surface: 'spirit',
          life: 1.2,
          grow: [
            [0, 0],
            [0.4, 1, 'cubicOut'],
            [0.7, 1],
            [1, 0],
          ],
        })
        .light({
          at: [0, 1.6, 0],
          bright: [
            [0, 0],
            [0.3, 0.5],
            [1, 0],
          ],
          reach: 5,
          life: 1.2,
        })
        .sound('magic/curse'),
  }),
  defineEffect({
    id: 'level-up',
    about: 'A pillar opens, light spirals up it, and a star breaks overhead.',
    palette: 'gold',
    reach: 2.8,
    peak: 0.75,
    seconds: 2.4,
    build(fx) {
      fx.rune({
        design: 'dial',
        radius: 1.7,
        ground: true,
        life: 2.2,
        draw: [
          [0, 0],
          [0.16, 1, 'sineOut'],
          [1, 1],
        ],
        erode: [
          [0, 0],
          [0.7, 0],
          [1, 1],
        ],
      })
        .burst(gather, 24, { at: [0, 1, 0], life: 0.6 })
        .at(0.28, (f) => {
          crack(f, 2.2, { at: [0, 0.3, 0] })
          shock(f, 3)
          f.beam({
            radius: [
              [0, 0.08],
              [0.12, 0.75, 'backOut'],
              [0.5, 0.55],
              [1, 0, 'cubicIn'],
            ],
            length: rush(12, 0.3),
            life: 1.15,
            twist: 2,
            flares: false,
          })
            .stream(climbers, 46, 0.9, { speed: 2.2, spread: 1.4 })
            .burst(motes, 34, { speed: 2, spread: 1.6 })
            .ring({ at: [0, 0.8, 0], style: 'line', radius: rush(2.1), width: 0.07, life: 0.6, erode: gone })
            .ring({ at: [0, 1.7, 0], style: 'line', radius: rush(1.5), width: 0.08, delay: 0.12, life: 0.6, erode: gone })
            .light({ at: [0, 2, 0], bright: swell, reach: 12, life: 1.4, priority: 2 })
            .flash(0.22, 0.3)
            .sound('ui/level-up')
        })
        .at(0.95, (f) =>
          f
            .flare({
              at: [0, 3, 0],
              style: 'star',
              size: [
                [0, 0.5],
                [0.15, 5, 'expoOut'],
                [1, 0],
              ],
              life: 0.6,
            })
            .burst(glints, 16, { at: [0, 3, 0], spread: 1.6 })
            .burst(feathers, 12, { at: [0, 3, 0], palette: f.palette, speed: 0.8 }),
        )
    },
  }),
  defineEffect({
    id: 'pickup',
    about: 'Something small is collected: a glint, a ring, and rising light.',
    palette: 'gold',
    reach: 0.9,
    seconds: 0.6,
    build: (fx) =>
      void fx
        .flare({
          style: 'star',
          size: [
            [0, 0.3],
            [0.2, 1.7, 'expoOut'],
            [1, 0],
          ],
          life: 0.35,
        })
        .ring({ up: [0, 0, 1], style: 'line', radius: rush(0.65, 0.2), width: 0.12, life: 0.35, erode: gone })
        .burst(motes, 12, { size: 0.8, spread: 0.4, speed: 1.3 })
        .burst(glints, 5, { size: 0.6, spread: 0.6 })
        .light({ bright: 0.6, reach: 3.5, life: 0.35, priority: 0 })
        .sound('pickup/item'),
  }),
  defineEffect({
    id: 'pickup-rare',
    about: 'Something wonderful is collected: turning rays, a burst, and a shower of light.',
    palette: 'light',
    reach: 1.8,
    peak: 0.5,
    seconds: 1.8,
    build(fx) {
      drawIn(fx, 0.22, 0.9)
      fx.burst(gather, 20, { spread: 0.7, life: 0.5 }).at(0.2, (f) => {
        crack(f, 1.7)
        f.flare({
          style: 'burst',
          size: [
            [0, 1.5],
            [0.2, 3.6, 'expoOut'],
            [1, 3],
          ],
          alpha: [
            [0, 0.5],
            [1, 0],
          ],
          spin: 0.06,
          life: 1.3,
          glow: 0.45,
        })
          .flare({
            style: 'star',
            size: [
              [0, 1],
              [0.12, 4, 'expoOut'],
              [1, 0],
            ],
            life: 0.9,
          })
          .ring({ up: [0, 0, 1], style: 'line', radius: rush(1.5), width: 0.07, life: 0.6, erode: gone })
          .burst(glints, 18)
          .stream(motes, 40, 0.8, { speed: 1.2 })
          .stream(climbers, 22, 0.7)
          .light({
            bright: [
              [0, 1.4],
              [0.4, 0.7],
              [1, 0],
            ],
            reach: 9,
            life: 1.4,
          })
          .sound('pickup/rare')
      })
    },
  }),
  defineEffect({
    id: 'blessing',
    about: 'Petals and feathers fall through a soft shaft of light.',
    palette: 'light',
    reach: 2.4,
    peak: 1.4,
    seconds: 3.2,
    build: (fx) =>
      void fx
        .beam({
          radius: [
            [0, 0.3],
            [0.25, 1.15, 'sineOut'],
            [0.7, 1.1],
            [1, 0.7],
          ],
          length: 14,
          alpha: [
            [0, 0],
            [0.2, 0.32],
            [0.7, 0.28],
            [1, 0],
          ],
          life: 3,
          twist: 0.4,
          flow: 6,
          flares: false,
        })
        .stream(feathers, 9, 1.8, { at: [0, 4.4, 0], up: [0, -1, 0], speed: 0.4 })
        .stream(petals, 14, 1.8, { at: [0, 4.4, 0], up: [0, -1, 0], speed: 0.4 })
        .stream(motes, 26, 2.2, { spread: 1.5 })
        .rune({
          design: 'dial',
          radius: 1.6,
          ground: true,
          life: 3,
          erode: [
            [0, 0],
            [0.7, 0],
            [1, 1],
          ],
        })
        .light({ at: [0, 1.6, 0], bright: swell, reach: 8, life: 3 })
        .sound('magic/bless'),
  }),
]

export const conditions = [
  defineEffect({
    id: 'aura',
    about: 'Raw power pouring off someone: flame at the feet, ribbons, and stones that lose their weight. Attach it.',
    palette: 'arcane',
    reach: 1.6,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .flames({
          count: 26,
          radius: 0.62,
          height: [
            [0, 0],
            [0.25, 1.9, 'backOut'],
            [0.5, 1.55],
            [1, 0, 'quadIn'],
          ],
          girth: 0.42,
          ring: true,
          speed: 1.6,
          glow: 0.8,
          cover: 0.12,
          alpha: 0.75,
        })
        .stream(climbers, 15, undefined, { speed: 1.6 })
        .stream(embers, 14, undefined, { spread: 1.2 })
        .stream(rising, 7)
        .decal({
          look: 'glow',
          radius: [
            [0, 0],
            [0.5, 1.9],
            [1, 0],
          ],
          glow: 0.7,
        })
        .light({
          at: [0, 1, 0],
          bright: [
            [0, 0],
            [0.5, 0.6],
            [1, 0],
          ],
          reach: 6,
          flicker: 0.35,
        })
        .every(0.85, () =>
          fx.ring({
            radius: rush(1.7),
            width: [
              [0, 0.5],
              [1, 0.1],
            ],
            life: 0.7,
            erode: gone,
            glow: 0.45,
          }),
        ),
  }),
  defineEffect({
    id: 'burning',
    about: 'Someone or something on fire. Attach it.',
    palette: 'fire',
    reach: 1.1,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .flames({
          count: 13,
          radius: 0.32,
          height: [
            [0, 0],
            [0.3, 1.3],
            [0.5, 1.15],
            [1, 0],
          ],
          girth: 0.55,
          ground: false,
          at: [0, 0.15, 0],
        })
        .stream(embers, 18)
        .stream(hearthSmoke, 10, undefined, { at: [0, 1.4, 0], palette: 'smoke', life: 0.35 })
        .light({
          at: [0, 0.9, 0],
          bright: [
            [0, 0],
            [0.5, 0.75],
            [1, 0],
          ],
          reach: 5.5,
          flicker: 0.7,
        }),
  }),
  defineEffect({
    id: 'frozen',
    about: 'Ice grips someone from the ground up. Attach it.',
    palette: 'frost',
    reach: 1.3,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .crystals({ count: 13, form: 'ring', radius: 0.52, height: 0.85, lean: 14, enter: 0.3, exit: 0.35 })
        .stream(flakes, 9, undefined, { at: [0, 0.9, 0] })
        .stream(mist, 2.5, undefined, { size: 0.55 })
        .decal({ look: 'frost', radius: 1.15, palette: 'frost' })
        .light({
          at: [0, 0.7, 0],
          bright: [
            [0, 0],
            [0.5, 0.3],
            [1, 0],
          ],
          reach: 4,
          priority: 0,
        })
        .onEnd(() =>
          fx.vfx
            .spawn({ at: fx.position, scale: fx.scale, palette: fx.palette, seconds: 0.2, quiet: fx.quiet })
            .burst(shards, 22, { at: [0, 0.6, 0], spread: 1.6 })
            .burst(flakes, 12, { at: [0, 0.6, 0] })
            .sound('ice/crackle'),
        ),
  }),
  defineEffect({
    id: 'shocked',
    about: 'Arcs crawl over someone. Attach it.',
    palette: 'lightning',
    reach: 1.2,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .every(0.07, (i) => {
          const p = (y: number) => [fx.rng.range(-0.5, 0.5), y + fx.rng.range(-0.35, 0.35), fx.rng.range(-0.5, 0.5)] as const
          fx.bolt({ at: p(0.5), to: p(1.4), width: 0.085, jag: 0.24, branches: 1, life: 0.17, strikes: 2 })
          // Now and then one jumps to the ground.
          if (i % 5 === 0)
            fx.bolt({
              at: p(0.8),
              to: [fx.rng.range(-1.1, 1.1), 0.02, fx.rng.range(-1.1, 1.1)],
              width: 0.11,
              jag: 0.22,
              branches: 2,
              life: 0.2,
              strikes: 2,
            })
        })
        .stream(crackle, 18, undefined, { at: [0, 0.9, 0], size: 0.8 })
        .light({
          at: [0, 1, 0],
          bright: [
            [0, 0],
            [0.5, 0.6],
            [1, 0],
          ],
          reach: 5,
          flicker: 1,
          enter: 0.05,
          exit: 0.1,
        }),
  }),
  defineEffect({
    id: 'poisoned',
    about: 'Sickly bubbles and a low vapor. Attach it.',
    palette: 'poison',
    reach: 1.1,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .stream(bubbles, 15, undefined, { spread: 0.8, at: [0, 0.3, 0] })
        .stream(mist, 7, undefined, { palette: 'poison', size: 0.6, speed: 0.8 })
        .stream(motes, 9)
        .decal({ look: 'glow', radius: 1.2, glow: 0.4 })
        .light({
          at: [0, 0.7, 0],
          bright: [
            [0, 0],
            [0.5, 0.25],
            [1, 0],
          ],
          reach: 4,
          flicker: 0.2,
          priority: 0,
        }),
  }),
  defineEffect({
    id: 'stunned',
    about: 'Stars wheel around a dazed head. Attach it to the head.',
    palette: 'gold',
    reach: 0.6,
    seconds: FOREVER,
    build(fx) {
      for (let i = 0; i < 4; i++) {
        const s = fx.add(flare, {
          style: 'star',
          size: [
            [0, 0],
            [0.5, 0.42],
            [1, 0],
          ],
          at: [0, 0, 0],
          enter: 0.15,
          exit: 0.2,
        })
        fx.tick(() => {
          const a = fx.age * 4.2 + (i * Math.PI) / 2
          s.o.at = [Math.cos(a) * 0.42, 0.18 + Math.sin(a * 2) * 0.04, Math.sin(a) * 0.42]
        })
      }
    },
  }),
  defineEffect({
    id: 'spirit-wisps',
    about: 'Small lights drift around a place and keep their distance.',
    palette: 'arcane',
    reach: 1.9,
    seconds: FOREVER,
    build(fx) {
      const n = Math.round(fx.param('count', 5))
      for (let i = 0; i < n; i++) {
        const w = fx.vfx.spawn({
          at: fx.position,
          scale: fx.scale,
          palette: fx.palette,
          seconds: FOREVER,
          quiet: true,
          seed: fx.rng.int(1, 1e9),
        })
        w.flare({ size: 0.55, glow: 1.1 })
          .flare({ size: 0.17, style: 'disc' })
          .trail({
            width: [
              [0, 0.16],
              [1, 0],
            ],
            linger: 0.75,
          })
          .stream(motes, 5, undefined, { size: 0.5, spread: 0.2 })
          .light({ bright: 0.35, reach: 3.5, priority: 0 })
        const [a, b, c] = [fx.rng.range(0, 6.3), fx.rng.range(0.6, 1.1), fx.rng.range(0.7, 1.7)]
        const p = fx.position.clone()
        w.tick(() => {
          const t = w.age * b * 0.8 + a
          p.set(
            Math.cos(t) * c + Math.sin(t * 2.3) * 0.35,
            1.1 + Math.sin(t * 1.7 + a) * 0.45,
            Math.sin(t * 1.2) * c + Math.cos(t * 2.9) * 0.3,
          )
            .multiplyScalar(fx.scale)
            .add(fx.position)
          w.move(p)
        })
        fx.onEnd(() => w.stop(0.6))
      }
    },
  }),
]

export const passages = [
  defineEffect({
    id: 'teleport-out',
    about: 'Someone leaves: a circle snaps shut and light shoots upward. Hide them at 0.22 s.',
    palette: 'arcane',
    reach: 1.7,
    peak: 0.28,
    seconds: 1,
    build(fx) {
      fx.rune({
        design: 'seal',
        radius: [
          [0, 1.2],
          [0.5, 1.1],
          [0.8, 0.1, 'cubicIn'],
          [1, 0],
        ],
        at: [0, 0.06, 0],
        life: 0.45,
        draw: [
          [0, 0],
          [0.4, 1],
          [1, 1],
        ],
        spin: 4,
        erode: 0,
      })
        .burst(gather, 26, { at: [0, 0.9, 0], life: 0.5 })
        .stream(climbers, 60, 0.2, { speed: 2.4 })
        .sound('magic/teleport')
        .at(0.2, (f) => {
          f.beam({
            radius: [
              [0, 0.55],
              [1, 0, 'cubicIn'],
            ],
            length: [
              [0, 3],
              [1, 14, 'quadIn'],
            ],
            life: 0.32,
            twist: 2,
            flares: false,
          })
            .flare({
              at: [0, 1, 0],
              style: 'star',
              size: [
                [0, 3],
                [1, 0.2, 'quadIn'],
              ],
              stretch: 0.6,
              life: 0.25,
            })
            .burst(motes, 26, { speed: 4, spread: 0.6 })
            .burst(signs, 6, { speed: 3 })
            .ring({ style: 'line', radius: rush(1.4), width: 0.1, life: 0.35, erode: gone })
            .light({
              at: [0, 1, 0],
              bright: [
                [0, 1.4],
                [1, 0],
              ],
              reach: 7,
              life: 0.4,
            })
        })
    },
  }),
  defineEffect({
    id: 'teleport-in',
    about: 'Someone arrives: light drops from above and bursts at the ground. Show them at 0.16 s.',
    palette: 'arcane',
    reach: 2,
    peak: 0.24,
    seconds: 1.1,
    build(fx) {
      fx.beam({
        radius: [
          [0, 0.05],
          [0.6, 0.35, 'quadIn'],
          [0.75, 0.7],
          [1, 0, 'cubicOut'],
        ],
        length: 14,
        life: 0.36,
        twist: -2,
        flares: false,
      })
        .sound('magic/teleport', { pitch: 1.15 })
        .at(0.16, (f) => {
          crack(f, 1.9, { at: [0, 0.5, 0] })
          shock(f, 2.1)
          f.rune({
            design: 'seal',
            at: [0, 0.06, 0],
            radius: rush(1.25, 0.3),
            life: 0.85,
            draw: 1,
            spin: 3,
            erode: [
              [0, 0],
              [0.35, 0],
              [1, 1],
            ],
          })
            .burst(motes, 20, { speed: 1.6 })
            .burst(glints, 9, { at: [0, 0.9, 0] })
            .burst(signs, 5)
            .light({
              at: [0, 1, 0],
              bright: [
                [0, 1.4],
                [1, 0],
              ],
              reach: 7,
              life: 0.5,
            })
          kick(f, 1, { life: 0.6 })
        })
    },
  }),
  defineEffect({
    id: 'summon',
    about: 'A great circle draws itself, others rise above it, and something arrives in a burst of light.',
    palette: 'arcane',
    reach: 4.2,
    peak: 1.12,
    seconds: 3.2,
    build(fx) {
      const erode = [
        [0, 0],
        [0.66, 0],
        [1, 1],
      ] as const
      fx.rune({
        design: 'gate',
        radius: 2.5,
        ground: true,
        life: 3,
        draw: [
          [0, 0],
          [0.32, 1, 'sineInOut'],
          [1, 1],
        ],
        erode,
        fill: [
          [0, 0],
          [0.4, 0.6],
          [1, 0.3],
        ],
      }).sound('magic/circle')
      for (let i = 0; i < 3; i++)
        fx.rune({
          design: i % 2 ? 'dial' : 'seal',
          at: [0, 1 + i * 1.05, 0],
          radius: 1.7 - i * 0.42,
          delay: 0.3 + i * 0.16,
          life: 1.9 - i * 0.16,
          draw: [
            [0, 0],
            [0.25, 1],
            [1, 1],
          ],
          erode: [
            [0, 0],
            [0.5, 0],
            [0.75, 1],
          ],
          spin: i % 2 ? -3 : 3,
        })
      fx.stream(gather, 60, 0.95, { at: [0, 1.6, 0], spread: 1.5 })
        .stream(rising, 18, 0.9, { spread: 1.5 })
        .stream(signs, 12, 1, { spread: 2 })
        .light({
          at: [0, 1.5, 0],
          bright: [
            [0, 0],
            [1, 0.8, 'quadIn'],
          ],
          reach: 9,
          life: 1.02,
        })
        .at(1, (f) => {
          crack(f, 4, { at: [0, 1, 0] })
          shock(f, 5)
          kick(f, 3)
          rays(f, 22, { size: 1.4 })
          f.beam({
            radius: [
              [0, 1.6],
              [0.15, 1.25],
              [0.5, 0.8],
              [1, 0, 'cubicIn'],
            ],
            length: rush(26, 0.4),
            life: 0.95,
            twist: 2,
            flares: false,
          })
            .burst(motes, 40, { spread: 2.4, speed: 2.4 })
            .burst(embers, 30)
            .light({
              at: [0, 2, 0],
              bright: [
                [0, 2],
                [0.3, 1],
                [1, 0],
              ],
              reach: 16,
              life: 1.2,
              priority: 2,
            })
            .distort({
              look: 'shock',
              at: [0, 1, 0],
              size: [
                [0, 1],
                [1, 11, 'expoOut'],
              ],
              life: 0.5,
            })
            .sound('magic/summon')
            .shake(0.5)
            .flash(0.3)
            .radialBlur(0.4)
        })
    },
  }),
  defineEffect({
    id: 'death-dissolve',
    about: 'A body comes apart into light and ash. Pair it with `fx.dissolve(model)`.',
    palette: 'arcane',
    reach: 1.4,
    peak: 0.8,
    seconds: 1.6,
    build: (fx) =>
      void fx
        .stream(motes, 60, 1.1, { shape: { kind: 'cylinder', radius: 0.35, height: 1.7 }, speed: 1.3 })
        .stream(ash, 40, 1.1, { shape: { kind: 'cylinder', radius: 0.35, height: 1.7 } })
        .stream(wisps, 9, 0.8, { at: [0, 0.8, 0], size: 0.45 })
        .light({ at: [0, 1, 0], bright: swell, reach: 5, life: 1.5, priority: 0 })
        .at(0.75, (f) =>
          f.burst(climbers, 7, { speed: 2.2 }).flare({
            at: [0, 1.4, 0],
            size: [
              [0, 0.2],
              [0.3, 1.4],
              [1, 0],
            ],
            life: 0.6,
          }),
        )
        .sound('creature/death', { volume: 0.4 }),
  }),
  defineEffect({
    id: 'soul-release',
    about: 'A spirit unwinds and climbs away.',
    palette: 'heal',
    reach: 2.2,
    peak: 1.5,
    seconds: 3,
    build(fx) {
      const w = fx.vfx.spawn({ at: fx.position, scale: fx.scale, palette: fx.palette, seconds: FOREVER, quiet: true })
      const p = fx.position.clone()
      w.flare({ size: 0.9 })
        .flare({ size: 0.24, style: 'disc' })
        .trail({
          width: [
            [0, 0.3],
            [0.4, 0.16],
            [1, 0],
          ],
          linger: 1.1,
          wave: [0.05, 0.5],
        })
        .stream(motes, 24, undefined, { size: 0.8, spread: 0.3 })
        .stream(petals, 5, undefined, { palette: fx.palette, spread: 0.4 })
        .light({ bright: 0.7, reach: 6 })
        .tick(() =>
          w.move(
            p
              .set(Math.sin(w.age * 2.6) * 0.45 * (1 - w.age * 0.15), 0.4 + w.age * 0.5 + w.age ** 2.4 * 0.5, Math.cos(w.age * 2.1) * 0.35)
              .multiplyScalar(fx.scale)
              .add(fx.position),
          ),
        )
      fx.burst(motes, 16)
        .ring({ style: 'line', radius: rush(1), width: 0.1, life: 0.5, erode: gone })
        .at(2.4, () => w.stop(0.5))
        .onEnd(() => w.stop(0.4))
        .sound('magic/bless')
    },
  }),
  defineEffect({
    id: 'boss-phase',
    about: 'The fight changes: light drains inward, holds, and explodes while the sky darkens.',
    palette: 'crimson',
    reach: 6,
    peak: 0.95,
    seconds: 4.2,
    build(fx) {
      fx.mood({
        tint: '#ff7a70',
        stops: -1.1,
        amount: [
          [0, 0],
          [0.14, 1, 'sineInOut'],
          [0.6, 0.8],
          [1, 0, 'sineInOut'],
        ],
        life: 4,
      })
        .stream(inflow, 70, 0.55, { at: [0, 1.4, 0], spread: 3.2, size: 1.7 })
        .stream(gather, 80, 0.55, { at: [0, 1.4, 0], spread: 2.6, size: 1.6 })
        .stream(rising, 40, 0.8, { spread: 2.6 })
        .sound('magic/gather')
        .dome({
          at: [0, 1.4, 0],
          radius: [
            [0, 4.4],
            [1, 0.3, 'cubicIn'],
          ],
          alpha: [
            [0, 0],
            [0.5, 0.6],
            [1, 1],
          ],
          life: 0.62,
        })
        .flare({
          at: [0, 1.4, 0],
          style: 'star',
          size: [
            [0, 0],
            [0.7, 1.4, 'quadIn'],
            [1, 0.7],
          ],
          life: 0.82,
        })
        .at(0.82, (f) => {
          crack(f, 6.5, { at: [0, 1.4, 0] })
          for (let i = 0; i < 3; i++) shock(f, 6 + i * 2.6, 0.55 + i * 0.12, { delay: i * 0.09, height: 0.6 })
          kick(f, 5)
          rays(f, 40, { size: 1.8, speed: 1.4, at: [0, 1.4, 0] })
          scar(f, 'cracks', 4.2, 7, {
            heat: [
              [0, 1],
              [0.5, 0.7],
              [0.85, 0],
              [1, 0],
            ],
          })
          f.dome({ at: [0, 1.4, 0], radius: rush(5.2, 0.1), life: 0.55, erode: gone })
            .beam({
              radius: [
                [0, 2],
                [0.12, 1.5],
                [0.6, 1.1],
                [1, 0, 'cubicIn'],
              ],
              length: 60,
              life: 1.5,
              twist: 2,
              flares: false,
            })
            .burst(embers, 90, { spread: 4, speed: 1.6, size: 1.4 })
            .light({
              at: [0, 2, 0],
              bright: [
                [0, 2.4],
                [0.2, 1.2],
                [1, 0],
              ],
              reach: 24,
              life: 2.4,
              priority: 2,
            })
            .distort({
              look: 'shock',
              at: [0, 1.4, 0],
              size: [
                [0, 1],
                [1, 18, 'expoOut'],
              ],
              life: 0.6,
            })
            .ground(6, { push: 'out', heat: 0.4 })
            .sound('creature/roar-big')
            .shake(1)
            .impactFrame(0.14)
            .radialBlur(0.8, 0.5)
        })
        .at(1, (f) => f.stream(embers, 50, 1.8, { spread: 6 }).stream(wisps, 9, 1.6, { spread: 5 }))
    },
  }),
]

export const wards = [
  defineEffect({
    id: 'ward',
    about: 'A dome of six-sided panes. Call `fx.strike(point)` to ripple it.',
    palette: 'arcane',
    reach: 2.2,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .barrier({ radius: 1.9, form: 'dome' })
        .rune({ design: 'seal', radius: 1.9, ground: true, fill: 0.35 })
        .stream(motes, 8, undefined, { spread: 2.4 })
        .light({
          at: [0, 1, 0],
          bright: [
            [0, 0],
            [0.5, 0.45],
            [1, 0],
          ],
          reach: 6,
        })
        .ring({ radius: rush(2.6), life: 0.5, erode: gone })
        .sound('ward/up'),
  }),
  defineEffect({
    id: 'ward-break',
    about: 'A ward shatters into panes of falling light.',
    palette: 'arcane',
    reach: 2.6,
    peak: 0.2,
    seconds: 1.1,
    build(fx) {
      crack(fx, 2.8, { at: [0, 1, 0] })
      shock(fx, 3.4)
      fx.barrier({
        radius: [
          [0, 1.9],
          [1, 2.35, 'expoOut'],
        ],
        form: 'dome',
        build: 1,
        fill: 1,
        life: 0.5,
        erode: [
          [0, 0.1],
          [1, 1, 'quadOut'],
        ],
        glow: 1.4,
      })
        .burst(shards, 46, { shape: { kind: 'dome', radius: 1.9, shell: true }, speed: 0.6 })
        .burst(signs, 9, { spread: 1.7 })
        .burst(glints, 14, { spread: 2.6 })
        .light({
          at: [0, 1, 0],
          bright: [
            [0, 1.6],
            [1, 0],
          ],
          reach: 10,
          life: 0.6,
        })
        .sound('ward/break')
        .shake(0.35)
        .chroma(0.7)
    },
  }),
  defineEffect({
    id: 'portal',
    about: 'A torn doorway with a storm turning inside. Faces along `dir`.',
    palette: 'light',
    reach: 2.4,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .portal({
          at: [0, 1.75, 0],
          up: [0, 0, -1],
          radius: [
            [0, 0],
            [0.3, 1.8, 'expoOut'],
            [0.5, 1.6],
            [0.6, 1.7],
            [1, 0, 'expoIn'],
          ],
        })
        .decal({ look: 'glow', radius: 2.6, glow: 0.8 })
        .stream(embers, 16, undefined, { at: [0, 1.6, 0], shape: { kind: 'sphere', radius: 1.5, shell: true } })
        .stream(inflow, 9, undefined, { at: [0, 1.75, 0], spread: 1.2, palette: 'void' })
        .distort({ look: 'lens', at: [0, 1.75, 0], size: 4.6, power: 0.5 })
        .light({
          at: [0, 1.75, -0.6],
          bright: [
            [0, 0],
            [0.5, 0.9],
            [1, 0],
          ],
          reach: 9,
          flicker: 0.2,
        })
        .sound('blackhole/open', { volume: 0.4 }),
  }),
  defineEffect({
    id: 'ritual',
    about: 'Circles stacked into the air over a great seal, turning against each other.',
    palette: 'arcane',
    reach: 4,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .rune({ design: 'gate', radius: 3, ground: true, enter: 1.2, fill: 0.35 })
        .runes({ design: 'dial', count: 4, gap: 1.35, at: [0, 1.5, 0], radius: 2, shrink: 0.78, every: 0.22, enter: 0.8 })
        .beam({
          radius: [
            [0, 0],
            [0.5, 0.1],
            [1, 0],
          ],
          length: 9,
          enter: 1.6,
          exit: 0.3,
          flares: false,
        })
        .stream(signs, 9, undefined, { spread: 2.6 })
        .stream(motes, 24, undefined, { spread: 3.4, speed: 1.4 })
        .stream(rising, 7, undefined, { spread: 2.2 })
        .light({
          at: [0, 2, 0],
          bright: [
            [0, 0],
            [0.5, 0.8],
            [1, 0],
          ],
          reach: 11,
          enter: 1.4,
        })
        .sound('magic/circle'),
  }),
  defineEffect({
    id: 'light-swords',
    about: 'Swords of light rain down on a circle and stay standing.',
    palette: 'light',
    reach: 3.4,
    peak: 1.1,
    seconds: 3.2,
    build(fx) {
      fx.rune({
        design: 'sun',
        radius: 2.9,
        ground: true,
        life: 3.2,
        draw: [
          [0, 0],
          [0.12, 1],
          [1, 1],
        ],
        erode: [
          [0, 0],
          [0.75, 0],
          [1, 1],
        ],
      })
        .rune({
          design: 'dial',
          at: [0, 9, 0],
          radius: 2.6,
          life: 1.6,
          erode: [
            [0, 0],
            [0.6, 0],
            [1, 1],
          ],
        })
        .sound('light/cast')
        .at(0.4, (f) => {
          f.blades({ form: 'rain', count: 16, radius: 2.5, size: 1.9, distance: 9, flight: 0.2, spread: 0.75, life: 2.6 })
          for (let i = 0; i < 12; i++)
            f.at(0.2 + (i / 12) * 0.75, () => {
              const a = f.rng.range(0, 6.28)
              const r = 2.4 * Math.sqrt(f.rng.float())
              const at = [Math.cos(a) * r, 0.1, Math.sin(a) * r] as const
              f.flare({ at, style: 'burst', size: 1.1, life: 0.08, erode: gone })
                .ring({ at, radius: rush(0.9), life: 0.25, erode: gone })
                .burst(motes, 5, { at, spread: 0.4, speed: 1.6 })
              if (i % 3 === 0) f.shake(0.14)
            })
          f.light({
            at: [0, 1.5, 0],
            bright: [
              [0, 0],
              [0.2, 1.3],
              [0.7, 0.8],
              [1, 0],
            ],
            reach: 11,
            life: 2.4,
          })
        })
    },
  }),
  defineEffect({
    id: 'overgrowth',
    about: 'Roots break the ground and flowers open around them.',
    palette: 'nature',
    reach: 3,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .ring({ style: 'wave', radius: rush(3.4), width: 0.4, life: 0.9, erode: gone, glow: 0.7 })
        .tendrils({
          palette: 'wood',
          count: 9,
          length: 2.3,
          thick: 0.24,
          radius: 0.5,
          form: 'burst',
          surface: 'wood',
          curl: 0.75,
          enter: 1,
        })
        .tendrils({ palette: 'leaf', count: 14, length: 2.6, thick: 0.09, radius: 0.3, form: 'creep', surface: 'vine', enter: 1.4 })
        .flowers({ palette: 'petal', count: 44, radius: 2.7, height: 0.42, size: 0.2, enter: 1.8 })
        .burst(leaves, 26, { spread: 2 })
        .stream(petals, 5, undefined, { spread: 3 })
        .stream(motes, 16, undefined, { spread: 3 })
        .decal({ look: 'glow', radius: 3.4, glow: 0.4, enter: 1.2 })
        .light({
          at: [0, 1.7, 0],
          bright: [
            [0, 0],
            [0.5, 0.55],
            [1, 0],
          ],
          reach: 8,
          enter: 1.2,
        })
        .ground(3.2, { growth: 1 })
        .sound('nature/release')
        .shake(0.2),
  }),
]
