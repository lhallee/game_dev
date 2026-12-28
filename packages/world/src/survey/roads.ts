import { clamp, lerp, simplex2, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandFeature, type LandSource, type LandTile } from '../source.ts'
import type { GroundKind } from '../types.ts'
import { type Bridge, type BridgeKind, findBridges, LANDING } from './bridges.ts'
import { heightIn, type LandRaster, readLand, sampleAt } from './ground.ts'
import { easiestWay, rounded } from './way.ts'

interface Spot {
  x: number
  z: number
}

export interface RoadSite {
  id: string
  name?: string
  /** Where it has to pass, in order. The easiest ground in between decides the rest. */
  through: readonly Spot[]
  /** Meters from edge to edge. Default 4: two carts can just pass each other. */
  width?: number
  /** What it's made of. Default 'road', which is packed earth. */
  ground?: GroundKind
  /**
   * What carries it over streams. By default planks, as wide as a cart if the
   * road is. False leaves a ford. Water wider than about 20 m stays open.
   */
  bridges?: BridgeKind | false
}

/** A way across the land. */
export interface Way {
  /** Every few meters. `y` is the height of the evened-out surface. */
  points: { x: number; y: number; z: number }[]
  /** Meters along it. */
  length: number
  /** Meters it goes up in all. Coming back, that's `drop`. */
  climb: number
  drop: number
  /** The steepest stretch, as rise over run. */
  steepest: number
  /** Meters of it that are under water. */
  wet: number
}

export interface Roads {
  /** Goes up when a road is added. */
  readonly version: number
  /** Add a road. Do it before the land there loads, because ground that's in use doesn't change. */
  add(road: RoadSite): void
  /** The way a road takes, or null if no road has that id or there's no way to walk. */
  way(id: string): Promise<Way | null>
  /** Bridges whose middle is in a rectangle. `townsModule` builds them. */
  bridges(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Bridge[]>
}

/** Meters between points of a finished road. */
const STEP = 6
/** Coarser land than this is too far away to show a road. Meters between samples. */
const COARSE = 14
/** Coarser land than this is too far away to show how a road rises to a bridge. */
const FINE = 4
/** Meters over which a road climbs from the land to a bridge. */
const RAMP = 13
/** Meters beside a road within which its banks slope down to the land. */
const BANK = 5.4
/** Points in a piece of a road, as listed among the land's features. */
const PIECE = 48
/** Cells across the area searched for a way, and the finest cells worth searching. */
const [MOST, FINEST] = [360, 6]

/**
 * Lay roads on the land. Gives back the same land with the ground evened out
 * and painted along each road, and with every road listed among its features,
 * so that towns grow along them and trees keep off.
 *
 *   const source = withRoads(noiseSource({ seed: 4 }), [{ id: 'old-road', through: [{ x: 0, z: 0 }, { x: 900, z: -240 }] }])
 *
 * Towns go on top: `withTowns(withRoads(land, roads), towns)`.
 */
export function withRoads<S extends LandSource>(source: S, roads: readonly RoadSite[] = []): S & { readonly roads: Roads } {
  const net = new Network(source, roads)
  return {
    ...source,
    frame: source.frame,
    planetRadius: source.planetRadius,
    roads: net,
    async tile(x, z, size, cells, signal) {
      if (size / cells > COARSE) return source.tile(x, z, size, cells, signal)
      const [tile, near] = await Promise.all([source.tile(x, z, size, cells, signal), net.near(x, z, x + size, z + size)])
      if (!near.length) return tile
      return lay(tile, near, size / cells <= FINE ? await net.over(near, x, z, x + size, z + size) : [])
    },
    async features(minX, minZ, maxX, maxZ) {
      const [own, near] = await Promise.all([source.features(minX, minZ, maxX, maxZ), net.near(minX, minZ, maxX, maxZ)])
      return [...own, ...near.flatMap((r) => r.pieces.filter((p) => touches(p.box, minX, minZ, maxX, maxZ)).map((p) => p.feature))]
    },
    dispose: () => source.dispose?.(),
  }
}

/**
 * The easiest walk through some points, evened out the way a road would be. It
 * goes around deep water if it can, and otherwise crosses where it's narrow:
 * look at `wet`. Null if there's no way at all.
 */
export async function findWayAcross(source: LandSource, through: readonly Spot[]): Promise<Way | null> {
  const line: Spot[] = []
  const fixed = new Set<number>()
  for (let i = 0; i + 1 < through.length; i++) {
    const leg = await findLeg(source, through[i], through[i + 1])
    if (!leg) return null
    line.push(...(i ? leg.slice(1) : leg))
    fixed.add(line.length - 1)
  }
  return line.length > 1 ? finish(source, rounded(line, ['x', 'z'], 5, fixed) as unknown as Spot[]) : null
}

/** The square searched for a way between two points: with room for a detour on every side. */
function searched(a: Spot, b: Spot) {
  const span = Math.max(Math.abs(a.x - b.x), Math.abs(a.z - b.z), 60)
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, reach: span * 0.85 + 60 }
}

