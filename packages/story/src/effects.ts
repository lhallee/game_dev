import type { Condition } from './conditions.ts'
import { testCondition, visitCondition } from './conditions.ts'
import type { Ref, Visitor } from './content.ts'
import { idOf } from './content.ts'
import type { FactValue } from './facts.ts'
import type { Story } from './story.ts'

/**
 * A change to the story, as plain data. Choices, objectives, rewards, scenes,
 * and items all use the same ones, so anything can cause anything.
 *
 *   do: startQuest(lowWater)
 *   do: [giveItem(bread, 2), changeBond(maren, 10)]
 */
export type Effect = EffectKinds[keyof EffectKinds]
export type Effects = Effect | readonly Effect[]

/** Every kind of effect, keyed by the property that identifies it. Packages and games may add more. */
export interface EffectKinds {
  set: { set: string; to: FactValue }
  add: { add: string; by: number }
  give: { give: string; count: number }
  take: { take: string; count: number }
  start: { start: string }
  finish: { finish: string; as?: string }
  advance: { advance: string; to: string }
  complete: { complete: string }
  bond: { bond: string; by: number }
  standing: { standing: string; by: number }
  deed: { deed: string }
  person: { person: string; is?: 'alive' | 'dead' | 'met'; moves?: string; work?: string }
  reveal: { reveal: string }
  scene: { scene: string }
  fight: { fight: string }
  talk: { talk: string; node?: string }
  journey: { journey: string }
  run: { run: string }
  bark: { bark: string; who: string }
  pass: { pass: number }
  weather: { weather: string }
  checkpoint: { checkpoint: true; at?: string }
  end: { end: string }
  sound: { sound: string }
  /** Tell game code that something happened. Objectives made with `signal(...)` hear it too. */
  signal: { signal: string; data?: unknown }
  when: { when: Condition; then: Effects; else?: Effects }
  /** Picks one at random. */
  oneOf: { oneOf: readonly Effects[] }
}

/** Turns ids into names. A count picks the plural: 80 "Coins". */
export type EffectNamer = (kind: string, id: string, count?: number) => string

export interface EffectInfo<E> {
  apply(e: E, story: Story): void
  visit?(e: E, v: Visitor): void
  /** What the player gets, for reward lists. Leave out for effects they shouldn't see coming. */
  describe?(e: E, name: EffectNamer): string
}

const infos = new Map<string, EffectInfo<any>>()
const found = new WeakMap<object, EffectInfo<any>>()

/** Teach the effect language a new kind. */
export function effectKind<K extends keyof EffectKinds & string>(key: K, info: EffectInfo<EffectKinds[K]>) {
  infos.set(key, info)
}

function infoFor(e: object): EffectInfo<any> {
  const known = found.get(e)
  if (known) return known
  // An effect's own key comes first; later keys are details that may share a name with another kind.
  const key = Object.keys(e).find((k) => infos.has(k))
  if (!key) throw new Error(`Unknown effect ${JSON.stringify(e)}. Known kinds: ${[...infos.keys()].join(', ')}.`)
  const info = infos.get(key) as EffectInfo<any>
  found.set(e, info)
  return info
}

export const effectList = (e: Effects | undefined): readonly Effect[] => (e === undefined ? [] : Array.isArray(e) ? e : [e as Effect])

/** @internal Use `story.apply`. */
export function applyEffects(e: Effects | undefined, story: Story) {
  for (const x of effectList(e)) infoFor(x).apply(x, story)
}

/** @internal */
export function visitEffects(e: Effects | undefined, v: Visitor) {
  for (const x of effectList(e)) {
    let info: EffectInfo<any>
    try {
      info = infoFor(x)
    } catch (err) {
      v.error((err as Error).message)
      continue
    }
    info.visit?.(x, v)
  }
}

/** Reward lines such as "80 Coins" and "Reed-woven coat". */
export function describeEffects(e: Effects | undefined, name: EffectNamer = (_, id) => id): string[] {
  return effectList(e).flatMap((x) => {
    const text = infoFor(x).describe?.(x, name)
    return text ? [text] : []
  })
}

// --- writing effects ---

