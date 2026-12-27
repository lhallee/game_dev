import { defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

// biome-ignore format: one move per line reads as a table
export const hammer = defineMoveset({
  id: 'hammer',
  name: 'War hammer',
  about: 'Breaks guards, breaks armor, breaks the ground. Fewer hits, and every one of them staggers something.',
  weapon: { type: 'hammer', style: 'square', length: 1.45, grip: 'two-handed' },
  guard: { angle: 75, chip: 0.1, strength: 120, parry: 8 },
  moves: {
    swat: { windup: 11, active: 4, recovery: 20, volumes: [arc({ ...cuts.downLeft, from: -120, reach: 2.3, thickness: 0.22 })], hit: { damage: 22, poise: 34, knockback: 5, hitStop: 0.08, shake: 0.3 }, lunge: 0.8, armor: 8, next: { light: 'backswat', heavy: 'golf' } },
    backswat: { windup: 11, active: 4, recovery: 21, volumes: [arc({ ...cuts.acrossRight, from: 120, reach: 2.3, thickness: 0.22 })], hit: { damage: 22, poise: 34, knockback: 5.5, hitStop: 0.08, shake: 0.3 }, lunge: 0.8, armor: 8, next: { light: 'anvil', heavy: 'golf' } },
    anvil: {
      windup: 17,
      active: 4,
      recovery: 30,
      volumes: [arc({ ...cuts.overhead, reach: 2.35, thickness: 0.26 }), burst({ forward: 1.9, radius: 1.6, frames: [3, 4], hit: { damage: 14, poise: 26, knockback: 5, launch: 4.4, shake: 0.4, hitStop: 0.06 } })],
      hit: { damage: 34, poise: 58, knockback: 5, hitStop: 0.13, shake: 0.55 },
      lunge: 0.9,
      armor: 18,
      quake: { power: 10, radius: 1.7 },
    },

    quake: {
      windup: 21,
      active: 6,
      recovery: 34,
      volumes: [arc({ ...cuts.overhead, from: 140, reach: 2.4, thickness: 0.3, frames: [0, 4] }), burst({ forward: 1.8, radius: 3, frames: [3, 6], hit: { damage: 24, poise: 44, knockback: 6.5, launch: 5.4, shake: 0.6, hitStop: 0.09 } })],
      hit: { damage: 42, poise: 72, knockback: 6, hitStop: 0.16, shake: 0.7 },
      lunge: 0.9,
      armor: 32,
      turn: 170,
      quake: { power: 14, radius: 2.8 },
      charge: { at: 14, max: 88, levels: [{ after: 20, damage: 1.3, poise: 1.3, reach: 1.15 }, { after: 52, damage: 1.8, poise: 1.8, knockback: 1.5, reach: 1.4 }] },
    },
    golf: { windup: 16, active: 5, recovery: 28, volumes: [arc({ tilt: 70, from: -75, to: 100, reach: 2.35, thickness: 0.26 })], hit: { damage: 28, poise: 44, knockback: 3.5, launch: 10, hitStop: 0.13, shake: 0.5 }, lunge: 0.7, armor: 12, rise: 9, tags: ['launcher'] },
    battering: { windup: 15, active: 6, recovery: 26, volumes: [thrust({ reach: 1.9, thickness: 0.45, hand: 'both' })], hit: { damage: 26, poise: 64, knockback: 12.5, hitStop: 0.12, shake: 0.5 }, lunge: { distance: 2.6, chase: 1.6 }, armor: 36, next: { light: 'backswat', heavy: 'golf' }, tags: ['guardbreaker'] },

    skySwat: { windup: 8, active: 4, recovery: 16, volumes: [arc({ ...cuts.acrossLeft, from: -120, reach: 2.3, thickness: 0.24 })], hit: { damage: 20, poise: 26, knockback: 2.5, hitStop: 0.07, shake: 0.25 }, lunge: 0.6, gravity: 0.35, next: { light: 'skyDrive', heavy: 'plunge' } },
    skyDrive: { windup: 12, active: 4, recovery: 22, volumes: [arc({ ...cuts.overhead, from: 140, reach: 2.35, thickness: 0.26 })], hit: { damage: 34, poise: 46, knockback: 4, launch: -20, hitStop: 0.15, shake: 0.55 }, lunge: 0.6, gravity: 0.3 },
    plunge: {
      windup: 12,
      active: 5,
      recovery: 32,
      volumes: [arc({ tilt: 90, from: 50, to: -75, reach: 1.9, thickness: 0.4, frames: [0, 4], hit: { knockback: 0.5, hitStop: 0.04 } }), burst({ radius: 4.1, frames: [4, 5], hit: { damage: 30, poise: 60, knockback: 7.5, launch: 6.4, shake: 0.8, hitStop: 0.13 } })],
      hit: { damage: 26, poise: 40 },
      plunge: { speed: 30, perMeter: 0.12, most: 2.6 },
      quake: { power: 18, radius: 3.6 },
      armor: 30,
      tags: ['plunge'],
    },

    shinbreaker: { windup: 8, active: 5, recovery: 21, volumes: [arc({ ...cuts.acrossLeft, reach: 2.2, height: 0.42, thickness: 0.28 })], hit: { damage: 22, poise: 44, knockback: 3, launch: 6.6, hitStop: 0.09, shake: 0.35 }, momentum: 1, next: { light: 'backswat', heavy: 'golf' }, tags: ['trip'] },
    wrecker: { windup: 10, active: 5, recovery: 25, volumes: [arc({ ...cuts.acrossLeft, from: -150, to: 90, reach: 2.35, thickness: 0.26 })], hit: { damage: 30, poise: 46, knockback: 9.5, hitStop: 0.12, shake: 0.45 }, momentum: 0.75, lunge: { distance: 1.4, chase: 1.4 }, armor: 16, next: { light: 'backswat', heavy: 'golf' } },
    meteor: { windup: 10, active: 5, recovery: 22, volumes: [arc({ ...cuts.overhead, from: 160, reach: 2.4, thickness: 0.3 })], hit: { damage: 38, poise: 56, knockback: 7, launch: -14, hitStop: 0.15, shake: 0.55 }, lunge: { distance: 1.6, chase: 3 }, momentum: 0.6, gravity: 0.6, next: { heavy: 'plunge' } },

    execute: { windup: 24, active: 4, recovery: 36, volumes: [arc({ ...cuts.overhead, from: 175, reach: 2.2, thickness: 0.45 })], hit: { damage: 82, poise: 10, knockback: 6, launch: 7, hitStop: 0.24, shake: 1, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.4, chase: 2 }, invulnerable: [0, 52], quake: { power: 16, radius: 2.4 }, tags: ['finisher'] },
    riposte: { windup: 12, active: 4, recovery: 26, volumes: [arc({ ...cuts.upLeft, reach: 2.2, thickness: 0.4 })], hit: { damage: 52, poise: 10, knockback: 11, launch: 5, hitStop: 0.19, shake: 0.65, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.8, chase: 2.2 }, invulnerable: [0, 18], next: { heavy: 'golf' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'swat', heavy: 'quake', 'heavy:back': 'golf', 'heavy:forward': 'battering' },
    sprint: { light: 'wrecker', heavy: 'battering' },
    air: { light: 'skySwat', heavy: 'plunge' },
    slide: { light: 'shinbreaker', heavy: 'golf' },
    dash: { light: 'wrecker', heavy: 'battering' },
    wall: { light: 'meteor', heavy: 'plunge' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
