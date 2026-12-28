import { clamp, hash01, hashInt, hashString, lerp, simplex2, smoothstep } from '@gf/core'
import { speciesOf } from '@gf/procgen/flora/grow'
import { DRY, GROUND_KINDS, type LandFeature, type LandTile } from '../source.ts'
import type { GroundKind } from '../types.ts'
import type { Biome, BiomeLayer, BiomePlant } from './biomes.ts'

/** One plant, in world coordinates. */
export interface PlantSpot {
  species: string
  /** Which of its grown shapes, from 0. */
  shape: number
  x: number
  y: number
  z: number
  yaw: number
  scale: number
  /** Random number for color and motion, 0..1. */
  seed: number
  tiltX: number
  tiltZ: number
  /** Stays the same whenever this place is visited. */
  id: string
}

export interface Circle {
  x: number
  z: number
  radius: number
}

export interface PlantRules {
  seed?: number | string
  /** Return true where nothing may grow: buildings, camps, arenas. */
  keepOut?: (x: number, z: number, radius: number) => boolean
  /** Return false where this biome doesn't apply, to mix several in one area. */
  where?: (x: number, z: number) => boolean
  /** Trunks and rocks that smaller plants must keep off. */
  avoid?: readonly Circle[]
  /** Pick which layers to plant. */
  layers?: (l: BiomeLayer) => boolean
}

/** How well plants take to each kind of ground: tall ones, then low ones. */
const SOIL: Record<GroundKind, [number, number]> = {
  grass: [1, 1],
  meadow: [0.9, 1],
  forest: [1, 1],
  needles: [1, 1],
  moss: [1, 1],
  dirt: [0.8, 0.7],
  mud: [0.5, 0.6],
  sand: [0.7, 0.8],
  pebbles: [0.3, 0.35],
  rock: [0.12, 0.18],
  scree: [0.2, 0.25],
  snow: [0.7, 0.3],
  ice: [0, 0],
  marsh: [0.8, 1],
  reed: [0.5, 1],
  crops: [0, 0],
  road: [0, 0],
  cobble: [0, 0],
  tundra: [0.5, 1],
  desert: [1, 1],
  ash: [0.4, 0.3],
}

/**
 * The tile to ask a `LandSource` for in order to plant a square. `margin` is
 * extra land on every side, so that neighbors agree about plants near their
 * shared border: 16 m is enough for trees, 4 m for low plants. `step` is the
 * distance between samples and must divide both.
 */
export function plantRequest(
  x: number,
  z: number,
  size: number,
  step: number,
  margin = 16,
): [x: number, z: number, size: number, cells: number] {
  const whole = size + margin * 2
  return [x - margin, z - margin, whole, whole / step]
}

/** Land described by plain functions of world position. Everything but height has a sensible default. */
export interface TileRules {
  height(x: number, z: number): number
  /** Height of the water surface, or null where it's dry. */
  water?(x: number, z: number): number | null
  kind?(x: number, z: number): GroundKind
  /** Tree cover, 0..1. */
  trees?(x: number, z: number): number
  moisture?(x: number, z: number): number
}

/** Make a tile from functions, to plant a scene that has no land source behind it. */
export function tileFrom(x: number, z: number, size: number, cells: number, r: TileRules): LandTile {
  const n = cells + 1
  const t: LandTile = {
    x,
    z,
    size,
    cells,
    heights: new Float32Array(n * n),
    water: new Float32Array(n * n),
    kinds: new Uint8Array(n * n),
    trees: new Uint8Array(n * n),
    moisture: new Uint8Array(n * n),
  }
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const wx = x + (i * size) / cells
      const wz = z + (j * size) / cells
      t.heights[k] = r.height(wx, wz)
      t.water[k] = r.water?.(wx, wz) ?? DRY
      t.kinds[k] = GROUND_KINDS.indexOf(r.kind?.(wx, wz) ?? 'forest')
      t.trees[k] = clamp(r.trees?.(wx, wz) ?? 1, 0, 1) * 255
      t.moisture[k] = clamp(r.moisture?.(wx, wz) ?? 0.5, 0, 1) * 255
    }
  return t
}

