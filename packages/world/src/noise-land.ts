import { clamp, hash01, hashString, lerp, Rng, saturate, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandFeature, type LandSource, type LandTile } from './source.ts'
import { landPool } from './terrain/pool.ts'
import type { GroundKind } from './types.ts'

/**
 * The landforms of an invented place. Presets are partial versions of this,
 * and anything given alongside a preset overrides it.
 */
export interface NoiseLand {
  seed: number
  /** Distance over which land and sea alternate, in meters. */
  continent: number
  /** Share of the world under the sea, 0..1. */
  sea: number
  /** How high lowlands rise away from the coast, in meters. */
  inland: number
  /** Depth of the open sea. */
  seaDepth: number
  mountains: {
    height: number
    /** Share of the land that is mountainous, 0..1. */
    coverage: number
    /** Width of a mountain range. */
    scale: number
    /** 0 is rounded and old, 1 is knife-edged and young. */
    sharpness: number
  }
  hills: { height: number; scale: number }
  /** How strongly running water has cut gullies and spurs, 0..1. */
  erosion: number
  /** Rivers follow the lowest path and join until they reach the sea or a lake. `null` for none. */
  rivers: {
    /** Distance between neighboring valleys. */
    spacing: number
    /** Width of a stream at its source. Rivers widen as they gather tributaries. */
    width: number
    /** How wide and flat valley floors are, 0..1. Glaciers leave wide ones. */
    valley: number
  } | null
  /** Valleys drowned by the sea: how deep they are and how far inland they reach. */
  fjords: { depth: number; reach: number } | null
  /** Height of sea cliffs, in meters. */
  cliffs: number
  /** Flat steps cut into the land, as in mesas and rice country. */
  terraces: { step: number; sharpness: number } | null
  dunes: { height: number; spacing: number; direction: number } | null
  climate: {
    /** Average at sea level, in Celsius. */
    temperature: number
    /** 0 is desert, 1 is rainforest. */
    moisture: number
  }
}

const base: NoiseLand = {
  seed: 1,
  continent: 42_000,
  sea: 0.42,
  inland: 140,
  seaDepth: 90,
  mountains: { height: 780, coverage: 0.45, scale: 14_000, sharpness: 0.55 },
  hills: { height: 55, scale: 900 },
  erosion: 0.65,
  rivers: { spacing: 3600, width: 5, valley: 0.3 },
  fjords: null,
  cliffs: 0,
  terraces: null,
  dunes: null,
  climate: { temperature: 11, moisture: 0.6 },
}

/** Ready-made kinds of country. */
export const noisePresets = {
  /** Rolling green country between low mountains and a gentle coast. */
  temperate: {},
  /** Sea arms reaching deep between steep walls. */
  fjords: {
    continent: 70_000,
    sea: 0.26,
    inland: 60,
    seaDepth: 280,
    mountains: { height: 1500, coverage: 0.95, scale: 22_000, sharpness: 0.35 },
    hills: { height: 45, scale: 1100 },
    erosion: 0.85,
    rivers: { spacing: 5600, width: 6, valley: 0.16 },
    fjords: { depth: 240, reach: 26_000 },
    climate: { temperature: 7, moisture: 0.75 },
  },
  /** Jagged high mountains with snowfields and long valleys. */
  alpine: {
    sea: 0.12,
    inland: 620,
    mountains: { height: 2500, coverage: 0.85, scale: 24_000, sharpness: 0.95 },
    hills: { height: 70, scale: 1000 },
    erosion: 1,
    rivers: { spacing: 7600, width: 7, valley: 0.24 },
    climate: { temperature: 11, moisture: 0.6 },
  },
  /** Scattered islands with cliffs and coves. */
  islands: {
    continent: 9000,
    sea: 0.66,
    inland: 50,
    seaDepth: 55,
    mountains: { height: 430, coverage: 0.55, scale: 5200, sharpness: 0.5 },
    hills: { height: 32, scale: 620 },
    erosion: 0.7,
    rivers: { spacing: 1500, width: 3, valley: 0.25 },
    cliffs: 30,
    climate: { temperature: 19, moisture: 0.65 },
  },
  /** Old, rounded, treeless hills. */
  moors: {
    sea: 0.3,
    inland: 210,
    mountains: { height: 620, coverage: 0.6, scale: 9000, sharpness: 0.12 },
    hills: { height: 75, scale: 1300 },
    erosion: 0.45,
    rivers: { spacing: 4400, width: 4, valley: 0.4 },
    cliffs: 22,
    climate: { temperature: 7, moisture: 0.5 },
  },
  /** Seas of sand broken by rock. */
  dunes: {
    continent: 90_000,
    sea: 0.1,
    inland: 260,
    mountains: { height: 520, coverage: 0.16, scale: 9000, sharpness: 0.7 },
    hills: { height: 18, scale: 2200 },
    erosion: 0.4,
    rivers: null,
    dunes: { height: 46, spacing: 420, direction: 0.6 },
    climate: { temperature: 27, moisture: 0.04 },
  },
  /** Stepped tablelands and dry canyons. */
  mesas: {
    continent: 90_000,
    sea: 0.08,
    inland: 700,
    mountains: { height: 640, coverage: 0.75, scale: 7000, sharpness: 0.25 },
    hills: { height: 60, scale: 1200 },
    erosion: 0.75,
    rivers: { spacing: 2400, width: 5, valley: 0.22 },
    terraces: { step: 85, sharpness: 0.86 },
    climate: { temperature: 21, moisture: 0.16 },
  },
  /** Wide grassland and slow rivers. */
  plains: {
    continent: 80_000,
    sea: 0.2,
    inland: 170,
    mountains: { height: 260, coverage: 0.12, scale: 16_000, sharpness: 0.3 },
    hills: { height: 26, scale: 1600 },
    erosion: 0.35,
    rivers: { spacing: 4200, width: 9, valley: 0.7 },
    climate: { temperature: 11, moisture: 0.42 },
  },
} satisfies Record<string, Partial<NoiseLand>>

export type NoisePreset = keyof typeof noisePresets
export type NoiseSourceOptions = Partial<Omit<NoiseLand, 'seed'>> & { seed?: number | string; preset?: NoisePreset }

/** Land that never existed, from a seed. The same seed always gives the same place. */
export function noiseSource(options: NoiseSourceOptions = {}): LandSource {
  const land = resolveNoise(options)
  const field = new NoiseField(land)
  return {
    frame: null,
    planetRadius: 6_371_000,
    // Heavy math, so it runs on a worker when there is one.
    tile: (x, z, size, cells, signal) => landPool().noise(land, x, z, size, cells, signal),
    features: async (minX, minZ, maxX, maxZ) => field.features(minX, minZ, maxX, maxZ),
  }
}

/** Fill in a preset and defaults. */
export function resolveNoise(o: NoiseSourceOptions = {}): NoiseLand {
  const { preset = 'temperate', seed = 1, ...rest } = o
  if (!(preset in noisePresets))
    throw new Error(`There's no land preset called "${preset}". There are: ${Object.keys(noisePresets).join(', ')}.`)
  return { ...base, ...(noisePresets[preset] as Partial<NoiseLand>), ...rest, seed: typeof seed === 'string' ? hashString(seed) : seed }
}

