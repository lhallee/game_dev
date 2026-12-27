import { clamp, smoothstep } from '@gf/core'
import type { ElevationTiles } from './elevation.ts'
import { TILE } from './mercator.ts'
import { applyPatches, findPatches, PATCH_ZOOM, type Patches } from './patches.ts'

/** Pixels of neighboring tiles that cleaning looks at. */
const APRON = 32
const W = TILE + 2 * APRON

/**
 * Elevation with survey errors removed. The public tiles are stitched from
 * dozens of surveys, which leaves holes, single wild values, hairline ridges
 * along survey edges, and steps where two surveys disagree about the height.
 */
export class CleanElevation {
  readonly tiles: ElevationTiles
  private readonly done = new Map<string, Promise<Float32Array>>()
  private readonly patches = new Map<string, Promise<Patches | null>>()
  private readonly keep: number

  constructor(tiles: ElevationTiles, keep = 160) {
    this.tiles = tiles
    this.keep = keep
  }

  get(z: number, x: number, y: number): Promise<Float32Array> {
    const n = 2 ** z
    const tx = ((x % n) + n) % n
    const key = `${z}/${tx}/${y}`
    let t = this.done.get(key)
    if (t) {
      this.done.delete(key)
      this.done.set(key, t)
      return t
    }
    t = this.clean(z, tx, y)
    this.done.set(key, t)
    t.catch(() => this.done.delete(key))
    if (this.done.size > this.keep) this.done.delete(this.done.keys().next().value as string)
    return t
  }

  protected async clean(z: number, tx: number, ty: number): Promise<Float32Array> {
    const [x0, y0] = [tx * TILE - APRON, ty * TILE - APRON]
    const [raw, patches] = await Promise.all([this.tiles.window(z, x0, y0, W, W), this.patchesFor(z, tx, ty)])
    if (patches) applyPatches(patches, raw, z, x0, y0, W)
    return cleanWindow(raw, z >= 12)
  }

  private patchesFor(z: number, tx: number, ty: number): Promise<Patches | null> {
    const up = Math.max(0, z - PATCH_ZOOM)
    const [pz, px, py] = [z - up, tx >> up, ty >> up]
    const key = `${pz}/${px}/${py}`
    let p = this.patches.get(key)
    if (!p) {
      if (this.patches.size > 200) this.patches.delete(this.patches.keys().next().value as string)
      this.patches.set(key, (p = findPatches(this.tiles, pz, px, py)))
      p.catch(() => this.patches.delete(key))
    }
    return p
  }

  /** Clean heights for a rectangle of pixels, counted across the whole zoom level. */
  async window(z: number, x0: number, y0: number, width: number, height: number): Promise<Float32Array> {
    const out = new Float32Array(width * height)
    const jobs: Promise<void>[] = []
    for (let ty = Math.floor(y0 / TILE); ty * TILE < y0 + height; ty++)
      for (let tx = Math.floor(x0 / TILE); tx * TILE < x0 + width; tx++)
        jobs.push(this.get(z, tx, ty).then((tile) => copyTile(tile, tx, ty, out, x0, y0, width, height)))
    await Promise.all(jobs)
    return out
  }
}

/** Copy the part of a map tile that falls inside a window of pixels. */
export function copyTile<T extends { set(a: T, at: number): void; subarray(a: number, b: number): T }>(
  tile: T,
  tx: number,
  ty: number,
  out: T,
  x0: number,
  y0: number,
  width: number,
  height: number,
) {
  const left = Math.max(x0, tx * TILE)
  const right = Math.min(x0 + width, (tx + 1) * TILE)
  for (let y = Math.max(y0, ty * TILE); y < Math.min(y0 + height, (ty + 1) * TILE); y++) {
    const from = (y - ty * TILE) * TILE + left - tx * TILE
    out.set(tile.subarray(from, from + right - left), (y - y0) * width + left - x0)
  }
}

/** Works in place. `fine` is set where cells are small enough that no real slope drops 90 m from one to the next. */
function cleanWindow(h: Float32Array, fine: boolean): Float32Array {
  fillHoles(h, fine)
  dropSpikes(h)
  for (const [step, across] of [
    [1, W],
    [W, 1],
  ]) {
    flattenLines(h, step, across)
    joinSteps(h, step, across)
  }
  const out = new Float32Array(TILE * TILE)
  for (let y = 0; y < TILE; y++) out.set(h.subarray((y + APRON) * W + APRON, (y + APRON) * W + APRON + TILE), y * TILE)
  return out
}

