import { clamp, tune } from '@gf/core'
import { type Condition, testCondition } from './conditions.ts'
import { type Content, contentKind, idOf, type Made, made, type Ref } from './content.ts'
import type { Effects } from './effects.ts'
import type { PlaceKind, Point } from './places.ts'
import type { Signal } from './signals.ts'
import type { Story } from './story.ts'

/** Where enemies come from, relative to the player: ahead, behind, the edge of the arena, or a named place. */
export type SpawnFrom = 'around' | 'ahead' | 'behind' | 'edge' | 'above' | 'ground' | Ref<'place'>

export interface Wave {
  /** Enemies by id: `{ wolf: 3, alpha: 1 }`. */
  spawn: Readonly<Record<string, number>>
  /**
   * What brings this wave on: so many left from before, so many seconds since
   * the last one, or a condition. Whichever comes first. By default, it waits
   * until everything before it is defeated.
   */
  when?: { left?: number; seconds?: number; if?: Condition }
  from?: SpawnFrom
  /** Happens as the wave arrives. */
  do?: Effects
}

export interface EncounterDef {
  id: string
  name?: string
  at: Ref<'place'>
  /** 'enter' starts when the player arrives. 'manual' waits for `startFight` or for a beat that names it. */
  trigger?: 'enter' | 'manual'
  if?: Condition
  waves: readonly Wave[]
  /** Hours until it can happen again. Without this, it happens once. */
  repeat?: number
  /** Keep the fight in one place. `lock` closes the way out until it's over. */
  arena?: { radius: number; lock?: boolean }
  music?: string
  /** Enemy level. 'player' matches the player's; a number is fixed. Defaults to the enemy's own. */
  level?: number | 'player'
  /** More or fewer enemies with difficulty. Single enemies, such as bosses, never multiply. */
  scale?: boolean
  rewards?: Effects
}

/** Something that can happen to a traveler: a stray animal, a merchant with a broken cart, a sudden storm. */
export interface WorldEventDef {
  id: string
  name?: string
  where?: {
    /** Kinds of place it fits. Anywhere without a name counts as 'wild'. */
    kinds?: readonly PlaceKind[]
    places?: readonly Ref<'place'>[]
    /** At least this many meters from anywhere safe. */
    away?: number
  }
  if?: Condition
  /** How often it's picked compared to others. 1 by default. */
  weight?: number
  /** Hours before it can happen again. */
  cooldown?: number
  once?: boolean
  fight?: Readonly<Record<string, number>>
  scene?: Ref<'scene'>
  talk?: Ref<'dialogue'>
  do?: Effects
}

export const defineEncounter = (encounter: EncounterDef): Made<'encounter', EncounterDef> => made('encounter', encounter)
export const defineWorldEvent = (event: WorldEventDef): Made<'worldEvent', WorldEventDef> => made('worldEvent', event)

declare module './content.ts' {
  interface ContentKinds {
    encounter: EncounterDef
    worldEvent: WorldEventDef
  }
}
type Visit = import('./content.ts').Visitor
const visitSpawn = (spawn: Readonly<Record<string, number>>, v: Visit) => {
  for (const [foe, n] of Object.entries(spawn)) {
    v.ref('foe', foe)
    v.can('foe', foe, n)
    if (!(n > 0)) v.error(`This spawns ${n} of "${foe}".`)
  }
}
contentKind('encounter', {
  noun: 'encounter',
  visit: (e, v) => {
    v.ref('place', e.at)
    v.condition(e.if)
    v.effects(e.rewards)
    if (e.waves.length === 0) v.error('An encounter needs at least one wave.')
    e.waves.forEach((w, i) => {
      v.at(`wave ${i + 1}`, () => {
        visitSpawn(w.spawn, v)
        v.condition(w.when?.if)
        v.effects(w.do)
        if (w.from !== undefined && !(typeof w.from === 'string' && directions.has(w.from))) v.ref('place', w.from as Ref)
        if (i === 0 && w.when?.left !== undefined) v.warn('The first wave has nothing before it, so `left` has no effect.')
      })
    })
  },
  strings: (e, add) => {
    if (e.name) add(`encounter.${e.id}.name`, e.name)
  },
  unused: (e) =>
    e.trigger === 'manual' ? 'Nothing starts this fight. Use `startFight(...)`, or let it start when the player arrives.' : null,
})
contentKind('worldEvent', {
  noun: 'world event',
  visit: (e, v) => {
    for (const p of e.where?.places ?? []) v.ref('place', p)
    v.condition(e.if)
    v.ref('scene', e.scene)
    if (e.scene) v.can('scene', idOf(e.scene))
    v.ref('dialogue', e.talk)
    if (e.talk) v.can('dialogue', idOf(e.talk))
    v.effects(e.do)
    if (e.fight) visitSpawn(e.fight, v)
    if (!e.fight && !e.scene && !e.talk && !e.do) v.error('Nothing happens in this event. Give it a fight, scene, talk, or do.')
  },
  strings: (e, add) => {
    if (e.name) add(`worldEvent.${e.id}.name`, e.name)
  },
})
const directions = new Set(['around', 'ahead', 'behind', 'edge', 'above', 'ground'])