// --- the field ---

const K = Object.fromEntries(GROUND_KINDS.map((k, i) => [k, i])) as Record<GroundKind, number>

/**
 * Mountains and valleys barely change between neighboring samples, so they are
 * computed on coarse grids fixed to the world and interpolated. Each finer
 * layer then adds only what the coarser one can't hold. Because the grids never
 * move, every tile agrees with its neighbors.
 */
const BROAD = 32
const GULLY = 8
/** Small grooves take their direction from the lie of the land on this grid. */
const LIE = 96
/** Most sizes of grooves, each half as wide as the last. */
const OCTAVES = 8
const SEGMENTS = 10
/** How far a river shapes the land around it, as a share of the spacing between rivers. */
const REACH = 0.62
/** Steepest that rivers run on their way down to the sea, in meters per meter. */
const FALL = 0.1
/** Steepest that they come down to a lake or to a lower river. */
const RAPIDS = 0.15
/** How much higher one river can stand than another, by the distance between them. */
const climbOver = (d: number) => d * (RAPIDS + d / 1500)

interface Node {
  x: number
  z: number
  /** Decides which way water flows. Falls toward the sea. */
  pull: number
  i: number
  j: number
  to: Node | null | undefined
  level: number
  flow: number
}

interface Reach {
  /** Points along the river, x then z. */
  points: Float64Array
  /** Water height at each point. */
  levels: Float64Array
  from: number
  to: number
  width0: number
  width1: number
  minX: number
  minZ: number
  maxX: number
  maxZ: number
}

interface Lake {
  x: number
  z: number
  level: number
  radius: number
}

/** Rivers and lakes near a tile, sorted into squares so each sample checks only a few. */
interface Network {
  reaches: Reach[]
  lakes: Lake[]
  cell: number
  bins: Map<number, { reaches: Reach[]; lakes: Lake[] }>
}
const binKey = (i: number, j: number) => (i + 2 ** 20) * 2 ** 21 + j + 2 ** 20

/** Parallel grooves within a cell. Position and waves are in cells. */
interface Patch {
  x: number
  z: number
  wx: number
  wz: number
  phase: number
  strength: number
}

/** The nine patches that can touch any point of one cell. */
interface PatchCells {
  i: number
  j: number
  patches: Patch[]
}
const patchCells = (): PatchCells[] => Array.from({ length: OCTAVES }, () => ({ i: Number.NaN, j: Number.NaN, patches: [] }))

/** Evaluates a `NoiseLand` anywhere. Holds caches, so keep one around. */
export class NoiseField {
  readonly land: NoiseLand
  private readonly n: TableNoise
  private readonly nodes = new Map<number, Node>()
  private readonly seaCut: number
  private readonly rangeCut: number
  private readonly hit = { distance: 1e9, level: 0, floor: 0, width: 0, lake: 1e9, lakeLevel: 0 }
  private readonly at = { h: 0, away: 0, near: 0, rugged: 0, base: 0, highest: 0 }
  private readonly bent = { x: 0, z: 0 }
  private readonly sea = { coast: 0, shore: 0 }
  private readonly carved = { h: 0, x: 0, z: 0 }
  private readonly patches = new Map<number, Patch>()
  /** Patches around the last sample, and around the last patch, by octave. */
  private readonly here = patchCells()
  private readonly around = patchCells()
  private readonly lies = new Map<number, { h: number; away: number; rugged: number }>()
  private readonly hastes = new Map<number, number>()
  private readonly nets = new Map<number, Network>()
  /** Meters between the largest grooves, which are side valleys. The smallest are gullies a person could jump. */
  private readonly widest: number
  /** Meters across the widest bays. */
  private readonly bay: number

  constructor(land: NoiseLand) {
    this.land = land
    this.n = new TableNoise(land.seed)
    // Smooth noise is roughly bell-shaped, so shares turn into thresholds through its spread.
    this.seaCut = quantile(land.sea) * 0.3
    this.bay = Math.min(2600, land.continent * 0.06)
    this.widest = (land.rivers?.spacing ?? 2400) * 0.36
    this.rangeCut = -quantile(land.mountains.coverage) * 0.3
  }

  // --- broad shapes ---

  /** The outline of continents: grows inland from zero at the coast, and is negative at sea. */
  private inland(x: number, z: number): number {
    const { continent } = this.land
    const { n } = this
    const f = 1 / continent
    const wx = n.at(x * f * 2.1, z * f * 2.1, 1) * 0.14
    const wz = n.at(x * f * 2.1, z * f * 2.1, 2) * 0.14
    return (n.fbm(x * f + wx, z * f + wz, 3, 4, 0.46) - this.seaCut) * continent * 0.42
  }

  /**
   * How far a point is from the sea, and negative out in it: `coast` in real
   * meters while the coast is near, and `shore` in the loose measure that
   * shapes a continent.
   */
  private measure(x: number, z: number) {
    const { n, sea } = this
    const s = this.inland(x, z)
    // Where the outline is steep its value runs ahead of the distance.
    let coast = s / this.haste(x, z)
    // Bays and headlands, smaller for their width the narrower they are, so no coast ever turns into a wall.
    const bays = Math.exp(-Math.abs(coast) / (this.bay * 0.7))
    if (bays > 0.02) {
      let wide = this.bay
      for (let o = 0; o < 4; o++, wide *= 0.41) coast += n.at(x / wide, z / wide, 70 + o) * wide * (0.17 - o * 0.025) * bays
    }
    sea.coast = coast
    sea.shore = lerp(coast, s, smoothstep(0, this.bay * 2, Math.abs(coast)))
    return sea
  }

  /**
   * How much faster than distance the outline grows, 1 or more. Measured over a
   * wide triangle, because the slope at one point says nothing about a coast far
   * off. That makes it so smooth that a table of it will do.
   */
  private haste(x: number, z: number): number {
    const e = this.bay * 0.45
    const u = x / e
    const v = z / e
    const i = Math.floor(u)
    const j = Math.floor(v)
    const at = (i: number, j: number) => {
      const key = binKey(i, j)
      const known = this.hastes.get(key)
      if (known !== undefined) return known
      if (this.hastes.size > 100_000) this.hastes.clear()
      const [px, pz] = [i * e, j * e]
      const a = this.inland(px + e, pz)
      const b = this.inland(px - e * 0.5, pz + e * 0.866)
      const c = this.inland(px - e * 0.5, pz - e * 0.866)
      const steep = Math.hypot(a - (b + c) * 0.5, (b - c) * 0.866) / (e * 1.5)
      const value = (1 + steep ** 4) ** 0.25
      this.hastes.set(key, value)
      return value
    }
    const tx = u - i
    const tz = v - j
    const sx = tx * tx * (3 - 2 * tx)
    return lerp(lerp(at(i, j), at(i + 1, j), sx), lerp(at(i, j + 1), at(i + 1, j + 1), sx), tz * tz * (3 - 2 * tz))
  }

  /** Where mountain ranges stand, 0..1. */
  private range(x: number, z: number): number {
    const { mountains: m } = this.land
    if (m.height <= 0 || m.coverage <= 0) return 0
    const f = 0.55 / m.scale
    return smoothstep(-0.18, 0.32, this.n.fbm(x * f, z * f, 11, 3, 0.45) - this.rangeCut)
  }

