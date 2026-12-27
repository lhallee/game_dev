import { EventBus, Strings } from '@gf/core'
import { Campaign } from './campaign.ts'
import { Clock } from './clock.ts'
import { type Condition, describeCondition, testCondition } from './conditions.ts'
import { type Content, idOf, type Ref } from './content.ts'
import { Barks, Dialogue } from './dialogue.ts'
import { Dice } from './dice.ts'
import { applyEffects, describeEffects, type EffectNamer, type Effects } from './effects.ts'
import { Director, Encounters } from './encounters.ts'
import { Facts } from './facts.ts'
import { Checkpoints, Journal, type RespawnRules } from './journal.ts'
import { Journey } from './journey.ts'
import { People } from './people.ts'
import { Places, type Point } from './places.ts'
import { Quests } from './quests.ts'
import { Run } from './run.ts'
import { Scenes } from './scenes.ts'
import type { Signal } from './signals.ts'
import type { SimAction } from './simulate.ts'

/** Where items are kept. `@gf/rpg` replaces the simple built-in pocket with real inventories and wallets. */
export interface ItemStore {
  count(item: string): number
  give(item: string, count: number): void
  /** Remove this many. Returns false, removing nothing, when there aren't enough. */
  take(item: string, count: number): boolean
}

/** Another system that belongs to the story: it saves with it and starts over with it. */
export interface StoryExtension {
  name: string
  save(): unknown
  load(data: any): void
  /** Back to a new game, except for what `keep` names. */
  reset(keep: readonly string[]): void
  /** What a simulated player could do with this system right now. */
  actions?(): SimAction[]
}

export interface StoryOptions {
  content: Content
  events?: EventBus
  strings?: Strings
  /** The same seed plays out the same way. */
  seed?: number | string
  /** What people call the player. */
  playerName?: string
  /** Turns map coordinates into world coordinates, for places given by latitude and longitude. */
  project?: (lat: number, lon: number) => Point
  respawn?: Partial<RespawnRules>
}

/** Kinds whose names can stand in for an id, in the order they're looked up. */
const NAMED = ['person', 'place', 'item', 'currency', 'faction', 'quest', 'encounter', 'foe']

/** What the whole story looks like in a save file. */
export type StorySave = ReturnType<Story['save']>

/**
 * The state of a story and everything that moves it: facts, people, quests,
 * dialogue, scenes, and the campaign that ties them together.
 *
 * It needs no renderer, physics, or even a `Game`, so tests and simulators can
 * play a whole campaign in a fraction of a second. In a game, `storyModule`
 * connects it to the player and to events.
 */
export class Story {
  readonly content: Content
  readonly events: EventBus
  readonly strings: Strings
  readonly dice: Dice
  readonly clock = new Clock()
  readonly facts: Facts
  readonly places: Places
  readonly people: People
  readonly quests: Quests
  readonly dialogue: Dialogue
  readonly barks: Barks
  readonly scenes: Scenes
  readonly encounters: Encounters
  readonly director: Director
  readonly campaign: Campaign
  readonly journey: Journey
  readonly run: Run
  readonly journal: Journal
  readonly checkpoints: Checkpoints
  /** Tests for `{ code: 'name' }` conditions. */
  readonly checks = new Map<string, (c: { code: string; [detail: string]: unknown }, story: Story) => boolean>()
  /** Knobs that difficulty turns. */
  readonly dials = { enemyCount: 1, eventRate: 1 }
  playerName: string
  items: ItemStore
  /** Looks up an ability for checks and conditions. Without `@gf/rpg`, a stat is a number fact with the same name. */
  stat: (id: string) => number

  private readonly pocket = new Map<string, number>()
  /** Systems added with `extend`. */
  readonly extensions: StoryExtension[] = []
  private readonly watchers = new Set<{ if: Condition; was: boolean; fn: (now: boolean) => void }>()
  private readonly signals: Signal[] = []
  private readonly listeners = new Set<(s: Signal) => void>()
  private dirty = true
  private untilLook = 0
  private settling = false
  private sending = false

