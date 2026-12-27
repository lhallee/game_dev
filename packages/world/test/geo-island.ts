import { DEG, mod, saturate, simplex2, smoothstep } from '@gf/core'
import type { FetchBytes } from '../src/geo/fetcher.ts'
import { COVER, type ReadCover } from '../src/geo/ground.ts'
import { mercToGeo, TILE } from '../src/geo/mercator.ts'
import { encodePng } from '../src/geo/png.ts'

/**
 * A made-up island in the empty North Pacific, drawn from formulas. It answers
 * requests for elevation tiles and land cover the way the real services do, so
 * tests can run the whole map pipeline without a network.
 *
 * The island is 14 km across and rises to about 400 m, with a valley to the
 * southwest and a lake in the northeast. A low barrier island keeps the waves
 * out. On its east coast lies a town, part of it on land won from the lagoon.
 */
export const ISLAND = { lat: 45, lon: -160 }

/** Kilometers east and north of the middle. */
const local = (lat: number, lon: number) => ({ e: (lon - ISLAND.lon) * 111.413 * Math.cos(lat * DEG), n: (lat - ISLAND.lat) * 111.14 })
export const at = (e: number, n: number) => {
  const lat = ISLAND.lat + n / 111.14
  return { lat, lon: ISLAND.lon + e / (111.413 * Math.cos(lat * DEG)) }
}
export const pair = (e: number, n: number): [number, number] => {
  const p = at(e, n)
  return [p.lat, p.lon]
}

export const LAKE = { e: 2.2, n: 2.4, radius: 0.5, level: 150 }
export const TOWN = { e: 6.6, n: 0, radius: 0.7 }
export const LANDFILL = { west: 7.2, east: 8.2, south: -0.6, north: 0.6, height: 2.4 }
const coast = (e: number, n: number) => {
  const a = Math.atan2(n, e)
  return 7.4 + 0.5 * Math.sin(3 * a + 2) + 0.25 * Math.sin(7 * a)
}

/** The lay of the land without roofs, in meters. Below zero is the bed of the lagoon or the ocean. */
export function groundAt(lat: number, lon: number): number {
  const { e, n } = local(lat, lon)
  const r = Math.hypot(e, n)
  if (r > 19) return -19.2
  if (e > LANDFILL.west - 0.4 && e < LANDFILL.east && n > LANDFILL.south && n < LANDFILL.north && r > coast(e, n) - 0.05)
    return LANDFILL.height
  const inland = coast(e, n) - r
  if (inland < 0) {
    const barrier = Math.min(r - 14, 16.5 - r)
    if (barrier > 0) return 6 * smoothstep(0, 0.4, barrier) + 0.8
    return -18 * smoothstep(0, 2.2, Math.min(-inland, Math.abs(barrier))) - 1.2
  }
  let h = 1.4 + 26 * inland + 270 * smoothstep(1, 7.4, inland)
  h += (simplex2(e / 1.3, n / 1.3, 5) * 34 + simplex2(e / 0.4, n / 0.4, 6) * 7) * smoothstep(0.4, 2.6, inland)
  // The valley runs from near the summit to the southwest coast.
  const along = -(e + n) * Math.SQRT1_2
  const across = (e - n) * Math.SQRT1_2 + 0.35 * Math.sin(along * 1.4)
  if (along > 0.8) h = Math.min(h, 1.2 + 24 * inland + 190 * smoothstep(1, 7.4, inland) + (Math.abs(across) * 320) ** 1.02 * 0.9)
  const town = Math.hypot(e - TOWN.e, n - TOWN.n)
  if (town < 1.6) h = 3 + (h - 3) * (0.25 + 0.75 * smoothstep(0.8, 1.6, town))
  const lake = Math.hypot(e - LAKE.e, n - LAKE.n)
  if (lake < LAKE.radius) return LAKE.level
  if (lake < LAKE.radius + 0.7) h = LAKE.level + 1.5 + (h - LAKE.level) * smoothstep(0, 0.7, lake - LAKE.radius) + (lake - LAKE.radius) * 12
  return h
}