/** Values no survey on Earth could measure, spread over from the good ones around them. */
function fillHoles(h: Float32Array, fine: boolean) {
  const sorted = Float32Array.from({ length: 256 }, (_, i) => h[(i * 401) % h.length]).sort()
  const middle = sorted[128]
  let bad: number[] = []
  for (let i = 0; i < h.length; i++) if (h[i] > 9000 || h[i] < -11500 || (h[i] < -700 && middle > -100)) bad.push(i)
  if (fine && middle > -20) {
    // Damaged tiles often lose a multiple of 256 m, in clumps with sharp edges.
    for (let i = W; i < h.length - W; i++) if (h[i] < -100 && Math.max(h[i - 1], h[i + 1], h[i - W], h[i + W]) > h[i] + 90) bad.push(i)
    const seen = new Set(bad)
    for (let k = 0; k < bad.length; k++)
      for (const j of [bad[k] - 1, bad[k] + 1, bad[k] - W, bad[k] + W])
        if (h[j] < -100 && !seen.has(j)) {
          seen.add(j)
          bad.push(j)
        }
  }
  for (const i of bad) h[i] = NaN
  for (let round = 0; bad.length > 0 && round < W; round++) {
    const next: number[] = []
    const values: number[] = []
    for (const i of bad) {
      let sum = 0
      let n = 0
      const x = i % W
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W])
        if (j >= 0 && j < h.length && !Number.isNaN(h[j])) {
          sum += h[j]
          n++
        }
      if (n > 0) values.push(i, sum / n)
      else next.push(i)
    }
    for (let k = 0; k < values.length; k += 2) h[values[k]] = values[k + 1]
    if (next.length === bad.length) break
    bad = next
  }
  for (const i of bad) h[i] = 0
}

/** Cells far out of line with everything around them: dropped bits, dashes of garbage hundreds of meters deep, stray towers. */
function dropSpikes(h: Float32Array) {
  const n = new Float32Array(25)
  const found: number[] = []
  for (let y = 2; y < W - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x
      const v = h[i]
      // Most cells sit between their neighbors and need no closer look.
      const off = v - 0.25 * (h[i - 2] + h[i + 2] + h[i - 2 * W] + h[i + 2 * W])
      if (off < 9 && off > -9) {
        const near = v - 0.25 * (h[i - 1] + h[i + 1] + h[i - W] + h[i + W])
        if (near < 5 && near > -5) continue
      }
      for (let dy = -2, k = 0; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) n[k++] = h[i + dy * W + dx]
      n.sort()
      const middle = n[12]
      const rough = n[18] - n[6]
      const deep = middle - v
      // Down is always wrong. Up may be a crag or a sea stack, except on low, level land.
      if (deep > 5 + 4 * rough || -deep > (middle > 0.5 && middle < 40 ? 9 + 5 * rough : 40 + 8 * rough) || (v < -25 && middle > -8))
        found.push(i, middle)
    }
  for (let k = 0; k < found.length; k += 2) h[found[k]] = found[k + 1]
}

const RUN = 20

/** Average along a line over `RUN` cells each way. */
function along(e: Float32Array, out: Float32Array, step: number, across: number) {
  for (let r = 0; r < W; r++) {
    const row = r * across
    let sum = 0
    let n = 0
    for (let c = 0; c < RUN; c++) {
      sum += e[row + c * step]
      n++
    }
    for (let c = 0; c < W; c++) {
      if (c + RUN < W) {
        sum += e[row + (c + RUN) * step]
        n++
      }
      if (c - RUN > 0) {
        sum -= e[row + (c - RUN - 1) * step]
        n--
      }
      out[row + c * step] = sum / n
    }
  }
}

/**
 * Hairline ridges and trenches that follow the grid for hundreds of meters,
 * which nature never makes. Each line is moved onto the ground on either side,
 * keeping its texture.
 */
