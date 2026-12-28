import { hypot } from '@gf/core'
import { type Condition, testCondition } from './conditions.ts'
import { type Content, contentKind, idOf, type Made, made, type Ref, unknown } from './content.ts'
import type { Effects } from './effects.ts'
import { startValue } from './facts.ts'
import type { Signal } from './signals.ts'
import type { Story } from './story.ts'

/** What has to happen. Each kind is finished by things that happen in play, so quests rarely need code. */
export type Goal =
  | { kind: 'reach'; place: string; before?: boolean }
  | { kind: 'talk'; person: string }
  | { kind: 'defeat'; foe: string; count: number; at?: string }
  | { kind: 'collect'; item: string; count: number }
  /** Hands the items over when the player talks to this person. */
  | { kind: 'deliver'; item: string; count: number; to: string }
  | { kind: 'escort'; person: string; to: string }
  | { kind: 'survive'; seconds: number; at?: string }
  /** Holds until time runs out, or until everything else in the stage is done. */
  | { kind: 'protect'; who: string; seconds?: number }
  | { kind: 'discover'; what: string }
  /** Finished once a fact is no longer what it started as. */
  | { kind: 'decide'; fact: string }
  | { kind: 'until'; when: Condition }
  | { kind: 'signal'; name: string; count: number }

export interface ObjectiveOptions {
  /** Not needed to move on. */
  optional?: boolean
  /** Only part of the quest while this holds. */
  if?: Condition
  /** Leave off the map and compass, for quests where finding the way is the point. */
  unmarked?: boolean
  /** Happens when it's finished. */
  do?: Effects
}
export type Objective = Goal & ObjectiveOptions & { text: string }

export type Next<K extends string> = K | readonly (K | { if: Condition; go: K })[]

export interface StageDef<K extends string = string> {
  /** What the journal says while this is going on. */
  journal: string
  objectives: Readonly<Record<string, Objective>>
  /** How many required objectives are enough. All of them, by default. */
  need?: number
  /** The next stage or an outcome: the first entry that fits. If none does yet, the stage waits. */
  next: Next<K>
  enter?: Effects
  leave?: Effects
  /** Time limit in seconds, and where running out leads. */
  seconds?: number
  late?: K
  /** Where losing someone the player protects or escorts leads. */
  lost?: K
}

export interface OutcomeDef {
  journal?: string
  failed?: boolean
  rewards?: Effects
}

export interface QuestDef<S extends string = string, O extends string = string> {
  id: string
  name: string
  summary?: string
  kind?: 'main' | 'side' | 'errand' | 'hunt' | (string & {})
  giver?: Ref<'person'>
  /** Suggested level, for the journal and for scaling. */
  level?: number
  /** Can't be offered until this holds. */
  if?: Condition
  /** Starts by itself as soon as it's available. */
  auto?: boolean
  /** Hours after finishing until it can be done again. */
  repeat?: number
  /** Ends the quest early, whatever stage it's in. */
  fails?: readonly { if: Condition; go: O }[]
  start: S
  stages: Readonly<Record<S, StageDef<S | O>>>
  outcomes: Readonly<Record<O, OutcomeDef>>
}

export function defineQuest<const S extends string, const O extends string>(
  quest: Omit<QuestDef, 'start' | 'stages' | 'outcomes' | 'fails'> & {
    start: NoInfer<S>
    stages: Readonly<Record<S, StageDef<NoInfer<S> | NoInfer<O>>>>
    outcomes: Readonly<Record<O, OutcomeDef>>
    fails?: readonly { if: Condition; go: NoInfer<O> }[]
  },
): Made<'quest', QuestDef<S, O>> {
  return made('quest', quest as unknown as QuestDef<S, O>)
}

export type QuestState = 'locked' | 'available' | 'active' | 'done' | 'failed'

/**
 * Check on a quest: a state, one of its stages (while it's the current one), or
 * one of its outcomes. 'started' is anything but untouched, and 'ended' is done or failed.
 */
