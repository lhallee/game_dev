import { teleport } from '@gf/core'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import type { Script } from '../brain/script.ts'
import type { Pace } from '../nav/legs.ts'
import { relaxed } from './manners.ts'
import type { PersonDef } from './people.ts'
import type { Spot } from './spots.ts'

/** What someone is supposed to be doing, and where. A schedule hands these out, or a quest, or a designer. */
export interface Task {
  /** An activity: 'work', 'sleep', 'socialize'. One that isn't defined is acted out as it is. */
  doing: string
  /** The middle of where to do it. Default: home. */
  at?: Vector3
  /** Meters around it to look for a good spot, or to spread out. Default 5. */
  radius?: number
  pace?: Pace
  /** Clips that show it, instead of the usual ones. At work it also decides which spots suit: someone who digs won't take the anvil. */
  acts?: readonly string[]
}

/** What an activity looks like. */
export interface ActivityDef {
  id: string
  /** Animation clips to act it out with, picked at random, when no spot says otherwise. */
  acts: readonly string[]
  /** Seconds each one lasts. */
  lasts: readonly [min: number, max: number]
  /** Looks for company, and talks when there is some. */
  social?: boolean
  /** Goes on through any weather, because it's done under a roof or can't wait. */
  allWeather?: boolean
  /** Dead to the world: sees nothing and hears only what's loud. */
  asleep?: boolean
  /** Replaces all of the above with a script of its own. It's called again whenever it ends. */
  run?: (me: Mind, task: Task) => Script
}

export const activities = new Map<string, ActivityDef>()
export function defineActivity(a: ActivityDef): ActivityDef {
  if (a.acts.length === 0 && !a.run) throw new Error(`Activity "${a.id}" shows nothing. Give it \`acts\`, such as ['idle'], or \`run\``)
  activities.set(a.id, a)
  return a
}
export const activityOf = (id: string): ActivityDef => activities.get(id) ?? { id, acts: [id], lasts: [4, 9] }

/** Two people talking. */
export interface Chat {
  who: readonly [Mind, Mind]
  speaker: Mind
  /** Everyone who has arrived. */
  ready: Set<Mind>
  until: number
}

const v = new Vector3()

/** Somewhere to stand near a point, away from others. */
export function placeNear(me: Mind, middle: Vector3, radius: number): Vector3 {
  const { ai, rng } = me
  let best: Vector3 | null = null
  let room = -1
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2)
    const r = radius * Math.sqrt(rng.range(0.05, 1))
    v.set(middle.x + Math.cos(a) * r, middle.y, middle.z + Math.sin(a) * r)
    const spot = ai.grid.nearest(v, me.legs.ability, 2.5) ?? (ai.grid.tileAt(v.x, v.z) ? null : v)
    if (!spot) continue
    let near = 4
    for (const b of ai.crowd.all)
      if (b.entity !== me.entity) near = Math.min(near, Math.hypot(b.t.position.x - spot.x, b.t.position.z - spot.z))
    if (near > room) {
      room = near
      best = spot.clone()
    }
  }
  return best ?? middle.clone()
}

/** Clips that take place on furniture, where feet can't simply stand. */
const seated = new Set(['sit', 'sleep', 'sit-ground'])

/** Settle exactly onto a bench or bed. The motor lets go until `getUp`. */
export function settle(me: Mind, s: Spot) {
  const { motor: m, t } = me
  me.legs.stand()
  if (!seated.has(s.act)) {
    if (s.yaw !== undefined) me.legs.lookAt(v.set(s.at.x - Math.sin(s.yaw) * 4, s.at.y, s.at.z - Math.cos(s.yaw) * 4))
    return
  }
  me.note('stood', me.at.clone())
  me.note('seated')
  m.intent.move.set(0, 0, 0)
  m.velocity.set(0, 0, 0)
  m.mode = 'locked'
  m.yaw = s.yaw ?? m.yaw
  t.quaternion.setFromAxisAngle(UP, m.yaw)
  teleport(t, s.at.x, s.at.y, s.at.z)
}
export function getUp(me: Mind) {
  me.asleep = false
  if (me.recall('seated') !== true) return
  me.forget('seated')
  me.warp(me.recall<Vector3>('stood') ?? me.at.clone())
}
const UP = new Vector3(0, 1, 0)

