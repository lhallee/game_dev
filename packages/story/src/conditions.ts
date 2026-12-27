import type { Ref, Visitor } from './content.ts'
import { idOf } from './content.ts'
import type { FactValue } from './facts.ts'
import type { Story } from './story.ts'

/**
 * Something that is true or false in the story right now, as plain data.
 *
 * Because conditions are data, tools can read them: the validator finds ones
 * that can never come true, the UI can say what a locked choice needs, and
 * saves can store them. A list means all of them must hold.
 *
 *   if: questIs(lowWater, 'active')
 *   if: [during(18, 6), not(hasItem(lantern))]
 */
export type Condition = ConditionKinds[keyof ConditionKinds] | readonly Condition[]

/** Every kind of condition, keyed by the property that identifies it. Packages and games may add more. */
export interface ConditionKinds {
  all: { all: readonly Condition[] }
  any: { any: readonly Condition[] }
  not: { not: Condition }
  /** With no test, a fact holds when it's true, above zero, or not empty. */
  fact: { fact: string; is?: FactValue; isNot?: FactValue } & Amount
  item: { item: string } & Amount
  stat: { stat: string } & Amount
  /** A state ('active', 'done'...), the current stage, or the outcome. */
  quest: { quest: string; is: string }
  /** An objective that has been finished, as 'quest/stage/objective'. */
  objective: { objective: string }
  /** Hours of the day. Wraps past midnight when the first is later than the second. */
  time: { time: readonly [from: number, to: number] }
  day: { day: Amount }
  weather: { weather: string | readonly string[] }
  inside: { inside: string }
  near: { near: string; meters: number }
  found: { found: string }
  bond: { bond: string } & Amount
  standing: { standing: string } & Amount
  /** 'met', 'alive', 'dead', 'here' (same place as the player), 'awake', or an activity such as 'work'. */
  npc: { npc: string; is: string }
  /** Whether someone has heard about something the player did. */
  knows: { knows: string; deed: string }
  /** A dialogue, or one node of it as 'dialogue/node'. */
  seen: { seen: string }
  beat: { beat: string; is?: 'active' | 'done' }
  /** How many times the player has finished the campaign. */
  cycle: { cycle: Amount }
  won: { won: string }
  /** A roll of the dice, from 0 to 1. Fresh each time it's asked, so use it for flavor and never for progress. */
  chance: { chance: number }
  /** A check written in code and registered with `story.checks`. */
  code: { code: string; [detail: string]: unknown }
}

/** How much of something there must be. With neither, one is enough. */
export interface Amount {
  atLeast?: number
  atMost?: number
}
export const inAmount = (value: number, a: Amount, fallback = 1): boolean =>
  value >= (a.atLeast ?? (a.atMost === undefined ? fallback : Number.NEGATIVE_INFINITY)) && value <= (a.atMost ?? Number.POSITIVE_INFINITY)

/** Turns ids into names when describing things to people. */
export type Namer = (kind: string, id: string) => string
/** @internal Quotes ids, for messages to authors. Quests come with quotes of their own. */
export const idNamer: Namer = (kind, id) => (kind === 'fact' || kind === 'stat' || kind === 'quest' ? id : `"${id}"`)

/** What the validator has worked out can happen in this content. */
export interface Possibility {
  /** Can this be caused by anything? See `Visitor.can`. */
  can(what: string, id: string): boolean
  /** Every value something can be given, or null when that can't be known. */
  values(what: string, id: string): readonly (number | string | boolean)[] | null
  /** Does anything bring this piece of content into play? */
  used(kind: string, id: string): boolean
  possible(c: Condition): boolean
  certain(c: Condition): boolean
  exists(kind: string, id: string): boolean
}

export interface ConditionInfo<C> {
  test(c: C, story: Story): boolean
  describe(c: C, name: Namer): string
  visit?(c: C, v: Visitor): void
  /** Could this ever hold? Leave out when there's no way to tell. */
  possible?(c: C, p: Possibility): boolean
  /** Does this always hold, whatever happens? */
  certain?(c: C, p: Possibility): boolean
  /** Advice for the author when it can never hold. */
  advice?(c: C): string
}

const infos = new Map<string, ConditionInfo<any>>()
const found = new WeakMap<object, ConditionInfo<any>>()

/** Teach the condition language a new kind. */
export function conditionKind<K extends keyof ConditionKinds & string>(key: K, info: ConditionInfo<ConditionKinds[K]>) {
  infos.set(key, info)
}

