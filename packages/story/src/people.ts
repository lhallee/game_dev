import { clamp, hash01, hashString, tune } from '@gf/core'
import { type Condition, testCondition } from './conditions.ts'
import { type Content, contentKind, idOf, type Made, made, type Ref } from './content.ts'
import type { PlaceDef, Point } from './places.ts'
import type { Story } from './story.ts'

/** What someone is doing. AI and animation decide how it looks. */
export type Activity = 'sleep' | 'work' | 'eat' | 'pray' | 'socialize' | 'rest' | 'guard' | 'play' | 'wander' | (string & {})

/** From this hour, do this, there. 'home' and 'work' mean the person's own. */
export type ScheduleEntry = readonly [hour: number, doing: Activity, at: 'home' | 'work' | Ref<'place'>, options?: { if?: Condition }]

export interface ScheduleDef {
  id: string
  /** In order of the hour. The last entry lasts until the first one the next day. */
  day: readonly ScheduleEntry[]
  /** Different days: storms, festivals, mourning. The first whose condition holds replaces the usual one. */
  except?: readonly { if: Condition; day: readonly ScheduleEntry[] }[]
}

/** How people judge a deed, by its tags: `{ courage: 1, harm: -2 }`. */
export type Values = Readonly<Record<string, number>>

export interface FactionDef {
  id: string
  name: string
  about?: string
  values?: Values
  /** Feelings toward other factions, -100 to 100. Helping one sways the others. */
  relations?: Readonly<Record<string, number>>
  /** Where the player's standing starts, -100 to 100. */
  start?: number
}

export interface NpcDef {
  id: string
  name: string
  title?: string
  /** What they do here: 'smith', 'elder', 'guard'. Barks and AI can pick by role. */
  role?: string
  faction?: Ref<'faction'>
  home?: Ref<'place'>
  work?: Ref<'place'>
  schedule?: Ref<'schedule'> | readonly ScheduleEntry[]
  values?: Values
  /** Feelings toward other people, -100 to 100. News travels faster between friends. */
  bonds?: Readonly<Record<string, number>>
  /** Feelings toward the player at the start. */
  bond?: number
  /** What they enjoy receiving, by item id or item tag. */
  likes?: Readonly<Record<string, number>>
  about?: string
  /** Which character model, voice, and portrait to use. */
  look?: string
  voice?: string
  portrait?: string
  /** Extra details for the game's own systems. */
  data?: Readonly<Record<string, unknown>>
}

/** Something the player did that people will hear about. */
export interface DeedDef {
  id: string
  name: string
  tags: Values
  /** How eagerly it's repeated, 0 to 1. Above a half, word gets out even with no witnesses. */
  fame: number
}

export const defineSchedule = (schedule: ScheduleDef): Made<'schedule', ScheduleDef> => made('schedule', schedule)
export const defineFaction = (faction: FactionDef): Made<'faction', FactionDef> => made('faction', faction)
export const defineNpc = (person: NpcDef): Made<'person', NpcDef> => made('person', person)
export const defineDeed = (deed: DeedDef): Made<'deed', DeedDef> => made('deed', deed)