/** Does any plant of this layer grow taller than a person can see over? Those load further out. */
export const isTall = (l: BiomeLayer) => l.plants.some((p) => speciesOf(p.species).height[1] * (p.scale?.[1] ?? 1) > 3)

/** Reads a tile at any point. */
class TileReader {
  private readonly t: LandTile
  private readonly step: number
  private readonly n: number
  constructor(t: LandTile) {
    this.t = t
    this.step = t.size / t.cells
    this.n = t.cells + 1
  }
  private grid(a: ArrayLike<number>, x: number, z: number): number {
    const { t, step, n } = this
    const fx = clamp((x - t.x) / step, 0, t.cells - 1e-6)
    const fz = clamp((z - t.z) / step, 0, t.cells - 1e-6)
    const i = Math.floor(fx)
    const j = Math.floor(fz)
    const k = j * n + i
    return lerp(lerp(a[k], a[k + 1], fx - i), lerp(a[k + n], a[k + n + 1], fx - i), fz - j)
  }
  private nearest(x: number, z: number): number {
    const { t, step, n } = this
    return clamp(Math.round((z - t.z) / step), 0, t.cells) * n + clamp(Math.round((x - t.x) / step), 0, t.cells)
  }
  height = (x: number, z: number) => this.grid(this.t.heights, x, z)
  trees = (x: number, z: number) => this.grid(this.t.trees, x, z) / 255
  moisture = (x: number, z: number) => this.grid(this.t.moisture, x, z) / 255
  kind = (x: number, z: number): GroundKind => GROUND_KINDS[this.t.kinds[this.nearest(x, z)]] ?? 'grass'
  /** Meters above the nearest water surface, or a large number where it's dry. */
  aboveWater(x: number, z: number, h: number): number {
    const { t, n } = this
    const at = this.nearest(x, z)
    let level = DRY
    // Look one sample around, so shores know about the water beside them.
    for (const k of [at, at - 1, at + 1, at - n, at + n]) if (k >= 0 && k < t.water.length) level = Math.max(level, t.water[k])
    return level <= DRY / 2 ? 1e4 : h - level
  }
  gradient(x: number, z: number): [number, number] {
    const e = this.step * 0.5
    return [(this.height(x + e, z) - this.height(x - e, z)) / this.step, (this.height(x, z + e) - this.height(x, z - e)) / this.step]
  }
}

/** Turn a seed of either kind into a number. */
export const seedNumber = (seed: number | string | undefined) => (typeof seed === 'string' ? hashString(seed) : (seed ?? 1) >>> 0)

/** Noise with values spread evenly over 0..1. */
const even = (x: number, z: number, seed: number) => 1 / (1 + Math.exp(-4.4 * simplex2(x, z, seed)))

/** How much of the tree cover is left after the biome's natural clearings. 0 in the middle of one. */
export function clearing(b: Biome, x: number, z: number, seed: number): number {
  if (!b.clearings) return 1
  const { share, size } = b.clearings
  const n = even(x / size, z / size, seed ^ 0x51ab) * 0.8 + even((x / size) * 2.7, (z / size) * 2.7, seed ^ 0x77c1) * 0.2
  return smoothstep(share - 0.07, share + 0.07, n)
}

interface Candidate {
  i: number
  j: number
  x: number
  z: number
  plant: BiomePlant
  scale: number
  room: number
  priority: number
}

const inRange = (v: number, r: [number, number] | undefined, soft: number) =>
  r ? smoothstep(r[0] - soft, r[0] + soft * 0.5, v) * (1 - smoothstep(r[1] - soft * 0.5, r[1] + soft, v)) : 1