  constructor(o: StoryOptions) {
    this.content = o.content
    this.events = o.events ?? new EventBus()
    this.strings = o.strings ?? new Strings()
    this.dice = new Dice(o.seed ?? 1)
    this.playerName = o.playerName ?? 'You'
    this.items = this.pocketStore()
    this.facts = new Facts(this.content)
    this.stat = (id) => (this.facts.keys.includes(id) ? this.facts.num(id) : 0)
    this.places = new Places(this.content, o.project)
    this.people = new People(this)
    this.quests = new Quests(this)
    this.dialogue = new Dialogue(this)
    this.barks = new Barks(this)
    this.scenes = new Scenes(this)
    this.encounters = new Encounters(this)
    this.director = new Director(this)
    this.campaign = new Campaign(this)
    this.journey = new Journey(this)
    this.run = new Run(this)
    this.journal = new Journal(this)
    this.checkpoints = new Checkpoints(this)
    Object.assign(this.checkpoints.rules, o.respawn)

    this.facts.on('*', (value, before, fact) => {
      this.events.emit('story:fact', { fact, value, before })
      this.touch()
    })
    this.clock._onChange(() => {
      this.people._update(true)
      this.touch()
    })
    this.places._entered = (place) => {
      this.events.emit('story:place', { place, change: 'enter' })
      this.signal({ type: 'reach', place })
    }
    this.places._left = (place) => {
      this.events.emit('story:place', { place, change: 'leave' })
      this.signal({ type: 'leave', place })
    }
    this.places._found = (place) => {
      this.events.emit('story:place', { place, change: 'found' })
      this.signal({ type: 'discover', what: place })
    }
  }

  // --- asking and changing ---

