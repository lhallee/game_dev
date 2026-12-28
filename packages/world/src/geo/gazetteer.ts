import { DEG } from '@gf/core'
import { inflateSync } from 'fflate'
import type { LatLon } from '../types.ts'
import { loadData } from './data.ts'
import { geoBearing, geoDestination, geoDistance } from './geodesy.ts'

export interface Place extends LatLon {
  name: string
  /** Other spellings and former names. */
  also: string[]
  /** State and country, or continent. */
  region: string
  /** `city`, `town`, `mountain`, `bay`, `lake`, `island`, `ruin`, and so on. */
  kind: string
  /** People for towns today, meters above the sea for mountains, the year they were filled for reservoirs, otherwise 0. */
  size: number
  /** 0 is known worldwide, 12 is local. */
  rank: number
}

/** Former names that today's maps don't carry. */
const OLD_NAMES: Record<string, string> = {
  edo: 'Tokyo',
  yedo: 'Tokyo',
  heian: 'Kyoto',
  heiankyo: 'Kyoto',
  constantinople: 'Istanbul',
  byzantium: 'Istanbul',
  'new amsterdam': 'New York',
  londinium: 'London',
  lutetia: 'Paris',
  peking: 'Beijing',
  khanbaliq: 'Beijing',
  'chang an': "Xi'an",
  saigon: 'Ho Chi Minh City',
  bombay: 'Mumbai',
  calcutta: 'Kolkata',
  madras: 'Chennai',
  leningrad: 'St. Petersburg',
  petrograd: 'St. Petersburg',
  stalingrad: 'Volgograd',
  danzig: 'Gdansk',
  konigsberg: 'Kaliningrad',
  breslau: 'Wroclaw',
  pressburg: 'Bratislava',
  christiania: 'Oslo',
  nidaros: 'Trondheim',
  jorvik: 'York',
  eboracum: 'York',
  batavia: 'Jakarta',
  formosa: 'Taiwan',
  angora: 'Ankara',
  smyrna: 'Izmir',
  trebizond: 'Trabzon',
  canton: 'Guangzhou',
  nanking: 'Nanjing',
  leopoldville: 'Kinshasa',
  carthage: 'Tunis',
  massalia: 'Marseille',
  lugdunum: 'Lyon',
  ragusa: 'Dubrovnik',
  adrianople: 'Edirne',
}

/** What people call a country, where the list has another name for it. */
const COUNTRIES: Record<string, string> = {
  usa: 'united states',
  us: 'united states',
  america: 'united states',
  uk: 'united kingdom',
  britain: 'united kingdom',
  'great britain': 'united kingdom',
  england: 'united kingdom',
  scotland: 'united kingdom',
  wales: 'united kingdom',
  'northern ireland': 'united kingdom',
  holland: 'netherlands',
  'czech republic': 'czechia',
  burma: 'myanmar',
  persia: 'iran',
  siam: 'thailand',
  ceylon: 'sri lanka',
  prussia: 'germany',
  'ottoman empire': 'turkey',
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']
const BEARINGS: Record<string, number> = {
  n: 0,
  nne: 22.5,
  ne: 45,
  ene: 67.5,
  e: 90,
  ese: 112.5,
  se: 135,
  sse: 157.5,
  s: 180,
  ssw: 202.5,
  sw: 225,
  wsw: 247.5,
  w: 270,
  wnw: 292.5,
  nw: 315,
  nnw: 337.5,
}
for (const [i, name] of COMPASS.entries()) BEARINGS[name] = i * 45
const UNITS: Record<string, number> = {
  km: 1000,
  kilometers: 1000,
  kilometres: 1000,
  kilometer: 1000,
  m: 1,
  meters: 1,
  metres: 1,
  mi: 1609.344,
  mile: 1609.344,
  miles: 1609.344,
  nm: 1852,
  leagues: 4828,
}

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^mt /, 'mount ')
    .replace(/^st /, 'saint ')

/** Finds places by name, offline. Eleven thousand towns, mountains, bays, islands, lakes, and ruins. */
export class Gazetteer {
  readonly places: Place[]
  private readonly keys: string[][]
  private static shared: Promise<Gazetteer> | null = null

