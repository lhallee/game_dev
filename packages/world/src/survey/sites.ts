import { clamp, DEG, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandSource } from '../source.ts'
import { heightIn, type LandRaster, readLand, sampleAt } from './ground.ts'
import { findWayAcross, type Way } from './roads.ts'

/**
 * What a story might need ground for:
 *
 * - `village`: level, dry, and close to water
 * - `harbor`: level ground at the edge of deep water
 * - `summit`: a hilltop with room for a fight and a view all around
 * - `bluff`: level ground high over the land on one side, on the way up or at an edge
 * - `lookout`: the widest view, however little room there is
 * - `meadow`: open, gentle ground
 * - `clearing`: open ground with woods around it
 * - `waterside`: a small level spot on a shore
 * - `pass`: the low point between two heights
 */
export type SiteKind = 'village' | 'harbor' | 'summit' | 'bluff' | 'lookout' | 'meadow' | 'clearing' | 'waterside' | 'pass'

export interface Site {
  kind: SiteKind
  x: number
  z: number
  /** Height of the ground, in meters above the sea. */
  y: number
  /** Meters from the middle that are good for this. */
  radius: number
  /** 0 to 1. For comparing sites of the same kind. */
  score: number
  /** Where you can see farthest, as a directionOf bearing, and how many meters that is. */
  view: { bearing: number; distance: number }
  /** Meters to the closest water, or null if there's none in the survey. */
  water: number | null
  /** What it's like, in a sentence. */
  about: string
}

export interface SiteQuery {
  /** How many to find. Default 5. */
  count?: number
  /** Meters from the middle that have to be good. Each kind has its own default. */
  radius?: number
  /** Look around this point instead of everywhere. */
  near?: { x: number; z: number }
  /** Meters from `near`: at least, and at most. */
  beyond?: number
  within?: number
  /** Meters between two answers. By default five times their radius. */
  apart?: number
  /** Someone has to be able to walk there from `near`. */
  walkable?: boolean
}

export interface LandSurvey {
  readonly land: LandRaster
  /** The best ground of one kind, best first. Empty if there's none. */
  find(kind: SiteKind, o?: SiteQuery): Promise<Site[]>
  /** The easiest walk through some points, or null if there's no way. */
  way(...through: { x: number; z: number }[]): Promise<Way | null>
}

interface Rule {
  radius: number
  /** Rise over run that's still level enough. */
  slope: number
  /** Share of the ground that has to be. */
  share: number
}
const RULES: Record<SiteKind, Rule> = {
  village: { radius: 90, slope: 0.16, share: 0.74 },
  harbor: { radius: 70, slope: 0.2, share: 0.5 },
  summit: { radius: 30, slope: 0.42, share: 0.72 },
  bluff: { radius: 30, slope: 0.2, share: 0.76 },
  lookout: { radius: 6, slope: 0.7, share: 0.5 },
  meadow: { radius: 45, slope: 0.24, share: 0.86 },
  clearing: { radius: 32, slope: 0.26, share: 0.84 },
  waterside: { radius: 14, slope: 0.24, share: 0.6 },
  pass: { radius: 14, slope: 0.4, share: 0.5 },
}
export const siteKinds = Object.keys(RULES) as readonly SiteKind[]
/** Ground that nobody builds or fights on. */
const BAD = new Set((['ice', 'marsh', 'reed', 'scree'] as const).map((k) => GROUND_KINDS.indexOf(k)))
/** Meters of water that a boat needs, and that make a shore worth calling one. */
const DEEP = 1.5

/**
 * Look over the land within `reach` meters of a point, to find where things
 * could go. Works on any land, real or invented.
 *
 *   const survey = await surveyLand(source, { x: 0, z: 0, reach: 3000 })
 *   const [village] = await survey.find('village', { near: { x: 0, z: 0 } })
 *   const [hill] = await survey.find('summit', { near: village, beyond: 400, within: 1500, walkable: true })
 */
export async function surveyLand(source: LandSource, o: { x: number; z: number; reach: number; cell?: number }): Promise<LandSurvey> {
  const cell = o.cell ?? (o.reach <= 2600 ? 8 : o.reach <= 6000 ? 16 : 32)
  const land = await readLand(source, o.x, o.z, o.reach, cell)
  return new Survey(source, land, o)
}