const isBuilt = (e: number, n: number) =>
  Math.hypot(e - TOWN.e, n - TOWN.n) < TOWN.radius ||
  (e > LANDFILL.west - 0.4 && e < LANDFILL.east && n > LANDFILL.south && n < LANDFILL.north)

/** What a satellite measures: the ground, and roofs where there are any. */
export function surveyAt(lat: number, lon: number): number {
  const { e, n } = local(lat, lon)
  const h = groundAt(lat, lon)
  // Blocks of 90 m with streets between them.
  const block = Math.floor(e / 0.09) % 2 !== 0 && Math.floor(n / 0.09) % 2 !== 0
  return h > 0 && block && Math.hypot(e - TOWN.e, n - TOWN.n) < TOWN.radius ? h + 11 : h
}

function coverAt(lat: number, lon: number): number {
  const { e, n } = local(lat, lon)
  const h = groundAt(lat, lon)
  if (h < 0 || Math.hypot(e - LAKE.e, n - LAKE.n) < LAKE.radius) return COVER.water
  if (isBuilt(e, n)) return COVER.built
  if (Math.hypot(e, n) > 12) return COVER.grass
  if (Math.hypot(e - TOWN.e, n - TOWN.n) < 2) return COVER.crop
  if (h > 330) return COVER.bare
  return simplex2(e / 0.7, n / 0.7, 9) > -0.35 ? COVER.tree : COVER.grass
}

/** Answers requests for elevation tiles from a formula. Pixels count from the northwest of the whole map at that zoom. */
export function surveyOf(height: (lat: number, lon: number, zoom: number, x: number, y: number) => number): FetchBytes {
  const files = new Map<string, Uint8Array>()
  return async (url) => {
    const m = url.match(/terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/)
    if (!m) return null
    let file = files.get(url)
    if (!file) {
      const [z, tx, ty] = m.slice(1).map(Number)
      const world = TILE * 2 ** z
      const data = new Uint8Array(TILE * TILE * 3)
      for (let y = 0, i = 0; y < TILE; y++)
        for (let x = 0; x < TILE; x++, i += 3) {
          const [px, py] = [tx * TILE + x, ty * TILE + y]
          const g = mercToGeo((px + 0.5) / world, (py + 0.5) / world)
          const v = Math.round((height(g.lat, g.lon, z, px, py) + 32768) * 256)
          data[i] = v >> 16
          data[i + 1] = (v >> 8) & 255
          data[i + 2] = v & 255
        }
      file = encodePng({ width: TILE, height: TILE, channels: 3, data })
      files.set(url, file)
    }
    return file
  }
}
export const islandFetch = surveyOf(surveyAt)

const sheets = new Map<string, Uint8Array>()
/** Land cover for one map tile, worked out once for all tests. */
function sheet(z: number, tx: number, ty: number): Uint8Array {
  const key = `${z}/${tx}/${ty}`
  let out = sheets.get(key)
  if (out) return out
  sheets.set(key, (out = new Uint8Array(TILE * TILE)))
  const world = TILE * 2 ** z
  // Two pixels at a time is plenty, and four times faster.
  for (let y = 0; y < TILE; y += 2)
    for (let x = 0; x < TILE; x += 2) {
      const g = mercToGeo((tx * TILE + x + 1) / world, saturate((ty * TILE + y + 1) / world))
      const i = y * TILE + x
      out[i] = out[i + 1] = out[i + TILE] = out[i + TILE + 1] = coverAt(g.lat, g.lon)
    }
  return out
}

/** Answers land cover requests. */
export const islandCover: ReadCover = async (z, x0, y0, width, height) => {
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const [ty, row] = [Math.floor((y0 + y) / TILE), mod(y0 + y, TILE)]
    for (let x = 0; x < width; ) {
      const [tx, from] = [Math.floor((x0 + x) / TILE), mod(x0 + x, TILE)]
      const count = Math.min(TILE - from, width - x)
      out.set(sheet(z, tx, ty).subarray(row * TILE + from, row * TILE + from + count), y * width + x)
      x += count
    }
  }
  return out
}
