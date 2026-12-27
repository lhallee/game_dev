import { angleDelta, clamp, damp, type Entity, yawOf } from '@gf/core'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import { type Behavior, mix, type Option } from '../brain/script.ts'
import { type Being, radiusOf } from '../crowd.ts'
import { fighting, leaveDanger } from '../enemies/parts.ts'
import { flat, makeWay } from './manners.ts'

export interface CompanionOptions {
  /** Meters it keeps from its leader while they walk. Default 2.4. */
  distance?: number
  /** 'help' fights whatever threatens the two of them. 'hide' stays behind the leader and out of trouble. Default 'help'. */
  stance?: 'help' | 'hide'
  /** Multiplies the damage it deals. The default of 0.5 makes it useful without winning fights for the player. */
  power?: number
  /** Movement profile. Default: 'hero' for anyone who moves like a person, so it can follow wherever the player goes. */
  moves?: string
  /** What happens at the end of its health: it kneels until it recovers or its leader helps it up, or it dies. Default 'kneel'. */
  falls?: 'kneel' | 'die'
}

export type Order = { do: 'follow' } | { do: 'stay'; at: Vector3 } | { do: 'attack'; target: Entity }

/** Someone who travels with a player, or with anyone else. */
export interface Companion {
  readonly me: Mind
  readonly leader: Entity
  readonly o: Required<CompanionOptions>
  order: Order
  /** Which side it prefers, so that several don't crowd each other. */
  place: number
  /** The way the leader has been going, smoothed, so turning on the spot doesn't send everyone running. */
  heading: number
  /** On its knees until then. */
  down: number
  /** Enemies it could have finished, and since when. The last blow belongs to the player, but not forever. */
  readonly spared: Map<Entity, number>
}

/** Meters at which it hurries, and at which it gives up walking and reappears nearby. */
const HURRY = 6
const LOST = 38
/** Never behind the leader, where the camera is, and never in front, where they're going. */
const PLACES = [1.95, -1.95, 1.35, -1.35, 2.35, -2.35]

const v = new Vector3()

export const leaderOf = (c: Companion): Being | undefined => c.me.ai.crowd.get(c.leader)
const apart = (c: Companion) => {
  const l = leaderOf(c)
  return l ? flat(c.me.at, l.t.position) : 0
}

/** Where it would like to be right now. */
export function placeBeside(c: Companion, out: Vector3): Vector3 {
  const l = leaderOf(c)
  if (!l) return out.copy(c.me.at)
  const p = l.t.position
  const yaw = c.heading + PLACES[c.place % PLACES.length]
  const d = c.o.distance + radiusOf(l) + radiusOf(c.me.being) + Math.floor(c.place / PLACES.length) * 1.4
  out.set(p.x - Math.sin(yaw) * d, p.y, p.z - Math.cos(yaw) * d)
  return c.me.ai.grid.nearest(out, c.me.legs.ability, 2.5, out) ?? out
}

/** @internal Every step: keep the heading and get back up. */
export function tendCompanion(c: Companion, dt: number) {
  const { me } = c
  const l = leaderOf(c)
  const m = l?.motor
  if (!l || !m) return
  const speed = Math.hypot(m.velocity.x, m.velocity.z)
  if (speed > 1) c.heading += angleDelta(c.heading, yawOf(m.velocity.x, m.velocity.z)) * (1 - Math.exp(-2.2 * dt))
  // Hurry enough to close the gap, whatever the leader is up to.
  const far = apart(c)
  const best = me.legs.speedOf('sprint')
  const want = c.order.do === 'follow' && !fighting(me) && far > HURRY ? clamp((speed * 1.12) / best, 1, 1.7) : 1
  me.motor.speedScale = damp(me.motor.speedScale, want, 4, dt)
}

