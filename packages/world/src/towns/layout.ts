import { angleDelta, clamp, hashString, lerp, Rng, simplex2, smoothstep, yawOf } from '@gf/core'
import type { GroundKind } from '../types.ts'
import { type PublicBuilding, type RoleStyle, type TownCustoms, townCustoms } from './customs.ts'
import {
  along,
  Bins,
  corners,
  crossing,
  fromSegment,
  heightOfSquare,
  joined,
  Line,
  nearestIn,
  outside,
  type Rect,
  type Road,
  rect,
  rectOf,
  segmentToRect,
  touching,
  turned,
} from './shapes.ts'
import { type Sketch, sketch } from './sketch.ts'
import type { FixedLot, HouseModel, Lot, Spot, Square, Street, TownGround, TownKind, TownSite, TownWall, WallKind } from './types.ts'

/** How tightly a kind of place is built. Meters. */
interface Manner {
  /** Main street, side streets, and lanes, edge to edge. */
  widths: readonly [number, number, number]
  /** Between one side street and the next. */
  block: readonly [number, number]
  /** Between neighbors. */
  gap: readonly [number, number]
  /** From the edge of the street to the house. */
  setback: readonly [number, number]
  /** Along the street, and away from it. */
  square: readonly [number, number]
  /** Between streets that run side by side: two houses with their yards. */
  deep: number
  /** The most a footprint may rise from one corner to another. */
  relief: number
}

const manners: Record<TownKind, Manner> = {
  city: { widths: [9, 6, 4], block: [36, 54], gap: [0.3, 1.4], setback: [0.6, 1.6], square: [48, 36], deep: 30, relief: 2 },
  town: { widths: [7, 5, 3.4], block: [40, 62], gap: [0.8, 4.5], setback: [0.9, 2.6], square: [36, 27], deep: 34, relief: 2.2 },
  port: { widths: [7.5, 5, 3.4], block: [38, 58], gap: [0.6, 3.6], setback: [0.9, 2.4], square: [36, 26], deep: 33, relief: 2.2 },
  village: { widths: [4.6, 3.4, 2.4], block: [52, 84], gap: [4, 14], setback: [1.8, 5.5], square: [27, 20], deep: 42, relief: 2.4 },
  farm: { widths: [3.4, 2.8, 2.2], block: [70, 110], gap: [7, 18], setback: [3, 8], square: [22, 19], deep: 46, relief: 2.4 },
  castle: { widths: [4.6, 3.4, 2.6], block: [40, 60], gap: [2, 6], setback: [1.4, 3], square: [24, 20], deep: 34, relief: 3 },
  temple: { widths: [5, 3.4, 2.6], block: [50, 80], gap: [4, 10], setback: [2, 5], square: [30, 24], deep: 40, relief: 2.4 },
  camp: { widths: [2.6, 2.2, 1.8], block: [50, 80], gap: [2.5, 7], setback: [1.4, 3], square: [18, 16], deep: 30, relief: 2 },
  ruin: { widths: [4.2, 3, 2.2], block: [48, 76], gap: [5, 18], setback: [1.6, 6], square: [26, 20], deep: 40, relief: 2.6 },
}

/** More homes than this and the town shrinks to its core. The rest of a great city is open ground. */
export const MOST_HOMES = 1200
/** How many live in a place that doesn't say. */
export const peopleOf = ({ people, radius, kind }: Pick<TownSite, 'people' | 'radius' | 'kind'>) =>
  people ?? Math.round(((Math.PI * radius ** 2) / 10_000) * (kind === 'city' || kind === 'town' || kind === 'port' ? 150 : 45))
/** The furthest out that houses can get, before the plan is known. No building in a town holds more than 20 people on average. */
export const builtRadius = (s: Pick<TownSite, 'people' | 'radius' | 'kind'>) =>
  s.radius * Math.min(1, Math.sqrt((MOST_HOMES * 20) / Math.max(1, peopleOf(s))))
/** The furthest a town reaches with its fields. */
export const fieldsOf = (s: TownSite, radius: number) => Math.min(s.fields ?? Infinity, radius * 2.4 + 60)
/** Meters a street advances before it may turn. */
const STEP = 8
const TURNS = [0, -0.1, 0.1, -0.22, 0.22, -0.36, 0.36, -0.52, 0.52]
/** Different models of one style. */
const SEEDS = 12

/** A street while it's being planned. */
export interface Way {
  line: Line
  width: number
  rank: number
  ground: GroundKind
  paved: boolean
  /** Streets it begins and ends on. An open end runs out into the land. */
  from: Way | null
  to: Way | null
  /** Where it ends at a house rather than at a street. */
  door: Lot | null
  /** Leads somewhere outside of town, so it stays even if nobody lives on it. */
  kept: boolean
  y: number[]
}

export interface Segment {
  a: Spot
  b: Spot
  half: number
  /** A path from a door, which always stays clear. */
  path: boolean
}

interface Front {
  line: Line
  /** 1 for the right of travel, as seen from above with -Z up, -1 for the left. */
  side: number
  half: number
  /** Paths end at least this far from its ends, because the paving is rounded off there. */
  round: number
  from: number
  to: number
  rank: number
}

type Choice = { model: HouseModel; weight: number; within: number; beyond: number }

const householdOf = (style: string) => townCustoms.of(style).household ?? 5.2

const quiet = (points: readonly Spot[], closed = false) => new Line(points, closed)

/**
 * Lays out streets and houses. Everything it decides follows from the site's
 * seed and the ground, in a fixed order, so a town is the same wherever and
 * whenever it's planned.
 */
export class Layout {
  readonly site: TownSite
  readonly ground: TownGround
  readonly kind: TownKind
  readonly customs: TownCustoms
  readonly manner: Manner
  readonly seed: number
  readonly people: number
  /** Meters within which it's built up. */
  readonly radius: number
  /** How many homes to look for room for. */
  readonly want: number
  readonly middle: Spot
  readonly ways: Way[] = []
  readonly lots: Lot[] = []
  square: Square | null = null
  /** Where boats are pulled up, and the way to the water from there. */
  landing: (Spot & { dx: number; dz: number }) | null = null
  readonly walls: TownWall[] = []
  /** Houses and gardens. */
  readonly solids = new Bins<Rect>()
  /** Streets, and the paths from doors. */
  readonly lines = new Bins<Segment>(16)
  private readonly rng: Rng
  private readonly fixed: { spec: FixedLot; role: string; model: HouseModel; form: Sketch; reach: number; rect: Rect | null }[] = []
  private readonly homes: Choice[]
  /** Roads the land already has, and the one that became the main street. */
  private readonly roads: readonly Road[]
  private through: Road | null = null
  /** People there are homes for, fewer than live here if the town is too big to build whole. */
  private readonly dwellers: number
  private count = 0
  /** Houses stand around an open middle instead of along streets. */
  private readonly ringed: boolean
  /** Multiplies how many meters of lane there are for each home. */
  private readonly roomy: number
  /** Share of the people who got a home, 0..1. */
  housed = 0

  constructor(site: TownSite, ground: TownGround, roomy = 1) {
    this.site = site
    this.ground = ground
    this.roomy = roomy
    this.kind = site.kind ?? 'village'
    this.manner = manners[this.kind]
    const styles = typeof site.style === 'string' ? [site.style] : site.style
    if (!styles.length) throw new Error(`The town "${site.id}" has no building style. Give \`style\` one of \`buildings.styles\`.`)
    if (!(site.radius > 0))
      throw new Error(`The town "${site.id}" has a radius of ${site.radius}. Give it one in meters, such as 90 for a village.`)
    this.customs = townCustoms.of(styles[0])
    this.roads = joined(site.roads ?? [])
    this.ringed = this.kind === 'castle' || this.kind === 'camp' || this.customs.layout === 'ring'
    this.seed = site.seed ?? hashString(site.id)
    this.rng = new Rng(`town:${this.seed}`)
    this.people = peopleOf(site)
    const guess = this.people / householdOf(styles[0])
    this.homes = this.chooseHomes(styles, guess)
    // Rows of townhouses hold several families, so a mix needs fewer buildings.
    const [weight, held] = this.homes.reduce(
      ([w, p], h) => [w + h.weight * Math.min(1, h.within), p + h.weight * Math.min(1, h.within) * householdOf(h.model.style)],
      [0, 0],
    )
    const all = Math.max(1, Math.round(this.people / (held / weight)))
    this.want = Math.min(MOST_HOMES, all)
    this.radius = all > MOST_HOMES ? site.radius * Math.sqrt(MOST_HOMES / all) : site.radius
    this.dwellers = this.people * Math.min(1, MOST_HOMES / all)
    for (const spec of site.fixed ?? []) this.addFixed(spec)
    this.middle = this.findMiddle()
    if (this.kind === 'castle') this.addKeep()
  }

