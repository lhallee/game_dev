import { clamp, lerp, simplex2 } from '@gf/core'
import type { CleanElevation } from './clean.ts'
import type { Climate } from './climate.ts'
import { anomalyAt, type Era } from './era.ts'
import { eraWindow, type ReadGround } from './era-window.ts'
import { mercToGeo, pixelSize, TILE } from './mercator.ts'

/**
 * Streams and small rivers. Satellite maps only show rivers wider than about
 * 20 meters, so these are found by letting each year's rain run downhill over
 * the elevation data and seeing where it gathers.
 */
export interface StreamBlock {
  z: number
  /** Which square of `BLOCK` pixels, counted from the northwest of the map. */
  x: number
  y: number
  /** First point of each line, and one more entry for the end of the last. Lines run downstream. */
  starts: Uint32Array
  /** Pairs: how far east and south of the block's corner, as a share of its width. */
  at: Float32Array
  /** Meters across. */
  width: Float32Array
  /** Height of the water. */
  level: Float32Array
}

export interface StreamSources {
  elevation: CleanElevation
  climate: Climate
  era: Era
  ground: ReadGround
}

export const BLOCK = 512
const APRON = 128
const N = BLOCK + 2 * APRON
/** The wider look upstream uses pixels eight times as big. */
const COARSE = 3
const FAR = 160
const M = N / 2 ** COARSE + 2 * FAR
/** How far water may cut into what dams it: meters deep, and square meters of the cut seen from the side. */
const CUT_DEEP = 12
const CUT_AREA = 2500
/** Cubic meters per second. Less than this dries up between rains. */
const LEAST_FLOW = 0.0075

/** Meters across for a river carrying `flow` cubic meters per second on average. */
export const riverWidth = (flow: number) => 13.6 * flow ** 0.42

/** Millimeters a year that run off rather than evaporate (Turc's formula). */
export function runoff(rain: number, temperature: number): number {
  const most = Math.max(120, 300 + 25 * temperature + 0.05 * temperature ** 3)
  return Math.max(0, rain - rain / Math.sqrt(0.9 + (rain / most) ** 2))
}