  /** Load the place list. Later calls return the same one. */
  static load(): Promise<Gazetteer> {
    Gazetteer.shared ??= loadData(new URL('../../data/places.bin', import.meta.url)).then((b) => new Gazetteer(b))
    return Gazetteer.shared
  }

  constructor(bytes: Uint8Array) {
    this.places = new TextDecoder()
      .decode(inflateSync(bytes))
      .split('\n')
      .map((line) => {
        const [name, also, region, kind, lat, lon, size, rank] = line.split('\t')
        return { name, also: also ? also.split('|') : [], region, kind, lat: +lat, lon: +lon, size: +size, rank: +rank }
      })
    this.keys = this.places.map((p) => [p.name, ...p.also].map(plain))
  }

  /**
   * Turn words into a position. Understands names ("Kyoto", "Portland, Maine"),
   * coordinates ("35.36, 138.73" or "35°21′N 138°43′E"), offsets ("12 km north
   * of Kyoto"), and midpoints ("between Boston and Providence"). Throws with
   * suggestions if nothing fits.
   */
  find(query: string): Place {
    const at = parseLatLon(query)
    if (at) return { ...at, name: formatLatLon(at), also: [], region: this.describe(at.lat, at.lon), kind: 'point', size: 0, rank: 0 }

    const offset = query.match(/^\s*([\d.]+)\s*([a-z]+)\s+([a-z-]+)\s+(?:of|from)\s+(.+)$/i)
    if (offset) {
      const unit = UNITS[offset[2].toLowerCase()]
      const bearing = BEARINGS[offset[3].toLowerCase().replace('-', '')]
      if (unit !== undefined && bearing !== undefined) {
        const from = this.find(offset[4])
        const to = geoDestination(from, bearing, Number(offset[1]) * unit)
        return {
          ...to,
          name: `${offset[1]} ${offset[2]} ${offset[3]} of ${from.name}`,
          also: [],
          region: from.region,
          kind: 'point',
          size: 0,
          rank: 0,
        }
      }
    }
    const between = query.match(/^\s*(?:half\s*way\s+)?between\s+(.+?)\s+and\s+(.+)$/i)
    if (between) {
      const [a, b] = [this.find(between[1]), this.find(between[2])]
      const to = geoDestination(a, geoBearing(a, b), geoDistance(a, b) / 2)
      return { ...to, name: `between ${a.name} and ${b.name}`, also: [], region: a.region, kind: 'point', size: 0, rank: 0 }
    }

    const best = this.search(query, 1)[0]
    if (best) return best
    // The name may be right and only its region wrong.
    const near = [...new Set([...this.search(query.split(',')[0], 3), ...this.similar(query, 3)])].slice(0, 3)
    throw new Error(
      `No place called "${query}".${near.length ? ` Did you mean ${near.map((p) => (p.region ? `${p.name} (${p.region})` : p.name)).join(' or ')}?` : ''} You can also pass coordinates such as "35.36, 138.73" or "12 km north of Kyoto".`,
    )
  }

  /** Every place that matches a name, best first. Add a comma and a region to narrow it: "Portland, Maine". */
  search(query: string, count = 8): Place[] {
    const [head, ...rest] = query.split(',')
    const name = plain(head)
    const region = plain(rest.join(' '))
    if (!name) return []
    // "Carthage, Illinois" is there today, and "Edo, Japan" has another name now.
    const now = OLD_NAMES[name]
    if (now && !region) return this.named(plain(now), '', count)
    const found = this.named(name, region, count)
    return found.length || !now ? found : this.named(plain(now), region, count)
  }

  private named(name: string, region: string, count: number): Place[] {
    const words = name.split(' ')
    const found: { p: Place; score: number }[] = []
    for (let i = 0; i < this.places.length; i++) {
      const p = this.places[i]
      let match = 0
      this.keys[i].forEach((k, j) => {
        const own = j === 0 ? 0 : -8
        if (k === name) match = Math.max(match, 100 + own)
        else if (k.startsWith(`${name} `)) match = Math.max(match, 60 + own)
        else if (words.length > 0 && words.every((w) => k.split(' ').includes(w))) match = Math.max(match, 45 + own)
        else if (name.length >= 4 && k.startsWith(name)) match = Math.max(match, 30 + own)
      })
      if (!match) continue
      if (region && !this.isIn(p, region)) continue
      // Between equal names, prefer the one more people have heard of.
      found.push({ p, score: match - p.rank * 2 + (p.kind === 'city' || p.kind === 'town' ? Math.log10(p.size + 1) : 3) })
    }
    return found
      .sort((a, b) => b.score - a.score)
      .slice(0, count)
      .map((f) => f.p)
  }