  /** Height of plains and valley floors above the sea, before anything is raised. */
  private lowland(shore: number, range: number): number {
    const { inland, mountains, fjords, continent } = this.land
    const rise = 1 - Math.exp(-shore / (continent * 0.12))
    const h = inland * rise + mountains.height * 0.26 * range * smoothstep(0, continent * 0.22, shore)
    if (!fjords) return h
    // The sea fills valleys that ice dug between mountains. Open plains stay dry.
    return lerp(
      h,
      -fjords.depth,
      (1 - smoothstep(fjords.reach * 0.55, fjords.reach, shore)) * Math.max(smoothstep(0.15, 0.5, range), 1 - smoothstep(0, 1200, shore)),
    )
  }

  // --- rivers ---

  private node(i: number, j: number): Node {
    const key = (i + 2 ** 20) * 2 ** 21 + (j + 2 ** 20)
    let n = this.nodes.get(key)
    if (n) return n
    if (this.nodes.size > 200_000) this.nodes.clear()
    const s = this.land.rivers?.spacing ?? 1
    const { seed } = this.land
    const x = (i + 0.5 + (hash01(i, j, 1, seed) - 0.5) * 0.66) * s
    const z = (j + 0.5 + (hash01(i, j, 2, seed) - 0.5) * 0.66) * s
    const { shore } = this.measure(x, z)
    // Uneven ground turns water aside, so the network doesn't look like a grid.
    const pull = shore > 0 ? shore + hash01(i, j, 3, seed) * s * 0.55 : shore
    n = { x, z, pull, i, j, to: undefined, level: Number.NaN, flow: 0 }
    this.nodes.set(key, n)
    return n
  }