export function questIs<S extends string = string, O extends string = string>(
  quest: string | (Pick<QuestDef<S, O>, 'id' | 'stages' | 'outcomes'> & Ref<'quest'>),
  is: QuestState | 'started' | 'ended' | NoInfer<S> | NoInfer<O>,
): Condition {
  return { quest: idOf(quest as Ref), is }
}
export function objectiveDone<S extends string, O extends string>(
  quest: string | (Pick<QuestDef<S, O>, 'id' | 'stages' | 'outcomes'> & Ref<'quest'>),
  stage: NoInfer<S>,
  objective: string,
): Condition {
  return { objective: `${idOf(quest as Ref)}/${stage}/${objective}` }
}

// --- writing objectives ---

const objective = (goal: Goal, text: string, o: ObjectiveOptions = {}): Objective => ({ ...goal, text, ...o })

/** With `before`, it also counts if the player has been there before the quest asked. */
export const reach = (place: Ref<'place'>, text: string, o: ObjectiveOptions & { before?: boolean } = {}) => {
  const { before, ...rest } = o
  return objective({ kind: 'reach', place: idOf(place), before }, text, rest)
}
export const talk = (person: Ref<'person'>, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'talk', person: idOf(person) }, text, o)
/**
 * `foe` is an enemy id or tag, such as 'wolf' or 'undead'. Whoever comes early
 * and wins isn't stuck: enemies that can't come back count if they were beaten
 * before the quest asked, as far as the ones still to come aren't enough.
 */
export const defeat = (foe: Ref<'foe'>, count: number, text: string, o: ObjectiveOptions & { at?: Ref<'place'> } = {}) => {
  const { at, ...rest } = o
  return objective({ kind: 'defeat', foe: idOf(foe), count, at: at === undefined ? undefined : idOf(at) }, text, rest)
}
export const collect = (item: Ref<'item'>, count: number, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'collect', item: idOf(item), count }, text, o)
export const deliver = (item: Ref<'item'>, count: number, to: Ref<'person'>, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'deliver', item: idOf(item), count, to: idOf(to) }, text, o)
export const escort = (person: Ref<'person'>, to: Ref<'place'>, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'escort', person: idOf(person), to: idOf(to) }, text, o)
export const survive = (seconds: number, text: string, o: ObjectiveOptions & { at?: Ref<'place'> } = {}) => {
  const { at, ...rest } = o
  return objective({ kind: 'survive', seconds, at: at === undefined ? undefined : idOf(at) }, text, rest)
}
export const protect = (who: Ref<'person'>, text: string, o: ObjectiveOptions & { seconds?: number } = {}) => {
  const { seconds, ...rest } = o
  return objective({ kind: 'protect', who: idOf(who), seconds }, text, rest)
}
export const discover = (what: Ref<'place' | 'codex'>, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'discover', what: idOf(what) }, text, o)
/** Done once the player has settled a question: `decide(facts.ref('gate'), 'Choose what to do with the gate')`. */
export const decide = (fact: Ref<'fact'>, text: string, o?: ObjectiveOptions) => objective({ kind: 'decide', fact: idOf(fact) }, text, o)
export const until = (when: Condition, text: string, o?: ObjectiveOptions) => objective({ kind: 'until', when }, text, o)
/** Counts custom signals from game code or `sendSignal`. */
export const signal = (name: string, count: number, text: string, o?: ObjectiveOptions) =>
  objective({ kind: 'signal', name, count }, text, o)

// --- validation and translation ---

declare module './content.ts' {
  interface ContentKinds {
    quest: QuestDef<any, any>
  }
}
export const nextList = <K extends string>(n: Next<K>): { go: K; if?: Condition }[] =>
  (typeof n === 'string' ? [n] : (n as readonly (K | { if: Condition; go: K })[])).map((x) => (typeof x === 'string' ? { go: x } : x))

