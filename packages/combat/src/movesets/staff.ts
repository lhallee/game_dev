import { defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

// biome-ignore format: one move per line reads as a table
export const staff = defineMoveset({
  id: 'staff',
  name: 'Staff',
  about: 'Made for crowds. Every spin feeds the next, both ends hit, and no other weapon parries as easily.',
  weapon: { type: 'staff', style: 'capped', length: 1.9, grip: 'two-handed' },
  guard: { angle: 100, chip: 0.12, strength: 95, parry: 13 },
  moves: {
    turn: { windup: 6, active: 4, recovery: 12, volumes: [arc({ ...cuts.downLeft, reach: 2.35 })], hit: { damage: 9, poise: 11, knockback: 3 }, lunge: 0.7, next: { light: 'counterturn', heavy: 'scoop' } },
    counterturn: { windup: 5, active: 4, recovery: 12, volumes: [arc({ ...cuts.upRight, reach: 2.35 })], hit: { damage: 9, poise: 11, knockback: 3 }, lunge: 0.6, next: { light: 'halo', heavy: 'scoop' } },
    halo: { windup: 7, active: 6, recovery: 12, volumes: [arc({ ...cuts.spinLeft, reach: 2.4 })], hit: { damage: 11, poise: 13, knockback: 3.5, hitStop: 0.05 }, lunge: 0.6, next: { light: 'tide', heavy: 'scoop' }, sound: 'swing/spin' },
    tide: { windup: 5, active: 6, recovery: 13, volumes: [arc({ ...cuts.spinRight, reach: 2.4, height: 0.9 })], hit: { damage: 11, poise: 13, knockback: 3.5, hitStop: 0.05 }, lunge: 0.6, next: { light: 'comet', heavy: 'scoop' }, sound: 'swing/spin' },
    comet: { windup: 11, active: 4, recovery: 24, volumes: [arc({ ...cuts.overhead, from: 150, reach: 2.5, to: -25 }), burst({ forward: 2.1, radius: 1.4, frames: [3, 4], hit: { damage: 9, poise: 16, knockback: 6, shake: 0.25 } })], hit: { damage: 23, poise: 30, knockback: 7, hitStop: 0.1, shake: 0.4 }, lunge: 0.9, quake: { power: 6, radius: 1.3 } },

    monsoon: {
      windup: 14,
      active: 24,
      recovery: 20,
      volumes: [0, 1, 2, 3].map((i) => arc({ ...cuts.spinLeft, reach: 2.45, height: 1.25 - i * 0.15, thickness: 0.2, frames: [i * 6, i * 6 + 6], hit: i === 3 ? { damage: 14, poise: 24, knockback: 9.5, hitStop: 0.09, shake: 0.3 } : {} })),
      hit: { damage: 8, poise: 12, knockback: 0.6, hitStop: 0.03, shake: 0.12 },
      lunge: { distance: 1.4, chase: 1 },
      control: 0.8,
      armor: 14,
      sound: 'swing/spin',
    },
    scoop: { windup: 12, active: 4, recovery: 22, volumes: [arc({ ...cuts.rising, reach: 2.4 })], hit: { damage: 14, poise: 24, knockback: 1.8, launch: 8.6, hitStop: 0.08, shake: 0.28 }, lunge: 0.6, rise: 8.2, tags: ['launcher'] },
    drumbeat: { windup: 13, active: 5, recovery: 20, volumes: [thrust({ reach: 2.8, thickness: 0.24, hand: 'both' })], hit: { damage: 21, poise: 34, knockback: 11.5, hitStop: 0.1, shake: 0.35 }, lunge: { distance: 2.4, chase: 1.6 }, next: { light: 'counterturn', heavy: 'scoop' } },

    skyTurn: { windup: 4, active: 4, recovery: 11, volumes: [arc({ ...cuts.acrossLeft, reach: 2.35 })], hit: { damage: 9, poise: 9, knockback: 1.4 }, lunge: 0.6, gravity: 0.3, next: { light: 'skyHalo', heavy: 'plunge' } },
    skyHalo: { windup: 5, active: 7, recovery: 12, volumes: [arc({ ...cuts.spinRight, reach: 2.4 })], hit: { damage: 11, poise: 11, knockback: 1.6, hitStop: 0.05 }, lunge: 0.5, gravity: 0.25, next: { light: 'skyComet', heavy: 'plunge' }, sound: 'swing/spin' },
    skyComet: { windup: 8, active: 4, recovery: 18, volumes: [arc({ ...cuts.overhead, from: 150, reach: 2.4 })], hit: { damage: 20, poise: 24, knockback: 4, launch: -14, hitStop: 0.1, shake: 0.35 }, lunge: 0.5, gravity: 0.3 },
    plunge: {
      windup: 9,
      active: 4,
      recovery: 22,
      volumes: [thrust({ pitch: -82, reach: 2, thickness: 0.35, height: 1.4, frames: [0, 3], hit: { knockback: 0.5, hitStop: 0.03 } }), burst({ radius: 3.2, frames: [3, 4], hit: { damage: 15, poise: 26, knockback: 8, launch: 4.8, shake: 0.4, hitStop: 0.08 } })],
      hit: { damage: 18, poise: 20 },
      plunge: { speed: 26, perMeter: 0.08, most: 2 },
      quake: { power: 9, radius: 2.6 },
      tags: ['plunge'],
    },

    ankle: { windup: 6, active: 6, recovery: 15, volumes: [arc({ ...cuts.spinLeft, reach: 2.35, height: 0.38, thickness: 0.22 })], hit: { damage: 12, poise: 20, knockback: 2, launch: 6, hitStop: 0.05 }, momentum: 1, next: { light: 'counterturn', heavy: 'scoop' }, tags: ['trip'] },
    slipstream: { windup: 5, active: 6, recovery: 16, volumes: [arc({ ...cuts.spinLeft, reach: 2.4 })], hit: { damage: 16, poise: 18, knockback: 5, hitStop: 0.07, shake: 0.24 }, momentum: 0.9, lunge: { distance: 1.4, chase: 1.2 }, next: { light: 'counterturn', heavy: 'scoop' }, sound: 'swing/spin' },
    pinwheel: { windup: 6, active: 6, recovery: 14, volumes: [arc({ ...cuts.overhead, from: 170, to: -60, reach: 2.4, thickness: 0.24 })], hit: { damage: 20, poise: 24, knockback: 4.5, hitStop: 0.08, shake: 0.3 }, lunge: { distance: 1.8, chase: 3.2 }, momentum: 0.6, gravity: 0.5, next: { light: 'skyHalo', heavy: 'plunge' } },

    execute: { windup: 18, active: 5, recovery: 28, volumes: [arc({ ...cuts.upLeft, reach: 2.4, thickness: 0.4 })], hit: { damage: 52, poise: 10, knockback: 13, launch: 6, hitStop: 0.2, shake: 0.7, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.4, chase: 2 }, invulnerable: [0, 42], tags: ['finisher'] },
    riposte: { windup: 8, active: 4, recovery: 20, volumes: [thrust({ reach: 2.6, thickness: 0.35, hand: 'both' })], hit: { damage: 38, poise: 10, knockback: 9.5, hitStop: 0.16, shake: 0.5, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.6, chase: 2.2 }, invulnerable: [0, 14], next: { light: 'turn', heavy: 'scoop' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'turn', heavy: 'monsoon', 'heavy:back': 'scoop', 'heavy:forward': 'drumbeat' },
    sprint: { light: 'slipstream', heavy: 'drumbeat' },
    air: { light: 'skyTurn', heavy: 'plunge' },
    slide: { light: 'ankle', heavy: 'scoop' },
    dash: { light: 'slipstream', heavy: 'drumbeat' },
    wall: { light: 'pinwheel', heavy: 'plunge' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
