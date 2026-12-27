import { defineEffect } from '../effect.ts'
import type { Triple } from '../particle-def.ts'
import { dust, embers, gather, glints, gusts, inflow, rising, shards, smoke, sparks, stones, streaks } from './particles.ts'
import { crack, debris, gone, kick, rays, rush, scar, shock } from './phrases.ts'

export const meleeEffects = [
  defineEffect({
    id: 'slash',
    about: 'One clean cut. Set `params.roll` in degrees and `params.flip` to match the swing.',
    palette: 'blade',
    reach: 2,
    peak: 0.12,
    seconds: 0.45,
    frame: 'flight',
    build: (fx) =>
      void fx
        .slash({ radius: 1.8, width: 0.85, arc: 165, roll: fx.param('roll', 0), flip: fx.param('flip', 0) > 0, life: 0.4 })
        .sound('swing/light'),
  }),
  defineEffect({
    id: 'slash-heavy',
    about: 'A slow, wide cut with a second skin of light and dust torn off the ground.',
    palette: 'blade',
    reach: 2.7,
    peak: 0.16,
    seconds: 0.8,
    frame: 'flight',
    build(fx) {
      const [roll, flip] = [fx.param('roll', 0), fx.param('flip', 0) > 0]
      fx.slash({ radius: 2.5, width: 1.5, arc: 200, roll, flip, life: 0.55 })
        .slash({ radius: 2.62, width: 0.35, arc: 200, roll, flip, life: 0.42, rough: 0.3, glow: 1.5 })
        .slash({ radius: 2.2, width: 1.7, arc: 180, roll: roll + 4, flip, life: 0.7, delay: 0.06, glow: 0.45, rough: 1 })
        .burst(streaks, 12, { shape: { kind: 'disc', radius: 2.2, inner: 1.8 }, aim: 'tangent', speed: 0.5 })
        .burst(dust, 12, { spread: 6, at: [0, -1, 0] })
        .light({ bright: 0.5, reach: 6, life: 0.25, priority: 0 })
        .sound('swing/heavy')
        .shake(0.12)
    },
  }),
  defineEffect({
    id: 'slash-cross',
    about: 'Two cuts that cross, and a glint where they meet.',
    palette: 'blade',
    reach: 2.2,
    peak: 0.24,
    seconds: 0.8,
    frame: 'flight',
    build(fx) {
      fx.slash({ radius: 2, width: 1, arc: 150, roll: 48, life: 0.42 })
        .slash({ radius: 2, width: 1, arc: 150, roll: -48, flip: true, life: 0.42, delay: 0.1 })
        .sound('swing/light')
        .at(0.2, (f) => {
          crack(f, 1.5, { at: [0, 0, -1.7] })
          f.burst(glints, 7, { at: [0, 0, -1.7] })
            .burst(streaks, 14, { at: [0, 0, -1.7], speed: 0.8 })
            .sound('swing/heavy')
        })
    },
  }),
  defineEffect({
    id: 'thrust',
    about: 'A lunge: a lance of light with rings bursting along it.',
    palette: 'blade',
    reach: 2.8,
    peak: 0.1,
    seconds: 0.45,
    frame: 'flight',
    build(fx) {
      fx.beam({
        along: 'dir',
        length: [
          [0, 0.8],
          [0.25, 3.4, 'expoOut'],
          [1, 3.6],
        ],
        radius: [
          [0, 0.16],
          [1, 0],
        ],
        startWidth: 0.2,
        endWidth: 0,
        life: 0.24,
        flow: 60,
        flares: false,
      })
      for (let i = 0; i < 3; i++)
        fx.ring({
          along: 'dir',
          at: [0, 0, -1.1 - i * 0.85],
          delay: 0.03 * i,
          radius: rush(0.75 - i * 0.18, 0.2),
          width: [
            [0, 0.4],
            [1, 0.12],
          ],
          life: 0.24,
          erode: gone,
        })
      fx.flare({
        style: 'star',
        at: [0, 0, -3.4],
        size: [
          [0, 0.4],
          [0.2, 1.9, 'expoOut'],
          [1, 0.2],
        ],
        life: 0.22,
      })
        .burst(streaks, 12, { aim: 'forward', speed: 0.9, at: [0, 0, -1] })
        .sound('swing/thrust')
    },
  }),
  defineEffect({
    id: 'spin-slash',
    about: 'A full circle of steel that whips up the air.',
    palette: 'blade',
    reach: 2.5,
    peak: 0.16,
    seconds: 0.8,
    frame: 'flight',
    build(fx) {
      fx.slash({ radius: 2.3, width: 1.2, arc: 359, life: 0.5 })
        .slash({ radius: 2, width: 0.9, arc: 359, turn: 2.4, life: 0.5, delay: 0.09, rise: 0.4, glow: 0.7 })
        .burst(gusts, 18, { spread: 3.4 })
        .burst(dust, 16, { spread: 7, at: [0, -1, 0] })
        .sound('swing/spin')
    },
  }),
  defineEffect({
    id: 'cleave',
    about: 'A cut the size of a house that splits the ground ahead of it.',
    palette: 'arcane',
    reach: 7,
    peak: 0.26,
    seconds: 1.6,
    frame: 'surface',
    build(fx) {
      fx.slash({ at: [0, 1.4, 0], radius: 7, width: 3.4, arc: 190, roll: 82, life: 0.62 })
        .slash({ at: [0, 1.4, 0], radius: 7.25, width: 0.7, arc: 190, roll: 82, life: 0.46, rough: 0.2, glow: 1.6 })
        .slash({ at: [0, 1.4, 0], radius: 6.2, width: 3.4, arc: 170, roll: 84, life: 0.85, delay: 0.05, glow: 0.4, rough: 1 })
        .sound('swing/giant')
        .at(0.1, (f) => {
          for (let i = 0; i < 6; i++)
            f.at(i * 0.028, () => {
              const at: Triple = [f.rng.range(-0.3, 0.3), 0.1, -2 - i * 1.7]
              f.decal({
                look: 'cracks',
                at,
                radius: rush(1.5, 0.4),
                life: 5,
                stay: true,
                heat: [
                  [0, 1],
                  [0.4, 0.4],
                  [0.8, 0],
                  [1, 0],
                ],
                alpha: [
                  [0, 1],
                  [0.8, 1],
                  [1, 0],
                ],
              })
                .burst(stones, 9, { at, speed: 1.1 })
                .burst(dust, 6, { at, size: 1.4 })
                .burst(embers, 5, { at })
            })
          f.light({
            at: [0, 1.5, -4],
            bright: [
              [0, 1.8],
              [1, 0, 'quadOut'],
            ],
            reach: 14,
            life: 0.5,
          })
            .shake(0.5)
            .radialBlur(0.35)
            .impactFrame(0.07)
        })
    },
  }),
  defineEffect({
    id: 'block',
    about: 'A blow caught on a guard: a hard ring facing the attacker and a fan of sparks.',
    palette: 'steel',
    reach: 1.4,
    peak: 0.08,
    seconds: 0.45,
    frame: 'flight',
    build(fx) {
      crack(fx, 1.1)
      fx.ring({ along: 'dir', style: 'line', radius: rush(0.95, 0.3), width: 0.16, life: 0.22, erode: gone })
        .ring({
          along: 'dir',
          radius: rush(1.3, 0.2),
          width: [
            [0, 0.5],
            [1, 0.1],
          ],
          life: 0.26,
          erode: gone,
          glow: 0.7,
        })
        .burst(sparks, 22, { up: [0, 0.35, 1], speed: 0.85 })
        .light({ bright: 0.8, reach: 5, life: 0.2, priority: 0 })
        .sound('block/metal')
        .shake(0.12)
    },
  }),
  defineEffect({
    id: 'guard-break',
    about: 'A guard gives way: the ring shatters into pieces of light.',
    palette: 'crimson',
    reach: 1.8,
    peak: 0.12,
    seconds: 0.8,
    frame: 'flight',
    build(fx) {
      crack(fx, 1.9)
      shock(fx, 1.7, 0.32, { palette: 'crimson' })
      fx.barrier({
        form: 'shield',
        up: [0, 0, -1],
        at: [0, 0, 1],
        radius: 1.3,
        arc: 60,
        build: 1,
        fill: 0.7,
        life: 0.4,
        erode: [
          [0, 0.15],
          [1, 1, 'quadOut'],
        ],
        glow: 1.3,
      })
        .burst(shards, 26, { palette: 'crimson', speed: 0.9 })
        .burst(sparks, 16)
        .light({ bright: 1, reach: 6, life: 0.4 })
        .sound('guard/break')
        .shake(0.3)
        .chroma(0.6)
    },
  }),
  defineEffect({
    id: 'parry',
    about: 'The perfect block: a held star of light, two clean rings, and a storm of sparks.',
    palette: 'gold',
    reach: 2,
    peak: 0.12,
    seconds: 0.8,
    frame: 'flight',
    build(fx) {
      fx.flare({
        style: 'star',
        size: [
          [0, 1],
          [0.1, 5.2, 'expoOut'],
          [0.35, 4],
          [1, 0, 'cubicIn'],
        ],
        life: 0.42,
      })
        .flare({
          style: 'star',
          size: [
            [0, 3],
            [1, 0.4, 'quadIn'],
          ],
          stretch: 3.2,
          life: 0.32,
        })
        .flare({
          style: 'burst',
          size: [
            [0, 1.4],
            [0.4, 2.3, 'expoOut'],
            [1, 2.4],
          ],
          life: 0.1,
          erode: gone,
        })
        .ring({ along: 'dir', style: 'line', radius: rush(1.7, 0.15), width: 0.09, life: 0.4, erode: gone })
        .ring({ along: 'dir', style: 'line', radius: rush(1.1, 0.15), width: 0.12, life: 0.4, delay: 0.05, erode: gone })
        .burst(sparks, 44, { up: [0, 0.4, 1], speed: 1.1 })
        .burst(glints, 9)
        .light({
          bright: [
            [0, 1.6],
            [0.3, 1],
            [1, 0],
          ],
          reach: 8,
          life: 0.45,
        })
        .sound('parry/ring')
        .shake(0.22)
        .chroma(0.9, 0.25)
        .radialBlur(0.25, 0.25)
    },
  }),
  defineEffect({
    id: 'charge-up',
    about: 'Power gathers for as long as it plays. Follow with `charge-ready` or a release.',
    palette: 'arcane',
    reach: 1.6,
    seconds: Number.POSITIVE_INFINITY,
    build(fx) {
      fx.flare({
        style: 'glow',
        size: [
          [0, 0.1],
          [0.5, 0.95, 'sineOut'],
          [0.7, 1.2],
          [1, 0],
        ],
        enter: 1.4,
        exit: 0.15,
      })
        .flare({
          style: 'star',
          size: [
            [0, 0],
            [0.5, 1.5, 'sineIn'],
            [1, 0],
          ],
          spin: 0.12,
          enter: 1.4,
          exit: 0.12,
        })
        .stream(gather, 46)
        .stream(inflow, 15)
        .stream(rising, 10, undefined, { at: [0, -1, 0] })
        .light({
          bright: [
            [0, 0],
            [0.5, 0.7],
            [1, 0],
          ],
          reach: 6,
          enter: 1.4,
          exit: 0.2,
          flicker: 0.25,
        })
        .every(0.42, () =>
          fx.ring({
            style: 'line',
            radius: [
              [0, 1.5],
              [1, 0.1, 'cubicIn'],
            ],
            up: [fx.rng.range(-0.7, 0.7), 1, fx.rng.range(-0.7, 0.7)],
            alpha: [
              [0, 0],
              [0.5, 0.8],
              [1, 1],
            ],
            width: 0.1,
            life: 0.42,
          }),
        )
        .sound('magic/gather')
    },
  }),
  defineEffect({
    id: 'charge-ready',
    about: 'The instant a charged attack is ready: a glint and one thin ring.',
    palette: 'arcane',
    reach: 1.4,
    seconds: 0.5,
    build: (fx) =>
      void fx
        .flare({
          style: 'star',
          size: [
            [0, 0.4],
            [0.2, 2.8, 'expoOut'],
            [1, 0],
          ],
          life: 0.36,
        })
        .ring({ style: 'line', radius: rush(1.4, 0.2), width: 0.08, life: 0.35, erode: gone })
        .burst(glints, 6)
        .light({ bright: 1, reach: 6, life: 0.3 })
        .sound('magic/charged'),
  }),
  defineEffect({
    id: 'finisher',
    about: 'A flurry of cuts from every side, a held breath, then all the force at once.',
    palette: 'crimson',
    reach: 3.2,
    peak: 0.6,
    seconds: 1.7,
    frame: 'flight',
    build(fx) {
      for (let i = 0; i < 6; i++)
        fx.at(i * 0.055, () => {
          const roll = i * 67 + fx.rng.range(-12, 12)
          fx.slash({ at: [0, 0, 1.9], radius: 2.4, width: 0.55, arc: 95, roll, flip: i % 2 > 0, life: 0.34, rough: 0.5 })
            .burst(streaks, 4, { speed: 0.8 })
            .sound('swing/light', { pitch: 0.9 + i * 0.07, volume: 0.6 })
        })
      fx.at(0.36, (f) =>
        f.flare({
          style: 'star',
          size: [
            [0, 0.2],
            [1, 1.2, 'quadIn'],
          ],
          life: 0.12,
        }),
      ).at(0.48, (f) => {
        crack(f, 3.6)
        shock(f, 3.4, 0.4, { palette: f.palette })
        rays(f, 34, { size: 1.3 })
        // Two huge cuts cross, over a splash of black that gives them something to shine against.
        f.flare({
          style: 'burst',
          palette: 'shadow',
          size: rush(6.4, 0.25),
          life: 0.5,
          erode: [
            [0, 0.02],
            [0.3, 0.12],
            [1, 1, 'quadIn'],
          ],
          cover: 1,
          glow: 0.4,
        })
        for (const roll of [38, -52])
          f.slash({ at: [0, 0, 3.4], radius: 4.2, width: 1.3, arc: 120, roll, flip: roll < 0, life: 0.6, rough: 0.7, glow: 1.3 })
        f.burst(embers, 40)
          .burst(streaks, 20, { speed: 1.4 })
          .light({
            bright: [
              [0, 1.8],
              [1, 0],
            ],
            reach: 12,
            life: 0.6,
          })
          .distort({
            look: 'shock',
            size: [
              [0, 1],
              [1, 8, 'expoOut'],
            ],
            life: 0.4,
          })
          .sound('combat/finisher')
          .shake(0.7)
          .impactFrame(0.11)
          .radialBlur(0.6)
      })
    },
  }),
]

