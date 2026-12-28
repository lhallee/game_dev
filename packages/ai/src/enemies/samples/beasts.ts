import { hitSpec } from '@gf/combat'
import { Explosive } from '@gf/combat/hazards'
import { hypot } from '@gf/core'
import { launch } from '@gf/movement'
import { area } from '../../attacks/area.ts'
import { type AttackDef, step } from '../../attacks/def.ts'
import type { Mind } from '../../brain/mind.ts'
import { defineEnemy } from '../define.ts'
import { presets } from '../presets.ts'

/** Lowers its head and comes at you. A wall behind you is your best weapon. */
export const bristleback = defineEnemy({
  id: 'bristleback',
  name: 'Bristleback',
  about: 'A boar with a temper. Sidestep the charge and it runs itself into walls, dazed and open.',
  look: 'boar',
  hp: 95,
  poise: 55,
  radius: 0.5,
  height: 1,
  weight: 2,
  moves: 'beast',
  speed: 0.8,
  style: presets.brute({ pause: [1, 2.2] }),
  senses: { sight: 22, fov: 220, smell: 14 },
  attacks: [
    {
      id: 'charge',
      armor: 40,
      range: [4, 13],
      weight: 1.3,
      cooldown: [2.5, 4.5],
      steps: [
        step.rush({
          windup: 0.8,
          speed: 12.5,
          distance: 15,
          width: 0.7,
          turn: 28,
          crash: 2,
          hit: { damage: 14, poise: 40, knockback: 9.5, launch: 4.5 },
        }),
      ],
      rest: 0.7,
    },
    {
      id: 'gore',
      range: [0, 1.5],
      steps: [
        step.strike({
          anim: 'gore',
          area: area.cone(2.3, 100),
          windup: 0.5,
          answer: 'parry',
          look: 'tusks',
          hit: { damage: 9, poise: 22, knockback: 5 },
        }),
      ],
      rest: 0.5,
    },
  ],
  roam: 10,
  leash: 45,
  loot: 'bristleback',
  xp: 18,
  threat: 1,
  voice: 'boar',
  tags: ['beast'],
})

export const ridgeWolf = defineEnemy({
  id: 'ridge-wolf',
  name: 'Ridge wolf',
  about: 'One holds your eye while the others go for your back. Keep turning, and put the leader down first.',
  look: 'wolf',
  hp: 58,
  poise: 28,
  radius: 0.4,
  height: 0.95,
  weight: 1.1,
  moves: 'beast',
  style: presets.packHunter(),
  senses: { sight: 40, fov: 200, smell: 30, hearing: 1.4, nightSight: 0.8 },
  attacks: [
    {
      id: 'snap',
      range: [0, 1.3],
      steps: [
        step.strike({
          anim: 'bite',
          area: area.cone(1.9, 80),
          windup: 0.4,
          answer: 'parry',
          look: 'bite',
          hit: { damage: 8, poise: 14, knockback: 2 },
        }),
        step.hop('back', 2.4, 0.26),
      ],
      rest: 0.25,
    },
    {
      id: 'pounce',
      range: [3, 7.5],
      weight: 0.9,
      cooldown: [4, 7],
      steps: [
        step.leap({
          seconds: 0.58,
          height: 1.3,
          max: 7.5,
          short: 0.2,
          strike: {
            area: area.circle(1.35),
            windup: 0.8,
            lead: 0.4,
            lock: 0.5,
            look: 'pounce',
            hit: { damage: 11, poise: 26, knockback: 5 },
          },
        }),
      ],
      rest: 0.6,
    },
  ],
  roam: 16,
  leash: 90,
  hunts: ['wildlife'],
  loot: 'wolf',
  xp: 16,
  threat: 0.8,
  voice: 'wolf',
  tags: ['beast'],
})

export const gnawer = defineEnemy({
  id: 'gnawer',
  name: 'Gnawer',
  about: 'Nothing on its own. Ten of them are a problem. One wide swing solves it.',
  look: 'rat',
  hp: 14,
  poise: 6,
  radius: 0.24,
  height: 0.4,
  weight: 0.4,
  moves: 'beast',
  speed: 0.75,
  style: presets.swarm(),
  senses: { sight: 16, fov: 240, smell: 18, nightSight: 1 },
  attacks: [
    {
      id: 'nip',
      range: [0, 0.9],
      steps: [
        step.strike({
          anim: 'bite',
          area: area.circle(1.1),
          ahead: 0.5,
          windup: 0.38,
          answer: 'parry',
          look: 'bite',
          recover: 0.35,
          hit: { damage: 3, poise: 4, knockback: 0.5, hitStop: 0.02, shake: 0.05 },
        }),
      ],
    },
    {
      id: 'jump-bite',
      range: [1.8, 4.5],
      weight: 0.7,
      cooldown: [3, 6],
      steps: [
        step.leap({
          seconds: 0.42,
          height: 1,
          max: 4.5,
          short: 0,
          recover: 0.5,
          strike: {
            area: area.circle(0.8),
            windup: 0.62,
            look: 'pounce',
            hit: { damage: 4, poise: 8, knockback: 1.5, hitStop: 0.03, shake: 0.08 },
          },
        }),
      ],
    },
  ],
  roam: 6,
  loot: 'vermin',
  xp: 3,
  threat: 0.2,
  voice: 'vermin',
  tags: ['beast', 'small'],
})