export async function traceStreams(s: StreamSources, z: number, bx: number, by: number): Promise<StreamBlock> {
  const x0 = bx * BLOCK - APRON
  const y0 = by * BLOCK - APRON
  const world = TILE * 2 ** z
  const px = pixelSize(z, mercToGeo(0.5, (by * BLOCK + BLOCK / 2) / world).lat)
  const cx0 = x0 / 2 ** COARSE - FAR
  const cy0 = y0 / 2 ** COARSE - FAR
  const [h, far, old, rain] = await Promise.all([
    s.elevation.window(z, x0, y0, N, N),
    s.elevation.window(z - COARSE, cx0, cy0, M, M),
    eraWindow(s.ground, z, x0, y0, N, N),
    runoffAcross(s, (bx * BLOCK) / world, (by * BLOCK) / world, BLOCK / world),
  ])
  const sea = new Uint8Array(N * N)
  for (let i = 0; i < h.length; i++) {
    h[i] += old.delta[i]
    if (old.marsh[i] > 0.1) {
      // Creeks wind through marshes, which are too flat for any survey to show where.
      const x = ((x0 + (i % N)) * px) / 150
      const y = ((y0 + Math.floor(i / N)) * px) / 150
      h[i] += old.marsh[i] * (0.5 * simplex2(x, y, 821) + 0.3 * simplex2(x * 2.6, y * 2.6, 822))
    }
    if (old.shore[i] < -25) {
      h[i] = Math.min(h[i], old.level[i])
      if (old.level[i] < 0.7) sea[i] = 1
    } else if (h[i] < 0.4 && old.shore[i] < 60 && old.level[i] < 0.7) sea[i] = 1
  }

  // --- how much arrives from beyond the edges ---
  const wide = drainage(
    far,
    M,
    Uint8Array.from(far, (v) => (v < 0.3 ? 1 : 0)),
  )
  const upstream = gather(wide, new Float32Array(M * M).fill(((px * 2 ** COARSE) / 1000) ** 2))
  const land = drainage(h, N, sea)
  const area = new Float32Array(N * N).fill((px / 1000) ** 2)
  const k = 2 ** COARSE
  const inside = (x: number, y: number) => x >= FAR && y >= FAR && x < M - FAR && y < M - FAR
  for (let y = FAR - 1; y <= M - FAR; y++)
    for (let x = FAR - 1; x <= M - FAR; x++) {
      const i = y * M + x
      const to = wide.to[i]
      if (inside(x, y) || to < 0) continue
      const [tx, ty] = [to % M, Math.floor(to / M)]
      if (!inside(tx, ty)) continue
      // It comes in at the lowest point of that stretch of the edge.
      let best = -1
      for (let dy = 0; dy < k; dy++)
        for (let dx = 0; dx < k; dx++) {
          const fx = (tx - FAR) * k + dx
          const fy = (ty - FAR) * k + dy
          if (fx > 0 && fy > 0 && fx < N - 1 && fy < N - 1) continue
          const j = fy * N + fx
          if (best < 0 || h[j] < h[best]) best = j
        }
      if (best >= 0) area[best] += upstream[i]
    }
  const total = gather(land, area)

  // --- which cells carry a stream ---
  const flowAt = (i: number) => (total[i] * rain(((i % N) - APRON) / BLOCK, (Math.floor(i / N) - APRON) / BLOCK)) / 31_536
  const wet = new Uint8Array(N * N)
  const flow = new Float32Array(N * N)
  for (let i = 0; i < wet.length; i++) {
    flow[i] = flowAt(i)
    if (flow[i] >= LEAST_FLOW && !sea[i]) wet[i] = 1
  }
  /** The biggest stream flowing into each cell. */
  const from = new Int32Array(N * N).fill(-1)
  for (let q = N * N - 1; q >= 0; q--) {
    const i = land.order[q]
    const to = land.to[i]
    if (wet[i] && to >= 0 && (from[to] < 0 || total[i] > total[from[to]])) from[to] = i
  }

  // --- smooth the zigzag of the grid, and the bumps in the survey ---
  const bed = streamBed(h, land, px)
  const cells: number[] = []
  for (let q = N * N - 1; q >= 0; q--) if (wet[land.order[q]]) cells.push(land.order[q])
  let gx = new Float32Array(N * N)
  let gy = new Float32Array(N * N)
  let gh = new Float32Array(N * N)
  for (const i of cells)
    for (const j of [i, land.to[i]])
      if (j >= 0) {
        gx[j] = i === j ? i % N : j % N
        gy[j] = Math.floor(j / N)
        gh[j] = bed(j)
      }
  for (let round = 0; round < 4; round++) {
    const [ax, ay, ah] = [gx.slice(), gy.slice(), gh.slice()]
    for (const i of cells) {
      const [a, b] = [from[i], land.to[i]]
      if (a < 0 || b < 0) continue
      ax[i] = 0.25 * gx[a] + 0.5 * gx[i] + 0.25 * gx[b]
      ay[i] = 0.25 * gy[a] + 0.5 * gy[i] + 0.25 * gy[b]
      ah[i] = 0.25 * gh[a] + 0.5 * gh[i] + 0.25 * gh[b]
    }
    ;[gx, gy, gh] = [ax, ay, ah]
  }
  // Water never climbs, and lies a little below its banks. `cells` runs from the hills to the sea.
  const level = new Float32Array(N * N)
  const most = new Float32Array(N * N).fill(1e9)
  for (const i of cells) {
    level[i] = Math.min(most[i], gh[i] - Math.min(1.4, 0.2 + 0.07 * riverWidth(flow[i])))
    if (land.to[i] >= 0) most[land.to[i]] = Math.min(most[land.to[i]], level[i])
  }

  // --- lines, from each spring to where it joins a bigger stream ---
  const starts: number[] = []
  const at: number[] = []
  const width: number[] = []
  const levels: number[] = []
  const core = (i: number) => {
    const [x, y] = [i % N, Math.floor(i / N)]
    return x >= APRON && y >= APRON && x < N - APRON && y < N - APRON
  }
  const put = (i: number, end: number) => {
    at.push((gx[i] + 0.5 - APRON) / BLOCK, (gy[i] + 0.5 - APRON) / BLOCK)
    width.push(riverWidth(flow[wet[i] ? i : end]))
    levels.push(wet[i] ? level[i] : Math.min(level[end], h[i]))
  }
  const open = (i: number) => old.shore[i] < -40
  for (const head of cells) {
    if (from[head] >= 0) continue
    let i = head
    let drawing = false
    while (true) {
      const to = land.to[i]
      if (to < 0) break
      // Each piece belongs to the block where it starts. Maps already show the open water it crosses.
      if (core(i) && !(open(i) && open(to))) {
        if (!drawing) {
          starts.push(width.length)
          put(i, i)
        }
        drawing = true
        put(to, i)
      } else drawing = false
      if (!wet[to] || from[to] !== i) break
      i = to
    }
  }
  starts.push(width.length)
  return {
    z,
    x: bx,
    y: by,
    starts: Uint32Array.from(starts),
    at: Float32Array.from(at),
    width: Float32Array.from(width),
    level: Float32Array.from(levels),
  }
}

