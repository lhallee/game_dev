import { defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

/** The reference weapon. Balance the others against it. */
// biome-ignore format: one move per line reads as a table
export const longsword = defineMoveset({
  id: 'longsword',
  name: 'Longsword',
  about: 'The honest all-rounder. Four flowing cuts, an answer for every range, and a parry that pays.',
  weapon: { type: 'longsword', length: 1.3, grip: 'two-handed' },
  guard: { angle: 80, chip: 0.1, strength: 100, parry: 10 },
  moves: {
    // The chain: down across, back up, straight through, all the way around.
    fall: { windup: 7, active: 3, recovery: 14, volumes: [arc({ ...cuts.downLeft, reach: 2.25 })], hit: { damage: 13, poise: 10 }, lunge: 0.8, next: { light: 'rise', heavy: 'uplift' } },
    rise: { windup: 6, active: 3, recovery: 14, volumes: [arc({ ...cuts.upRight, reach: 2.25 })], hit: { damage: 13, poise: 10 }, lunge: 0.7, next: { light: 'pierce', heavy: 'uplift' } },
    pierce: { windup: 8, active: 3, recovery: 16, volumes: [thrust({ reach: 2.75 })], hit: { damage: 16, poise: 13, knockback: 3.5 }, lunge: 1.1, next: { light: 'crescent', heavy: 'uplift' } },
    crescent: { windup: 12, active: 5, recovery: 24, volumes: [arc({ tilt: 8, from: -175, to: 130, reach: 2.4 })], hit: { damage: 27, poise: 30, knockback: 7.5, hitStop: 0.11, shake: 0.35 }, lunge: 1 },

    cleave: {
      windup: 18,
      active: 4,
      recovery: 26,
      volumes: [arc({ ...cuts.overhead, reach: 2.4 })],
      hit: { damage: 35, poise: 38, knockback: 6, hitStop: 0.12, shake: 0.45 },
      lunge: 1.2,
      quake: { power: 5, radius: 0.9 },
      charge: { at: 12, max: 70, levels: [{ after: 14, damage: 1.35, poise: 1.4 }, { after: 40, damage: 1.9, poise: 2, knockback: 1.7, reach: 1.12 }] },
      next: { light: 'rise' },
    },
    uplift: { windup: 14, active: 4, recovery: 24, volumes: [arc({ ...cuts.rising, reach: 2.35 })], hit: { damage: 18, poise: 26, knockback: 1.6, launch: 8.4, hitStop: 0.09, shake: 0.3 }, lunge: 0.7, rise: 8, tags: ['launcher'] },
    lance: { windup: 15, active: 5, recovery: 25, volumes: [thrust({ reach: 2.85, thickness: 0.24 })], hit: { damage: 31, poise: 32, knockback: 8, hitStop: 0.11, shake: 0.35 }, lunge: { distance: 2.8, chase: 1.8 } },

    skyFall: { windup: 5, active: 3, recovery: 13, volumes: [arc({ ...cuts.downLeft, reach: 2.3 })], hit: { damage: 12, poise: 9, knockback: 1.5 }, lunge: 0.7, gravity: 0.35, next: { light: 'skyRise', heavy: 'plunge' } },
    skyRise: { windup: 5, active: 3, recovery: 13, volumes: [arc({ ...cuts.acrossRight, reach: 2.3 })], hit: { damage: 12, poise: 9, knockback: 1.5 }, lunge: 0.7, gravity: 0.35, next: { light: 'skyBreak', heavy: 'plunge' } },
    skyBreak: { windup: 9, active: 4, recovery: 20, volumes: [arc({ ...cuts.overhead, reach: 2.35 })], hit: { damage: 24, poise: 26, knockback: 4, launch: -15, hitStop: 0.12, shake: 0.4 }, lunge: 0.6, gravity: 0.3 },
    plunge: {
      windup: 10,
      active: 4,
      recovery: 24,
      volumes: [
        thrust({ pitch: -78, reach: 1.9, thickness: 0.35, height: 1.3, frames: [0, 3], hit: { knockback: 1, hitStop: 0.03 } }),
        burst({ radius: 2.6, frames: [3, 4], hit: { damage: 16, poise: 24, knockback: 5, launch: 4.6, shake: 0.4, hitStop: 0.08 } }),
      ],
      hit: { damage: 22, poise: 24 },
      plunge: { speed: 27, perMeter: 0.09, most: 2.2 },
      quake: { power: 9, radius: 2.2 },
      tags: ['plunge'],
    },

    lowReap: { windup: 6, active: 5, recovery: 17, volumes: [arc({ ...cuts.acrossLeft, reach: 2.3, height: 0.45, thickness: 0.24 })], hit: { damage: 15, poise: 20, knockback: 2.5, launch: 6.2 }, momentum: 1, next: { light: 'rise', heavy: 'uplift' }, tags: ['trip'] },
    flash: { windup: 6, active: 5, recovery: 19, volumes: [arc({ ...cuts.acrossLeft, reach: 2.4, from: -120, to: 110 })], hit: { damage: 21, poise: 20, knockback: 4.5, hitStop: 0.07, shake: 0.25 }, momentum: 0.85, lunge: { distance: 1.4, chase: 1.4 }, next: { light: 'rise', heavy: 'uplift' } },
    hawk: { windup: 7, active: 5, recovery: 15, volumes: [arc({ ...cuts.downRight, reach: 2.5, thickness: 0.25 })], hit: { damage: 25, poise: 26, knockback: 5.5, hitStop: 0.09, shake: 0.3 }, lunge: { distance: 1.6, chase: 3.2 }, momentum: 0.6, gravity: 0.6, next: { light: 'skyRise', heavy: 'plunge' } },

    execute: { windup: 20, active: 4, recovery: 30, volumes: [thrust({ reach: 2.3, thickness: 0.4 })], hit: { damage: 62, poise: 10, knockback: 9.5, launch: 5, hitStop: 0.2, shake: 0.7, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.6, chase: 2 }, invulnerable: [0, 44], tags: ['finisher'] },
    riposte: { windup: 10, active: 3, recovery: 22, volumes: [thrust({ reach: 2.5, thickness: 0.35 })], hit: { damage: 44, poise: 10, knockback: 6, hitStop: 0.17, shake: 0.55, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.8, chase: 2.4 }, invulnerable: [0, 15], next: { light: 'fall', heavy: 'uplift' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'fall', heavy: 'cleave', 'heavy:back': 'uplift', 'heavy:forward': 'lance' },
    sprint: { light: 'flash', heavy: 'lance' },
    air: { light: 'skyFall', heavy: 'plunge' },
    slide: { light: 'lowReap', heavy: 'uplift' },
    dash: { light: 'flash', heavy: 'lance' },
    wall: { light: 'hawk', heavy: 'plunge' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