/** Walk up to each other and take turns talking. Whoever listens looks at whoever speaks. Someone in a chair stays in it. */
export function* converse(me: Mind, c: Chat): Script {
  const other = c.who[0] === me ? c.who[1] : c.who[0]
  const sits = me.recall('seated') === true
  const present = () => other.recall<Chat>('chat') === c && !other.dead && relaxed(other)
  const act = (m: Mind, acts: readonly string[], seconds: number) => {
    if (m.recall('seated') !== true) m.pose(me.rng.pick(acts), seconds)
  }
  try {
    if (!sits) {
      // Meet halfway, or stand in front of someone who's sitting.
      const theirs = other.recall('seated') === true
      const middle = theirs ? other.at.clone() : me.at.clone().lerp(other.at, 0.5)
      const x = me.at.x - middle.x
      const z = me.at.z - middle.z
      const d = Math.hypot(x, z) || 1
      const apart = theirs ? 1.2 : 0.65
      if (d > apart + 0.15)
        yield* me.goTo(new Vector3(middle.x + (x / d) * apart, me.at.y, middle.z + (z / d) * apart), {
          pace: 'walk',
          within: 0.35,
          seconds: 10,
        })
    }
    c.ready.add(me)
    const late = me.now + 9
    while (c.ready.size < 2 && present() && me.now < late) {
      if (!sits) me.legs.stand()
      me.legs.lookAt(other.entity)
      yield 0.2
    }
    while (c.ready.size === 2 && present() && me.now < c.until) {
      if (!sits) me.legs.stand()
      me.legs.lookAt(other.entity)
      if (c.speaker !== me) {
        yield 0.25
        continue
      }
      const seconds = me.rng.range(1.8, 4.2)
      act(me, ['talk', 'talk-explain', 'talk', 'shrug', 'laugh', 'point'], seconds)
      act(other, ['nod', 'idle', 'idle-crossed', 'nod', 'shake-head', 'think'], seconds)
      me.say('chat', other.entity)
      yield seconds
      c.speaker = other
    }
    act(me, ['wave', 'nod', 'bow'], 1.1)
    yield 1
  } finally {
    me.forget('chat')
    me.note('chatted', true, me.rng.range(25, 60))
    me.legs.lookAt(null)
    if (!sits) me.pose(null)
  }
  return true
}

/** Go where a task is done and do it, for as long as nothing else comes up. */
export function* carryOut(me: Mind, task: Task): Script {
  const { life } = me.ai
  const a = activityOf(task.doing)
  const middle = task.at ?? me.home
  const radius = task.radius ?? 5
  // At work, everyone does what their own trade looks like.
  const trade = task.acts ?? (task.doing === 'work' ? me.recall<PersonDef>('person')?.work : undefined)
  const acts = trade?.length ? trade : a.acts
  const suits = (s: Spot) =>
    s.for.includes(task.doing) && (task.doing !== 'work' || !trade?.length || trade.includes(s.act) || s.owner === me.entity)
  try {
    for (;;) {
      if (a.run) {
        yield* a.run(me, task)
        yield 0.3
        continue
      }
      const spot = life.spots.claimAny(me, middle, radius + 3, suits)
      // Someone who's already in place stays there.
      const here = !spot && me.recall('settled') === task && me.gap(middle) <= radius + 1
      if (!here) {
        const goal = spot?.at ?? placeNear(me, middle, Math.min(radius, 3.5))
        me.legs.lookAt(null)
        if (Math.hypot(goal.x - me.at.x, goal.z - me.at.z) > 0.5) {
          const there = yield* me.goTo(goal, { pace: task.pace ?? 'walk', within: spot ? 0.45 : 0.9, seconds: 120 })
          if (!there) {
            yield me.rng.range(1, 2.5)
            continue
          }
        }
        me.note('settled', task)
      }
      if (!spot && a.social && life.findCompany(me, middle, radius + 2)) {
        // The conversation itself is an option of its own, and takes over from here.
        yield 0.5
        continue
      }
      if (spot) settle(me, spot)
      me.asleep = a.asleep === true
      const rounds = a.asleep ? 1000 : me.rng.int(2, 5)
      for (let i = 0; i < rounds; i++) {
        const seconds = me.rng.range(a.lasts[0], a.lasts[1])
        me.pose(spot?.act ?? me.rng.pick(acts), seconds)
        yield seconds
        if (spot && a.social && me.rng.chance(0.5)) life.findCompany(me, me.at, 3)
        const c = me.recall<Chat>('chat')
        if (c && me.recall('seated') === true) {
          yield* converse(me, c)
          continue
        }
        // Nobody works without looking up now and then.
        if (!a.asleep && me.rng.chance(0.3)) {
          me.pose(spot && seated.has(spot.act) ? spot.act : 'idle-look', 2)
          yield me.rng.range(1.2, 2.6)
        }
      }
      getUp(me)
    }
  } finally {
    getUp(me)
    life.spots.release(me)
    me.pose(null)
  }
}