contentKind('quest', {
  noun: 'quest',
  visit: (raw, v) => {
    const q = raw as QuestDef
    v.ref('person', q.giver)
    v.condition(q.if)
    const step = (k: string | undefined) => {
      if (k === undefined || k in q.stages || k in q.outcomes) return
      v.error(unknown('stage or outcome of this quest', k, [...Object.keys(q.stages), ...Object.keys(q.outcomes)]))
    }
    if (!(q.start in q.stages)) v.error(unknown('stage of this quest', q.start, Object.keys(q.stages)))
    for (const name of [...Object.keys(q.stages), ...Object.keys(q.outcomes)]) {
      if (reserved.has(name)) v.error(`"${name}" is a quest state, so a stage or outcome can't use it as a name.`)
      if (name in q.stages && name in q.outcomes) v.error(`"${name}" is both a stage and an outcome.`)
    }
    if (q.auto) v.can('quest', q.id)
    q.fails?.forEach((f) => {
      v.at('fails', () => {
        v.condition(f.if)
        step(f.go)
      })
    })
    for (const [name, s] of Object.entries(q.stages)) {
      v.at(`stage ${name}`, () => {
        const next = nextList(s.next)
        for (const n of next) {
          step(n.go)
          v.condition(n.if)
        }
        step(s.late)
        step(s.lost)
        v.effects(s.enter)
        v.effects(s.leave)
        if (s.seconds !== undefined && s.late === undefined)
          v.error('There is a time limit but no `late`, so running out of time does nothing.')
        const required = Object.values(s.objectives).filter((o) => !o.optional)
        if (s.need !== undefined && s.need > required.length)
          v.error(`This needs ${s.need} objectives but only has ${required.length} that count.`)
        const guards = required.some((o) => o.kind === 'escort' || o.kind === 'protect')
        if (guards && s.lost === undefined && !Object.values(q.outcomes).some((o) => o.failed)) {
          v.warn('Someone here can be lost, but the quest has no failed outcome. Add one, or say where `lost` leads.')
        }
        for (const [id, o] of Object.entries(s.objectives)) v.at(id, () => visitObjective(o, v))
      })
    }
    for (const [name, o] of Object.entries(q.outcomes)) v.at(`outcome ${name}`, () => v.effects(o.rewards))
  },
  strings: (raw, add) => {
    const q = raw as QuestDef
    add(`quest.${q.id}.name`, q.name)
    if (q.summary) add(`quest.${q.id}.summary`, q.summary)
    for (const [name, s] of Object.entries(q.stages)) {
      add(`quest.${q.id}.${name}`, s.journal)
      for (const [id, o] of Object.entries(s.objectives)) add(`quest.${q.id}.${name}.${id}`, o.text)
    }
    for (const [name, o] of Object.entries(q.outcomes)) if (o.journal) add(`quest.${q.id}.${name}`, o.journal)
  },
})
const reserved = new Set(['locked', 'available', 'active', 'done', 'failed', 'started', 'ended'])

function visitObjective(o: Objective, v: import('./content.ts').Visitor) {
  v.condition(o.if)
  v.effects(o.do)
  if ('count' in o && !(o.count > 0)) v.error(`The count is ${o.count}, so there is nothing to do.`)
  if (o.kind === 'reach') v.ref('place', o.place)
  else if (o.kind === 'talk') v.ref('person', o.person)
  else if (o.kind === 'defeat') {
    v.ref('foe', o.foe)
    v.ref('place', o.at)
    v.wants('foe', o.foe)
  } else if (o.kind === 'collect' || o.kind === 'deliver') {
    v.ref('item', o.item)
    v.wants('item', o.item, o.count)
    if (o.kind === 'deliver') v.ref('person', o.to)
  } else if (o.kind === 'escort') {
    v.ref('person', o.person)
    v.ref('place', o.to)
  } else if (o.kind === 'survive') v.ref('place', o.at)
  else if (o.kind === 'discover') v.ref('place or codex entry', o.what)
  else if (o.kind === 'decide') {
    v.ref('fact', o.fact)
    v.wants('fact', o.fact)
  } else if (o.kind === 'until') v.condition(o.when)
  else if (o.kind === 'signal') v.wants('signal', o.name)
}

