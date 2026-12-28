import { defineEffect } from '../effect.ts'
import { paceFor } from '../playback.ts'
import type { Track } from '../track.ts'
import { cooling, spring } from './impacts.ts'
import {
  ash,
  cinders,
  crackle,
  droplets,
  dust,
  embers,
  flakes,
  gather,
  gusts,
  gyre,
  gyreLeaves,
  hearthSmoke,
  infall,
  infallRock,
  inflow,
  mist,
  rising,
  shards,
  smoke,
  sparks,
  spray,
  stones,
  streaks,
} from './particles.ts'
import { crack, debris, drawIn, gone, kick, rays, rush, scar, shock } from './phrases.ts'

const FOREVER = Number.POSITIVE_INFINITY

export const blasts = [
  defineEffect({
    id: 'firecracker',
    about: 'A snap, a puff, and a handful of sparks.',
    palette: 'fire',
    reach: 0.9,
    seconds: 0.4,
    build(fx) {
      crack(fx, 0.8)
      fx.burst(sparks, 16, { size: 0.8, speed: 0.6 })
        .burst(smoke, 2, { size: 0.4, life: 0.5 })
        .light({ bright: 0.8, reach: 4, life: 0.14, priority: 0 })
        .sound('fire/pop')
    },
  }),
  defineEffect({
    id: 'explosion',
    about: 'White flash, rolling fireball, black smoke, flying stone. Scale 1 is a grenade and 5 is a building.',
    palette: 'fire',
    reach: 5,
    peak: 0.4,
    seconds: 3.4,
    build(fx) {
      const p = [0, 0.8, 0] as const
      crack(fx, 6.5, { at: p })
      shock(fx, 6.5, 0.55, { height: 0.4 })
      kick(fx, 4.6, { life: 1.9 })
      rays(fx, 34, { size: 1.6, speed: 1.4, at: p })
      // Fire first. The smoke it turns into starts inside it and outlives it.
      fx.billow({
        at: p,
        count: 22,
        life: 1.2,
        spread: [
          [0, 0.3],
          [0.28, 1.65, 'expoOut'],
          [1, 2.1],
        ],
        size: [
          [0, 0.5],
          [0.22, 1.2, 'expoOut'],
          [1, 1.4],
        ],
        rise: [
          [0, 0.2],
          [1, 2.6, 'sineOut'],
        ],
        heat: cooling,
        erode: [
          [0, 0],
          [0.42, 0],
          [1, 1, 'sineIn'],
        ],
        stagger: 0.16,
      })
        .billow({
          at: p,
          count: 20,
          delay: 0.16,
          life: 3,
          spread: [
            [0, 0.5],
            [0.2, 1.5, 'cubicOut'],
            [1, 2.3],
          ],
          size: [
            [0, 0.3],
            [0.2, 1.1, 'cubicOut'],
            [1, 1.75],
          ],
          rise: [
            [0, 0.5],
            [1, 5.4, 'sineOut'],
          ],
          heat: [
            [0, 0.62],
            [0.16, 0.34],
            [0.34, 0.06],
            [1, 0],
          ],
          smoke: 'soot',
          erode: [
            [0, 0],
            [0.4, 0.12],
            [1, 1, 'sineIn'],
          ],
          stagger: 0.2,
          wind: 0.5,
        })
        .burst(cinders, 20, { at: [0, 1.6, 0], size: 1.2, speed: 1.1 })
        .burst(embers, 90, { at: p, spread: 6, size: 1.5, speed: 1.5 })
        .burst(stones, 36, { size: 1.6, speed: 1.6, spread: 3 })
        .light({
          at: [0, 1.8, 0],
          bright: [
            [0, 3],
            [0.12, 1.4],
            [0.5, 0.5],
            [1, 0],
          ],
          reach: 22,
          life: 1.5,
          priority: 2,
        })
        .distort({
          look: 'shock',
          at: p,
          size: [
            [0, 1],
            [1, 16, 'expoOut'],
          ],
          life: 0.45,
        })
        .distort({ look: 'haze', at: [0, 2.8, 0], size: 7, life: 2.2 })
        .at(0.5, (f) =>
          f.stream(ash, 34, 1.6, { at: [0, 2.4, 0], spread: 7 }).stream(embers, 24, 1.2, { at: [0, 1, 0], spread: 8, speed: 0.6 }),
        )
        .ground(4.5, { heat: 1, char: 0.9, push: 'out' })
        .sound('explosion/large')
        .shake(0.8)
        .flash(0.35, 0.18)
        .radialBlur(0.5)
      scar(fx, 'scorch', 3.4, 9)
      if (fx.scale >= 2) fx.impactFrame(0.09)
    },
  }),
  defineEffect({
    id: 'mushroom-cloud',
    about: 'The end of a city: a second sun, a wall of dust, and a cloud that climbs and rolls over itself. Use scale 8 and up.',
    palette: 'fire',
    reach: 14,
    peak: 3.4,
    seconds: 11,
    build(fx) {
      fx.mood({
        tint: '#ffb38a',
        stops: -0.5,
        amount: [
          [0, 0],
          [0.03, 1],
          [0.5, 0.6],
          [1, 0, 'sineInOut'],
        ],
        life: 9,
      })
        .flare({
          at: [0, 1.5, 0],
          style: 'disc',
          size: [
            [0, 1],
            [0.12, 7, 'expoOut'],
            [1, 9.5],
          ],
          life: 0.65,
          erode: [
            [0, 0],
            [0.5, 0.1],
            [1, 1],
          ],
        })
        .flare({
          at: [0, 1.5, 0],
          style: 'star',
          size: [
            [0, 26],
            [1, 5, 'quadIn'],
          ],
          life: 0.5,
        })
        .flare({
          at: [0, 1.5, 0],
          size: [
            [0, 18],
            [0.3, 26],
            [1, 9],
          ],
          alpha: [
            [0, 1],
            [1, 0],
          ],
          life: 2.2,
          glow: 0.7,
        })
        .dome({ radius: rush(15, 0.12), half: true, life: 0.95, erode: gone, glow: 0.8 })
        .ring({
          radius: rush(19),
          width: [
            [0, 0.4],
            [1, 0.12],
          ],
          height: 1.1,
          life: 1.2,
          erode: gone,
        })
        .ring({
          radius: rush(24),
          width: [
            [0, 0.3],
            [1, 0.08],
          ],
          height: 0.5,
          life: 1.8,
          delay: 0.16,
          erode: gone,
          glow: 0.7,
        })
        .distort({
          look: 'shock',
          at: [0, 1.5, 0],
          size: [
            [0, 2],
            [1, 40, 'expoOut'],
          ],
          life: 0.8,
        })
        // The fireball lifts off the ground, cools, and becomes the cap.
        .billow({
          count: 26,
          life: 1.9,
          spread: [
            [0, 0.6],
            [0.3, 2.5, 'expoOut'],
            [1, 2.9],
          ],
          size: [
            [0, 1],
            [0.25, 2.2, 'expoOut'],
            [1, 2.5],
          ],
          rise: [
            [0, 0.8],
            [1, 6.4, 'sineInOut'],
          ],
          heat: [
            [0, 1],
            [0.4, 0.86],
            [0.8, 0.5],
            [1, 0.3],
          ],
          erode: [
            [0, 0],
            [0.62, 0],
            [1, 1, 'sineIn'],
          ],
        })
        .billow({
          form: 'ring',
          count: 28,
          life: 5.5,
          smoke: 'dust',
          spread: [
            [0, 1],
            [0.25, 7.5, 'expoOut'],
            [1, 11.5],
          ],
          size: [
            [0, 0.5],
            [0.3, 1.7, 'quadOut'],
            [1, 2.3],
          ],
          rise: [
            [0, -0.4],
            [1, 0.5],
          ],
          erode: [
            [0, 0.05],
            [0.4, 0.12],
            [1, 1, 'sineIn'],
          ],
        })
        .at(0.5, (f) =>
          f.billow({
            form: 'column',
            count: 26,
            height: 8.6,
            life: 8.5,
            spread: [
              [0, 0.9],
              [0.3, 0.8],
              [1, 1.2],
            ],
            size: [
              [0, 0.5],
              [0.2, 1.15, 'cubicOut'],
              [1, 1.5],
            ],
            heat: [
              [0, 0.75],
              [0.16, 0.42],
              [0.4, 0.05],
              [1, 0],
            ],
            erode: [
              [0, 0.05],
              [0.6, 0.1],
              [1, 1, 'sineIn'],
            ],
            stagger: 0.12,
          }),
        )
        .at(1, (f) =>
          f
            .billow({
              form: 'cap',
              count: 44,
              life: 8.2,
              roll: 1.1,
              spread: [
                [0, 1.7],
                [0.3, 3.7, 'cubicOut'],
                [1, 5],
              ],
              size: [
                [0, 1.3],
                [0.25, 2, 'cubicOut'],
                [1, 2.6],
              ],
              rise: [
                [0, 5.4],
                [0.35, 9, 'cubicOut'],
                [1, 11],
              ],
              heat: [
                [0, 0.72],
                [0.2, 0.46],
                [0.45, 0.1],
                [1, 0],
              ],
              erode: [
                [0, 0.02],
                [0.6, 0.08],
                [1, 1, 'sineIn'],
              ],
            })
            .ring({
              at: [0, 7.4, 0],
              style: 'wave',
              palette: 'snow',
              radius: rush(8.5, 0.2),
              width: 0.18,
              life: 2.8,
              alpha: [
                [0, 0.7],
                [1, 0],
              ],
              glow: 0.25,
              cover: 0.6,
            }),
        )
        .burst(cinders, 44, { size: 2.6, speed: 2.4 })
        .burst(embers, 160, { spread: 14, size: 3.2, speed: 3 })
        .burst(stones, 40, { size: 3, speed: 2.4, spread: 6 })
        .at(0.8, (f) => f.stream(ash, 40, 5, { at: [0, 5, 0], spread: 16, size: 3 }))
        .light({
          at: [0, 4, 0],
          bright: [
            [0, 4],
            [0.06, 2.2],
            [0.3, 1.1],
            [1, 0],
          ],
          reach: 46,
          life: 5,
          priority: 2,
        })
        .ground(14, { heat: 1, char: 1, push: 'out' })
        .sound('explosion/huge')
        .shake(1.6, 2.4)
        .flash(0.8, 0.5)
        .impactFrame(0.2)
        .radialBlur(1, 0.9)
      scar(fx, 'scorch', 9, 11)
    },
  }),
  defineEffect({
    id: 'lightning-strike',
    about: 'A bolt from the clouds. A thin leader feels its way down, and then the sky cracks.',
    palette: 'lightning',
    reach: 5,
    peak: 0.22,
    seconds: 1.7,
    build(fx) {
      const sky = [fx.rng.range(-5, 5), 42, fx.rng.range(-5, 5)] as const
      fx.burst(crackle, 8, { size: 0.7 })
        .decal({
          look: 'glow',
          radius: [
            [0, 0.2],
            [1, 1.6],
          ],
          life: 0.16,
        })
        .bolt({ at: sky, to: [0, 0, 0], width: 0.12, branches: 9, life: 0.13, strikes: 3, hold: 0.04, jag: 0.09, glow: 0.45 })
        .at(0.13, (f) => {
          f.bolt({
            at: sky,
            to: [0, 0, 0],
            width: [
              [0, 3.6],
              [0.2, 2.3],
              [0.6, 1.3],
              [1, 0.2],
            ],
            branches: 12,
            life: 0.42,
            strikes: 4,
            hold: 0.06,
            jag: 0.09,
          })
          crack(f, 5.5, { at: [0, 0.4, 0] })
          shock(f, 5, 0.45)
          rays(f, 24, { size: 1.5, speed: 1.3 })
          debris(f, 18, { spread: 1.6, speed: 1.2 })
          const arcs = (n: number, r: number, life: number) => {
            for (let i = 0; i < n; i++) {
              const a = f.rng.range(0, 6.28)
              f.bolt({
                at: [0, 0.2, 0],
                to: [Math.cos(a) * r * f.rng.range(0.6, 1), 0.05, Math.sin(a) * r * f.rng.range(0.6, 1)],
                width: 0.17,
                arc: f.rng.range(0, 0.25),
                branches: 3,
                life,
                strikes: 3,
                jag: 0.2,
              })
            }
          }
          arcs(7, 4.2, 0.3)
          f.burst(crackle, 40, { spread: 2, speed: 1.4 })
            .at(0.24, () => arcs(4, 3, 0.2))
            .at(0.46, () => arcs(2, 2, 0.18))
            .light({
              at: [0, 2.5, 0],
              bright: [
                [0, 3.4],
                [0.08, 0.7],
                [0.14, 2.4],
                [0.3, 0.5],
                [0.38, 1.1],
                [1, 0],
              ],
              reach: 26,
              life: 0.75,
              priority: 2,
            })
            .distort({
              look: 'shock',
              at: [0, 0.5, 0],
              size: [
                [0, 1],
                [1, 12, 'expoOut'],
              ],
              life: 0.4,
            })
            .ground(2.6, { char: 0.9, heat: 0.7, push: 'out' })
            .sound('thunder/near')
            .shake(0.85)
            .flash(0.55, 0.16)
            .impactFrame(0.08)
          scar(f, 'scorch', 1.9, 7)
          scar(f, 'cracks', 2.8, 5, {
            heat: [
              [0, 1],
              [0.3, 0.6],
              [0.6, 0],
              [1, 0],
            ],
          })
        })
        .at(0.5, (f) => f.stream(hearthSmoke, 14, 0.9, { palette: 'smoke', life: 0.4 }))
    },
  }),
  defineEffect({
    id: 'chain-lightning',
    about: 'A hard bright arc from `at` to `target`. Play one for each jump.',
    palette: 'lightning',
    reach: 3,
    peak: 0.1,
    seconds: 0.4,
    build: (fx) =>
      void fx
        .bolt({ width: 0.34, branches: 5, life: 0.32, strikes: 4, hold: 0.045, arc: 0.06, jag: 0.13 })
        .bolt({ width: 0.12, branches: 0, life: 0.26, strikes: 4, hold: 0.045, jag: 0.22, glow: 0.7 })
        .flare({ size: 1.5, life: 0.25, style: 'star' })
        .flare({ at: 'target', style: 'burst', size: 2, life: 0.1, erode: gone })
        .flare({
          at: 'target',
          style: 'star',
          size: [
            [0, 3],
            [1, 0.3],
          ],
          life: 0.25,
        })
        .burst(crackle, 14, { at: 'target' })
        .light({
          at: 'target',
          bright: [
            [0, 1.6],
            [0.3, 0.4],
            [0.5, 1],
            [1, 0],
          ],
          reach: 8,
          life: 0.35,
        })
        .sound('lightning/release'),
  }),
  defineEffect({
    id: 'meteor',
    about: 'A burning rock falls from the sky and lands at `at`. It hits at 0.9 s.',
    palette: 'fire',
    reach: 9,
    peak: 1.15,
    seconds: 4.2,
    build(fx) {
      const from = fx.vfx.spawn({
        at: fx.position,
        scale: fx.scale,
        palette: fx.palette,
        seconds: FOREVER,
        quiet: true,
        pace: fx.pace,
        frame: 'flight',
      })
      const start = fx.point([16, 34, 14])
      const p = start.clone()
      from.move(start).aim(p.clone().subVectors(fx.position, start))
      p.copy(start)
      from
        .billow({
          count: 7,
          spread: 0.35,
          size: 0.75,
          heat: [
            [0, 0.5],
            [0.5, 0.82],
            [1, 0.8],
          ],
          erode: 0,
          enter: 0.1,
          exit: 0.02,
        })
        .flare({ size: 6, glow: 0.8 })
        .flare({ style: 'burst', size: 4.6, spin: 0.6, glow: 0.8, erode: 0.25 })
        .beam({
          up: [0, 0, 1],
          length: [
            [0, 2],
            [0.5, 9],
            [1, 9],
          ],
          radius: 0.95,
          startWidth: 1.1,
          endWidth: 0,
          flow: -50,
          enter: 0.25,
          exit: 0.02,
          flares: false,
        })
        .trail({
          style: 'smoke',
          width: [
            [0, 1],
            [0.3, 1.9],
            [1, 2.6],
          ],
          linger: 1.4,
          palette: 'smoke',
          glow: 0.5,
          cover: 0.8,
          exit: 1.4,
        })
        .stream(embers, 110, undefined, { size: 1.8, spread: 3 })
        .stream(cinders, 14, undefined, { size: 1.2, speed: 0.4 })
        .light({ bright: 1.6, reach: 26, priority: 2 })
      fx.decal({
        look: 'glow',
        radius: [
          [0, 1],
          [1, 6],
        ],
        alpha: [
          [0, 0],
          [1, 1, 'quadIn'],
        ],
        life: 0.9,
      })
        .onEnd(() => from.stop(0.1))
        .sound('meteor/fall')
        .tick(() => {
          const t = Math.min(1, fx.age / 0.9)
          if (from.alive && !from.stopping) from.move(p.lerpVectors(start, fx.position, t ** 1.25))
        })
      fx.at(0.9, (f) => {
        from.stop(1.2)
        f.vfx.play('explosion', {
          at: f.position,
          scale: f.scale * 1.5,
          pace: paceFor(f.scale * 1.5),
          palette: f.palette,
          quiet: f.quiet,
          normal: f.normal,
        })
        kick(f, 8, { life: 2.6 })
        scar(f, 'cracks', 6.5, 12, {
          heat: [
            [0, 1],
            [0.4, 0.7],
            [0.8, 0],
            [1, 0],
          ],
        })
        f.burst(stones, 46, { size: 2.6, speed: 2, spread: 5 })
          .ring({
            radius: rush(13),
            height: 0.7,
            life: 0.9,
            width: [
              [0, 0.4],
              [1, 0.1],
            ],
            erode: gone,
          })
          .sound('earth/impact-big')
          .shake(1.2, 1.2)
      })
    },
  }),
]