  private each(n: Node, fn: (m: Node) => void) {
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) fn(this.node(n.i + di, n.j + dj))
  }

  /** The neighbor water leaves toward. Null at sea and in closed basins. */
  private downstream(n: Node): Node | null {
    if (n.to !== undefined) return n.to
    let best: Node | null = null
    if (n.pull > 0)
      this.each(n, (m) => {
        if (m.pull < n.pull && (!best || m.pull < best.pull)) best = m
      })
    n.to = best
    return best
  }

  /** Height of the valley floor, as far as the lie of the land decides it. */
  private valley(x: number, z: number): number {
    const { coast, shore } = this.measure(x, z)
    return coast <= 0 ? 0 : clamp(this.lowland(shore, this.range(x, z)), 0, coast * FALL)
  }

  /** Water height at a bend. Always drops on the way to the sea. */
  private level(n: Node): number {
    if (!Number.isNaN(n.level)) return n.level
    const to = this.downstream(n)
    let own = this.valley(n.x, n.z)
    if (to) n.level = own > 0 || this.level(to) > 0 ? Math.max(own, this.level(to) + Math.hypot(to.x - n.x, to.z - n.z) * 0.0008) : 0
    else {
      // A lake stands no higher than the lowest point of its rim.
      const r = this.lakeSize(n) * 1.1
      for (let k = 0; k < 16 && own > 0; k++) {
        const at = this.straighten(n.x + Math.cos((k * Math.PI) / 8) * r, n.z + Math.sin((k * Math.PI) / 8) * r)
        own = Math.min(own, this.valley(at.x, at.z))
      }
      n.level = own
    }
    return n.level
  }

  /** Meters from the middle of a lake to its shore. */
  private lakeSize(n: Node): number {
    return (this.land.rivers?.spacing ?? 0) * (0.13 + 0.19 * hash01(n.i, n.j, 5, this.land.seed))
  }

  /** How many streams have joined by this point, following every tributary to its source. */
  private flow(n: Node): number {
    if (n.flow) return n.flow
    let f = 1
    this.each(n, (m) => {
      if (m.pull > n.pull && this.downstream(m) === n) f += this.flow(m)
    })
    n.flow = f
    return f
  }

  /** Every river and lake that could touch a rectangle. */
  private network(minX: number, minZ: number, maxX: number, maxZ: number): Network {
    const r = this.land.rivers
    const s = r?.spacing ?? 1
    const net: Network = { reaches: [], lakes: [], cell: s / 2, bins: new Map() }
    if (!r) return net
    // Everything within reach of a square goes into its bin.
    const put = (x0: number, z0: number, x1: number, z1: number, add: (b: { reaches: Reach[]; lakes: Lake[] }) => void) => {
      const c = net.cell
      for (let j = Math.floor(Math.max(z0, minZ) / c); j <= Math.floor(Math.min(z1, maxZ) / c); j++)
        for (let i = Math.floor(Math.max(x0, minX) / c); i <= Math.floor(Math.min(x1, maxX) / c); i++) {
          const key = binKey(i, j)
          let b = net.bins.get(key)
          if (!b) net.bins.set(key, (b = { reaches: [], lakes: [] }))
          add(b)
        }
    }
    // Rivers wind by looking up a point up to this far from where it really is.
    const bend = s * 0.12
    for (let j = Math.floor(minZ / s) - 3; j <= Math.floor(maxZ / s) + 3; j++)
      for (let i = Math.floor(minX / s) - 3; i <= Math.floor(maxX / s) + 3; i++) {
        const a = this.node(i, j)
        if (a.pull <= 0) continue
        const b = this.downstream(a)
        if (b) {
          const reach = this.reach(a, b)
          if (reach.maxX + bend < minX || reach.minX - bend > maxX || reach.maxZ + bend < minZ || reach.minZ - bend > maxZ) continue
          net.reaches.push(reach)
          put(reach.minX - bend, reach.minZ - bend, reach.maxX + bend, reach.maxZ + bend, (b) => b.reaches.push(reach))
        } else if (this.level(a) > 0) {
          const lake = { x: a.x, z: a.z, level: this.level(a), radius: this.lakeSize(a) }
          const far = lake.radius + s * REACH + bend
          net.lakes.push(lake)
          put(lake.x - far, lake.z - far, lake.x + far, lake.z + far, (b) => b.lakes.push(lake))
        }
      }
    return net
  }

  private reach(a: Node, b: Node): Reach {
    const { spacing: s, width } = this.land.rivers as NonNullable<NoiseLand['rivers']>
    const next = this.downstream(b)
    // Each stream leaves along its own direction and arrives along the next one's, so tributaries join smoothly.
    const ax = b.x - a.x
    const az = b.z - a.z
    const k1 = next ? Math.hypot(ax, az) / Math.hypot(next.x - b.x, next.z - b.z) : 1
    const bx = next ? (next.x - b.x) * k1 : ax
    const bz = next ? (next.z - b.z) * k1 : az
    const points = new Float64Array((SEGMENTS + 1) * 2)
    const levels = new Float64Array(SEGMENTS + 1)
    const [from, to] = [this.level(a), this.level(b)]
    let [minX, minZ, maxX, maxZ] = [1e12, 1e12, -1e12, -1e12]
    for (let k = 0; k <= SEGMENTS; k++) {
      const t = k / SEGMENTS
      const h1 = t * (1 - t) ** 2 * 0.8
      const h2 = t * t * (3 - 2 * t)
      const h3 = t * t * (t - 1) * 0.8
      const x = a.x + h1 * ax + h2 * ax + h3 * bx
      const z = a.z + h1 * az + h2 * az + h3 * bz
      points[k * 2] = x
      points[k * 2 + 1] = z
      // The coast may come long before the next bend does.
      levels[k] = Math.max(to, Math.min(k > 0 ? levels[k - 1] : from, lerp(from, to, t), Math.max(0, this.measure(x, z).coast) * FALL))
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minZ = Math.min(minZ, z)
      maxZ = Math.max(maxZ, z)
    }
    const grow = s * REACH
    return {
      points,
      levels,
      from,
      to,
      width0: Math.min(140, width * Math.sqrt(this.flow(a))),
      width1: Math.min(140, width * Math.sqrt(this.flow(b))),
      minX: minX - grow,
      minZ: minZ - grow,
      maxX: maxX + grow,
      maxZ: maxZ + grow,
    }
  }

  /** Bend space a little, and every straight reach becomes a winding one. */
  private bend(x: number, z: number) {
    const { n, bent } = this
    const s = this.land.rivers?.spacing ?? 1
    const m = s * 0.085
    const f = 1 / (s * 0.36)
    const g = 1 / (s * 0.12)
    bent.x = x + n.at(x * f, z * f, 31) * m + n.at(x * g, z * g, 32) * m * 0.3
    bent.z = z + n.at(x * f, z * f, 33) * m + n.at(x * g, z * g, 34) * m * 0.3
    return bent
  }

  /** The place that `bend` brings to `x`, `z`. */
  private straighten(x: number, z: number) {
    const at = { x, z }
    for (let k = 0; k < 12; k++) {
      const b = this.bend(at.x, at.z)
      at.x += x - b.x
      at.z += z - b.z
    }
    return at
  }

  /** Highest that a river can stand: on the valley floor, and level with the sea at the shore and where it fills a fjord. */
  private highest(coast: number, lowland: number): number {
    const c = Math.max(0, coast)
    // Only a coast nearby matters, so this soon grows past everything.
    const top = FALL * c * (1 - Math.exp(-c / 400)) + (Math.max(0, c - 600) / 80) ** 2
    return Math.min(top, Math.max(this.land.fjords ? 0 : 0.5, lowland))
  }

  /** Nearest river and lake to a point. `highest` limits how high the river stands there. */
  private nearest(net: Network, x: number, z: number, highest: number) {
    const { hit } = this
    const s = this.land.rivers?.spacing ?? 1
    hit.distance = hit.lake = 1e9
    hit.level = hit.floor = 0
    const bin = net.bins.get(binKey(Math.floor(x / net.cell), Math.floor(z / net.cell)))
    if (!bin) return hit
    const { x: px, z: pz } = this.bend(x, z)
    let best = 1e18
    let second = 1e18
    let sum = 0
    let total = 0
    let low = 1e9
    for (const r of bin.reaches) {
      if (px < r.minX || px > r.maxX || pz < r.minZ || pz > r.maxZ) continue
      const p = r.points
      let mine = 1e18
      let level = 0
      let width = 0
      for (let k = 0; k < SEGMENTS; k++) {
        const x0 = p[k * 2]
        const z0 = p[k * 2 + 1]
        const dx = p[k * 2 + 2] - x0
        const dz = p[k * 2 + 3] - z0
        const t = clamp(((px - x0) * dx + (pz - z0) * dz) / (dx * dx + dz * dz), 0, 1)
        const d = (x0 + dx * t - px) ** 2 + (z0 + dz * t - pz) ** 2
        if (d < mine) {
          mine = d
          level = lerp(r.levels[k], r.levels[k + 1], t)
          width = lerp(r.width0, r.width1, (k + t) / SEGMENTS)
        }
      }
      // Between two rivers the valley floor passes smoothly from one level to the other.
      const w = Math.max(0, 1 - mine / (s * REACH) ** 2) ** 2 / (mine + 400)
      sum += level * w
      total += w
      low = Math.min(low, level + climbOver(Math.sqrt(mine)))
      if (mine < best) {
        second = best
        best = mine
        hit.level = level
        hit.width = width
      } else second = Math.min(second, mine)
    }
    hit.floor = total > 0 ? sum / total : hit.level
    // Round off the crest between two valleys, which would otherwise be a crease.
    const [a, b] = [Math.sqrt(best), Math.sqrt(second)]
    const k = Math.min(s * 0.1, a * 1.2)
    hit.distance = k > 1 ? a - (Math.max(0, k - (b - a)) ** 2 / k) * 0.25 : a
    for (const l of bin.lakes) {
      const d = Math.hypot(l.x - px, l.z - pz) - l.radius
      if (d < hit.lake) {
        hit.lake = d
        hit.lakeLevel = l.level
      }
    }
    // Water runs down to whatever water it meets, whether the sea, a lake, or a lower river.
    const most = Math.min(highest, hit.lakeLevel + Math.max(0, hit.lake - 50) * RAPIDS)
    hit.level = Math.min(hit.level, low - climbOver(a), most)
    hit.floor = Math.min(hit.floor, most)
    return hit
  }

  // --- height ---

  /** Mountains, valleys, hills, and coast. Everything wider than about a hundred meters. */
  private broad(net: Network, x: number, z: number, step: number) {
    const { mountains: m, hills, rivers, terraces, dunes, cliffs, seaDepth, continent, fjords } = this.land
    const { n, at } = this
    const { coast, shore } = this.measure(x, z)
    const range = this.range(x, z)

    // Distance from running water decides how high ground may stand, which is why ridges sit between valleys.
    let climb = 0.8
    let river = null as null | typeof this.hit
    const span = rivers ? rivers.spacing * 0.42 : 1
    if (rivers) {
      at.highest = this.highest(coast, this.lowland(shore, range))
      river = this.nearest(net, x, z, at.highest)
      // The valley floor starts at the river's own height, wherever it goes from there.
      river.floor = lerp(river.level, river.floor, smoothstep(river.width, river.width * 3, river.distance))
      const flat = rivers.valley * span * 0.4
      // Reaches further off than this aren't looked up, so everything beyond counts as equally far.
      const most = REACH / 0.42 - rivers.valley * 0.4
      const past = (Math.min(river.distance, Math.max(0, river.lake)) - flat) / span
      // Ease in at the foot of the slope and out at the top, over a couple of lattice cells.
      const e = Math.min(0.06, 60 / span)
      climb = (past + Math.sqrt(past * past + e * e)) * 0.5
      if (climb > most * 0.8) climb = most * (1 - 0.2 * Math.exp(-(climb / most - 0.8) / 0.2))
    }
    const away = smoothstep(0, 0.4, climb)
    at.away = away
    at.near = river ? Math.min(river.distance - river.width, river.lake) : 1e6
    at.rugged = 0
    at.base = -2000

    if (coast < 0) {
      // The beach carries on under the sea, then falls away.
      const floor = n.fbm(x / 1400, z / 1400, 12, 3, 0.5) * seaDepth * 0.12
      // Fjords are as deep at their mouths as they are inland.
      const start = fjords ? -fjords.depth : 0
      at.h = start - (seaDepth + start) * (1 - Math.exp(coast / 900)) + Math.max(-60, coast) * 0.012 + floor * smoothstep(0, -3000, coast)
      return at
    }
    let h = this.lowland(shore, range)
    const onLand = smoothstep(-continent * 0.006, continent * 0.02, shore)

    if (range > 0) {
      // Ridges stand where the basins of two rivers meet, and peaks where three do.
      const f = 3.1 / m.scale
      const local = n.fbm(x * f, z * f, 51, octavesFor(m.scale / 3.1, step, 4), 0.5)
      if (!rivers) climb = n.ridged(x * f, z * f, 43, octavesFor(m.scale / 3.1, step, 4), 0.5) * 1.3
      const sharp = climb ** 1.25 / (1 + 0.22 * climb * climb)
      const round = 1 - Math.exp(-climb * 2.6)
      let rise = m.height * range * lerp(round, sharp, m.sharpness) * (0.9 + 0.5 * local) * lerp(0.25, 1, onLand)
      // Mountains stand back from the open sea: here by a few hundred meters as a headland, there by a wide plain.
      const apart = saturate(0.5 + n.at(x / 5200, z / 5200, 64))
      if (fjords) {
        // Ice cut these walls. They start from the sea floor, are steepest at the water, and ease off toward the top.
        const up = saturate(coast / (1100 + 2100 * apart))
        rise *= up * (2 - up) * smoothstep(0, 0.12, up)
      } else rise *= lerp(0.03, 1, smoothstep(0, 2200 + 4600 * apart, coast))
      h += rise
    }
    // Some country is open and level, and some is broken up.
    const rugged = lerp(0.2, 1, smoothstep(-0.3, 0.35, n.at(x / 6400, z / 6400, 65)))
    at.rugged = Math.max(rugged * 0.4, smoothstep(0, 0.5, range))
    if (hills.height > 0) {
      const bumps = n.fbm(x / hills.scale, z / hills.scale, 61, octavesFor(hills.scale, step, 4), 0.44)
      h += hills.height * rugged * (bumps * 0.9 + 0.3) * onLand * (0.2 + 0.8 * away) * (1 - 0.45 * range)
    }
    if (dunes) h += this.dune(x, z) * onLand * (1 - smoothstep(0.05, 0.3, range))
    if (terraces) {
      const wobble = n.at(x / 900, z / 900, 62) * terraces.step * 0.35
      h = lerp(h, terrace(h + wobble, terraces.step, terraces.sharpness) - wobble, onLand)
    }
    if (cliffs > 0) {
      const steep = smoothstep(-0.3, 0.3, n.at(x / 2600, z / 2600, 63))
      h += cliffs * steep * smoothstep(0, 45, coast) * (0.6 + 0.4 * away)
    }

    if (river && rivers && h > -1) {
      // Banks ease down to the water instead of being sliced by it.
      const dry = smoothstep(0, 160, coast)
      const near = 1 - smoothstep(0, span * 0.7, river.lake)
      if (near > 0)
        h = lerp(h, river.lakeLevel + 1 + Math.max(0, h - river.lakeLevel) * 0.2 * smoothstep(0, span * 0.3, river.lake), near * dry)
      if (river.level > 0) {
        const bank = smoothstep(river.width * 0.5, river.width * 1.5 + span * (0.1 + rivers.valley * 0.5), river.distance)
        h = lerp(h, river.floor + 1.4 + Math.max(0, h - river.floor - 1.4) * 0.1 * bank, (1 - bank) * dry)
      }
      if (river.lake < 0) h = Math.min(h, river.lakeLevel - Math.min(38, -river.lake * 0.17))
      // Far from any water, nothing holds gullies back.
      at.base = Math.max(
        river.floor - 2000 * smoothstep(0.36, 0.58, river.distance / rivers.spacing),
        river.lakeLevel - 2000 * smoothstep(100, 500, river.lake),
      )
    }
    // Land meets the sea as a beach before it rises to whatever stands behind.
    const slope = fjords ? 60 : 200 + clamp(h * 1.6, 0, 700) * (cliffs > 0 ? 0.15 : 1)
    if (!fjords && h < 0) h = -6 * (1 - Math.exp(h / 6))
    if (coast < slope) h = lerp(fjords ? Math.min(h, coast * 0.045) : coast * 0.045, h, smoothstep(20, slope, coast))
    at.h = h
    return at
  }

  private dune(x: number, z: number): number {
    const d = this.land.dunes as NonNullable<NoiseLand['dunes']>
    const { n } = this
    const c = Math.cos(d.direction)
    const s = Math.sin(d.direction)
    const u = x * c + z * s
    const v = -x * s + z * c
    const bend = n.fbm(x / (d.spacing * 3.2), z / (d.spacing * 3.2), 81, 3, 0.5) * 1.6
    const size = 0.35 + 0.65 * smoothstep(-0.5, 0.6, n.at(u / (d.spacing * 5), v / (d.spacing * 7), 85))
    const phase = u / d.spacing + bend
    const t = phase - Math.floor(phase)
    // A long climb up the windward side, then a slip face at the angle sand rests at.
    const up = 0.74
    const p = t < up ? t / up : (1 - t) / (1 - up)
    return d.height * size * (p * p * (3 - 2 * p) * 0.55 + p ** 1.4 * 0.45)
  }

  /**
   * Gullies and spurs that run downhill, the way rain cuts them, into `carved`.
   * Each octave of grooves lines up with the slope left by the larger ones, so
   * they branch. `cells` remembers the patches around the last point, because
   * the next one is usually close by.
   */
  private carve(x: number, z: number, octaves: number, height: number, cells: PatchCells[]) {
    const { erosion } = this.land
    let sum = 0
    let sx = 0
    let sz = 0
    let wave = this.widest
    let amp = 0.19 * erosion
    for (let o = 0; o < octaves; o++, wave *= 0.5, amp *= 0.84) {
      const u = x / wave
      const v = z / wave
      const i = Math.floor(u)
      const j = Math.floor(v)
      const near = cells[o]
      if (near.i !== i || near.j !== j) {
        near.i = i
        near.j = j
        for (let k = 0; k < 9; k++) near.patches[k] = this.patch(o, i - 1 + (k % 3), j - 1 + Math.floor(k / 3))
      }
      let h = 0
      let gx = 0
      let gz = 0
      let total = 0.02
      for (let k = 0; k < 9; k++) {
        const p = near.patches[k]
        const dx = u - p.x
        const dz = v - p.z
        const f = 1 - (dx * dx + dz * dz) * 0.62
        if (f <= 0) continue
        const w = f * f * f
        total += w
        if (p.strength < 0.01) continue
        const phase = dx * p.wx + dz * p.wz + p.phase
        const a = w * p.strength
        h += (Math.cos(phase) - 0.15) * a
        const t = Math.sin(phase) * a
        gx -= t * p.wx
        gz -= t * p.wz
      }
      // A low bluff has no room for a side valley.
      const a = Math.min(amp * wave, height * 0.3) / total
      sum += h * a
      sx += (gx * a) / wave
      sz += (gz * a) / wave
    }
    const { carved } = this
    carved.h = sum
    carved.x = sx
    carved.z = sz
    return carved
  }

  /**
   * A patch of parallel grooves. Its direction is settled once, at its center.
   * If it followed the slope at every sample, crests would ripple through many
   * grooves within a few steps and turn into rows of needles.
   */
  private patch(o: number, i: number, j: number): Patch {
    const key = binKey(i, j) * 8 + o
    let p = this.patches.get(key)
    if (p) return p
    if (this.patches.size > 120_000) this.patches.clear()
    const wave = this.widest * 0.5 ** o
    const h = this.n.cell(i, j, o * 17)
    const at = { x: i + this.n.pick(h, 0), z: j + this.n.pick(h, 341) }
    const lie = this.lie(at.x * wave, at.z * wave, wave)
    const { away, rugged } = lie
    const larger = this.carve(at.x * wave, at.z * wave, o, lie.h, this.around)
    const sx = lie.x + larger.x
    const sz = lie.z + larger.z
    const slope = Math.max(1e-6, Math.hypot(sx, sz))
    // Waves travel across the slope, so their troughs run down it.
    const strength = smoothstep(0.04, 0.5, slope) * (0.25 + 0.75 * away) * rugged
    p = { ...at, wx: (-sz / slope) * 6.9, wz: (sx / slope) * 6.9, phase: this.n.pick(h, 683) * 1.7, strength }
    this.patches.set(key, p)
    return p
  }

  /** Height and slope of the broad land, measured over about a fifth of a groove. Small grooves share measurements. */
  private lie(x: number, z: number, wave: number) {
    const e = wave > LIE * 5 ? wave * 0.2 : LIE
    const at = (px: number, pz: number) => {
      const b = this.broad(this.nearby(px, pz), px, pz, e)
      return { h: b.h, away: b.away, rugged: b.rugged }
    }
    if (e !== LIE) {
      const a = at(x + e, z)
      const b = at(x - e * 0.5, z + e * 0.866)
      const c = at(x - e * 0.5, z - e * 0.866)
      return { ...c, h: (a.h + b.h + c.h) / 3, x: (a.h - (b.h + c.h) * 0.5) / (e * 1.5), z: ((b.h - c.h) * 0.866) / (e * 1.5) }
    }
    const i = Math.floor(x / e)
    const j = Math.floor(z / e)
    const shared = (i: number, j: number) => {
      const key = binKey(i, j)
      let l = this.lies.get(key)
      if (l) return l
      if (this.lies.size > 60_000) this.lies.clear()
      l = at(i * e, j * e)
      this.lies.set(key, l)
      return l
    }
    const [a, b, c, d] = [shared(i, j), shared(i + 1, j), shared(i, j + 1), shared(i + 1, j + 1)]
    const tx = x / e - i
    const tz = z / e - j
    const mix = (k: 'h' | 'away' | 'rugged') => lerp(lerp(a[k], b[k], tx), lerp(c[k], d[k], tx), tz)
    return {
      h: mix('h'),
      away: mix('away'),
      rugged: mix('rugged'),
      x: lerp(b.h - a.h, d.h - c.h, tz) / e,
      z: lerp(c.h - a.h, d.h - b.h, tx) / e,
    }
  }

  /** The river network around a point, kept for the next one. */
  private nearby(x: number, z: number): Network {
    const s = Math.max(8192, (this.land.rivers?.spacing ?? 0) * 2)
    const i = Math.floor(x / s)
    const j = Math.floor(z / s)
    const key = binKey(i, j)
    let net = this.nets.get(key)
    if (net) return net
    if (this.nets.size > 200) this.nets.clear()
    net = this.network(i * s, j * s, (i + 1) * s, (j + 1) * s)
    this.nets.set(key, net)
    return net
  }

  /** Fill a tile. This is what the worker runs. */
  tile(x: number, z: number, size: number, cells: number): LandTile {
    const n = cells + 1
    const step = size / cells
    const { rivers, climate, mountains, erosion } = this.land
    const noise = this.n
    const pad = Math.max(BROAD * 4, step * 4)
    const net = this.network(x - pad, z - pad, x + size + pad, z + size + pad)

    // Broad shapes, with a border for slopes and interpolation.
    const wide = new Lattice(x, z, size, Math.max(BROAD, step), 3)
    const away = new Float64Array(wide.count)
    const near = new Float64Array(wide.count)
    const rugged = new Float64Array(wide.count)
    const base = new Float64Array(wide.count)
    const highest = new Float64Array(wide.count)
    const damp = new Float64Array(wide.count)
    const woods = new Float64Array(wide.count)
    const fine = step > 60 ? 2 : 4
    for (let k = 0; k < wide.count; k++) {
      const [px, pz] = [wide.x(k), wide.z(k)]
      const b = this.broad(net, px, pz, wide.step)
      wide.v[k] = b.h
      away[k] = b.away
      near[k] = b.near
      rugged[k] = b.rugged
      base[k] = b.base
      highest[k] = b.highest
      damp[k] =
        climate.moisture * 0.8 +
        noise.fbm(px / 2100, pz / 2100, 95, fine, 0.5) * (0.08 + 0.3 * climate.moisture * (1 - climate.moisture * 0.5))
      woods[k] = noise.fbm(px / 640, pz / 640, 98, 3, 0.5)
    }

    // Gullies on top, cut down the broad slopes.
    const mid = new Lattice(x, z, size, Math.max(GULLY, step), 2)
    const steepness = new Float64Array(mid.count)
    let octaves = 0
    while (octaves < OCTAVES && this.widest * 0.5 ** octaves > Math.max(28, mid.step * 4)) octaves++
    for (let k = 0; k < mid.count; k++) {
      const px = mid.x(k)
      const pz = mid.z(k)
      const g = wide.cubic(px, pz)
      steepness[k] = Math.hypot(g.x, g.z)
      mid.v[k] = g.v
      if (erosion > 0 && g.v > 0.5) {
        const cut = this.carve(px, pz, octaves, g.v, this.here).h * smoothstep(0.5, 30, g.v)
        // Rain can't cut below the river it drains to, so valley floors stay whole.
        const above = Math.max(0.01, g.v - wide.linear(base, px, pz) - 1.2)
        mid.v[k] += cut / (1 + (cut / above) ** 4) ** 0.25
      }
    }

    const heights = new Float32Array(n * n)
    const water = new Float32Array(n * n).fill(DRY)
    const kinds = new Uint8Array(n * n)
    const trees = new Uint8Array(n * n)
    const moisture = new Uint8Array(n * n)
    const rough = Math.min(1, 0.3 + (mountains.sharpness * mountains.height) / 1600)
    const same = mid.step === step

    for (let j = 0, k = 0; j < n; j++) {
      const pz = z + j * step
      for (let i = 0; i < n; i++, k++) {
        const px = x + i * step
        let h: number
        if (same) h = mid.v[(j + 2) * mid.w + i + 2]
        else {
          h = mid.cubic(px, pz).v
          // Steep ground is broken rock; flat ground is only a little uneven.
          const amp = 0.1 + rough * smoothstep(0.4, 1.3, mid.linear(steepness, px, pz)) * 2.4
          h += noise.at(px / 21, pz / 21, 91) * amp
          if (step < 6) h += noise.at(px / 8.3, pz / 8.3, 92) * amp * 0.42
          if (step < 2.2) h += noise.at(px / 3.1, pz / 3.1, 93) * amp * 0.17
        }

        // Stream beds need full resolution, since a stream can be narrower than the grids above.
        let wet = 0
        if (rivers && wide.linear(near, px, pz) < 200 + wide.step * 1.5) {
          const r = this.nearest(net, px, pz, wide.linear(highest, px, pz))
          const half = r.width * 0.5
          wet = Math.max(1 - smoothstep(half, half + 110, r.distance), 1 - smoothstep(0, 140, r.lake))
          if (r.level > 0 && r.distance < half * 2 && r.width > step * 0.8) {
            const depth = Math.min(4.5, 0.4 + r.width * 0.05)
            const edge = half * 1.25
            if (r.distance < edge) h = Math.min(h, r.level - depth * (1 - (r.distance / edge) ** 2))
            else h = Math.min(h, lerp(r.level, h, smoothstep(edge, half * 2, r.distance)))
            if (h < r.level) water[k] = r.level
          }
          if (r.lake < wide.step * 1.5 && h < r.lakeLevel) water[k] = r.lakeLevel
        }
        if (h < 0) water[k] = Math.max(water[k], 0)
        heights[k] = h
        moisture[k] = 255 * saturate(wide.linear(damp, px, pz) + wet * 0.5)
      }
    }

    // What covers the ground follows from height, slope, warmth, and water.
    for (let j = 0, k = 0; j < n; j++)
      for (let i = 0; i < n; i++, k++) {
        const l = i > 0 ? k - 1 : k
        const r = i < cells ? k + 1 : k
        const u = j > 0 ? k - n : k
        const d = j < cells ? k + n : k
        const slope = Math.hypot((heights[r] - heights[l]) / ((r - l) * step), (heights[d] - heights[u]) / (((d - u) / n) * step))
        const px = x + i * step
        const pz = z + j * step
        const mottled =
          noise.at(px / 38, pz / 38, 96) * 0.6 +
          (step < 6 ? noise.at(px / 9, pz / 9, 97) * 0.4 : 0) +
          (step < 2 ? noise.at(px / 3.1, pz / 3.1, 99) * 0.3 + noise.at(px / 1.1, pz / 1.1, 100) * 0.22 : 0)
        const wet = moisture[k] / 255
        const c = classify(heights[k], slope, water[k], wet, climate.temperature, mottled)
        kinds[k] = c
        trees[k] = 255 * this.cover(wide.linear(woods, px, pz), c, heights[k], slope, wet, mottled)
      }
    return { x, z, size, cells, heights, water, kinds, trees, moisture }
  }

  private cover(woods: number, kind: number, h: number, slope: number, moist: number, mottled: number): number {
    if (kind !== K.forest && kind !== K.needles && kind !== K.grass && kind !== K.meadow && kind !== K.moss) return 0
    const warm = this.land.climate.temperature - h * 0.0065
    const climb = smoothstep(1.2, 4.2, warm) * (1 - smoothstep(0.9, 1.4, slope))
    const dense = smoothstep(0.34, 0.66, moist * 0.7 + woods * 0.5 + 0.16 + mottled * 0.05)
    return saturate(climb * dense * (kind === K.grass || kind === K.meadow ? 0.35 : 1))
  }

  /** Rivers as features, for maps, bridges, and settlements. */
  features(minX: number, minZ: number, maxX: number, maxZ: number): LandFeature[] {
    return this.network(minX, minZ, maxX, maxZ)
      .reaches.filter((r) => r.from > 0)
      .map((r) => {
        const points: { x: number; z: number }[] = []
        for (let k = 0; k <= SEGMENTS; k++) points.push({ x: r.points[k * 2], z: r.points[k * 2 + 1] })
        const id = `river-${Math.round(points[0].x)}-${Math.round(points[0].z)}`
        return { id, kind: 'river', name: '', points, size: (r.width0 + r.width1) / 2, data: { from: r.from, to: r.to } }
      })
  }
}

