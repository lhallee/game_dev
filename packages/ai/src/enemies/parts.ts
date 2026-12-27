import { hitSpec } from '@gf/combat'
import { clamp, type Entity, yawToDir } from '@gf/core'
import { requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import { wayOut } from '../attacks/area.ts'
import type { AttackDef } from '../attacks/def.ts'
import { perform } from '../attacks/perform.ts'
import type { Mind } from '../brain/mind.ts'
import type { Option, Script } from '../brain/script.ts'
import { radiusOf } from '../crowd.ts'
import type { Pace } from '../nav/legs.ts'

/**
 * Building blocks for behavior. Each function returns one option, and presets
 * are lists of them. Scores follow the scale in `Option`: 1 idle, 10 maneuver,
 * 30 attack, 60 seize a chance, 90 save yourself.
 */

const v = new Vector3()
const w = new Vector3()

// --- shared questions ---

/** In a fight, with someone to fight. */
export const fighting = (me: Mind) => me.mood === 'alert' && me.target !== null
/** Catching its breath between attacks. */
export const paused = (me: Mind) => me.recall('paused') === true

/** What it wants to do next. Decided ahead of time, so it moves with a purpose, and dropped if it takes too long. */
export function planFor(me: Mind): AttackDef | null {
  const p = me.plan
  if (p && me.usable(p.attack) && me.now - p.since < 3.5) return p.attack
  // A character that can't do what it planned tries something it can do from here.
  const near = p ? me.choose((a) => a !== p.attack && me.fits(a, 0.5)) : null
  const attack = near ?? me.choose()
  me.plan = attack ? { attack, since: me.now } : null
  return attack
}

/** Rest between attacks: shorter for aggressive characters, on harder settings, and when covering for a friend. */
export function rest(me: Mind) {
  const [lo, hi] = me.temper.pause
  const cover = me.squad?.recall<Entity>('cover')
  const hurry = cover !== undefined && cover !== me.entity ? 0.45 : 1
  const seconds = (me.rng.range(lo, hi) * hurry) / (me.haste * me.ai.difficulty.aggression)
  if (seconds > 0.05) me.note('paused', true, seconds)
}

// --- nothing going on ---

/** Potter about near home, stopping to look around. */
export const wander = (o: { pace?: Pace } = {}): Option => ({
  id: 'wander',
  score: 2,
  loose: true,
  when: (me) => me.mood === 'calm',
  *run(me) {
    const roam = me.spec.roam ?? 6
    for (;;) {
      me.legs.lookAt(null)
      if (roam > 0.5 && me.rng.chance(0.75)) {
        const a = me.rng.range(0, Math.PI * 2)
        const r = roam * Math.sqrt(me.rng.float())
        v.set(me.home.x + Math.cos(a) * r, me.home.y, me.home.z + Math.sin(a) * r)
        const spot = me.legs.ability.fly ? v.clone() : (me.ai.grid.nearest(v, me.legs.ability, 3)?.clone() ?? null)
        if (spot) yield* me.goTo(spot, { pace: o.pace ?? 'stroll', within: 0.6, seconds: 16 })
      }
      yield* lookAround(me, me.rng.int(1, 3))
    }
  },
})

/** Walk a route, over and over. Put the points in `me.note('route', [...])` or `spawn(..., { route })`. */
export const patrol = (o: { pace?: Pace; pause?: number } = {}): Option => ({
  id: 'patrol',
  score: 3,
  loose: true,
  when: (me) => me.mood === 'calm' && (me.recall<Vector3[]>('route')?.length ?? 0) > 1,
  *run(me) {
    let i = me.recall<number>('route-at') ?? 0
    for (;;) {
      const route = me.recall<Vector3[]>('route')
      if (!route) return
      me.legs.lookAt(null)
      yield* me.goTo(route[i % route.length], { pace: o.pace ?? 'walk', within: 0.8, seconds: 60 })
      i++
      me.note('route-at', i % route.length)
      yield* lookAround(me, 1, o.pause)
    }
  },
})

/** Run down fleeing prey: no circling, no waiting for a turn. Gives up when it's out of breath. */
export const runDown = (o: { damage?: number; seconds?: number } = {}): Option => ({
  id: 'run-down',
  score: 36,
  cooldown: [6, 12],
  when: (me) => preyOf(me) !== null,
  *run(me) {
    const end = me.now + (o.seconds ?? 17) * me.rng.range(0.85, 1.2)
    const goal = new Vector3()
    let ready = 0
    me.legs.lookAt(null)
    for (;;) {
      const p = preyOf(me)
      const b = p ? me.ai.crowd.get(p.entity) : undefined
      if (!p || !b) return true
      const d = me.gap(p)
      // Never gives up with it right there.
      if (me.now > end && d > 4) break
      // Once it has picked one, the others might as well not be there.
      me.note('quarry', p.entity, 3)
      if (d < 0.55) {
        const direction = v
          .set(b.t.position.x - me.at.x, 0, b.t.position.z - me.at.z)
          .normalize()
          .clone()
        const at = b.t.position.clone().setY(b.t.position.y + 0.5)
        me.pose('bite', 0.4)
        me.ai.combat?.strike(p.entity, hitSpec({ damage: o.damage ?? 16, poise: 30, knockback: 1, launch: 0, tags: ['attack:run-down'] }), {
          attacker: me.entity,
          at,
          direction,
        })
        yield 0.45
        continue
      }
      if (d < 3.2 && me.now > ready && p.visible) {
        // One last bound.
        ready = me.now + 1.4
        const x = b.t.position.x + p.velocity.x * 0.22 - me.at.x
        const z = b.t.position.z + p.velocity.z * 0.22 - me.at.z
        me.pose('pounce', 0.4)
        yield* me.glide(x, z, Math.hypot(x, z), 0.22)
        continue
      }
      // Head for where it will be, not where it is.
      me.legs.to(goal.copy(p.at).addScaledVector(p.velocity, Math.min(0.8, d / 14)), { pace: 'sprint', within: 0.2 })
      yield
    }
    me.legs.stand()
    me.pose('pant', 3)
    yield me.rng.range(1.5, 3)
    return false
  },
})
function preyOf(me: Mind) {
  const p = me.target
  if (!p || me.mood !== 'alert') return null
  const b = me.ai.crowd.get(p.entity)
  return b?.body && me.spec.hunts?.includes(b.body.team) ? p : null
}

/** Eat what it caught. The others share. */
export const feed = (): Option => ({
  id: 'feed',
  score: 9,
  loose: true,
  when: (me) => me.mood !== 'alert' && me.recall('meal') !== undefined,
  *run(me) {
    const meal = me.recall<Vector3>('meal')
    if (!meal) return
    me.legs.lookAt(null)
    yield* me.goTo(meal, { pace: 'walk', within: radiusOf(me.being) + 0.7, seconds: 12 })
    try {
      const end = me.now + me.rng.range(10, 18)
      while (me.now < end) {
        yield* me.face(meal, 0.3)
        me.pose('eat', 3)
        yield me.rng.range(2, 4)
      }
      me.note('fed', true, me.rng.range(150, 300))
    } finally {
      me.forget('meal')
      me.pose(null)
    }
  },
})

/** Stand at its post, watching. */
export const standGuard = (): Option => ({
  id: 'stand-guard',
  score: 3,
  loose: true,
  when: (me) => me.mood === 'calm',
  *run(me) {
    if (me.gap(me.home) > 1) yield* me.goTo(me.home, { pace: 'walk', within: 0.5 })
    for (;;) {
      const yaw = me.homeYaw + me.rng.range(-0.6, 0.6)
      yield* me.face(v.copy(me.at).addScaledVector(yawToDir(yaw, w), 5).clone(), me.rng.range(2, 5))
    }
  },
})

export function* lookAround(me: Mind, times: number, seconds = 1.6): Script {
  me.legs.stand()
  const base = me.yaw
  for (let i = 0; i < times; i++) {
    const yaw = base + me.rng.range(-1.2, 1.2)
    yield* me.face(new Vector3().copy(me.at).addScaledVector(yawToDir(yaw, w), 5), seconds * me.rng.range(0.6, 1.4))
  }
  me.legs.lookAt(null)
  return true
}

/** Walk back after a chase or a search. */
export const goHome = (): Option => ({
  id: 'go-home',
  score: 8,
  loose: true,
  when: (me) => me.mood === 'calm' && me.gap(me.home) > (me.spec.roam ?? 6) + 3,
  *run(me) {
    me.legs.lookAt(null)
    yield* me.goTo(me.home, { pace: 'walk', within: 1, seconds: 60 })
  },
})

/** Give up a chase that has gone too far from home. */
export const leash = (): Option => ({
  id: 'leash',
  score: 86,
  urgency: 1,
  when: (me) =>
    me.mood !== 'calm' &&
    me.spec.leash !== undefined &&
    me.gap(me.home) > me.spec.leash &&
    (me.target === null || me.gap(me.target) > 3) &&
    me.doing !== 'run-down',
  *run(me) {
    me.say('gave-up')
    me.ai.perception.reset(me)
    me.legs.lookAt(null)
    yield* me.goTo(me.home, { pace: 'run', within: 2, seconds: 40 })
  },
})

// --- something's wrong ---

/** Go and see what that was. In a group, one goes while the others watch. */
export const investigate = (): Option => ({
  id: 'investigate',
  score: 20,
  loose: true,
  when: (me) => me.mood === 'suspicious' && me.aware.lead !== null,
  *run(me) {
    const lead = me.aware.lead
    if (!lead) return
    me.say(lead.kind === 'glimpse' ? 'who-goes-there' : lead.kind === 'fallen' ? 'fallen-friend' : 'what-was-that')
    yield* me.face(lead.at, me.rng.range(0.5, 1))
    const taken = me.squad?.recall<Entity>('checking')
    if (taken !== undefined && taken !== me.entity) {
      yield* me.face(lead.at, me.rng.range(3, 5))
    } else {
      me.squad?.note('checking', me.entity, 8)
      yield* me.goTo(() => me.aware.lead?.at ?? null, { pace: 'walk', within: 1.4, seconds: 14 })
      yield* lookAround(me, 3, 1)
    }
    me.aware.lead = null
    me.say('must-be-nothing')
  },
})

/** Look for someone who got away: first where they were last seen, then where they were headed, then all around. */
export const search = (): Option => ({
  id: 'search',
  score: 22,
  loose: true,
  when: (me) => me.mood === 'searching' && me.target !== null,
  *run(me) {
    const p = me.target
    if (!p) return
    me.say('lost')
    me.legs.lookAt(null)
    const from = p.at.clone()
    const going = Math.hypot(p.velocity.x, p.velocity.z) > 0.5 ? Math.atan2(p.velocity.z, p.velocity.x) : me.rng.range(0, Math.PI * 2)
    yield* me.goTo(from, { pace: 'run', within: 1.2, seconds: 8 })
    yield* lookAround(me, 1, 0.7)
    // Everyone in a squad takes a different direction.
    const mine = me.squad ? me.squad.members.indexOf(me) : 0
    for (let i = 0; ; i++) {
      const a = going + (i === 0 ? 0 : (i + mine) * 2.4) + me.rng.range(-0.4, 0.4)
      const r = 5 + i * 1.8
      v.set(from.x + Math.cos(a) * r, from.y, from.z + Math.sin(a) * r)
      const spot = me.ai.grid.nearest(v, me.legs.ability, 4)
      if (spot) yield* me.goTo(spot.clone(), { pace: i < 2 ? 'run' : 'walk', within: 1, seconds: 7 })
      else yield 0.3
      yield* lookAround(me, 1, 0.8)
    }
  },
})

/** The moment of recognition: stop, face them, shout. It gives the player a beat to realize they've been seen. */
export const notice = (o: { seconds?: number; call?: boolean } = {}): Option => ({
  id: 'notice',
  score: 70,
  urgency: 1,
  when: (me) => me.mood === 'alert' && me.aware.moodTime < 1.2 && me.since('noticed') > 15 && me.target !== null,
  *run(me) {
    me.note('noticed')
    const p = me.target
    if (!p) return
    me.say('spotted', p.entity)
    me.pose('notice', o.seconds ?? 0.45)
    yield* me.face(p.entity, (o.seconds ?? 0.45) * me.ai.difficulty.reaction)
    if (o.call !== false && !me.aware.called) me.ai.perception.call(me)
  },
})

// --- moving in a fight ---

/** Get to where the planned attack works. */
export const approach = (o: { pace?: Pace } = {}): Option => ({
  id: 'approach',
  score: 14,
  loose: true,
  when: (me) => {
    if (!fighting(me) || paused(me)) return false
    const a = planFor(me)
    return a !== null && me.ai.turnOpen(me, a)
  },
  *run(me) {
    for (;;) {
      const p = me.target
      const a = planFor(me)
      if (!p || !a) return
      const d = me.gap(p)
      const [lo, hi] = a.range
      const reach = radiusOf(me.being) + 0.4
      if (d > hi * 0.92 || !p.visible) {
        // Run while it's far, and turn to face them for the last few steps.
        me.legs.lookAt(d < Math.max(3.5, hi + 1) ? p.entity : null)
        me.legs.to(p.at, { pace: o.pace ?? (d > hi + 7 ? 'sprint' : 'run'), within: p.visible ? reach + Math.max(0.1, hi * 0.6) : 1 })
      } else if (d < lo) {
        me.legs.lookAt(p.entity)
        me.legs.away(p.at, 'run')
      } else {
        me.legs.stand()
        me.legs.lookAt(p.entity)
      }
      if (me.legs.failed) {
        // Can't reach them from here. Wait where they can be seen rather than pushing against a wall.
        me.note('unreachable', true, 2)
        me.legs.stand()
        me.legs.lookAt(p.entity)
        yield 0.8
        me.legs.failed = false
      }
      yield
    }
  },
})

/** Wait for its turn: keep its place around the target, watch, and now and then step in as if to strike. */
export const circle = (o: { pace?: Pace; feint?: number } = {}): Option => ({
  id: 'circle',
  score: 10,
  loose: true,
  when: fighting,
  *run(me) {
    try {
      yield* orbit(me, o)
    } finally {
      me.ai.combat?.guard(me.entity, false)
    }
  },
})
function* orbit(me: Mind, o: { pace?: Pace; feint?: number }): Script {
  let side: 1 | -1 = me.rng.sign() as 1 | -1
  let next = me.now + me.rng.range(1.2, 3)
  // Someone who can block keeps the guard up now and then while within reach.
  const wary = me.temper.block > 0.25
  let guarding = false
  let switchAt = 0
  for (;;) {
    const p = me.target
    if (!p) return
    const d = me.gap(p)
    if (wary && me.now > switchAt) {
      guarding = !guarding && d < 4 && me.rng.chance(me.skill(me.temper.block) + 0.25)
      switchAt = me.now + (guarding ? me.rng.range(0.7, 1.6) : me.rng.range(0.4, 1))
      me.ai.combat?.guard(me.entity, guarding)
    }
    // A blocked blow is an invitation.
    if (guarding && me.since('blocked') < 0.1 && me.rng.chance(0.2)) me.forget('paused')
    const keep = me.temper.spacing
    if (d > keep + 6 || !p.visible) {
      me.legs.lookAt(null)
      me.legs.to(p.at, { pace: 'run', within: keep })
      yield
      continue
    }
    me.legs.lookAt(p.entity)
    const crowd = me.squad !== null && me.squad.living > 1
    const place = crowd ? me.squad?.placeFor(me, w) : null
    if (place && Math.hypot(place.x - me.at.x, place.z - me.at.z) > 1.1) {
      me.legs.to(place, { pace: Math.hypot(place.x - me.at.x, place.z - me.at.z) > 4 ? 'run' : (o.pace ?? 'walk'), within: 0.6 })
    } else {
      me.legs.circle(p.at, keep + radiusOf(me.being) + 0.4, side, crowd ? 'stroll' : (o.pace ?? 'walk'))
      side = me.legs.turningSide
    }
    if (me.now > next) {
      next = me.now + me.rng.range(1.4, 3.4)
      if (me.rng.chance(o.feint ?? 0.25) && d < keep + 2 && d > 2.2) {
        // Step in, then think better of it.
        me.pose('feint', 0.4)
        me.legs.to(p.at, { pace: 'run', within: Math.max(1.2, d - 1.6) })
        yield 0.3
        me.legs.away(p.at, 'run')
        yield 0.25
      } else if (me.rng.chance(0.5)) side = side === 1 ? -1 : 1
    }
    yield
  }
}

/** Carry out the plan. */
export const attack = (): Option => ({
  id: 'attack',
  score: 30,
  when: (me) => {
    if (!fighting(me) || paused(me) || !me.free) return false
    const a = planFor(me)
    return a !== null && me.fits(a) && me.ai.turnOpen(me, a)
  },
  *run(me) {
    const a = me.plan?.attack
    me.plan = null
    if (!a || !me.ai.turnOpen(me, a)) return false
    try {
      yield* perform(me, a)
    } finally {
      me.ai.release(me)
      rest(me)
    }
  },
})

/** Jump on a mistake: a missed swing, a potion, a long spell, a broken guard. */
export const punish = (o: { within?: number; accept?: (a: AttackDef) => boolean } = {}): Option => ({
  id: 'punish',
  score: 55,
  cooldown: [1.5, 3],
  when: (me) => {
    if (!fighting(me) || !me.free || !me.target) return false
    const open = me.ai.openingOf(me.target.entity, me.now - me.reflex)
    if (!open || me.gap(me.target) > (o.within ?? 6)) return false
    // One chance per opening.
    if (me.recall<number>('judged') !== open.id) {
      me.note('judged', open.id)
      me.note('sees-opening', me.rng.chance(me.skill(me.temper.punish)), 2)
    }
    return me.recall('sees-opening') === true
  },
  *run(me) {
    me.forget('sees-opening')
    const p = me.target
    if (!p) return false
    const pick = me.choose((a) => (o.accept ? o.accept(a) : a.range[0] < 2 && me.gap(p) < a.range[1] + 4))
    if (!pick || !me.ai.turnOpen(me, pick)) return false
    me.say('punish', p.entity)
    try {
      if (!me.fits(pick) && !(yield* me.closeTo(pick.range[1] * 0.85, { pace: 'sprint', seconds: 0.9 }))) return false
      yield* perform(me, pick)
    } finally {
      me.ai.release(me)
      rest(me)
    }
  },
})

// --- defending ---

/** Where this attack falls in the character's repertoire: one roll decides between parry, block, dodge, and taking it. */
function answerTo(me: Mind): 'parry' | 'block' | 'dodge' | null {
  const t = me.incoming()
  if (!t || !me.free) return null
  const { parry, block, dodge } = me.temper
  // Pressure makes anyone sloppier: each defense in a row is less likely than the last.
  const tired = 1 / (1 + (me.recall<number>('defended') ?? 0) * 0.35)
  const p = me.skill(parry) * tired
  const b = me.skill(block) * tired
  const d = me.skill(dodge) * tired
  if (t.kind === 'melee') {
    if (t.roll < p) return 'parry'
    if (t.roll < p + b) return 'block'
    if (t.roll < p + b + d) return 'dodge'
    return null
  }
  if (t.roll < d) return 'dodge'
  return t.roll < d + b && t.kind === 'ranged' ? 'block' : null
}
const defended = (me: Mind) => me.note('defended', (me.recall<number>('defended') ?? 0) + 1, 3)

export const block = (o: { counter?: number } = {}): Option => ({
  id: 'block',
  score: 62,
  urgency: 1,
  when: (me) => answerTo(me) === 'block',
  *run(me) {
    const t = me.threat
    if (!t) return false
    me.legs.stand()
    me.legs.lookAt(t.from)
    defended(me)
    yield* me.guard(Math.max(0.35, t.lands - me.now + me.rng.range(0.25, 0.6)))
    // Answer a blocked combo now and then instead of turtling.
    if (me.rng.chance(o.counter ?? 0.35)) me.forget('paused')
  },
})

/** Raise the guard at the last moment and turn the blow back. */
export const parry = (): Option => ({
  id: 'parry',
  score: 64,
  urgency: 1,
  when: (me) => answerTo(me) === 'parry',
  *run(me) {
    const t = me.threat
    if (!t) return false
    me.legs.stand()
    me.legs.lookAt(t.from)
    defended(me)
    const wait = t.lands - me.now - 0.07
    if (wait > 0) yield wait
    yield* me.guard(0.32)
    me.forget('paused')
  },
})

export const dodge = (): Option => ({
  id: 'dodge',
  score: 63,
  urgency: 1,
  cooldown: [0.4, 0.9],
  when: (me) => answerTo(me) === 'dodge',
  *run(me) {
    const t = me.threat
    const from = t && me.ai.crowd.get(t.from)?.t.position
    if (!t || !from) return false
    defended(me)
    me.legs.lookAt(t.from)
    const x = from.x - me.at.x
    const z = from.z - me.at.z
    const d = Math.hypot(x, z) || 1
    // Backward out of reach, or sideways past the blade.
    const side = me.rng.sign()
    const back = t.kind === 'melee' ? me.rng.range(0.4, 1) : 0
    let gx = -(x / d) * back + (-z / d) * side
    let gz = -(z / d) * back + (x / d) * side
    if (!safeStep(me, gx, gz, 2.5)) {
      gx = -(x / d) * back - (-z / d) * side
      gz = -(z / d) * back - (x / d) * side
      if (!safeStep(me, gx, gz, 2.5)) return false
    }
    const wait = t.lands - me.now - 0.16
    if (wait > 0) yield Math.min(wait, 0.35)
    yield* me.dodge(gx, gz)
  },
})

function safeStep(me: Mind, x: number, z: number, meters: number): boolean {
  const len = Math.hypot(x, z) || 1
  for (let d = 0.8; d <= meters; d += 0.8) {
    const px = me.at.x + (x / len) * d
    const pz = me.at.z + (z / len) * d
    if (!me.ai.inBounds(me, px, pz) || !me.ai.grid.stands(px, pz, me.at.y, me.legs.ability, 1, 1)) return false
  }
  return true
}

/**
 * Nobody stands there and takes it forever. After enough hits in a row
 * (`temper.patience`) it shrugs off the next one and gets out: with a dodge, a
 * raised guard, or an attack that makes room.
 */
export const breakAway = (o: { how?: 'dodge' | 'guard'; attack?: string; every?: number } = {}): Option => ({
  id: 'break-away',
  score: 84,
  urgency: 2,
  cooldown: o.every ?? 3,
  // Someone who can't be interrupted has no reason to drop an attack for this.
  when: (me) => me.recall('fed-up') === true && me.free && !(me.steady && me.attacking),
  *run(me) {
    me.forget('fed-up')
    const from = me.body?.lastAttacker
    const p = from === null || from === undefined ? me.target?.at : me.ai.crowd.get(from)?.t.position
    if (!p) return
    me.legs.lookAt(p.clone())
    if (o.attack) return yield* me.attack(o.attack)
    if (o.how === 'guard') {
      yield* me.guard(me.rng.range(0.7, 1.1))
      me.forget('paused')
      return
    }
    const x = me.at.x - p.x
    const z = me.at.z - p.z
    const d = Math.hypot(x, z) || 1
    const side = me.rng.range(-0.7, 0.7)
    const ways = [side, -side, 1.6, -1.6]
    for (const k of ways) {
      const gx = x / d + (-z / d) * k
      const gz = z / d + (x / d) * k
      if (!safeStep(me, gx, gz, 2.5)) continue
      yield* me.dodge(gx, gz)
      return
    }
  },
})

/** Get out of marked areas. For companions, and for enemies clever enough to respect the player's magic. */
export const leaveDanger = (o: { within?: number } = {}): Option => ({
  id: 'leave-danger',
  score: 66,
  urgency: 1,
  when: (me) => {
    const t = me.ai.strikes.threatTo(me.being, me.at.x, me.at.z, o.within ?? 2.5)
    if (!t || !me.free) return false
    // It takes a moment to realize.
    const s = t.strike.telegraph
    return s.phase === 'live' || s.time > me.reflex
  },
  *run(me) {
    for (let i = 0; i < 90; i++) {
      const t = me.ai.strikes.threatTo(me.being, me.at.x, me.at.z, o.within ?? 2.5)
      if (!t) break
      const s = t.strike.telegraph
      const deep = wayOut(s.area, s.at, s.yaw, me.at.x, me.at.z, v)
      if (s.answer === 'jump' && t.seconds < 0.16) {
        requestMove(me.motor, 'jump')
        yield 0.3
        continue
      }
      if (s.answer === 'dodge' && t.seconds < 0.18 && deep > 1) {
        yield* me.dodge(v.x || 1, v.z)
        continue
      }
      me.legs.lookAt(null)
      if (deep <= 0) break
      me.legs.drift(v.x, v.z, 'sprint')
      yield
    }
    me.legs.stand()
  },
})

// --- keeping a distance ---

/** Ranged fighters back away from anyone who gets close, and turn to fight when they can't. */
export const keepAway = (o: { closer?: number; pace?: Pace } = {}): Option => ({
  id: 'keep-away',
  score: 24,
  loose: true,
  when: (me) => fighting(me) && me.target !== null && me.gap(me.target) < (o.closer ?? 5) && me.recall('cornered') !== true,
  *run(me) {
    const start = me.now
    let last = me.gap(me.target as NonNullable<typeof me.target>)
    for (;;) {
      const p = me.target
      if (!p) return
      const d = me.gap(p)
      if (d > (o.closer ?? 5) * 1.6) return
      me.legs.lookAt(d < 3 ? null : p.entity)
      me.legs.away(p.at, o.pace ?? 'run')
      if (me.now - start > 1.2) {
        // Running isn't working, so stand and fight for a while.
        if (d < last + 0.5) {
          me.note('cornered', true, 4)
          return
        }
        last = d
      }
      yield
    }
  },
})

/** Ranged fighters look for a spot at the right distance with a clear view. */
export const reposition = (o: { distance?: number } = {}): Option => ({
  id: 'reposition',
  score: 12,
  loose: true,
  when: fighting,
  *run(me) {
    for (;;) {
      const p = me.target
      if (!p) return
      const want = o.distance ?? me.temper.spacing
      const d = me.gap(p)
      me.legs.lookAt(p.visible ? p.entity : null)
      if (!p.visible || d > want * 1.35) {
        me.legs.to(p.at, { pace: 'run', within: Math.min(want, 4) })
        yield
        continue
      }
      const place = me.squad && me.squad.living > 1 ? me.squad.placeFor(me, w, want) : null
      if (place && Math.hypot(place.x - me.at.x, place.z - me.at.z) > 2) me.legs.to(place, { pace: 'run', within: 1 })
      else if (Math.abs(d - want) > want * 0.3) d > want ? me.legs.to(p.at, { pace: 'walk', within: want }) : me.legs.away(p.at, 'walk')
      else {
        // Shift sideways every so often. A still archer is an easy target.
        me.legs.circle(p.at, want, me.rng.chance(0.02) ? (-me.legs.turningSide as 1 | -1) : me.legs.turningSide, 'stroll')
      }
      yield
    }
  },
})

// --- losing heart ---

/** Fall back behind its friends when badly hurt, asking them to keep the target busy. */
export const fallBack = (o: { below?: number; seconds?: number } = {}): Option => ({
  id: 'fall-back',
  score: 45,
  cooldown: [12, 18],
  when: (me) => fighting(me) && me.free && me.health < (o.below ?? 0.35) && me.temper.courage < 1 && (me.squad?.living ?? 1) > 1,
  *run(me) {
    me.squad?.coverFor(me, 4)
    yield* me.backOff(9, { pace: 'run', seconds: o.seconds ?? 2.5 })
    if (me.target) yield* me.face(me.target.entity, 0.8)
  },
})

/** Run for its life once its nerve breaks. It may come back if things calm down. */
export const flee = (o: { nerve?: number; seconds?: number } = {}): Option => ({
  id: 'flee',
  score: 82,
  urgency: 1,
  cooldown: [6, 10],
  when: (me) => fighting(me) && me.nerve < (o.nerve ?? 0.2),
  *run(me) {
    me.say('flee')
    me.legs.lookAt(null)
    const end = me.now + (o.seconds ?? 7)
    while (me.now < end && me.target) {
      me.legs.away(me.target.at, 'sprint')
      yield
    }
    me.legs.stand()
    if (me.target && me.gap(me.target) > 25) me.ai.perception.reset(me)
  },
})

/** A leader's rallying cry: lifts everyone's spirits and calls in anyone nearby. */
export const rally = (o: { line?: string; every?: number } = {}): Option => ({
  id: 'rally',
  score: 42,
  cooldown: o.every ?? 22,
  when: (me) => {
    const { squad } = me
    if (!fighting(me) || !me.free || !squad || squad.living < 2 || squad.recall('rallied')) return false
    // The leader's job, or anyone's once there isn't one.
    if (me.role !== 'leader' && squad.leader) return false
    return me.gap(me.target as NonNullable<typeof me.target>) > 3 && (squad.morale < 0.75 || me.since('rallied') > 40)
  },
  *run(me) {
    me.note('rallied')
    me.squad?.note('rallied', true, 12)
    me.pose('rally', 1.1)
    me.say(o.line ?? 'rally')
    if (me.target) yield* me.face(me.target.entity, 0.55)
    me.squad?.rally()
    me.ai.perception.call(me)
    yield 0.55
  },
})

/** Stand somewhere between the target and whoever it protects. */
export const shield = (o: { radius?: number } = {}): Option => ({
  id: 'shield',
  score: 13,
  loose: true,
  when: (me) => fighting(me) && wardOf(me) !== null,
  *run(me) {
    const { combat } = me.ai
    try {
      for (;;) {
        const p = me.target
        const ward = wardOf(me)
        if (!p || !ward) return
        const x = p.at.x - ward.x
        const z = p.at.z - ward.z
        const d = Math.hypot(x, z) || 1
        const r = Math.min(o.radius ?? 2.4, d * 0.5)
        me.legs.lookAt(p.entity)
        me.legs.to(v.set(ward.x + (x / d) * r, ward.y, ward.z + (z / d) * r), { pace: d < 7 ? 'run' : 'walk', within: 0.5 })
        combat?.guard(me.entity, me.gap(p) < 5 && me.free)
        yield
      }
    } finally {
      combat?.guard(me.entity, false)
    }
  },
})
/** Who or what this character protects: a noted entity or place, its leader, or a ranged friend. */
function wardOf(me: Mind): Vector3 | null {
  const e = me.recall<Entity>('protects')
  if (e !== undefined) return me.ai.crowd.get(e)?.t.position ?? null
  const place = me.recall<Vector3>('guards')
  if (place) return place
  const friend = me.squad?.members.find((m) => m !== me && !m.dead && (m.role === 'leader' || m.role === 'ranged' || m.role === 'support'))
  return friend?.at ?? null
}

/** Keep a guard up while moving in, for anyone with a shield. */
export const advanceGuarded = (o: { pace?: Pace } = {}): Option => ({
  id: 'advance-guarded',
  score: 16,
  loose: true,
  when: (me) => fighting(me) && me.free && me.gap(me.target as NonNullable<typeof me.target>) < 8,
  *run(me) {
    const { combat } = me.ai
    try {
      combat?.guard(me.entity, true)
      for (;;) {
        const p = me.target
        if (!p) return
        me.legs.lookAt(p.entity)
        const place = me.squad && me.squad.living > 1 ? me.squad.placeFor(me, w, 2.2) : null
        me.legs.to(place ?? p.at, { pace: o.pace ?? 'walk', within: place ? 0.5 : radiusOf(me.being) + 1.9 })
        const c = me.body
        // An arm that's about to give way comes down on its own terms.
        if (c && c.guardStrength < 0.25) {
          combat?.guard(me.entity, false)
          yield 1.2
          combat?.guard(me.entity, true)
        }
        yield
      }
    } finally {
      combat?.guard(me.entity, false)
    }
  },
})

// --- hiding ---

/** Lie in wait until someone comes close, or walks past and shows their back. */
export const ambush = (o: { within?: number; seconds?: number } = {}): Option => ({
  id: 'ambush',
  score: 74,
  urgency: 1,
  when: (me) => fighting(me) && me.recall('sprung') !== true && me.gap(me.target as NonNullable<typeof me.target>) > 2.5,
  *run(me) {
    const within = o.within ?? 5.5
    me.pose('hide', 60)
    me.legs.stand()
    const start = me.now
    let nearest = Number.POSITIVE_INFINITY
    try {
      while (me.target) {
        const d = me.gap(me.target)
        if (d < within * 0.45) break
        // They came close and are leaving again: now or never.
        if (nearest < within && d > nearest + 1) break
        nearest = Math.min(nearest, d)
        if (me.now - start > (o.seconds ?? 25) || me.since('hurt') < 0.2 || d > 30) break
        yield
      }
    } finally {
      me.note('sprung')
      me.pose(null)
    }
    me.forget('paused')
  },
})
/** Before anything has noticed it, an ambusher hides near home. */
export const lurk = (): Option => ({
  id: 'lurk',
  score: 4,
  loose: true,
  when: (me) => me.mood === 'calm',
  *run(me) {
    if (me.gap(me.home) > 1.2) yield* me.goTo(me.home, { pace: 'walk', within: 0.6 })
    me.pose('hide')
    me.forget('sprung')
    for (;;) yield 2
  },
})

/** Dive underground, travel unseen, and come up beneath the target. */
export const burrow = (o: { every?: number; speed?: number; attack?: string } = {}): Option => ({
  id: 'burrow',
  score: 34,
  cooldown: [o.every ?? 6, (o.every ?? 6) + 4],
  when: (me) =>
    fighting(me) &&
    me.free &&
    me.body !== undefined &&
    me.gap(me.target as NonNullable<typeof me.target>) > 3 &&
    me.target?.visible === true,
  *run(me) {
    const body = me.body
    const p = me.target
    if (!body || !p) return false
    me.legs.stand()
    me.pose('burrow', 0.7)
    yield 0.7
    try {
      body.protected = true
      me.note('burrowed', true)
      me.pose('underground')
      const end = me.now + me.rng.range(1.6, 3)
      while (me.now < end && me.target) {
        me.legs.lookAt(null)
        me.legs.to(me.target.at, { pace: o.speed ?? 'sprint', within: 0.4 })
        yield
      }
    } finally {
      body.protected = false
      me.forget('burrowed')
      me.pose(null)
    }
    // Comes up right where the ground was bulging.
    me.legs.stand()
    if (o.attack) return yield* me.attack(o.attack)
  },
})

/** Heal or strengthen a friend who needs it. */
export const tend = (o: { amount?: number; range?: number; every?: number; below?: number } = {}): Option => ({
  id: 'tend',
  score: 38,
  cooldown: o.every ?? 7,
  when: (me) => fighting(me) && me.free && woundedFriend(me, o.below ?? 0.65, o.range ?? 14) !== null,
  *run(me) {
    const friend = woundedFriend(me, o.below ?? 0.65, o.range ?? 14)
    if (!friend?.body) return false
    me.legs.stand()
    me.pose('tend', 1.4)
    me.say('hold-on', friend.entity)
    me.ai.open(me.entity, 'cast', 1.4)
    yield* me.face(friend.entity, 1.4)
    me.ai.combat?.heal(friend.entity, friend.body.maxHp * (o.amount ?? 0.25), me.entity)
  },
})
const woundedFriend = (me: Mind, below: number, range: number): Mind | null => {
  let worst: Mind | null = null
  let health = below
  for (const m of me.squad?.members ?? []) {
    if (m === me || m.dead || m.health >= health || m.gap(me.at) > range) continue
    health = m.health
    worst = m
  }
  return worst
}

/** Never stand around: if nothing else applies in a fight, close in and look threatening. */
export const press = (): Option => ({
  id: 'press',
  score: 6,
  loose: true,
  when: fighting,
  *run(me) {
    for (;;) {
      const p = me.target
      if (!p) return
      me.legs.lookAt(p.visible ? p.entity : null)
      me.legs.to(p.at, { pace: 'walk', within: clamp(me.temper.spacing * 0.7, 1.5, 6) })
      yield
    }
  },
})

/** Swing wide and come at the target's back. */
export const flank = (): Option => ({
  id: 'flank',
  score: (me) => (me.role === 'flanker' ? 13 : 9),
  loose: true,
  when: (me) =>
    fighting(me) && me.squad !== null && me.squad.living > 1 && me.target !== null && behindness(me) < 0.4 && me.gap(me.target) < 16,
  *run(me) {
    for (;;) {
      const p = me.target
      if (!p || behindness(me) > 0.7) return
      const place = me.squad?.placeFor(me, w, Math.max(3.5, me.temper.spacing))
      if (!place) return
      me.legs.lookAt(me.gap(p) < 6 ? p.entity : null)
      me.legs.to(place, { pace: 'run', within: 0.7 })
      if (me.legs.arrived) return
      yield
    }
  },
})
/** 0 in front of the target, 1 directly behind it. */
export function behindness(me: Mind): number {
  const p = me.target
  const b = p ? me.ai.crowd.get(p.entity) : undefined
  if (!p || !b?.motor) return 0
  yawToDir(b.motor.yaw, v)
  const x = me.at.x - p.at.x
  const z = me.at.z - p.at.z
  const d = Math.hypot(x, z) || 1
  return clamp(0.5 - ((v.x * x + v.z * z) / d) * 0.5, 0, 1)
}

/** Circle overhead, then dive. For anything with wings. */
export const soar = (o: { height?: number; radius?: number } = {}): Option => ({
  id: 'soar',
  score: 11,
  loose: true,
  when: fighting,
  *run(me) {
    let side: 1 | -1 = me.rng.sign() as 1 | -1
    try {
      me.legs.altitude = o.height ?? 5
      for (;;) {
        const p = me.target
        if (!p) return
        me.legs.lookAt(p.entity)
        me.legs.circle(p.at, (o.radius ?? 7) + radiusOf(me.being), side, 'run')
        side = me.legs.turningSide
        if (me.rng.chance(0.004)) side = side === 1 ? -1 : 1
        yield
      }
    } finally {
      me.legs.altitude = o.height ?? 5
    }
  },
})