export const movementEffects = [
  defineEffect({
    id: 'dust-step',
    about: 'A footfall at a run.',
    palette: 'dust',
    reach: 0.7,
    seconds: 0.2,
    build: (fx) => void fx.burst(dust, 3, { size: 0.55, speed: 0.5 }),
  }),
  defineEffect({
    id: 'dust-jump',
    about: 'A push off the ground.',
    palette: 'dust',
    reach: 1,
    seconds: 0.5,
    build(fx) {
      kick(fx, 0.75, { life: 0.6, smoke: fx.palette })
      fx.burst(dust, 6, { size: 0.7 })
    },
  }),
  defineEffect({
    id: 'dust-land',
    about: 'A landing. Scale it with the height of the fall.',
    palette: 'dust',
    reach: 1.5,
    seconds: 0.8,
    build(fx) {
      kick(fx, 1.15, { life: 0.8, smoke: fx.palette })
      fx.burst(dust, 9)
        .burst(stones, 7, { size: 0.55, speed: 0.6 })
        .ring({
          palette: 'physical',
          radius: rush(1.4),
          life: 0.28,
          width: [
            [0, 0.5],
            [1, 0.1],
          ],
          erode: gone,
          glow: 0.35,
        })
        .ground(0.9, { press: 0.4, push: 'out' })
    },
  }),
  defineEffect({
    id: 'ground-slam',
    about: 'A dive into the ground: cracks, a wall of dust, and flying stone.',
    palette: 'physical',
    reach: 3.6,
    seconds: 1.4,
    build(fx) {
      crack(fx, 2.4)
      shock(fx, 4)
      kick(fx, 3)
      debris(fx, 34, { spread: 1.8, speed: 1.15 })
      scar(fx, 'cracks', 2.2, 6, {
        heat: [
          [0, 0.8],
          [0.12, 0],
          [1, 0],
        ],
      })
      fx.light({ bright: 0.9, reach: 8, life: 0.3 })
        .distort({
          look: 'shock',
          size: [
            [0, 1],
            [1, 8, 'expoOut'],
          ],
          life: 0.35,
        })
        .ground(3, { push: 'out' })
        .sound('earth/impact')
        .shake(0.5)
        .radialBlur(0.3)
    },
  }),
  defineEffect({
    id: 'dust-slide',
    about: 'A long slide. Attach it, and stop it when the slide ends.',
    palette: 'dust',
    reach: 1.1,
    seconds: Number.POSITIVE_INFINITY,
    build: (fx) => void fx.stream(dust, 38, undefined, { size: 0.8, speed: 0.7 }).stream(stones, 9, undefined, { size: 0.45, speed: 0.5 }),
  }),
  defineEffect({
    id: 'air-jump',
    about: 'A step on nothing: a disc of air snaps flat underfoot.',
    palette: 'wind',
    reach: 1.3,
    seconds: 0.5,
    build: (fx) =>
      void fx
        .ring({ style: 'line', radius: rush(0.85, 0.2), width: 0.12, life: 0.32, erode: gone })
        .ring({
          radius: rush(1.25, 0.15),
          width: [
            [0, 0.6],
            [1, 0.15],
          ],
          life: 0.3,
          erode: gone,
          glow: 0.7,
        })
        .ring({ style: 'line', at: [0, -0.28, 0], radius: rush(0.5, 0.2), width: 0.14, delay: 0.05, life: 0.28, erode: gone })
        .burst(gusts, 9, { up: [0, -1, 0] })
        .flare({ style: 'glow', size: 1, life: 0.14, glow: 0.6 })
        .sound('move/airjump'),
  }),
  defineEffect({
    id: 'dash',
    about: 'A burst of speed. Point `dir` the way they go.',
    palette: 'wind',
    reach: 1.5,
    seconds: 0.5,
    frame: 'flight',
    build: (fx) =>
      void fx
        .ring({
          along: 'dir',
          radius: rush(1.15, 0.15),
          width: [
            [0, 0.6],
            [1, 0.12],
          ],
          life: 0.28,
          erode: gone,
        })
        .ring({ along: 'dir', at: [0, 0, -0.7], style: 'line', radius: rush(0.7, 0.2), width: 0.12, delay: 0.04, life: 0.26, erode: gone })
        .burst(streaks, 16, { up: [0, 0, 1], shape: { kind: 'disc', radius: 0.6 }, aim: 'up', speed: 0.6 })
        .burst(gusts, 8, { up: [0, 0, 1] })
        .burst(dust, 8, { at: [0, -0.9, 0] })
        .sound('move/dash'),
  }),
  defineEffect({
    id: 'dodge',
    about: 'A sidestep that leaves the air swirling. Pair it with `fx.ghost(model)` for afterimages.',
    palette: 'wind',
    reach: 1.3,
    seconds: 0.45,
    frame: 'flight',
    build: (fx) =>
      void fx
        .burst(gusts, 14, { up: [0, 0, 1] })
        .burst(dust, 7, { at: [0, -0.9, 0], size: 0.8 })
        .flare({
          style: 'glow',
          size: [
            [0, 1.6],
            [1, 0.4],
          ],
          stretch: 1.9,
          life: 0.16,
          glow: 0.5,
        })
        .sound('move/dodge'),
  }),
  defineEffect({
    id: 'wind-trail',
    about: 'Long ribbons of air behind anything fast. Attach it to a runner, a glider, or an arrow.',
    palette: 'wind',
    reach: 1.2,
    seconds: Number.POSITIVE_INFINITY,
    frame: 'flight',
    build(fx) {
      for (let i = 0; i < 3; i++)
        fx.trail({
          at: [Math.cos(i * 2.1) * 0.35, Math.sin(i * 2.1) * 0.35, 0],
          width: [
            [0, 0.05],
            [1, 0],
          ],
          linger: 0.4 + i * 0.12,
          glow: 0.7,
          cover: 0.1,
          wave: [0.05, 0.3],
        })
    },
  }),
  defineEffect({
    id: 'smoke-bomb',
    about: 'Thick smoke that hides a getaway.',
    palette: 'smoke',
    reach: 2.4,
    peak: 0.6,
    seconds: 2.6,
    build(fx) {
      fx.flare({ style: 'burst', palette: 'physical', size: 1.6, life: 0.09, erode: gone })
        .billow({
          count: 18,
          form: 'dome',
          life: 2.4,
          spread: rush(1.5, 0.15),
          size: [
            [0, 0.3],
            [0.2, 0.95, 'expoOut'],
            [1, 1.25],
          ],
          rise: [
            [0, 0],
            [1, 0.8],
          ],
          heat: 0,
          smoke: 'vapor',
          erode: [
            [0, 0],
            [0.4, 0.12],
            [1, 1, 'sineInOut'],
          ],
        })
        .burst(smoke, 12, { spread: 3, palette: 'vapor' })
        .sound('collapse/dust')
    },
  }),
]