export const giveItem = (item: Ref<'item' | 'currency'>, count = 1): Effect => ({ give: idOf(item), count })
export const takeItem = (item: Ref<'item' | 'currency'>, count = 1): Effect => ({ take: idOf(item), count })
export const startQuest = (quest: Ref<'quest'>): Effect => ({ start: idOf(quest) })
export const finishQuest = (quest: Ref<'quest'>, as?: string): Effect => ({ finish: idOf(quest), as })
/** Jump a quest to a stage. */
export const advanceQuest = (quest: Ref<'quest'>, to: string): Effect => ({ advance: idOf(quest), to })
/** Finish one objective: 'quest/stage/objective'. */
export const completeObjective = (quest: Ref<'quest'>, stage: string, objective: string): Effect => ({
  complete: `${idOf(quest)}/${stage}/${objective}`,
})
export const changeBond = (person: Ref<'person'>, by: number): Effect => ({ bond: idOf(person), by })
export const changeStanding = (faction: Ref<'faction'>, by: number): Effect => ({ standing: idOf(faction), by })
/** The player did something people will talk about. */
export const commitDeed = (deed: Ref<'deed'>): Effect => ({ deed: idOf(deed) })
export const killPerson = (person: Ref<'person'>): Effect => ({ person: idOf(person), is: 'dead' })
/** Change where someone lives or works from now on. */
export const movePerson = (person: Ref<'person'>, home: Ref<'place'>, work?: Ref<'place'>): Effect => ({
  person: idOf(person),
  moves: idOf(home),
  work: work === undefined ? undefined : idOf(work),
})
/** Put a place on the map or unlock a codex entry. */
export const reveal = (what: Ref<'place' | 'codex'>): Effect => ({ reveal: idOf(what) })
export const playScene = (scene: Ref<'scene'>): Effect => ({ scene: idOf(scene) })
export const startFight = (encounter: Ref<'encounter'>): Effect => ({ fight: idOf(encounter) })
export const startTalk = (dialogue: Ref<'dialogue'>, node?: string): Effect => ({ talk: idOf(dialogue), node })
/** Set out along a route. */
export const startJourney = (route: Ref<'route'>): Effect => ({ journey: idOf(route) })
/** Begin a run through random rooms. */
export const startRun = (run: Ref<'run'>): Effect => ({ run: idOf(run) })
/** Have someone say something in passing. `on` is the moment, as in `defineBarks`. */
export const sayBark = (person: Ref<'person'>, on: string): Effect => ({ bark: on, who: idOf(person) })
export const playSound = (sound: string): Effect => ({ sound })
/** Do one of these, picked at random. */
export const doOneOf = (...options: Effects[]): Effect => ({ oneOf: options })
export const passHours = (hours: number): Effect => ({ pass: hours })
export const setWeather = (weather: string): Effect => ({ weather })
export const setCheckpoint = (at?: Ref<'place'>): Effect => ({ checkpoint: true, at: at === undefined ? undefined : idOf(at) })
export const endStory = (ending: string): Effect => ({ end: ending })
export const sendSignal = (name: string, data?: unknown): Effect => ({ signal: name, data })
export const when = (condition: Condition, then: Effects, otherwise?: Effects): Effect => ({ when: condition, then, else: otherwise })

// --- the kinds ---

