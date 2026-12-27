import { defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

// biome-ignore format: one move per line reads as a table
export const greatsword = defineMoveset({
  id: 'greatsword',
  name: 'Greatsword',
  about: 'Slow, enormous, and hard to stop. It shrugs off small hits mid-swing, and its charges end fights.',
  weapon: { type: 'greatsword', style: 'straight', length: 1.8, grip: 'two-handed' },
  guard: { angle: 85, chip: 0.06, strength: 150, parry: 8 },
  moves: {
    swath: { windup: 14, active: 5, recovery: 24, volumes: [arc({ tilt: -14, from: -130, to: 100, reach: 3 })], hit: { damage: 28, poise: 27, knockback: 6, hitStop: 0.09, shake: 0.35 }, lunge: 0.9, armor: 14, next: { light: 'backswath', heavy: 'hoist' } },
    backswath: { windup: 13, active: 5, recovery: 25, volumes: [arc({ tilt: 14, from: 125, to: -100, reach: 3 })], hit: { damage: 30, poise: 28, knockback: 6, hitStop: 0.09, shake: 0.35 }, lunge: 0.9, armor: 14, next: { light: 'fell', heavy: 'hoist' } },
    fell: { windup: 19, active: 4, recovery: 34, volumes: [arc({ ...cuts.overhead, reach: 3.05 })], hit: { damage: 46, poise: 48, knockback: 7, hitStop: 0.14, shake: 0.6 }, lunge: 1, armor: 24, quake: { power: 9, radius: 1.6 } },

    ruin: {
      windup: 22,
      active: 5,
      recovery: 36,
      volumes: [arc({ ...cuts.overhead, reach: 3.1, thickness: 0.24 })],
      hit: { damage: 52, poise: 55, knockback: 8, hitStop: 0.15, shake: 0.65 },
      lunge: 1.2,
      armor: 30,
      turn: 160,
      quake: { power: 11, radius: 1.8 },
      charge: {
        at: 15,
        max: 110,
        levels: [
          { after: 22, damage: 1.35, poise: 1.3 },
          { after: 50, damage: 1.85, poise: 1.7, knockback: 1.4, reach: 1.1 },
          { after: 84, damage: 1, poise: 1, move: 'cataclysm' },
        ],
      },
    },
    cataclysm: {
      windup: 12,
      active: 7,
      recovery: 44,
      volumes: [arc({ tilt: 90, from: 200, to: -60, reach: 3.5, thickness: 0.4, frames: [0, 5] }), burst({ forward: 2.2, radius: 4.6, frames: [5, 7], hit: { damage: 58, poise: 70, knockback: 10, launch: 7 } })],
      hit: { damage: 128, poise: 120, knockback: 12, launch: 6, hitStop: 0.22, shake: 1, parryable: false },
      lunge: { distance: 2.2, chase: 1.6 },
      armor: 80,
      quake: { power: 22, radius: 3.6 },
      tags: ['ultimate'],
    },
    hoist: { windup: 18, active: 5, recovery: 32, volumes: [arc({ ...cuts.rising, reach: 2.95 })], hit: { damage: 31, poise: 40, knockback: 2, launch: 9.4, hitStop: 0.12, shake: 0.45 }, lunge: 0.7, armor: 16, rise: 8.6, tags: ['launcher'] },
    bulwark: { windup: 16, active: 6, recovery: 30, volumes: [thrust({ reach: 1.9, thickness: 0.5, hand: 'both' })], hit: { damage: 30, poise: 52, knockback: 11, launch: 4.4, hitStop: 0.13, shake: 0.5 }, lunge: { distance: 3, chase: 1.6 }, armor: 60, next: { light: 'backswath', heavy: 'hoist' } },

    millstone: { windup: 9, active: 5, recovery: 18, volumes: [arc({ ...cuts.spinLeft, reach: 2.9 })], hit: { damage: 26, poise: 22, knockback: 2.5, hitStop: 0.08, shake: 0.3 }, lunge: 0.6, gravity: 0.4, next: { light: 'gavel', heavy: 'plunge' } },
    gavel: { windup: 13, active: 4, recovery: 24, volumes: [arc({ ...cuts.overhead, reach: 3 })], hit: { damage: 40, poise: 40, knockback: 5, launch: -18, hitStop: 0.15, shake: 0.55 }, lunge: 0.6, gravity: 0.35 },
    plunge: {
      windup: 13,
      active: 5,
      recovery: 34,
      volumes: [arc({ tilt: 90, from: 60, to: -70, reach: 2.6, thickness: 0.4, frames: [0, 4], hit: { knockback: 1, hitStop: 0.04 } }), burst({ radius: 3.7, frames: [4, 5], hit: { damage: 30, poise: 45, knockback: 7, launch: 5.6, shake: 0.7, hitStop: 0.12 } })],
      hit: { damage: 34, poise: 40 },
      plunge: { speed: 29, perMeter: 0.1, most: 2.4 },
      quake: { power: 15, radius: 3 },
      armor: 40,
      tags: ['plunge'],
    },

    undercut: { windup: 9, active: 5, recovery: 24, volumes: [arc({ ...cuts.acrossLeft, from: -120, to: 110, reach: 2.9, height: 0.5, thickness: 0.28 })], hit: { damage: 28, poise: 38, knockback: 4, launch: 7, hitStop: 0.09, shake: 0.35 }, momentum: 1, next: { light: 'backswath', heavy: 'hoist' }, tags: ['trip'] },
    onrush: { windup: 11, active: 5, recovery: 28, volumes: [arc({ tilt: -30, from: -140, to: 80, reach: 3 })], hit: { damage: 36, poise: 38, knockback: 8, hitStop: 0.12, shake: 0.45 }, momentum: 0.7, lunge: { distance: 1.6, chase: 1.4 }, armor: 20, next: { light: 'backswath', heavy: 'hoist' } },
    guillotine: { windup: 11, active: 5, recovery: 22, volumes: [arc({ ...cuts.overhead, from: 150, reach: 3.1, thickness: 0.26 })], hit: { damage: 44, poise: 46, knockback: 6, launch: -12, hitStop: 0.15, shake: 0.55 }, lunge: { distance: 1.8, chase: 3 }, momentum: 0.6, gravity: 0.6, next: { heavy: 'plunge' } },

    execute: { windup: 26, active: 5, recovery: 38, volumes: [arc({ ...cuts.overhead, from: 170, reach: 2.9, thickness: 0.4 })], hit: { damage: 95, poise: 10, knockback: 11, launch: 5, hitStop: 0.24, shake: 1, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.5, chase: 2 }, invulnerable: [0, 56], quake: { power: 14, radius: 2 }, tags: ['finisher'] },
    riposte: { windup: 13, active: 4, recovery: 28, volumes: [thrust({ reach: 2.8, thickness: 0.4 })], hit: { damage: 62, poise: 10, knockback: 8, hitStop: 0.19, shake: 0.65, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.8, chase: 2.2 }, invulnerable: [0, 19], next: { heavy: 'hoist' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'swath', heavy: 'ruin', 'heavy:back': 'hoist', 'heavy:forward': 'bulwark' },
    sprint: { light: 'onrush', heavy: 'bulwark' },
    air: { light: 'millstone', heavy: 'plunge' },
    slide: { light: 'undercut', heavy: 'hoist' },
    dash: { light: 'onrush', heavy: 'bulwark' },
    wall: { light: 'guillotine', heavy: 'plunge' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