declare module './content.ts' {
  interface ContentKinds {
    schedule: ScheduleDef
    faction: FactionDef
    person: NpcDef
    deed: DeedDef
  }
}
type Visit = import('./content.ts').Visitor
const visitDay = (day: readonly ScheduleEntry[], v: Visit) => {
  if (day.length === 0) v.error('The day is empty. List at least one entry, such as [8, "work", "work"].')
  let last = -1
  for (const [hour, doing, at, o] of day) {
    v.at(`${hour}h ${doing}`, () => {
      if (at !== 'home' && at !== 'work') v.ref('place', at)
      v.condition(o?.if)
      if (hour < 0 || hour >= 24) v.error(`Hours go from 0 up to 24, not ${hour}.`)
      if (hour < last) v.error(`This starts at ${hour} but comes after ${last}. Put the day in order.`)
    })
    last = hour
  }
}
contentKind('schedule', {
  noun: 'schedule',
  visit: (s, v) => {
    visitDay(s.day, v)
    s.except?.forEach((e, i) => {
      v.at(`exception ${i + 1}`, () => {
        v.condition(e.if)
        visitDay(e.day, v)
      })
    })
  },
  unused: () => 'Nobody follows this schedule.',
})
contentKind('faction', {
  noun: 'faction',
  visit: (f, v) => {
    for (const id of Object.keys(f.relations ?? {})) v.at('relations', () => v.ref('faction', id))
  },
  strings: (f, add) => {
    add(`faction.${f.id}.name`, f.name)
    if (f.about) add(`faction.${f.id}.about`, f.about)
  },
})
contentKind('person', {
  noun: 'person',
  visit: (p, v) => {
    v.ref('faction', p.faction)
    v.at('home', () => v.ref('place', p.home))
    v.at('work', () => v.ref('place', p.work))
    if (Array.isArray(p.schedule)) v.at('schedule', () => visitDay(p.schedule as readonly ScheduleEntry[], v))
    else if (p.schedule !== undefined) {
      v.at('schedule', () => v.ref('schedule', p.schedule as Ref))
      v.can('schedule', idOf(p.schedule as Ref))
    }
    for (const id of Object.keys(p.bonds ?? {})) v.at('bonds', () => v.ref('person', id))
  },
  strings: (p, add) => {
    add(`person.${p.id}.name`, p.name)
    if (p.title) add(`person.${p.id}.title`, p.title)
    if (p.about) add(`person.${p.id}.about`, p.about)
  },
})
contentKind('deed', {
  noun: 'deed',
  visit: (d, v) => {
    if (d.fame < 0 || d.fame > 1) v.error(`Fame goes from 0 to 1, not ${d.fame}.`)
    if (Object.keys(d.tags).length === 0) v.warn('Without tags, nobody will have an opinion about this.')
  },
  strings: (d, add) => add(`deed.${d.id}.name`, d.name),
  unused: () => 'The player can never do this. Use `commitDeed(...)` somewhere.',
})

const settings = tune('story.people', {
  /** Bond gained or lost per point of agreement with a deed. */
  bondPerValue: 4,
  standingPerValue: 5,
  /** Share of a faction's change that spreads to factions it has feelings about. */
  spillover: 0.5,
  /** Strength left after a story is retold. Below a fifth, nobody bothers to repeat it. */
  retelling: 0.8,
  /** Kilometers at which news between settlements has faded to about a third. */
  newsRange: 60,
  /** Meters per second. */
  walkSpeed: 1.3,
})

interface Memory {
  /** Clock time when they learned of it. */
  heard: number
  /** 1 for something seen firsthand, less each time it's retold. */
  strength: number
}

export interface PersonState {
  met: boolean
  alive: boolean
  bond: number
  doing: Activity
  /** Where they are, or where they're walking to. */
  place: string | null
  /** Where they walked from, and when they set off. */
  from: string | null
  since: number
  /** What they've heard about the player, by deed. */
  memories: Record<string, Memory>
  home?: string
  work?: string
  lastGift?: number
}

export type Attitude = 'hostile' | 'wary' | 'neutral' | 'friendly' | 'close'

/**
 * The lives of everyone in the story: where they are, what they're doing, whom
 * they like, and what they've heard about the player. Runs without any
 * characters on screen, so a village keeps living while the player is away.
 */
export class People {
  private readonly story: Story
  private readonly content: Content
  private readonly states = new Map<string, PersonState>()
  private readonly standings = new Map<string, number>()
  /** What each settlement is talking about. */
  private readonly news = new Map<string, Map<string, Memory>>()
  /** Deeds each faction has already judged. */
  private readonly judged = new Set<string>()
  private checkedAt = Number.NaN

  constructor(story: Story) {
    this.story = story
    this.content = story.content
    this.reset()
    story.clock.onHour((total) => this.gossip(total))
  }

  state(ref: Ref<'person'>): PersonState {
    const s = this.states.get(idOf(ref))
    // A clear error for ids that don't exist.
    return s ?? (this.content.get('person', ref) as never)
  }
  get ids(): string[] {
    return [...this.states.keys()]
  }

  is(ref: Ref<'person'>, what: string): boolean {
    const s = this.state(ref)
    if (what === 'dead') return !s.alive
    if (what === 'met') return s.met
    if (!s.alive) return false
    if (what === 'alive') return true
    if (what === 'awake') return s.doing !== 'sleep'
    if (what === 'here') return s.place !== null && this.story.places.isInside(s.place)
    return s.doing === what
  }

  /** Everyone at a place right now, including inside places within it. */
  at(place: Ref<'place'>): string[] {
    const { places } = this.story
    return this.ids.filter((id) => {
      const s = this.state(id)
      return s.alive && s.place !== null && (s.place === idOf(place) || places.contains(place, places.positionOf(s.place)))
    })
  }

