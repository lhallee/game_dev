import { retime } from '@gf/combat'
import { longsword } from '@gf/combat/movesets/longsword'
import { DEG, hypot, yawOf } from '@gf/core'
import { area } from '../../attacks/area.ts'
import { type StrikeDef, step } from '../../attacks/def.ts'
import type { Mind } from '../../brain/mind.ts'
import type { Script } from '../../brain/script.ts'
import { breakAway } from '../../enemies/parts.ts'
import { presets } from '../../enemies/presets.ts'
import { defineBoss } from '../define.ts'

/**
 * A swift duel against someone about your size. It's won by reading: when to
 * stand and parry, when to slip past a lunge, and when to hold your blade.
 */

const blade = retime(longsword, 'glass-blade', { name: 'Glass rapier', windup: 2.9, recovery: 1.2, damage: 0.76, poise: 0.8 })

const shard: StrikeDef = {
  area: area.circle(1.5),
  windup: 1.05,
  look: 'glass',
  hit: { damage: 12, element: 'frost', poise: 18, knockback: 3 },
}

/** A dash straight through the target. In the last phase, the line it leaves behind shatters a moment later. */
function* lunge(me: Mind, windup: number): Script {
  const from = me.at.clone()
  const { x, z } = me.target?.at ?? me.at
  const hit = yield* me.do(
    step.rush({
      anim: 'lunge',
      windup,
      speed: 24,
      distance: 11,
      width: 0.7,
      turn: 0,
      crash: 0,
      answer: 'dodge',
      recover: 0.12,
      hit: { damage: 15, poise: 26, knockback: 4 },
    }),
  )
  if (me.recall('shatters')) {
    const yaw = yawOf(x - from.x, z - from.z)
    const length = hypot(me.at.x - from.x, me.at.z - from.z) + 1
    me.ai.strikes.warn(
      me.entity,
      {
        area: area.line(length, 1.7),
        windup: 0.85,
        look: 'glass',
        detached: true,
        quake: 5,
        hit: { damage: 11, element: 'frost', poise: 20, knockback: 5 },
      },
      { attack: 'after-image', at: from, yaw },
    )
  }
  return hit
}

/** Waits with the blade raised. Strike it and it answers. Leave it alone and it lowers its guard. */
function* stance(me: Mind): Script {
  me.pose('stance', 1.7)
  const end = me.now + 1.7
  const before = me.since('blocked')
  const guard = me.guard(1.7)
  try {
    while (me.now < end && !guard.next().done) {
      if (me.since('blocked') < Math.min(before, 0.1)) {
        guard.return?.(undefined)
        me.say('answer')
        yield* me.attack('answer')
        return true
      }
      yield
    }
  } finally {
    guard.return?.(undefined)
  }
  return false
}

/** Vanishes, and draws the whole arena full of lines. Between them there's always room to stand. */
function* lastFigure(me: Mind): Script {
  yield* me.do(step.blink('center', { seconds: 0.6 }))
  me.pose('last-figure', 6)
  const center = me.bounds?.at ?? me.home
  const far = (me.bounds?.radius ?? 16) + 2
  let turn = me.rng.range(0, 60)
  for (let i = 0; i < 6; i++) {
    const s = me.ai.strikes.warn(
      me.entity,
      {
        area: area.star(far, 2.1, 6),
        windup: i === 0 ? 1.15 : 0.82,
        look: 'glass',
        quake: 7,
        hit: { damage: 17, element: 'frost', poise: 30, knockback: 6 },
      },
      { attack: 'last-figure', at: center.clone(), yaw: turn * DEG, haste: me.haste },
    )
    me.ai._ownStrike(me, s)
    while (s.telegraph.phase === 'warning') yield
    // Always turned by a different amount, so standing still never works twice.
    turn += me.rng.range(17, 30) * me.rng.sign()
    yield 0.12
  }
  me.pose('spent', 3.4)
  me.note('resting', true, 3.4)
  yield 3.4
  return true
}