/**
 * Decide what grows in a square of land. The answer depends only on the seed,
 * the biome, and the land itself: the same place always grows the same trees,
 * in any order, from any side, on any machine.
 *
 * Every layer has a world-wide grid of places where something could stand.
 * Each place weighs its light, water, slope, and soil, picks a species, and
 * then gives way to any better-placed neighbor that is too close.
 */
export function plantArea(tile: LandTile, area: { x: number; z: number; size: number }, biome: Biome, rules: PlantRules = {}): PlantSpot[] {
  const land = new TileReader(tile)
  const seed = seedNumber(rules.seed)
  const out: PlantSpot[] = []
  const trunks = new Grid(4)
  for (const c of rules.avoid ?? []) trunks.add(c)
  biome.layers.forEach((layer) => {
    if (rules.layers && !rules.layers(layer)) return
    const tall = isTall(layer)
    const layerSeed = seed ^ hashString(layer.name)
    for (const s of plantLayer(land, tile, area, biome, layer, seed, tall, trunks, rules)) {
      const sp = speciesOf(s.plant.species)
      if (tall && sp.solid) trunks.add({ x: s.x, z: s.z, radius: sp.girth * sp.height[1] * s.scale * 2.2 + 0.25 })
      if (s.x < area.x || s.z < area.z || s.x >= area.x + area.size || s.z >= area.z + area.size) continue
      const r = (n: number) => hash01(s.i, s.j, n, layerSeed)
      const [gx, gz] = land.gradient(s.x, s.z)
      // Low plants follow the slope. Trees grow straight up, more or less.
      const follow = sp.form.kind === 'log' ? 1 : sp.height[1] > 3 ? 0.06 : 0.65
      const g = Math.hypot(gx, gz, 1)
      out.push({
        species: s.plant.species,
        shape: Math.floor(r(21) * shapesOf(s.plant)),
        x: s.x,
        y: land.height(s.x, s.z) - (tall ? 0.06 : 0.02) * s.scale,
        z: s.z,
        yaw: r(22) * Math.PI * 2,
        scale: s.scale,
        seed: r(23),
        tiltX: (-gx / g) * follow + (tall ? (r(24) - 0.5) * 0.07 : 0),
        tiltZ: (-gz / g) * follow + (tall ? (r(25) - 0.5) * 0.07 : 0),
        id: `${biome.name}/${layer.name}/${s.i}/${s.j}`,
      })
    }
  })
  return out
}

/** How many different shapes of a plant are grown. */
export const shapesOf = (p: BiomePlant) => p.shapes ?? (speciesOf(p.species).height[1] > 3 ? 3 : 2)

