import { DEG, type Entity, hypot, Transform } from '@gf/core'
import { area } from '../../attacks/area.ts'
import { type StrikeDef, step } from '../../attacks/def.ts'
import type { Mind } from '../../brain/mind.ts'
import type { Script } from '../../brain/script.ts'
import { presets } from '../../enemies/presets.ts'
import { defineBoss } from '../define.ts'

/**
 * A machine that casts. It never swings a weapon. It turns the arena into a
 * clock, a tide, and an eclipse, and asks a different question each time: run,
 * jump, hide, or reach it before it finishes.
 */

const fightOf = (me: Mind) => me.ai.fightOf(me.entity)
const middle = (me: Mind) => fightOf(me)?.at ?? me.bounds?.at ?? me.home
const size = (me: Mind) => me.bounds?.radius ?? 20

/** Drift to the middle of the arena, where the big patterns start from. */
function* toMiddle(me: Mind): Script {
  if (me.gap(middle(me)) < 0.8) return true
  me.legs.lookAt(null)
  return yield* me.goTo(middle(me), { pace: 'sprint', within: 0.7, seconds: 2.2 })
}

/** Announce something that belongs to the attack under way and wait until it lands. */
function announce(me: Mind, def: StrikeDef, yaw = 0, at = me.at.clone()) {
  const s = me.ai.strikes.warn(me.entity, def, { attack: me.attacking?.id ?? 'arena', at, yaw, haste: me.haste })
  me.ai._ownStrike(me, s)
  return s
}

/** A low beam that sweeps around like the hand of a clock. Jump it, and use the time in between. */
function* minuteHand(me: Mind): Script {
  const way = me.rng.sign()
  const yaw = me.target ? Math.atan2(-(me.target.at.x - me.at.x), -(me.target.at.z - me.at.z)) : me.yaw
  me.pose('clock', 5.4)
  me.legs.stand()
  const s = announce(
    me,
    {
      area: area.star(size(me) + 2, 0.9, 2),
      windup: 1.25,
      active: 4.4,
      spin: 82 * way,
      again: 0.9,
      answer: 'jump',
      look: 'beam',
      hit: { damage: 12, element: 'light', poise: 24, knockback: 5, launch: 3 },
    },
    // Starts beside the target rather than on it.
    yaw - way * 50 * DEG,
  )
  while (s.telegraph.phase === 'warning') yield
  while (s.telegraph.phase === 'live') yield
  return s.hits > 0
}

/** Two hands at once, turning against each other: a low one to jump and a tall one to run from. */
function* bothHands(me: Mind): Script {
  yield* toMiddle(me)
  const way = me.rng.sign()
  const yaw = me.target ? Math.atan2(-(me.target.at.x - me.at.x), -(me.target.at.z - me.at.z)) : me.yaw
  me.pose('clock', 7)
  me.legs.stand()
  const low = announce(
    me,
    {
      area: area.star(size(me) + 2, 0.9, 2),
      windup: 1.4,
      active: 5.6,
      spin: 74 * way,
      again: 0.9,
      answer: 'jump',
      look: 'beam',
      hit: { damage: 11, element: 'light', poise: 22, knockback: 5, launch: 3 },
    },
    yaw + 90 * DEG,
  )
  announce(
    me,
    {
      area: area.line(size(me) + 2, 2.2),
      windup: 1.4,
      active: 5.6,
      spin: -36 * way,
      again: 1.2,
      answer: 'move',
      height: 4,
      look: 'wall',
      hit: { damage: 17, element: 'void', poise: 34, knockback: 7 },
    },
    yaw + Math.PI * 0.75 * way,
  )
  while (low.telegraph.phase !== 'over') yield
  return low.hits > 0
}