class Survey implements LandSurvey {
  readonly land: LandRaster
  private readonly source: LandSource
  private readonly area: { x: number; z: number; reach: number }
  private readonly slope: Float32Array
  /** Meters to the closest water, and to the closest deep water. */
  private readonly shore: Float32Array
  private readonly deep: Float32Array
  private readonly height: Sums
  private readonly woods: Sums
  private readonly good = new Map<number, Sums>()
  /** Height of the lowest dry land, leaving out the odd pit. */
  private readonly lowest: number

  constructor(source: LandSource, land: LandRaster, area: { x: number; z: number; reach: number }) {
    this.source = source
    this.land = land
    this.area = area
    const { side, cell, heights, water, trees } = land
    this.slope = slopes(land)
    this.shore = distances(side, cell, (k) => water[k] > heights[k])
    this.deep = distances(side, cell, (k) => water[k] - heights[k] > DEEP)
    // Water is as flat as its surface, and nobody looks down on the sea bed.
    this.height = new Sums(side, (k) => Math.max(heights[k], water[k] > DRY ? water[k] : heights[k]))
    this.woods = new Sums(side, (k) => trees[k] / 255)
    const dry: number[] = []
    for (let k = 0; k < heights.length; k += 23) if (water[k] <= heights[k]) dry.push(heights[k])
    this.lowest = dry.sort((a, b) => a - b)[Math.floor(dry.length * 0.02)] ?? 0
  }

  way(...through: { x: number; z: number }[]) {
    return findWayAcross(this.source, through)
  }

  async find(kind: SiteKind, o: SiteQuery = {}): Promise<Site[]> {
    const rule = RULES[kind]
    const radius = o.radius ?? rule.radius
    const count = o.count ?? 5
    const { land, area } = this
    const { side, cell } = land
    const level = this.levelGround(rule.slope)
    // A square with the same area as the circle.
    const half = Math.max(1, Math.round((radius * 0.886) / cell))
    const stride = Math.max(1, Math.round(radius / 3 / cell))
    const near = o.near
    const high = kind === 'summit' || kind === 'lookout'
    const climbed = new Map<number, number>()
    const seen = new Set<number>()
    const found: { k: number; score: number }[] = []
    const consider = (i: number, j: number) => {
      if (Math.min(i, j) < half || Math.max(i, j) >= side - half) return
      const [x, z] = [land.x + i * cell, land.z + j * cell]
      if (Math.hypot(x - area.x, z - area.z) > area.reach - radius * 0.5) return
      const away = near ? Math.hypot(x - near.x, z - near.z) : 0
      if (away < (o.beyond ?? 0) || away > (o.within ?? Infinity)) return
      const k = j * side + i
      const share = level.mean(i, j, half)
      if (share < rule.share * 0.85) return
      let score = this.score(kind, k, i, j, radius, share)
      if (score <= 0) return
      if (high) {
        // Level ground halfway down isn't a hilltop. If the very top is too sharp to stand on, the closest shoulder will do.
        const top = this.top(k, radius, climbed)
        const [ti, tj] = [top % side, Math.floor(top / side)]
        const down = Math.hypot(ti - i, tj - j) * cell
        const most = Math.max(cell * 2, radius * 2.5)
        if (!seen.has(top)) {
          seen.add(top)
          if (top !== k) consider(ti, tj)
        }
        if (down > most) return
        score *= 1 - 0.3 * smoothstep(0, most, down)
      }
      // Closer is better, but only between places that are about as good.
      found.push({ k, score: score - (near ? 0.12 * clamp(away / (o.within ?? area.reach), 0, 1) : 0) })
    }
    for (let j = half; j < side - half; j += stride) for (let i = half; i < side - half; i += stride) consider(i, j)
    found.sort((a, b) => b.score - a.score || a.k - b.k)
    const apart = o.apart ?? radius * 5
    const out: Site[] = []
    /** Good places that nobody can walk to. Their neighbors are no easier to reach. */
    const cut: { x: number; z: number }[] = []
    let looked = 0
    for (const { k, score } of found) {
      if (out.length >= count || looked > 24 + count * 8) break
      const at = { x: land.x + (k % side) * cell, z: land.z + Math.floor(k / side) * cell }
      if ([...out, ...cut].some((s) => Math.hypot(s.x - at.x, s.z - at.z) < apart)) continue
      looked++
      const site = await this.lookCloser(kind, at, radius, score)
      if (!site || out.some((s) => Math.hypot(s.x - site.x, s.z - site.z) < apart)) continue
      if (o.walkable && near) {
        const way = await this.way(near, site)
        if (!way || way.steepest > 0.75 || way.wet > 24) {
          cut.push(site)
          continue
        }
      }
      out.push(site)
    }
    return out.sort((a, b) => b.score - a.score)
  }

