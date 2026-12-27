import { defineEffect } from '../effect.ts'
import type { Triple } from '../particle-def.ts'
import type { Track } from '../track.ts'
import {
  chips,
  cinders,
  crackle,
  droplets,
  dust,
  embers,
  feathers,
  flakes,
  glints,
  gusts,
  inflow,
  leaves,
  mist,
  motes,
  petals,
  shards,
  signs,
  smoke,
  sparks,
  spray,
  stones,
  wisps,
} from './particles.ts'
import { crack, debris, drawIn, gone, kick, rays, rush, scar, shock } from './phrases.ts'

/** White-hot, then orange, then deep red, then smoke. For `heat`. */
export const cooling: Track = [
  [0, 1],
  [0.13, 0.92],
  [0.42, 0.45],
  [0.75, 0.06],
  [1, 0],
]
/** Springs up, holds, and lets go. For `grow`. */
export const spring: Track = [
  [0, 0],
  [0.07, 1.1, 'expoOut'],
  [0.12, 1],
  [1, 1],
]
const shatter: Track = [
  [0, 0],
  [0.84, 0],
  [1, 1, 'quadIn'],
]
const lampBurst: Track = [
  [0, 1.5],
  [0.18, 0.8],
  [1, 0, 'quadOut'],
]

/** A point on the ground around the effect. */
const around = (a: number, r: number, y = 0.05): Triple => [Math.cos(a) * r, y, Math.sin(a) * r]

