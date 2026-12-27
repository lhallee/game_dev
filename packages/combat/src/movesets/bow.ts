import { defineMoveset } from '../moves.ts'
import { defineProjectile } from '../projectiles.ts'
import { arc, burst, cuts, shot, thrust } from '../swings.ts'

export const arrow = defineProjectile({
  id: 'arrow',
  speed: 52,
  gravity: 7,
  radius: 0.05,
  stick: 12,
  hit: { damage: 10, poise: 8, knockback: 1.6, hitStop: 0.03, shake: 0.08 },
})
export const heavyArrow = defineProjectile({
  id: 'heavy-arrow',
  speed: 78,
  gravity: 4,
  radius: 0.07,
  pierce: 2,
  stick: 12,
  hit: { damage: 10, poise: 10, knockback: 4, hitStop: 0.08, shake: 0.25 },
})
export const knife = defineProjectile({
  id: 'knife',
  speed: 34,
  gravity: 9,
  radius: 0.06,
  stick: 10,
  spin: 1500,
  hit: { damage: 9, poise: 8, knockback: 1.5, hitStop: 0.03, shake: 0.08 },
})
export const javelin = defineProjectile({
  id: 'javelin',
  speed: 38,
  gravity: 8,
  radius: 0.08,
  stick: 14,
  hit: { damage: 24, poise: 26, knockback: 5, hitStop: 0.07, shake: 0.2 },
})

// biome-ignore format: one move per line reads as a table
export const bow = defineMoveset({
  id: 'bow',
  name: 'Bow',
  about: 'Shoot on the move, leap away from trouble, and stop a charge with one full draw. Weak once they reach you.',
  weapon: { type: 'bow', style: 'long', length: 1.6, grip: 'two-handed' },
  guard: { angle: 55, chip: 0.35, strength: 40, parry: 8 },
  moves: {
    snap: { windup: 8, active: 1, recovery: 13, volumes: [shot('arrow')], hit: { damage: 10, poise: 10 }, control: 0.75, next: { light: 'snapAgain', heavy: 'disengage' } },
    snapAgain: { windup: 7, active: 1, recovery: 13, volumes: [shot('arrow')], hit: { damage: 10, poise: 10 }, control: 0.75, next: { light: 'fan', heavy: 'disengage' } },
    fan: { windup: 12, active: 1, recovery: 20, volumes: [shot('arrow', { count: 3, spread: 16 })], hit: { damage: 9, poise: 12 }, control: 0.6 },

    draw: {
      windup: 18,
      active: 1,
      recovery: 22,
      volumes: [shot('heavy-arrow')],
      hit: { damage: 24, poise: 26 },
      control: 0.45,
      turn: 420,
      charge: { at: 14, max: 120, levels: [{ after: 16, damage: 1.4, poise: 1.4 }, { after: 42, damage: 2.3, poise: 2.4, knockback: 2 }] },
    },
    disengage: { windup: 10, active: 2, recovery: 18, volumes: [arc({ ...cuts.rising, reach: 1.4, height: 0.9, hand: 'right-foot', frames: [0, 1], hit: { damage: 9, poise: 24, knockback: 6, launch: 0 } }), shot('arrow', { frames: [1, 2], pitch: -4 })], hit: { damage: 12, poise: 14 }, lunge: { distance: -4, chase: 0, frames: [6, 22] }, invulnerable: [6, 15], next: { light: 'snap', heavy: 'draw' } },
    bash: { windup: 9, active: 3, recovery: 18, volumes: [arc({ ...cuts.acrossLeft, from: -80, to: 80, reach: 1.6 })], hit: { damage: 11, poise: 26, knockback: 9.5, hitStop: 0.07, shake: 0.25 }, lunge: { distance: 1.8, chase: 1.2 }, next: { light: 'snap', heavy: 'draw' } },

    skyShot: { windup: 6, active: 1, recovery: 12, volumes: [shot('arrow')], hit: { damage: 11, poise: 10 }, gravity: 0.12, control: 0.6, next: { light: 'skyShot', heavy: 'rain' } },
    rain: { windup: 13, active: 3, recovery: 20, volumes: [shot('arrow', { count: 5, spread: 40, pitch: -26 })], hit: { damage: 9, poise: 12 }, gravity: 0.08, control: 0.4 },

    slideShot: { windup: 6, active: 1, recovery: 12, volumes: [shot('arrow', { height: 0.7 })], hit: { damage: 14, poise: 14 }, momentum: 1, control: 0.4, next: { light: 'snap', heavy: 'disengage' } },
    wallShot: { windup: 6, active: 2, recovery: 13, volumes: [shot('arrow', { count: 2, spread: 5 })], hit: { damage: 11, poise: 12 }, gravity: 0.15, control: 0.5, next: { light: 'skyShot', heavy: 'rain' } },

    execute: { windup: 16, active: 2, recovery: 26, volumes: [thrust({ reach: 1.8, thickness: 0.4, hand: 'both' })], hit: { damage: 40, poise: 10, knockback: 9.5, launch: 5, hitStop: 0.18, shake: 0.6, blockable: false, parryable: false, tags: ['finisher'] }, lunge: { distance: 0.4, chase: 2 }, invulnerable: [0, 36], tags: ['finisher'] },
    riposte: { windup: 8, active: 2, recovery: 18, volumes: [thrust({ reach: 1.9, thickness: 0.35, hand: 'both' }), burst({ radius: 1.4, frames: [1, 2], hit: { damage: 4, knockback: 9.5 } })], hit: { damage: 28, poise: 10, knockback: 9.5, hitStop: 0.15, shake: 0.45, blockable: false, parryable: false, tags: ['riposte'] }, lunge: { distance: 0.6, chase: 2 }, invulnerable: [0, 12], next: { light: 'snap', heavy: 'draw' }, tags: ['riposte'] },
  },
  starts: {
    ground: { light: 'snap', heavy: 'draw', 'heavy:back': 'disengage', 'heavy:forward': 'bash' },
    sprint: { light: 'snap', heavy: 'bash' },
    air: { light: 'skyShot', heavy: 'rain' },
    slide: { light: 'slideShot', heavy: 'disengage' },
    dash: { light: 'slideShot', heavy: 'bash' },
    wall: { light: 'wallShot', heavy: 'rain' },
    finisher: { heavy: 'execute' },
    riposte: { light: 'riposte', heavy: 'riposte' },
  },
})
