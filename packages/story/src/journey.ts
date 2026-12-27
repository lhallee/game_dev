import { clamp, tune } from '@gf/core'
import { type Condition, testCondition } from './conditions.ts'
import { contentKind, idOf, type Made, made, type Ref } from './content.ts'
import type { Effects } from './effects.ts'
import type { Point } from './places.ts'
import type { Story } from './story.ts'

/** Somewhere along a route: a town, a camp, a view worth pausing for. */
export interface StopDef {
  at: Ref<'place'>
  /** Travelers walk past unless this holds. */
  if?: Condition
  /** The road is closed beyond here until this holds. */
  until?: Condition
  /** Happens on the first arrival. */
  enter?: Effects
}

export interface RouteDef {
  id: string
  name: string
  about?: string
  /** The line to follow, in order. Mix places, world points, and map coordinates. */
  path: readonly (Ref<'place'> | readonly [x: number, z: number] | { lat: number; lon: number })[]
  stops?: readonly StopDef[]
  /** Kilometers covered in an hour. 4 on foot, 7 on horseback. */
  pace?: number
  /** Weather to choose from. `along` limits it to part of the route, from 0 at the start to 1 at the end. */
  weather?: readonly { weather: string; weight: number; if?: Condition; along?: readonly [from: number, to: number] }[]
  /** Hours between changes in the weather. */
  weatherEvery?: number
  /** World events that suit this road, and how many to expect in a day of walking. */
  events?: readonly Ref<'worldEvent'>[]
  eventsPerDay?: number
  arrive?: Effects
}

/**
 * A long road with stops along it. Players can walk it themselves, or cover
 * ground with `story.journey.travel(hours)`. Both make the same progress, meet
 * the same stops, and pass the same time.
 */
export const defineRoute = (route: RouteDef): Made<'route', RouteDef> => made('route', route)

declare module './content.ts' {
  interface ContentKinds {
    route: RouteDef
  }
}
contentKind('route', {
  noun: 'route',
  visit: (r, v) => {
    if (r.path.length < 2) v.error('A route needs at least two points to lead anywhere.')
    r.path.forEach((p, i) => {
      if (typeof p === 'string' || 'id' in p) v.at(`point ${i + 1}`, () => v.ref('place', p as Ref))
    })
    r.stops?.forEach((s, i) => {
      v.at(`stop ${i + 1}`, () => {
        v.ref('place', s.at)
        v.condition(s.if)
        v.condition(s.until)
        v.effects(s.enter)
      })
    })
    for (const w of r.weather ?? []) v.at(`weather ${w.weather}`, () => v.condition(w.if))
    for (const e of r.events ?? []) v.ref('world event', e)
    v.effects(r.arrive)
  },
  strings: (r, add) => {
    add(`route.${r.id}.name`, r.name)
    if (r.about) add(`route.${r.id}.about`, r.about)
  },
  unused: (r) =>
    `Nobody travels this route. Give it to a beat or use \`startJourney(...)\`. If code starts it, say so with content.fromCode('route', '${r.id}').`,
})

const settings = tune('story.journey', {
  /** Kilometers from the route that still count as being on it. */
  strayKm: 2,
  /** Hour that a night in camp lasts until. */
  wakeHour: 6,
})

export interface JourneyView {
  route: string
  name: string
  km: number
  total: number
  /** 0 to 1. */
  progress: number
  last: { place: string; name: string } | null
  next: { place: string; name: string; km: number } | null
  /** Why the road ahead is closed, if it is. */
  blockedAt: string | null
}
/** What came of a stretch of travel. */
export interface TravelResult {
  km: number
  hours: number
  /** Why it ended early, if it did. */
  halt: 'stop' | 'event' | 'blocked' | 'arrived' | null
  place: string | null
}

interface Track {
  points: Point[]
  /** Kilometers from the start to each point. */
  at: number[]
  stops: { def: StopDef; km: number }[]
}

export class Journey {
  /** Routes traveled to the end. */
  readonly finished = new Set<string>()
  /** Kilometers along the route. */
  km = 0
  private readonly story: Story
  private def: RouteDef | null = null
  private track: Track | null = null
  private readonly passed = new Set<string>()
  private weatherAt = 0
  private look = 0

  constructor(story: Story) {
    this.story = story
    story.clock.onHour((total) => this.hour(total))
  }

  get route(): RouteDef | null {
    return this.def
  }
  get total(): number {
    return this.track?.at[this.track.at.length - 1] ?? 0
  }