function classify(h: number, slope: number, water: number, moist: number, seaTemp: number, n: number): number {
  const warm = seaTemp - h * 0.0065
  if (water !== DRY && h < water) {
    const deep = water - h
    if (deep > 5) return slope > 0.6 ? K.rock : K.sand
    return slope > 0.5 ? K.rock : moist > 0.9 && water > 0.5 ? K.mud : n > 0.1 || water > 0.5 ? K.pebbles : K.sand
  }
  if (h < 2.4 + n * 1.3 && h > -1 && slope < 0.34) return slope > 0.17 + n * 0.05 ? K.pebbles : moist > 0.95 ? K.marsh : K.sand
  const s = slope + n * 0.12
  if (warm < -3.2 + n * 1.6) return s > 1.05 ? K.rock : K.snow
  if (s > 0.98) return K.rock
  if (s > 0.76 && warm < 5) return K.scree
  if (moist < 0.14) return s > 0.62 ? K.rock : K.desert
  if (moist < 0.26) return s > 0.6 ? K.rock : n > 0.2 ? K.dirt : K.desert
  if (warm < 1.6 + n) return s > 0.7 ? K.rock : K.tundra
  if (s > 0.84) return n > 0 ? K.rock : K.moss
  if (moist > 0.93 && slope < 0.05) return K.marsh
  if (moist > 0.52 - n * 0.04) return warm < 6 + n ? K.needles : K.forest
  return moist > 0.44 + n * 0.04 ? K.meadow : K.grass
}