function infoFor(c: object): ConditionInfo<any> {
  const known = found.get(c)
  if (known) return known
  // A check written in code may have details of any name, even one that is also a kind.
  const keys = 'code' in c ? ['code'] : Object.keys(c).filter((k) => infos.has(k))
  if (keys.length === 0) {
    throw new Error(`Unknown condition ${JSON.stringify(c)}. Known kinds: ${[...infos.keys()].join(', ')}.`)
  }
  if (keys.length > 1) {
    throw new Error(
      `The condition ${JSON.stringify(c)} mixes "${keys.join('" and "')}". Put each in its own entry of a list to require both.`,
    )
  }
  const info = infos.get(keys[0]) as ConditionInfo<any>
  found.set(c, info)
  return info
}

const isList = (c: Condition): c is readonly Condition[] => Array.isArray(c)

/** Is it true right now? No condition counts as true. */
export function testCondition(c: Condition | undefined, story: Story): boolean {
  if (c === undefined) return true
  if (isList(c)) return c.every((x) => testCondition(x, story))
  return infoFor(c).test(c, story)
}

/** Say what a condition needs, for locked choices, tooltips, and error messages. */
export function describeCondition(c: Condition | undefined, name: Namer = (_, id) => id): string {
  if (c === undefined) return 'always'
  if (isList(c)) return c.map((x) => describeCondition(x, name)).join(' and ')
  return infoFor(c).describe(c, name)
}

/** @internal */
export function visitCondition(c: Condition | undefined, v: Visitor) {
  if (c === undefined) return
  if (isList(c)) {
    for (const x of c) visitCondition(x, v)
    return
  }
  let info: ConditionInfo<any>
  try {
    info = infoFor(c)
  } catch (err) {
    v.error((err as Error).message)
    return
  }
  info.visit?.(c, v)
}

/** @internal Could it ever be true? Errs toward yes. */
export function possible(c: Condition | undefined, p: Possibility): boolean {
  if (c === undefined) return true
  if (isList(c)) return c.every((x) => possible(x, p)) && !contradicts(c)
  try {
    return infoFor(c).possible?.(c, p) ?? true
  } catch {
    return true
  }
}

/** @internal The part that makes a condition impossible, and what to do about it. */
export function whyImpossible(c: Condition, p: Possibility): { part: Condition; advice: string } {
  const inner = isList(c)
    ? c
    : 'all' in c
      ? (c as { all: readonly Condition[] }).all
      : 'any' in c
        ? (c as { any: readonly Condition[] }).any
        : []
  const bad = inner.find((x) => !possible(x, p))
  if (bad !== undefined) return whyImpossible(bad, p)
  if (isList(c) || 'all' in c) return { part: c, advice: 'Its parts contradict each other.' }
  return { part: c, advice: infoFor(c).advice?.(c) ?? '' }
}

/** @internal Is it always true? Errs toward no. */
export function certain(c: Condition | undefined, p: Possibility): boolean {
  if (c === undefined) return true
  if (isList(c)) return c.every((x) => certain(x, p))
  try {
    return infoFor(c).certain?.(c, p) ?? false
  } catch {
    return false
  }
}

/** Two requirements that can't both hold, such as a fact being two things at once. */
function contradicts(list: readonly Condition[]): boolean {
  const exact = new Map<string, unknown>()
  const low = new Map<string, number>()
  const high = new Map<string, number>()
  /** Values it has to stay below. */
  const under = new Map<string, number>()
  const wanted = new Set<string>()
  const refused: string[] = []
  for (const raw of list) {
    if (isList(raw)) continue
    if ('not' in raw) refused.push(JSON.stringify(raw.not))
    // Two rolls of the dice have nothing to do with each other.
    else if (!('chance' in raw)) wanted.add(JSON.stringify(raw))
    const c = ('not' in raw ? raw.not : raw) as Record<string, any>
    const subject = 'fact' in c ? `fact ${c.fact}` : 'item' in c ? `item ${c.item}` : 'bond' in c ? `bond ${c.bond}` : null
    if (!subject) continue
    if ('not' in raw) {
      if (c.atLeast !== undefined && c.atMost === undefined) under.set(subject, Math.min(c.atLeast, under.get(subject) ?? Infinity))
      continue
    }
    if (c.is !== undefined) {
      if (exact.has(subject) && exact.get(subject) !== c.is) return true
      exact.set(subject, c.is)
    }
    if (c.atLeast !== undefined) low.set(subject, Math.max(c.atLeast, low.get(subject) ?? -Infinity))
    if (c.atMost !== undefined) high.set(subject, Math.min(c.atMost, high.get(subject) ?? Infinity))
  }
  for (const [subject, least] of low) if (least > (high.get(subject) ?? Infinity) || least >= (under.get(subject) ?? Infinity)) return true
  return refused.some((r) => wanted.has(r))
}

