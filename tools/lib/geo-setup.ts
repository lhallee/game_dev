import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { EarthCore } from '../../packages/world/src/geo/earth-core.ts'
import {
  type EarthFrame,
  type Era,
  eraFor,
  eraPacks,
  formatYear,
  type GameDate,
  Gazetteer,
  geoDistance,
  type Place,
  placeFrame,
  routeFrame,
} from '../../packages/world/src/geo/index.ts'
import { seedFrom } from '../../packages/world/src/geo/sampler.ts'
import type { LandSource } from '../../packages/world/src/source.ts'
import type { LatLon } from '../../packages/world/src/types.ts'
import { UserError } from './games.ts'
import { readCover } from './geo-cover.ts'
import { diskFetcher } from './geo-node.ts'

/** Zoom levels of ground that tools may use. All of them, so every picture gets the one that suits it. */
export const TOOL_ZOOMS = [13, 12, 11, 10, 9, 8, 7]

export interface Setup {
  places: Place[]
  /** The place names, for titles and file names. */
  title: string
  slug: string
  frame: EarthFrame
  era: Era
  date: GameDate | null
  seed: number
}

export interface SetupOptions {
  year?: string
  date?: string
  pack?: string[]
  seed?: string
}

/** Read the eras that a game's own file defines or imports. */
async function loadEras(file: string) {
  const path = resolve(file)
  if (!existsSync(path)) throw new UserError(`There is no file ${file}. --pack takes a TypeScript file that calls defineEra.`)
  const before = eraPacks().length
  await import(pathToFileURL(path).href)
  if (eraPacks().length === before)
    throw new UserError(`${file} doesn't define an era. Call defineEra({ ... }) in it, or import a file that does.`)
}

/** Turn command line words into places, a frame, and an era. */
export async function setUp(names: string[], o: SetupOptions): Promise<Setup> {
  if (names.length === 0) throw new UserError('Name a place, such as "Kyoto", "35.36, 138.73", or "12 km north of Kyoto".')
  const gazetteer = await Gazetteer.load()
  const places = names.map((n) => {
    try {
      return gazetteer.find(n)
    } catch (err) {
      throw new UserError((err as Error).message)
    }
  })
  if (o.pack?.length) for (const p of o.pack) await loadEras(p)
  else await import('../../packages/world/eras/index.ts')
  const year = parseYear(o.year ?? '2021')
  const title = places.map((p) => p.name).join(' to ')
  return {
    places,
    title,
    slug: title
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    frame: places.length === 1 ? placeFrame(places[0]) : routeFrame(places),
    era: eraFor(along(places, 20_000), year),
    date: parseDate(o.date, year),
    seed: seedFrom(year, Number(o.seed ?? 0)),
  }
}

export const earthFor = (
  s: Setup,
  o: { cover?: boolean; packs?: string[]; zooms?: number[]; fetch?: ReturnType<typeof diskFetcher>; keep?: number } = {},
) =>
  EarthCore.create(
    { frame: s.frame.spec, era: s.era, date: s.date, packs: o.packs ?? [], seed: s.seed, detail: 1 },
    { fetch: o.fetch ?? diskFetcher(), cover: o.cover === false ? undefined : readCover, zooms: o.zooms, keep: o.keep },
  )

/** The same Earth as a game sees it. */
export const landOf = (earth: EarthCore): LandSource => ({
  frame: earth.frame,
  planetRadius: earth.frame.planetRadius,
  tile: (x, z, size, cells, signal) => earth.tile(x, z, size, cells, signal),
  features: (a, b, c, d) => earth.features(a, b, c, d),
})

/** Points no farther apart than `gap` meters along a journey. */
export function along(points: LatLon[], gap: number): LatLon[] {
  return points.flatMap((p, i) => {
    const next = points[i + 1]
    if (!next) return [{ lat: p.lat, lon: p.lon }]
    const parts = Math.max(1, Math.ceil(geoDistance(p, next) / gap))
    return Array.from({ length: parts }, (_, k) => ({
      lat: p.lat + ((next.lat - p.lat) * k) / parts,
      lon: p.lon + ((next.lon - p.lon) * k) / parts,
    }))
  })
}

/** "950", "1250 BC", or "=-1249". */
export function parseYear(s: string): number {
  const m = s.trim().match(/^(-?\d+)\s*(bce?|ad|ce)?$/i)
  if (!m) throw new UserError(`"${s}" isn't a year. Write 950 or "1250 BC".`)
  const n = Number(m[1])
  const year = /^b/i.test(m[2] ?? '') ? 1 - Math.abs(n) : n
  if (year < -20000 || year > 2100)
    throw new UserError(`${formatYear(year)} is outside what the climate and sea level tables cover: 20000 BC to 2100.`)
  return year
}

/** "12-21" is December 21. */
function parseDate(s: string | undefined, year: number): GameDate | null {
  if (!s) return null
  const m = s.match(/^(?:-?\d+-)?(\d{1,2})-(\d{1,2})$/)
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) < 1 || Number(m[2]) > 31)
    throw new UserError(`"${s}" isn't a date. Write month and day, such as 12-21.`)
  return { year, month: Number(m[1]), day: Number(m[2]), hour: 12 }
}

/** "20km", "800 m", or "15 mi", in meters. A bare number is kilometers. */
export function parseLength(s: string, what: string): number {
  const m = s.trim().match(/^([\d.]+)\s*(km|m|mi)?$/i)
  const v = m ? Number(m[1]) * { km: 1000, m: 1, mi: 1609.344 }[(m[2] ?? 'km').toLowerCase()]! : Number.NaN
  if (!(v > 0)) throw new UserError(`${what} is "${s}". Write a length such as 20km or 800m.`)
  return v
}

/** Shortest distance in meters from a point to a line of places. */
export function distanceToPath(path: LatLon[], at: LatLon): number {
  const k = Math.cos((at.lat * Math.PI) / 180)
  const flat = path.map((p) => ({ x: (p.lon - at.lon) * 111_320 * k, y: (p.lat - at.lat) * 110_900 }))
  let best = Math.hypot(flat[0].x, flat[0].y)
  for (let i = 1; i < flat.length; i++) {
    const [a, b] = [flat[i - 1], flat[i]]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const t = Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(a.x + t * dx, a.y + t * dy))
  }
  return best
}
