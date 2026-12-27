import { createFetcher, type FetchBytes } from './fetcher.ts'
import { TILE } from './mercator.ts'
import { decodePng } from './png.ts'

/** Joerd/Mapzen terrain tiles on AWS Open Data. Free to use with attribution; see `credits.ts`. */
export const TERRARIUM_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
/** Finer tiles exist but are only resampled from the same surveys. */
export const ELEVATION_MAX_ZOOM = 15

export interface ElevationOptions {
  url?: string
  fetch?: FetchBytes
  /** Decoded tiles to keep in memory. Each takes 256 KB. */
  keep?: number
}

/** Raw heights in meters, one Web Mercator tile at a time. */
export class ElevationTiles {
  private readonly url: string
  private readonly fetch: FetchBytes
  private readonly keep: number
  private readonly tiles = new Map<string, Promise<Float32Array>>()

  constructor(o: ElevationOptions = {}) {
    this.url = o.url ?? TERRARIUM_URL
    this.fetch = o.fetch ?? createFetcher()
    this.keep = o.keep ?? 160
  }

  /** A 256 by 256 grid of heights, row by row from the north. Beyond the map's edge, it's sea. */
  get(z: number, x: number, y: number): Promise<Float32Array> {
    const n = 2 ** z
    const tx = ((x % n) + n) % n
    const key = `${z}/${tx}/${y}`
    let t = this.tiles.get(key)
    if (t) {
      // Move to the young end, so the oldest unused tile is dropped first.
      this.tiles.delete(key)
      this.tiles.set(key, t)
      return t
    }
    t = this.load(z, tx, y, n)
    this.tiles.set(key, t)
    t.catch(() => this.tiles.delete(key))
    if (this.tiles.size > this.keep) this.tiles.delete(this.tiles.keys().next().value as string)
    return t
  }

  private async load(z: number, x: number, y: number, n: number): Promise<Float32Array> {
    if (y < 0 || y >= n) return new Float32Array(TILE * TILE).fill(-4000)
    const url = this.url.replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)
    const bytes = await this.fetch(url)
    if (!bytes) throw new Error(`No elevation tile at ${z}/${x}/${y}. Is ${url} reachable?`)
    return decodeTerrarium(bytes)
  }

  /**
   * Heights for a rectangle of pixels, counted across the whole zoom level.
   * `x0` and `y0` may lie anywhere; the rectangle may span many tiles.
   */
  async window(z: number, x0: number, y0: number, width: number, height: number): Promise<Float32Array> {
    const out = new Float32Array(width * height)
    const jobs: Promise<void>[] = []
    for (let ty = Math.floor(y0 / TILE); ty * TILE < y0 + height; ty++)
      for (let tx = Math.floor(x0 / TILE); tx * TILE < x0 + width; tx++) {
        jobs.push(
          this.get(z, tx, ty).then((tile) => {
            const left = Math.max(x0, tx * TILE)
            const right = Math.min(x0 + width, (tx + 1) * TILE)
            for (let y = Math.max(y0, ty * TILE); y < Math.min(y0 + height, (ty + 1) * TILE); y++) {
              const from = (y - ty * TILE) * TILE + left - tx * TILE
              out.set(tile.subarray(from, from + right - left), (y - y0) * width + left - x0)
            }
          }),
        )
      }
    await Promise.all(jobs)
    return out
  }
}

/** Heights are stored as `R * 256 + G + B / 256 - 32768`. */
export function decodeTerrarium(bytes: Uint8Array): Float32Array {
  const { width, height, channels, data } = decodePng(bytes)
  if (width !== TILE || height !== TILE) throw new Error(`Expected a ${TILE} pixel tile, got ${width} by ${height}`)
  const out = new Float32Array(width * height)
  for (let i = 0, s = 0; i < out.length; i++, s += channels) out[i] = data[s] * 256 + data[s + 1] + data[s + 2] / 256 - 32768
  return out
}