  /**
   * The top of the hill that a sample is on: uphill until nothing close by is
   * higher, then the middle of whatever is level up there. `known` remembers
   * the answer for every sample on the way.
   */
  private top(k: number, near: number, known: Map<number, number>): number {
    const { heights, side, cell } = this.land
    const reach = Math.max(2, Math.round(near / cell))
    const around = (from: number, each: (k: number) => void) => {
      const [i, j] = [from % side, Math.floor(from / side)]
      for (let y = Math.max(0, j - reach); y <= Math.min(side - 1, j + reach); y++)
        for (let x = Math.max(0, i - reach); x <= Math.min(side - 1, i + reach); x++) each(y * side + x)
    }
    const passed: number[] = []
    let at = k
    while (!known.has(at)) {
      passed.push(at)
      let best = at
      around(at, (n) => {
        if (heights[n] > heights[best]) best = n
      })
      if (best !== at) {
        at = best
        continue
      }
      let middle = at
      for (let step = 0; step < 12; step++) {
        let [x, y, n] = [0, 0, 0]
        around(middle, (m) => {
          if (heights[m] < heights[at] - 0.5) return
          x += m % side
          y += Math.floor(m / side)
          n++
        })
        const next = Math.round(y / n) * side + Math.round(x / n)
        // Two tops with a dip in between don't have a middle.
        if (next === middle || heights[next] < heights[at] - 0.5) break
        middle = next
      }
      known.set(at, middle)
    }
    const top = known.get(at) as number
    for (const p of passed) known.set(p, top)
    return top
  }

  /** Dry ground no steeper than this, as sums. */
  private levelGround(slope: number): Sums {
    let s = this.good.get(slope)
    if (!s) {
      const { heights, water, kinds, side } = this.land
      s = new Sums(side, (k) => (this.slope[k] < slope && water[k] <= heights[k] && !BAD.has(kinds[k]) ? 1 : 0))
      this.good.set(slope, s)
    }
    return s
  }