export const elementals = [
  defineEffect({
    id: 'frost-nova',
    about: 'Cold races outward: ice stands up in rings, holds, and shatters.',
    palette: 'frost',
    reach: 5,
    peak: 0.55,
    seconds: 2.4,
    build(fx) {
      drawIn(fx, 0.16, 2, { at: [0, 0.8, 0] })
      fx.burst(gather, 22, { at: [0, 0.8, 0], life: 0.4 }).at(0.16, (f) => {
        crack(f, 4, { at: [0, 0.6, 0] })
        shock(f, 6, 0.6, { height: 0.35 })
        scar(f, 'frost', 4.8, 8)
        for (let i = 0; i < 3; i++)
          f.crystals({
            form: 'ring',
            count: 13 + i * 7,
            radius: 1.35 + i * 1.3,
            height: 0.95 + i * 0.4,
            lean: 24,
            delay: i * 0.055,
            life: 1.75,
            grow: spring,
            erode: [
              [0, 0],
              [0.8 + i * 0.04, 0],
              [1, 1, 'quadIn'],
            ],
            stagger: 0.03,
          })
        f.dome({ radius: rush(4.8, 0.1), half: true, life: 0.5, erode: gone, glow: 0.8 })
          .burst(flakes, 90, { spread: 6, speed: 2.2, size: 1.3 })
          .burst(mist, 20, { spread: 4.4, size: 1.5 })
          .light({
            at: [0, 1.5, 0],
            bright: [
              [0, 2],
              [0.2, 1],
              [1, 0],
            ],
            reach: 13,
            life: 1.4,
          })
          .ground(5, { frost: 1 })
          .sound('frost/impact-big')
          .shake(0.45)
          .flash(0.25)
          .at(1.45, () =>
            f
              .burst(shards, 80, { shape: { kind: 'disc', radius: 4.2, inner: 1 }, speed: 0.7, size: 1.2 })
              .burst(flakes, 50, { spread: 7, size: 1.2 })
              .sound('ice/crackle'),
          )
      })
    },
  }),
  defineEffect({
    id: 'ice-spikes',
    about: 'A line of ice tears forward along the ground.',
    palette: 'frost',
    reach: 5,
    peak: 0.6,
    seconds: 2.4,
    build(fx) {
      const n = 7
      for (let i = 0; i < n; i++)
        fx.at(i * 0.05, (f) => {
          const at = [f.rng.range(-0.25, 0.25), 0, -1.1 - i * 1.15] as const
          f.crystals({
            at,
            stay: true,
            form: 'cluster',
            count: 6,
            radius: 0.55,
            height: 0.9 + i * 0.26,
            lean: 30,
            life: 1.75,
            grow: spring,
            erode: [
              [0, 0],
              [0.84, 0],
              [1, 1, 'quadIn'],
            ],
            stagger: 0.04,
          })
            .burst(shards, 6, { at, size: 0.8 })
            .burst(flakes, 6, { at })
            .burst(mist, 2, { at })
            .decal({
              look: 'frost',
              at,
              stay: true,
              radius: rush(1.15, 0.4),
              life: 6,
              alpha: [
                [0, 1],
                [0.7, 1],
                [1, 0],
              ],
            })
            .flare({ at, style: 'burst', size: 1.7, life: 0.08, erode: gone })
        })
      fx.light({
        at: [0, 1, -4],
        bright: [
          [0, 0.4],
          [0.2, 1.2],
          [1, 0],
        ],
        reach: 11,
        life: 0.9,
      })
        .sound('frost/release')
        .shake(0.35)
        .at(1.65, (f) =>
          f.burst(shards, 50, { at: [0, 0.6, -4.5], shape: { kind: 'box', half: [0.7, 0.6, 3.8] }, speed: 0.6 }).sound('ice/crackle'),
        )
    },
  }),
  defineEffect({
    id: 'earth-spikes',
    about: 'Stone teeth bite up out of the ground in a line.',
    palette: 'stone',
    reach: 5,
    peak: 0.6,
    seconds: 2.6,
    build(fx) {
      for (let i = 0; i < 7; i++)
        fx.at(i * 0.06, (f) => {
          const at = [f.rng.range(-0.3, 0.3), 0, -1.2 - i * 1.25] as const
          // Every other one, since only a few lights can burn at a time.
          if (i % 2) {
            const bright: Track = [
              [0, 1.5],
              [1, 0],
            ]
            f.light({ at: [at[0], 1.3, at[2]], palette: 'earth', bright, reach: 6, life: 0.7 })
          }
          f.crystals({
            at,
            stay: true,
            form: 'cluster',
            count: 5,
            radius: 0.6,
            height: 1 + i * 0.3,
            girth: 0.4,
            lean: 26,
            inner: 0,
            life: 2,
            grow: [
              [0, 0],
              [0.05, 1.1, 'expoOut'],
              [0.09, 1],
              [0.8, 1],
              [1, 0, 'quadIn'],
            ],
            erode: 0,
            stagger: 0.04,
          })
            .burst(stones, 9, { at, speed: 1 })
            .burst(dust, 5, { at, size: 1.3 })
            .decal({
              look: 'cracks',
              at,
              stay: true,
              radius: rush(1.4, 0.5),
              heat: [
                [0, 1],
                [0.08, 0.5],
                [0.2, 0],
                [1, 0],
              ],
              life: 7,
              alpha: [
                [0, 1],
                [0.75, 1],
                [1, 0],
              ],
            })
        })
      fx.sound('earth/release').shake(0.6, 0.7)
    },
  }),
  defineEffect({
    id: 'fire-wall',
    about: 'A sheet of flame across the way. Runs until stopped.',
    palette: 'fire',
    reach: 3.8,
    seconds: FOREVER,
    build(fx) {
      for (let i = -3; i <= 3; i++)
        fx.flames({
          at: [i * 0.95, 0, 0],
          delay: Math.abs(i) * 0.05,
          count: 11,
          radius: 0.62,
          height: [
            [0, 0],
            [0.25, 3.1, 'backOut'],
            [0.5, 2.6],
            [1, 0, 'quadIn'],
          ],
          girth: 0.52,
        })
      fx.stream(embers, 60, undefined, { shape: { kind: 'box', half: [3.2, 0.2, 0.3] } })
        .stream(hearthSmoke, 26, undefined, {
          at: [0, 2.2, 0],
          palette: 'smoke',
          size: 2,
          life: 0.45,
          shape: { kind: 'box', half: [3, 0.2, 0.2] },
        })
        .decal({ look: 'scorch', radius: 3.8, heat: 0.7 })
        .light({
          at: [0, 1.4, 0],
          bright: [
            [0, 0],
            [0.5, 1.3],
            [1, 0],
          ],
          reach: 13,
          flicker: 0.45,
        })
        .distort({ look: 'haze', at: [0, 3.2, 0], size: 7, tall: 0.6 })
        .ground(3.4, { heat: 1, char: 0.8 })
        .sound('fire/release')
    },
  }),
  defineEffect({
    id: 'campfire',
    about: 'A small, steady fire with a thread of smoke.',
    palette: 'fire',
    reach: 1,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .flames({
          count: 15,
          radius: 0.3,
          height: [
            [0, 0],
            [0.5, 0.95],
            [1, 0],
          ],
        })
        .stream(embers, 7, undefined, { size: 0.7, speed: 0.6 })
        .stream(hearthSmoke, 10, undefined, { at: [0, 0.9, 0], palette: 'smoke', life: 0.6 })
        .light({
          at: [0, 0.6, 0],
          bright: [
            [0, 0],
            [0.5, 0.9],
            [1, 0],
          ],
          reach: 8,
          flicker: 0.55,
          priority: 0,
        })
        .distort({ look: 'haze', at: [0, 1.4, 0], size: 1.8, power: 0.7 }),
  }),
  defineEffect({
    id: 'chimney-smoke',
    about: 'Somebody is at home: a thin, pale thread of wood smoke.',
    palette: 'vapor',
    reach: 3,
    seconds: FOREVER,
    // Close enough together that the puffs join into one thread.
    build: (fx) => void fx.stream(hearthSmoke, 14),
  }),
  defineEffect({
    id: 'smoke-column',
    about: 'Tall, leaning smoke from something burning far away.',
    palette: 'smoke',
    reach: 5,
    seconds: FOREVER,
    build: (fx) =>
      void fx.stream(smoke, 24, undefined, { size: 2.8, life: 2.6, speed: 1.6, spread: 1.6 }).stream(ash, 7, undefined, { spread: 2 }),
  }),
  defineEffect({
    id: 'geyser',
    about: 'Water erupts from the ground and rains back down.',
    palette: 'water',
    reach: 4,
    peak: 0.7,
    seconds: 2.6,
    build(fx) {
      fx.splash({ radius: 1.7, height: 2.2, life: 1 })
        .tendrils({
          count: 7,
          form: 'burst',
          surface: 'water',
          length: 5,
          thick: 0.5,
          radius: 0.35,
          curl: 0.15,
          life: 1.7,
          grow: [
            [0, 0],
            [0.2, 1, 'expoOut'],
            [0.6, 0.9],
            [1, 0, 'quadIn'],
          ],
        })
        .stream(droplets, 150, 1.2, { speed: 1.5, size: 1.4, spread: 1.6 })
        .stream(spray, 26, 1.2, { speed: 2.1, size: 1.6 })
        .ring({ style: 'wave', radius: rush(4), width: 0.3, life: 1.2, erode: gone, glow: 0.5 })
        .at(1.1, (f) => f.splash({ radius: 2, height: 1, life: 0.9 }).burst(spray, 12, { spread: 4 }))
        .ground(3.4, { wet: 1 })
        .sound('water/impact-big')
        .shake(0.35)
      scar(fx, 'splat', 2.8, 6, { heat: 0 })
    },
  }),
  defineEffect({
    id: 'tidal-wave',
    about: 'A breaking wave. Move the effect forward to drive it, or let it roll on its own.',
    palette: 'water',
    reach: 6.5,
    seconds: FOREVER,
    build(fx) {
      fx.wave({
        width: 11,
        height: [
          [0, 0],
          [0.4, 3.5, 'quadOut'],
          [0.5, 3.3],
          [1, 0, 'quadIn'],
        ],
        enter: 0.8,
      })
        .stream(spray, 44, undefined, { at: [0, 2.7, -0.7], shape: { kind: 'box', half: [4.6, 0.3, 0.3] }, size: 1.5 })
        .stream(droplets, 90, undefined, { at: [0, 2.9, -0.8], shape: { kind: 'box', half: [4.6, 0.2, 0.2] } })
        .stream(mist, 8, undefined, { at: [0, 0.3, -2], shape: { kind: 'box', half: [4.6, 0.2, 0.3] }, size: 1.3 })
        .sound('wave/crash')
        .shake(0.3, 1.5)
    },
  }),
]

