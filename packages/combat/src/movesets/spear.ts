import { defineMoveset } from '../moves.ts'
import { arc, burst, cuts, thrust } from '../swings.ts'

// biome-ignore format: one move per line reads as a table
export const spear = defineMoveset({
  id: 'spear',
  name: 'Spear',
  about: 'Own the space in front of you. The point does the work, so fight at full stretch.',
  weapon: { type: 'spear', style: 'leaf', length: 2.4, grip: 'two-handed' },
  guard: { angle: 65, chip: 0.14, strength: 85, parry: 9 },
  moves: {
    probe: { windup: 7, active: 3, recovery: 13, volumes: [thrust({ reach: 3.2, tip: 1.35 })], hit: { damage: 11, poise: 9, knockback: 2.5 }, lunge: 0.6, next: { light: 'press', heavy: 'uproot' } },
    press: { windup: 6, active: 3, recovery: 13, volumes: [thrust({ reach: 3.2, tip: 1.35, side: -4 })], hit: { damage: 11, poise: 9, knockback: 2.5 }, lunge: 0.7, next: { light: 'flurry', heavy: 'uproot' } },
    flurry: {
      windup: 8,
      active: 10,
      recovery: 15,
      volumes: [thrust({ reach: 3, pitch: -6, frames: [0, 2] }), thrust({ reach: 3, pitch: 5, side: 5, frames: [4, 6] }), thrust({ reach: 3.4, tip: 1.4, frames: [8, 10], hit: { damage: 13, poise: 14 } })],
      hit: { damage: 7, poise: 7, knockback: 1.2, hitStop: 0.03, shake: 0.12 },
      lunge: 0.9,
      next: { light: 'broadside', heavy: 'uproot' },
    },
    broadside: { windup: 13, active: 5, recovery: 24, volumes: [arc({ ...cuts.acrossLeft, from: -130, to: 120, reach: 3.1, tip: 1.2 })], hit: { damage: 22, poise: 28, knockback: 9.5, hitStop: 0.1, shake: 0.35 }, lunge: 0.6 },

    skewer: {
      windup: 16,
      active: 5,
      recovery: 26,
      volumes: [thrust({ reach: 3.5, thickness: 0.24, tip: 1.25 })],
      hit: { damage: 31, poise: 32, knockback: 7, hitStop: 0.11, shake: 0.4 },
      lunge: { distance: 2, chase: 1.8 },
      charge: { at: 11, max: 64, levels: [{ after: 14, damage: 1.35, poise: 1.3, reach: 1.1 }, { after: 38, damage: 1.85, poise: 1.8, knockback: 1.6, reach: 1.25 }] },
    },
    uproot: { windup: 14, active: 4, recovery: 25, volumes: [arc({ ...cuts.rising, reach: 3 })], hit: { damage: 17, poise: 25, knockback: 2, launch: 8.6, hitStop: 0.09, shake: 0.3 }, lunge: 0.6, rise: 8, tags: ['launcher'] },
    vault: { windup: 13, active: 6, recovery: 20, volumes: [thrust({ reach: 1.4, thickness: 0.4, height: 1.2, hand: 'both' })], hit: { damage: 25, poise: 36, knockback: 11, launch: 4.4, hitStop: 0.11, shake: 0.4 }, lunge: { distance: 3.4, chase: 1.6 }, invulnerable: [6, 14], next: { light: 'probe', heavy: 'uproot' } },

    skyProbe: { windup: 5, active: 3, recovery: 12, volumes: [thrust({ reach: 3, tip: 1.25 })], hit: { damage: 10, poise: 8, knockback: 1.2 }, lunge: 0.6, gravity: 0.35, next: { light: 'skyWheel', heavy: 'plunge' } },
    skyWheel: { windup: 6, active: 6, recovery: 14, volumes: [arc({ ...cuts.spinRight, reach: 2.7 })], hit: { damage: 15, poise: 14, knockback: 2.5, hitStop: 0.06 }, lunge: 0.5, gravity: 0.3, next: { light: 'skyPin', heavy: 'plunge' } },
    skyPin: { windup: 9, active: 3, recovery: 18, volumes: [thrust({ reach: 3, pitch: -35, thickness: 0.3 })], hit: { damage: 22, poise: 24, knockback: 3, launch: -16, hitStop: 0.11, shake: 0.4 }, lunge: 0.5, gravity: 0.3 },
    plunge: {
      windup: 9,
      active: 4,
      recovery: 26,
      volumes: [thrust({ pitch: -84, reach: 2.4, thickness: 0.3, height: 1.4, frames: [0, 3], hit: { knockback: 0.5, hitStop: 0.04 } }), burst({ radius: 2, frames: [3, 4], hit: { damage: 10, poise: 22, knockback: 4, launch: 4.6, shake: 0.35, hitStop: 0.06 } })],
      hit: { damage: 32, poise: 28 },
      plunge: { speed: 32, perMeter: 0.11, most: 2.6 },
      quake: { power: 7, radius: 1.5 },
      tags: ['plunge'],
    },

    hamstring: { windup: 7, active: 5, recovery: 17, volumes: [arc({ ...cuts.acrossLeft, reach: 2.9, height: 0.4, thickness: 0.22 })], hit: { damage: 15, poise: 21, knockback: 2, launch: 6, hitStop: 0.06 }, momentum: 1, next: { light: 'press', heavy: 'uproot' }, tags: ['trip'] },
    impale: { windup: 6, active: 6, recovery: 20, volumes: [thrust({ reach: 3.3, tip: 1.3 })], hit: { damage: 22, poise: 22, knockback: 6, hitStop: 0.09, shake: 0.3 }, momentum: 0.85, lunge: { distance: 1.6, chase: 1.6 }, next: { light: 'press', heavy: 'uproot' } },
    stoop: { windup: 7, active: 5, recovery: 16, volumes: [thrust({ reach: 3.2, pitch: -28, thickness: 0.28 })], hit: { damage: 26, poise: 26, knockback: 5, hitStop: 0.1, shake: 0.35 }, lunge: { distance: 2.2, chase: 3.4 }, momentum: 0.6, gravity: 0.5, next: { light: 'skyWheel', heavy: 'plunge' } },

    execute: { windup: 19, active: 4, recovery: 30, volumes: [thrust({ reach: 2.8, thickness: 0.4 })], hit: { damage: 60, poise: 10, knockback: 11, launch: 5.5, hitStop: 0.2, shake: 0.7, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.4, chase: 1.8 }, invulnerable: [0, 42], tags: ['finisher'] },
    riposte: { windup: 9, active: 3, recovery: 22, volumes: [thrust({ reach: 3, thickness: 0.35 })], hit: { damage: 42, poise: 10, knockback: 7, hitStop: 0.17, shake: 0.55, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.6, chase: 2 }, invulnerable: [0, 14], next: { light: 'probe', heavy: 'uproot' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'probe', heavy: 'skewer', 'heavy:back': 'uproot', 'heavy:forward': 'vault' },
    sprint: { light: 'impale', heavy: 'vault' },
    air: { light: 'skyProbe', heavy: 'plunge' },
    slide: { light: 'hamstring', heavy: 'uproot' },
    dash: { light: 'impale', heavy: 'vault' },
    wall: { light: 'stoop', heavy: 'plunge' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