// --- running ---

interface Progress {
  state: 'active' | 'done' | 'failed'
  stage: string
  outcome: string | null
  /** Count toward each objective of the current stage. */
  counts: Record<string, number>
  /** Finished objectives, as 'stage/objective', for the whole quest. */
  finished: string[]
  /** Seconds in the current stage. */
  time: number
  /** Stages passed through, oldest first. */
  path: string[]
  endedAt: number
  timesDone: number
}

export interface ObjectiveView {
  id: string
  text: string
  done: boolean
  optional: boolean
  have: number
  need: number
}
/** Everything a journal or HUD needs to show about a quest. */
export interface QuestView {
  id: string
  name: string
  summary: string
  kind: string
  level: number | null
  state: QuestState
  stage: string | null
  outcome: string | null
  /** The story so far, oldest first. */
  journal: { text: string; current: boolean }[]
  objectives: ObjectiveView[]
  timeLeft: number | null
  tracked: boolean
}
export interface QuestMarker {
  quest: string
  objective: string
  text: string
  optional: boolean
  x: number
  z: number
  /** An area to search rather than an exact spot. Zero for a point. */
  radius: number
  /** Whoever it's about, if it's someone. */
  person: string | null
}

/** Tracks every quest. Signals and changes to the story move them along. */
export class Quests {
  /** The quest shown on the HUD. */
  tracked: string | null = null
  private readonly story: Story
  private readonly content: Content
  private readonly progress = new Map<string, Progress>()

  constructor(story: Story) {
    this.story = story
    this.content = story.content
  }

  state(ref: Ref<'quest'>): QuestState {
    const def = this.content.get('quest', ref)
    const p = this.progress.get(def.id)
    if (p?.state === 'active') return 'active'
    if (p && (def.repeat === undefined || this.story.clock.total - p.endedAt < def.repeat)) return p.state
    return testCondition(def.if, this.story) ? 'available' : 'locked'
  }
  is(ref: Ref<'quest'>, what: string): boolean {
    const p = this.progress.get(idOf(ref))
    if (what === 'started') return p !== undefined
    if (what === 'ended') return p !== undefined && p.state !== 'active'
    const state = this.state(ref)
    if (what === state) return true
    if (reserved.has(what) || !p) return false
    return p.state === 'active' ? p.stage === what : p.outcome === what
  }
  stage(ref: Ref<'quest'>): string | null {
    const p = this.progress.get(idOf(ref))
    return p?.state === 'active' ? p.stage : null
  }
  outcome(ref: Ref<'quest'>): string | null {
    return this.progress.get(idOf(ref))?.outcome ?? null
  }
  /** Whether an objective ('quest/stage/objective') has been finished. */
  finished(path: string): boolean {
    const [quest, stage, id] = path.split('/')
    return this.progress.get(quest)?.finished.includes(`${stage}/${id}`) === true
  }
  get active(): string[] {
    return [...this.progress].filter(([, p]) => p.state === 'active').map(([id]) => id)
  }

  /** Begin a quest. Returns false if it isn't available. */
  start(ref: Ref<'quest'>): boolean {
    const def = this.content.get('quest', ref) as QuestDef
    if (this.state(def.id) !== 'available') return false
    const before = this.progress.get(def.id)
    const p: Progress = {
      state: 'active',
      stage: def.start,
      outcome: null,
      counts: {},
      finished: [],
      time: 0,
      path: [],
      endedAt: 0,
      timesDone: before?.timesDone ?? 0,
    }
    this.progress.set(def.id, p)
    if (!this.tracked || (def.kind === 'main' && this.content.get('quest', this.tracked).kind !== 'main')) this.tracked = def.id
    this.changed(def.id, 'started')
    this.begin(def, p)
    return true
  }