/** Everything is drawn in, and then it isn't. */
function* collapse(me: Mind): Script {
  me.legs.stand()
  const seconds = 1.7 / me.haste
  me.pose('collapse', seconds)
  const s = announce(me, {
    area: area.circle(5.4),
    windup: 1.7,
    answer: 'dodge',
    look: 'gravity',
    quake: 14,
    hit: { damage: 21, element: 'void', poise: 50, knockback: 11, launch: 5 },
  })
  fightOf(me)?.pull(me.at, 3.6, seconds - 0.15, 16)
  while (s.telegraph.phase === 'warning') yield
  yield 0.2
  return s.hits > 0
}

/** The sun goes dark. Only stone will stop what comes next, and only once. */
function* eclipse(me: Mind): Script {
  yield* toMiddle(me)
  const f = fightOf(me)
  if (!f) return false
  me.legs.stand()
  me.pose('eclipse', 3.4 / me.haste)
  me.say('eclipse')
  const s = announce(me, {
    area: area.circle(size(me) + 3),
    windup: 3.3,
    answer: 'cover',
    height: 12,
    look: 'eclipse',
    quake: 6,
    hit: { damage: 40, element: 'light', poise: 70, knockback: 9, launch: 4 },
  })
  while (s.telegraph.phase === 'warning') yield
  // Whatever stood between it and someone is burned away.
  const standing = [...f.fixtures]
  const used = new Set<Entity>()
  for (const p of f.players()) {
    let best: Entity | null = null
    let near = 3.2
    for (const e of standing) {
      const at = me.game.world.get(e, Transform)?.position
      if (!at) continue
      const d = hypot(at.x - p.t.position.x, at.z - p.t.position.z)
      if (d < near) {
        near = d
        best = e
      }
    }
    if (best !== null) used.add(best)
  }
  if (used.size === 0 && standing.length > 0) used.add(me.rng.pick(standing))
  for (const e of used) f.fell(e)
  yield 0.6
  return s.hits > 0
}

/** Stone teeth rise around the arena. They're the only shade there is. */
function* raisePillars(me: Mind): Script {
  const f = fightOf(me)
  if (!f) return false
  me.legs.stand()
  me.pose('raise', 1.6)
  const start = me.rng.range(0, 360)
  const wanted = 5 - f.fixtures.size
  for (let i = 0; i < wanted; i++) {
    const at = f.spot(start + (i / wanted) * 360, 0.56)
    announce(
      me,
      {
        area: area.circle(1.7),
        windup: 0.9,
        look: 'rising',
        quake: 8,
        detached: true,
        hit: { damage: 10, element: 'earth', poise: 30, knockback: 6, launch: 6 },
      },
      0,
      at,
    )
    f.timeline.after(0.9 / me.haste, () =>
      f.raise({
        shape: { kind: 'cylinder', halfHeight: 2.4, radius: 1.05 },
        x: at.x,
        z: at.z,
        height: 4.8,
        seconds: 0.55,
        look: 'obelisk',
      }),
    )
    yield 0.14
  }
  yield 1.4
  return true
}

/** Six-pointed lines, turned a little further each time. There's always a gap to step into. */
function* zodiac(me: Mind): Script {
  yield* toMiddle(me)
  me.legs.stand()
  me.pose('zodiac', 4.4)
  let turn = me.rng.range(0, 60)
  for (let i = 0; i < 4; i++) {
    const s = announce(
      me,
      {
        area: area.star(size(me) + 2, 2.3, 6),
        windup: i === 0 ? 1.2 : 0.9,
        look: 'constellation',
        quake: 6,
        hit: { damage: 13, element: 'light', poise: 26, knockback: 5 },
      },
      turn * DEG,
    )
    while (s.telegraph.phase === 'warning') yield
    turn += 30
    yield 0.1
  }
  return true
}