// --- helpers ---

/** A grid of values fixed to world positions, covering a square plus a margin. */
class Lattice {
  readonly step: number
  readonly w: number
  readonly count: number
  readonly v: Float64Array
  private readonly i0: number
  private readonly j0: number
  private readonly g = { v: 0, x: 0, z: 0 }
  constructor(x: number, z: number, size: number, step: number, margin: number) {
    this.step = step
    this.i0 = Math.floor(x / step) - margin
    this.j0 = Math.floor(z / step) - margin
    this.w = Math.ceil((x + size) / step) + margin + 1 - this.i0
    this.count = this.w * (Math.ceil((z + size) / step) + margin + 1 - this.j0)
    this.v = new Float64Array(this.count)
  }
  x(k: number) {
    return (this.i0 + (k % this.w)) * this.step
  }
  z(k: number) {
    return (this.j0 + Math.floor(k / this.w)) * this.step
  }
  linear(a: Float64Array, x: number, z: number): number {
    const fx = x / this.step - this.i0
    const fz = z / this.step - this.j0
    const i = Math.floor(fx)
    const j = Math.floor(fz)
    const k = j * this.w + i
    return lerp(lerp(a[k], a[k + 1], fx - i), lerp(a[k + this.w], a[k + this.w + 1], fx - i), fz - j)
  }
  /** Smooth value and slope. */
  cubic(x: number, z: number) {
    const { v, w, g } = this
    const fx = x / this.step - this.i0
    const fz = z / this.step - this.j0
    const i = Math.floor(fx)
    const j = Math.floor(fz)
    const t = fx - i
    const u = fz - j
    const k = (j - 1) * w + i - 1
    const a0 = t * (-0.5 + t * (1 - 0.5 * t))
    const a1 = 1 + t * t * (-2.5 + 1.5 * t)
    const a2 = t * (0.5 + t * (2 - 1.5 * t))
    const a3 = t * t * (-0.5 + 0.5 * t)
    const d0 = -0.5 + t * (2 - 1.5 * t)
    const d1 = t * (-5 + 4.5 * t)
    const d2 = 0.5 + t * (4 - 4.5 * t)
    const d3 = t * (-1 + 1.5 * t)
    const b0 = u * (-0.5 + u * (1 - 0.5 * u))
    const b1 = 1 + u * u * (-2.5 + 1.5 * u)
    const b2 = u * (0.5 + u * (2 - 1.5 * u))
    const b3 = u * u * (-0.5 + 0.5 * u)
    const e0 = -0.5 + u * (2 - 1.5 * u)
    const e1 = u * (-5 + 4.5 * u)
    const e2 = 0.5 + u * (4 - 4.5 * u)
    const e3 = u * (-1 + 1.5 * u)
    const r0 = v[k] * a0 + v[k + 1] * a1 + v[k + 2] * a2 + v[k + 3] * a3
    const k1 = k + w
    const r1 = v[k1] * a0 + v[k1 + 1] * a1 + v[k1 + 2] * a2 + v[k1 + 3] * a3
    const k2 = k1 + w
    const r2 = v[k2] * a0 + v[k2 + 1] * a1 + v[k2 + 2] * a2 + v[k2 + 3] * a3
    const k3 = k2 + w
    const r3 = v[k3] * a0 + v[k3 + 1] * a1 + v[k3 + 2] * a2 + v[k3 + 3] * a3
    g.v = r0 * b0 + r1 * b1 + r2 * b2 + r3 * b3
    g.z = (r0 * e0 + r1 * e1 + r2 * e2 + r3 * e3) / this.step
    g.x =
      ((v[k] * d0 + v[k + 1] * d1 + v[k + 2] * d2 + v[k + 3] * d3) * b0 +
        (v[k1] * d0 + v[k1 + 1] * d1 + v[k1 + 2] * d2 + v[k1 + 3] * d3) * b1 +
        (v[k2] * d0 + v[k2 + 1] * d1 + v[k2 + 2] * d2 + v[k2 + 3] * d3) * b2 +
        (v[k3] * d0 + v[k3 + 1] * d1 + v[k3 + 2] * d2 + v[k3 + 3] * d3) * b3) /
      this.step
    return g
  }
}