  /** End a quest with one of its outcomes. */
  finish(ref: Ref<'quest'>, outcome?: string) {
    const def = this.content.get('quest', ref) as QuestDef
    const p = this.progress.get(def.id)
    if (p?.state !== 'active') return
    const name = outcome ?? Object.keys(def.outcomes)[0]
    const o = def.outcomes[name]
    if (!o) throw new Error(unknown(`outcome of "${def.id}"`, name, Object.keys(def.outcomes)))
    this.end(def, p, name, o.failed ? 'failed' : 'done')
    this.story.apply(o.rewards)
  }
  /** Give up on a quest. It can't be taken again unless it repeats. */
  abandon(ref: Ref<'quest'>) {
    const def = this.content.get('quest', ref) as QuestDef
    const p = this.progress.get(def.id)
    if (p?.state === 'active') this.end(def, p, null, 'failed')
  }
  /** Jump to a stage or an outcome. */
  advance(ref: Ref<'quest'>, to: string) {
    const def = this.content.get('quest', ref) as QuestDef
    const p = this.progress.get(def.id)
    if (p?.state === 'active') this.go(def, p, to)
  }
  /** Finish one objective by hand: 'quest/stage/objective'. */
  complete(path: string) {
    const [quest, stage, id] = path.split('/')
    const def = this.content.get('quest', quest) as QuestDef
    const p = this.progress.get(quest)
    if (p?.state === 'active' && p.stage === stage && def.stages[stage].objectives[id]) this.tick(def, p, id)
  }

  /** @internal */
  _signal(s: Signal) {
    const { places } = this.story
    for (const id of this.active) {
      const def = this.content.get('quest', id) as QuestDef
      const p = this.progress.get(id) as Progress
      const stage = p.stage
      for (const [key, o] of Object.entries(def.stages[stage]?.objectives ?? {})) {
        // An earlier objective may have ended the stage or the quest.
        if (p.state !== 'active' || p.stage !== stage) break
        if (p.finished.includes(`${stage}/${key}`) || !testCondition(o.if, this.story)) continue
        if (o.kind === 'reach' && s.type === 'reach' && s.place === o.place) this.tick(def, p, key)
        else if (o.kind === 'talk' && s.type === 'talk' && s.person === o.person) this.tick(def, p, key)
        else if (o.kind === 'defeat' && s.type === 'defeat' && (s.what === o.foe || s.tags?.includes(o.foe))) {
          if (o.at === undefined || places.isInside(o.at)) this.count(def, p, key, 1, o.count)
        } else if (o.kind === 'deliver' && s.type === 'talk' && s.person === o.to) {
          if (this.story.items.count(o.item) >= o.count) {
            this.story.items.take(o.item, o.count)
            this.tick(def, p, key)
          }
        } else if (o.kind === 'escort' && s.type === 'escorted' && s.person === o.person && s.place === o.to) this.tick(def, p, key)
        else if (o.kind === 'signal' && s.type === 'custom' && s.name === o.name) this.count(def, p, key, s.amount ?? 1, o.count)
        else if (
          (o.kind === 'escort' || o.kind === 'protect') &&
          s.type === 'lost' &&
          s.what === (o.kind === 'escort' ? o.person : o.who)
        ) {
          this.lose(def, p)
          break
        }
      }
    }
  }

  /** @internal Count time for timers and objectives that last. */
  _tick(dt: number) {
    for (const id of this.active) {
      const def = this.content.get('quest', id) as QuestDef
      const p = this.progress.get(id) as Progress
      const s = def.stages[p.stage]
      p.time += dt
      if (s.seconds !== undefined && s.late !== undefined && p.time >= s.seconds) {
        this.go(def, p, s.late)
        continue
      }
      for (const key in s.objectives) {
        const o = s.objectives[key]
        const lasts = o.kind === 'survive' ? o.seconds : o.kind === 'protect' ? o.seconds : undefined
        if (lasts === undefined || p.finished.includes(`${p.stage}/${key}`) || !testCondition(o.if, this.story)) continue
        if (o.kind === 'survive' && o.at !== undefined && !this.story.places.isInside(o.at)) continue
        this.count(def, p, key, dt, lasts)
        if (p.state !== 'active') break
      }
    }
  }