/** How hard each kind of ground is to walk on, where it isn't as easy as a meadow. */
const HARD: Partial<Record<GroundKind, number>> = {
  marsh: 4,
  reed: 4,
  mud: 2,
  scree: 2.2,
  rock: 1.6,
  ice: 2.5,
  forest: 1.15,
  needles: 1.15,
  pebbles: 1.25,
  crops: 1.6,
  road: 0.999,
  cobble: 0.999,
}
const hardness = Float32Array.from(GROUND_KINDS, (k) => HARD[k] ?? 1)
/** Meters of water that nobody wades through. */
const DEEP = 1.1

async function findLeg(source: LandSource, a: Spot, b: Spot): Promise<Spot[] | null> {
  const { x, z, reach } = searched(a, b)
  const cell = 2 ** Math.ceil(Math.log2(Math.max(FINEST, (reach * 2) / MOST)))
  const land = await readLand(source, x, z, reach, cell)
  const { side, heights, water, kinds } = land
  const hard = new Float32Array(side * side)
  for (let i = 0; i < hard.length; i++) {
    const depth = water[i] > DRY ? water[i] - heights[i] : -1
    hard[i] = depth > DEEP ? 60 : depth > 0 ? 9 : hardness[kinds[i]]
  }
  const cells = await easiestWay(
    { w: side, h: side, cell, height: heights, hard },
    sampleAt(land, a.x, a.z),
    sampleAt(land, b.x, b.z),
    breathe,
  )
  if (!cells) return null
  const line = cells.map((i) => ({ x: land.x + (i % side) * cell, z: land.z + Math.floor(i / side) * cell }))
  if (line.length < 2) return [a, b]
  line[0] = { x: a.x, z: a.z }
  line[line.length - 1] = { x: b.x, z: b.z }
  return line
}

const breathe = typeof document === 'undefined' ? undefined : () => new Promise<void>((done) => setTimeout(done, 0))