  /** How much a place is what was asked for, from the map alone. */
  private score(kind: SiteKind, k: number, i: number, j: number, radius: number, share: number): number {
    const { cell, heights } = this.land
    const cells = (m: number) => Math.max(1, Math.round((m * 0.886) / cell))
    const h = heights[k]
    /** Meters it stands above the land around it. */
    const above = (m: number) => h - this.height.mean(i, j, cells(m))
    const [shore, deep] = [this.shore[k], this.deep[k]]
    const woods = this.woods.mean(i, j, cells(radius))
    switch (kind) {
      case 'village': {
        const drink = smoothstep(radius * 0.25, radius * 0.6, shore) * (1 - smoothstep(350, 1100, shore))
        return (0.5 * share + 0.24 * drink + 0.14 * smoothstep(12, -18, above(radius * 5)) + 0.12 * (1 - woods)) * this.mild(h)
      }
      case 'harbor':
        if (deep > radius * 1.4 || shore < radius * 0.3) return 0
        return (
          (0.5 * share + 0.3 * (1 - smoothstep(radius * 0.5, radius * 1.4, deep)) + 0.2 * smoothstep(6, 2, Math.abs(above(radius) - 3))) *
          this.mild(h)
        )
      case 'summit': {
        const rise = above(radius * 6)
        return rise < 6 ? 0 : 0.3 * share + 0.7 * smoothstep(6, 60, rise)
      }
      case 'bluff': {
        const drop = this.drop(i, j, radius * 4)
        return drop < 12 ? 0 : 0.3 * share + 0.5 * smoothstep(12, 70, drop) + 0.2 * smoothstep(0, 25, above(radius * 6))
      }
      case 'lookout':
        return above(400) < 10 ? 0 : 0.7 * smoothstep(10, 130, above(400)) + 0.3 * smoothstep(5, 60, above(120))
      case 'meadow':
        return 0.75 * share + 0.25 * (1 - smoothstep(0.1, 0.4, woods))
      case 'clearing': {
        if (woods > 0.16) return 0
        const around = this.woods.mean(i, j, cells(radius * 3.2))
        return around < 0.3 ? 0 : 0.4 * share + 0.6 * smoothstep(0.3, 0.75, around)
      }
      case 'waterside':
        if (shore < radius * 0.8 || shore > radius * 3.4) return 0
        return 0.45 * share + 0.35 * (1 - smoothstep(radius * 1.2, radius * 3.4, shore)) + 0.2 * (1 - smoothstep(20, 140, deep))
      case 'pass': {
        const saddle = this.saddle(i, j)
        return saddle < 8 ? 0 : 0.2 * share + 0.8 * smoothstep(8, 60, saddle)
      }
    }
  }

  /** People settle in the valley, not on the cold heights above it. 1 near the lowest land around, and 0.45 far above. */
  private mild(h: number): number {
    return 1 - 0.55 * smoothstep(120, 600, h - this.lowest)
  }

  /** Meters down to the land some way off, on the side where it's lowest. The sea bed doesn't count. */
  private drop(i: number, j: number, m: number): number {
    const { side, cell, heights, water } = this.land
    const reach = Math.max(2, Math.round(m / cell))
    let low = Infinity
    for (let n = 0; n < 8; n++) {
      const [x, y] = [Math.round(i + Math.cos((n * Math.PI) / 4) * reach), Math.round(j + Math.sin((n * Math.PI) / 4) * reach)]
      if (x < 0 || y < 0 || x >= side || y >= side) continue
      low = Math.min(low, Math.max(heights[y * side + x], water[y * side + x]))
    }
    return heights[j * side + i] - low
  }

  /** Meters of rise on two opposite sides or of fall on the other two, whichever is less. */
  private saddle(i: number, j: number): number {
    const { side, cell, heights } = this.land
    const reach = Math.max(2, Math.round(160 / cell))
    const h = heights[j * side + i]
    const at = (a: number) => {
      const [x, y] = [Math.round(i + Math.cos(a) * reach), Math.round(j + Math.sin(a) * reach)]
      return x < 0 || y < 0 || x >= side || y >= side ? h : heights[y * side + x]
    }
    let best = 0
    for (let n = 0; n < 8; n++) {
      const a = (n * Math.PI) / 8
      const walls = Math.min(at(a), at(a + Math.PI)) - h
      const ways = h - Math.max(at(a + Math.PI / 2), at(a - Math.PI / 2))
      best = Math.max(best, Math.min(walls, ways))
    }
    return best
  }