function plantLayer(
  land: TileReader,
  tile: LandTile,
  area: { x: number; z: number; size: number },
  biome: Biome,
  layer: BiomeLayer,
  seed: number,
  tall: boolean,
  trunks: Grid,
  rules: PlantRules,
): Candidate[] {
  const s = layer.spacing
  const layerSeed = (seed ^ hashString(layer.name)) >>> 0
  const kinds = layer.plants.map((p) => ({ p, sp: speciesOf(p.species), seed: (seed ^ hashString(p.species)) >>> 0 }))
  const shares = kinds.reduce((n, k) => n + k.p.share, 0)
  const widest = kinds.reduce((n, k) => Math.max(n, k.sp.room * (k.p.scale?.[1] ?? 1.15)), 0)
  // Neighbors just outside the area still count, so look that far beyond it.
  const pad = Math.min(area.x - tile.x - 0.01, widest * 1.15)
  const i0 = Math.floor((area.x - pad) / s)
  const i1 = Math.floor((area.x + area.size + pad) / s)
  const j0 = Math.floor((area.z - pad) / s)
  const j1 = Math.floor((area.z + area.size + pad) / s)
  const wide = i1 - i0 + 1
  const found: (Candidate | null)[] = new Array(wide * (j1 - j0 + 1)).fill(null)
  const weights = new Float64Array(kinds.length)
  const jitter = layer.rows ? 0.16 : 0.88

  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const roll = hash01(i, j, 1, layerSeed)
      if (roll >= layer.density) continue
      const x = (i + 0.5 + (hash01(i, j, 2, layerSeed) - 0.5) * jitter) * s
      const z = (j + 0.5 + (hash01(i, j, 3, layerSeed) - 0.5) * jitter) * s
      if (x < tile.x || z < tile.z || x > tile.x + tile.size || z > tile.z + tile.size) continue
      const ground = land.kind(x, z)
      const soil = layer.on ? (layer.on.includes(ground) ? 1 : 0) : SOIL[ground][tall ? 0 : 1]
      if (soil === 0 || (rules.where && !rules.where(x, z))) continue
      const cover = land.trees(x, z) * clearing(biome, x, z, seed)
      const rim = 4 * cover * (1 - cover)
      const light = lightFor(layer.light, cover, rim)
      if (roll >= layer.density * soil * light) continue

      const h = land.height(x, z)
      const above = land.aboveWater(x, z, h)
      const wet = land.moisture(x, z)
      const [gx, gz] = land.gradient(x, z)
      const slope = Math.hypot(gx, gz)
      let total = 0
      kinds.forEach(({ p, seed: own }, k) => {
        const shore = p.shore ?? NORMAL_SHORE
        let w = p.share
        if (above < shore[0] || above > shore[1] || slope > (p.slope ?? (tall ? 0.95 : 0.85))) w = 0
        if (w > 0) w *= inRange(wet, p.moisture, 0.1) * inRange(h, p.altitude, 40)
        if (w > 0 && p.edge) w *= p.edge > 0 ? lerp(1, Math.min(1.6, rim * 1.7), p.edge) : lerp(1, (1 - rim) * 1.3, -p.edge)
        if (w > 0 && p.patchy) w *= lerp(1, smoothstep(0.48, 0.8, even(x / (p.patch ?? 30), z / (p.patch ?? 30), own)) * 3.2, p.patchy)
        weights[k] = w
        total += w
      })
      if (total <= 0) continue
      if (roll >= layer.density * soil * light * clamp(total / (shares * 0.45), 0, 1)) continue

      let pick = hash01(i, j, 4, layerSeed) * total
      let k = 0
      while (k < kinds.length - 1 && pick >= weights[k]) pick -= weights[k++]
      const { p, sp } = kinds[k]
      const [lo, hi] = p.scale ?? (tall ? [0.72, 1.12] : [0.75, 1.2])
      // A few big ones, many ordinary ones.
      const size = lerp(lo, hi, (hash01(i, j, 5, layerSeed) + hash01(i, j, 6, layerSeed)) / 2)
      const room = sp.room * size
      if (rules.keepOut?.(x, z, tall ? Math.max(1, room * 0.6) : 0.3)) continue
      if (trunks.touches(x, z, tall ? room * 0.35 : Math.min(room, 0.4))) continue
      found[(j - j0) * wide + (i - i0)] = { i, j, x, z, plant: p, scale: size, room, priority: hashInt(i, j, 7, layerSeed) }
    }

  const reach = Math.ceil((widest * 1.05) / s) + 1
  const kept: Candidate[] = []
  for (let j = 0; j <= j1 - j0; j++)
    for (let i = 0; i < wide; i++) {
      const c = found[j * wide + i]
      if (!c) continue
      let loses = false
      for (let dj = -reach; dj <= reach && !loses; dj++)
        for (let di = -reach; di <= reach; di++) {
          if ((di === 0 && dj === 0) || i + di < 0 || i + di >= wide || j + dj < 0 || j + dj > j1 - j0) continue
          const o = found[(j + dj) * wide + i + di]
          if (!o || o.priority < c.priority || (o.priority === c.priority && (o.i < c.i || (o.i === c.i && o.j < c.j)))) continue
          const gap = (o.room + c.room) / 2
          if ((o.x - c.x) ** 2 + (o.z - c.z) ** 2 < gap * gap) {
            loses = true
            break
          }
        }
      if (!loses) kept.push(c)
    }
  return kept
}