/** Turn a rough line into a road: evenly spaced points on a smooth curve, with its own even height. */
async function finish(source: LandSource, line: readonly Spot[]): Promise<Way> {
  const points: { x: number; y: number; z: number }[] = []
  const at = curveThrough(line)
  const tiles = new Map<string, Promise<LandRaster>>()
  const size = 256
  const raw: number[] = []
  let wet = 0
  for (const p of at) {
    const key = `${Math.floor(p.x / size)},${Math.floor(p.z / size)}`
    let t = tiles.get(key)
    if (!t) {
      // One square of land with samples every 4 m. Reaching for its middle never asks for a neighbor.
      t = readLand(source, (Math.floor(p.x / size) + 0.5) * size, (Math.floor(p.z / size) + 0.5) * size, 1, size / 64)
      tiles.set(key, t)
    }
    const land = await t
    const h = heightIn(land, p.x, p.z)
    const w = land.water[sampleAt(land, p.x, p.z)]
    if (w > h) wet += STEP
    raw.push(Math.max(h, Math.min(w, h + DEEP)))
  }
  const reach = 5
  for (let i = 0; i < at.length; i++) {
    let [sum, total] = [0, 0]
    // Both ends keep the height of the land there, so a road doesn't begin in the air.
    const most = Math.min(reach, i, at.length - 1 - i)
    for (let d = -most; d <= most; d++) {
      const w = 1 - Math.abs(d) / (most + 1)
      sum += raw[i + d] * w
      total += w
    }
    points.push({ x: at[i].x, y: sum / total, z: at[i].z })
  }
  const way: Way = { points, length: 0, climb: 0, drop: 0, steepest: 0, wet }
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const run = Math.hypot(b.x - a.x, b.z - a.z)
    way.length += run
    if (b.y > a.y) way.climb += b.y - a.y
    else way.drop += a.y - b.y
    if (run > 0.5) way.steepest = Math.max(way.steepest, Math.abs(b.y - a.y) / run)
  }
  return way
}

/** Points every few meters on a curve that passes near every point of a line. */
function curveThrough(line: readonly Spot[]): Spot[] {
  const fine: Spot[] = [line[0]]
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b, c, d] = [line[Math.max(0, i - 1)], line[i], line[i + 1], line[Math.min(line.length - 1, i + 2)]]
    const pieces = Math.max(1, Math.round(Math.hypot(c.x - b.x, c.z - b.z) / 2))
    for (let k = 1; k <= pieces; k++) {
      const t = k / pieces
      const f = (p: number, q: number, r: number, s: number) =>
        0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t)
      fine.push({ x: f(a.x, b.x, c.x, d.x), z: f(a.z, b.z, c.z, d.z) })
    }
  }
  const out: Spot[] = [fine[0]]
  let left = STEP
  for (let i = 1; i < fine.length; i++) {
    let [ax, az] = [fine[i - 1].x, fine[i - 1].z]
    const b = fine[i]
    let run = Math.hypot(b.x - ax, b.z - az)
    while (run >= left) {
      const t = left / run
      ;[ax, az] = [lerp(ax, b.x, t), lerp(az, b.z, t)]
      out.push({ x: ax, z: az })
      run -= left
      left = STEP
    }
    left -= run
  }
  const end = fine[fine.length - 1]
  const last = out[out.length - 1]
  if (out.length > 1 && Math.hypot(last.x - end.x, last.z - end.z) < STEP * 0.4) out[out.length - 1] = end
  else out.push(end)
  return out
}

type Box = readonly [minX: number, minZ: number, maxX: number, maxZ: number]
const touches = (b: Box, minX: number, minZ: number, maxX: number, maxZ: number) =>
  b[0] <= maxX && b[2] >= minX && b[1] <= maxZ && b[3] >= minZ

interface Laid {
  site: RoadSite
  width: number
  ground: number
  way: Way
  /** Meters from the start to each point. */
  along: Float64Array
  /** Short runs with bounds, so that a tile finds the ones that cross it quickly. */
  pieces: { from: number; to: number; box: Box; feature: LandFeature; bridges: Promise<Bridge[]> | null }[]
}

class Network implements Roads {
  version = 0
  private readonly source: LandSource
  private readonly sites = new Map<string, RoadSite>()
  private readonly laid = new Map<string, Promise<Laid | null>>()

  constructor(source: LandSource, roads: readonly RoadSite[]) {
    this.source = source
    for (const r of roads) this.add(r)
  }

  add(road: RoadSite) {
    if (this.sites.has(road.id)) throw new Error(`There are two roads with the id "${road.id}". Give each its own.`)
    if (road.through.length < 2) throw new Error(`The road "${road.id}" needs at least two points to lead anywhere.`)
    this.sites.set(road.id, road)
    this.version++
  }

