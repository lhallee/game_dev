import { area } from '../attacks/area.ts'
import { step } from '../attacks/def.ts'
import { defineEnemy } from '../enemies/define.ts'
import { presets } from '../enemies/presets.ts'
import { enemySword } from '../enemies/weapons.ts'
import { defineAnimal } from './animals.ts'
import { definePerson } from './people.ts'

/** Neutral people, animals, and companions, to use, copy, or replace. */

export const villager = definePerson({
  id: 'villager',
  name: 'Villager',
  about: 'Goes about their day, stops to talk, and runs from trouble.',
  look: 'traveler',
  sociable: 0.6,
})

export const artisan = definePerson({
  id: 'artisan',
  name: 'Artisan',
  about: 'Would rather work than talk.',
  look: 'smith',
  sociable: 0.25,
  hardy: 0.75,
  hp: 60,
})

export const elder = definePerson({
  id: 'elder',
  name: 'Elder',
  about: 'Knows everyone, walks slowly, and is too old to run.',
  look: 'elder',
  voice: 'elder',
  sociable: 0.9,
  speed: 0.7,
  hardy: 0.35,
  danger: 'cower',
})

export const child = definePerson({
  id: 'child',
  name: 'Child',
  about: 'Always playing, never far from home, and first to run and see magic.',
  look: 'child',
  voice: 'child',
  height: 1.2,
  radius: 0.26,
  sociable: 0.8,
  hp: 25,
})

export const watchman = definePerson({
  id: 'watchman',
  name: 'Watchman',
  about: 'Stands guard, and stands their ground.',
  look: 'guard',
  hp: 120,
  sociable: 0.3,
  hardy: 0.95,
  danger: 'fight',
  style: presets.guardian({ courage: 0.95 }),
  weapons: [enemySword.id],
  attacks: [
    { id: 'cut', range: [0, 2.2], steps: [step.move('fall'), step.move('rise')], rest: 0.5 },
    {
      id: 'shove',
      range: [0, 1.6],
      weight: 0.5,
      cooldown: [5, 9],
      steps: [step.strike({ area: area.cone(1.8, 80), windup: 0.4, answer: 'parry', hit: { damage: 5, poise: 30, knockback: 6 } })],
    },
  ],
})

export const deer = defineAnimal({
  id: 'deer',
  name: 'Deer',
  look: 'deer',
  hp: 40,
  radius: 0.38,
  height: 1.35,
  wary: 26,
  flight: 14,
  runs: 45,
  herd: 3.4,
})

export const stag = defineAnimal({
  id: 'stag',
  name: 'Stag',
  about: 'Runs like the others, until it can’t.',
  look: 'stag',
  hp: 90,
  radius: 0.46,
  height: 1.6,
  wary: 24,
  flight: 11,
  runs: 40,
  defends: {
    style: presets.brute({ pause: [0.8, 1.6] }),
    attacks: [
      {
        id: 'gore',
        range: [0, 1.8],
        steps: [step.strike({ area: area.cone(2.3, 90), windup: 0.45, answer: 'parry', hit: { damage: 14, poise: 26, knockback: 7 } })],
        rest: 0.6,
      },
      {
        id: 'charge',
        range: [3, 11],
        cooldown: [5, 8],
        steps: [step.rush({ windup: 0.6, distance: 9, speed: 11, width: 1.1, hit: { damage: 18, poise: 40, knockback: 9 } })],
        rest: 1,
      },
    ],
  },
})

export const hare = defineAnimal({
  id: 'hare',
  name: 'Hare',
  look: 'hare',
  hp: 8,
  radius: 0.16,
  height: 0.35,
  wary: 13,
  flight: 6,
  runs: 26,
  roam: 10,
})

export const sheep = defineAnimal({
  id: 'sheep',
  name: 'Sheep',
  about: 'Used to people, and to being moved about by them.',
  look: 'sheep',
  hp: 40,
  radius: 0.4,
  height: 0.95,
  speed: 0.6,
  wary: 9,
  flight: 5,
  runs: 12,
  herd: 2,
  roam: 10,
  fears: ['foes'],
})

export const crow = defineAnimal({
  id: 'crow',
  name: 'Crow',
  look: 'crow',
  hp: 6,
  radius: 0.14,
  height: 0.3,
  moves: 'flyer',
  flies: true,
  wary: 11,
  flight: 6.5,
  runs: 32,
  herd: 1.6,
  acts: ['peck', 'peck', 'preen'],
})

/** Fights beside a player. Recruit one with `ai.life.recruit(ai.spawn('wayfarer', at), player)`. */
export const wayfarer = defineEnemy({
  id: 'wayfarer',
  name: 'Wayfarer',
  about: 'A sword at your side: draws attention, covers your back, and leaves the last blow to you.',
  look: 'swordsman',
  team: 'heroes',
  hp: 260,
  poise: 50,
  radius: 0.34,
  height: 1.76,
  moves: 'hero',
  weapons: [enemySword.id],
  style: presets.duelist({ courage: 1, block: 0.45, dodge: 0.3, pause: [0.9, 1.9] }),
  attacks: [
    { id: 'cut', range: [0, 2.2], steps: [step.move('fall'), step.move('rise')], rest: 0.4 },
    { id: 'thrust', range: [0.6, 2.8], weight: 0.6, steps: [step.move('pierce')], rest: 0.4 },
    { id: 'flurry', range: [0, 2.2], weight: 0.6, steps: [step.move('fall'), step.move('rise'), step.move('crescent')], rest: 0.8 },
  ],
})

export const hound = defineEnemy({
  id: 'hound',
  name: 'Hound',
  about: 'Bites, darts away, and finds you wherever you go.',
  look: 'hound',
  voice: 'wolf',
  team: 'heroes',
  hp: 140,
  poise: 30,
  radius: 0.32,
  height: 0.8,
  moves: 'beast',
  style: presets.skirmisher({ courage: 1, dodge: 0.4 }),
  senses: { smell: 24, hearing: 1.5 },
  attacks: [
    {
      id: 'bite',
      range: [0, 1.4],
      steps: [
        step.strike({ area: area.cone(1.7, 80), windup: 0.35, answer: 'parry', hit: { damage: 12, poise: 14 } }),
        step.hop('back', 2.4),
      ],
    },
    {
      id: 'pounce',
      range: [2.5, 6.5],
      cooldown: [4, 7],
      steps: [
        step.leap({
          seconds: 0.5,
          height: 1.1,
          max: 6.5,
          short: 0.2,
          strike: { area: area.circle(1.3), windup: 0.7, lead: 0.4, lock: 0.5, hit: { damage: 14, poise: 24 } },
        }),
      ],
      rest: 0.6,
    },
  ],
})