/** Stay close without getting in the way, and stand easy while the leader does. */
const follow = (c: Companion): Option => ({
  id: 'follow',
  score: 7,
  loose: true,
  when: (me) => c.order.do === 'follow' && !fighting(me),
  *run(me) {
    let settled = false
    const goal = new Vector3()
    for (;;) {
      const l = leaderOf(c)
      if (!l) return
      const speed = l.motor ? Math.hypot(l.motor.velocity.x, l.motor.velocity.z) : 0
      const far = apart(c)
      const near = c.o.distance + 1.6
      if (settled && far < near + 1.4 && speed < 2.2) {
        // Close enough. Following every small step would look nervous.
        me.legs.stand()
        yield 0.2
        continue
      }
      if (settled) {
        settled = false
        me.legs.lookAt(null)
        // People need a moment to notice that someone has left.
        yield me.rng.range(0.1, 0.35)
      }
      placeBeside(c, goal)
      const gap = flat(me.at, goal)
      if (gap < 0.7 && speed < 0.6) {
        settled = true
        continue
      }
      me.legs.to(goal, {
        pace: far > HURRY ? 'sprint' : clamp(speed * 1.05 + (gap - 0.4) * 1.3, 1.2, me.legs.speedOf('sprint')),
        within: 0.45,
      })
      yield
    }
  },
})

/** Too far behind to walk. Turns up somewhere the player isn't looking. */
const catchUp = (c: Companion): Option => ({
  id: 'catch-up',
  score: 95,
  urgency: 2,
  cooldown: 2,
  when: (me) => {
    if (c.order.do !== 'follow' || c.down > 0) return false
    const l = leaderOf(c)
    if (!l) return false
    const far = Math.hypot(apart(c), l.t.position.y - me.at.y)
    if (far > LOST * 1.7) return true
    const lost = far > LOST || (far > 10 && (me.legs.failed || me.legs.stuck > 2.5))
    return lost && !me.ai.conditions.seen(me.at)
  },
  // biome-ignore lint/correctness/useYield: over in a single step
  *run(me) {
    const l = leaderOf(c)
    if (!l) return false
    const { grid, conditions } = me.ai
    const p = l.t.position
    grid.prepare(p, 9)
    let best: Vector3 | null = null
    // Beside or behind them, and out of sight if there's such a place.
    for (let i = 0; i < 10; i++) {
      const yaw = c.heading + Math.PI + me.rng.range(-1.3, 1.3)
      const d = me.rng.range(4, 9)
      v.set(p.x - Math.sin(yaw) * d, p.y, p.z - Math.cos(yaw) * d)
      const spot = grid.nearest(v, me.legs.ability, 2)
      if (!spot) continue
      best ??= spot.clone()
      if (conditions.seen(spot)) continue
      best = spot.clone()
      break
    }
    if (!best) return false
    me.legs.stand()
    me.warp(best, c.heading)
    me.ai.perception.reset(me)
    me.note('caught-up')
    return true
  },
})

/** Break off a fight that has drifted away from the leader. */
const regroup = (c: Companion): Option => ({
  id: 'regroup',
  score: 72,
  urgency: 1,
  when: (me) => c.order.do !== 'attack' && fighting(me) && (c.order.do === 'stay' ? flat(me.at, c.order.at) > 14 : apart(c) > 20),
  *run(me) {
    me.legs.lookAt(null)
    const end = me.now + 8
    while (me.now < end) {
      const goal = c.order.do === 'stay' ? c.order.at : leaderOf(c)?.t.position
      if (!goal || flat(me.at, goal) < 6) break
      me.legs.to(goal, { pace: 'sprint', within: 4 })
      yield
    }
    me.legs.stand()
    return true
  },
})

const stay = (c: Companion): Option => ({
  id: 'stay',
  score: 8,
  loose: true,
  when: (me) => c.order.do === 'stay' && !fighting(me),
  *run(me) {
    for (;;) {
      if (c.order.do !== 'stay') return
      me.legs.lookAt(null)
      if (flat(me.at, c.order.at) > 1.2) yield* me.goTo(c.order.at, { pace: 'run', within: 0.6, seconds: 30 })
      me.legs.stand()
      yield 0.4
    }
  },
})

