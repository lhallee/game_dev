import { type Cancel, defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

/** A hit frees the feet from this frame on, without waiting for the swing to finish. */
const freeFrom = (from: number): Cancel[] => [{ into: ['dodge', 'jump', 'slide', 'cast'], from, on: 'hit' }]

// biome-ignore format: one move per line reads as a table
export const dualBlades = defineMoveset({
  id: 'dual-blades',
  name: 'Dual blades',
  about: 'Relentless. Small hits that never commit you, and nothing keeps an enemy in the air longer.',
  weapon: { type: 'sabre', length: 0.85, grip: 'dual' },
  guard: { angle: 70, chip: 0.2, strength: 65, parry: 11 },
  moves: {
    nip: { windup: 5, active: 2, recovery: 11, volumes: [arc({ ...cuts.downLeft, reach: 1.85 })], hit: { damage: 8, poise: 8, knockback: 1.6, hitStop: 0.04, shake: 0.1 }, lunge: 0.7, extraCancels: freeFrom(6), next: { light: 'tuck', heavy: 'spiral' } },
    tuck: { windup: 4, active: 2, recovery: 11, volumes: [arc({ ...cuts.downRight, reach: 1.85, hand: 'left' })], hit: { damage: 8, poise: 8, knockback: 1.6, hitStop: 0.04, shake: 0.1 }, lunge: 0.6, extraCancels: freeFrom(5), next: { light: 'scissor', heavy: 'spiral' } },
    scissor: {
      windup: 6,
      active: 5,
      recovery: 12,
      volumes: [arc({ ...cuts.acrossLeft, reach: 1.9, frames: [0, 2] }), arc({ ...cuts.acrossRight, reach: 1.9, hand: 'left', frames: [3, 5] })],
      hit: { damage: 7, poise: 8, knockback: 1.6, hitStop: 0.035, shake: 0.1 },
      lunge: 0.7,
      extraCancels: freeFrom(8),
      next: { light: 'gale', heavy: 'spiral' },
    },
    gale: {
      windup: 6,
      active: 7,
      recovery: 13,
      volumes: [arc({ ...cuts.upRight, reach: 1.9, frames: [0, 2] }), arc({ ...cuts.upLeft, reach: 1.9, hand: 'left', frames: [2, 4] }), thrust({ reach: 2.1, hand: 'both', frames: [5, 7], hit: { damage: 9, poise: 10 } })],
      hit: { damage: 6, poise: 7, knockback: 1.4, hitStop: 0.03, shake: 0.1 },
      lunge: 0.9,
      extraCancels: freeFrom(8),
      next: { light: 'crossing', heavy: 'spiral' },
    },
    crossing: { windup: 9, active: 3, recovery: 20, volumes: [arc({ ...cuts.downLeft, reach: 2.05 }), arc({ ...cuts.downRight, reach: 2.05, hand: 'left' })], hit: { damage: 13, poise: 15, knockback: 6.5, hitStop: 0.08, shake: 0.25 }, lunge: 1.2 },

    whirl: {
      windup: 14,
      active: 18,
      recovery: 20,
      volumes: [0, 1, 2, 3].map((i) => arc({ ...(i % 2 ? cuts.spinRight : cuts.spinLeft), reach: 2.1, height: 1.2 - i * 0.1, hand: i % 2 ? 'left' : 'right', frames: [i * 4.5, i * 4.5 + 4], hit: i === 3 ? { damage: 14, poise: 22, knockback: 7, hitStop: 0.09, shake: 0.3 } : {} })),
      hit: { damage: 9, poise: 10, knockback: 0.8, hitStop: 0.03, shake: 0.12 },
      lunge: { distance: 1.6, chase: 1.2 },
      control: 0.5,
      extraCancels: freeFrom(20),
      sound: 'swing/spin',
    },
    spiral: { windup: 11, active: 5, recovery: 19, volumes: [arc({ ...cuts.rising, reach: 1.95, frames: [0, 3] }), arc({ ...cuts.rising, reach: 1.95, hand: 'left', frames: [2, 5], hit: { launch: 8.8, damage: 9 } })], hit: { damage: 8, poise: 13, knockback: 1, launch: 7.6, hitStop: 0.05, shake: 0.2 }, lunge: 0.7, rise: 8.2, extraCancels: freeFrom(16), tags: ['launcher'] },
    needle: { windup: 14, active: 7, recovery: 21, volumes: [arc({ ...cuts.acrossLeft, from: -110, to: 110, reach: 2 })], hit: { damage: 24, poise: 24, knockback: 2, hitStop: 0.1, shake: 0.3 }, lunge: { distance: 4.2, chase: 1.8, frames: [10, 20] }, momentum: 0.2, invulnerable: [12, 20], next: { light: 'tuck', heavy: 'spiral' } },

    flit: { windup: 4, active: 2, recovery: 10, volumes: [arc({ ...cuts.acrossLeft, reach: 1.95 })], hit: { damage: 7, poise: 7, knockback: 1, hitStop: 0.03, shake: 0.1 }, lunge: 0.6, gravity: 0.25, extraCancels: freeFrom(6), next: { light: 'flutter', heavy: 'drill' } },
    flutter: { windup: 4, active: 2, recovery: 10, volumes: [arc({ ...cuts.acrossRight, reach: 1.95, hand: 'left' })], hit: { damage: 7, poise: 7, knockback: 1, hitStop: 0.03, shake: 0.1 }, lunge: 0.6, gravity: 0.25, extraCancels: freeFrom(6), next: { light: 'wheel', heavy: 'drill' } },
    wheel: { windup: 5, active: 6, recovery: 12, volumes: [arc({ ...cuts.spinLeft, reach: 1.95, frames: [0, 3] }), arc({ ...cuts.spinLeft, reach: 1.95, hand: 'left', frames: [3, 6] })], hit: { damage: 7, poise: 8, knockback: 1, hitStop: 0.03, shake: 0.12 }, lunge: 0.6, gravity: 0.25, extraCancels: freeFrom(10), next: { light: 'flit', heavy: 'drill' }, sound: 'swing/spin' },
    drill: {
      windup: 8,
      active: 5,
      recovery: 20,
      volumes: [thrust({ pitch: -80, reach: 1.7, thickness: 0.4, hand: 'both', frames: [0, 4], hit: { knockback: 0.5, hitStop: 0.03 } }), burst({ radius: 2.1, frames: [4, 5], hit: { damage: 12, poise: 18, knockback: 4.5, launch: 4.6, shake: 0.3, hitStop: 0.06 } })],
      hit: { damage: 18, poise: 16 },
      plunge: { speed: 24, perMeter: 0.08, most: 2 },
      quake: { power: 6, radius: 1.6 },
      tags: ['plunge'],
    },

    skim: { windup: 5, active: 6, recovery: 13, volumes: [arc({ ...cuts.spinLeft, reach: 1.95, height: 0.4, thickness: 0.24, frames: [0, 3] }), arc({ ...cuts.spinLeft, reach: 1.95, height: 0.4, thickness: 0.24, hand: 'left', frames: [3, 6], hit: { launch: 6 } })], hit: { damage: 8, poise: 12, knockback: 1.5, hitStop: 0.04 }, momentum: 1, extraCancels: freeFrom(9), next: { light: 'tuck', heavy: 'spiral' }, tags: ['trip'] },
    dart: { windup: 4, active: 5, recovery: 14, volumes: [arc({ ...cuts.acrossLeft, reach: 2, frames: [0, 3] }), arc({ ...cuts.acrossRight, reach: 2, hand: 'left', frames: [2, 5] })], hit: { damage: 10, poise: 10, knockback: 2.5, hitStop: 0.05, shake: 0.18 }, momentum: 0.9, lunge: { distance: 1.6, chase: 1.4 }, extraCancels: freeFrom(8), next: { light: 'tuck', heavy: 'spiral' } },
    swoop: { windup: 5, active: 5, recovery: 12, volumes: [arc({ ...cuts.downLeft, reach: 2.1, thickness: 0.24 }), arc({ ...cuts.downRight, reach: 2.1, thickness: 0.24, hand: 'left' })], hit: { damage: 12, poise: 12, knockback: 3, hitStop: 0.06, shake: 0.22 }, lunge: { distance: 1.8, chase: 3.4 }, momentum: 0.6, gravity: 0.5, extraCancels: freeFrom(8), next: { light: 'flit', heavy: 'drill' } },

    execute: { windup: 16, active: 12, recovery: 24, volumes: [0, 1, 2].map((i) => thrust({ reach: 1.9, thickness: 0.4, hand: i === 1 ? 'left' : i === 2 ? 'both' : 'right', frames: [i * 4, i * 4 + 3], hit: i === 2 ? { damage: 26, knockback: 9, launch: 5, hitStop: 0.2, shake: 0.6 } : {} })), hit: { damage: 15, poise: 4, knockback: 0.4, hitStop: 0.06, shake: 0.25, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.5, chase: 2.2 }, invulnerable: [0, 40], tags: ['finisher'] },
    riposte: { windup: 7, active: 5, recovery: 18, volumes: [thrust({ reach: 2, thickness: 0.35, frames: [0, 2] }), thrust({ reach: 2, thickness: 0.35, hand: 'left', frames: [3, 5], hit: { hitStop: 0.15, knockback: 5 } })], hit: { damage: 18, poise: 5, knockback: 0.5, hitStop: 0.06, shake: 0.35, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.8, chase: 2.6 }, invulnerable: [0, 13], next: { light: 'nip', heavy: 'spiral' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'nip', heavy: 'whirl', 'heavy:back': 'spiral', 'heavy:forward': 'needle' },
    sprint: { light: 'dart', heavy: 'needle' },
    air: { light: 'flit', heavy: 'drill' },
    slide: { light: 'skim', heavy: 'spiral' },
    dash: { light: 'dart', heavy: 'needle' },
    wall: { light: 'swoop', heavy: 'drill' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