export const elementImpacts = [
  defineEffect({
    id: 'impact-physical',
    about: 'A plain, heavy blow: white flash, shock ring, and dust.',
    palette: 'physical',
    reach: 2,
    peak: 0.1,
    seconds: 0.6,
    build(fx) {
      crack(fx, 1.7)
      shock(fx, 1.9)
      rays(fx, 14)
      kick(fx, 1.2, { life: 0.8 })
      debris(fx, 9, { size: 0.8 })
        .light({ bright: lampBurst, reach: 5, life: 0.3, priority: 0 })
        .ground(1, { push: 'out' })
        .sound('hit/stone')
        .shake(0.2)
    },
  }),
  defineEffect({
    id: 'impact-fire',
    about: 'A fireball bursts: white core, rolling flame, embers, and a scorch mark.',
    palette: 'fire',
    reach: 2.6,
    peak: 0.22,
    seconds: 1.2,
    build(fx) {
      crack(fx, 2.3)
      rays(fx, 12)
      fx.billow({
        count: 10,
        life: 0.8,
        spread: [
          [0, 0.1],
          [0.3, 0.7, 'expoOut'],
          [1, 0.95],
        ],
        size: [
          [0, 0.22],
          [0.25, 0.6, 'expoOut'],
          [1, 0.68],
        ],
        rise: [
          [0, 0.2],
          [1, 1.5, 'sineOut'],
        ],
        heat: cooling,
        erode: [
          [0, 0],
          [0.32, 0],
          [1, 1, 'sineIn'],
        ],
        stagger: 0.16,
      })
      shock(fx, 2.6)
      fx.burst(embers, 40)
        .burst(cinders, 8, { size: 0.7, speed: 0.65 })
        .light({ bright: lampBurst, reach: 9, life: 0.9, at: [0, 0.8, 0] })
        .distort({ look: 'haze', size: 3.2, life: 1.1, at: [0, 1.4, 0] })
      scar(fx, 'scorch', 1.25, 5)
      fx.at(0.3, (f) => f.burst(smoke, 5))
        .ground(1.3, { heat: 0.8, char: 0.6, push: 'out' })
        .sound('fire/impact')
        .shake(0.3)
    },
  }),
  defineEffect({
    id: 'impact-frost',
    about: 'Ice bursts out in a cluster, holds, and shatters into splinters.',
    palette: 'frost',
    reach: 2.2,
    peak: 0.3,
    seconds: 1.8,
    build(fx) {
      crack(fx, 2)
      shock(fx, 2.4)
      rays(fx, 9)
      fx.crystals({
        count: 10,
        form: 'cluster',
        radius: 0.75,
        height: 1.15,
        lean: 42,
        life: 1.5,
        grow: spring,
        erode: shatter,
        stagger: 0.06,
      })
        .burst(flakes, 26)
        .burst(mist, 5)
        .burst(shards, 10, { speed: 0.8, size: 0.7 })
        .light({ bright: lampBurst, reach: 7, life: 0.7, at: [0, 0.6, 0] })
      scar(fx, 'frost', 1.6, 5)
      fx.at(1.32, (f) =>
        f.burst(shards, 26, { spread: 2, speed: 0.6 }).burst(flakes, 16, { spread: 1.6 }).sound('ice/crackle', { volume: 0.5 }),
      )
        .ground(1.5, { frost: 0.9 })
        .sound('frost/impact')
        .shake(0.2)
    },
  }),
  defineEffect({
    id: 'impact-lightning',
    about: 'A crack of light that forks along the ground and strikes again twice.',
    palette: 'lightning',
    reach: 2.4,
    peak: 0.1,
    seconds: 1,
    build(fx) {
      crack(fx, 2.6)
      rays(fx, 10, { speed: 1.3 })
      const fork = (n: number, reach: number, life: number) => {
        const from = fx.rng.range(0, 6.28)
        for (let i = 0; i < n; i++)
          fx.bolt({
            at: [0, 0.15, 0],
            to: around(from + (i / n) * 6.28 + fx.rng.range(-0.4, 0.4), reach * fx.rng.range(0.6, 1.1)),
            width: 0.16,
            arc: fx.rng.range(0, 0.22),
            branches: 2,
            jag: 0.2,
            life,
            strikes: 2,
          })
      }
      fork(6, 2.2, 0.26)
      fx.burst(crackle, 22)
        .at(0.17, () => fork(4, 1.5, 0.2))
        .at(0.36, () => fork(2, 1, 0.16))
        .light({
          bright: [
            [0, 1.5],
            [0.1, 0.3],
            [0.2, 1.1],
            [0.35, 0.2],
            [0.45, 0.6],
            [1, 0],
          ],
          reach: 8,
          life: 0.65,
          at: [0, 0.8, 0],
        })
      scar(fx, 'scorch', 0.9, 3.5)
      fx.at(0.25, (f) => f.burst(smoke, 2, { size: 0.6 }))
        .sound('lightning/impact')
        .shake(0.25)
    },
  }),
  defineEffect({
    id: 'impact-wind',
    about: 'Crossing cuts of air burst outward and throw leaves and dust.',
    palette: 'wind',
    reach: 2.2,
    peak: 0.16,
    seconds: 0.9,
    build(fx) {
      crack(fx, 1.7)
      shock(fx, 2.3)
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257 + fx.rng.range(-0.2, 0.2)
        fx.slash({
          at: [Math.cos(a) * 0.25, 0.5, Math.sin(a) * 0.25],
          up: [Math.cos(a) * 0.9, 1, Math.sin(a) * 0.9],
          turn: a * 2.3,
          radius: rush(1.2 + i * 0.16, 0.5),
          width: 0.34,
          arc: 130 + i * 12,
          delay: i * 0.025,
          life: 0.36,
          rough: 0.7,
        })
      }
      kick(fx, 1.7, { life: 0.9, thick: 0.8 })
      fx.burst(gusts, 22)
        .burst(leaves, 9)
        .distort({
          look: 'shock',
          size: [
            [0, 0.6],
            [1, 5, 'expoOut'],
          ],
          life: 0.35,
          at: [0, 0.6, 0],
        })
        .ground(2, { push: 'out' })
        .sound('wind/impact')
        .shake(0.15)
    },
  }),
  defineEffect({
    id: 'impact-water',
    about: 'A crown of water leaps up, hangs, and falls back.',
    palette: 'water',
    reach: 2.2,
    peak: 0.28,
    seconds: 1.1,
    build(fx) {
      fx.splash({ radius: 1.15, height: 1.6, life: 0.85 })
        .splash({ radius: 0.55, height: 2.3, flare: 0.25, life: 0.75, delay: 0.05 })
        .ring({ style: 'wave', radius: rush(2.3), life: 0.8, width: 0.3, height: 0.1, erode: gone, glow: 0.6 })
        .flare({ style: 'burst', size: 1.4, life: 0.09, erode: gone })
        .burst(droplets, 48)
        .burst(spray, 8)
        .light({ bright: 0.5, reach: 5, life: 0.4, priority: 0 })
      scar(fx, 'splat', 1.2, 4, { heat: 0 })
      fx.ground(1.4, { wet: 0.9 }).sound('water/impact').shake(0.12)
    },
  }),
  defineEffect({
    id: 'impact-earth',
    about: 'The ground breaks: jagged stone juts up through a wave of dust.',
    palette: 'earth',
    reach: 2.4,
    peak: 0.3,
    seconds: 2.4,
    build(fx) {
      crack(fx, 1.7)
      kick(fx, 2, { life: 1.3 })
      fx.crystals({
        palette: 'stone',
        count: 9,
        form: 'cluster',
        radius: 0.8,
        height: 1.1,
        girth: 0.42,
        lean: 38,
        inner: 0,
        life: 2.2,
        grow: [
          [0, 0],
          [0.05, 1.12, 'expoOut'],
          [0.09, 1],
          [0.8, 1],
          [1, 0, 'quadIn'],
        ],
        stagger: 0.05,
        erode: 0,
      })
      debris(fx, 26, { size: 1.1 })
      scar(fx, 'cracks', 1.9, 6, {
        heat: [
          [0, 1],
          [0.08, 0.55],
          [0.2, 0],
          [1, 0],
        ],
      })
      fx.light({
        at: [0, 1.4, 0],
        bright: [
          [0, 1.7],
          [0.3, 0.8],
          [1, 0],
        ],
        reach: 9,
        life: 0.9,
      })
        .sound('earth/impact')
        .shake(0.4)
    },
  }),
  defineEffect({
    id: 'impact-nature',
    about: 'Vines whip outward and flowers open where it lands.',
    palette: 'nature',
    reach: 2.1,
    peak: 0.5,
    seconds: 2,
    build(fx) {
      crack(fx, 1.6)
      shock(fx, 2.1)
      fx.tendrils({
        palette: 'leaf',
        count: 9,
        length: 1.3,
        thick: 0.09,
        form: 'burst',
        surface: 'vine',
        curl: 0.7,
        life: 1.5,
        grow: [
          [0, 0],
          [0.18, 1, 'expoOut'],
          [0.7, 1],
          [1, 0, 'cubicIn'],
        ],
        stagger: 0.1,
      })
        .flowers({ palette: 'petal', count: 14, radius: 1.2, height: 0.24, size: 0.15, life: 1.9, stagger: 0.25, delay: 0.1 })
        .burst(leaves, 24)
        .burst(petals, 10)
        .burst(motes, 26, { speed: 1.6 })
        .burst(glints, 6)
        .light({
          bright: [
            [0, 1.4],
            [0.15, 0.9],
            [0.7, 0.6],
            [1, 0],
          ],
          reach: 7,
          life: 1.7,
          at: [0, 1, 0],
        })
        .ground(1.6, { growth: 0.8 })
        .sound('nature/impact')
        .shake(0.12)
    },
  }),
  defineEffect({
    id: 'impact-light',
    about: 'A holy strike: a tall star, a thin pillar, and drifting feathers.',
    palette: 'light',
    reach: 2.6,
    peak: 0.14,
    seconds: 1.2,
    build(fx) {
      crack(fx, 2.2)
      fx.flare({
        style: 'star',
        size: [
          [0, 1],
          [0.15, 5, 'expoOut'],
          [1, 0.6, 'quadIn'],
        ],
        life: 0.45,
        at: [0, 0.4, 0],
      })
        .beam({
          radius: [
            [0, 0.3],
            [0.25, 0.14],
            [1, 0],
          ],
          length: [
            [0, 2],
            [0.2, 9, 'expoOut'],
            [1, 10],
          ],
          endWidth: 0,
          life: 0.45,
          flares: false,
        })
        .ring({ style: 'line', radius: rush(2.2), life: 0.5, width: 0.1, erode: gone })
        .ring({ style: 'line', radius: rush(1.5), life: 0.5, width: 0.08, erode: gone, delay: 0.07 })
        .burst(glints, 12)
        .burst(feathers, 6)
        .burst(motes, 20, { speed: 1.8 })
        .light({ bright: lampBurst, reach: 10, life: 0.8, at: [0, 1, 0] })
        .sound('light/impact')
        .shake(0.15)
    },
  }),
  defineEffect({
    id: 'impact-void',
    about: 'Everything draws in for a beat, then tears open into grasping shadow.',
    palette: 'void',
    reach: 2.2,
    peak: 0.3,
    seconds: 1.4,
    build(fx) {
      drawIn(fx, 0.14, 1.5, { at: [0, 0.4, 0] })
      fx.burst(inflow, 14, { life: 0.4 })
        .at(0.13, (f) => {
          crack(f, 2.4)
          shock(f, 2.2)
          rays(f, 10)
          f.dome({ at: [0, 0.4, 0], radius: rush(1.15, 0.2), life: 0.5, erode: gone, cover: 0.7 })
            .tendrils({
              count: 9,
              length: 1.35,
              thick: 0.13,
              radius: 0.2,
              surface: 'spirit',
              curl: 0.8,
              life: 0.95,
              grow: [
                [0, 0],
                [0.25, 1, 'expoOut'],
                [0.6, 1],
                [1, 0, 'quadIn'],
              ],
            })
            .burst(wisps, 9)
            .distort({
              look: 'lens',
              size: [
                [0, 1],
                [1, 4, 'expoOut'],
              ],
              life: 0.5,
              at: [0, 0.5, 0],
            })
            .light({ bright: lampBurst, reach: 8, life: 0.9, at: [0, 0.6, 0] })
          scar(f, 'scorch', 1.1, 4)
          f.shake(0.3)
        })
        .sound('void/impact')
    },
  }),
]

