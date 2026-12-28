import { hypot } from '@gf/core'
import { type Content, contentKind, idOf, type Made, made, type Ref } from './content.ts'

export type PlaceKind = 'settlement' | 'building' | 'landmark' | 'wild' | 'camp' | 'dungeon' | 'road' | 'arena' | (string & {})

export interface PlaceDef {
  id: string
  name: string
  kind?: PlaceKind
  /** World coordinates in meters (offset from `within`, if given), or a real place on the map. */
  at: readonly [x: number, z: number] | { lat: number; lon: number }
  within?: Ref<'place'>
  /** Meters from the center that count as being there. */
  radius: number
  /**
   * What stands here. For a settlement, the style its homes are built in:
   * 'cottage', 'log-cabin'. For anything else, what the building is, such as
   * 'inn', 'forge', or 'chapel', or the style of one, such as 'round-tower'.
   */
  look?: string
  /** Which way the front of the building faces, as a compass bearing: 90 is east. The nearest street, if left out. */
  facing?: number
  /** How many live in a settlement, which decides how many homes it has. Its size decides, if left out. */
  people?: number
  /** The player can rest and return here, and nothing attacks unannounced. */
  safe?: boolean
  /** On the map from the start. Otherwise it appears when the player finds it. */
  known?: boolean
  about?: string
  tags?: readonly string[]
}

export const definePlace = (place: PlaceDef): Made<'place', PlaceDef> => made('place', place)

declare module './content.ts' {
  interface ContentKinds {
    place: PlaceDef
  }
}
contentKind('place', {
  noun: 'place',
  visit: (p, v) => {
    v.ref('place', p.within)
    if (!(p.radius > 0)) v.error(`The radius is ${p.radius}, so nobody can ever be here. Give it a size in meters.`)
  },
  strings: (p, add) => {
    add(`place.${p.id}.name`, p.name)
    if (p.about) add(`place.${p.id}.about`, p.about)
  },
})

export interface Point {
  x: number
  z: number
}

/** Where things are, where the player is, and what they've discovered. */
export class Places {
  /** Places the player has been to or been told about. */
  readonly found = new Set<string>()
  /** The player's position. NaN until they appear. */
  readonly player: Point = { x: Number.NaN, z: Number.NaN }
  private readonly content: Content
  /** Turn latitude and longitude into world coordinates. */
  readonly project: (lat: number, lon: number) => Point
  private readonly resolved = new Map<string, Point>()
  private readonly doorsteps = new Map<string, Point>()
  private inside = new Set<string>()
  /** @internal */
  _entered: (place: string) => void = () => {}
  /** @internal */
  _left: (place: string) => void = () => {}
  /** @internal */
  _found: (place: string) => void = () => {}

  constructor(content: Content, project?: (lat: number, lon: number) => Point) {
    this.content = content
    this.project =
      project ??
      (() => {
        throw new Error(
          'A place uses latitude and longitude, but the story has no map to put it on. Pass `project` to storyModule, or install the world module first.',
        )
      })
    this.reset()
  }

  /** World position of a place's center. */
  positionOf(ref: Ref<'place'>): Point {
    const id = idOf(ref)
    let p = this.resolved.get(id)
    if (p) return p
    const def = this.content.get('place', id)
    if ('lat' in def.at) p = this.project(def.at.lat, def.at.lon)
    else {
      const base = def.within === undefined ? { x: 0, z: 0 } : this.positionOf(def.within)
      p = { x: base.x + def.at[0], z: base.z + def.at[1] }
    }
    this.resolved.set(id, p)
    return p
  }
  /** Where people stand when they are at a place. That's its middle, unless something solid stands there and `doorstep` said so. */
  standAt(ref: Ref<'place'>): Point {
    return this.doorsteps.get(idOf(ref)) ?? this.positionOf(ref)
  }
  /** Say where people stand at a place they can't walk into: in front of the door. */
  doorstep(ref: Ref<'place'>, at: Point) {
    this.doorsteps.set(idOf(ref), { x: at.x, z: at.z })
  }
  /** Recompute positions after the map projection changes. */
  refresh() {
    this.resolved.clear()
  }

  /** Meters from the player to a place's edge. Zero when inside. */
  distanceTo(ref: Ref<'place'>): number {
    const p = this.positionOf(ref)
    const d = hypot(p.x - this.player.x, p.z - this.player.z) - this.content.get('place', ref).radius
    return Number.isNaN(d) ? Number.POSITIVE_INFINITY : Math.max(0, d)
  }
  isInside(ref: Ref<'place'>): boolean {
    return this.distanceTo(ref) === 0
  }
  contains(ref: Ref<'place'>, p: Point): boolean {
    const c = this.positionOf(ref)
    return hypot(c.x - p.x, c.z - p.z) <= this.content.get('place', ref).radius
  }
  /** The most specific place at a point, by default where the player is. */
  at(p: Point = this.player): PlaceDef | null {
    let best: PlaceDef | null = null
    for (const def of this.content.all('place')) if (this.contains(def.id, p) && (!best || def.radius < best.radius)) best = def
    return best
  }
  /** Every place the player is in, largest first. */
  here(): PlaceDef[] {
    return this.content
      .all('place')
      .filter((d) => this.isInside(d.id))
      .sort((a, b) => b.radius - a.radius)
  }
  nearest(p: Point, accept: (place: PlaceDef) => boolean = () => true): PlaceDef | null {
    let best: PlaceDef | null = null
    let bestD = Number.POSITIVE_INFINITY
    for (const def of this.content.all('place')) {
      if (!accept(def)) continue
      const c = this.positionOf(def.id)
      const d = hypot(c.x - p.x, c.z - p.z) - def.radius
      if (d < bestD) {
        bestD = d
        best = def
      }
    }
    return best
  }

  /** Tell the story where the player is. */
  movePlayer(x: number, z: number) {
    this.player.x = x
    this.player.z = z
    const now = new Set<string>()
    for (const def of this.content.all('place')) if (this.isInside(def.id)) now.add(def.id)
    const before = this.inside
    this.inside = now
    for (const id of before) if (!now.has(id)) this._left(id)
    for (const id of now) {
      if (before.has(id)) continue
      this.reveal(id)
      this._entered(id)
    }
  }
  reveal(ref: Ref<'place'>) {
    const id = this.content.get('place', ref).id
    if (this.found.has(id)) return
    this.found.add(id)
    this._found(id)
  }

  reset() {
    this.found.clear()
    this.inside.clear()
    this.player.x = this.player.z = Number.NaN
    for (const p of this.content.all('place')) if (p.known) this.found.add(p.id)
  }
  save(): { found: string[]; player: [x: number, z: number] | null } {
    return { found: [...this.found], player: Number.isNaN(this.player.x) ? null : [this.player.x, this.player.z] }
  }
  load(d: ReturnType<Places['save']>) {
    this.reset()
    for (const id of d.found) if (this.content.has('place', id)) this.found.add(id)
    if (d.player) {
      ;[this.player.x, this.player.z] = d.player
      // Already being somewhere isn't arriving.
      for (const def of this.content.all('place')) if (this.isInside(def.id)) this.inside.add(def.id)
    }
  }
}