effectKind('set', {
  apply: (e, s) => s.facts.set(e.set, e.to),
  visit: (e, v) => {
    v.ref('fact', e.set)
    v.can('fact', e.set, e.to)
  },
})
effectKind('add', {
  apply: (e, s) => s.facts.add(e.add, e.by),
  visit: (e, v) => {
    v.ref('fact', e.add)
    v.can('fact', e.add, e.by > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY)
  },
})
effectKind('give', {
  apply: (e, s) => s.items.give(e.give, e.count),
  visit: (e, v) => {
    v.ref('item', e.give)
    v.can('item', e.give, e.count)
    if (e.count <= 0) v.error(`Giving ${e.count} of "${e.give}" does nothing. Use takeItem to remove some.`)
  },
  describe: (e, n) => (e.count === 1 ? n('item', e.give) : `${e.count} ${n('item', e.give, e.count)}`),
})
effectKind('take', {
  apply: (e, s) => void s.items.take(e.take, e.count),
  visit: (e, v) => {
    v.ref('item', e.take)
    v.wants('item', e.take, e.count)
  },
})
effectKind('start', {
  apply: (e, s) => void s.quests.start(e.start),
  visit: (e, v) => {
    v.ref('quest', e.start)
    v.can('quest', e.start)
  },
})
effectKind('finish', {
  apply: (e, s) => s.quests.finish(e.finish, e.as),
  visit: (e, v) => {
    v.ref('quest', e.finish)
    if (e.as) v.ref('quest outcome', `${e.finish}/${e.as}`)
    v.can('quest step', `${e.finish}/${e.as ?? '*'}`)
  },
})
effectKind('advance', {
  apply: (e, s) => s.quests.advance(e.advance, e.to),
  visit: (e, v) => {
    v.ref('quest', e.advance)
    v.ref('quest state', `${e.advance}/${e.to}`)
    v.can('quest step', `${e.advance}/${e.to}`)
  },
})
effectKind('complete', {
  apply: (e, s) => s.quests.complete(e.complete),
  visit: (e, v) => {
    v.ref('objective', e.complete)
    v.can('objective', e.complete)
  },
})
effectKind('bond', {
  apply: (e, s) => s.people.changeBond(e.bond, e.by),
  visit: (e, v) => v.ref('person', e.bond),
})
effectKind('standing', {
  apply: (e, s) => s.people.changeStanding(e.standing, e.by),
  visit: (e, v) => v.ref('faction', e.standing),
  describe: (e, n) => `${e.by > 0 ? '+' : ''}${e.by} standing with ${n('faction', e.standing)}`,
})
effectKind('deed', {
  apply: (e, s) => s.people.commit(e.deed),
  visit: (e, v) => {
    v.ref('deed', e.deed)
    v.can('deed', e.deed)
  },
})
effectKind('person', {
  apply: (e, s) => {
    if (e.is === 'met') s.people.meet(e.person)
    else if (e.is) s.people.setAlive(e.person, e.is === 'alive')
    if (e.moves) s.people.move(e.person, e.moves, e.work)
  },
  visit: (e, v) => {
    v.ref('person', e.person)
    v.ref('place', e.moves)
    v.ref('place', e.work)
    if (e.is === 'dead') v.can('death', e.person)
  },
})
effectKind('reveal', {
  apply: (e, s) => s.reveal(e.reveal),
  visit: (e, v) => {
    v.ref('place or codex entry', e.reveal)
    v.can('codex', e.reveal)
  },
})
effectKind('scene', {
  apply: (e, s) => s.scenes.play(e.scene),
  visit: (e, v) => {
    v.ref('scene', e.scene)
    v.can('scene', e.scene)
  },
})
effectKind('fight', {
  apply: (e, s) => void s.encounters.start(e.fight),
  visit: (e, v) => {
    v.ref('encounter', e.fight)
    v.can('encounter', e.fight)
  },
})
effectKind('talk', {
  apply: (e, s) => void s.dialogue.start(e.talk, e.node),
  visit: (e, v) => {
    v.ref('dialogue', e.talk)
    if (e.node) v.ref('dialogue node', `${e.talk}/${e.node}`)
    v.can('dialogue', e.node ? `${e.talk}/${e.node}` : e.talk)
  },
})
effectKind('journey', {
  apply: (e, s) => s.journey.begin(e.journey),
  visit: (e, v) => {
    v.ref('route', e.journey)
    v.can('route', e.journey)
  },
})
effectKind('run', {
  apply: (e, s) => s.run.begin(e.run),
  visit: (e, v) => {
    v.ref('run', e.run)
    v.can('run', e.run)
  },
})
effectKind('bark', {
  apply: (e, s) => void s.barks.say(e.who, e.bark),
  visit: (e, v) => {
    v.ref('person', e.who)
    v.can('moment', e.bark)
  },
})
effectKind('pass', {
  apply: (e, s) => s.clock.advance(e.pass),
  visit: (e, v) => {
    if (e.pass <= 0) v.error(`Time only moves forward, but this passes ${e.pass} hours.`)
  },
})
effectKind('weather', { apply: (e, s) => s.clock.setWeather(e.weather) })
effectKind('checkpoint', {
  apply: (e, s) => s.checkpoints.set(e.at),
  visit: (e, v) => v.ref('place', e.at),
})
effectKind('end', {
  apply: (e, s) => s.campaign.end(e.end),
  visit: (e, v) => {
    v.ref('ending', e.end)
    v.can('ending', e.end)
  },
})
effectKind('sound', { apply: (e, s) => s.events.emit('sound', { name: e.sound }) })
effectKind('signal', {
  apply: (e, s) => s.signal({ type: 'custom', name: e.signal, data: e.data }),
  visit: (e, v) => v.can('signal', e.signal),
})
effectKind('when', {
  apply: (e, s) => applyEffects(testCondition(e.when, s) ? e.then : e.else, s),
  visit: (e, v) => {
    visitCondition(e.when, v)
    visitEffects(e.then, v)
    visitEffects(e.else, v)
  },
})
effectKind('oneOf', {
  apply: (e, s) => applyEffects(e.oneOf[s.dice.int(0, e.oneOf.length - 1)], s),
  visit: (e, v) => {
    for (const x of e.oneOf) visitEffects(x, v)
  },
})
