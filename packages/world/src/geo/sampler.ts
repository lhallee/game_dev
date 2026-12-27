import { clamp, hashInt, lerp, saturate, simplex2, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandTile } from '../source.ts'
import type { GroundKind } from '../types.ts'
import type { CleanElevation } from './clean.ts'
import type { EarthFrame } from './geodesy.ts'
import { type GroundTile, LEVEL_BASE } from './ground.ts'
import type { Lines } from './lines.ts'
import { mercU, mercV, pixelSize, TILE, zoomFor } from './mercator.ts'
import { bicubic, erode } from './raster.ts'
import { finestZoom, surveyMeters } from './regions.ts'

export interface SamplerParts {
  frame: EarthFrame
  elevation: CleanElevation
  /** Zoom levels that `ground` can answer, finest first. */
  zooms: number[]
  /** How small a pixel of ground may be, in samples. Small values look sharper farther out, which is cheap when the ground was baked ahead of time. */
  sharp: number
  /** Zoom levels of heights that are available, finest first, or null for all of them. */
  heights: number[] | null
  ground(z: number, x: number, y: number): Promise<GroundTile>
  /** The era's sea level around the middle of a ground tile, compared with today's. */
  sea(z: number, x: number, y: number): number
  /** Streams that may cross a square of the world. */
  streams(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Lines[]>
  roads(minX: number, minZ: number, maxX: number, maxZ: number): Promise<Lines[]>
  seed: number
  /** Strength of invented detail below what surveys can see. 1 looks natural, 0 leaves only the survey. */
  detail: number
}

const K = Object.fromEntries(GROUND_KINDS.map((k, i) => [k, i])) as Record<GroundKind, number>

/** How uneven each kind of ground is, compared with an ordinary forest floor. */
const ROUGH: Record<GroundKind, number> = {
  grass: 0.55,
  meadow: 0.4,
  forest: 0.9,
  needles: 1,
  moss: 0.9,
  dirt: 0.3,
  mud: 0.12,
  sand: 0.3,
  pebbles: 0.4,
  rock: 1.5,
  scree: 1.2,
  snow: 0.5,
  ice: 0.35,
  marsh: 0.12,
  reed: 0.1,
  crops: 0.12,
  road: 0,
  cobble: 0.06,
  tundra: 0.9,
  desert: 0.5,
  ash: 0.6,
}
const roughOf = Float32Array.from(GROUND_KINDS, (k) => ROUGH[k])
const isSoft = Uint8Array.from(GROUND_KINDS, (k) => (k === 'mud' || k === 'marsh' || k === 'grass' ? 1 : 0))
/**
 * The zoom to read heights at: the baked one closest to what is wanted. Where
 * only far finer heights are baked, a wide square would need hundreds of tiles
 * of them, so it reads the wanted zoom instead. This may depend on nothing but
 * the spacing, or neighboring squares wouldn't meet.
 */
export function surveyZoom(wanted: number, baked: number[] | null): number {
  const zoom = baked?.findLast((z) => z >= wanted) ?? baked?.[0] ?? wanted
  return zoom - wanted > 2 ? wanted : zoom
}

/** Ground that steepness turns into scree and bare rock. */
const breaks = Uint8Array.from(GROUND_KINDS, (k) => (['crops', 'road', 'cobble', 'ice', 'rock', 'scree', 'ash'].includes(k) ? 0 : 1))

/** Streams narrower than this many samples are left out, and the rest are drawn at least twice as wide, so they stay unbroken. */
const THIN = 1.2

/**
 * Builds one square of land: survey heights read smoothly, shorelines with
 * proper beaches and beds, streams, roads, and invented detail that suits the
 * slope and the kind of ground. Everything is a function of world position, so
 * squares fit together exactly wherever they meet.
 */
export async function sampleLand(
  p: SamplerParts,
  x: number,
  z: number,
  size: number,
  cells: number,
  signal?: AbortSignal,
): Promise<LandTile> {
  const step = size / cells
  // One extra sample all around gives slopes at the edges.
  const count = cells + 3
  const grid = { x: x - step, z: z - step, step, count }
  const home = p.frame.origin.lat
  const map = new Lattice(p.frame, grid.x, grid.z, (count - 1) * step, step)
  const middle = p.frame.toGeo(x + size / 2, z + size / 2)

  const wanted = clamp(zoomFor(step * 1.15, home), 5, finestZoom(middle.lat, middle.lon))
  const ez = surveyZoom(wanted, p.heights)
  const gz = p.zooms.find((q) => pixelSize(q, home) >= step * p.sharp) ?? p.zooms[p.zooms.length - 1]
  const [survey, ground, streams, roads] = await Promise.all([
    surveyWindow(p.elevation, ez, map),
    groundWindow(p, gz, map),
    step <= 40 ? p.streams(x, z, x + size, z + size) : [],
    step <= 20 ? p.roads(x, z, x + size, z + size) : [],
  ])
  // Leveled towers and filled pits have to be read exactly as sharply as they were measured, or their edges stay behind.
  const plain = ez > gz && ground.remade ? await surveyWindow(p.elevation, gz, map) : null
  signal?.throwIfAborted()

  const { h: eh, slope: es, w: ew, height: ehh } = survey
  const g = ground
  const gw = g.w
  const res = surveyMeters(middle.lat, middle.lon)
  const seed = p.seed
  const n2 = count * count
  const heights = new Float32Array(n2)
  const shore = new Float32Array(n2)
  const level = new Float32Array(n2)
  const bed = new Float32Array(n2)
  const tilt = new Float32Array(n2)
  const px = pixelSize(gz, middle.lat)
  const octaves = detailOctaves(res, step)
  const fine = smoothstep(9, 4, step)
  const at = { x: 0, y: 0 }

  /** Survey height with the era's changes, before shores and detail. */
  const surface = (u: number, v: number) => {
    const fx = u * g.world - g.x0 - 0.5
    const fy = v * g.world - g.y0 - 0.5
    const j = Math.floor(fy) * gw + Math.floor(fx)
    const k = plain ? smoothstep(0.6, 2, mix(g.change, j, gw, fx % 1, fy % 1)) : 0
    const y =
      k < 1
        ? bicubic(eh, ew, ehh, u * survey.world - survey.x0 - 0.5, v * survey.world - survey.y0 - 0.5) + mix(g.delta, j, gw, fx % 1, fy % 1)
        : 0
    return plain && k > 0
      ? lerp(
          y,
          bicubic(plain.h, plain.w, plain.height, fx + g.x0 - plain.x0, fy + g.y0 - plain.y0) + bicubic(g.delta, gw, g.height, fx, fy),
          k,
        )
      : y
  }

  for (let j = 0, i = 0; j < count; j++)
    for (let c = 0; c < count; c++, i++) {
      const wx = grid.x + c * step
      const wz = grid.z + j * step
      map.at(wx, wz, at)
      const ex = at.x * survey.world - survey.x0 - 0.5
      const ey = at.y * survey.world - survey.y0 - 0.5
      const fx = at.x * g.world - g.x0 - 0.5
      const fy = at.y * g.world - g.y0 - 0.5
      const ix = Math.floor(fx)
      const iy = Math.floor(fy)
      const q = iy * gw + ix
      const u = fx - ix
      const v = fy - iy
      const s = mix(g.bed, q, gw, u, v)
      let d = bicubic(g.shore, gw, g.height, fx, fy)
      if (fine > 0 && d < 70 && d > -70) {
        const wiggle =
          simplex2(wx / 47, wz / 47, seed + 1) * 2.4 +
          simplex2(wx / 14, wz / 14, seed + 2) * 1.1 +
          simplex2(wx / 4.3, wz / 4.3, seed + 3) * 0.35
        d += wiggle * fine * (1 + s)
      }
      const near = Math.round(fy) * gw + Math.round(fx)
      const l =
        Math.max(g.level[q], g.level[q + 1], g.level[q + gw], g.level[q + gw + 1]) -
          Math.min(g.level[q], g.level[q + 1], g.level[q + gw], g.level[q + gw + 1]) <
        1
          ? mix(g.level, q, gw, u, v)
          : g.level[near]
      shore[i] = d
      level[i] = l
      bed[i] = s
      const edge = g.edge[near]
      // Rivers and lakes drop off quickly; sea beaches slope on out.
      const inland = smoothstep(0.1, 0.7, Math.abs(l))
      if (d <= 0) {
        const far = -d
        const dip = lerp(s, Math.max(s, 0.09), inland)
        const deepest = lerp(5 + 170 * s, 1.4 + 130 * s, inland)
        const depth = (dip * far) / (1 + (dip * far) / deepest) + 0.3 * (1 - Math.exp(-far / 1.4))
        const bars = step < 12 ? simplex2(wx / 19, wz / 19, seed + 4) * Math.min(0.22 * depth, 0.6) : 0
        heights[i] = l - depth + bars
        continue
      }
      const raw = surface(at.x, at.y)
      // The slope of a leveled tower says nothing about the hill it stood on.
      const slope = plain && mix(g.change, q, gw, u, v) > 1.2 ? 0.05 : mixAt(es, ew, ehh, ex, ey)
      const steep = smoothstep(0.38, 1.05, slope)
      tilt[i] = slope
      const rough = mix(g.rough, q, gw, u, v) * p.detail
      let y = raw
      if (d < 200) {
        // Land beside water always stands clear of it, however wrong the survey is.
        const lip = edge === K.rock ? 0.5 : edge === K.pebbles ? 0.12 : isSoft[edge] ? 0.3 : 0.04
        const beach = l + 0.05 + lip * (1 - Math.exp(-d / 0.8)) + Math.min(d * s, 3)
        const reach = Math.max(clamp(10 / (s * 8 + 0.3), 7, 34), step * 1.6)
        const clear = l + 0.14 + Math.min(0.5, d * 0.012) - Math.max(0, d - 120) * 0.05
        // Ground far below the water isn't a mistake. It's the foot of the slope the water sits on.
        const lifted = raw < clear ? lerp(clear, raw, smoothstep(1.5, 5, clear - raw)) : raw
        y = lerp(beach, lifted, smoothstep(0, reach, d))
      }
      if (rough > 0) {
        const calm = smoothstep(0.5, 16, d)
        let n = 0
        for (const o of octaves) {
          let a = simplex2(wx / o.length, wz / o.length, seed + o.seed)
          // Rock breaks into sharp ridges where soil rolls.
          if (steep > 0) a = lerp(a, 0.9 - 2 * Math.abs(a), steep * 0.65)
          n += a * o.amount
        }
        y += n * rough * calm * (1 + 5 * steep)
        if (steep > 0.05 && step < 6) {
          // Ledges, where layers of rock weather at different speeds.
          const tall = 5.5 + 2.5 * simplex2(wx / 310, wz / 310, seed + 8)
          const k = y / tall + 0.8 * simplex2(wx / 90, wz / 90, seed + 9)
          const f = k - Math.floor(k)
          y += (smoothstep(0.12, 0.62, f) - f) * tall * 0.5 * steep * calm * Math.min(1, rough) * smoothstep(6, 3, step)
        }
        if (d < 60 && y > l - 1.5) y = Math.max(y, l + 0.05 + Math.min(0.25, d * 0.02))
      }
      heights[i] = y
    }

  // --- streams ---
  /** Distance past the edge of the channel. Below zero is in it. */
  const channel = new Float32Array(n2).fill(1e6)
  const carved = new Float32Array(n2)
  if (streams.length > 0) {
    const across = new Float32Array(n2)
    const wide = (w: number) => Math.max(w, 2.4 * step)
    for (const s of streams)
      s.near(
        grid,
        THIN * step,
        (w) => wide(w) / 2 + bankReach(w),
        (i, k, t, distance, w) => {
          const past = distance - wide(w) / 2
          if (past >= channel[i]) return
          channel[i] = past
          across[i] = w
          carved[i] = lerp(s.level[k], s.level[k + 1], t)
        },
      )
    for (let i = 0; i < n2; i++) {
      const past = channel[i]
      if (past > 1e5 || shore[i] <= 0) continue
      const w = across[i]
      // Settle onto the river or lake it runs into.
      const gap = carved[i] - level[i]
      const l = Math.abs(gap) < 5 ? level[i] + gap * smoothstep(0, 45, shore[i]) : carved[i]
      carved[i] = l
      if (past <= 0) {
        const half = wide(w) / 2
        const deep = 0.14 + 0.11 * w ** 0.8
        heights[i] = Math.min(l - 0.06, l - deep * (1 - ((past + half) / half) ** 2) ** 0.7)
      } else {
        const bank = l + 0.1 + past * 0.16
        const y = heights[i]
        // A deep valley needs longer banks to climb out of the bed.
        heights[i] = lerp(bank, y, smoothstep(0, clamp(0.9 * Math.abs(y - l), 1.2 + 0.7 * w, bankReach(w)), past))
      }
    }
  }

  // --- roads ---
  const paved = new Uint8Array(n2)
  if (roads.length > 0) {
    const from = new Float32Array(n2).fill(1e6)
    const lay = new Float32Array(n2)
    for (const r of roads)
      r.near(
        grid,
        0.5 * step,
        (w) => w / 2 + 5,
        (i, k, t, distance, w) => {
          const past = distance - Math.max(w, step) / 2
          if (past >= from[i]) return
          from[i] = past
          map.at(lerp(r.x[k], r.x[k + 1], t), lerp(r.z[k], r.z[k + 1], t), at)
          lay[i] = surface(at.x, at.y)
          paved[i] = past < 0 ? r.kind[k] + 1 : 0
        },
      )
    for (let i = 0; i < n2; i++) {
      if (from[i] > 1e5) continue
      if (shore[i] < 14 || channel[i] < 1) paved[i] = shore[i] > 0 && channel[i] > 0 ? paved[i] : 0
      else heights[i] = lerp(lay[i] - 0.05, heights[i], smoothstep(-0.2, 4.5, from[i]))
    }
  }

  // --- what the ground is, and what grows on it ---
  const n = cells + 1
  const out: LandTile = {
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
  const jitter = smoothstep(px * 0.8, px * 0.3, step)
  // Coarse grids round cliffs off, so expect less of them.
  const cliff = lerp(0.98, 0.72, smoothstep(6, 60, step))
  for (let j = 0, o = 0; j < n; j++)
    for (let c = 0; c < n; c++, o++) {
      const i = (j + 1) * count + c + 1
      const wx = x + c * step
      const wz = z + j * step
      const y = heights[i]
      const d = shore[i]
      out.heights[o] = y
      const run = channel[i]
      const inStream = run <= 0 && d > 0
      out.water[o] = inStream ? carved[i] : d <= 0 && y < level[i] ? level[i] : DRY
      map.at(wx, wz, at)
      let fx = at.x * g.world - g.x0 - 0.5
      let fy = at.y * g.world - g.y0 - 0.5
      const q = Math.floor(fy) * gw + Math.floor(fx)
      const [u, v] = [fx % 1, fy % 1]
      let trees = mix(g.trees, q, gw, u, v)
      let moist = mix(g.wet, q, gw, u, v)
      const grain = step < 12 ? simplex2(wx / 9.7, wz / 9.7, seed + 21) : 0
      const patch = step < 60 ? simplex2(wx / 61, wz / 61, seed + 22) : 0
      if (jitter > 0) {
        // Blur the squares of the map into natural edges.
        fx += (patch * 0.5 + grain * 0.28) * jitter
        fy += (simplex2(wx / 61 + 40, wz / 61, seed + 23) * 0.5 + simplex2(wx / 9.7 + 40, wz / 9.7, seed + 24) * 0.28) * jitter
      }
      const cell = clamp(Math.round(fy), 0, g.height - 1) * gw + clamp(Math.round(fx), 0, gw - 1)
      let kind = g.kind[cell]
      const edge = g.edge[cell]
      const inland = Math.abs(level[i]) > 0.4
      const s = bed[i]
      // Mostly the slope of the hillside, so that every bump and ledge doesn't get its own kind of ground.
      const slope =
        0.75 * tilt[i] + (0.25 * Math.hypot(heights[i + 1] - heights[i - 1], heights[i + count] - heights[i - count])) / (2 * step)
      const band = (inland ? clamp(0.35 / Math.max(s, 0.05), 0.8, 5) : clamp(1.25 / s, 1.5, 38)) * (1 + 0.35 * patch + 0.2 * grain)
      const cold = kind === K.snow || kind === K.ice
      if (d <= 0) {
        kind = edge
        trees = 0
      } else if (d < band && !(cold && d > 1.5) && kind !== K.marsh && kind !== K.reed && step < 40) {
        kind = edge
        trees *= smoothstep(band * 0.7, band, d)
      }
      if (run < 1.2 + 0.8 * grain) {
        const stony = slope > 0.12 || survey.steepest > 0.35
        if (inStream || !cold)
          kind = stony
            ? K.pebbles
            : inStream
              ? K.mud
              : kind === K.forest || kind === K.needles || kind === K.grass || kind === K.meadow
                ? K.grass
                : kind
        trees = 0
      }
      if (run < 40) moist = Math.max(moist, 0.95 * Math.exp(-Math.max(0, run) / 11))
      if (breaks[kind] && slope > cliff * 0.62) {
        const bare = cliff + 0.16 * patch + 0.1 * grain
        if (slope > (cold ? bare * 1.25 : bare))
          kind = edge === K.sand && d < 260 && y < level[i] + 70 ? (patch > 0 ? K.sand : K.dirt) : K.rock
        else if (!cold && slope > bare * 0.8 && trees < 0.35 && kind !== K.desert && kind !== K.sand) kind = K.scree
        trees *= smoothstep(bare * 1.25, bare * 0.8, slope)
      }
      if (paved[i] && d > 0 && !inStream) {
        kind = paved[i] - 1
        trees = 0
      }
      out.kinds[o] = kind
      out.trees[o] = Math.round(saturate(trees) * 255)
      out.moisture[o] = Math.round(saturate(moist) * 255)
    }
  return out
}

/** How far a stream's banks may reach beyond its channel. */
const bankReach = (w: number) => 7 + 0.8 * w

/** Noise layers from just below the survey's resolution down to what this grid can show. */
function detailOctaves(res: number, step: number) {
  const out: { length: number; amount: number; seed: number }[] = []
  for (let k = 0, length = res * 2.8; length > 0.8; k++, length /= 2.13) {
    const shown = smoothstep(2.2, 4.4, length / step)
    // Bigger bumps are taller, though not quite in proportion.
    if (shown > 0) out.push({ length: length * 0.75, amount: shown * 0.016 * length ** 0.92, seed: 60 + k * 7 })
  }
  return out
}

const mix = (g: Float32Array, j: number, w: number, u: number, v: number) =>
  (g[j] * (1 - u) + g[j + 1] * u) * (1 - v) + (g[j + w] * (1 - u) + g[j + w + 1] * u) * v

function mixAt(g: Float32Array, w: number, h: number, x: number, y: number) {
  const cx = clamp(x, 0, w - 1.001)
  const cy = clamp(y, 0, h - 1.001)
  const [ix, iy] = [Math.floor(cx), Math.floor(cy)]
  return mix(g, iy * w + ix, w, cx - ix, cy - iy)
}

/**
 * Where world positions fall on the map. The exact projection is slow, so it is
 * worked out on a lattice and blended. The lattice is fixed to the world, which
 * makes neighboring squares agree to the last bit.
 */
class Lattice {
  readonly minU: number
  readonly maxU: number
  readonly minV: number
  readonly maxV: number
  private readonly cell: number
  private readonly x0: number
  private readonly z0: number
  private readonly w: number
  private readonly u: Float64Array
  private readonly v: Float64Array

  constructor(frame: EarthFrame, x: number, z: number, size: number, step: number) {
    this.cell = 2 ** Math.round(Math.log2(step * 16))
    this.x0 = Math.floor(x / this.cell)
    this.z0 = Math.floor(z / this.cell)
    this.w = Math.ceil((x + size) / this.cell) - this.x0 + 2
    const rows = Math.ceil((z + size) / this.cell) - this.z0 + 2
    this.u = new Float64Array(this.w * rows)
    this.v = new Float64Array(this.w * rows)
    let first = Number.NaN
    const box = [Infinity, -Infinity, Infinity, -Infinity]
    for (let j = 0, i = 0; j < rows; j++)
      for (let c = 0; c < this.w; c++, i++) {
        const at = frame.toGeo((this.x0 + c) * this.cell, (this.z0 + j) * this.cell)
        let u = mercU(at.lon)
        // Keep going past the date line instead of jumping around the world.
        if (Number.isNaN(first)) first = u
        u -= Math.round(u - first)
        const v = mercV(at.lat)
        this.u[i] = u
        this.v[i] = v
        box[0] = Math.min(box[0], u)
        box[1] = Math.max(box[1], u)
        box[2] = Math.min(box[2], v)
        box[3] = Math.max(box[3], v)
      }
    // The lattice reaches past the square; only ask for map around the square itself.
    const out = { x: 0, y: 0 }
    const tight = [Infinity, -Infinity, Infinity, -Infinity]
    for (let k = 0; k <= 8; k++)
      for (const [a, b] of [
        [k / 8, 0],
        [k / 8, 1],
        [0, k / 8],
        [1, k / 8],
      ]) {
        this.at(x + a * size, z + b * size, out)
        tight[0] = Math.min(tight[0], out.x)
        tight[1] = Math.max(tight[1], out.x)
        tight[2] = Math.min(tight[2], out.y)
        tight[3] = Math.max(tight[3], out.y)
      }
    ;[this.minU, this.maxU, this.minV, this.maxV] = tight
  }

  at(x: number, z: number, out: { x: number; y: number }) {
    const fx = x / this.cell - this.x0
    const fz = z / this.cell - this.z0
    const c = Math.floor(fx)
    const j = Math.floor(fz)
    const i = j * this.w + c
    const a = fx - c
    const b = fz - j
    out.x = (this.u[i] * (1 - a) + this.u[i + 1] * a) * (1 - b) + (this.u[i + this.w] * (1 - a) + this.u[i + this.w + 1] * a) * b
    out.y = (this.v[i] * (1 - a) + this.v[i + 1] * a) * (1 - b) + (this.v[i + this.w] * (1 - a) + this.v[i + this.w + 1] * a) * b
  }
}

/** The rectangle of map pixels a square of world needs, with a margin for smooth reading. */
function pixelsFor(map: Lattice, z: number, margin: number) {
  const world = TILE * 2 ** z
  const x0 = Math.floor(map.minU * world) - margin
  const y0 = Math.floor(map.minV * world) - margin
  return { world, x0, y0, w: Math.ceil(map.maxU * world) + margin - x0, height: Math.ceil(map.maxV * world) + margin - y0 }
}

async function surveyWindow(elevation: CleanElevation, z: number, map: Lattice) {
  const p = pixelsFor(map, z, 4)
  const { w, height } = p
  const h = await elevation.window(z, p.x0, p.y0, w, height)
  const slope = new Float32Array(h.length)
  const lat = Math.atan(Math.sinh((0.5 - (map.minV + map.maxV) / 2) * 2 * Math.PI)) * (180 / Math.PI)
  const inv = 1 / (2 * pixelSize(z, lat))
  let steepest = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const gx = h[y * w + Math.min(w - 1, x + 1)] - h[y * w + Math.max(0, x - 1)]
      const gy = h[Math.min(height - 1, y + 1) * w + x] - h[Math.max(0, y - 1) * w + x]
      slope[i] = Math.hypot(gx, gy) * inv
      steepest = Math.max(steepest, slope[i])
    }
  return { ...p, h, slope, steepest }
}

async function groundWindow(p: SamplerParts, z: number, map: Lattice) {
  const r = pixelsFor(map, z, 4)
  const count = r.w * r.height
  const g = {
    ...r,
    shore: new Float32Array(count),
    level: new Float32Array(count),
    delta: new Float32Array(count),
    /** How far the ground itself was moved, apart from the change of sea level. */
    change: new Float32Array(count),
    remade: false,
    trees: new Float32Array(count),
    wet: new Float32Array(count),
    bed: new Float32Array(count),
    rough: new Float32Array(count),
    kind: new Uint8Array(count),
    edge: new Uint8Array(count),
  }
  const jobs: Promise<void>[] = []
  for (let ty = Math.floor(r.y0 / TILE); ty * TILE < r.y0 + r.height; ty++)
    for (let tx = Math.floor(r.x0 / TILE); tx * TILE < r.x0 + r.w; tx++)
      jobs.push(
        p.ground(z, tx, ty).then((t) => {
          const sea = p.sea(z, tx, ty)
          for (let y = Math.max(r.y0, ty * TILE); y < Math.min(r.y0 + r.height, (ty + 1) * TILE); y++)
            for (
              let x = Math.max(r.x0, tx * TILE), i = (y - r.y0) * r.w + x - r.x0, j = (y - ty * TILE) * TILE + x - tx * TILE;
              x < Math.min(r.x0 + r.w, (tx + 1) * TILE);
              x++, i++, j++
            ) {
              g.shore[i] = t.shore[j] / 4
              g.level[i] = t.level[j] / 10 + LEVEL_BASE
              g.delta[i] = t.delta[j] / 10
              g.change[i] = Math.abs(g.delta[i] + sea)
              if (g.change[i] > 0.6) g.remade = true
              g.trees[i] = t.trees[j] / 255
              g.wet[i] = t.wet[j] / 255
              g.bed[i] = (t.bed[j] / 255) ** 2
              g.kind[i] = t.kind[j]
              g.rough[i] = roughOf[t.kind[j]]
              g.edge[i] = t.edge[j]
            }
        }),
      )
  await Promise.all(jobs)
  // A finer survey shows a tower's foot a little outside where the ground map saw it.
  if (g.remade)
    g.change = erode(
      g.change.map((v) => -v),
      r.w,
      r.height,
      2,
    ).map((v) => -v)
  return g
}

/** A seed from words, for callers that name their worlds. */
export const seedFrom = (year: number, seed: number) => hashInt(Math.round(year) * 7919 + seed) % 100_000