/** Circles overhead and dives at whoever stands still. */
export const duskWing = defineEnemy({
  id: 'dusk-wing',
  name: 'Dusk wing',
  about: 'Out of reach until it dives. Meet it in the air, or step aside and hit it on the ground.',
  look: 'bat',
  hp: 38,
  poise: 16,
  radius: 0.4,
  height: 0.7,
  weight: 0.5,
  moves: 'flyer',
  style: presets.flyer(),
  ability: { fly: true },
  senses: { sight: 34, fov: 260, hearing: 2, nightSight: 1 },
  attacks: [
    {
      id: 'dive',
      range: [3, 14],
      cooldown: [2, 4],
      steps: [
        step.leap({
          anim: 'dive',
          seconds: 0.62,
          height: 0.4,
          max: 15,
          short: 0,
          recover: 0.7,
          strike: {
            area: area.circle(1.4),
            windup: 0.85,
            lead: 0.5,
            lock: 0.45,
            look: 'dive',
            hit: { damage: 10, poise: 18, knockback: 4 },
          },
        }),
      ],
      rest: 0.5,
    },
    {
      id: 'shriek',
      range: [0, 12],
      weight: 0.5,
      cooldown: [7, 11],
      steps: [
        step.shoot({
          anim: 'shriek',
          windup: 0.7,
          speed: 15,
          count: 3,
          spread: 30,
          radius: 0.25,
          look: 'sound-ring',
          from: 0.4,
          hit: { damage: 6, element: 'wind', poise: 14 },
        }),
      ],
      rest: 0.4,
    },
  ],
  roam: 14,
  loot: 'wing',
  xp: 14,
  threat: 0.8,
  voice: 'bat',
  tags: ['beast', 'flying'],
})

export const sandMaw = defineEnemy({
  id: 'sand-maw',
  name: 'Sand maw',
  about: 'Swims underground and comes up beneath your feet. Watch the bulge in the earth, keep moving, and hit it before it dives again.',
  look: 'worm',
  hp: 160,
  poise: 70,
  radius: 0.65,
  height: 1.6,
  weight: 3,
  moves: 'beast',
  speed: 0.75,
  style: presets.burrower(),
  senses: { sight: 8, tremor: 30, hearing: 1.5 },
  attacks: [
    {
      id: 'emerge',
      range: [0, 3],
      hidden: true,
      steps: [
        step.strike({
          anim: 'emerge',
          area: area.circle(2.7),
          windup: 0.75,
          lock: 0.75,
          quake: 9,
          look: 'eruption',
          recover: 1.3,
          hit: { damage: 20, element: 'earth', poise: 45, launch: 8, knockback: 3 },
        }),
      ],
    },
    {
      id: 'lunge-bite',
      range: [0, 2.2],
      steps: [
        step.strike({
          anim: 'bite',
          area: area.cone(3.1, 75),
          windup: 0.6,
          answer: 'parry',
          look: 'bite',
          hit: { damage: 14, poise: 28, knockback: 4 },
        }),
      ],
      rest: 0.7,
    },
    {
      id: 'spit',
      range: [4, 16],
      weight: 0.7,
      cooldown: [4, 7],
      steps: [
        step.shoot({
          anim: 'spit',
          windup: 0.7,
          speed: 15,
          gravity: 9,
          radius: 0.3,
          burst: 1.8,
          look: 'acid',
          hit: { damage: 9, element: 'nature', poise: 12, status: [{ name: 'poison', amount: 35 }] },
        }),
      ],
      rest: 0.6,
    },
  ],
  loot: 'maw',
  xp: 45,
  level: 2,
  threat: 2,
  voice: 'worm',
  spawn: 'burst',
  tags: ['beast'],
})