const TABLE = 1024
const MASK = TABLE - 1
const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6

/** Simplex noise from shuffled tables: several times faster than hashing, which matters at millions of samples. */
class TableNoise {
  private readonly perm = new Uint16Array(TABLE * 2)
  private readonly gx = new Float64Array(TABLE)
  private readonly gz = new Float64Array(TABLE)
  private readonly r = new Float64Array(TABLE)
  constructor(seed: number) {
    const rng = new Rng(seed)
    const order = rng.shuffle(Array.from({ length: TABLE }, (_, i) => i))
    for (let i = 0; i < TABLE * 2; i++) this.perm[i] = order[i & MASK]
    for (let i = 0; i < TABLE; i++) {
      const a = rng.float() * Math.PI * 2
      this.gx[i] = Math.cos(a)
      this.gz[i] = Math.sin(a)
      this.r[i] = rng.float()
    }
  }

  /** About -1..1. `layer` picks an unrelated pattern. */
  at(x: number, y: number, layer: number): number {
    x += layer * 37.17
    y -= layer * 71.31
    const s = (x + y) * F2
    const i = Math.floor(x + s)
    const j = Math.floor(y + s)
    const t = (i + j) * G2
    const x0 = x - i + t
    const y0 = y - j + t
    const i1 = x0 > y0 ? 1 : 0
    const x1 = x0 - i1 + G2
    const y1 = y0 - 1 + i1 + G2
    const x2 = x0 - 1 + 2 * G2
    const y2 = y0 - 1 + 2 * G2
    const { perm, gx, gz } = this
    const ii = i & MASK
    const jj = j & MASK
    let v = 0
    let a = 0.5 - x0 * x0 - y0 * y0
    if (a > 0) {
      const g = perm[ii + perm[jj]]
      a *= a
      v += a * a * (gx[g] * x0 + gz[g] * y0)
    }
    let b = 0.5 - x1 * x1 - y1 * y1
    if (b > 0) {
      const g = perm[((ii + i1) & MASK) + perm[(jj + 1 - i1) & MASK]]
      b *= b
      v += b * b * (gx[g] * x1 + gz[g] * y1)
    }
    let c = 0.5 - x2 * x2 - y2 * y2
    if (c > 0) {
      const g = perm[((ii + 1) & MASK) + perm[(jj + 1) & MASK]]
      c *= c
      v += c * c * (gx[g] * x2 + gz[g] * y2)
    }
    return v * 99.2
  }

