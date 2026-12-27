import { type Cancel, defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

/** A punch that lands can turn into anything else at once. */
const quick: Cancel[] = [{ into: ['dodge', 'jump', 'slide', 'guard'], from: 5, on: 'hit' }]

// biome-ignore format: one move per line reads as a table
export const unarmed = defineMoveset({
  id: 'unarmed',
  name: 'Unarmed',
  about: 'The fastest hands and the shortest reach. Weave in, land three, and kick someone into a wall.',
  weapon: { type: 'unarmed', length: 0, grip: 'none' },
  guard: { angle: 65, chip: 0.3, strength: 50, parry: 12 },
  moves: {
    jab: { windup: 4, active: 2, recovery: 9, volumes: [thrust({ reach: 1.15, height: 1.4, hand: 'left' })], hit: { damage: 7, poise: 8, knockback: 1, hitStop: 0.035, shake: 0.08 }, lunge: 0.6, extraCancels: quick, next: { light: 'cross', heavy: 'uppercut' } },
    cross: { windup: 4, active: 2, recovery: 10, volumes: [thrust({ reach: 1.25, height: 1.4 })], hit: { damage: 8, poise: 9, knockback: 1.2, hitStop: 0.04, shake: 0.1 }, lunge: 0.6, extraCancels: quick, next: { light: 'hook', heavy: 'uppercut' } },
    hook: { windup: 6, active: 3, recovery: 11, volumes: [arc({ ...cuts.acrossRight, from: 95, to: -50, reach: 1.15, height: 1.4, hand: 'left' })], hit: { damage: 11, poise: 13, knockback: 1.8, hitStop: 0.05, shake: 0.14 }, lunge: 0.5, extraCancels: quick, next: { light: 'roundhouse', heavy: 'uppercut' } },
    roundhouse: { windup: 9, active: 4, recovery: 20, volumes: [arc({ ...cuts.acrossLeft, from: -120, to: 90, reach: 1.45, height: 1.2, thickness: 0.2, hand: 'right-foot' })], hit: { damage: 20, poise: 28, knockback: 8.6, hitStop: 0.1, shake: 0.35 }, lunge: 0.7 },

    palm: {
      windup: 14,
      active: 3,
      recovery: 22,
      volumes: [thrust({ reach: 1.4, height: 1.25, thickness: 0.26 })],
      hit: { damage: 24, poise: 36, knockback: 10, hitStop: 0.11, shake: 0.4 },
      lunge: { distance: 1.2, chase: 1.6 },
      charge: { at: 9, max: 54, levels: [{ after: 12, damage: 1.35, poise: 1.4, knockback: 1.25 }, { after: 32, damage: 1.9, poise: 2.2, knockback: 1.7, reach: 1.2 }] },
    },
    uppercut: { windup: 9, active: 4, recovery: 21, volumes: [arc({ tilt: 90, from: -65, to: 80, reach: 1.25, height: 1.1, thickness: 0.22 })], hit: { damage: 14, poise: 24, knockback: 1, launch: 8.6, hitStop: 0.09, shake: 0.3 }, lunge: 0.6, rise: 8.4, extraCancels: [{ into: ['jump'], from: 11, on: 'hit' }], tags: ['launcher'] },
    sidekick: { windup: 11, active: 4, recovery: 20, volumes: [thrust({ reach: 1.6, height: 1, thickness: 0.26, hand: 'right-foot' })], hit: { damage: 20, poise: 32, knockback: 13, hitStop: 0.11, shake: 0.4 }, lunge: { distance: 2.6, chase: 1.8 }, next: { light: 'cross', heavy: 'uppercut' } },

    airJab: { windup: 3, active: 3, recovery: 9, volumes: [thrust({ reach: 1.3, height: 1.2, thickness: 0.24, hand: 'left' })], hit: { damage: 6, poise: 7, knockback: 0.8, hitStop: 0.035, shake: 0.08 }, lunge: 0.7, gravity: 0.25, extraCancels: quick, next: { light: 'airKnee', heavy: 'diveKick' } },
    airKnee: { windup: 4, active: 3, recovery: 10, volumes: [thrust({ reach: 1.2, height: 0.9, pitch: 15, thickness: 0.28, hand: 'right-foot' })], hit: { damage: 8, poise: 9, knockback: 0.8, hitStop: 0.04, shake: 0.1 }, lunge: 0.7, gravity: 0.25, extraCancels: quick, next: { light: 'axeKick', heavy: 'diveKick' } },
    axeKick: { windup: 8, active: 4, recovery: 16, volumes: [arc({ ...cuts.overhead, from: 110, to: -50, reach: 1.45, height: 0.95, thickness: 0.24, hand: 'right-foot' })], hit: { damage: 17, poise: 24, knockback: 3, launch: -15, hitStop: 0.1, shake: 0.35 }, lunge: 0.5, gravity: 0.3 },
    diveKick: {
      windup: 7,
      active: 4,
      recovery: 16,
      volumes: [thrust({ pitch: -62, reach: 1.35, height: 0.9, thickness: 0.36, hand: 'right-foot', frames: [0, 3], hit: { knockback: 3 } }), burst({ radius: 1.7, frames: [3, 4], hit: { damage: 8, poise: 18, knockback: 5, launch: 4.4, shake: 0.25, hitStop: 0.05 } })],
      hit: { damage: 18, poise: 22, hitStop: 0.07, shake: 0.25 },
      plunge: { speed: 24, perMeter: 0.07, most: 1.8 },
      lunge: { distance: 1.6, chase: 1.2 },
      quake: { power: 5, radius: 1.2 },
      tags: ['plunge'],
    },

    sweepKick: { windup: 5, active: 5, recovery: 14, volumes: [arc({ ...cuts.acrossLeft, reach: 1.5, height: 0.3, thickness: 0.22, hand: 'right-foot' })], hit: { damage: 9, poise: 18, knockback: 1.5, launch: 5.8, hitStop: 0.05 }, momentum: 1, next: { light: 'cross', heavy: 'uppercut' }, tags: ['trip'] },
    flyingKnee: { windup: 5, active: 5, recovery: 16, volumes: [thrust({ reach: 1.3, height: 1.15, thickness: 0.3, hand: 'right-foot' })], hit: { damage: 16, poise: 24, knockback: 6, hitStop: 0.08, shake: 0.28 }, momentum: 0.9, lunge: { distance: 1.6, chase: 1.8 }, next: { light: 'cross', heavy: 'uppercut' } },
    wallKick: { windup: 5, active: 6, recovery: 13, volumes: [thrust({ reach: 1.5, height: 0.9, pitch: -12, thickness: 0.32, hand: 'right-foot' })], hit: { damage: 20, poise: 28, knockback: 10, hitStop: 0.1, shake: 0.35 }, lunge: { distance: 2.2, chase: 3.8 }, momentum: 0.6, gravity: 0.45, next: { light: 'airKnee', heavy: 'diveKick' } },

    execute: { windup: 17, active: 4, recovery: 26, volumes: [arc({ ...cuts.acrossLeft, from: -80, to: 80, reach: 1.35, height: 1.1, thickness: 0.4, hand: 'both' })], hit: { damage: 42, poise: 10, knockback: 14, launch: 5.5, hitStop: 0.18, shake: 0.7, blockable: false, parryable: false, tags: ['finisher', 'throw'] }, lunge: { distance: 0.4, chase: 2.2 }, invulnerable: [0, 38], tags: ['finisher'] },
    riposte: { windup: 6, active: 3, recovery: 18, volumes: [thrust({ reach: 1.4, height: 1.2, thickness: 0.35, hand: 'both' })], hit: { damage: 30, poise: 10, knockback: 9.5, hitStop: 0.16, shake: 0.5, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.8, chase: 2.4 }, invulnerable: [0, 11], next: { light: 'jab', heavy: 'uppercut' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'jab', heavy: 'palm', 'heavy:back': 'uppercut', 'heavy:forward': 'sidekick' },
    sprint: { light: 'flyingKnee', heavy: 'sidekick' },
    air: { light: 'airJab', heavy: 'diveKick' },
    slide: { light: 'sweepKick', heavy: 'uppercut' },
    dash: { light: 'flyingKnee', heavy: 'sidekick' },
    wall: { light: 'wallKick', heavy: 'diveKick' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