export const wonders = [
  defineEffect({
    id: 'tornado',
    about: 'A roaring funnel with stone and leaves in its grip. Move the effect to steer it.',
    palette: 'dust',
    reach: 9,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .funnel({
          radius: [
            [0, 0.8],
            [0.5, 4.4, 'cubicOut'],
            [1, 6],
          ],
          height: [
            [0, 2],
            [0.5, 15, 'cubicOut'],
            [1, 16],
          ],
          enter: 1.6,
          exit: 1.6,
          layers: 5,
        })
        .funnel({
          palette: 'physical',
          radius: [
            [0, 1],
            [0.5, 5.3],
            [1, 7],
          ],
          height: [
            [0, 2],
            [0.5, 14],
            [1, 14],
          ],
          layers: 1,
          lit: 0.6,
          cover: 0.3,
          spin: 1.5,
          erode: [
            [0, 1],
            [0.5, 0.62],
            [1, 1],
          ],
          enter: 1.8,
          exit: 1.2,
        })
        .stream(dust, 60, undefined, { shape: { kind: 'disc', radius: 2.2, inner: 0.8 }, aim: 'tangent', size: 2.6, speed: 1.6 })
        .stream(gyre, 34)
        .stream(gyreLeaves, 26)
        .stream(gusts, 26, undefined, { spread: 5, size: 2.4, at: [0, 1.5, 0] })
        .stream(smoke, 6, undefined, { palette: 'dust', size: 2.4, spread: 5 })
        .distort({ look: 'haze', at: [0, 5, 0], size: 9, tall: 1.4, power: 0.7 })
        .sound('tornado/loop')
        .every(0.4, () => fx.ground(4, { push: [fx.rng.range(-1, 1), fx.rng.range(-1, 1)] }).shake(0.16, 0.5)),
  }),
  defineEffect({
    id: 'singularity',
    about: 'A black hole. It bends the picture behind it and pulls in light, stone, and air. End it with `singularity-collapse`.',
    palette: 'fire',
    reach: 7,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .blackHole({ radius: 1, up: [0.32, 1, 0.24] })
        .stream(infall, 90, undefined, { up: [0.32, 1, 0.24] })
        .stream(infallRock, 16)
        .stream(inflow, 26, undefined, { spread: 5.5, size: 2, life: 1.5 })
        .light({
          bright: [
            [0, 0],
            [0.5, 1.2],
            [1, 0],
          ],
          reach: 17,
          priority: 2,
        })
        .mood({ tint: '#a48cff', stops: -0.7 })
        .sound('blackhole/open')
        .every(0.5, () => fx.shake(0.12, 0.6)),
  }),
  defineEffect({
    id: 'singularity-collapse',
    about: 'A black hole falls into itself, and everything it swallowed comes back at once.',
    palette: 'fire',
    reach: 12,
    peak: 0.75,
    seconds: 2.6,
    build(fx) {
      fx.blackHole({
        radius: [
          [0, 1],
          [0.6, 1.35, 'sineOut'],
          [1, 0, 'expoIn'],
        ],
        disk: [
          [0, 1],
          [0.8, 2.4],
          [1, 4],
        ],
        up: [0.32, 1, 0.24],
        life: 0.55,
      })
        .burst(inflow, 60, { spread: 6, size: 2.4, life: 0.7 })
        .sound('blackhole/collapse')
        .at(0.6, (f) => {
          crack(f, 14)
          f.flare({
            style: 'star',
            stretch: 3.4,
            size: [
              [0, 13],
              [1, 2, 'quadIn'],
            ],
            life: 0.55,
          })
            .dome({ radius: rush(9, 0.05), life: 0.6, erode: gone })
            .ring({
              up: [0.32, 1, 0.24],
              radius: rush(16, 0.05),
              width: [
                [0, 0.5],
                [1, 0.08],
              ],
              life: 0.8,
              erode: gone,
            })
            .ring({ up: [0.32, 1, 0.24], style: 'line', radius: rush(21, 0.05), width: 0.03, life: 1.1, erode: gone })
            .burst(streaks, 60, { size: 3, speed: 2.4 })
            .burst(embers, 110, { spread: 8, speed: 2.6, size: 2.4 })
            .burst(stones, 36, { size: 2, speed: 2 })
            .light({
              bright: [
                [0, 4],
                [0.2, 1.6],
                [1, 0],
              ],
              reach: 34,
              life: 1.4,
              priority: 2,
            })
            .distort({
              look: 'shock',
              size: [
                [0, 1],
                [1, 26, 'expoOut'],
              ],
              life: 0.7,
            })
            .sound('explosion/large')
            .shake(1.3, 1)
            .flash(0.7, 0.35)
            .impactFrame(0.16)
            .radialBlur(0.9, 0.6)
        })
    },
  }),
  defineEffect({
    id: 'energy-beam',
    about: 'A held beam from `at` to `target`. Steer it with `aimAt`.',
    palette: 'arcane',
    reach: 3.5,
    seconds: FOREVER,
    build: (fx) =>
      void fx
        .beam({
          along: 'target',
          radius: [
            [0, 0.05],
            [0.2, 0.62, 'backOut'],
            [0.5, 0.42],
            [1, 0],
          ],
          enter: 0.3,
          exit: 0.2,
          startWidth: 0.5,
        })
        .ring({ along: 'target', style: 'line', radius: 0.8, width: 0.1, enter: 0.15, exit: 0.15 })
        .every(0.1, () =>
          fx
            .ring({
              along: 'target',
              radius: rush(1.4, 0.3),
              width: [
                [0, 0.4],
                [1, 0.1],
              ],
              life: 0.26,
              erode: gone,
              glow: 0.6,
            })
            .ring({
              at: 'target',
              radius: rush(2, 0.2),
              width: [
                [0, 0.5],
                [1, 0.1],
              ],
              life: 0.3,
              erode: gone,
              glow: 0.7,
            }),
        )
        .stream(sparks, 60, undefined, { at: 'target', size: 1.3 })
        .stream(streaks, 36, undefined, { at: 'target' })
        .stream(embers, 26, undefined, { at: 'target' })
        .stream(gather, 30, undefined, { spread: 0.8 })
        .light({
          at: 'target',
          bright: [
            [0, 0],
            [0.5, 1.5],
            [1, 0],
          ],
          reach: 11,
          flicker: 0.4,
        })
        .light({
          bright: [
            [0, 0],
            [0.5, 0.7],
            [1, 0],
          ],
          reach: 6,
        })
        .sound('magic/beam')
        .shake(0.25, 0.6),
  }),
  defineEffect({
    id: 'sky-pillar',
    about: 'A column of light from the heavens, wide as a house at scale 1 and as a city at 40.',
    palette: 'light',
    reach: 11,
    peak: 0.95,
    seconds: 3.6,
    build(fx) {
      fx.rune({
        design: 'gate',
        radius: 5,
        ground: true,
        life: 3.4,
        draw: [
          [0, 0],
          [0.18, 1, 'sineInOut'],
          [1, 1],
        ],
        erode: [
          [0, 0],
          [0.75, 0],
          [1, 1],
        ],
      })
        .beam({
          radius: [
            [0, 0.05],
            [1, 0.12],
          ],
          length: 220,
          life: 0.62,
          flares: false,
        })
        .stream(rising, 40, 0.6, { spread: 3 })
        .sound('light/cast')
        .at(0.62, (f) => {
          crack(f, 11, { at: [0, 1, 0] })
          for (let i = 0; i < 3; i++) shock(f, 9 + i * 4, 0.6 + i * 0.16, { delay: i * 0.12, height: 0.8 })
          kick(f, 8, { life: 2.6 })
          scar(f, 'scorch', 5, 9)
          f.beam({
            radius: [
              [0, 3.6],
              [0.08, 2.7],
              [0.6, 2.4],
              [0.85, 1.6],
              [1, 0, 'cubicIn'],
            ],
            length: 220,
            life: 2.1,
            twist: 1.6,
            flow: 90,
            flares: false,
          })
            .stream(embers, 90, 1.7, { spread: 7, size: 2, speed: 1.8 })
            .stream(streaks, 50, 1.6, { spread: 9, size: 1.8, aim: 'up' })
            .burst(stones, 30, { spread: 6, speed: 1.6, size: 1.6 })
            .every(
              0.16,
              () =>
                f.ring({
                  radius: rush(8),
                  width: [
                    [0, 0.4],
                    [1, 0.1],
                  ],
                  life: 0.5,
                  erode: gone,
                  glow: 0.7,
                }),
              10,
            )
            .light({
              at: [0, 4, 0],
              bright: [
                [0, 3],
                [0.2, 2],
                [0.8, 1.6],
                [1, 0],
              ],
              reach: 36,
              life: 2.2,
              priority: 2,
            })
            .distort({ look: 'haze', at: [0, 5, 0], size: 17, life: 2.2 })
            .sound('light/impact-big')
            .shake(1, 2)
            .flash(0.6, 0.4)
            .impactFrame(0.12)
            .radialBlur(0.7, 0.6)
        })
    },
  }),
]