  /** Is this true right now? */
  check(condition: Condition | undefined): boolean {
    return testCondition(condition, this)
  }
  /** Say what a condition needs, using names. */
  describe(condition: Condition | undefined): string {
    return describeCondition(condition, this.namer)
  }
  /** Make something happen. */
  apply(effects: Effects | undefined) {
    if (effects === undefined) return
    applyEffects(effects, this)
    this.settle()
  }
  /** What effects would give, as short lines for a reward list. */
  rewards(effects: Effects | undefined): string[] {
    return describeEffects(effects, this.namer)
  }
  private readonly namer: EffectNamer = (kind, id, count = 1) => {
    // Money is given the same way as things.
    const k = kind === 'item' && this.content.has('currency', id) ? 'currency' : kind
    return count === 1 ? this.nameOf(id, k) : this.say(`${k}.${id}.plural`, this.content.nameOf(k, id, count))
  }
  /** Tell the story that something happened in the game. */
  signal(s: Signal) {
    this.signals.push(s)
    if (this.sending) return
    this.sending = true
    try {
      for (let next = this.signals.shift(); next; next = this.signals.shift()) {
        this.quests._signal(next)
        this.encounters._signal(next)
        this.run._signal(next)
        if (next.type === 'custom') this.events.emit('story:signal', { name: next.name, data: next.data })
        for (const fn of [...this.listeners]) fn(next)
        this.dirty = true
      }
    } finally {
      this.sending = false
      this.signals.length = 0
    }
    this.settle()
  }
  /** Hear every signal, for systems that count things. */
  onSignal(fn: (s: Signal) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  /** Shorthand for a custom signal. */
  send(name: string, data?: unknown) {
    this.signal({ type: 'custom', name, data })
  }

  /** Run code the next time something becomes true. Runs right away if it already is. */
  when(condition: Condition, fn: () => void): () => void {
    if (this.check(condition)) {
      fn()
      return () => {}
    }
    const off = this.watch(condition, (now) => {
      if (!now) return
      off()
      fn()
    })
    return off
  }
  /** Run code each time a condition changes between true and false. */
  watch(condition: Condition, fn: (now: boolean) => void): () => void {
    const w = { if: condition, was: this.check(condition), fn }
    this.watchers.add(w)
    return () => this.watchers.delete(w)
  }

  /** A conversation or scene has the player's attention. */
  get busy(): boolean {
    return this.dialogue.active || this.scenes.playing !== null
  }
  get hoursPerSecond(): number {
    return this.clock.hoursPerSecond
  }

  /** Put a place on the map or open a codex entry. */
  reveal(id: string) {
    if (this.content.has('place', id)) this.places.reveal(id)
    else this.journal.unlock(id)
  }

  // --- time ---

  /** Move the story forward by some seconds of play. */
  update(dt: number) {
    // The world waits while people talk, so nobody walks out of their own conversation.
    if (!this.busy) this.clock._tick(dt)
    this.dialogue._tick(dt)
    this.scenes._tick(dt)
    this.barks._tick(dt)
    if (!this.busy) this.quests._tick(dt)
    this.encounters._tick(dt)
    this.director._tick(dt)
    this.journey._tick(dt)
    this.people._update()
    // Nothing announces the hour or how far the player is from somewhere, so look at those a few times a second.
    this.untilLook -= dt
    if (this.untilLook <= 0) {
      this.untilLook = 0.2
      this.dirty = true
    }
    this.settle()
  }

  /** Something changed, so conditions need another look. */
  touch() {
    this.dirty = true
  }

  /**
   * Follow every change to its consequences: quests that can move on, beats
   * that are finished, entries that unlock. Runs by itself after anything that
   * goes through the story. Call it after changing state directly in a test.
   */
  settle() {
    // Consequences of consequences are picked up by the loop that's already running.
    if (this.settling || this.sending) return
    this.settling = true
    try {
      for (let round = 0; this.dirty; round++) {
        if (round > 200) {
          throw new Error(
            `The story keeps changing without coming to rest. Look for two things that undo each other. Active quests: ${this.quests.active.join(', ') || 'none'}. Current beats: ${
              this.campaign
                .now()
                .map((b) => b.id)
                .join(', ') || 'none'
            }.`,
          )
        }
        this.dirty = false
        this.people._update()
        this.quests._settle()
        this.journey._settle()
        this.run._settle()
        this.campaign._settle()
        this.journal._settle()
        for (const w of [...this.watchers]) {
          const now = this.check(w.if)
          if (now === w.was) continue
          w.was = now
          w.fn(now)
        }
      }
    } finally {
      this.settling = false
    }
  }

  // --- words ---

  /** Text in the player's language, with `{names}` filled in. Falls back to the words as written. */
  say(key: string, text: string): string {
    const found = this.strings.t(key)
    const raw = found === key ? text : found
    return raw.includes('{') ? raw.replace(/\{([\w-]+)\}/g, (all, name: string) => this.fill(name) ?? all) : raw
  }
  private fill(name: string): string | null {
    if (name === 'player') return this.playerName
    if (this.facts.keys.includes(name)) return String(this.facts.get(name))
    for (const kind of NAMED) if (this.content.has(kind, name)) return this.nameOf(name, kind)
    return null
  }
  /** The display name of a person, place, or thing in the player's language. */
  nameOf(id: string, kind?: string): string {
    if (id === 'you') return this.playerName
    if (id === 'narrator' || id === '') return ''
    const k = kind ?? NAMED.find((x) => this.content.has(x, id))
    return k ? this.say(`${k}.${id}.name`, this.content.nameOf(k, id)) : id
  }
  titleOf(person: string): string {
    const title = this.content.find('person', person)?.title
    return title ? this.say(`person.${person}.title`, title) : ''
  }

  // --- saving ---

  /** Add a system that saves and resets together with the story. */
  extend(ext: StoryExtension) {
    if (this.extensions.some((e) => e.name === ext.name)) throw new Error(`The story already has an extension called "${ext.name}".`)
    this.extensions.push(ext)
  }

  /** Everything needed to pick the story up again. It's a copy, so it stays as it is while the story goes on. */
  save() {
    return structuredClone({
      name: this.playerName,
      dice: this.dice.save(),
      clock: this.clock.save(),
      facts: this.facts.save(),
      places: this.places.save(),
      people: this.people.save(),
      quests: this.quests.save(),
      dialogue: this.dialogue.save(),
      barks: this.barks.save(),
      scenes: this.scenes.save(),
      encounters: this.encounters.save(),
      director: this.director.save(),
      campaign: this.campaign.save(),
      journey: this.journey.save(),
      run: this.run.save(),
      journal: this.journal.save(),
      checkpoints: this.checkpoints.save(),
      pocket: Object.fromEntries(this.pocket),
      extensions: Object.fromEntries(this.extensions.map((e) => [e.name, e.save()])),
    })
  }

  load(d: StorySave) {
    // Hold every consequence until all of it is back in place.
    this.settling = true
    try {
      this.playerName = d.name
      this.dice.load(d.dice)
      this.clock.load(d.clock)
      this.facts.load(d.facts)
      this.pocket.clear()
      for (const [k, v] of Object.entries(d.pocket)) this.pocket.set(k, v)
      // Items and levels come before quests, which look at them.
      for (const e of this.extensions) {
        const data = d.extensions[e.name]
        if (data === undefined) e.reset([])
        else e.load(data)
      }
      this.places.load(d.places)
      this.people.load(d.people)
      this.journal.load(d.journal)
      this.checkpoints.load(d.checkpoints)
      this.quests.load(d.quests)
      this.dialogue.load(d.dialogue)
      this.barks.load(d.barks)
      this.scenes.load(d.scenes)
      this.director.load(d.director)
      this.encounters.load(d.encounters)
      this.journey.load(d.journey)
      this.run.load(d.run)
      this.campaign.load(d.campaign)
      for (const w of this.watchers) w.was = this.check(w.if)
    } finally {
      this.settling = false
    }
    const { player } = this.places
    if (!Number.isNaN(player.x))
      this.events.emit('story:respawn', { x: player.x, z: player.z, place: this.places.at()?.id ?? null, why: 'load' })
    this.touch()
    this.settle()
  }

  /** Back to the beginning. `keep` names things to carry over; see `CampaignDef.again`. */
  reset(keep: readonly string[] = []) {
    const map = keep.includes('map') ? [...this.places.found] : []
    const bonds = keep.includes('bonds') ? this.people.ids.map((id) => [id, this.people.bond(id)] as const) : []
    this.settling = true
    try {
      this.clock.load({ total: 8, weather: 'clear' })
      this.facts.load({})
      this.places.reset()
      this.people.reset()
      this.quests.reset()
      this.dialogue.reset()
      this.barks.reset()
      this.scenes.reset()
      this.encounters.reset()
      this.director.reset()
      this.campaign.reset()
      this.journey.reset()
      this.run.reset()
      this.journal.reset(keep)
      this.checkpoints.reset()
      if (!keep.includes('items')) this.pocket.clear()
      for (const e of this.extensions) e.reset(keep)
      for (const p of map) this.places.reveal(p)
      for (const [id, bond] of bonds) this.people.state(id).bond = bond
      for (const w of this.watchers) w.was = this.check(w.if)
    } finally {
      this.settling = false
    }
    this.touch()
  }

  private pocketStore(): ItemStore {
    const { pocket } = this
    const changed = (item: string) => {
      this.events.emit('story:item', { item, count: pocket.get(item) ?? 0 })
      this.signal({ type: 'item', item })
    }
    return {
      count: (item) => pocket.get(item) ?? 0,
      give: (item, count) => {
        pocket.set(item, (pocket.get(item) ?? 0) + count)
        changed(item)
      },
      take: (item, count) => {
        const have = pocket.get(item) ?? 0
        if (have < count) return false
        if (have === count) pocket.delete(item)
        else pocket.set(item, have - count)
        changed(item)
        return true
      },
    }
  }

  /** Someone the player was guiding made it. */
  escorted(person: Ref<'person'>, place: Ref<'place'>) {
    this.signal({ type: 'escorted', person: idOf(person), place: idOf(place) })
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'story:fact': { fact: string; value: boolean | number | string; before: boolean | number | string }
    /** The player arrived somewhere, left, or found it for the first time. */
    'story:place': { place: string; change: 'enter' | 'leave' | 'found' }
    'story:item': { item: string; count: number }
    /** A custom signal from content, for game code to act on. */
    'story:signal': { name: string; data: unknown }
  }
}