defineActivity({ id: 'sleep', acts: ['sleep'], lasts: [20, 40], allWeather: true, asleep: true })
defineActivity({ id: 'work', acts: ['hammer', 'chop', 'sweep', 'carry'], lasts: [5, 11] })
defineActivity({ id: 'eat', acts: ['eat', 'drink'], lasts: [3, 6], social: true })
defineActivity({ id: 'pray', acts: ['pray'], lasts: [8, 16], allWeather: true })
defineActivity({ id: 'socialize', acts: ['idle-look', 'drink', 'idle-crossed'], lasts: [3, 7], social: true })
defineActivity({ id: 'rest', acts: ['idle', 'idle-look', 'sit-ground'], lasts: [5, 12] })
defineActivity({ id: 'study', acts: ['read', 'think'], lasts: [8, 16], allWeather: true })
defineActivity({
  id: 'guard',
  acts: ['idle-proud'],
  lasts: [4, 8],
  allWeather: true,
  *run(me, task) {
    const post = task.at ?? me.home
    if (me.gap(post) > 0.8) yield* me.goTo(post, { pace: 'walk', within: 0.5, seconds: 90 })
    me.pose('idle-proud')
    const yaw = me.homeYaw + me.rng.range(-0.7, 0.7)
    yield* me.face(new Vector3(me.at.x - Math.sin(yaw) * 5, me.at.y, me.at.z - Math.cos(yaw) * 5), me.rng.range(2.5, 6))
  },
})
defineActivity({
  id: 'wander',
  acts: ['idle-look'],
  lasts: [2, 5],
  *run(me, task) {
    me.legs.lookAt(null)
    yield* me.goTo(placeNear(me, task.at ?? me.home, task.radius ?? 12), { pace: task.pace ?? 'stroll', within: 0.8, seconds: 40 })
    me.pose('idle-look', 3)
    yield me.rng.range(1.5, 5)
    me.pose(null)
  },
})
defineActivity({
  id: 'play',
  acts: ['cheer', 'laugh'],
  lasts: [1, 2],
  *run(me, task) {
    // Tag: chase someone else who's playing, touch them, and run away.
    const other = me.ai.life.playmate(me, task.at ?? me.home, (task.radius ?? 8) + 4)
    me.legs.lookAt(null)
    if (other && me.rng.chance(0.75)) {
      if (yield* me.goTo(() => other.at, { pace: 'run', within: 0.9, seconds: 6 })) {
        me.pose(me.rng.pick(['laugh', 'cheer']), 0.8)
        me.say('play', other.entity)
        yield 0.6
      }
    }
    me.pose(null)
    yield* me.goTo(placeNear(me, task.at ?? me.home, task.radius ?? 8), { pace: 'run', within: 0.8, seconds: 6 })
    if (me.rng.chance(0.3)) yield* me.wait(me.rng.range(0.5, 2))
  },
})