  /** The map shows a sample every few meters. Look again, much closer, and see what's really there. */
  private async lookCloser(kind: SiteKind, at: { x: number; z: number }, radius: number, score: number): Promise<Site | null> {
    const rule = RULES[kind]
    const cell = Math.min(this.land.cell, radius > 60 ? 4 : 2)
    const near = await readLand(this.source, at.x, at.z, radius * 1.5, cell)
    const slope = slopes(near)
    const ok = (k: number) => slope[k] < rule.slope && near.water[k] <= near.heights[k] && !BAD.has(near.kinds[k])
    const shareWithin = (x: number, z: number, r: number) => {
      let [good, all] = [0, 0]
      for (let dz = -r; dz <= r; dz += cell)
        for (let dx = -r; dx <= r; dx += cell) {
          if (dx * dx + dz * dz > r * r) continue
          all++
          if (ok(sampleAt(near, x + dx, z + dz))) good++
        }
      return good / all
    }
    // A step to the side may be better. A summit moves up to its top.
    let best = { ...at, value: -Infinity, share: 0 }
    const shift = radius * 0.3
    for (const [dx, dz] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0.7, 0.7],
      [-0.7, 0.7],
      [0.7, -0.7],
      [-0.7, -0.7],
    ]) {
      const [x, z] = [at.x + dx * shift, at.z + dz * shift]
      const share = shareWithin(x, z, radius)
      const value = kind === 'summit' || kind === 'lookout' ? share * 0.4 + heightIn(near, x, z) / 60 : share
      if (value > best.value) best = { x, z, value, share }
    }
    if (best.share < rule.share) return null
    let room = radius
    for (const more of [1.25, 1.5]) if (shareWithin(best.x, best.z, radius * more) >= rule.share) room = radius * more
    const y = heightIn(near, best.x, best.z)
    const view = this.view(best.x, best.z, y)
    const shore = this.shore[sampleAt(this.land, best.x, best.z)]
    const water = Number.isFinite(shore) ? Math.round(shore) : null
    const total = clamp(score * 0.8 + 0.2 * best.share + (kind === 'lookout' || kind === 'summit' ? 0.1 * view.open : 0), 0, 1)
    return {
      kind,
      x: Math.round(best.x),
      z: Math.round(best.z),
      y: Math.round(y * 10) / 10,
      radius: Math.round(room),
      score: Math.round(total * 100) / 100,
      view: { bearing: view.bearing, distance: view.distance },
      water,
      about: this.describe(kind, best, y, room, water, view),
    }
  }

  /** What someone standing there can see: the farthest direction, and how open it is all around, 0 to 1. */
  private view(x: number, z: number, y: number) {
    const { land } = this
    const eye = y + 1.7
    const COUNT = 24
    const far: number[] = []
    for (let n = 0; n < COUNT; n++) {
      const a = (n / COUNT) * 2 * Math.PI
      const [dx, dz] = [Math.sin(a), -Math.cos(a)]
      let [top, seen] = [-Infinity, 0]
      for (let d = land.cell * 2; d < this.area.reach * 2; d += land.cell * (1 + d / 900)) {
        const [px, pz] = [x + dx * d, z + dz * d]
        if (px < land.x || pz < land.z || px > land.x + (land.side - 1) * land.cell || pz > land.z + (land.side - 1) * land.cell) break
        const k = sampleAt(land, px, pz)
        const ground = Math.max(land.heights[k], land.water[k] > DRY ? land.water[k] : -Infinity)
        const angle = (ground - eye) / d
        if (angle >= top) {
          top = angle
          seen = d
        }
        // Trees hide what's behind them, but they aren't what you came to look at.
        if (land.trees[k] > 140) top = Math.max(top, (ground + 11 - eye) / d)
      }
      far.push(seen)
    }
    // Averaged with its neighbors, so that a gap between two hills doesn't win.
    const wide = far.map((d, n) => (far[(n + COUNT - 1) % COUNT] + 2 * d + far[(n + 1) % COUNT]) / 4)
    const n = wide.indexOf(Math.max(...wide))
    return {
      bearing: Math.round((n / COUNT) * 360),
      distance: Math.round(wide[n]),
      open: smoothstep(200, 2500, wide.reduce((a, b) => a + b, 0) / COUNT),
    }
  }

  private describe(
    kind: SiteKind,
    at: { x: number; z: number },
    y: number,
    radius: number,
    water: number | null,
    view: { bearing: number; distance: number },
  ): string {
    const { land } = this
    const [i, j] = [Math.round((at.x - land.x) / land.cell), Math.round((at.z - land.z) / land.cell)]
    const cells = (m: number) => Math.max(1, Math.round((m * 0.886) / land.cell))
    const rise = Math.round(y - this.height.mean(i, j, cells(radius * 6)))
    const across = Math.round((radius * 2) / 10) * 10
    const what: Record<SiteKind, string> = {
      village: `Level ground ${across} m across`,
      harbor: `Level ground ${across} m across beside deep water`,
      summit: `A hilltop ${across} m across, ${rise} m above the land around it`,
      bluff: `Level ground ${across} m across, ${Math.round(this.drop(i, j, radius * 4))} m above the land below it`,
      lookout: `A high spot, ${rise} m above the land around it`,
      meadow: `Open, gentle ground ${across} m across`,
      clearing: `A clearing ${across} m across in the woods`,
      waterside: 'A level spot by the water',
      pass: 'A pass between two heights',
    }
    const parts = [what[kind], `${Math.round(y)} m above the sea`]
    if (water !== null && water < 600 && kind !== 'harbor' && kind !== 'waterside')
      parts.push(`water ${Math.round(water / 10) * 10} m away`)
    if (view.distance > 300) parts.push(`the longest view is ${directionOf(view.bearing)}, ${lengthOf(view.distance)}`)
    return `${parts.join(', ')}.`
  }
}