  begin(ref: Ref<'route'>) {
    this.def = this.story.content.get('route', ref)
    this.track = this.build(this.def)
    this.passed.clear()
    this.km = Number.isNaN(this.story.places.player.x) ? 0 : (this.project(this.story.places.player)?.km ?? 0)
    // Stops behind the starting point were never on the way.
    for (const s of this.track.stops) if (s.km < this.km - 0.05) this.passed.add(idOf(s.def.at))
    this.weatherAt = this.story.clock.total
    this.announce('begin', null)
    this.story.touch()
  }

  view(): JourneyView | null {
    const { def, track, story } = this
    if (!def || !track) return null
    const name = (p: string) => story.nameOf(p)
    const behind = track.stops.filter((s) => s.km <= this.km + 0.01 || this.passed.has(idOf(s.def.at)))
    const ahead = this.nextStop()
    const last = behind.length ? idOf(behind[behind.length - 1].def.at) : null
    return {
      route: def.id,
      name: story.say(`route.${def.id}.name`, def.name),
      km: this.km,
      total: this.total,
      progress: this.total > 0 ? this.km / this.total : 0,
      last: last === null ? null : { place: last, name: name(last) },
      next: ahead && { place: idOf(ahead.def.at), name: name(idOf(ahead.def.at)), km: Math.max(0, ahead.km - this.km) },
      blockedAt: this.gate()?.place ?? null,
    }
  }

  /**
   * Cover ground without playing every step. Stops early at the next stop, when
   * something happens on the road, or where the road is closed.
   */
  travel(hours: number): TravelResult {
    const { def, story } = this
    const out: TravelResult = { km: 0, hours: 0, halt: null, place: null }
    if (!def || !this.track) return out
    const pace = def.pace ?? 4
    while (out.hours < hours - 1e-9 && out.halt === null) {
      if (this.km >= this.total - 1e-6) {
        this.checkEnd()
        out.halt = 'arrived'
        break
      }
      const gate = this.gate()
      if (gate && gate.km <= this.km + 1e-6) {
        out.halt = 'blocked'
        out.place = gate.place
        break
      }
      const step = Math.min(1, hours - out.hours)
      const stop = this.nextStop()
      const goal = Math.min(this.km + pace * step, stop?.km ?? Number.POSITIVE_INFINITY, gate?.km ?? Number.POSITIVE_INFINITY, this.total)
      const took = Math.max((goal - this.km) / pace, 1e-6)
      out.km += goal - this.km
      out.hours += took
      this.km = goal
      const at = this.pointAt(goal)
      story.places.movePlayer(at.x, at.z)
      story.clock.advance(took)
      story.settle()
      if (stop && goal >= stop.km - 1e-6) {
        out.halt = 'stop'
        out.place = idOf(stop.def.at)
        this.arriveAt(stop.def)
      } else if (def.events?.length && story.dice.chance(((def.eventsPerDay ?? 1) / 10) * took)) {
        const ready = story.director.candidates().filter((e) => def.events?.some((r) => idOf(r) === e.id))
        const pick = story.dice.weighted(ready, (e) => e.weight ?? 1)
        if (pick) {
          out.halt = 'event'
          story.director.trigger(pick.id)
        }
      }
      this.checkEnd()
    }
    story.settle()
    return out
  }

  /** Rest here until morning, or for some hours. Leaves a checkpoint. */
  camp(hours?: number) {
    const { story } = this
    story.checkpoints.set()
    const start = story.clock.total
    if (hours === undefined) story.clock.skipTo(settings.wakeHour)
    else story.clock.advance(hours)
    story.events.emit('story:rest', { hours: story.clock.total - start, place: story.places.at()?.id ?? null })
    story.settle()
  }