/** A request to create enemies. Give each one an `Actor` with this encounter's id, so its defeat counts. */
export interface SpawnRequest {
  encounter: string
  enemy: string
  count: number
  /** Null means the enemy's own level. */
  level: number | null
  from: string
  /** Center of the fight, and how far from it they may appear. */
  x: number
  z: number
  radius: number
}

interface Fight {
  wave: number
  /** Enemies spawned and not yet defeated, by kind. */
  left: Record<string, number>
  /** Seconds since the last wave. */
  age: number
  /** Seconds in total. */
  time: number
  /** Set for fights made up on the spot by world events. */
  waves?: Wave[]
  at: { place: string | null; x: number; z: number; radius: number }
}
export interface FightView {
  id: string
  name: string
  wave: number
  waves: number
  left: number
  arena: { x: number; z: number; radius: number; locked: boolean } | null
}

/** Starts fights, sends their waves, and knows when they're over. */
export class Encounters {
  /** Encounters the player has beaten at least once. */
  readonly won = new Set<string>()
  /** Fights that were called off, because the player fell or got away. They start again when the player comes back. */
  readonly unfinished = new Set<string>()
  private readonly story: Story
  private readonly content: Content
  private readonly fights = new Map<string, Fight>()
  private readonly endedAt = new Map<string, number>()
  private made = 0

  constructor(story: Story) {
    this.story = story
    this.content = story.content
  }

  get active(): string[] {
    return [...this.fights.keys()]
  }
  isActive(ref: Ref<'encounter'>): boolean {
    return this.fights.has(idOf(ref))
  }
  /**
   * @internal Enemies of one kind, by id or tag, in everything the story has
   * written down: how many are beaten for good, how many are still to come, and
   * the next fight that has them. Null if no fight does, so they must come from
   * the game's own code.
   */
  _tally(foe: string, at?: string): { gone: number; coming: number; next: EncounterDef | null } | null {
    const { content } = this
    const counts = (spawn: Readonly<Record<string, number>>) => {
      let n = 0
      for (const [kind, many] of Object.entries(spawn)) {
        const tags = (content.find('foe' as never, kind) as { tags?: readonly string[] } | undefined)?.tags
        if (kind === foe || tags?.includes(foe)) n += many
      }
      return n
    }
    let [gone, coming, known] = [0, 0, false]
    let next: EncounterDef | null = null
    for (const def of content.all('encounter')) {
      if (at !== undefined && idOf(def.at) !== at) continue
      const waves = def.waves.map((w) => counts(w.spawn))
      const all = waves.reduce((a, b) => a + b, 0)
      if (all === 0) continue
      known = true
      const f = this.fights.get(def.id)
      const over = this.won.has(def.id) && !f
      const rest = over ? 0 : f ? counts(f.left) + waves.slice(f.wave).reduce((a, b) => a + b, 0) : all
      gone += Math.max(0, all - rest)
      coming += def.repeat === undefined ? rest : Number.POSITIVE_INFINITY
      if (rest > 0 || def.repeat !== undefined) next ??= def
    }
    for (const e of content.all('worldEvent')) if (e.fight && counts(e.fight) > 0) [known, coming] = [true, Number.POSITIVE_INFINITY]
    return known ? { gone, coming, next } : null
  }
  /** Enemies still standing in one fight, or in all of them. */
  left(ref?: Ref<'encounter'>): number {
    let n = 0
    for (const [id, f] of this.fights) if (ref === undefined || id === idOf(ref)) n += sum(f.left)
    return n
  }