/**
 * The height a stream runs at in each cell. Surveys show today's roads and
 * railways, which dam every valley they cross, so streams cut through what is
 * narrow or low. Quarries and sinkholes behind a real hill are passed over.
 */
export function streamBed(h: Float32Array, land: Drainage, px: number): (i: number) => number {
  return (i) => {
    const floor = h[i]
    const brim = land.filled[i]
    if (brim - floor <= 2.5) return floor
    let area = brim - floor > CUT_DEEP ? Number.POSITIVE_INFINITY : 0
    for (let j = land.to[i]; j >= 0 && area < CUT_AREA && land.filled[j] > floor; j = land.to[j]) area += Math.max(0, h[j] - floor) * px
    return area < CUT_AREA ? floor : brim - 2.5
  }
}

export interface Drainage {
  /** The cell each cell drains to, or -1 at the sea and the edge. */
  to: Int32Array
  /** Cells sorted so that everything drains to an earlier one. */
  order: Int32Array
  /** Heights with every hollow filled to its brim. */
  filled: Float32Array
}

/** Find which way water runs, by flooding the land upward from the sea and the edges (Barnes and others, 2014). */
export function drainage(h: Float32Array, w: number, sink: Uint8Array): Drainage {
  const count = h.length
  const rows = count / w
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  for (const v of h) {
    if (v < low) low = v
    if (v > high) high = v
  }
  // A queue for each slice of height keeps this fast: cells only ever join the current slice or a later one.
  const SLICES = 8
  const slices = Math.ceil((high - low) * SLICES) + 2
  const head = new Int32Array(slices).fill(-1)
  const tail = new Int32Array(slices).fill(-1)
  const next = new Int32Array(count).fill(-1)
  const filled = new Float32Array(count)
  const to = new Int32Array(count).fill(-1)
  const rank = new Int32Array(count).fill(-1)
  const seen = new Uint8Array(count)
  const order = new Int32Array(count)
  const push = (i: number, height: number) => {
    seen[i] = 1
    filled[i] = height
    const b = Math.floor((height - low) * SLICES)
    if (tail[b] >= 0) next[tail[b]] = i
    else head[b] = i
    tail[b] = i
  }
  for (let i = 0; i < count; i++) {
    const x = i % w
    if (sink[i] || x === 0 || x === w - 1 || i < w || i >= count - w) push(i, h[i])
  }
  const steps = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]
  let n = 0
  for (let b = 0; b < slices; b++)
    while (head[b] >= 0) {
      const i = head[b]
      head[b] = next[i]
      if (head[b] < 0) tail[b] = -1
      rank[i] = n
      order[n++] = i
      const x = i % w
      const y = Math.floor(i / w)
      for (let k = 0; k < 8; k++) {
        const j = i + steps[k]
        if (j < 0 || j >= count || Math.abs((j % w) - x) > 1 || y < 0 || y >= rows || seen[j]) continue
        to[j] = i
        push(j, Math.max(h[j], filled[i]))
      }
    }
  // Off the flats, take the steepest way down instead.
  for (let i = 0; i < count; i++) {
    if (sink[i] || filled[i] > h[i]) continue
    const x = i % w
    let best = 0
    for (let k = 0; k < 8; k++) {
      const j = i + steps[k]
      if (j < 0 || j >= count || Math.abs((j % w) - x) > 1 || rank[j] > rank[i]) continue
      const drop = (filled[i] - filled[j]) * (k < 4 ? 1 : Math.SQRT1_2)
      if (drop > best) {
        best = drop
        to[i] = j
      }
    }
  }
  return { to, order, filled }
}

/** Add up everything upstream of each cell. */
export function gather(d: Drainage, amount: Float32Array): Float32Array {
  const total = Float32Array.from(amount)
  for (let q = d.order.length - 1; q >= 0; q--) {
    const i = d.order[q]
    if (d.to[i] >= 0) total[d.to[i]] += total[i]
  }
  return total
}

/** Runoff blended between the block's corners, so neighbors agree along their edge. */
async function runoffAcross(s: StreamSources, u: number, v: number, span: number) {
  const corners = [0, 1, 2, 3].map((k) => {
    const at = mercToGeo(u + (k & 1) * span, v + (k >> 1) * span)
    const c = s.climate.year(at.lat, at.lon, s.climate.groundAt(at.lat, at.lon), anomalyAt(s.era, at.lat, at.lon))
    return runoff(c.annualRain, c.temperature.reduce((a, b) => a + b, 0) / c.temperature.length)
  })
  return (x: number, y: number) => {
    const a = clamp(x, 0, 1)
    const b = clamp(y, 0, 1)
    return lerp(lerp(corners[0], corners[1], a), lerp(corners[2], corners[3], a), b)
  }
}