  run() {
    if (this.ringed) this.layRing()
    else {
      const main = this.layMain()
      this.laySideRoads()
      this.setSquare(main)
      this.layLanes()
      this.layLanding()
    }
    this.keepRoads()
    this.placeFixed()
    this.placePublic()
    this.placeHomes()
    this.placeBarns()
    this.placeStalls()
    this.trimLanes()
    this.placeWalls()
    this.level()
  }

  // --- reading the land ---

  height(x: number, z: number) {
    return this.ground.heightAt(x, z)
  }
  wet(x: number, z: number, reach = 0): boolean {
    const { ground } = this
    if (ground.waterAt(x, z) !== null) return true
    if (reach > 0)
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4
        if (ground.waterAt(x + Math.cos(a) * reach, z + Math.sin(a) * reach) !== null) return true
      }
    return false
  }
  /** Which way is up, and how steeply. */
  private gradient(x: number, z: number, h: number): Spot {
    return { x: (this.height(x + h, z) - this.height(x - h, z)) / (2 * h), z: (this.height(x, z + h) - this.height(x, z - h)) / (2 * h) }
  }
  /** How much the ground rises across a rectangle, or Infinity if part of it is wet. */
  relief(r: Rect, shore = 1.5): number {
    let [lo, hi] = [Infinity, -Infinity]
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const lx = i * (r.hw + shore)
        const lz = j * (r.hd + shore)
        if (this.ground.waterAt(r.x + lx * r.cos + lz * r.sin, r.z - lx * r.sin + lz * r.cos) !== null) return Infinity
        const h = this.height(r.x + i * r.hw * r.cos + j * r.hd * r.sin, r.z - i * r.hw * r.sin + j * r.hd * r.cos)
        lo = Math.min(lo, h)
        hi = Math.max(hi, h)
      }
    return hi - lo
  }
  private mean(r: Rect): number {
    let sum = 0
    for (const i of [-1, -0.4, 0.4, 1])
      for (const j of [-1, -0.4, 0.4, 1])
        sum += this.height(r.x + i * r.hw * r.cos + j * r.hd * r.sin, r.z - i * r.hw * r.sin + j * r.hd * r.cos)
    return sum / 16
  }
  away(x: number, z: number) {
    return Math.hypot(x - this.middle.x, z - this.middle.z)
  }
  /** Is this too close to a house a story has put here? Until they've been turned to a street, they count as round. */
  private taken(x: number, z: number, gap: number) {
    return this.fixed.some((f) => (f.rect ? outside(f.rect, x, z) : Math.hypot(f.spec.x - x, f.spec.z - z) - f.reach) < gap)
  }

  /** The site's own middle, or the nearest dry and fairly level ground. */
  private findMiddle(): Spot {
    const { site } = this
    let best: Spot = { x: site.x, z: site.z }
    let least = Infinity
    for (let ring = 0; ring <= 8; ring++)
      for (let i = 0; i < Math.max(1, ring * 6); i++) {
        const [a, r] = [(i / Math.max(1, ring * 6)) * Math.PI * 2, (ring * site.radius) / 14]
        const [x, z] = [site.x + Math.cos(a) * r, site.z + Math.sin(a) * r]
        const g = this.gradient(x, z, 10)
        let cost = (this.wet(x, z, 9) ? 40 : 0) + Math.max(0, Math.hypot(g.x, g.z) - 0.12) * 60 + ring
        // Houses in a ring all depend on the ground around one point.
        if (this.ringed) for (const r of [18, 30, 42]) if (this.wet(x, z, r)) cost += 9
        if (cost < least) {
          least = cost
          best = { x, z }
        }
      }
    return best
  }

  // --- choosing buildings ---

  private modelOf(style: RoleStyle, seed: number, open = false): HouseModel {
    const s = typeof style === 'string' ? { style } : style
    const ruined = this.kind === 'ruin'
    // Doors and wear follow from the seed, so that towns share models with each other.
    return {
      style: s.style,
      seed,
      size: 'size' in s ? s.size : undefined,
      doors: ruined ? 'none' : open || seed % 4 === 1 ? 'open' : 'closed',
      wear: ruined ? 0.95 : [0.3, 0.42, 0.55][seed % 3],
    }
  }

  private chooseHomes(styles: readonly string[], want: number): Choice[] {
    const rng = this.rng.fork('homes')
    const out: Choice[] = []
    const add = (style: string, count: number, share: number, within = Infinity, beyond = 0) => {
      const seeds = rng.shuffle(Array.from({ length: SEEDS }, (_, i) => i + 1)).slice(0, count)
      for (const seed of seeds) out.push({ model: this.modelOf(style, seed), weight: share / count, within, beyond })
    }
    for (const [i, s] of styles.entries()) add(s, i ? 3 : clamp(3 + Math.floor(want / 7), 3, styles.length > 1 ? 5 : 8), 1 / (1 + i * 1.6))
    for (const h of this.customs.homes ?? [])
      if (!h.kinds || h.kinds.includes(this.kind)) add(h.style, clamp(1 + Math.floor(want / 14), 1, 4), h.share, h.within, h.beyond)
    return out
  }
  private pickHome(rng: Rng, rim: number, last: HouseModel | null): HouseModel {
    return rng.weighted(this.homes, (h) => (rim > h.within || rim < h.beyond ? 0 : h.model === last ? h.weight * 0.1 : h.weight)).model
  }

  /** Stories name places like `heron-inn`, which says enough. */
  private roleOf(f: FixedLot): string {
    if (f.role) return f.role
    const { roles = {}, work = {} } = this.customs
    return f.id.split(/[^a-z]+/i).findLast((w) => w in roles || w in work) ?? 'home'
  }
  private styleOf(role: string): RoleStyle {
    return this.customs.roles?.[role] ?? this.homes[0].model.style
  }

  private addFixed(spec: FixedLot) {
    const role = this.roleOf(spec)
    const model = this.modelOf(spec.style ?? this.styleOf(role), 1 + (hashString(spec.id) % SEEDS), true)
    const form = sketch(model)
    this.fixed.push({
      spec,
      role,
      model,
      form,
      reach: Math.max(...[0, 2].flatMap((i) => [1, 3].map((j) => Math.hypot(form.box[i], form.box[j])))),
      rect: null,
    })
  }
  /** Castles are built around one, on the best ground. */
  private addKeep() {
    if (this.fixed.some((f) => f.role === 'keep')) return
    this.addFixed({
      id: `${this.site.id}/keep`,
      role: 'keep',
      style: typeof this.customs.roles?.keep === 'string' ? undefined : 'keep',
      x: this.middle.x,
      z: this.middle.z,
    })
  }

  // --- streets ---

  private paving(rank: number): { ground: GroundKind; paved: boolean } {
    const p = this.customs.paving?.[this.kind] ?? this.customs.paving?.any
    const ground = p ? (rank === 0 ? p.main : p.lanes) : rank === 0 ? 'road' : 'dirt'
    return { ground, paved: ground === 'cobble' }
  }

  private addWay(
    points: readonly Spot[],
    rank: number,
    o: { from?: Way | null; to?: Way | null; closed?: boolean; width?: number; kept?: boolean } = {},
  ): Way {
    const way: Way = {
      line: quiet(points, o.closed),
      width: o.width ?? this.manner.widths[Math.min(2, rank)],
      rank,
      ...this.paving(rank),
      from: o.from ?? null,
      to: o.to ?? null,
      door: null,
      kept: o.kept ?? rank === 0,
      y: [],
    }
    this.ways.push(way)
    this.addLine(way.line, way.width / 2)
    return way
  }
  private addLine(line: Line, half: number, path = false) {
    for (let i = 0; i < line.segments; i++) {
      const [a, b] = [line.end(i), line.end(i + 1)]
      this.lines.add(
        { a, b, half, path },
        Math.min(a.x, b.x) - half,
        Math.min(a.z, b.z) - half,
        Math.max(a.x, b.x) + half,
        Math.max(a.z, b.z) + half,
      )
    }
  }

  /**
   * Lay a street one step at a time. It prefers even ground, keeps clear of
   * water and of houses already promised, and ends where it meets another street.
   */
  private grow(
    from: Spot,
    heading: number,
    o: { length: number; rank: number; parent?: Way; straight?: number; goal?: Spot },
  ): { points: Spot[]; to: Way | null; done: boolean } {
    const points: Spot[] = [from]
    const half = this.manner.widths[o.rank] / 2
    const [grade, tilt] = o.rank === 0 ? [46, 12] : [20, 8]
    const salt = this.seed + this.ways.length * 31
    let at = from
    let dir = heading
    for (let gone = 0; gone < o.length; gone += STEP) {
      const free = gone >= (o.straight ?? 0)
      const bend = 0.13 * simplex2(gone / 95, o.rank * 7.3, salt)
      const h0 = this.height(at.x, at.z)
      if (o.goal) {
        const left = Math.hypot(o.goal.x - at.x, o.goal.z - at.z)
        if (left < STEP * 1.6) {
          points.push(o.goal)
          return { points, to: null, done: true }
        }
      }
      let best: { at: Spot; dir: number } | null = null
      let least = Infinity
      for (const turn of free ? TURNS : [0]) {
        const a = dir + turn
        const [dx, dz] = [Math.cos(a), Math.sin(a)]
        const next = { x: at.x + dx * STEP, z: at.z + dz * STEP }
        if (this.blocked(next, dx, dz, half)) continue
        const far = { x: at.x + dx * 24, z: at.z + dz * 24 }
        const slope = (this.height(next.x, next.z) - h0) / STEP
        if (Math.abs(slope) > 0.42) continue
        const long = (this.height(far.x, far.z) - h0) / 24
        const across = (this.height(next.x - dz * 5, next.z + dx * 5) - this.height(next.x + dz * 5, next.z - dx * 5)) / 10
        const wanted = o.goal ? Math.atan2(o.goal.z - at.z, o.goal.x - at.x) : heading
        let cost =
          grade * (slope * slope + long * long) +
          tilt * across * across +
          ((turn - bend) / 0.3) ** 2 * 0.5 +
          (angleDelta(wanted, a) / (o.goal ? 0.5 : 0.95)) ** 2 * 0.7
        if (this.blocked(far, dx, dz, half)) cost += 2.5
        cost += this.crowding(next, a, o.parent ?? null, gone)
        if (cost < least) {
          least = cost
          best = { at: next, dir: a }
        }
      }
      if (!best) return { points, to: null, done: false }
      const met = this.meets(at, best.at, points.length === 1 ? (o.parent ?? null) : null, o.rank === 0 ? 0 : 7)
      if (met) {
        // Turning onto a street from too close beside it would leave a sliver of land in between.
        if (Math.hypot(met.at.x - at.x, met.at.z - at.z) < 2.5 && points.length > 1) points.pop()
        points.push(met.at)
        return { points, to: met.way, done: true }
      }
      at = best.at
      dir = best.dir
      points.push(at)
    }
    return { points, to: null, done: !o.goal }
  }
  private blocked(p: Spot, dx: number, dz: number, half: number): boolean {
    const w = half + 1.6
    const { ground } = this
    if (
      ground.waterAt(p.x, p.z) !== null ||
      ground.waterAt(p.x - dz * w, p.z + dx * w) !== null ||
      ground.waterAt(p.x + dz * w, p.z - dx * w) !== null
    )
      return true
    return this.taken(p.x, p.z, half + 0.8) || (this.square !== null && outside(this.squareRect(this.square), p.x, p.z) < half)
  }
  /** Streets that run side by side need room for two houses between them. */
  private crowding(p: Spot, dir: number, parent: Way | null, gone: number): number {
    const { deep } = this.manner
    let cost = 0
    for (const s of this.lines.near(p.x, p.z, deep)) {
      const d = fromSegment(s.a, s.b, p.x, p.z)
      if (d > deep || (parent && gone < deep * 1.2 && parent.line.nearest(p.x, p.z).d <= d + 0.1)) continue
      const facing = Math.abs(Math.cos(Math.atan2(s.b.z - s.a.z, s.b.x - s.a.x) - dir))
      if (facing > 0.75) cost = Math.max(cost, 3 * (1 - d / deep))
    }
    return cost
  }
  /** The street that the step from `a` to `b` runs into, or comes within `snap` meters of. */
  private meets(a: Spot, b: Spot, skip: Way | null, snap: number): { way: Way; at: Spot } | null {
    let best: { way: Way; at: Spot } | null = null
    let first = Infinity
    for (const way of this.ways) {
      if (way === skip) continue
      const { line } = way
      for (let i = 0; i < line.segments; i++) {
        const [c, d] = [line.end(i), line.end(i + 1)]
        if (Math.min(c.x, d.x) > Math.max(a.x, b.x) + snap || Math.max(c.x, d.x) < Math.min(a.x, b.x) - snap) continue
        if (Math.min(c.z, d.z) > Math.max(a.z, b.z) + snap || Math.max(c.z, d.z) < Math.min(a.z, b.z) - snap) continue
        const t = crossing(a, b, c, d)
        if (t !== null && t < first) {
          first = t
          best = { way, at: { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) } }
        } else if (t === null && first > 1 && snap > 0) {
          const u = along(c.x, c.z, d.x, d.z, b.x, b.z)
          const at = { x: lerp(c.x, d.x, u), z: lerp(c.z, d.z, u) }
          const gap = Math.hypot(at.x - b.x, at.z - b.z)
          if (gap < snap + way.width / 2 && 1 + gap < first) {
            first = 1 + gap
            best = { way, at }
          }
        }
      }
    }
    return best
  }

  /** The road that passes through, or else a street of its own along the lie of the land. */
  private layMain(): Way {
    const through = this.throughRoad()
    if (through) return through
    const { middle, radius } = this
    const start = this.freeSpot(middle)
    // Along the slope, along the shore, and past whatever a story has put here.
    const g = this.gradient(start.x, start.z, clamp(radius * 0.3, 12, 40))
    const steep = Math.hypot(g.x, g.z)
    const shore = this.shoreward(start, radius * 1.4)
    const chance = this.rng.fork('main').range(0, Math.PI)
    let heading = chance
    let least = Infinity
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI
      const [dx, dz] = [Math.cos(a), Math.sin(a)]
      let cost = 1 - Math.cos((a - chance) * 2)
      cost += steep > 0.015 ? 26 * Math.abs((dx * g.x + dz * g.z) / steep) * Math.min(1, steep / 0.08) : 0
      if (shore) cost += 7 * Math.abs(dx * shore.dx + dz * shore.dz)
      for (const f of this.fixed) {
        const off = Math.abs((f.spec.x - start.x) * -dz + (f.spec.z - start.z) * dx)
        // Far enough to miss it, near enough to serve it.
        cost += Math.min(6, Math.abs(off - f.reach - 5) * 0.22)
      }
      for (const [side, r] of [
        [1, 0.4],
        [1, 0.8],
        [-1, 0.4],
        [-1, 0.8],
      ])
        if (this.wet(start.x + dx * radius * r * side, start.z + dz * radius * r * side)) cost += 6
      if (cost < least) {
        least = cost
        heading = a
      }
    }
    const reach = this.kind === 'farm' ? radius * 0.8 : radius * 1.06
    const straight = this.manner.square[0] * 0.5
    const there = this.grow(start, heading, { length: reach, rank: 0, straight })
    const back = this.grow(start, heading + Math.PI, { length: reach, rank: 0, straight })
    const points = [...back.points.slice(1).reverse(), ...there.points]
    // Hemmed in on every side: a doorstep's worth of street still gives the houses something to face.
    if (points.length < 2) points.push({ x: start.x + Math.cos(heading) * 6, z: start.z + Math.sin(heading) * 6 })
    return this.addWay(points, 0)
  }

  private throughRoad(): Way | null {
    const { middle, radius } = this
    let best: { road: Road; line: Line; at: number } | null = null
    let least = Math.max(24, radius * 0.6)
    for (const road of this.roads) {
      const line = quiet(road.points)
      const near = line.nearest(middle.x, middle.z)
      if (near.d < least) {
        least = near.d
        best = { road, line, at: near.s }
      }
    }
    if (!best) return null
    const { road, line, at } = best
    const reach = radius * 1.06
    const walk = (sign: number) => {
      const out: Spot[] = []
      for (let s = at; s >= 0 && s <= line.length; s += STEP * sign) {
        const p = line.point(s)
        if (this.away(p.x, p.z) > reach) break
        out.push(p)
      }
      return out
    }
    let points: Spot[] = [...walk(-1).reverse(), ...walk(1).slice(1)]
    // Survey lines have kinks, and may run straight through a story's inn.
    for (let pass = 0; pass < 6; pass++) {
      points = points.map((p, i) =>
        i === 0 || i === points.length - 1
          ? p
          : { x: (points[i - 1].x + p.x * 2 + points[i + 1].x) / 4, z: (points[i - 1].z + p.z * 2 + points[i + 1].z) / 4 },
      )
      for (const p of points)
        for (const f of this.fixed) {
          const [dx, dz] = [p.x - f.spec.x, p.z - f.spec.z]
          const d = Math.hypot(dx, dz) || 1
          const need = f.reach + this.manner.widths[0] / 2 + 1.2
          if (d < need) {
            p.x = f.spec.x + (dx / d) * need
            p.z = f.spec.z + (dz / d) * need
          }
        }
    }
    // Where a road crosses water it's a bridge or a ford, and nothing gets built there.
    const dry = longestRun(points, (p) => !this.wet(p.x, p.z, 2))
    if (dry.length < 3) return null
    this.through = road
    return this.addWay(dry, 0, { width: Math.max(road.width, this.manner.widths[0]) })
  }
  /** Other roads that come through town become streets too, as far as the first street they meet. */
  private laySideRoads() {
    const width = this.manner.widths[1]
    const upTo = (run: readonly Spot[]) => {
      const points = [run[0]]
      for (let i = 1; i < run.length; i++) {
        const met = this.meets(run[i - 1], run[i], null, 4)
        points.push(met?.at ?? run[i])
        if (met) return { points, to: met.way }
      }
      return { points, to: null }
    }
    for (const road of this.roads) {
      if (road === this.through) continue
      const half = Math.max(road.width, width) / 2
      const run = longestRun(
        quiet(road.points).dense(STEP),
        (p) => this.away(p.x, p.z) < this.radius && !this.wet(p.x, p.z, 2) && !this.taken(p.x, p.z, half + 0.8),
      )
      // Some maps draw the same road twice.
      const beside = run.filter((p) => (this.nearestStreet(p.x, p.z)?.d ?? Infinity) < 10).length
      if (run.length < 6 || beside > run.length * 0.4) continue
      for (const way of [run, [...run].reverse()]) {
        const { points, to } = upTo(way)
        if (quiet(points).length > 20) this.addWay(points, 1, { to, width: half * 2, kept: true })
        if (!to) break
      }
    }
  }
  /** Outside the town, nothing gets built on a road or plowed over it. */
  private keepRoads() {
    for (const { points, width } of this.roads) {
      const line = quiet(quiet(points).dense(12))
      for (let i = 0; i < line.segments; i++) {
        const [a, b] = [line.end(i), line.end(i + 1)]
        const near = this.nearestStreet((a.x + b.x) / 2, (a.z + b.z) / 2)
        if (!near || near.d > (near.way.width + width) / 2 + 2) this.addLine(quiet([a, b]), width / 2 + 0.6)
      }
    }
  }

  /** The nearest place to `p` where a street could stand. */
  private freeSpot(p: Spot): Spot {
    const gap = this.manner.widths[0] / 2 + 1.2
    for (let r = 0; r < Math.max(60, this.radius); r += 3)
      for (let i = 0; i < Math.max(1, r); i += 3) {
        const a = (i / Math.max(1, r)) * Math.PI * 2 + 0.7
        const q = { x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r }
        if (!this.taken(q.x, q.z, gap) && !this.wet(q.x, q.z, gap)) return q
      }
    return p
  }
  /** Direction of the nearest water, and how far it is. */
  shoreward(p: Spot, reach: number): { dx: number; dz: number; d: number } | null {
    for (let d = 6; d < reach; d += 4)
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2
        const [dx, dz] = [Math.cos(a), Math.sin(a)]
        if (this.ground.waterAt(p.x + dx * d, p.z + dz * d) !== null) return { dx, dz, d }
      }
    return null
  }

  squareRect(s: Square): Rect {
    return rect(s.x, s.z, s.yaw, s.width, s.depth)
  }

  /** Open ground beside the main street, facing it. */
  private setSquare(main: Way) {
    if (this.want < 3) return
    const { line, width } = main
    const near = line.nearest(this.middle.x, this.middle.z).s
    const size = clamp(Math.sqrt(this.want / 40), 0.72, 1.35)
    const [w0, d0] = this.manner.square
    let best: Square | null = null
    // It gets leveled, so a big one may start out quite uneven.
    let least = 2.4 + w0 * size * 0.07
    for (const off of [0, 12, -12, 24, -24, 38, -38])
      for (const side of [1, -1])
        for (const k of [1, 0.78]) {
          const s = near + off
          const [w, d] = [w0 * size * k, d0 * size * k]
          if (s < w * 0.4 || s > line.length - w * 0.4 || Math.abs(off) > this.radius * 0.4) continue
          const p = line.pose(s, w * 0.8)
          const [nx, nz] = [-p.tz * side, p.tx * side]
          const reach = width / 2 + d / 2 - 0.4
          const [x, z] = [p.x + nx * reach, p.z + nz * reach]
          const r = rect(x, z, yawOf(-nx, -nz), w, d)
          const rise = this.relief(r, 3)
          if (rise === Infinity || this.fixed.some((f) => outside(r, f.spec.x, f.spec.z) < f.reach + 0.5)) continue
          if (this.ways.some((w) => w !== main && w.line.under(r) < w.width / 2)) continue
          const cost = rise + Math.abs(off) * 0.02 + (1 - k) * 2
          if (cost >= least) continue
          least = cost
          best = {
            x,
            z,
            y: 0,
            tilt: { x: 0, z: 0 },
            yaw: yawOf(-nx, -nz),
            width: w,
            depth: d,
            round: Math.min(4, d * 0.2),
            ground: this.paving(0).ground === 'cobble' ? 'cobble' : 'dirt',
          }
        }
    this.square = best
  }

  /** Side streets at roughly right angles, nearest the middle first, until there's room for everyone. */
  private layLanes() {
    const { manner, radius } = this
    const rng = this.rng.fork('lanes')
    const frontage = 9 + (manner.gap[0] + manner.gap[1]) / 2
    // Junctions, water, and the square take their share.
    const need = ((this.want * frontage) / 2 / 0.62) * this.roomy
    let have = this.ways.reduce((s, w) => s + w.line.length, 0)
    type Bud = { way: Way; s: number; side: number; cost: number }
    const buds: Bud[] = []
    const bud = (way: Way) => {
      for (const side of [1, -1])
        for (let s = rng.range(0.3, 0.8) * manner.block[0]; s < way.line.length - 14; s += rng.range(...manner.block)) {
          const p = way.line.point(s)
          buds.push({ way, s, side, cost: this.away(p.x, p.z) + way.rank * 22 + rng.range(0, 30) })
        }
    }
    for (const w of this.ways) bud(w)
    for (let tries = 0; have < need && buds.length && tries < 900; tries++) {
      let k = 0
      for (let i = 1; i < buds.length; i++) if (buds[i].cost < buds[k].cost) k = i
      const [b] = buds.splice(k, 1)
      const p = b.way.line.pose(b.s, 10)
      if (this.away(p.x, p.z) > radius * 0.92) continue
      // Another corner this close would leave no room for a house between.
      if (
        this.ways.some(
          (w) =>
            (w.from === b.way || w.to === b.way) &&
            [w.line.end(0), w.line.end(w.line.segments)].some(
              (q) => Math.hypot(q.x - p.x, q.z - p.z) < manner.block[0] * 0.55 && Math.hypot(q.x - p.x, q.z - p.z) > 3,
            ),
        )
      )
        continue
      const rank = Math.min(2, b.way.rank + 1)
      const heading = Math.atan2(p.tx * b.side, -p.tz * b.side) + rng.range(-0.14, 0.14)
      const reach = Math.min(
        radius * 1.5,
        rng.range(
          ...((this.kind === 'city' ? [90, 260] : this.kind === 'village' || this.kind === 'farm' ? [48, 100] : [70, 190]) as [
            number,
            number,
          ]),
        ),
      )
      const { points, to } = this.grow({ x: p.x, z: p.z }, heading, { length: reach, rank, parent: b.way, straight: b.way.width })
      const inside = points.filter((q) => this.away(q.x, q.z) < radius * 1.02)
      const kept = to ? points : inside
      if (kept.length < 4 || quiet(kept).length < 26) continue
      const way = this.addWay(kept, rank, { from: b.way, to })
      have += way.line.length
      bud(way)
    }
  }

  /** A lane down to the nearest shore, for people who keep boats. */
  private layLanding() {
    const { middle, radius } = this
    if (!this.customs.shore?.length) return
    const shore = this.shoreward(middle, radius * 1.3 + 20)
    if (!shore) return
    const { dx, dz } = shore
    let d = shore.d
    while (d > 0 && this.ground.waterAt(middle.x + dx * d, middle.z + dz * d) !== null) d -= 1
    // Boats lie on the last dry ground, and the lane stops short of them.
    if (d < 12) return
    const at = { x: middle.x + dx * d, z: middle.z + dz * d }
    this.landing = { ...at, dx, dz }
    const goal = { x: at.x - dx * 8, z: at.z - dz * 8 }
    const near = this.nearestStreet(goal.x, goal.z)
    if (!near || near.d < 9) return
    const { points, to, done } = this.grow(near.at, Math.atan2(goal.z - near.at.z, goal.x - near.at.x), {
      length: near.d * 1.7 + 20,
      rank: 2,
      parent: near.way,
      goal,
    })
    if (done && points.length > 2) this.addWay(points, 2, { from: near.way, to, kept: true })
  }

  /** Loops around an open middle, with paths leading out. */
  private layRing() {
    const { middle, manner } = this
    const rng = this.rng.fork('ring')
    const forms = this.homes.map((h) => sketch(h.model))
    const wide = Math.max(...forms.map((f) => f.box[2] - f.box[0])) + 4.2
    const deep = Math.max(...forms.map((f) => f.box[3] - f.box[1]))
    const keep = this.fixed.find((f) => f.role === 'keep')
    let r = keep ? keep.reach + 7 : clamp((this.want * 1.2 * wide) / (Math.PI * 2) - manner.setback[0] - 2, 9, 24)
    const width = manner.widths[1]
    const loops: Way[] = []
    for (let room = 0; room < this.want * 1.12 && loops.length < 6; ) {
      const n = Math.max(12, Math.round((r * Math.PI * 2) / STEP))
      const points = Array.from({ length: n }, (_, i): Spot => {
        const a = (i / n) * Math.PI * 2
        let q = r * (1 + 0.07 * simplex2(Math.cos(a) * 1.3, Math.sin(a) * 1.3, this.seed + loops.length))
        while (q > 4 && this.wet(middle.x + Math.cos(a) * q, middle.z + Math.sin(a) * q, width)) q -= 1
        return { x: middle.x + Math.cos(a) * q, z: middle.z + Math.sin(a) * q }
      })
      loops.push(this.addWay(points, 1, { closed: true, width }))
      room += (Math.PI * 2 * (r + manner.setback[0] + 2)) / wide
      r += width / 2 + manner.setback[1] + deep + 5
      if (r > this.radius * 1.4) break
    }
    if (!keep) {
      const inner = loops[0].line.points.reduce((m, p) => Math.min(m, this.away(p.x, p.z)), Infinity) - width / 2 - 0.2
      if (inner > 4)
        this.square = { ...middle, y: 0, tilt: { x: 0, z: 0 }, yaw: 0, width: inner * 2, depth: inner * 2, round: inner, ground: 'dirt' }
    }
    // One path to the water, or along the slope, and another the other way.
    const shore = this.shoreward(middle, this.radius * 2)
    const g = this.gradient(middle.x, middle.z, 25)
    const first = shore ? Math.atan2(shore.dz, shore.dx) : Math.atan2(g.x, -g.z) + (rng.chance(0.5) ? Math.PI : 0)
    for (const [i, a] of [first, first + rng.range(2.3, 3.9)].entries()) {
      let from: Way = loops[0]
      let start: Spot = { x: middle.x + Math.cos(a) * 9, z: middle.z + Math.sin(a) * 9 }
      const s = from.line.nearest(middle.x + Math.cos(a) * 60, middle.z + Math.sin(a) * 60).s
      start = from.line.point(s)
      // Straight through the outer loops, each piece from one to the next.
      let dir = a
      for (const next of [...loops.slice(1), null]) {
        const { points, to } = this.grow(start, dir, {
          length: next ? 60 : this.radius * 1.15 - this.away(start.x, start.z) + 16,
          rank: i ? 1 : 0,
          parent: from,
          straight: next ? 60 : deep + 8,
        })
        if (points.length < 2) break
        this.addWay(points, i ? 1 : 0, { from, to, width: manner.widths[i ? 1 : 0], kept: true })
        if (!to) break
        const [p, q] = points.slice(-2)
        dir = Math.atan2(q.z - p.z, q.x - p.x)
        start = q
        from = to
      }
    }
    if (shore && this.customs.shore?.length) {
      let { d } = shore
      while (d > 0 && this.ground.waterAt(middle.x + shore.dx * d, middle.z + shore.dz * d) !== null) d -= 1
      if (d > r * 0.6) this.landing = { x: middle.x + shore.dx * d, z: middle.z + shore.dz * d, dx: shore.dx, dz: shore.dz }
    }
  }

  // --- houses ---

  /** Is there room for a building or a garden here? */
  fits(r: Rect, o: { gap?: number; street?: number; relief?: number; reach?: number } = {}): boolean {
    if (this.away(r.x, r.z) > (o.reach ?? this.radius * 1.12)) return false
    const { gap = 0.4, street = 0.4 } = o
    const reach = Math.hypot(r.hw, r.hd)
    if (this.square && touching(r, this.squareRect(this.square), 0.2)) return false
    if (this.solids.some(r.x, r.z, reach + gap, (s) => touching(r, s, gap))) return false
    if (this.lines.some(r.x, r.z, reach + street + 1, (s) => segmentToRect(s.a, s.b, r) < s.half + street)) return false
    return this.relief(r) <= (o.relief ?? this.manner.relief)
  }

  addLot(at: Spot, yaw: number, model: HouseModel, role: string, id: string, way: Spot | null, fixed = false): Lot {
    const { box, anchors } = sketch(model)
    const front = anchors.find((a) => a.kind === 'door' && (a.dir?.[2] ?? -1) < -0.5)
    const door = turned(at.x, at.z, yaw, clamp(front?.at[0] ?? 0, box[0] + 0.6, box[2] - 0.6), box[1] - 0.7)
    const lot: Lot = {
      id,
      role,
      fixed,
      model,
      x: at.x,
      z: at.z,
      y: 0,
      yaw,
      width: box[2] - box[0],
      depth: box[3] - box[1],
      box,
      door,
      way: way ?? door,
    }
    this.lots.push(lot)
    const r = rectOf(at.x, at.z, yaw, box)
    this.solids.addRect(r, r)
    this.addLine(quiet([lot.door, lot.way]), 0.7, true)
    return lot
  }

  /** Stand a model beside a line, facing it. `s` is where the near corner goes. */
  private beside(
    f: Front,
    s: number,
    model: HouseModel,
    setback: number,
    jitter: number,
  ): { x: number; z: number; yaw: number; way: Spot } {
    const { box } = sketch(model)
    const wide = box[2] - box[0]
    const p = f.line.pose(s + wide / 2, wide * 0.8)
    const [nx, nz] = [-p.tz * f.side, p.tx * f.side]
    const yaw = yawOf(-nx, -nz) + jitter
    // The model's origin need not be the middle of its footprint.
    const at = turned(p.x + nx * (f.half + setback - box[1]), p.z + nz * (f.half + setback - box[1]), yaw, -(box[0] + box[2]) / 2, 0)
    const { anchors } = sketch(model)
    const front = anchors.find((a) => a.kind === 'door' && (a.dir?.[2] ?? -1) < -0.5)
    const door = turned(at.x, at.z, yaw, clamp(front?.at[0] ?? 0, box[0] + 0.6, box[2] - 0.6), box[1] - 0.7)
    const near = f.line.point(clamp(f.line.nearest(door.x, door.z).s, f.round, f.line.length - f.round))
    const d = Math.hypot(near.x - door.x, near.z - door.z)
    // The path stops where the street begins.
    const t = d > f.half ? (d - f.half * 0.8) / d : 0
    return { ...at, yaw, way: { x: lerp(door.x, near.x, t), z: lerp(door.z, near.z, t) } }
  }

  /** Where houses can stand: both sides of every street, and around the square. */
  private fronts(rank = 2): Front[] {
    const out: Front[] = []
    const loops = this.ways.some((w) => w.line.closed)
    for (const w of this.ways) {
      if (loops ? !w.line.closed : w.rank > rank || w.door) continue
      // Inside a loop is the open middle.
      for (const side of w.line.closed ? [-1] : [1, -1])
        out.push({ line: w.line, side, half: w.width / 2, round: 0, from: 0, to: w.line.length, rank: w.rank })
    }
    return out
  }
  private squareFronts(): Front[] {
    const s = this.square
    if (!s || s.round > s.width * 0.4) return []
    const at = (lx: number, lz: number) => turned(s.x, s.z, s.yaw, lx, lz)
    const [w, d] = [s.width / 2, s.depth / 2]
    // Back, then both sides. Out is to the left when walking them this way around.
    return [
      [at(-w, d), at(w, d)],
      [at(-w, -d), at(-w, d)],
      [at(w, d), at(w, -d)],
    ].map(([a, b]) => {
      const line = quiet([a, b])
      const p = line.pose(line.length / 2)
      const out = turned(p.x, p.z, 0, -p.tz, p.tx)
      const side = outside(this.squareRect(s), out.x, out.z) > 0 ? 1 : -1
      return { line, side, half: 0, round: s.round, from: 0, to: line.length, rank: 0 }
    })
  }

  /** Turn a story's buildings to the nearest street, and lead a lane to their doors. */
  private placeFixed() {
    const order = this.fixed.map((f) => ({ f, d: this.nearestStreet(f.spec.x, f.spec.z)?.d ?? Infinity })).sort((a, b) => a.d - b.d)
    const placed = order.map(({ f }) => {
      const { spec, model, role } = f
      const near = this.nearestStreet(spec.x, spec.z)
      const yaw = spec.yaw ?? (near ? yawOf(near.at.x - spec.x, near.at.z - spec.z) : 0)
      f.rect = rectOf(spec.x, spec.z, yaw, f.form.box)
      return this.addLot(spec, yaw, model, role, spec.id, null, true)
    })
    for (const lot of placed) {
      const direct = this.wayFrom(lot.door, 14)
      if (direct) {
        lot.way = direct
        this.addLine(quiet([lot.door, lot.way]), 0.7, true)
      } else this.leadLane(lot)
    }
  }
  /** A lane from a door to whichever street can be reached. */
  private leadLane(lot: Lot) {
    const heading = Math.atan2(lot.door.z - lot.z, lot.door.x - lot.x)
    const goals = this.ways.flatMap((way) => {
      const { d, s } = way.line.nearest(lot.door.x, lot.door.z)
      return [0, 22, -22, 44, -44].map((o) => ({ way, at: way.line.point(s + o), cost: d + Math.abs(o) * 0.4 }))
    })
    goals.sort((a, b) => a.cost - b.cost)
    for (const g of goals.slice(0, 16)) {
      const length = Math.hypot(g.at.x - lot.door.x, g.at.z - lot.door.z)
      if (length > this.radius * 2 + 80) break
      const { points, to, done } = this.grow(lot.door, heading, { length: length * 1.9 + 24, rank: 2, straight: 4, goal: g.at })
      if (!done || points.some((p, i) => i && this.crossesHouse(points[i - 1], p))) continue
      this.addWay(points, 2, { to: to ?? g.way }).door = lot
      return
    }
  }
  private crossesHouse(a: Spot, b: Spot): boolean {
    return this.solids.some(
      (a.x + b.x) / 2,
      (a.z + b.z) / 2,
      Math.hypot(b.x - a.x, b.z - a.z) / 2 + 1,
      (r) => segmentToRect(a, b, r) < 0.35,
    )
  }

  nearestStreet(x: number, z: number): { way: Way; at: Spot; d: number } | null {
    let best: { way: Way; at: Spot; d: number } | null = null
    for (const way of this.ways) {
      const { d, s } = way.line.nearest(x, z)
      if (!best || d < best.d) best = { way, at: way.line.point(s), d }
    }
    return best
  }

  /** The nearest place on a street or the square that can be walked to in a straight line. */
  private wayFrom(door: Spot, reach: number, ignore: Rect | null = null): Spot | null {
    const goals: { at: Spot; d: number }[] = []
    for (const w of this.ways) {
      const { d } = w.line.nearest(door.x, door.z)
      if (d > reach + w.width / 2) continue
      const { s } = w.line.nearest(door.x, door.z)
      for (const o of [0, 4, -4, 8, -8, 13, -13]) {
        const at = w.line.point(s + o)
        goals.push({ at, d: Math.hypot(at.x - door.x, at.z - door.z) })
      }
    }
    if (this.square) {
      const r = this.squareRect(this.square)
      const d = outside(r, door.x, door.z)
      // A path to a corner has to reach the paving, which is rounded off there.
      const inset = this.square.round * 0.3
      if (d < reach) goals.push({ at: nearestIn({ ...r, hw: r.hw - inset, hd: r.hd - inset }, door), d })
    }
    goals.sort((a, b) => a.d - b.d)
    for (const { at, d } of goals) {
      if (d > reach + 6) break
      const blocked = this.solids.some(
        (door.x + at.x) / 2,
        (door.z + at.z) / 2,
        Math.hypot(at.x - door.x, at.z - door.z) / 2 + 1,
        (r) => r !== ignore && segmentToRect(door, at, r) < 0.35,
      )
      if (!blocked && !this.wetLine(door, at)) return at
    }
    return null
  }
  private wetLine(a: Spot, b: Spot): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3)
    for (let i = 0; i <= n; i++) if (this.ground.waterAt(lerp(a.x, b.x, i / n), lerp(a.z, b.z, i / n)) !== null) return true
    return false
  }

  private howMany(p: PublicBuilding): number {
    if (p.kinds && !p.kinds.includes(this.kind)) return 0
    if (this.people < p.from) return 0
    // A town too big to build whole has as many as the part that stands would.
    return 1 + Math.floor(Math.max(0, this.dwellers - p.from) / (p.per ?? 1e9))
  }

  private placePublic() {
    const rng = this.rng.fork('public')
    for (const p of this.customs.publics ?? []) {
      if (p.where === 'yard' || p.where === 'middle' || p.role === 'keep') continue
      // One that a story brings along counts.
      const n = Math.min(40, this.howMany(p)) - this.lots.filter((l) => l.role === p.role).length
      for (let i = 0; i < n; i++) {
        const model = this.modelOf(this.styleOf(p.role), 1 + ((rng.int(0, 2) + i) % SEEDS), true)
        if (!this.placeAt(p.where, model, p.role, rng) && !this.placeAt('edge', model, p.role, rng)) break
      }
    }
  }
  /** Try every place along the streets and keep the one that suits best. */
  private placeAt(where: PublicBuilding['where'], model: HouseModel, role: string, rng: Rng): Lot | null {
    const wide = sketch(model).box[2] - sketch(model).box[0]
    const { radius, middle } = this
    const spots: { f: Front; s: number; cost: number }[] = []
    const fronts = where === 'square' ? [...this.squareFronts(), ...this.fronts(0)] : this.fronts(where === 'street' ? 0 : 2)
    fronts.forEach((f, k) => {
      for (let s = 0; s < f.line.length - wide * (f.half ? 1 : 0.6); s += 4) {
        const p = f.line.point(s + wide / 2)
        const d = this.away(p.x, p.z)
        let cost = rng.range(0, 6)
        if (where === 'square')
          cost += f.half
            ? 14 + (this.square ? Math.max(0, outside(this.squareRect(this.square), p.x, p.z)) : d)
            : Math.abs(s + wide / 2 - f.line.length / 2) + (k ? 5 : 0)
        else if (where === 'street') cost += Math.abs(d - radius * 0.25) * 0.5
        else if (where === 'edge') cost += Math.abs(d - radius * 0.86) * 0.5
        else cost -= (this.height(p.x, p.z) - this.height(middle.x, middle.z)) * 3 - d * 0.05
        spots.push({ f, s, cost })
      }
    })
    spots.sort((a, b) => a.cost - b.cost)
    for (const { f, s } of spots.slice(0, 260))
      for (const back of [rng.range(...this.manner.setback) * 0.8, this.manner.setback[1] + 2]) {
        const b = this.beside(f, s, model, back, 0)
        if (this.fits(rectOf(b.x, b.z, b.yaw, sketch(model).box))) return this.addLot(b, b.yaw, model, role, this.nextId(), b.way)
      }
    return null
  }
  private nextId() {
    return `${this.site.id}/${++this.count}`
  }

  private placeHomes() {
    const rng = this.rng.fork('lots')
    // Short stretches, from the middle outward, so that a small town isn't all along one street.
    const stretches: (Front & { cost: number })[] = []
    for (const f of [...this.squareFronts(), ...this.fronts()]) {
      const span = f.line.closed ? f.line.length : 46
      for (let from = f.from; from < f.to - 4; from += span) {
        const to = Math.min(f.to, from + span)
        const p = f.line.point((from + to) / 2)
        stretches.push({ ...f, from, to, cost: this.away(p.x, p.z) + f.rank * 6 - (f.half ? 0 : 40) + rng.range(0, 12) })
      }
    }
    stretches.sort((a, b) => a.cost - b.cost)
    const all = this.dwellers
    let left = this.lots.reduce((n, l) => n - (l.role === 'home' ? householdOf(l.model.style) : 0), all)
    for (const slack of [1, 1.7]) {
      for (const f of stretches) if (left > 0) left -= this.march(f, left, slack, rng)
      if (left < all * 0.3) break
    }
    this.housed = clamp(1 - left / all, 0, 1)
  }

  /** Stand homes side by side along a front until `people` have one. Returns how many people do. */
  private march(f: Front, people: number, slack: number, rng: Rng): number {
    const { radius } = this
    const manner = this.ringed ? { ...this.manner, gap: [2.4, 6] as const } : this.manner
    let placed = 0
    let last: HouseModel | null = null
    let s = f.from + rng.range(0, 3)
    while (s < f.to && placed < people && (f.line.closed || s < f.line.length - 3)) {
      const p = f.line.point(s)
      const rim = this.away(p.x, p.z) / radius
      if (!this.ringed && !rng.chance(1 - smoothstep(0.76, 1.06, rim))) {
        s += rng.range(9, 16)
        continue
      }
      const model = this.pickHome(rng, rim, last)
      const { box } = sketch(model)
      const wide = box[2] - box[0]
      const jitter = this.kind === 'city' || !f.half ? 0 : rng.range(-0.06, 0.06)
      const back = rng.range(...manner.setback)
      let lot: Lot | null = null
      for (const more of [0, 1.6, 3.6]) {
        const b = this.beside(f, s, model, back + more, jitter)
        if (!this.fits(rectOf(b.x, b.z, b.yaw, box), { gap: Math.max(0.2, manner.gap[0] * 0.8), relief: manner.relief * slack })) continue
        lot = this.addLot(b, b.yaw, model, 'home', this.nextId(), b.way)
        break
      }
      if (!lot) {
        s += 2.6
        continue
      }
      placed += householdOf(model.style)
      last = model
      s += wide + rng.range(...manner.gap)
    }
    return placed
  }

  /** Barns and sheds stand behind or beside a home, around a yard. */
  private placeBarns() {
    const rng = this.rng.fork('barns')
    for (const p of this.customs.publics ?? []) {
      if (p.where !== 'yard') continue
      let left = this.howMany(p) - this.lots.filter((l) => l.role === p.role).length
      // The outer houses are the farms, mostly those off the main street.
      const homes = this.lots
        .filter((l) => l.role === 'home')
        .map((h) => ({ h, cost: (this.nearestStreet(h.way.x, h.way.z)?.way.rank === 0 ? this.radius * 0.5 : 0) - this.away(h.x, h.z) }))
      homes.sort((a, b) => a.cost - b.cost || a.h.id.localeCompare(b.h.id))
      for (const { h } of homes) {
        if (left <= 0) break
        if (rng.chance(0.25)) continue
        const model = this.modelOf(this.styleOf(p.role), 1 + rng.int(0, 2))
        const { box } = sketch(model)
        const own = rectOf(h.x, h.z, h.yaw, h.box)
        const front = -box[1]
        const options = [
          // Beside the yard behind the house, facing across it.
          { lx: h.box[2] + 1 + front, lz: h.box[3] + (box[2] - box[0]) / 2 - 1, turn: Math.PI / 2 },
          { lx: h.box[0] - 1 - front, lz: h.box[3] + (box[2] - box[0]) / 2 - 1, turn: -Math.PI / 2 },
          { lx: 0, lz: h.box[3] + 8 + front, turn: 0 },
          { lx: h.box[2] + 4 - box[0], lz: h.box[1] - box[1] + 3, turn: 0 },
          { lx: h.box[0] - 4 - box[2], lz: h.box[1] - box[1] + 3, turn: 0 },
        ]
        for (const o of rng.shuffle(options)) {
          const at = turned(h.x, h.z, h.yaw, o.lx, o.lz)
          const yaw = h.yaw + o.turn
          const r = rectOf(at.x, at.z, yaw, box)
          if (!this.fits(r, { gap: 1, relief: this.manner.relief * 1.2, reach: this.radius * 1.3 })) continue
          const door = turned(at.x, at.z, yaw, 0, box[1] - 0.7)
          const way = this.wayFrom(door, 40)
          if (!way || segmentToRect(door, way, own) < 0.35) continue
          this.addLot(at, yaw, model, p.role, this.nextId(), way)
          left--
          break
        }
      }
    }
  }

  /** Two rows of stalls facing each other across the square. */
  private placeStalls() {
    const s = this.square
    if (!s || s.round > s.width * 0.4) return
    const rng = this.rng.fork('stalls')
    for (const p of this.customs.publics ?? []) {
      if (p.where !== 'middle') continue
      let left = this.howMany(p)
      const spots: { lx: number; lz: number; turn: number }[] = []
      for (let lx = 3.4 - s.width / 2; lx <= s.width / 2 - 3.4; lx += 4.5)
        for (const [lz, turn] of [
          [s.depth / 2 - 3.2, 0],
          [3.2 - s.depth / 2, Math.PI],
        ])
          spots.push({ lx, lz, turn })
      for (const o of rng.shuffle(spots)) {
        if (left <= 0) break
        const at = turned(s.x, s.z, s.yaw, o.lx + rng.range(-0.4, 0.4), o.lz)
        const yaw = s.yaw + o.turn + rng.range(-0.06, 0.06)
        const model = this.modelOf(this.styleOf(p.role), 1 + rng.int(0, 3))
        const r = rectOf(at.x, at.z, yaw, sketch(model).box)
        const { hw, hd } = r
        if (this.solids.some(r.x, r.z, Math.hypot(hw, hd) + 1, (q) => touching(r, q, 0.8))) continue
        if (this.lines.some(r.x, r.z, Math.hypot(hw, hd) + 1, (l) => segmentToRect(l.a, l.b, r) < l.half + 0.3)) continue
        this.addLot(at, yaw, model, p.role, this.nextId(), null)
        left--
      }
    }
  }

  /** Nobody keeps up a lane past its last house. */
  private trimLanes() {
    const { ways } = this
    /** Meters from its start that each street gets used. */
    const used = new Map<Way, number>()
    const use = (way: Way | null, p: Spot) => way && used.set(way, Math.max(used.get(way) ?? 0, way.line.nearest(p.x, p.z).s))
    for (const l of this.lots) use(this.nearestStreet(l.way.x, l.way.z)?.way ?? null, l.way)
    // Lanes only ever join older ones, so what hangs on the end of each is known by its turn.
    for (let i = ways.length - 1; i >= 0; i--) {
      const w = ways[i]
      const { line } = w
      if (!w.kept && !w.door && !line.closed) {
        const s = used.get(w)
        const p = line.point(line.length / 2)
        if (s === undefined && (!w.to || this.away(p.x, p.z) > this.radius * 0.6)) {
          ways.splice(i, 1)
          continue
        }
        if (!w.to && s !== undefined && s + 14 < line.length)
          w.line = quiet([...line.points.filter((_, k) => line.at[k] < s + 7), line.point(s + 8)])
      }
      use(w.from, line.end(0))
      use(w.to, line.end(line.segments))
    }
  }

  /** A wall around everything, with a gate wherever a street goes through. */
  private placeWalls() {
    const { site, customs, middle } = this
    const custom =
      customs.wall && this.people >= customs.wall.from && this.kind !== 'farm' && this.kind !== 'ruin' ? customs.wall.kind : null
    const kind: WallKind | null = site.wall === null ? null : (site.wall?.kind ?? (this.kind === 'castle' ? 'stone' : custom))
    if (!kind) return
    const thick = kind === 'stone' || kind === 'brick' ? 2.4 : 0.6
    let ring: Spot[]
    if (site.wall?.ring && site.wall.ring.length > 2) {
      ring = site.wall.ring.map((p) => ({ x: p.x, z: p.z }))
      const [a, b] = [ring[0], ring[ring.length - 1]]
      if (Math.hypot(a.x - b.x, a.z - b.z) < 1) ring.pop()
    } else {
      // How far the houses reach in each direction, taken wide enough that corners fall inside.
      const points = this.lots.flatMap((l) => corners(rectOf(l.x, l.z, l.yaw, l.box)))
      for (const w of this.ways) if (w.line.closed) points.push(...w.line.points)
      const N = 72
      const need = Array.from({ length: N }, (_, i) => {
        const a = (i / N) * Math.PI * 2
        return points.reduce((m, p) => Math.max(m, (p.x - middle.x) * Math.cos(a) + (p.z - middle.z) * Math.sin(a)), 14)
      })
      let r = need.map((v) => v + 5 + thick)
      for (let pass = 0; pass < 5; pass++)
        r = r.map((v, i) => Math.max(need[i] + 3.5 + thick, (r[(i + N - 1) % N] + v * 2 + r[(i + 1) % N]) / 4))
      ring = r.map((v, i) => ({ x: middle.x + Math.cos((i / N) * Math.PI * 2) * v, z: middle.z + Math.sin((i / N) * Math.PI * 2) * v }))
    }
    const line = quiet(ring, true)
    const gates: TownWall['gates'] = []
    for (const w of this.ways)
      for (let i = 0; i < w.line.segments; i++)
        for (let j = 0; j < line.segments; j++) {
          const [a, b, c, d] = [w.line.end(i), w.line.end(i + 1), line.end(j), line.end(j + 1)]
          const t = crossing(a, b, c, d)
          if (t === null) continue
          const at = { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) }
          if (gates.some((g) => Math.hypot(g.x - at.x, g.z - at.z) < 9)) continue
          const out = turned(0, 0, 0, d.z - c.z, c.x - d.x)
          const sign = (at.x - middle.x) * out.x + (at.z - middle.z) * out.z > 0 ? 1 : -1
          gates.push({ ...at, yaw: yawOf(out.x * sign, out.z * sign), width: w.width + 1.4 })
        }
    // Nothing else may stand in its way.
    this.addLine(line, thick / 2 + 0.4)
    this.walls.push({ kind, ring, gates, height: { stone: 5.2, brick: 5.2, timber: 3.1, earth: 2.2, moat: -2.4 }[kind] })
    this.placeTowers(kind, line, gates)
  }
  /** Lookouts beside the gates, and along a stone wall. */
  private placeTowers(kind: WallKind, line: Line, gates: TownWall['gates']) {
    const strong = kind === 'stone' || kind === 'brick'
    const style = strong ? (this.customs.roles?.tower ?? 'round-tower') : this.customs.wall?.tower
    if (!style) return
    const add = (at: Spot, yaw: number, seed: number) => {
      const model = this.modelOf(style, seed)
      const r = rectOf(at.x, at.z, yaw, sketch(model).box)
      if (this.relief(r) > 4 || this.solids.some(r.x, r.z, Math.hypot(r.hw, r.hd) + 1, (q) => touching(r, q, 0.3))) return
      if (this.lines.some(r.x, r.z, Math.hypot(r.hw, r.hd) + 1, (l) => segmentToRect(l.a, l.b, r) < l.half + 0.2)) return
      this.addLot(at, yaw, model, 'tower', this.nextId(), null)
    }
    for (const g of gates.slice(0, strong ? 8 : 1))
      for (const side of strong ? [1, -1] : [1])
        add(turned(g.x, g.z, g.yaw, side * (g.width / 2 + 3.6), strong ? 0.6 : 4.4), g.yaw + Math.PI, 1)
    if (!strong) return
    const n = Math.round(line.length / 46)
    for (let i = 0; i < n; i++) {
      const p = line.pose(((i + 0.5) / n) * line.length)
      const inward = yawOf(this.middle.x - p.x, this.middle.z - p.z)
      if (!gates.some((g) => Math.hypot(g.x - p.x, g.z - p.z) < 14)) add(p, inward, 1 + (i % 2))
    }
  }

  // --- heights ---

  /** Even out the streets, then set every house level with the street it faces. */
  private level() {
    const [main, ...rest] = this.ways
    // The square's height comes from the main street, and then everything else meets the square.
    this.profile(main, null)
    if (this.square) this.levelSquare(this.square, main)
    for (const w of rest) this.profile(w, this.square)
    for (const l of this.lots) {
      const r = rectOf(l.x, l.z, l.yaw, l.box)
      if (l.role === 'stall' && this.square) {
        l.y = heightOfSquare(this.square, l.x, l.z)
        continue
      }
      let y = this.mean(r)
      const lane = this.ways.find((w) => w.door === l)
      const near = this.nearestStreet(l.way.x, l.way.z)
      if (!lane && near) {
        const walk = Math.hypot(l.door.x - l.way.x, l.door.z - l.way.z)
        const onSquare = this.square && outside(this.squareRect(this.square), l.way.x, l.way.z) < near.d - near.way.width / 2
        const street = onSquare && this.square ? heightOfSquare(this.square, l.way.x, l.way.z) : this.heightOn(near.way, l.way.x, l.way.z)
        const rise = 0.14 + walk * 0.28
        y = clamp(y, street - rise, street + rise)
      }
      l.y = Math.max(y, this.waterNear(r) + 0.6)
      if (lane) this.endAt(lane, 0, l.y)
    }
  }
  private waterNear(r: Rect): number {
    let level = -1e6
    for (const i of [-1, 0, 1])
      for (const j of [-1, 0, 1]) {
        const [lx, lz] = [i * (r.hw + 5), j * (r.hd + 5)]
        level = Math.max(level, this.ground.waterAt(r.x + lx * r.cos + lz * r.sin, r.z - lx * r.sin + lz * r.cos) ?? -1e6)
      }
    return level
  }

  /** The height of a street's surface at each of its points: the ground, with the bumps averaged out. */
  private profile(w: Way, square: Square | null) {
    const line = quiet(w.line.dense(6), w.line.closed)
    w.line = line
    const n = line.points.length
    const raw = line.points.map((p) => {
      const wet = this.ground.waterAt(p.x, p.z)
      return Math.max(this.height(p.x, p.z), wet === null ? -1e6 : wet + 0.4)
    })
    const reach = w.rank === 0 ? 20 : 13
    w.y = raw.map((_, i) => {
      let [sum, total] = [0, 0]
      for (let j = w.line.closed ? i - n : 0; j < (w.line.closed ? i + n : n); j++) {
        const k = ((j % n) + n) % n
        const d = w.line.closed
          ? Math.min(Math.abs(line.at[k] - line.at[i]), line.length - Math.abs(line.at[k] - line.at[i]))
          : Math.abs(line.at[k] - line.at[i])
        if (d >= reach) continue
        const a = 1 - d / reach
        sum += raw[k] * a
        total += a
      }
      return sum / total
    })
    if (square) this.settle(w, square)
    if (w.line.closed) return
    // An end that leads out into the land meets it, and one that joins a street meets that.
    const last = n - 1
    if (w.from) this.endAt(w, 0, this.heightOn(w.from, line.points[0].x, line.points[0].z))
    else if (!w.door) this.runOut(w, raw, 0)
    if (w.to) this.endAt(w, last, this.heightOn(w.to, line.points[last].x, line.points[last].z))
    else this.runOut(w, raw, last)
  }
  private runOut(w: Way, raw: number[], end: number) {
    const s = w.line.at[end]
    w.y = w.y.map((y, i) => lerp(raw[i], y, smoothstep(0, 14, Math.abs(w.line.at[i] - s))))
  }
  private endAt(w: Way, end: number, y: number) {
    const s = w.line.at[end]
    const off = y - w.y[end]
    w.y = w.y.map((h, i) => h + off * (1 - smoothstep(0, 22, Math.abs(w.line.at[i] - s))))
  }
  heightOn(w: Way, x: number, z: number): number {
    const [i, t] = w.line.locate(w.line.nearest(x, z).s)
    return lerp(w.y[i], w.y[(i + 1) % w.y.length], t)
  }

  /** The square is even, and leans with the land a little. Streets beside it level out to match. */
  private levelSquare(s: Square, main: Way) {
    const r = this.squareRect(s)
    s.y = this.mean(r)
    const e = (this.height(r.x + r.hw * r.cos, r.z - r.hw * r.sin) - this.height(r.x - r.hw * r.cos, r.z + r.hw * r.sin)) / (2 * r.hw)
    const n = (this.height(r.x + r.hd * r.sin, r.z + r.hd * r.cos) - this.height(r.x - r.hd * r.sin, r.z - r.hd * r.cos)) / (2 * r.hd)
    // Any steeper and a market couldn't stand on it.
    const k = Math.min(1, 0.06 / Math.max(1e-6, Math.hypot(e, n)))
    s.tilt = turned(0, 0, s.yaw, e * k, n * k)
    let [sum, count] = [0, 0]
    for (const [i, p] of main.line.points.entries())
      if (outside(r, p.x, p.z) < main.width / 2 + 2) {
        sum += main.y[i] - heightOfSquare(s, p.x, p.z)
        count++
      }
    if (count) s.y += (sum / count) * 0.6
    this.settle(main, s)
  }
  private settle(w: Way, s: Square) {
    const r = this.squareRect(s)
    w.y = w.y.map((y, i) => {
      const p = w.line.points[i]
      return lerp(heightOfSquare(s, p.x, p.z), y, smoothstep(w.width / 2 + 1, w.width / 2 + 20, outside(r, p.x, p.z, s.round)))
    })
  }

  streets(): Street[] {
    return this.ways.map((w) => ({
      points: w.line.points.map((p, i) => ({ x: p.x, y: w.y[i], z: p.z })),
      width: w.width,
      ground: w.ground,
      paved: w.paved,
      rank: w.rank,
      closed: w.line.closed,
    }))
  }
}

function longestRun<T>(items: T[], ok: (t: T) => boolean): T[] {
  let [best, start]: [T[], number] = [[], 0]
  for (let i = 0; i <= items.length; i++) {
    if (i < items.length && ok(items[i])) continue
    if (i - start > best.length) best = items.slice(start, i)
    start = i + 1
  }
  return best
}