  /** Begin a fight. Returns false if it's already going or its condition doesn't hold. */
  start(ref: Ref<'encounter'>): boolean {
    const def = this.content.get('encounter', ref)
    if (this.fights.has(def.id) || !testCondition(def.if, this.story)) return false
    this.unfinished.delete(def.id)
    const c = this.story.places.positionOf(def.at)
    const radius = def.arena?.radius ?? this.content.get('place', def.at).radius
    this.begin(def.id, { wave: 0, left: {}, age: 0, time: 0, at: { place: idOf(def.at), ...c, radius } })
    return true
  }
  /** Begin a fight that isn't written down anywhere, for example an ambush. Returns its id. */
  improvise(spawn: Readonly<Record<string, number>>, o: { name?: string; at?: Point; radius?: number; from?: SpawnFrom } = {}): string {
    const id = `${o.name ?? 'ambush'}#${++this.made}`
    const at = o.at ?? this.story.places.player
    this.begin(id, {
      wave: 0,
      left: {},
      age: 0,
      time: 0,
      waves: [{ spawn, from: o.from }],
      at: { place: null, x: at.x, z: at.z, radius: o.radius ?? 18 },
    })
    return id
  }
  /**
   * Call off a fight without winning it, as when the player falls or gets away.
   * It begins again when they come back, unless `again` is false.
   */
  cancel(ref: Ref<'encounter'>, again = true) {
    const id = idOf(ref)
    const was = this.fights.delete(id)
    if (!again) this.unfinished.delete(id)
    else if (was && this.content.has('encounter', id)) this.unfinished.add(id)
    if (was) this.story.events.emit('story:encounter', { encounter: id, change: 'cancelled', view: null })
  }
  /** @internal The player is back on their feet, perhaps right where the fight was. */
  _retry() {
    for (const id of [...this.unfinished]) if (this.story.places.isInside(this.content.get('encounter', id).at)) this.start(id)
  }

  private begin(id: string, f: Fight, resumed = false) {
    this.fights.set(id, f)
    this.story.events.emit('story:encounter', { encounter: id, change: 'start', view: this.view(id) })
    this.send(id, f, resumed)
    this.story.touch()
  }
  private wavesOf(id: string, f: Fight): readonly Wave[] {
    return f.waves ?? this.content.get('encounter', id).waves
  }

  private send(id: string, f: Fight, resumed = false) {
    const def = this.content.find('encounter', id)
    const w = this.wavesOf(id, f)[f.wave]
    f.wave++
    f.age = 0
    const dial = def?.scale === false ? 1 : this.story.dials.enemyCount
    for (const [enemy, n] of Object.entries(w.spawn)) {
      const count = n <= 1 ? n : Math.max(1, Math.round(n * dial))
      f.left[enemy] = (f.left[enemy] ?? 0) + count
      const level = def?.level === 'player' ? Math.max(1, Math.round(this.story.stat('level'))) : (def?.level ?? null)
      this.story.events.emit('story:spawn', {
        encounter: id,
        enemy,
        count,
        level,
        from: w.from === undefined ? 'around' : idOf(w.from),
        x: f.at.x,
        z: f.at.z,
        radius: f.at.radius,
      })
    }
    if (f.wave > 1) this.story.events.emit('story:encounter', { encounter: id, change: 'wave', view: this.view(id) })
    if (!resumed) this.story.apply(w.do)
  }

  /** @internal */
  _signal(s: Signal) {
    if (s.type === 'reach') {
      for (const def of this.content.all('encounter')) {
        if (idOf(def.at) !== s.place) continue
        if (this.unfinished.has(def.id) || (def.trigger !== 'manual' && this.ready(def))) this.start(def.id)
      }
      return
    }
    if (s.type !== 'defeat') return
    // Named fights first; otherwise the first fight that was waiting for one of these.
    const named = s.encounter === undefined ? undefined : this.fights.get(s.encounter)
    const id = named ? (s.encounter as string) : this.active.find((k) => (this.fights.get(k)?.left[s.what] ?? 0) > 0)
    const f = id === undefined ? undefined : this.fights.get(id)
    if (!f || id === undefined || !f.left[s.what]) return
    f.left[s.what]--
    this.advance(id, f)
  }
  private ready(def: EncounterDef): boolean {
    const last = this.endedAt.get(def.id)
    return last === undefined || (def.repeat !== undefined && this.story.clock.total - last >= def.repeat)
  }