  /** @internal Re-check everything that depends on the state of the story rather than on an event. */
  _settle() {
    for (const def of this.content.all('quest') as readonly QuestDef[]) {
      if (def.auto && this.state(def.id) === 'available') this.start(def.id)
      const p = this.progress.get(def.id)
      if (p?.state !== 'active') continue
      const fail = def.fails?.find((f) => testCondition(f.if, this.story))
      if (fail) {
        this.finish(def.id, fail.go)
        continue
      }
      const stage = p.stage
      for (const [key, o] of Object.entries(def.stages[stage].objectives)) {
        if (p.state !== 'active' || p.stage !== stage) break
        const name = `${stage}/${key}`
        if (!testCondition(o.if, this.story)) continue
        if (o.kind === 'collect') {
          // Carrying it is what counts, so dropping some takes the objective back.
          const have = Math.min(o.count, this.story.items.count(o.item))
          const was = p.finished.includes(name)
          if (have !== (p.counts[key] ?? 0)) {
            p.counts[key] = have
            this.changed(def.id, 'progress', key)
          }
          if (have >= o.count && !was) this.tick(def, p, key)
          else if (have < o.count && was) p.finished.splice(p.finished.indexOf(name), 1)
        } else if (!p.finished.includes(name) && this.alreadyDone(o, p.counts[key] ?? 0)) this.tick(def, p, key)
      }
      if (p.state === 'active' && p.stage === stage) this.tryNext(def, p)
    }
  }

  private alreadyDone(o: Objective, have: number): boolean {
    const s = this.story
    if (o.kind === 'reach') return s.places.isInside(o.place) || (o.before === true && s.places.found.has(o.place))
    if (o.kind === 'defeat') return have >= o.count
    if (o.kind === 'discover') return s.places.found.has(o.what) || s.journal.has(o.what)
    if (o.kind === 'decide') {
      for (const book of this.content.all('facts')) if (o.fact in book.specs) return s.facts.get(o.fact) !== startValue(book.specs[o.fact])
      return false
    }
    if (o.kind === 'until') return testCondition(o.when, s)
    return false
  }

  private count(def: QuestDef, p: Progress, key: string, by: number, need: number) {
    const before = p.counts[key] ?? 0
    p.counts[key] = Math.min(need, before + by)
    if (p.counts[key] >= need) this.tick(def, p, key)
    // Whole steps only, or a timer would announce itself sixty times a second.
    else if (Math.floor(p.counts[key]) !== Math.floor(before)) this.changed(def.id, 'progress', key)
  }

  private tick(def: QuestDef, p: Progress, key: string) {
    const name = `${p.stage}/${key}`
    if (p.finished.includes(name)) return
    p.finished.push(name)
    this.changed(def.id, 'objective', key)
    this.story.apply(def.stages[p.stage]?.objectives[key]?.do)
    if (p.state === 'active') this.tryNext(def, p)
  }

  private tryNext(def: QuestDef, p: Progress) {
    const s = def.stages[p.stage]
    const required = Object.entries(s.objectives).filter(([, o]) => !o.optional && testCondition(o.if, this.story))
    const isDone = (key: string) => p.finished.includes(`${p.stage}/${key}`)
    // Open-ended protection holds as long as there's something else left to do.
    const open = required.filter(([, o]) => o.kind === 'protect' && o.seconds === undefined)
    const rest = required.filter((r) => !open.includes(r))
    const done = rest.filter(([key]) => isDone(key)).length
    if (done < (s.need ?? rest.length)) return
    const next = nextList(s.next).find((n) => testCondition(n.if, this.story))
    if (!next) return
    for (const [key] of open) if (!isDone(key)) p.finished.push(`${p.stage}/${key}`)
    this.go(def, p, next.go)
  }

  private go(def: QuestDef, p: Progress, to: string) {
    const from = p.stage
    this.story.apply(def.stages[from]?.leave)
    if (p.state !== 'active' || p.stage !== from) return
    if (to in def.stages) this.enter(def, p, to)
    else this.finish(def.id, to)
  }

