import type { Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { AttackDef } from '../attacks/def.ts'
import type { Mind, Temper } from '../brain/mind.ts'
import type { Behavior, Option } from '../brain/script.ts'
import type { Style } from '../enemies/define.ts'
import type { SensesDef } from '../senses/types.ts'
import { activityOf, type Chat, carryOut, converse, getUp, settle } from './activities.ts'
import { flat, makeWay, relaxed } from './manners.ts'

/** Someone who lives in the world: villagers, merchants, guards, children. */
export interface PersonDef {
  id: string
  name: string
  about?: string
  /** Character to draw, by its id in `@gf/anim`. */
  look: string
  /** Movement profile. Default 'human'. */
  moves?: string
  speed?: number
  hp?: number
  radius?: number
  height?: number
  /** Default 'townsfolk', who are friends of 'heroes'. */
  team?: string
  /** In danger: run for shelter, freeze and cover their head, or fight, which takes a `style` and `attacks`. Default 'run'. */
  danger?: 'run' | 'cower' | 'fight'
  style?: Style
  attacks?: readonly AttackDef[]
  weapons?: string[]
  /** Clips that show their trade, for `work` where no spot says otherwise. */
  work?: readonly string[]
  /** How much they like company: greeting, chatting, and stopping to watch. 0..1, default 0.5. */
  sociable?: number
  /** How bad a storm has to be before they go inside, 0..1. Default 0.55. */
  hardy?: number
  senses?: Partial<SensesDef>
  temper?: Partial<Temper>
  changes?: Behavior | Record<string, Partial<Option> | null>
  /** How they sound, by the id of a voice in `@gf/audio`. Left out, each person gets one of their own. */
  voice?: string
}

export const people = new Map<string, PersonDef>()
export function definePerson(def: PersonDef): PersonDef {
  if (def.danger === 'fight' && (!def.style || !def.attacks?.length))
    throw new Error(`Person "${def.id}" fights when in danger, so give them a \`style\` such as presets.guardian() and some \`attacks\``)
  people.set(def.id, def)
  return def
}
export function personById(id: string): PersonDef {
  const d = people.get(id)
  if (!d)
    throw new Error(
      `No person named "${id}". Known: ${[...people.keys()].join(', ') || "none; import '@gf/ai/life/samples' or define one"}`,
    )
  return d
}

/** Something worth stopping for. */
export interface Show {
  at: Vector3
  entity: Entity | null
  /** Meters to keep away from it. */
  distance: number
}

/** Where the danger is, if someone sees any, or did a moment ago. */
export const dangerTo = (me: Mind): Vector3 | null =>
  (me.mood === 'alert' || me.mood === 'searching') && me.target ? me.target.at : (me.recall<Vector3>('danger') ?? null)

// --- what people do ---

/** Get on with whatever they're supposed to be doing. */
export const doTask = (): Option => ({
  id: 'task',
  score: 5,
  loose: true,
  when: (me) => dangerTo(me) === null,
  *run(me) {
    yield* carryOut(me, me.ai.life.taskOf(me.entity))
  },
})

/** Talk with someone who also feels like it. */
export const chat = (): Option => ({
  id: 'chat',
  score: 12,
  when: (me) => relaxed(me) && me.recall('seated') !== true && me.recall<Chat>('chat') !== undefined,
  *run(me) {
    const c = me.recall<Chat>('chat')
    if (!c) return false
    return yield* converse(me, c)
  },
})

/** Say hello to a player who comes by. */
export const greet = (): Option => ({
  id: 'greet',
  score: 20,
  cooldown: [30, 60],
  when: (me) => {
    if (!relaxed(me) || me.recall('seated') === true || me.recall('chat') !== undefined) return false
    const p = me.ai.life.visitor(me)
    if (p === null) return false
    // One roll for each visit, so standing next to someone doesn't wear them down.
    if (me.recall('met') !== undefined) {
      me.note('met', true, 20)
      return false
    }
    me.note('met', true, 20)
    return me.rng.chance(0.25 + 0.75 * me.ai.life.sociable(me))
  },
  *run(me) {
    const p = me.ai.life.visitor(me)
    if (p === null) return false
    me.legs.stand()
    me.legs.lookAt(p)
    yield 0.25
    me.pose(me.rng.pick(['nod', 'wave', 'bow']), 1.2)
    me.say('greet', p)
    yield 1.3
    me.legs.lookAt(null)
    me.pose(null)
    return true
  },
})

/** A blade swung or a spell loosed right beside them. */
export const startled = (): Option => ({
  id: 'startled',
  score: 60,
  urgency: 1,
  cooldown: [3, 6],
  when: (me) => relaxed(me) && me.recall('seated') !== true && me.recall('startled') !== undefined,
  *run(me) {
    const from = me.recall<Vector3>('startled')
    me.forget('startled')
    if (!from) return false
    me.legs.stand()
    me.legs.lookAt(from)
    me.pose('startle', 0.6)
    me.say('startled')
    yield 0.35
    const end = me.now + 1
    while (me.now < end && me.gap(from) < 5) {
      me.legs.away(from, 'walk')
      yield
    }
    me.legs.stand()
    yield 0.9
    me.legs.lookAt(null)
    me.pose(null)
    return true
  },
})

/** Magic, a duel, a speech: stop, form a ring, and watch. */
export const marvel = (): Option => ({
  id: 'marvel',
  score: 18,
  cooldown: [6, 14],
  when: (me) => relaxed(me) && me.recall('seated') !== true && me.recall<Show>('marvel') !== undefined,
  *run(me) {
    const show = me.recall<Show>('marvel')
    if (!show) return false
    const d = flat(me.at, show.at) || 1
    if (Math.abs(d - show.distance) > 1.5) {
      const goal = new Vector3(
        show.at.x + ((me.at.x - show.at.x) / d) * show.distance,
        me.at.y,
        show.at.z + ((me.at.z - show.at.z) / d) * show.distance,
      )
      me.legs.lookAt(null)
      yield* me.goTo(me.ai.grid.nearest(goal, me.legs.ability, 3)?.clone() ?? goal, { pace: 'walk', within: 0.9, seconds: 9 })
    }
    try {
      while (me.recall<Show>('marvel') === show) {
        me.legs.stand()
        me.legs.lookAt(show.entity !== null && me.ai.crowd.get(show.entity) ? show.entity : show.at)
        me.pose(me.rng.pick(['idle-look', 'cheer', 'clap', 'point', 'idle-look']), 2)
        if (me.rng.chance(0.3)) me.say('marvel')
        yield me.rng.range(1.4, 3)
      }
    } finally {
      me.legs.lookAt(null)
      me.pose(null)
    }
    return true
  },
})

/** Get out of a storm, and stay in until it's over. */
export const shelter = (): Option => ({
  id: 'shelter',
  score: 15,
  loose: true,
  when: (me) => {
    const { conditions, life } = me.ai
    // A little slack, so nobody dithers in the doorway while the wind comes and goes.
    const limit = life.hardy(me) - (me.doing === 'shelter' ? 0.12 : 0)
    return relaxed(me) && conditions.storm > limit && !activityOf(life.taskOf(me.entity).doing).allWeather
  },
  *run(me) {
    const { life } = me.ai
    const spot = life.roof(me)
    try {
      me.legs.lookAt(null)
      yield* me.goTo(spot?.at ?? me.recall<Vector3>('house') ?? me.home, { pace: 'run', within: 0.6, seconds: 60 })
      if (spot) settle(me, spot)
      for (;;) {
        me.pose(spot?.act === 'sit' ? 'sit' : me.rng.pick(['idle-cold', 'warm-hands', 'idle-look']), 6)
        yield me.rng.range(4, 8)
      }
    } finally {
      getUp(me)
      life.spots.release(me)
      me.pose(null)
    }
  },
})

/** Run for shelter, shouting so that everyone knows, and stay hidden until it's quiet. */
export const runAway = (): Option => ({
  id: 'run-away',
  score: 85,
  urgency: 1,
  when: (me) => dangerTo(me) !== null,
  *run(me) {
    const first = dangerTo(me)
    if (!first) return false
    const { life, perception } = me.ai
    me.pose(null)
    me.say('scared')
    if (me.target) perception.call(me)
    const refuge = life.refuge(me, first)
    try {
      for (let from: Vector3 | null = first; from; from = dangerTo(me)) {
        me.legs.lookAt(null)
        if (refuge && flat(me.at, refuge) > 1.3) {
          me.legs.to(refuge, { pace: 'sprint', within: 0.9 })
          yield 0.1
        } else if (!refuge && me.gap(from) < 26 && me.legs.stuck < 1.4) {
          me.legs.away(from, 'sprint')
          yield 0.1
        } else {
          me.legs.stand()
          me.legs.lookAt(from)
          me.pose('cower', 1.6)
          yield 1.2
        }
      }
      // Wait a little longer, to be sure.
      me.pose('idle-look', 3)
      yield me.rng.range(1.5, 4)
    } finally {
      me.legs.lookAt(null)
      me.legs.stand()
      me.pose(null)
    }
    return true
  },
})

/** Too frightened, or too small, to run. */
export const cower = (): Option => ({
  id: 'cower',
  score: 86,
  urgency: 1,
  when: (me) => {
    const from = dangerTo(me)
    return from !== null && me.gap(from) < 12
  },
  *run(me) {
    me.say('scared')
    try {
      for (let from = dangerTo(me); from; from = dangerTo(me)) {
        me.legs.stand()
        me.legs.lookAt(from)
        me.pose('cower', 1.6)
        yield 1.2
      }
    } finally {
      me.legs.lookAt(null)
      me.pose(null)
    }
    return true
  },
})

/** What every villager has in common. */
export const everydayLife = (danger: PersonDef['danger'] = 'run'): Behavior => [
  doTask(),
  chat(),
  greet(),
  marvel(),
  shelter(),
  makeWay(),
  startled(),
  ...(danger === 'run' ? [runAway()] : danger === 'cower' ? [cower(), runAway()] : []),
]
