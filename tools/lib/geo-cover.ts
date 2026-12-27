import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync, inflateSync } from 'fflate'
import { BaseClient, BaseResponse, fromCustomClient, type GeoTIFFImage } from 'geotiff'
import type { ReadCover } from '../../packages/world/src/geo/ground.ts'
import { mercToGeo, TILE } from '../../packages/world/src/geo/mercator.ts'
import { CACHE } from './geo-node.ts'

const URL_OF = (name: string) =>
  `https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${name}_Map.tif`
/** Pixels per degree at full detail. */
const PER_DEGREE = 12000

/** Downloads at once, over all sheets. */
const PARALLEL = 10
let active = 0
const waiting: (() => void)[] = []

class Bytes extends BaseResponse {
  readonly #status: number
  readonly #headers: Headers
  readonly #body: ArrayBuffer
  constructor(status: number, headers: Headers, body: ArrayBuffer) {
    super()
    this.#status = status
    this.#headers = headers
    this.#body = body
  }
  override get status() {
    return this.#status
  }
  override getHeader(name: string) {
    return this.#headers.get(name) ?? undefined
  }
  override async getData() {
    return this.#body
  }
}

/** Repeats each download that breaks off. The reader on its own would throw away everything it asked for in parallel. */
class PatientClient extends BaseClient {
  missing = false
  override async request(o: RequestInit = {}) {
    if (active >= PARALLEL) await new Promise<void>((go) => waiting.push(go))
    active++
    try {
      for (let attempt = 0; ; attempt++)
        try {
          const r = await fetch(this.url, { headers: o.headers, signal: AbortSignal.timeout(60_000) })
          if (r.status >= 500) throw new Error(`${r.status} ${r.statusText}`)
          this.missing = r.status === 404 || r.status === 403
          return new Bytes(r.status, r.headers, await r.arrayBuffer())
        } catch (err) {
          if (attempt >= 8) throw new Error(`Could not read ${this.url}`, { cause: err })
          await new Promise((wait) => setTimeout(wait, Math.min(10_000, 400 * 2 ** attempt)))
        }
    } finally {
      active--
      waiting.shift()?.()
    }
  }
}

const open = new Map<string, Promise<{ images: GeoTIFFImage[] } | null>>()

/** Open one 3 by 3 degree sheet. Null over open sea, where none exists. */
function sheet(south: number, west: number) {
  const name = `${south < 0 ? 'S' : 'N'}${String(Math.abs(south)).padStart(2, '0')}${west < 0 ? 'W' : 'E'}${String(Math.abs(west)).padStart(3, '0')}`
  let p = open.get(name)
  if (!p) {
    p = (async () => {
      const client = new PatientClient(URL_OF(name))
      try {
        const tiff = await fromCustomClient(client)
        const count = await tiff.getImageCount()
        return { images: await Promise.all(Array.from({ length: count }, (_, i) => tiff.getImage(i))) }
      } catch (err) {
        if (client.missing) return null
        throw err
      }
    })()
    p.catch(() => open.delete(name))
    open.set(name, p)
  }
  return p
}

/**
 * Reads ESA WorldCover for a window of map pixels, fetching only the needed
 * blocks of each sheet. Windows are kept in `.cache/worldcover`.
 */
export const readCover: ReadCover = async (z, x0, y0, width, height) => {
  const dir = join(CACHE, 'worldcover')
  const file = join(dir, `${z}_${x0}_${y0}_${width}_${height}.bin`)
  if (existsSync(file)) return inflateSync(new Uint8Array(readFileSync(file)))
  const out = new Uint8Array(width * height)
  const world = TILE * 2 ** z
  const nw = mercToGeo(x0 / world, y0 / world)
  const se = mercToGeo((x0 + width) / world, (y0 + height) / world)
  // Smaller copies in the file are half as detailed each time. Use the one that matches.
  const level = Math.max(0, Math.round(Math.log2((360 / world) * PER_DEGREE)))
  for (let south = Math.floor(se.lat / 3) * 3; south < nw.lat; south += 3)
    for (let west = Math.floor(nw.lon / 3) * 3; west < se.lon; west += 3) {
      const s = await sheet(south, west)
      if (!s) continue
      const im = s.images[Math.min(level, s.images.length - 1)]
      const side = im.getWidth()
      const per = side / 3
      const left = Math.max(0, Math.floor((nw.lon - west) * per) - 1)
      const right = Math.min(side, Math.ceil((se.lon - west) * per) + 1)
      const top = Math.max(0, Math.floor((south + 3 - nw.lat) * per) - 1)
      const bottom = Math.min(side, Math.ceil((south + 3 - se.lat) * per) + 1)
      if (left >= right || top >= bottom) continue
      const [data] = (await im.readRasters({ window: [left, top, right, bottom] })) as unknown as [Uint8Array]
      const w = right - left
      const columns = Int32Array.from({ length: width }, (_, x) => Math.floor((((x0 + x + 0.5) / world - 0.5) * 360 - west) * per))
      for (let y = 0; y < height; y++) {
        const lat = mercToGeo(0, (y0 + y + 0.5) / world).lat
        const row = Math.floor((south + 3 - lat) * per)
        if (lat < south || lat >= south + 3 || row < top || row >= bottom) continue
        for (let x = 0; x < width; x++) {
          const c = columns[x]
          if (c >= left && c < right && c >= 0 && c < side) out[y * width + x] = data[(row - top) * w + c - left]
        }
      }
    }
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, deflateSync(out))
  return out
}