  async way(id: string): Promise<Way | null> {
    const site = this.sites.get(id)
    return site ? ((await this.lay(site))?.way ?? null) : null
  }

  /** Roads that touch a rectangle. */
  async near(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Laid[]> {
    const maybe = [...this.sites.values()].filter((r) =>
      r.through.some((a, i) => {
        const b = r.through[i + 1]
        if (!b) return false
        const s = searched(a, b)
        return touches([s.x - s.reach, s.z - s.reach, s.x + s.reach, s.z + s.reach], minX, minZ, maxX, maxZ)
      }),
    )
    const roads = await Promise.all(maybe.map((r) => this.lay(r)))
    return roads.filter((r) => r !== null).filter((r) => r.pieces.some((p) => touches(p.box, minX, minZ, maxX, maxZ)))
  }

  /** Bridges on the parts of some roads that touch a rectangle. Looking for them takes a while, so each part is only searched once someone's near. */
  async over(roads: readonly Laid[], minX: number, minZ: number, maxX: number, maxZ: number): Promise<Bridge[]> {
    const found = roads.flatMap((r) => {
      const kind = r.site.bridges ?? (r.width >= 3 ? 'cart' : 'wood')
      if (!kind) return []
      return r.pieces
        .filter((p) => touches(p.box, minX, minZ, maxX, maxZ))
        .map((p) => {
          if (!p.bridges) {
            const last = p.to === r.along.length - 1
            const road = { id: r.site.id, kind, points: r.way.points, along: r.along }
            p.bridges = findBridges(this.source, road, r.along[p.from], last ? Number.POSITIVE_INFINITY : r.along[p.to])
            p.bridges.catch(() => {
              p.bridges = null
            })
          }
          return p.bridges
        })
    })
    return (await Promise.all(found)).flat()
  }

  async bridges(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Bridge[]> {
    const over = await this.over(await this.near(minX, minZ, maxX, maxZ), minX, minZ, maxX, maxZ)
    return over.filter((b) => b.x >= minX && b.x < maxX && b.z >= minZ && b.z < maxZ)
  }

  private lay(site: RoadSite): Promise<Laid | null> {
    let job = this.laid.get(site.id)
    if (!job) {
      job = this.build(site)
      this.laid.set(site.id, job)
      job.catch(() => this.laid.delete(site.id))
    }
    return job
  }

  private async build(site: RoadSite): Promise<Laid | null> {
    const way = await findWayAcross(this.source, site.through)
    if (!way) {
      console.warn(`The road "${site.id}" has no way to get where it's going. Move its points out of the water and away from cliffs.`)
      return null
    }
    const width = site.width ?? 4
    const ground = site.ground ?? 'road'
    const along = new Float64Array(way.points.length)
    for (let i = 1; i < along.length; i++) {
      const [a, b] = [way.points[i - 1], way.points[i]]
      along[i] = along[i - 1] + Math.hypot(b.x - a.x, b.z - a.z)
    }
    const pieces: Laid['pieces'] = []
    const m = width / 2 + BANK
    for (let from = 0; from + 1 < way.points.length; from += PIECE) {
      const to = Math.min(way.points.length - 1, from + PIECE)
      const points = way.points.slice(from, to + 1).map(({ x, z }) => ({ x, z }))
      const box = [Infinity, Infinity, -Infinity, -Infinity]
      for (const { x, z } of points) {
        box[0] = Math.min(box[0], x - m)
        box[1] = Math.min(box[1], z - m)
        box[2] = Math.max(box[2], x + m)
        box[3] = Math.max(box[3], z + m)
      }
      pieces.push({
        from,
        to,
        box: box as unknown as Box,
        feature: {
          id: `${site.id}/${pieces.length}`,
          kind: 'road',
          name: site.name ?? '',
          points,
          size: width,
          data: { road: site.id, surface: ground },
        },
        bridges: null,
      })
    }
    return { site, width, ground: GROUND_KINDS.indexOf(ground), way, along, pieces }
  }
}

/** The bridge that a point on a road is closest to, if it's close enough to matter. */
function nearest(bridges: readonly Bridge[], along: number): Bridge | null {
  let [best, least] = [null as Bridge | null, RAMP]
  for (const b of bridges) {
    const off = Math.max(b.from - along, along - b.to)
    if (off < least) [best, least] = [b, off]
  }
  return best
}

/** Even out and paint the land along some roads. Everything depends only on where a sample is, so neighboring tiles agree. */
function lay(tile: LandTile, roads: readonly Laid[], bridges: readonly Bridge[]): LandTile {
  const out: LandTile = { ...tile, heights: tile.heights.slice(), kinds: tile.kinds.slice(), trees: tile.trees.slice() }
  const side = tile.cells + 1
  const cell = tile.size / tile.cells
  const best = new Float32Array(side * side)
  const level = new Float32Array(side * side)
  const gone = new Float32Array(side * side)
  for (const r of roads) {
    const over = bridges.filter((b) => b.road === r.site.id)
    // From far away a road is as wide as a sample, or it would come and go.
    const half = Math.max(r.width, cell) / 2
    const reach = half + BANK
    best.fill(1e9)
    const touched: number[] = []
    for (const p of r.pieces) {
      if (!touches(p.box, tile.x - half, tile.z - half, tile.x + tile.size + half, tile.z + tile.size + half)) continue
      for (let s = p.from; s < p.to; s++) {
        const [a, b] = [r.way.points[s], r.way.points[s + 1]]
        const [dx, dz] = [b.x - a.x, b.z - a.z]
        const l2 = dx * dx + dz * dz || 1e-9
        const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - reach - tile.x) / cell))
        const i1 = Math.min(side - 1, Math.floor((Math.max(a.x, b.x) + reach - tile.x) / cell))
        const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - reach - tile.z) / cell))
        const j1 = Math.min(side - 1, Math.floor((Math.max(a.z, b.z) + reach - tile.z) / cell))
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const [px, pz] = [tile.x + i * cell - a.x, tile.z + j * cell - a.z]
            const t = clamp((px * dx + pz * dz) / l2, 0, 1)
            const d = Math.hypot(px - t * dx, pz - t * dz)
            const k = j * side + i
            if (d > reach || d >= best[k]) continue
            if (best[k] > 1e8) touched.push(k)
            best[k] = d
            level[k] = lerp(a.y, b.y, t)
            gone[k] = lerp(r.along[s], r.along[s + 1], t)
          }
      }
    }
    for (const k of touched) {
      const d = best[k] - half
      const [x, z] = [tile.x + (k % side) * cell, tile.z + Math.floor(k / side) * cell]
      if (d < 1.6) out.trees[k] = 0
      // A stream keeps its bed: the road goes down to the water and comes out on the other side.
      const above = tile.water[k] > DRY ? tile.heights[k] - tile.water[k] : 1
      let y = Math.max(level[k], tile.water[k] > DRY ? tile.water[k] : level[k])
      let hold = smoothstep(0, 0.5, above)
      const bridge = over.length ? nearest(over, gone[k]) : null
      if (bridge) {
        // Meters to the end of the deck. Less than nothing on it, and less than -LANDING over the stream.
        const off = Math.max(bridge.from - gone[k], gone[k] - bridge.to)
        if (off < -LANDING) continue
        if (above > -0.6 && off < 2) hold = 1
        // A finger below the planks, so that they show.
        y = lerp(bridge.y - 0.05, y, smoothstep(1, RAMP, off))
      }
      if (above <= 0 && hold < 1) continue
      out.heights[k] = lerp(tile.heights[k], y, hold * (1 - smoothstep(-0.3, BANK, d)))
      const ragged = 0.55 * (0.6 * simplex2(x / 2.8, z / 2.8, 31) + 0.4 * simplex2(x / 0.9, z / 0.9, 32))
      if (d < ragged) out.kinds[k] = r.ground
    }
  }
  return out
}