// --- writing conditions ---

export const all = (...list: Condition[]): Condition => ({ all: list })
export const any = (...list: Condition[]): Condition => ({ any: list })
export const not = (c: Condition): Condition => ({ not: c })
export const hasItem = (item: Ref<'item'>, atLeast = 1): Condition => ({ item: idOf(item), atLeast })
export const statAtLeast = (stat: string, atLeast: number): Condition => ({ stat, atLeast })
export const levelAtLeast = (atLeast: number): Condition => ({ stat: 'level', atLeast })
export const during = (from: number, to: number): Condition => ({ time: [from, to] })
export const weatherIs = (...weather: string[]): Condition => ({ weather })
export const inside = (place: Ref<'place'>): Condition => ({ inside: idOf(place) })
export const near = (place: Ref<'place'>, meters: number): Condition => ({ near: idOf(place), meters })
/** A place the player has been to, or a codex entry they've unlocked. */
export const hasFound = (what: Ref<'place' | 'codex'>): Condition => ({ found: idOf(what) })
export const bondAtLeast = (person: Ref<'person'>, atLeast: number): Condition => ({ bond: idOf(person), atLeast })
export const standingAtLeast = (faction: Ref<'faction'>, atLeast: number): Condition => ({ standing: idOf(faction), atLeast })
export const npcIs = (person: Ref<'person'>, is: NpcCheck): Condition => ({ npc: idOf(person), is })
export const knowsOf = (person: Ref<'person'>, deed: Ref<'deed'>): Condition => ({ knows: idOf(person), deed: idOf(deed) })
export const hasSeen = (dialogue: Ref<'dialogue'>, node?: string): Condition => ({
  seen: node ? `${idOf(dialogue)}/${node}` : idOf(dialogue),
})
export const beatIs = (beat: string, is: 'active' | 'done' = 'done'): Condition => ({ beat, is })
export const chance = (p: number): Condition => ({ chance: p })
export const cycleAtLeast = (atLeast: number): Condition => ({ cycle: { atLeast } })
export const hasWon = (encounter: Ref<'encounter'>): Condition => ({ won: idOf(encounter) })

export type NpcCheck = 'met' | 'alive' | 'dead' | 'here' | 'awake' | 'sleep' | 'work' | 'eat' | 'socialize' | 'rest' | (string & {})

// --- the kinds ---

const amount = (a: Amount, fallback = 1): string =>
  a.atLeast !== undefined && a.atMost !== undefined
    ? `${a.atLeast} to ${a.atMost}`
    : a.atMost !== undefined
      ? `at most ${a.atMost}`
      : `at least ${a.atLeast ?? fallback}`