const NAMES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
/** A directionOf bearing as a word: 90 is east. */
export const directionOf = (bearing: number) => NAMES[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]
/** The directionOf bearing from one point to another. */
export const bearingBetween = (a: { x: number; z: number }, b: { x: number; z: number }) =>
  (Math.atan2(b.x - a.x, -(b.z - a.z)) / DEG + 360) % 360
const lengthOf = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(1)} km`)

/** Rise over run at every sample. */
function slopes({ side, cell, heights }: LandRaster): Float32Array {
  const out = new Float32Array(side * side)
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const [w, e] = [Math.max(0, i - 1), Math.min(side - 1, i + 1)]
      const [n, s] = [Math.max(0, j - 1), Math.min(side - 1, j + 1)]
      out[j * side + i] = Math.hypot(
        (heights[j * side + e] - heights[j * side + w]) / ((e - w) * cell),
        (heights[s * side + i] - heights[n * side + i]) / ((s - n) * cell),
      )
    }
  return out
}

/** Meters from every sample to the closest one that `is` true, within a few percent. */
function distances(side: number, cell: number, is: (k: number) => boolean): Float32Array {
  const d = new Float32Array(side * side)
  for (let k = 0; k < d.length; k++) d[k] = is(k) ? 0 : Infinity
  const [a, b] = [cell, cell * Math.SQRT2]
  const relax = (k: number, i: number, j: number, di: number, dj: number, w: number) => {
    const [x, y] = [i + di, j + dj]
    if (x >= 0 && y >= 0 && x < side && y < side) d[k] = Math.min(d[k], d[y * side + x] + w)
  }
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const k = j * side + i
      relax(k, i, j, -1, 0, a)
      relax(k, i, j, 0, -1, a)
      relax(k, i, j, -1, -1, b)
      relax(k, i, j, 1, -1, b)
    }
  for (let j = side - 1; j >= 0; j--)
    for (let i = side - 1; i >= 0; i--) {
      const k = j * side + i
      relax(k, i, j, 1, 0, a)
      relax(k, i, j, 0, 1, a)
      relax(k, i, j, 1, 1, b)
      relax(k, i, j, -1, 1, b)
    }
  return d
}

/** Averages over any square of a grid, in the same time however large it is. */
class Sums {
  private readonly side: number
  private readonly sum: Float64Array
  constructor(side: number, value: (k: number) => number) {
    this.side = side
    const w = side + 1
    this.sum = new Float64Array(w * w)
    for (let j = 0; j < side; j++) {
      let row = 0
      for (let i = 0; i < side; i++) {
        row += value(j * side + i)
        this.sum[(j + 1) * w + i + 1] = this.sum[j * w + i + 1] + row
      }
    }
  }
  /** Average within `half` samples of one. */
  mean(i: number, j: number, half: number): number {
    const { side, sum } = this
    const w = side + 1
    const [x0, x1] = [clamp(i - half, 0, side - 1), clamp(i + half, 0, side - 1) + 1]
    const [y0, y1] = [clamp(j - half, 0, side - 1), clamp(j + half, 0, side - 1) + 1]
    return (sum[y1 * w + x1] - sum[y0 * w + x1] - sum[y1 * w + x0] + sum[y0 * w + x0]) / ((x1 - x0) * (y1 - y0))
  }
}