  private enter(def: QuestDef, p: Progress, stage: string) {
    p.path.push(p.stage)
    p.stage = stage
    this.begin(def, p)
  }
  private begin(def: QuestDef, p: Progress) {
    const { stage } = p
    p.counts = {}
    p.time = 0
    // A stage that comes around again starts over.
    p.finished = p.finished.filter((f) => !f.startsWith(`${stage}/`))
    for (const [key, o] of Object.entries(def.stages[stage].objectives)) {
      const foes = o.kind === 'defeat' ? this.story.encounters._tally(o.foe, o.at) : null
      const had = foes && o.kind === 'defeat' ? Math.min(foes.gone, o.count - foes.coming) : 0
      if (had > 0) p.counts[key] = had
    }
    this.changed(def.id, 'stage')
    this.story.apply(def.stages[stage].enter)
    this.story.touch()
  }

  private lose(def: QuestDef, p: Progress) {
    const to = def.stages[p.stage].lost ?? Object.keys(def.outcomes).find((k) => def.outcomes[k].failed)
    if (to !== undefined) this.go(def, p, to)
    else this.end(def, p, null, 'failed')
  }

  private end(def: QuestDef, p: Progress, outcome: string | null, state: 'done' | 'failed') {
    p.path.push(p.stage)
    p.state = state
    p.outcome = outcome
    p.endedAt = this.story.clock.total
    if (state === 'done') p.timesDone++
    if (this.tracked === def.id) {
      const rest = this.active
      this.tracked = rest.find((id) => this.content.get('quest', id).kind === 'main') ?? rest[0] ?? null
    }
    this.changed(def.id, state)
  }

  private changed(quest: string, change: QuestChange, objectiveId?: string) {
    this.story.touch()
    this.story.events.emit('story:quest', { quest, change, objective: objectiveId, view: this.view(quest) })
  }

  // --- views ---

  view(ref: Ref<'quest'>): QuestView {
    const def = this.content.get('quest', ref) as QuestDef
    const p = this.progress.get(def.id)
    const { story } = this
    const text = (key: string, fallback: string) => story.say(`quest.${def.id}.${key}`, fallback)
    const journal: QuestView['journal'] = []
    for (const stage of p?.path ?? []) if (def.stages[stage]) journal.push({ text: text(stage, def.stages[stage].journal), current: false })
    if (p?.state === 'active' && p.stage) journal.push({ text: text(p.stage, def.stages[p.stage].journal), current: true })
    const ending = p?.outcome ? def.outcomes[p.outcome]?.journal : undefined
    if (p?.outcome && ending) journal.push({ text: text(p.outcome, ending), current: true })
    const stage = p?.state === 'active' && p.stage ? def.stages[p.stage] : undefined
    const objectives = Object.entries(stage?.objectives ?? {})
      .filter(([, o]) => testCondition(o.if, story))
      .map(([id, o]): ObjectiveView => {
        const need =
          'count' in o && o.kind !== 'deliver' ? o.count : o.kind === 'survive' ? o.seconds : o.kind === 'protect' ? (o.seconds ?? 1) : 1
        const done = p?.finished.includes(`${p.stage}/${id}`) === true
        return {
          id,
          text: text(`${p?.stage}.${id}`, o.text),
          done,
          optional: o.optional === true,
          have: done ? need : Math.floor(p?.counts[id] ?? 0),
          need,
        }
      })
    return {
      id: def.id,
      name: text('name', def.name),
      summary: def.summary ? text('summary', def.summary) : '',
      kind: def.kind ?? 'side',
      level: def.level ?? null,
      state: this.state(def.id),
      stage: p?.state === 'active' ? p.stage : null,
      outcome: p?.outcome ?? null,
      journal,
      objectives,
      timeLeft: stage?.seconds === undefined ? null : Math.max(0, stage.seconds - (p?.time ?? 0)),
      tracked: this.tracked === def.id,
    }
  }