function flattenLines(h: Float32Array, step: number, across: number) {
  const e = new Float32Array(W * W)
  for (let r = 1; r < W - 1; r++)
    for (let c = 0; c < W; c++) {
      const i = r * across + c * step
      // One wild cell must not look like a line.
      e[i] = clamp(h[i] - 0.5 * (h[i - across] + h[i + across]), -8, 8)
    }
  const { mean, steady } = trend(e, step, across)
  const bad = new Uint8Array(W * W)
  let any = false
  for (let r = 4; r < W - 4; r++)
    for (let c = 0; c < W; c++) {
      const i = r * across + c * step
      const m = Math.abs(mean[i])
      if (m < 0.22 || steady[i] < 0.7 || m < 0.2 + 3 * usual(mean, i, across)) continue
      // A gully or crest that happens to follow the grid bends one way only. A stray line bends out and straight back.
      let sum = 0
      let turn = 0
      let most = 0
      for (let k = -2; k <= 2; k++) {
        const v = mean[i + k * across]
        sum += v
        turn += k * v
        most = Math.max(most, Math.abs(v))
      }
      // If the ground doesn't come back to where it was, this is a step, which `joinSteps` handles.
      if (Math.abs(sum) < 0.4 * most && Math.abs(turn) < 0.6 * most) bad[i] = 1
      if (bad[i]) any = true
    }
  if (!any) return
  // Height above a straight line between the nearest good rows, averaged along the row.
  e.fill(0)
  for (let c = 0; c < W; c++)
    for (let r = 4; r < W - 4; r++) {
      if (!bad[r * across + c * step]) continue
      const from = r - 1
      while (r < W - 4 && bad[r * across + c * step]) r++
      if (r - from > 8) continue
      const [a, b] = [h[from * across + c * step], h[r * across + c * step]]
      for (let k = from + 1; k < r; k++)
        e[k * across + c * step] = clamp(h[k * across + c * step] - a - ((b - a) * (k - from)) / (r - from), -25, 25)
    }
  const shift = new Float32Array(W * W)
  along(e, shift, step, across)
  // Near the ends of a line the average is diluted by the good cells beyond it.
  const share = new Float32Array(W * W)
  along(Float32Array.from(bad), share, step, across)
  for (let i = 0; i < h.length; i++) if (bad[i] && e[i] !== 0) h[i] -= shift[i] / Math.max(0.4, share[i])
}

/** Average along a line, and how steady the values are, 0..1. Survey errors keep one size for hundreds of meters; cliffs and gullies don't. */
function trend(e: Float32Array, step: number, across: number) {
  const mean = new Float32Array(W * W)
  along(e, mean, step, across)
  const steady = new Float32Array(W * W)
  for (let i = 0; i < e.length; i++) e[i] = e[i] * e[i]
  along(e, steady, step, across)
  for (let i = 0; i < steady.length; i++) steady[i] = mean[i] ** 2 / Math.max(1e-9, steady[i])
  return { mean, steady }
}

/** What the same average comes to a few lines away. */
const usual = (mean: Float32Array, i: number, across: number) =>
  (Math.abs(mean[i - 3 * across]) + Math.abs(mean[i + 3 * across]) + Math.abs(mean[i - 4 * across]) + Math.abs(mean[i + 4 * across])) / 4

/** Two surveys that disagree leave a straight step. Spread it over a slope too gentle to notice. */
function joinSteps(h: Float32Array, step: number, across: number) {
  const e = new Float32Array(W * W)
  for (let r = 1; r < W - 2; r++)
    for (let c = 0; c < W; c++) {
      const i = r * across + c * step
      e[i] = clamp(h[i + across] - h[i] - 0.5 * (h[i + 2 * across] - h[i + across] + h[i] - h[i - across]), -20, 20)
    }
  const { mean, steady } = trend(e, step, across)
  const fix = new Float32Array(W * W)
  const REACH = 10
  let any = false
  for (let r = 5; r < W - 6; r++)
    for (let c = 0; c < W; c++) {
      const i = r * across + c * step
      const m = Math.abs(mean[i])
      // The rows beside a step seem to step the other way, by half as much.
      if (m < 0.4 || m < Math.abs(mean[i - across]) || m <= Math.abs(mean[i + across])) continue
      const s = mean[i] * smoothstep(1, 2, m / (0.3 + 2.5 * usual(mean, i, across))) * smoothstep(0.72, 0.86, steady[i]) * 0.5
      if (s === 0) continue
      any = true
      for (let k = 0; k < REACH; k++) {
        const w = 1 - (k + 0.5) / REACH
        if (r - k >= 0) fix[i - k * across] += s * w
        if (r + 1 + k < W) fix[i + (1 + k) * across] -= s * w
      }
    }
  if (any) for (let i = 0; i < h.length; i++) h[i] += fix[i]
}