/** It gathers everything it has left. Break its balance before it's done. */
function* supernova(me: Mind): Script {
  yield* toMiddle(me)
  me.legs.stand()
  me.say('supernova')
  const body = me.body
  if (body) body.poise = 120
  me.pose('supernova', 7)
  const s = announce(me, {
    area: area.circle(size(me) + 3),
    windup: 7,
    answer: 'interrupt',
    height: 20,
    look: 'supernova',
    quake: 20,
    hit: { damage: 62, element: 'light', poise: 100, knockback: 14, launch: 7 },
  })
  let next = me.now + 1.2
  while (s.telegraph.phase === 'warning') {
    // Waves to jump on the way in.
    if (me.now > next && s.telegraph.seconds - s.telegraph.time > 1.5) {
      next = me.now + 1.7
      announce(me, {
        area: area.ring(1, 2),
        windup: 0.55,
        active: 1.9,
        grow: 10,
        answer: 'jump',
        look: 'tide',
        hit: { damage: 9, element: 'light', poise: 16, knockback: 4 },
      })
    }
    yield
  }
  yield 1.4
  return true
}

const tide: StrikeDef = {
  area: area.ring(1.2, 2.3),
  windup: 0.85,
  active: 2.3,
  grow: 9.5,
  answer: 'jump',
  look: 'tide',
  hit: { damage: 10, element: 'lightning', poise: 20, knockback: 5, launch: 3 },
}
const star: StrikeDef = {
  area: area.circle(2.1),
  windup: 1,
  look: 'star',
  quake: 8,
  hit: { damage: 12, element: 'lightning', poise: 24, knockback: 6 },
}
const moon = (windup: number, turn: number): ReturnType<typeof step.strike> =>
  step.strike({
    anim: turn > 0 ? 'moon-left' : 'moon-right',
    area: area.cone(5, 150),
    turn,
    windup,
    lock: 0.18,
    answer: 'parry',
    look: 'moon',
    recover: 0.06,
    hit: { damage: 11, element: 'lightning', poise: 26, knockback: 5 },
  })