  /** The position this many kilometers along the route. */
  pointAt(km: number): Point {
    const t = this.track as Track
    const d = clamp(km, 0, this.total)
    let i = 1
    while (i < t.at.length - 1 && t.at[i] < d) i++
    const f = (d - t.at[i - 1]) / Math.max(1e-9, t.at[i] - t.at[i - 1])
    const a = t.points[i - 1]
    const b = t.points[i]
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }
  }

  /** @internal Follow a player who is walking it for real. */
  _tick(dt: number) {
    if (!this.def || !this.track) return
    this.look -= dt
    if (this.look > 0) return
    this.look = 0.5
    const { player } = this.story.places
    if (Number.isNaN(player.x)) return
    const on = this.project(player)
    if (!on || on.off > settings.strayKm) return
    this.km = on.km
    for (const s of this.track.stops) {
      if (!this.passed.has(idOf(s.def.at)) && testCondition(s.def.if, this.story) && this.story.places.isInside(s.def.at))
        this.arriveAt(s.def)
    }
    this.checkEnd()
  }

  /** @internal The last stop may hold the journey open until something is settled there. */
  _settle() {
    if (this.track && this.km >= this.total - 0.05) this.checkEnd()
  }

  private arriveAt(stop: StopDef) {
    const id = idOf(stop.at)
    if (this.passed.has(id)) return
    this.passed.add(id)
    this.announce('stop', id)
    this.story.apply(stop.enter)
    this.story.touch()
  }
  private checkEnd() {
    const { def } = this
    if (!def || this.finished.has(def.id) || this.km < this.total - 0.05 || this.gate()) return
    this.finished.add(def.id)
    this.announce('arrive', null)
    this.story.apply(def.arrive)
    this.story.touch()
  }
  private announce(change: 'begin' | 'stop' | 'arrive', place: string | null) {
    this.story.events.emit('story:journey', { change, place, view: this.view() as JourneyView })
  }

  private nextStop() {
    return (
      this.track?.stops.find((s) => !this.passed.has(idOf(s.def.at)) && s.km >= this.km - 0.05 && testCondition(s.def.if, this.story)) ??
      null
    )
  }
  /** The nearest point ahead where the road is closed. */
  private gate(): { km: number; place: string } | null {
    const s = this.track?.stops.find((x) => x.def.until !== undefined && x.km >= this.km - 0.05 && !testCondition(x.def.until, this.story))
    return s ? { km: s.km, place: idOf(s.def.at) } : null
  }

  private hour(total: number) {
    const { def, story } = this
    if (!def?.weather || total < this.weatherAt) return
    this.weatherAt = total + (def.weatherEvery ?? 6)
    const along = this.total > 0 ? this.km / this.total : 0
    const open = def.weather.filter((w) => (!w.along || (along >= w.along[0] && along <= w.along[1])) && testCondition(w.if, story))
    const pick = story.dice.weighted(open, (w) => w.weight)
    if (pick) story.clock.setWeather(pick.weather)
  }

  private project(p: Point): { km: number; off: number } | null {
    const t = this.track
    if (!t) return null
    let best: { km: number; off: number } | null = null
    for (let i = 1; i < t.points.length; i++) {
      const a = t.points[i - 1]
      const b = t.points[i]
      const dx = b.x - a.x
      const dz = b.z - a.z
      const f = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / Math.max(1e-9, dx * dx + dz * dz), 0, 1)
      const off = Math.hypot(a.x + dx * f - p.x, a.z + dz * f - p.z) / 1000
      if (!best || off < best.off - 1e-6) best = { off, km: t.at[i - 1] + (t.at[i] - t.at[i - 1]) * f }
    }
    return best
  }
  private build(def: RouteDef): Track {
    const { places } = this.story
    const points = def.path.map((p) => {
      if (typeof p === 'string' || 'id' in p) return places.positionOf(p as Ref<'place'>)
      return 'lat' in p ? places.project(p.lat, p.lon) : { x: p[0], z: p[1] }
    })
    const at = [0]
    for (let i = 1; i < points.length; i++)
      at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z) / 1000)
    this.track = { points, at, stops: [] }
    const stops = (def.stops ?? []).map((s) => ({ def: s, km: this.project(places.positionOf(s.at))?.km ?? 0 }))
    return { points, at, stops: stops.sort((a, b) => a.km - b.km) }
  }

  reset() {
    this.def = null
    this.track = null
    this.km = 0
    this.passed.clear()
    this.finished.clear()
    this.weatherAt = 0
  }
  save() {
    return { route: this.def?.id ?? null, km: this.km, passed: [...this.passed], finished: [...this.finished], weatherAt: this.weatherAt }
  }
  load(d: ReturnType<Journey['save']>) {
    this.reset()
    for (const f of d.finished) this.finished.add(f)
    const def = d.route === null ? undefined : this.story.content.find('route', d.route)
    if (!def) return
    this.def = def
    this.track = this.build(def)
    this.km = clamp(d.km, 0, this.total)
    this.weatherAt = d.weatherAt
    for (const p of d.passed) this.passed.add(p)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    'story:journey': { change: 'begin' | 'stop' | 'arrive'; place: string | null; view: JourneyView }
    /** The player slept or made camp. */
    'story:rest': { hours: number; place: string | null }
  }
}