  /** Where the player could go to make progress, for the map and compass. */
  markers(which: 'tracked' | 'all' = 'tracked'): QuestMarker[] {
    const { places, people } = this.story
    const out: QuestMarker[] = []
    for (const id of this.active) {
      if (which === 'tracked' && id !== this.tracked) continue
      const def = this.content.get('quest', id) as QuestDef
      const p = this.progress.get(id) as Progress
      for (const [key, o] of Object.entries(def.stages[p.stage].objectives)) {
        if (o.unmarked || p.finished.includes(`${p.stage}/${key}`) || !testCondition(o.if, this.story)) continue
        const person = o.kind === 'talk' ? o.person : o.kind === 'deliver' ? o.to : o.kind === 'protect' ? o.who : null
        const place =
          o.kind === 'reach'
            ? o.place
            : o.kind === 'escort'
              ? o.to
              : o.kind === 'defeat'
                ? (o.at ?? this.fightWith(o.foe))
                : o.kind === 'survive'
                  ? (o.at ?? null)
                  : o.kind === 'discover'
                    ? o.what
                    : null
        const base = {
          quest: id,
          objective: key,
          text: this.story.say(`quest.${id}.${p.stage}.${key}`, o.text),
          optional: o.optional === true,
        }
        const at = person ? people.position(person) : null
        if (at) out.push({ ...base, x: at.x, z: at.z, radius: 0, person: person ?? null })
        else if (place && this.content.has('place', place)) {
          const c = o.kind === 'escort' ? places.standAt(place) : places.positionOf(place)
          out.push({ ...base, x: c.x, z: c.z, radius: o.kind === 'escort' ? 0 : this.content.get('place', place).radius, person: null })
        }
      }
    }
    return out
  }

  /** The nearest place where a fight with this enemy is going on or can begin. */
  private fightWith(foe: string): string | null {
    const { encounters, places } = this.story
    const open = encounters._tally(foe)?.fights.filter((f) => encounters.isActive(f.id) || testCondition(f.if, this.story)) ?? []
    let [best, near]: [string | null, number] = [null, Number.POSITIVE_INFINITY]
    for (const f of open) {
      const at = places.positionOf(f.at)
      const far = hypot(at.x - places.player.x, at.z - places.player.z)
      if (far < near) [best, near] = [idOf(f.at), far]
    }
    return best
  }

  /** @internal Objectives still open in active quests, for the simulator. */
  _open(): { quest: string; stage: string; id: string; objective: Objective; have: number }[] {
    return this.active.flatMap((quest) => {
      const p = this.progress.get(quest) as Progress
      const stage = (this.content.get('quest', quest) as QuestDef).stages[p.stage]
      return Object.entries(stage.objectives)
        .filter(([id, o]) => !p.finished.includes(`${p.stage}/${id}`) && testCondition(o.if, this.story))
        .map(([id, o]) => ({ quest, stage: p.stage, id, objective: o, have: p.counts[id] ?? 0 }))
    })
  }

  reset() {
    this.progress.clear()
    this.tracked = null
  }
  save() {
    return { tracked: this.tracked, progress: Object.fromEntries(this.progress) }
  }
  /** Quests and stages that no longer exist are dropped or restarted, so old saves keep working. */
  load(d: ReturnType<Quests['save']>) {
    this.reset()
    for (const [id, saved] of Object.entries(d.progress)) {
      const def = this.content.find('quest', id) as QuestDef | undefined
      if (!def) continue
      const p = structuredClone(saved)
      this.progress.set(id, p)
      if (p.state === 'active' && !(p.stage in def.stages)) {
        p.stage = def.start
        p.path = []
        this.begin(def, p)
      }
    }
    this.tracked = d.tracked && this.progress.has(d.tracked) ? d.tracked : null
  }
}

export type QuestChange = 'started' | 'stage' | 'objective' | 'progress' | 'done' | 'failed'

declare module '@gf/core' {
  interface GameEvents {
    'story:quest': { quest: string; change: QuestChange; objective?: string; view: QuestView }
  }
}