export const paleFencer = defineBoss({
  id: 'pale-fencer',
  name: 'Maren Voss',
  title: 'The Last Fencer of the Glass Court',
  about: 'A duel of reading and nerve. Parry the cuts, slip the lunges, and never swing at a raised blade.',
  look: 'fencer',
  hp: 3300,
  poise: 230,
  radius: 0.36,
  height: 1.88,
  moves: 'human',
  speed: 1.25,
  weapons: [blade.id],
  style: presets.boss({ reflex: 0.17, spacing: 4.2, pause: [0.4, 0.95], punish: 0.75, patience: 5 }),
  changes: [breakAway({ attack: 'step-away', every: 7 })],
  senses: { fov: 300 },
  attacks: [
    // Two even cuts, then the third comes late. The pause is the lesson.
    {
      id: 'measure',
      range: [0, 2.6],
      weight: 1.2,
      steps: [step.pose('en-garde', 0.28), step.move('fall'), step.move('rise'), step.pose('held', 0.4), step.move('crescent')],
      rest: 0.95,
    },
    {
      id: 'courtesy',
      range: [0, 2.8],
      steps: [step.pose('en-garde', 0.35), step.move('pierce'), step.move('pierce')],
      next: [{ attack: 'glass-lunge', on: 'miss', chance: 0.35 }],
      rest: 0.7,
    },
    { id: 'glass-lunge', range: [3.2, 11], weight: 1.1, cooldown: [2.5, 4.5], steps: [(me) => lunge(me, 0.72)], rest: 0.95 },
    // Held for a different time every time. Watch the blade, not the rhythm.
    {
      id: 'held-breath',
      range: [0, 4],
      weight: 0.8,
      cooldown: [6, 10],
      steps: [
        function* (me) {
          me.legs.stand()
          me.pose('held-breath', 1.4)
          if (me.prey !== null) me.legs.lookAt(me.prey)
          yield me.rng.range(0.35, 1.05)
          return true
        },
        step.strike({
          anim: 'cross-cut',
          area: area.cone(4.6, 130),
          windup: 0.42,
          lock: 0.12,
          answer: 'parry',
          look: 'glass-arc',
          hit: { damage: 20, poise: 34, knockback: 6 },
        }),
      ],
      rest: 1.1,
    },
    { id: 'stance', range: [0, 5], weight: 0.7, cooldown: [7, 11], steps: [stance], rest: 0.55 },
    {
      id: 'answer',
      range: [0, 6],
      hidden: true,
      steps: [
        step.blink('behind', { distance: 1.2, seconds: 0.28 }),
        step.strike({
          anim: 'cross-cut',
          area: area.cone(3.6, 120),
          windup: 0.5,
          answer: 'parry',
          look: 'glass-arc',
          hit: { damage: 19, poise: 30, knockback: 5 },
        }),
      ],
      rest: 0.9,
    },
    {
      id: 'falling-glass',
      range: [4, 12],
      weight: 0.8,
      cooldown: [6, 9],
      steps: [
        step.leap({
          anim: 'plunge',
          seconds: 0.8,
          height: 3.6,
          max: 12,
          short: 0,
          recover: 0.05,
          strike: {
            area: area.circle(2.5),
            windup: 1,
            lead: 0.4,
            lock: 0.42,
            look: 'plunge',
            quake: 7,
            hit: { damage: 20, poise: 38, knockback: 7 },
          },
        }),
        step.barrage({
          anim: 'plunge-hold',
          pattern: 'ring',
          count: 8,
          every: 0,
          radius: 5,
          recover: 0.3,
          strike: { ...shard, windup: 0.6 },
        }),
      ],
      rest: 1.2,
    },
    {
      id: 'three-lunges',
      range: [3, 13],
      weight: 1,
      cooldown: [8, 12],
      steps: [(me) => lunge(me, 0.75), (me) => lunge(me, 0.55), (me) => lunge(me, 0.55)],
      rest: 1.7,
    },
    {
      id: 'mirror-step',
      range: [0, 9],
      weight: 0.9,
      cooldown: [4, 7],
      steps: [
        step.blink('side', { distance: 1.6, seconds: 0.3 }),
        step.strike({
          anim: 'cross-cut',
          area: area.cone(3.4, 110),
          windup: 0.52,
          answer: 'parry',
          look: 'glass-arc',
          hit: { damage: 14, poise: 24 },
        }),
      ],
      next: [{ attack: 'glass-lunge', chance: 0.4 }],
      rest: 0.7,
    },
    {
      id: 'glass-rain',
      range: [0, 18],
      weight: 0.7,
      cooldown: [12, 16],
      steps: [step.barrage({ anim: 'conduct', pattern: 'arena', count: 22, every: 0.07, recover: 0.7, strike: shard })],
      rest: 0.4,
    },
    // Room to breathe, and a warning to anyone who thought pressing on would work forever.
    {
      id: 'step-away',
      range: [0, 3],
      hidden: true,
      steps: [
        step.strike({
          anim: 'spin-cut',
          area: area.circle(3.1),
          windup: 0.38,
          lock: 0.1,
          answer: 'dodge',
          look: 'glass-arc',
          recover: 0,
          hit: { damage: 10, poise: 22, knockback: 8 },
        }),
        step.hop('back', 4, 0.34),
      ],
      rest: 0.4,
    },
    { id: 'last-figure', range: [0, 30], hidden: true, armor: 1000, steps: [lastFigure], rest: 0.4 },
  ],
  arena: { radius: 16 },
  phases: [
    {
      id: 'courtesy',
      name: 'Courtesy',
      attacks: { measure: 1.2, courtesy: 1, 'glass-lunge': 1, 'held-breath': 0.7, stance: 0.6, 'falling-glass': 0.7 },
      music: 'boss',
    },
    {
      id: 'candor',
      name: 'Candor',
      when: { hp: 0.62 },
      attacks: {
        measure: 0.9,
        courtesy: 0.6,
        'glass-lunge': 0.6,
        'held-breath': 0.9,
        stance: 0.5,
        'falling-glass': 0.8,
        'three-lunges': 1,
        'mirror-step': 1,
        'glass-rain': 0.8,
      },
      haste: 1.08,
      enter: {
        seconds: 2.4,
        *run(me, f) {
          me.say('candor')
          me.pose('salute', 1.4)
          f.pull(me.at, -5, 0.6, 7)
          yield 1.4
          me.pose('draw', 1)
        },
      },
      music: 'boss-high',
    },
    {
      id: 'everything',
      name: 'Everything',
      when: { hp: 0.28 },
      attacks: {
        measure: 0.8,
        courtesy: 0.6,
        'glass-lunge': 0.8,
        'held-breath': 0.8,
        'falling-glass': 0.7,
        'three-lunges': 1.3,
        'mirror-step': 1,
        'glass-rain': 0.7,
      },
      haste: 1.14,
      temper: { pause: [0.3, 0.75] },
      enter: {
        seconds: 2,
        *run(me) {
          me.say('everything')
          me.pose('shatter', 2)
          // From here on, the path of every lunge breaks a moment after it's drawn.
          me.note('shatters')
          yield 1.2
        },
      },
    },
  ],
  break: { seconds: 4.5, grow: 1.2, next: 'step-away' },
  desperation: { hp: 0.12, attack: 'last-figure' },
  enrage: { after: 420, haste: 1.25, damage: 1.5 },
  intro: {
    seconds: 4.5,
    *run(me) {
      me.pose('wait', 1.6)
      yield 1.6
      if (me.ai.crowd.players[0]) me.legs.lookAt(me.ai.crowd.players[0].entity)
      me.say('greeting')
      yield 0.9
      me.pose('salute', 1.6)
    },
  },
  defeat: {
    seconds: 4,
    *run(me) {
      me.say('farewell')
      yield 4
    },
  },
  roam: 0,
  affinity: { frost: 0.3, fire: 1.2 },
  loot: 'boss',
  xp: 600,
  level: 6,
  threat: 12,
  voice: 'fencer',
  death: 'dissolve',
  barks: {
    greeting: ['You brought a blade. Good. It has been so quiet.'],
    candor: ['Enough manners.'],
    everything: ['Then I will hold nothing back.'],
    answer: ['Impatient.'],
    farewell: ['There. That was worth the wait.'],
  },
  tags: ['boss', 'humanoid'],
})