  /** Where someone is in the world, partway along if they're walking. */
  position(ref: Ref<'person'>): (Point & { moving: boolean }) | null {
    const s = this.state(ref)
    if (!s.place) return null
    const to = this.story.places.positionOf(s.place)
    if (!s.from) return { ...to, moving: false }
    const from = this.story.places.positionOf(s.from)
    const meters = Math.hypot(to.x - from.x, to.z - from.z)
    const hours = (meters / settings.walkSpeed) * this.story.hoursPerSecond
    const t = hours > 0 ? (this.story.clock.total - s.since) / hours : 1
    if (t >= 1) return { ...to, moving: false }
    return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t, moving: true }
  }

  // --- the player ---

  meet(ref: Ref<'person'>) {
    const s = this.state(ref)
    if (s.met) return
    s.met = true
    this.story.events.emit('story:person', { person: idOf(ref), change: 'met' })
    this.story.touch()
  }
  setAlive(ref: Ref<'person'>, alive: boolean) {
    const s = this.state(ref)
    if (s.alive === alive) return
    s.alive = alive
    if (alive) this._update(true)
    this.story.events.emit('story:person', { person: idOf(ref), change: alive ? 'returned' : 'died' })
    if (!alive) this.story.signal({ type: 'lost', what: idOf(ref) })
    this.story.touch()
  }
  /** Change where someone lives, and optionally works, from now on. */
  move(ref: Ref<'person'>, home: Ref<'place'>, work?: Ref<'place'>) {
    const s = this.state(ref)
    s.home = idOf(home)
    if (work !== undefined) s.work = idOf(work)
    this._update(true)
    this.story.touch()
  }

  /** -100 to 100. */
  bond(ref: Ref<'person'>): number {
    return this.state(ref).bond
  }
  changeBond(ref: Ref<'person'>, by: number) {
    const s = this.state(ref)
    const next = clamp(s.bond + by, -100, 100)
    if (next === s.bond) return
    s.bond = next
    this.story.events.emit('story:bond', { person: idOf(ref), by, now: next })
    this.story.touch()
  }
  standing(ref: Ref<'faction'>): number {
    return this.standings.get(this.content.get('faction', ref).id) ?? 0
  }
  changeStanding(ref: Ref<'faction'>, by: number, spill = true) {
    const def = this.content.get('faction', ref)
    const next = clamp(this.standing(def.id) + by, -100, 100)
    if (next !== this.standing(def.id)) {
      this.standings.set(def.id, next)
      this.story.events.emit('story:standing', { faction: def.id, by, now: next })
      this.story.touch()
    }
    if (!spill) return
    for (const other of this.content.all('faction')) {
      const feeling = other.relations?.[def.id]
      if (feeling && other.id !== def.id) this.changeStanding(other.id, by * (feeling / 100) * settings.spillover, false)
    }
  }
  /** How someone feels about the player overall: mostly their own opinion, partly their people's. */
  attitude(ref: Ref<'person'>): Attitude {
    const def = this.content.get('person', ref)
    const own = this.bond(ref)
    const v = def.faction === undefined ? own : own * 0.65 + this.standing(def.faction) * 0.35
    return v < -50 ? 'hostile' : v < -12 ? 'wary' : v < 25 ? 'neutral' : v < 65 ? 'friendly' : 'close'
  }
  /** Give someone a present. Counts once a day. Returns how much they liked it, or null if it's too soon. */
  gift(ref: Ref<'person'>, item: Ref<'item'>): number | null {
    const s = this.state(ref)
    const { day } = this.story.clock
    if (s.lastGift === day || !this.story.items.take(idOf(item), 1)) return null
    s.lastGift = day
    const likes = this.content.get('person', ref).likes ?? {}
    const tags: readonly string[] = (this.content.find('item' as never, idOf(item)) as { tags?: readonly string[] } | undefined)?.tags ?? []
    const value = likes[idOf(item)] ?? tags.map((t) => likes[t] ?? 0).sort((a, b) => Math.abs(b) - Math.abs(a))[0] ?? 2
    this.changeBond(ref, value)
    return value
  }

  // --- deeds and rumors ---

  knows(ref: Ref<'person'>, deed: Ref<'deed'>): boolean {
    return this.state(ref).memories[idOf(deed)] !== undefined
  }
  /** Record something the player did. Whoever is nearby sees it, and the rest hear about it in time. */
  commit(ref: Ref<'deed'>, witnesses?: readonly Ref<'person'>[]) {
    const deed = this.content.get('deed', ref)
    const { places, clock } = this.story
    const near = (p: string) => {
      const c = places.positionOf(p)
      return places.isInside(p) || Math.hypot(c.x - places.player.x, c.z - places.player.z) < 40
    }
    const saw =
      witnesses?.map(idOf) ??
      this.ids.filter((id) => this.is(id, 'awake') && this.state(id).place !== null && near(this.state(id).place as string))
    this.story.events.emit('story:deed', { deed: deed.id, witnesses: saw })
    for (const id of saw) this.learn(id, deed, 1)
    if (deed.fame >= 0.5) {
      const town = places.nearest(places.player, (p) => p.kind === 'settlement')
      if (town) this.townNews(town.id).set(deed.id, { heard: clock.total, strength: settings.retelling })
    }
    this.story.touch()
  }

  private learn(id: string, deed: DeedDef, strength: number) {
    const s = this.state(id)
    if (s.memories[deed.id] || !s.alive) return
    s.memories[deed.id] = { heard: this.story.clock.total, strength }
    const def = this.content.get('person', id)
    const faction = def.faction === undefined ? undefined : this.content.find('faction', def.faction)
    const opinion = judge({ ...faction?.values, ...def.values }, deed.tags)
    if (opinion !== 0) this.changeBond(id, opinion * settings.bondPerValue * strength)
    // A faction makes up its mind once, when the first of its people hears.
    const key = `${faction?.id}/${deed.id}`
    if (faction && !this.judged.has(key)) {
      this.judged.add(key)
      const view = judge(faction.values ?? {}, deed.tags)
      if (view !== 0) this.changeStanding(faction.id, view * settings.standingPerValue)
    }
    this.story.events.emit('story:heard', { person: id, deed: deed.id, firsthand: strength === 1 })
    this.story.touch()
  }

  /** Once an hour, people who are together tell each other what they've heard. */
  private gossip(hour: number) {
    const deeds = this.content.all('deed')
    if (deeds.length === 0) return
    this._update()
    const known = deeds.filter(
      (d) => this.ids.some((id) => this.states.get(id)?.memories[d.id]) || [...this.news.values()].some((n) => n.has(d.id)),
    )
    if (known.length === 0) return
    const awake = this.ids.filter((id) => this.is(id, 'awake') && this.state(id).place)
    const roll = (a: string, b: string, deed: string) => hash01(hour, hashString(a), hashString(b), hashString(deed))
    const together = new Map<string, string[]>()
    for (const id of awake) {
      const place = this.state(id).place as string
      together.set(place, [...(together.get(place) ?? []), id])
    }
    for (const [place, group] of together) {
      const town = this.townOf(place)
      const talk = town && this.townNews(town.id)
      for (const deed of known) {
        for (const a of group) {
          const mine = this.state(a).memories[deed.id]
          if (mine && mine.strength > 0.2) {
            for (const b of group) {
              if (b === a || this.knows(b, deed.id)) continue
              const friendly = 0.35 + 0.0035 * (this.content.get('person', a).bonds?.[b] ?? 0)
              if (roll(a, b, deed.id) < deed.fame * friendly * 2) this.learn(b, deed, mine.strength * settings.retelling)
            }
            if (talk && !talk.has(deed.id) && roll(a, 'town', deed.id) < deed.fame) {
              talk.set(deed.id, { heard: hour, strength: mine.strength * settings.retelling })
            }
          } else if (!mine && talk?.has(deed.id)) {
            // Work leaves less time for chatting.
            const ear = this.state(a).doing === 'work' ? 0.1 : 0.5
            if (roll(a, 'news', deed.id) < deed.fame * ear) this.learn(a, deed, (talk.get(deed.id) as Memory).strength)
          }
        }
      }
    }
    // Travelers carry news between settlements about once a day.
    if (hour % 24 !== 12) return
    const towns = this.content.all('place').filter((p) => p.kind === 'settlement')
    for (const from of towns) {
      for (const [id, m] of [...(this.news.get(from.id) ?? [])]) {
        const deed = this.content.find('deed', id)
        if (!deed || m.strength <= 0.2) continue
        for (const to of towns) {
          if (to === from || this.townNews(to.id).has(id)) continue
          const a = this.story.places.positionOf(from.id)
          const b = this.story.places.positionOf(to.id)
          const km = Math.hypot(a.x - b.x, a.z - b.z) / 1000
          if (roll(from.id, to.id, id) < deed.fame * Math.exp(-km / settings.newsRange)) {
            this.townNews(to.id).set(id, { heard: hour, strength: m.strength * settings.retelling })
          }
        }
      }
    }
  }
  private townNews(town: string): Map<string, Memory> {
    let n = this.news.get(town)
    if (!n) this.news.set(town, (n = new Map()))
    return n
  }
  private townOf(place: string): PlaceDef | null {
    const p = this.story.places.positionOf(place)
    return this.content.all('place').find((d) => d.kind === 'settlement' && this.story.places.contains(d.id, p)) ?? null
  }

  // --- schedules ---

  /** What someone's schedule says for an hour of today. */
  planned(ref: Ref<'person'>, hour = this.story.clock.hour): { doing: Activity; place: string | null; until: number } {
    const def = this.content.get('person', ref)
    const s = this.state(ref)
    const home = s.home ?? (def.home === undefined ? null : idOf(def.home))
    const work = s.work ?? (def.work === undefined ? home : idOf(def.work))
    const schedule = def.schedule
    if (schedule === undefined) return { doing: 'work', place: work, until: 24 }
    let day: readonly ScheduleEntry[]
    if (Array.isArray(schedule)) day = schedule as readonly ScheduleEntry[]
    else {
      const plan = this.content.get('schedule', schedule as Ref<'schedule'>)
      day = plan.except?.find((e) => testCondition(e.if, this.story))?.day ?? plan.day
    }
    const open = day.filter((e) => testCondition(e[3]?.if, this.story))
    if (open.length === 0) return { doing: 'rest', place: home, until: 24 }
    let i = open.length - 1
    while (i >= 0 && open[i][0] > hour) i--
    // Before the first entry, yesterday's last one is still going.
    const [, doing, at] = open[i < 0 ? open.length - 1 : i]
    const next = open[i + 1] ?? open[0]
    return { doing, place: at === 'home' ? home : at === 'work' ? work : idOf(at), until: next[0] }
  }

  /** @internal Move everyone along their schedules. `now` is for a jump in time or a change of weather. */
  _update(now = false) {
    const { total } = this.story.clock
    // A few game minutes of delay is invisible, and this can cover hundreds of people.
    if (!now && Math.abs(total - this.checkedAt) < 0.05) return
    this.checkedAt = total
    for (const [id, s] of this.states) {
      if (!s.alive) continue
      const plan = this.planned(id)
      if (plan.doing === s.doing && plan.place === s.place) continue
      const from = s.place
      const moved = plan.place !== s.place
      s.doing = plan.doing
      if (moved) {
        s.from = from
        s.place = plan.place
        s.since = total
      }
      this.story.events.emit('story:activity', { person: id, doing: s.doing, place: s.place, from: moved ? from : s.place })
      this.story.touch()
    }
  }
  reset() {
    this.states.clear()
    this.standings.clear()
    this.news.clear()
    this.judged.clear()
    this.checkedAt = Number.NaN
    for (const p of this.content.all('person')) {
      this.states.set(p.id, { met: false, alive: true, bond: p.bond ?? 0, doing: 'rest', place: null, from: null, since: 0, memories: {} })
    }
    for (const f of this.content.all('faction')) this.standings.set(f.id, f.start ?? 0)
  }
  save() {
    return {
      states: Object.fromEntries(this.states),
      standings: Object.fromEntries(this.standings),
      news: Object.fromEntries([...this.news].map(([town, m]) => [town, Object.fromEntries(m)])),
      judged: [...this.judged],
    }
  }
  load(d: ReturnType<People['save']>) {
    this.reset()
    for (const [id, s] of Object.entries(d.states)) if (this.states.has(id)) this.states.set(id, structuredClone(s))
    for (const [id, v] of Object.entries(d.standings)) if (this.standings.has(id)) this.standings.set(id, v)
    for (const [town, m] of Object.entries(d.news)) this.news.set(town, new Map(Object.entries(m)))
    for (const j of d.judged) this.judged.add(j)
  }
}

const judge = (values: Values, tags: Values): number => Object.entries(tags).reduce((sum, [tag, n]) => sum + n * (values[tag] ?? 0), 0)

declare module '@gf/core' {
  interface GameEvents {
    /** Someone starts doing something else. AI walks them there and animation shows it. */
    'story:activity': { person: string; doing: Activity; place: string | null; from: string | null }
    'story:person': { person: string; change: 'met' | 'died' | 'returned' }
    'story:bond': { person: string; by: number; now: number }
    'story:standing': { faction: string; by: number; now: number }
    'story:deed': { deed: string; witnesses: string[] }
    /** Someone learned what the player did. */
    'story:heard': { person: string; deed: string; firsthand: boolean }
  }
}