  /** Whether a place is in a state or country. */
  private isIn(p: Place, region: string): boolean {
    const has = (r: string) => {
      const own = plain(r)
      const says = (words: string) => words.split(' ').every((w) => own.includes(w))
      return says(region) || (region in COUNTRIES && says(COUNTRIES[region]))
    }
    if (has(p.region)) return true
    // The list only knows which continent an island or a mountain is on, so ask the towns around it.
    if (p.kind === 'city' || p.kind === 'town') return false
    return this.near(p.lat, p.lon, 250_000, 60)
      .filter((q) => q.kind === 'city' || q.kind === 'town')
      .slice(0, 6)
      .some((q) => has(q.region))
  }

  /** Places within a distance, nearest first. */
  near(lat: number, lon: number, meters = 50_000, count = 10): (Place & { distance: number; bearing: number })[] {
    const span = meters / 111_000
    const wide = span / Math.max(0.05, Math.cos(lat * DEG))
    return this.places
      .filter((p) => Math.abs(p.lat - lat) < span && Math.abs(((p.lon - lon + 540) % 360) - 180) < wide)
      .map((p) => ({ ...p, distance: geoDistance({ lat, lon }, p), bearing: geoBearing({ lat, lon }, p) }))
      .filter((p) => p.distance <= meters)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, count)
  }

  /** Say where a point is in words: "12 km north of Kyoto, Japan". */
  describe(lat: number, lon: number): string {
    for (const r of [30_000, 120_000, 600_000, 3_000_000]) {
      const p = this.near(lat, lon, r, 40).sort((a, b) => a.distance * (1 + a.rank / 6) - b.distance * (1 + b.rank / 6))[0]
      if (!p) continue
      const where = p.region ? `${p.name}, ${p.region}` : p.name
      if (p.distance < 1500) return where
      const km = p.distance / 1000
      return `${km < 10 ? km.toFixed(1) : Math.round(km)} km ${COMPASS[Math.round(((p.bearing + 180) % 360) / 45) % 8]} of ${where}`
    }
    return formatLatLon({ lat, lon })
  }

  private similar(query: string, count: number): Place[] {
    const q = plain(query.split(',')[0])
    const far = Math.max(1, Math.floor(q.length / 3))
    return this.places
      .map((p, i) => ({ p, d: Math.min(...this.keys[i].map((k) => (Math.abs(k.length - q.length) > far ? 99 : editDistance(k, q)))) }))
      .filter((x) => x.d <= far)
      .sort((a, b) => a.d - b.d || a.p.rank - b.p.rank)
      .slice(0, count)
      .map((x) => x.p)
  }
}

/** Read "35.36, 138.73", "35.36N 138.73E", or "35°21′38″N 138°43′39″E". Null if it isn't a position. */
export function parseLatLon(s: string): LatLon | null {
  const number = String.raw`([+-]?\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*["″”]\s*)?`
  const m = s.match(new RegExp(`^\\s*${number}([NS])?\\s*[,;\\s]\\s*${number}([EW])?\\s*$`, 'i'))
  if (!m) return null
  const read = (i: number, negative: string) => {
    const v = Math.abs(Number(m[i])) + Number(m[i + 1] ?? 0) / 60 + Number(m[i + 2] ?? 0) / 3600
    return m[i].startsWith('-') || m[i + 3]?.toUpperCase() === negative ? -v : v
  }
  const at = { lat: read(1, 'S'), lon: read(5, 'W') }
  if (Math.abs(at.lat) > 90 || Math.abs(at.lon) > 180)
    throw new Error(`"${s}" isn't on Earth. Write latitude first, -90 to 90, then longitude, -180 to 180.`)
  return at
}

export const formatLatLon = ({ lat, lon }: LatLon, digits = 3) =>
  `${Math.abs(lat).toFixed(digits)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(digits)}°${lon < 0 ? 'W' : 'E'}`

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}