  private advance(id: string, f: Fight) {
    const waves = this.wavesOf(id, f)
    while (this.fights.get(id) === f && f.wave < waves.length) {
      const w = waves[f.wave].when
      const left = sum(f.left)
      const now =
        left <= (w?.left ?? 0) ||
        (w?.seconds !== undefined && f.age >= w.seconds) ||
        (w?.if !== undefined && testCondition(w.if, this.story))
      if (!now) return
      this.send(id, f)
    }
    if (this.fights.get(id) !== f || sum(f.left) > 0) return
    this.fights.delete(id)
    this.won.add(id)
    this.endedAt.set(id, this.story.clock.total)
    this.story.events.emit('story:encounter', { encounter: id, change: 'won', view: null })
    this.story.apply(this.content.find('encounter', id)?.rewards)
    this.story.signal({ type: 'won', encounter: id })
  }

  /** @internal */
  _tick(dt: number) {
    for (const [id, f] of [...this.fights]) {
      f.age += dt
      f.time += dt
      this.advance(id, f)
    }
  }

  view(ref: Ref<'encounter'>): FightView | null {
    const id = idOf(ref)
    const f = this.fights.get(id)
    if (!f) return null
    const def = this.content.find('encounter', id)
    return {
      id,
      name: def?.name ? this.story.say(`encounter.${id}.name`, def.name) : '',
      wave: f.wave,
      waves: this.wavesOf(id, f).length,
      left: sum(f.left),
      arena: def?.arena ? { x: f.at.x, z: f.at.z, radius: def.arena.radius, locked: def.arena.lock === true } : null,
    }
  }

  reset() {
    this.fights.clear()
    this.won.clear()
    this.unfinished.clear()
    this.endedAt.clear()
    this.made = 0
  }
  save() {
    return {
      won: [...this.won],
      unfinished: [...this.unfinished],
      ended: Object.fromEntries(this.endedAt),
      fights: Object.fromEntries(this.fights),
    }
  }
  /** A fight saved partway starts again from its current wave, because the enemies themselves aren't saved. */
  load(d: ReturnType<Encounters['save']>) {
    this.reset()
    for (const w of d.won) this.won.add(w)
    for (const u of d.unfinished) if (this.content.has('encounter', u)) this.unfinished.add(u)
    for (const [k, v] of Object.entries(d.ended)) this.endedAt.set(k, v)
    for (const [id, saved] of Object.entries(d.fights)) {
      // Ambushes from world events are forgotten.
      if (!this.content.has('encounter', id)) continue
      this.begin(id, { ...structuredClone(saved), wave: Math.max(0, saved.wave - 1), left: {}, age: 0 }, true)
    }
  }
}
const sum = (left: Record<string, number>) => Object.values(left).reduce((a, b) => a + b, 0)

const pacing = tune('story.pacing', {
  /** Seconds between world events while traveling, at least and at most. */
  quietMin: 50,
  quietMax: 160,
  /** Tension that ends the build-up. */
  peak: 0.8,
  /** Seconds the peak is held, and seconds of calm after it. */
  peakSeconds: 6,
  calmSeconds: 40,
  /** Tension lost per second when nothing happens. */
  cooling: 0.03,
})

export type PacePhase = 'build' | 'peak' | 'calm'

/**
 * Watches how tense things are and decides when the next surprise is due.
 * After a hard fight it leaves the player alone for a while; when nothing has
 * happened for some time, it finds something.
 */
export class Director {
  /** 0 is calm and 1 is desperate. Rises with danger and falls with time. */
  tension = 0
  phase: PacePhase = 'build'
  /** Turn off for games without random events. */
  enabled = true
  private readonly story: Story
  private inPhase = 0
  private untilEvent = 60
  private readonly lastAt = new Map<string, number>()