conditionKind('all', {
  test: (c, s) => c.all.every((x) => testCondition(x, s)),
  describe: (c, n) => c.all.map((x) => describeCondition(x, n)).join(' and '),
  visit: (c, v) => {
    for (const x of c.all) visitCondition(x, v)
  },
  possible: (c, p) => possible(c.all, p),
  certain: (c, p) => certain(c.all, p),
})
conditionKind('any', {
  test: (c, s) => c.any.some((x) => testCondition(x, s)),
  describe: (c, n) => c.any.map((x) => describeCondition(x, n)).join(' or '),
  visit: (c, v) => {
    if (c.any.length === 0) v.warn('An empty `any` is never true.')
    for (const x of c.any) visitCondition(x, v)
  },
  possible: (c, p) => c.any.some((x) => possible(x, p)),
  certain: (c, p) => c.any.some((x) => certain(x, p)),
})
conditionKind('not', {
  test: (c, s) => !testCondition(c.not, s),
  describe: (c, n) => `not (${describeCondition(c.not, n)})`,
  visit: (c, v) => visitCondition(c.not, v),
  possible: (c, p) => !certain(c.not, p),
  certain: (c, p) => !possible(c.not, p),
  advice: () => 'The opposite always holds.',
})
conditionKind('fact', {
  test: (c, s) => {
    const v = s.facts.get(c.fact)
    if (c.is !== undefined) return v === c.is
    if (c.isNot !== undefined) return v !== c.isNot
    if (c.atLeast !== undefined || c.atMost !== undefined) return inAmount(Number(v), c)
    return Boolean(v)
  },
  describe: (c) => {
    if (c.is !== undefined) return c.is === true ? c.fact : `${c.fact} is ${c.is}`
    if (c.isNot !== undefined) return `${c.fact} isn't ${c.isNot}`
    if (c.atLeast !== undefined || c.atMost !== undefined) return `${c.fact} is ${amount(c)}`
    return c.fact
  },
  visit: (c, v) => {
    v.ref('fact', c.fact)
    v.wants('fact', c.fact)
  },
  possible: (c, p) => {
    const values = p.values('fact', c.fact)
    if (!values) return true
    // Counting can land on any number in between.
    if (typeof c.is === 'number' && values.some((x) => x === Number.POSITIVE_INFINITY || x === Number.NEGATIVE_INFINITY)) return true
    if (c.is !== undefined) return values.includes(c.is)
    if (c.isNot !== undefined) return values.some((x) => x !== c.isNot)
    if (c.atLeast !== undefined || c.atMost !== undefined) return values.some((x) => inAmount(Number(x), c))
    return values.some(Boolean)
  },
  certain: (c, p) => {
    const values = p.values('fact', c.fact)
    if (!values) return false
    if (c.is !== undefined) return values.every((x) => x === c.is)
    if (c.isNot !== undefined) return values.every((x) => x !== c.isNot)
    if (c.atLeast !== undefined || c.atMost !== undefined) return values.every((x) => inAmount(Number(x), c))
    return values.every(Boolean)
  },
  advice: (c) => `Nothing sets "${c.fact}" that way. If code does, say so with content.fromCode('fact', '${c.fact}').`,
})
conditionKind('item', {
  test: (c, s) => inAmount(s.items.count(c.item), c),
  describe: (c, n) => {
    if (c.atMost !== undefined) return `${amount(c)} ${n('item', c.item)}`
    return (c.atLeast ?? 1) === 1 ? n('item', c.item) : `${c.atLeast}× ${n('item', c.item)}`
  },
  visit: (c, v) => {
    v.ref('item', c.item)
    v.wants('item', c.item, c.atLeast ?? (c.atMost ?? 0) + 1)
  },
  possible: (c, p) => (c.atLeast ?? (c.atMost === undefined ? 1 : 0)) <= 0 || p.can('item', c.item),
  advice: () => 'Nothing gives, sells, or drops it.',
})
conditionKind('stat', {
  test: (c, s) => inAmount(s.stat(c.stat), c),
  describe: (c, n) => `${n('stat', c.stat)} ${amount(c)}`,
  visit: (c, v) => v.ref('stat', c.stat),
})
conditionKind('quest', {
  test: (c, s) => s.quests.is(c.quest, c.is),
  describe: (c, n) => `"${n('quest', c.quest)}" is ${c.is}`,
  visit: (c, v) => {
    v.ref('quest', c.quest)
    v.ref('quest state', `${c.quest}/${c.is}`)
    v.wants('quest', c.quest)
  },
  possible: (c, p) => {
    if (c.is === 'locked' || c.is === 'available') return p.exists('quest', c.quest)
    if (c.is === 'active' || c.is === 'started') return p.can('quest', c.quest)
    if (c.is === 'done' || c.is === 'failed' || c.is === 'ended') return p.can('quest end', `${c.quest}/${c.is}`)
    return p.can('quest step', `${c.quest}/${c.is}`)
  },
  advice: () => 'The quest never gets there.',
})
conditionKind('objective', {
  test: (c, s) => s.quests.finished(c.objective),
  describe: (c) => `objective ${c.objective} is done`,
  visit: (c, v) => v.ref('objective', c.objective),
  possible: (c, p) => p.can('objective', c.objective),
  advice: () => 'The quest never gets there, or the objective can’t be finished.',
})
conditionKind('time', {
  test: (c, s) => {
    const [from, to] = c.time
    const h = s.clock.hour
    return from <= to ? h >= from && h < to : h >= from || h < to
  },
  describe: (c) => `between ${clockText(c.time[0])} and ${clockText(c.time[1])}`,
  visit: (c, v) => {
    if (c.time[0] === c.time[1]) v.warn(`The time range ${c.time[0]} to ${c.time[1]} is empty.`)
    if (c.time.some((h) => h < 0 || h > 24)) v.error(`Hours go from 0 to 24, but this range is ${c.time[0]} to ${c.time[1]}.`)
  },
  possible: (c) => c.time[0] !== c.time[1],
})
conditionKind('day', {
  test: (c, s) => inAmount(s.clock.day, c.day),
  describe: (c) => `day ${amount(c.day)}`,
})
conditionKind('weather', {
  test: (c, s) => (typeof c.weather === 'string' ? c.weather === s.clock.weather : c.weather.includes(s.clock.weather)),
  describe: (c) => `the weather is ${typeof c.weather === 'string' ? c.weather : c.weather.join(' or ')}`,
})
conditionKind('inside', {
  test: (c, s) => s.places.isInside(c.inside),
  describe: (c, n) => `at ${n('place', c.inside)}`,
  visit: (c, v) => v.ref('place', c.inside),
})
conditionKind('near', {
  test: (c, s) => s.places.distanceTo(c.near) <= c.meters,
  describe: (c, n) => `within ${c.meters} m of ${n('place', c.near)}`,
  visit: (c, v) => v.ref('place', c.near),
})
conditionKind('found', {
  test: (c, s) => s.places.found.has(c.found) || s.journal.has(c.found),
  describe: (c, n) => `found ${n('place', c.found)}`,
  visit: (c, v) => v.ref('place or codex entry', c.found),
  possible: (c, p) => p.exists('place', c.found) || p.can('codex', c.found),
  advice: () => 'Nothing unlocks it.',
})
conditionKind('bond', {
  test: (c, s) => inAmount(s.people.bond(c.bond), c),
  describe: (c, n) => `bond with ${n('person', c.bond)} ${amount(c)}`,
  visit: (c, v) => v.ref('person', c.bond),
})
conditionKind('standing', {
  test: (c, s) => inAmount(s.people.standing(c.standing), c),
  describe: (c, n) => `standing with ${n('faction', c.standing)} ${amount(c)}`,
  visit: (c, v) => v.ref('faction', c.standing),
})
conditionKind('npc', {
  test: (c, s) => s.people.is(c.npc, c.is),
  describe: (c, n) => `${n('person', c.npc)} is ${c.is}`,
  visit: (c, v) => v.ref('person', c.npc),
})
conditionKind('knows', {
  test: (c, s) => s.people.knows(c.knows, c.deed),
  describe: (c, n) => `${n('person', c.knows)} has heard: ${n('deed', c.deed)}`,
  visit: (c, v) => {
    v.ref('person', c.knows)
    v.ref('deed', c.deed)
    v.wants('deed', c.deed)
  },
  possible: (c, p) => p.can('deed', c.deed),
  advice: () => 'The player can never do that.',
})
conditionKind('seen', {
  test: (c, s) => s.dialogue.seen.has(c.seen),
  describe: (c) => `seen ${c.seen}`,
  visit: (c, v) => v.ref('dialogue node', c.seen),
  possible: (c, p) => p.can('seen', c.seen),
  advice: () => 'Players can never get to that part.',
})
conditionKind('beat', {
  test: (c, s) => s.campaign.is(c.beat, c.is ?? 'done'),
  describe: (c) => `beat ${c.beat} is ${c.is ?? 'done'}`,
  visit: (c, v) => v.ref('beat', c.beat),
})
conditionKind('cycle', {
  test: (c, s) => inAmount(s.campaign.cycle, c.cycle),
  describe: (c) => `finished the story ${amount(c.cycle)} times`,
})
conditionKind('won', {
  test: (c, s) => s.encounters.won.has(c.won),
  describe: (c, n) => `won ${n('encounter', c.won)}`,
  visit: (c, v) => v.ref('encounter', c.won),
  possible: (c, p) => p.used('encounter', c.won),
  advice: () => 'Nothing starts that fight.',
})
conditionKind('chance', {
  test: (c, s) => s.dice.float() < c.chance,
  describe: (c) => `${Math.round(c.chance * 100)}% of the time`,
  visit: (c, v) => {
    if (c.chance <= 0 || c.chance >= 1) v.warn(`A chance of ${c.chance} isn't a chance. Use a number between 0 and 1.`)
  },
  possible: (c) => c.chance > 0,
  certain: (c) => c.chance >= 1,
})
conditionKind('code', {
  test: (c, s) => {
    const fn = s.checks.get(c.code)
    if (!fn)
      throw new Error(`Nothing is registered for the condition { code: '${c.code}' }. Add it with story.checks.set('${c.code}', ...).`)
    return fn(c, s)
  },
  describe: (c) => c.code,
})

export const clockText = (hour: number): string => {
  const h = Math.floor(hour) % 24
  const m = Math.floor((hour % 1) * 60 + 1e-6)
  return `${h}:${String(m).padStart(2, '0')}`
}