export const materialHits = [
  defineEffect({
    id: 'hit-stone',
    about: 'A blade or bullet on stone: chips, grit, a few sparks, and a small fracture.',
    palette: 'steel',
    reach: 0.9,
    seconds: 0.4,
    build(fx) {
      crack(fx, 0.7)
      fx.burst(stones, 10, { size: 0.55, speed: 0.75 })
        .burst(dust, 6, { size: 0.6, palette: 'stone' })
        .burst(sparks, 9, { size: 0.8 })
        .sound('hit/stone')
      scar(fx, 'cracks', 0.38, 6, { heat: 0, palette: 'stone' })
    },
  }),
  defineEffect({
    id: 'hit-wood',
    about: 'Splinters and sawdust.',
    palette: 'wood',
    reach: 1,
    seconds: 0.4,
    build(fx) {
      crack(fx, 0.55, { palette: 'physical' })
      fx.burst(chips, 16).burst(dust, 5, { size: 0.55, palette: 'wood' }).sound('hit/wood')
    },
  }),
  defineEffect({
    id: 'hit-flesh',
    about: 'A blow on someone: a sharp flash and flung light. No blood, so it suits any game.',
    palette: 'physical',
    reach: 1,
    seconds: 0.35,
    build(fx) {
      crack(fx, 1.15)
      rays(fx, 13, { size: 0.75, speed: 0.6 })
      fx.ring({ up: [0, 0, 1], style: 'line', radius: rush(0.75, 0.25), width: 0.14, life: 0.2, erode: gone })
        .burst(sparks, 7, { size: 0.9, speed: 0.55 })
        .light({ bright: 0.6, reach: 3.5, life: 0.16, priority: 0 })
        .sound('hit/flesh')
    },
  }),
  defineEffect({
    id: 'hit-metal',
    about: 'Steel on steel: a glint and a spray of bouncing sparks.',
    palette: 'steel',
    reach: 1.2,
    seconds: 0.45,
    build(fx) {
      crack(fx, 0.85)
      fx.flare({
        style: 'star',
        size: [
          [0, 2.2],
          [1, 0.4],
        ],
        stretch: 1.7,
        life: 0.2,
      })
        .burst(sparks, 30)
        .burst(sparks, 6, { size: 1.7, speed: 0.6 })
        .light({ bright: 0.8, reach: 4.5, life: 0.22, priority: 0 })
        .sound('hit/metal')
    },
  }),
  defineEffect({
    id: 'hit-magic',
    about: 'A blow stopped by magic: panes of force flash and signs scatter.',
    palette: 'arcane',
    reach: 1.2,
    seconds: 0.6,
    build(fx) {
      crack(fx, 1.1)
      fx.barrier({
        form: 'shield',
        up: [0, 0, 1],
        at: [0, -1, 0],
        radius: 1.1,
        arc: 50,
        build: [
          [0, 0.6],
          [0.15, 1, 'expoOut'],
          [1, 1],
        ],
        fill: 0.6,
        life: 0.5,
        erode: [
          [0, 0],
          [0.3, 0.1],
          [1, 1],
        ],
        glow: 1.3,
      })
        .ring({ style: 'line', radius: rush(1.2, 0.2), width: 0.1, life: 0.3, erode: gone })
        .burst(signs, 5, { speed: 1.4 })
        .burst(glints, 6)
        .light({ bright: 0.7, reach: 5, life: 0.35, priority: 0 })
        .sound('arcane/impact')
    },
  }),
  defineEffect({
    id: 'hit-dirt',
    about: 'Clods and dust from soft ground.',
    palette: 'mud',
    reach: 1,
    seconds: 0.4,
    build: (fx) =>
      void crack(fx, 0.45, { palette: 'dust' })
        .burst(stones, 13, { palette: 'mud', size: 0.7, speed: 0.7 })
        .burst(dust, 12, { speed: 0.8, palette: 'dust' })
        .sound('hit/dirt'),
  }),
  defineEffect({
    id: 'hit-snow',
    about: 'A soft burst of powder.',
    palette: 'snow',
    reach: 1,
    seconds: 0.5,
    build: (fx) =>
      void crack(fx, 0.45)
        .burst(dust, 18, { palette: 'snow', speed: 0.9 })
        .burst(flakes, 20, { size: 0.6 })
        .ground(0.5, { press: 0.5 })
        .sound('hit/snow'),
  }),
  defineEffect({
    id: 'hit-ice',
    about: 'Bright splinters and a frosted fracture.',
    palette: 'frost',
    reach: 1.1,
    seconds: 0.5,
    build(fx) {
      crack(fx, 0.8)
      fx.burst(shards, 18, { size: 0.7 }).burst(flakes, 8).sound('hit/ice')
      scar(fx, 'cracks', 0.45, 5, {
        heat: [
          [0, 0.7],
          [1, 0],
        ],
      })
    },
  }),
  defineEffect({
    id: 'hit-water',
    about: 'A small crown and a spreading ripple.',
    palette: 'water',
    reach: 1.1,
    peak: 0.25,
    seconds: 0.8,
    build: (fx) =>
      void fx
        .splash({ radius: 0.42, height: 0.6, life: 0.55 })
        .ring({ style: 'line', radius: rush(1.1, 0.1), width: 0.12, life: 0.8, erode: gone, glow: 0.5 })
        .ring({ style: 'line', radius: rush(0.7, 0.1), width: 0.12, delay: 0.14, life: 0.7, erode: gone, glow: 0.4 })
        .burst(droplets, 16, { size: 0.7, speed: 0.7 })
        .sound('splash/small'),
  }),
  defineEffect({
    id: 'hit-leaves',
    about: 'Foliage struck: leaves burst loose and drift down.',
    palette: 'leaf',
    reach: 1.2,
    seconds: 0.5,
    build: (fx) => void crack(fx, 0.45).burst(leaves, 22).burst(dust, 4, { size: 0.5 }).sound('cloth/rustle'),
  }),
]