  constructor(story: Story) {
    this.story = story
  }

  /** Report danger: a hit that takes a third of the player's health is worth about 0.4. */
  stress(amount: number) {
    this.tension = clamp(this.tension + amount, 0, 1)
  }
  /** Whether now is a fair time to attack the player. AI may ask before joining a fight. */
  get allowsTrouble(): boolean {
    return this.phase === 'build' && !this.story.busy
  }

  /** World events that could happen right now. */
  candidates(): WorldEventDef[] {
    return this.story.content.all('worldEvent').filter((e) => this.fits(e))
  }

  private fits(e: WorldEventDef): boolean {
    const { places, clock, content } = this.story
    const last = this.lastAt.get(e.id)
    if (last !== undefined && (e.once || clock.total - last < (e.cooldown ?? 0))) return false
    const here = places.here()
    if ((e.fight || e.where?.away !== undefined) && here.some((p) => p.safe)) return false
    const w = e.where
    if (w?.places && !w.places.some((p) => places.isInside(p))) return false
    if (w?.kinds) {
      const kind = here.length ? (here[here.length - 1].kind ?? 'wild') : 'wild'
      if (!w.kinds.includes(kind)) return false
    }
    if (w?.away !== undefined && content.all('place').some((p) => p.safe && places.distanceTo(p.id) < (w.away as number))) return false
    return testCondition(e.if, this.story)
  }

  /** Make a world event happen now, whatever the timing. */
  trigger(ref: Ref<'worldEvent'>) {
    const e = this.story.content.get('worldEvent', ref)
    this.lastAt.set(e.id, this.story.clock.total)
    this.story.events.emit('story:event', { event: e.id, name: e.name ? this.story.say(`worldEvent.${e.id}.name`, e.name) : '' })
    if (e.fight) this.story.encounters.improvise(e.fight, { name: e.id })
    if (e.scene) this.story.scenes.play(e.scene)
    if (e.talk) this.story.dialogue.start(e.talk)
    this.story.apply(e.do)
  }

  /** @internal */
  _tick(dt: number) {
    const { story } = this
    this.inPhase += dt
    const fighting = story.encounters.left()
    this.tension = clamp(this.tension + (fighting ? 0.012 * fighting * dt : -pacing.cooling * dt), 0, 1)
    const enter = (p: PacePhase) => {
      this.phase = p
      this.inPhase = 0
      story.events.emit('story:pace', { phase: p })
    }
    if (this.phase === 'build' && this.tension >= pacing.peak) enter('peak')
    else if (this.phase === 'peak' && this.inPhase > pacing.peakSeconds && fighting === 0) enter('calm')
    else if (this.phase === 'calm' && this.inPhase > pacing.calmSeconds) enter('build')

    if (!this.enabled || Number.isNaN(story.places.player.x) || story.busy || fighting || this.phase !== 'build') return
    this.untilEvent -= dt
    if (this.untilEvent > 0) return
    this.untilEvent = story.dice.range(pacing.quietMin, pacing.quietMax) / Math.max(0.1, story.dials.eventRate)
    const pick = story.dice.weighted(this.candidates(), (e) => e.weight ?? 1)
    if (pick) this.trigger(pick.id)
  }

  reset() {
    this.tension = 0
    this.phase = 'build'
    this.inPhase = 0
    this.untilEvent = 60
    this.lastAt.clear()
  }
  save() {
    return {
      tension: this.tension,
      phase: this.phase,
      inPhase: this.inPhase,
      until: this.untilEvent,
      last: Object.fromEntries(this.lastAt),
    }
  }
  load(d: ReturnType<Director['save']>) {
    this.reset()
    this.tension = d.tension
    this.phase = d.phase
    this.inPhase = d.inPhase
    this.untilEvent = d.until
    for (const [k, v] of Object.entries(d.last)) this.lastAt.set(k, v)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'story:encounter': { encounter: string; change: 'start' | 'wave' | 'won' | 'cancelled'; view: FightView | null }
    'story:spawn': SpawnRequest
    /** A world event began. */
    'story:event': { event: string; name: string }
    'story:pace': { phase: PacePhase }
  }
}