/** Ordinary plants stand clear of the waterline. */
const NORMAL_SHORE: [number, number] = [0.12, Infinity]

function lightFor(l: BiomeLayer['light'], cover: number, rim: number): number {
  switch (l) {
    case 'cover':
      return smoothstep(0.04, 0.82, cover)
    case 'shade':
      return smoothstep(0.22, 0.6, cover)
    case 'open':
      return 1 - smoothstep(0.12, 0.55, cover)
    case 'edge':
      return Math.max(rim, 0.42 * smoothstep(0.2, 0.7, cover))
    case 'any':
      return 1
  }
}

/** Finds circles near a point. */
class Grid {
  private readonly cell: number
  private readonly bins = new Map<number, Circle[]>()
  private widest = 0
  constructor(cell: number) {
    this.cell = cell
  }
  private key = (i: number, j: number) => ((i & 0xffff) << 16) | (j & 0xffff)
  add(c: Circle) {
    const k = this.key(Math.floor(c.x / this.cell), Math.floor(c.z / this.cell))
    const b = this.bins.get(k)
    if (b) b.push(c)
    else this.bins.set(k, [c])
    this.widest = Math.max(this.widest, c.radius)
  }
  touches(x: number, z: number, radius: number): boolean {
    if (this.bins.size === 0) return false
    const r = Math.ceil((radius + this.widest) / this.cell)
    const ci = Math.floor(x / this.cell)
    const cj = Math.floor(z / this.cell)
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++)
        for (const c of this.bins.get(this.key(ci + i, cj + j)) ?? [])
          if ((c.x - x) ** 2 + (c.z - z) ** 2 < (c.radius + radius) ** 2) return true
    return false
  }
}

/** A `keepOut` rule for villages, roads, rivers, and walls. */
export function clearOfFeatures(
  features: readonly (Pick<LandFeature, 'kind' | 'points' | 'size'> & Partial<LandFeature>)[],
): (x: number, z: number, radius: number) => boolean {
  const list = features
    // In a town that's been laid out, plants grow between the houses. Its streets and buildings are listed on their own.
    .filter((f) => f.kind !== 'landmark' && f.kind !== 'field' && !(f.kind === 'settlement' && f.data?.planned))
    .map((f) => {
      const half = f.kind === 'settlement' ? f.size * 0.85 : f.size / 2 + 0.6
      const xs = f.points.map((p) => p.x)
      const zs = f.points.map((p) => p.z)
      return {
        f,
        half,
        minX: Math.min(...xs) - half,
        maxX: Math.max(...xs) + half,
        minZ: Math.min(...zs) - half,
        maxZ: Math.max(...zs) + half,
      }
    })
  return (x, z, radius) => {
    for (const { f, half, minX, maxX, minZ, maxZ } of list) {
      if (x < minX - radius || x > maxX + radius || z < minZ - radius || z > maxZ + radius) continue
      const r = half + radius
      const p = f.points
      if (p.length === 1 && (p[0].x - x) ** 2 + (p[0].z - z) ** 2 < r * r) return true
      for (let i = 0; i < p.length - 1; i++) {
        const ex = p[i + 1].x - p[i].x
        const ez = p[i + 1].z - p[i].z
        const t = clamp(((x - p[i].x) * ex + (z - p[i].z) * ez) / Math.max(1e-6, ex * ex + ez * ez), 0, 1)
        if ((p[i].x + ex * t - x) ** 2 + (p[i].z + ez * t - z) ** 2 < r * r) return true
      }
    }
    return false
  }
}