  fbm(x: number, y: number, layer: number, octaves: number, gain: number): number {
    let sum = 0
    let amp = 1
    let norm = 0
    for (let o = 0; o < octaves; o++) {
      sum += amp * this.at(x, y, layer + o)
      norm += amp
      amp *= gain
      x *= 2
      y *= 2
    }
    return sum / norm
  }

  /** Sharp-crested noise, 0..1. */
  ridged(x: number, y: number, layer: number, octaves: number, gain: number): number {
    let sum = 0
    let amp = 1
    let norm = 0
    let prev = 1
    for (let o = 0; o < octaves; o++) {
      const n = 1 - Math.abs(this.at(x, y, layer + o))
      const r = n * n * prev
      sum += amp * r
      norm += amp
      prev = Math.min(1, r * 1.4)
      amp *= gain
      x *= 2
      y *= 2
    }
    return sum / norm
  }

  /** A cell's place in the table, for `pick`. */
  cell(i: number, j: number, layer: number): number {
    return this.perm[((i + layer) & MASK) + this.perm[j & MASK]]
  }

  /** A number from 0 to 1 that belongs to a cell. */
  pick(cell: number, which: number): number {
    return this.r[(cell + which) & MASK]
  }
}

/** Inverse of the normal distribution, close enough for choosing thresholds. */
function quantile(p: number): number {
  const q = clamp(p, 0.001, 0.999)
  const t = Math.sqrt(-2 * Math.log(q < 0.5 ? q : 1 - q))
  const v = t - (2.30753 + 0.27061 * t) / (1 + 0.99229 * t + 0.04481 * t * t)
  return q < 0.5 ? -v : v
}

/** Leave out octaves finer than the samples can show, so distant tiles don't shimmer. */
const octavesFor = (wave: number, step: number, most: number) => clamp(Math.floor(Math.log2(wave / (step * 2.5))) + 1, 1, most)

function terrace(h: number, step: number, sharpness: number): number {
  const t = h / step
  const i = Math.floor(t)
  const f = t - i
  // Nearly level treads, then a steep riser.
  return (i + f * 0.16 + 0.84 * saturate(0.5 + (f - 0.72) * lerp(1, 14, sharpness))) * step
}