/** On its knees. Nobody attacks it, and it gets up by itself or when the leader comes to help. */
const kneel = (c: Companion): Option => ({
  id: 'kneel',
  score: 100,
  urgency: 4,
  when: () => c.down > 0,
  *run(me) {
    const body = me.body
    if (!body) return
    me.legs.stand()
    me.pose('kneel')
    me.say('down', c.leader)
    let helped = 0
    try {
      while (me.now < c.down && helped < 1.2) {
        helped = apart(c) < 2.2 && !me.ai.crowd.get(c.leader)?.body?.dead ? helped + 0.1 : 0
        yield 0.1
      }
      if (helped > 0) me.say('thanks', c.leader)
    } finally {
      c.down = 0
      body.protected = false
      me.ai.combat?.heal(me.entity, body.maxHp * (helped > 0 ? 0.6 : 0.4))
      me.motor.invulnerable = Math.max(me.motor.invulnerable, 1.2)
      me.pose(null)
    }
    return true
  },
})

/** Keep the leader between itself and whatever is after them. */
const hideBehind = (c: Companion): Option => ({
  id: 'hide',
  score: 60,
  loose: true,
  when: fighting,
  *run(me) {
    me.say('scared', c.leader)
    try {
      for (;;) {
        const l = leaderOf(c)
        const p = me.target
        if (!l || !p) return
        const x = l.t.position.x - p.at.x
        const z = l.t.position.z - p.at.z
        const d = Math.hypot(x, z) || 1
        v.set(l.t.position.x + (x / d) * 5, l.t.position.y, l.t.position.z + (z / d) * 5)
        const goal = me.ai.grid.nearest(v, me.legs.ability, 3) ?? v
        if (flat(me.at, goal) > 1.5) {
          me.legs.lookAt(null)
          me.legs.to(goal, { pace: 'sprint', within: 0.8 })
          yield 0.1
        } else {
          me.legs.stand()
          me.legs.lookAt(p.entity)
          me.pose('cower', 1)
          yield 0.4
        }
      }
    } finally {
      me.legs.lookAt(null)
      me.pose(null)
    }
  },
})

/** Whatever it did on its own that makes no sense on the road. */
const ALONE = ['wander', 'patrol', 'go-home', 'leash', 'stand-guard', 'task', 'greet', 'shelter', 'graze', 'heed', 'flee']

export function companionBehavior(c: Companion, own: Behavior): Behavior {
  const drop: Record<string, null> = {}
  for (const id of ALONE) if (own.some((o) => o.id === id)) drop[id] = null
  if (c.o.stance === 'hide') for (const id of ['run-away', 'cower', 'attack', 'punish']) if (own.some((o) => o.id === id)) drop[id] = null
  return mix(own, drop, [
    follow(c),
    stay(c),
    catchUp(c),
    kneel(c),
    makeWay(),
    leaveDanger(),
    ...(c.o.stance === 'hide' ? [hideBehind(c)] : [regroup(c)]),
  ])
}

/** How much it cares about someone: whoever its leader is fighting, and whoever is fighting its leader. */
export function careFor(c: Companion, e: Entity): number {
  if (c.order.do === 'attack' && c.order.target === e) return 4
  const { ai } = c.me
  const l = leaderOf(c)
  let care = 0
  if (ai.mind(e)?.prey === c.leader) care += 0.5
  if (l?.body?.lastAttacker === e) care += 0.4
  if (ai.combat?.threats(c.leader).some((t) => t.attacker === e)) care += 0.6
  // Rather not the one the leader is busy with. Two against one is dull to play.
  if (ai.life.focusOf(c.leader) === e) care -= 0.25
  return care
}