/** Goes off, one way or another. */
function* selfDestruct(me: Mind) {
  const { world } = me.game
  world.remove(me.entity, Explosive)
  me.ai.combat?.strike(me.entity, hitSpec({ damage: 1e6, blockable: false, parryable: false, dodgeable: false, knockback: 0 }), {
    attacker: null,
    at: me.at.clone(),
    direction: me.front(),
  })
  yield
}
const blast = { damage: 26, element: 'fire', poise: 55, knockback: 9, launch: 5.5, hitStop: 0.1, shake: 0.5 } as const

export const emberBeetle = defineEnemy({
  id: 'ember-beetle',
  name: 'Ember beetle',
  about: 'Runs at you and explodes. Hit it from afar, dodge the blast, or lead it to its friends.',
  look: 'beetle',
  hp: 14,
  poise: 200,
  radius: 0.36,
  height: 0.55,
  weight: 0.8,
  moves: 'beast',
  speed: 0.72,
  style: presets.exploder(),
  attacks: [
    // Never waits its turn: the countdown is warning enough.
    {
      id: 'ignite',
      range: [0, 1.6],
      turn: false,
      steps: [
        step.say('ignite'),
        step.strike({
          anim: 'swell',
          area: area.circle(3.2),
          windup: 1,
          lock: 0.4,
          quake: 14,
          look: 'blast',
          cue: true,
          recover: 0,
          hit: blast,
        }),
        selfDestruct,
      ],
    },
  ],
  // Killing it sets it off as well. That's a tool, if you're far enough away.
  components: () => [Explosive({ radius: 3.2, power: 13, fuse: 0.25, hit: hitSpec({ ...blast, tags: ['blast'] }) })],
  loot: 'beetle',
  xp: 8,
  threat: 0.6,
  voice: 'beetle',
  death: 'burst',
  tags: ['beast', 'explosive'],
})

/** A hook on a long arm. Drags whoever it hits into reach. */
const drag: AttackDef = {
  id: 'drag',
  range: [3.5, 9],
  weight: 0.8,
  cooldown: [6, 10],
  steps: [
    function* (me) {
      const p = me.target
      if (!p) return false
      const hooked: number[] = []
      me.legs.stand()
      me.legs.lookAt(p.entity)
      me.pose('reach', 0.85)
      const s = me.ai.strikes.warn(
        me.entity,
        {
          area: area.line(10, 0.9),
          windup: 0.85,
          answer: 'dodge',
          look: 'tongue',
          lock: 0.25,
          hit: { damage: 6, poise: 10, knockback: 0 },
        },
        { attack: 'drag', target: p.entity, haste: me.haste, onHit: (h) => h.result === 'hit' && hooked.push(h.target) },
      )
      me.ai._ownStrike(me, s)
      while (s.telegraph.phase === 'warning') yield
      for (const e of hooked) {
        const b = me.ai.crowd.get(e)
        if (!b?.motor) continue
        const to = me.at.clone().sub(b.t.position)
        const d = hypot(to.x, to.z)
        launch(b.motor, to.multiplyScalar(Math.max(0, d - 1.4) / d / 0.5).setY(3.2), 0.5)
      }
      yield hooked.length ? 0.35 : 0.8
    },
  ],
  next: [{ attack: 'seize', on: 'hit' }],
  rest: 0.7,
}

export const bogClutcher = defineEnemy({
  id: 'bog-clutcher',
  name: 'Bog clutcher',
  about: 'Wants its hands on you. A raised guard doesn’t stop a grab, so dodge it, and use the long recovery.',
  look: 'clutcher',
  hp: 180,
  poise: 85,
  radius: 0.55,
  height: 2.1,
  weight: 2.5,
  moves: 'heavy',
  speed: 1.05,
  style: presets.grappler(),
  attacks: [
    {
      id: 'seize',
      armor: 30,
      range: [0, 1.7],
      weight: 0.9,
      cooldown: [4, 7],
      steps: [step.grab({ reach: 1.9, windup: 0.7, hold: 1.1, hit: { damage: 6 }, squeeze: { damage: 13 }, throw: 9 })],
      rest: 0.9,
    },
    {
      id: 'slap',
      range: [0, 2],
      steps: [
        step.strike({
          anim: 'slap',
          area: area.cone(2.7, 120),
          windup: 0.55,
          answer: 'parry',
          look: 'claw',
          hit: { damage: 11, poise: 24, knockback: 6 },
        }),
      ],
      rest: 0.6,
    },
    drag,
  ],
  roam: 5,
  affinity: { fire: 1.4, water: 0.4, lightning: 1.3 },
  loot: 'clutcher',
  xp: 40,
  level: 2,
  threat: 2,
  voice: 'clutcher',
  spawn: 'rise',
  tags: ['monster'],
})