export const theOrrery = defineBoss({
  id: 'the-orrery',
  name: 'The Orrery',
  title: 'Clockwork of a Drowned Sky',
  about: 'A machine that casts. Jump the hands, outrun the stars, hide from the eclipse, and break its balance before the supernova.',
  look: 'orrery',
  hp: 6200,
  poise: 420,
  radius: 1.25,
  height: 3.9,
  weight: Number.POSITIVE_INFINITY,
  moves: 'human',
  speed: 1.1,
  style: presets.boss({ spacing: 7, pause: [0.35, 0.9], punish: 0.35 }),
  senses: { sight: 60, fov: 360 },
  attacks: [
    { id: 'minute-hand', range: [0, 24], cooldown: [11, 16], steps: [minuteHand], rest: 1.3 },
    {
      id: 'starfall',
      range: [2, 24],
      weight: 1.1,
      cooldown: [6, 9],
      steps: [step.barrage({ anim: 'conduct', pattern: 'chase', count: 7, every: 0.42, recover: 0.2, strike: { ...star, lead: 0.25 } })],
      rest: 0.9,
    },
    {
      id: 'tide',
      range: [0, 14],
      cooldown: [6, 10],
      steps: [
        step.strike({ ...tide, anim: 'tide', wait: false, recover: 0.45 }),
        step.strike({ ...tide, anim: 'tide', wait: false, windup: 0.5, recover: 0.45 }),
        step.strike({ ...tide, anim: 'tide', wait: false, windup: 0.5, recover: 0.7 }),
      ],
      rest: 1,
    },
    // They come back if you parry them, and they hit it hard.
    {
      id: 'comets',
      range: [5, 26],
      cooldown: [6, 9],
      steps: [
        step.shoot({
          anim: 'comets',
          windup: 0.9,
          speed: 13,
          count: 5,
          every: 0.3,
          spread: 70,
          homing: 62,
          radius: 0.32,
          seconds: 4,
          look: 'comet',
          from: 2.4,
          hit: { damage: 9, element: 'lightning', poise: 22, knockback: 4 },
        }),
      ],
      rest: 0.9,
    },
    { id: 'collapse', range: [0, 13], weight: 0.9, cooldown: [9, 14], steps: [collapse], rest: 1.5 },
    {
      id: 'moon',
      range: [0, 3.4],
      weight: 1.5,
      cooldown: 2,
      arc: 180,
      steps: [step.face(0.12), moon(0.75, 15), moon(0.5, -15), moon(0.72, 0)],
      rest: 1.1,
    },
    {
      id: 'raise-pillars',
      range: [0, 40],
      arc: 180,
      sight: false,
      cooldown: 9,
      when: (me) => (fightOf(me)?.fixtures.size ?? 9) < 2,
      steps: [raisePillars],
      rest: 0.4,
    },
    {
      id: 'eclipse',
      range: [0, 40],
      arc: 180,
      sight: false,
      cooldown: [17, 24],
      when: (me) => (fightOf(me)?.fixtures.size ?? 0) >= 2,
      steps: [eclipse],
      rest: 2.4,
    },
    { id: 'both-hands', range: [0, 40], arc: 180, sight: false, cooldown: [15, 21], steps: [bothHands], rest: 1.5 },
    { id: 'zodiac', range: [0, 40], arc: 180, sight: false, cooldown: [12, 17], steps: [zodiac], rest: 1.4 },
    { id: 'supernova', range: [0, 40], hidden: true, steps: [supernova], rest: 2.5 },
  ],
  arena: { radius: 21 },
  phases: [
    {
      id: 'clockwork',
      name: 'Clockwork',
      attacks: { 'minute-hand': 1, starfall: 1.1, tide: 1, comets: 1, collapse: 0.8, moon: 1.5 },
      music: 'boss',
    },
    {
      id: 'eclipse',
      name: 'Eclipse',
      when: { hp: 0.66 },
      attacks: { starfall: 0.8, tide: 0.7, comets: 0.9, collapse: 0.8, moon: 1.4, 'raise-pillars': 4, eclipse: 2.4, 'both-hands': 1.2 },
      haste: 1.05,
      enter: {
        seconds: 3.4,
        *run(me, f) {
          me.say('dark')
          yield* toMiddle(me)
          f.pull(me.at, -6, 0.7, 9)
          me.setCooldown('eclipse', 8)
          yield* raisePillars(me)
        },
      },
      music: 'boss-high',
    },
    {
      id: 'unwinding',
      name: 'Unwinding',
      when: { hp: 0.3 },
      attacks: {
        starfall: 1,
        tide: 0.8,
        comets: 0.7,
        collapse: 0.9,
        moon: 1.3,
        zodiac: 1.6,
        'both-hands': 1,
        'raise-pillars': 1.5,
        eclipse: 1.4,
      },
      haste: 1.14,
      enter: {
        seconds: 3,
        *run(me, f) {
          me.say('unwinding')
          me.pose('unwind', 3)
          f.pull(me.at, -6, 0.7, 9)
          f.shrinkTo(14.5, 2.6)
          for (const e of [...f.fixtures]) f.fell(e)
          yield 2.6
        },
      },
      music: 'boss-high',
    },
  ],
  break: { seconds: 5, grow: 1.15, next: 'collapse' },
  desperation: { hp: 0.13, attack: 'supernova' },
  enrage: { after: 480, haste: 1.2, damage: 1.5 },
  intro: {
    seconds: 5.5,
    *run(me) {
      me.pose('sleep', 1.2)
      yield 1.2
      me.pose('awaken', 3.2)
      yield 2.6
      me.say('awake')
    },
  },
  defeat: {
    seconds: 5.5,
    *run(me) {
      me.pose('fall-apart', 5.5)
      yield 5
    },
  },
  roam: 0,
  affinity: { light: 0.6, lightning: 0.6, void: 0.7, earth: 1.25 },
  loot: 'boss',
  xp: 900,
  level: 8,
  threat: 14,
  voice: 'orrery',
  death: 'crumble',
  barks: {
    awake: ['*The rings begin to turn.*'],
    dark: ['*Something passes in front of the sun.*'],
    eclipse: ['*The light goes out.*'],
    unwinding: ['*The clockwork comes loose.*'],
    supernova: ['*It draws in every star it has left.*'],
  },
  tags: ['boss', 'construct', 'magic'],
})
