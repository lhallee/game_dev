import { area } from '../../attacks/area.ts'
import { step } from '../../attacks/def.ts'
import { defineEnemy } from '../define.ts'
import { presets } from '../presets.ts'

const claw = (windup: number, turn = 0) =>
  step.strike({
    anim: turn < 0 ? 'claw-left' : 'claw-right',
    area: area.cone(2.4, 110),
    turn,
    windup,
    answer: 'parry',
    look: 'claw',
    recover: 0.12,
    hit: { damage: 10, poise: 16, knockback: 3 },
  })

/** You see it when it wants you to. */
export const paleStalker = defineEnemy({
  id: 'pale-stalker',
  name: 'Pale stalker',
  about: 'Hides until you’re close or look away. It hates being stared at, and light hurts it.',
  look: 'stalker',
  hp: 100,
  poise: 34,
  radius: 0.36,
  height: 1.9,
  moves: 'human',
  speed: 1.25,
  style: presets.ambusher(),
  senses: { sight: 24, fov: 220, nightSight: 1, hearing: 1.6 },
  attacks: [
    {
      id: 'rake',
      range: [0, 1.7],
      steps: [claw(0.42, 12), claw(0.3, -12)],
      next: [{ attack: 'step-through', chance: 0.4, on: 'miss' }],
      rest: 0.6,
    },
    {
      id: 'step-through',
      range: [0, 9],
      weight: 0.5,
      cooldown: [7, 11],
      steps: [step.blink('behind', { distance: 1.1, seconds: 0.45 }), claw(0.5)],
      rest: 0.9,
    },
    {
      id: 'drop',
      range: [3, 8],
      weight: 0.9,
      cooldown: [5, 8],
      steps: [
        step.leap({
          seconds: 0.66,
          height: 2.2,
          max: 8,
          strike: { area: area.circle(1.6), windup: 0.88, lead: 0.3, look: 'pounce', hit: { damage: 17, poise: 34, knockback: 5 } },
        }),
      ],
      rest: 0.8,
    },
  ],
  roam: 0,
  affinity: { light: 1.8, void: 0.3 },
  loot: 'stalker',
  xp: 34,
  level: 2,
  threat: 1.6,
  voice: 'stalker',
  spawn: 'fade',
  death: 'dissolve',
  tags: ['monster', 'night'],
})

export const hiveMother = defineEnemy({
  id: 'hive-mother',
  name: 'Hive mother',
  about: 'Every few seconds there are more of them. Cut through to her and it stops.',
  look: 'hive-mother',
  hp: 190,
  poise: 75,
  radius: 0.75,
  height: 1.5,
  weight: 3,
  moves: 'heavy',
  speed: 0.8,
  style: presets.summoner(),
  attacks: [
    {
      id: 'brood',
      range: [0, 24],
      weight: 2,
      cooldown: [9, 13],
      turn: false,
      sight: false,
      when: (me) => me.ai.minionsOf(me).length < 4,
      steps: [step.summon(['gnawer', 'gnawer', 'gnawer'], { windup: 1.3, radius: 2.4, most: 7 })],
      rest: 1.2,
    },
    {
      id: 'spray',
      range: [0, 5],
      cooldown: [3, 5],
      steps: [
        step.strike({
          anim: 'spray',
          area: area.cone(6.5, 55),
          windup: 0.85,
          look: 'acid',
          hit: { damage: 12, element: 'nature', poise: 16, knockback: 3, status: [{ name: 'poison', amount: 45 }] },
        }),
      ],
      rest: 0.8,
    },
    {
      id: 'thrash',
      range: [0, 1.8],
      weight: 1.2,
      cooldown: 2,
      steps: [
        step.strike({
          anim: 'thrash',
          area: area.circle(2.9),
          windup: 0.65,
          answer: 'dodge',
          look: 'slam',
          quake: 6,
          hit: { damage: 13, poise: 26, knockback: 8 },
        }),
      ],
      rest: 0.8,
    },
    {
      id: 'spit-far',
      range: [5, 20],
      weight: 0.8,
      cooldown: [2, 4],
      steps: [
        step.shoot({
          anim: 'spit',
          windup: 0.8,
          speed: 14,
          gravity: 9,
          radius: 0.3,
          burst: 1.6,
          look: 'acid',
          hit: { damage: 8, element: 'nature', poise: 10 },
        }),
      ],
      rest: 0.5,
    },
  ],
  roam: 2,
  affinity: { fire: 1.5 },
  loot: 'hive',
  xp: 60,
  level: 3,
  threat: 3,
  voice: 'hive',
  death: 'burst',
  tags: ['monster', 'summoner'],
})
