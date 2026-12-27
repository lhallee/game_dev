import { clamp, lerp, smoothstep } from '@gf/core'
import type { GroundKind, LatLon } from '../types.ts'
import type { Calendar } from './calendar.ts'
import type { ClimateAnomaly } from './climate.ts'
import { geoDistance } from './geodesy.ts'

/**
 * How sure a statement is. `high` has good sources, `medium` is a fair reading
 * of incomplete ones, `low` is an educated guess, and `invented` fills a gap for
 * the game. Games must never present invented facts as history.
 */
export type Confidence = 'high' | 'medium' | 'low' | 'invented'

/** Something said about the past, and why we believe it. */
export interface Claim {
  confidence: Confidence
  /** Ids from the pack's `sources`. Required for `high` and `medium`. */
  sources?: string[]
  note?: string
}

export interface Source {
  id: string
  title: string
  author?: string
  year?: number | string
  url?: string
  /** Such as how it was used, or what it can't tell. */
  note?: string
}

/** Latitude and longitude. */
export type Position = [lat: number, lon: number]

export interface EraSettlement extends Claim {
  name: string
  /** What the place is called now, or what stands there. */
  today?: string
  at: Position
  kind: 'city' | 'town' | 'village' | 'farm' | 'castle' | 'temple' | 'port' | 'camp' | 'ruin'
  population: number
  culture: string
  /** Building style id that the building generator understands. */
  style: string
  /** Meters from the middle to the last houses. Estimated from the population if left out. */
  radius?: number
  /** Meters from the middle to the last fields. */
  fields?: number
  walls?: { kind: 'stone' | 'earth' | 'timber' | 'brick' | 'moat'; ring?: Position[] }
}

export interface EraRoad extends Claim {
  name: string
  /** A handful of known points. The way between them follows the easiest ground. */
  through: Position[]
  /** Meters. */
  width: number
  surface: GroundKind
}

/** A change to the shape of the land itself. Rings are lists of corners. */
export type EraEdit = Claim &
  (
    | { change: 'water'; ring: Position[]; note?: string /** Surface height in meters. The sea if left out. */; level?: number }
    | { change: 'land'; ring: Position[] /** Meters above the sea. */; height: number }
    /** Stretch the ground across a pit or a heap that wasn't there yet, from rim to rim: craters, quarries, dams, embankments. */
    | { change: 'smooth'; ring: Position[] }
    /**
     * A river or creek. It winds between the points you give, unless it is `straight` like a canal.
     * Without a level, its water runs a little below the land beside it.
     */
    | { change: 'channel'; path: Position[]; width: number; level?: number; straight?: boolean }
    | { change: 'close-channel'; path: Position[]; width: number }
    | { change: 'cover'; ring: Position[]; ground: GroundKind /** 0..1 */; trees: number }
  )

export interface EraCulture extends Claim {
  id: string
  name: string
  languages: string[]
  /** Short notes an artist or writer can work from. */
  clothing: string
  architecture: string
  livelihood: string
  beliefs?: string
}

export interface EraLife extends Claim {
  name: string
  latin?: string
  kind: 'plant' | 'animal'
  /** False for things that people expect but that weren't there yet, or were already gone. */
  present: boolean
  habitat?: string
}

export interface EraDef {
  id: string
  name: string
  /** First and last year it describes. 1250 BC is -1249. */
  years: [from: number, to: number]
  /** The year it was researched for. */
  year: number
  /** Circles it describes, in kilometers. */
  area: { at: Position; km: number }[]
  summary: string
  /** What people there used to write dates. The game's clock uses `reckoning`. */
  calendar: { reckoning: Calendar; local?: string } & Claim
  climate?: ClimateAnomaly & Claim
  /** Meters above today's sea level, land movement included. */
  seaLevel?: { meters: number } & Claim
  /** Share of farmable ground kept open for crops and grazing, 0..1. */
  farmland?: { share: number } & Claim
  /** Whether to take away modern landfill automatically. Turn it off where the low ground is natural. */
  landfill?: 'remove' | 'keep'
  edits?: EraEdit[]
  settlements?: EraSettlement[]
  roads?: EraRoad[]
  cultures?: EraCulture[]
  life?: EraLife[]
  technology?: { age: string; has: string[]; lacks: string[] } & Claim
  notes?: (Claim & { topic: string; text: string })[]
  sources: Source[]
}

const registry = new Map<string, EraDef>()

/** Every pack loaded so far. */
export const eraPacks = () => [...registry.values()]

const NEEDED = ['id', 'name', 'years', 'year', 'area', 'summary', 'calendar', 'sources'] as const

/** Describe a real place in a past time. Mistakes and unsupported claims are errors, so packs stay honest. */
export function defineEra(d: EraDef): EraDef {
  const missing = NEEDED.filter((k) => d[k] === undefined)
  if (missing.length)
    throw new Error(
      `Era pack "${d.id}" has no ${missing.join(', ')}. Complete examples are in packages/world/eras. If there is nothing to cite yet, write "sources: []".`,
    )
  const problems: string[] = []
  const known = new Set(d.sources.map((s) => s.id))
  const cultures = new Set((d.cultures ?? []).map((c) => c.id))
  const check = (what: string, c: Claim) => {
    if (!c.confidence) problems.push(`${what} doesn't say how sure it is. Add a confidence: high, medium, low, or invented.`)
    for (const s of c.sources ?? []) if (!known.has(s)) problems.push(`${what} cites "${s}", which isn't in sources. Add it or fix the id.`)
    if ((c.confidence === 'high' || c.confidence === 'medium') && !c.sources?.length)
      problems.push(`${what} claims ${c.confidence} confidence without a source. Cite one, or lower it to "low" or "invented".`)
  }
  const place = (what: string, p: Position) => {
    if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180)
      problems.push(`${what} has the position ${p.join(', ')}. Write latitude first, then longitude.`)
    else if (!within(d, p[0], p[1], 1.5))
      problems.push(`${what} at ${p.join(', ')} lies far outside the pack's area. Check the position or widen the area.`)
  }
  if (d.years[0] > d.years[1]) problems.push(`years run backward: ${d.years.join(' to ')}`)
  if (d.year < d.years[0] || d.year > d.years[1]) problems.push(`year ${d.year} is outside years ${d.years.join(' to ')}`)
  check('calendar', d.calendar)
  if (d.climate) check('climate', d.climate)
  if (d.seaLevel) check('seaLevel', d.seaLevel)
  if (d.farmland) check('farmland', d.farmland)
  if (d.technology) check('technology', d.technology)
  for (const s of d.settlements ?? []) {
    check(`settlement ${s.name}`, s)
    place(`settlement ${s.name}`, s.at)
    if (!cultures.has(s.culture)) problems.push(`settlement ${s.name} belongs to "${s.culture}", which isn't in cultures.`)
  }
  for (const r of d.roads ?? []) {
    check(`road ${r.name}`, r)
    for (const p of r.through) place(`road ${r.name}`, p)
    if (r.through.length < 2) problems.push(`road ${r.name} needs at least two points`)
  }
  for (const [i, e] of (d.edits ?? []).entries()) {
    check(`edit ${i + 1} (${e.change})`, e)
    const points = 'ring' in e ? e.ring : e.path
    for (const p of points) place(`edit ${i + 1} (${e.change})`, p)
    if ('ring' in e && e.ring.length < 3) problems.push(`edit ${i + 1} needs at least three corners`)
  }
  for (const c of d.cultures ?? []) check(`culture ${c.id}`, c)
  for (const l of d.life ?? []) check(`${l.kind} ${l.name}`, l)
  for (const n of d.notes ?? []) check(`note on ${n.topic}`, n)
  if (problems.length) throw new Error(`Era pack "${d.id}" has problems:\n  ${problems.join('\n  ')}`)
  registry.set(d.id, d)
  return d
}

const within = (d: EraDef, lat: number, lon: number, slack = 1) =>
  d.area.some((a) => geoDistance({ lat: a.at[0], lon: a.at[1] }, { lat, lon }) <= a.km * 1000 * slack)

/**
 * A year of the real Earth. Where a pack describes the place, its facts apply;
 * everywhere else, general rules about climate, sea level, and land use do.
 * Plain data, so workers and saves can hold it.
 */
export interface Era {
  year: number
  packs: EraDef[]
}

/** Today, as surveyed, with nothing taken away. */
export const PRESENT: Era = { year: 2021, packs: [] }

/**
 * The era of a place in a year. Uses every loaded pack that covers any of the
 * places in that year. Import a pack before calling this, for example
 * `import '@gf/world/eras/fuji-1700'`.
 */
export function eraFor(places: LatLon | LatLon[], year: number, packs: EraDef[] = eraPacks()): Era {
  const list = Array.isArray(places) ? places : [places]
  return { year, packs: packs.filter((p) => year >= p.years[0] && year <= p.years[1] && list.some((q) => within(p, q.lat, q.lon, 1.25))) }
}

/** The pack that describes a point, or null where only general rules apply. */
export const packAt = (era: Era, lat: number, lon: number) => era.packs.find((p) => within(p, lat, lon)) ?? null

// --- general rules for places without a pack ---

/** Read a value from a table of [year, value], with straight lines between. */
function between(table: readonly (readonly number[])[], year: number, column = 1): number {
  if (year <= table[0][0]) return table[0][column]
  for (let i = 1; i < table.length; i++) {
    const [a, b] = [table[i - 1], table[i]]
    if (year <= b[0]) return lerp(a[column], b[column], (year - a[0]) / (b[0] - a[0]))
  }
  return table[table.length - 1][column]
}

/**
 * World average temperature against 1990 to 2019, which the climate data
 * describes. Common Era from PAGES 2k (2019), ice age from Tierney et al. (2020).
 */
const WARMTH = [
  [-20000, -6.4],
  [-14000, -4.5],
  [-12700, -3],
  [-11000, -3.3],
  [-9500, -1.4],
  [-7000, -0.6],
  [-4000, -0.4],
  [-1000, -0.6],
  [0, -0.65],
  [1000, -0.68],
  [1250, -0.78],
  [1450, -0.95],
  [1600, -1.08],
  [1700, -1.12],
  [1815, -1.15],
  [1880, -0.95],
  [1910, -1.05],
  [1940, -0.65],
  [1975, -0.62],
  [2005, 0],
  [2025, 0.55],
] as const

/** How the climate differed, guessed from world averages. Winters and high northern latitudes swing the most. */
export function anomalyAt(era: Era, lat: number, lon: number): ClimateAnomaly {
  const pack = packAt(era, lat, lon)
  if (pack?.climate) return pack.climate
  const t = between(WARMTH, era.year)
  const far = smoothstep(15, 70, lat) * 0.9 + smoothstep(-25, -75, lat) * 0.5
  // The Sahara and Arabia were grassland until about 3500 BC, watered by a stronger monsoon.
  const green = smoothstep(-2200, -4500, era.year) * smoothstep(-11500, -9000, era.year)
  const sahara = smoothstep(33, 24, lat) * smoothstep(8, 14, lat) * smoothstep(-20, -14, lon) * smoothstep(60, 50, lon)
  return { winter: t * (1.05 + far), summer: t * (0.95 + far * 0.45), rain: 1 + 3.5 * green * sahara }
}

/** World sea level against today, in meters (Lambeck et al., 2014). */
const SEA = [
  [-19000, -130],
  [-14500, -112],
  [-12500, -78],
  [-9500, -56],
  [-7000, -24],
  [-6000, -13],
  [-5000, -6],
  [-4000, -3.2],
  [-2000, -1.1],
  [0, -0.35],
  [1000, -0.2],
  [1700, -0.28],
  [1900, -0.2],
  [2021, 0],
] as const

/**
 * Height of the sea against the land, compared with today. Where ice sheets
 * once pressed, the land still rises, so the old shore lies above today's. A
 * ring around them sinks, the East Coast of North America included.
 */
export function seaLevelAt(era: Era, lat: number, lon: number): number {
  const pack = packAt(era, lat, lon)
  if (pack?.seaLevel) return pack.seaLevel.meters
  const back = Math.min(2021 - era.year, 9000) / 1000
  if (back <= 0) return 0
  const near = (at: LatLon, km: number) => Math.exp(-0.5 * (geoDistance(at, { lat, lon }) / 1000 / km) ** 2)
  // Millimeters a year now. It was faster in the past, which the last factor allows for.
  const rise = 9 * near({ lat: 64, lon: 20 }, 460) + 11 * near({ lat: 58, lon: -78 }, 720) - 1.4 * near({ lat: 38, lon: -76 }, 620)
  return between(SEA, era.year) + rise * back * (1 + back * 0.08)
}

/** Share of farmable ground that was open: region, then [year, share]. After Kaplan et al. (2009) and HYDE. Rough. */
const OPENED: { box: [south: number, west: number, north: number, east: number]; shares: (readonly [number, number])[] }[] = [
  // Nile valley and delta.
  {
    box: [22, 29.5, 31.7, 33],
    shares: [
      [-5000, 0.05],
      [-3000, 0.35],
      [-1200, 0.55],
      [0, 0.7],
      [1500, 0.6],
      [1900, 0.9],
    ],
  },
  // Mesopotamia and the Levant.
  {
    box: [29, 34, 37.5, 49],
    shares: [
      [-7000, 0.03],
      [-3000, 0.35],
      [0, 0.55],
      [1500, 0.4],
      [1900, 0.6],
    ],
  },
  // Mediterranean Europe and Anatolia.
  {
    box: [34, -10, 44.5, 42],
    shares: [
      [-5000, 0.02],
      [-1000, 0.25],
      [100, 0.6],
      [700, 0.4],
      [1300, 0.65],
      [1850, 0.85],
    ],
  },
  // Britain, France, and the Low Countries.
  {
    box: [44.5, -11, 56, 8],
    shares: [
      [-4000, 0.02],
      [-1000, 0.2],
      [200, 0.45],
      [700, 0.35],
      [1300, 0.7],
      [1400, 0.6],
      [1700, 0.75],
      [1850, 0.92],
    ],
  },
  // Central and eastern Europe.
  {
    box: [44, 8, 56, 40],
    shares: [
      [-4000, 0.02],
      [0, 0.18],
      [700, 0.12],
      [1000, 0.25],
      [1300, 0.55],
      [1400, 0.45],
      [1700, 0.6],
      [1850, 0.82],
    ],
  },
  // Scandinavia, Scotland, and the Baltic.
  {
    box: [54, -11, 71, 32],
    shares: [
      [-3000, 0.01],
      [0, 0.1],
      [950, 0.25],
      [1300, 0.4],
      [1400, 0.28],
      [1700, 0.5],
      [1850, 0.8],
    ],
  },
  // Japan and Korea.
  {
    box: [30, 124, 42, 142],
    shares: [
      [-300, 0.02],
      [300, 0.15],
      [800, 0.3],
      [1200, 0.35],
      [1600, 0.5],
      [1720, 0.75],
      [1900, 0.85],
    ],
  },
  // The North China Plain and the lower Yangtze.
  {
    box: [28, 104, 41, 123],
    shares: [
      [-5000, 0.03],
      [-1500, 0.15],
      [0, 0.5],
      [750, 0.6],
      [1100, 0.7],
      [1700, 0.85],
    ],
  },
  // India.
  {
    box: [8, 68, 32, 90],
    shares: [
      [-3000, 0.03],
      [-500, 0.15],
      [500, 0.3],
      [1600, 0.45],
      [1900, 0.8],
    ],
  },
  // Mexico, Central America, and the Andes.
  {
    box: [-20, -106, 22, -68],
    shares: [
      [-2000, 0.03],
      [600, 0.25],
      [1500, 0.35],
      [1650, 0.12],
      [1900, 0.45],
    ],
  },
  // Eastern North America.
  {
    box: [25, -98, 49, -60],
    shares: [
      [1000, 0.01],
      [1500, 0.03],
      [1650, 0.02],
      [1750, 0.08],
      [1800, 0.2],
      [1850, 0.55],
      [1880, 0.85],
    ],
  },
]
const ELSEWHERE = [
  [-3000, 0],
  [0, 0.03],
  [1500, 0.08],
  [1700, 0.12],
  [1850, 0.35],
  [1950, 0.8],
] as const

/** Share of farmable ground kept open by people, 0..1. */
export function farmlandAt(era: Era, lat: number, lon: number): number {
  const pack = packAt(era, lat, lon)
  if (pack?.farmland) return pack.farmland.share
  let sum = 0
  let weight = 0
  for (const r of OPENED) {
    const [s, w, n, e] = r.box
    // Regions fade into each other over about a hundred kilometers.
    const inside = smoothstep(-1, 0.6, Math.min(lat - s, n - lat)) * smoothstep(-1.3, 0.8, Math.min(lon - w, e - lon))
    sum += inside * between(r.shares, era.year)
    weight += inside
  }
  const rest = Math.max(0, 1 - weight)
  return clamp((sum + rest * between(ELSEWHERE, era.year)) / (weight + rest), 0, 1)
}

/** How much of today's landfill was already there, 0..1. It took off with steam dredges and railways. */
export const landfillDone = (year: number) => smoothstep(1790, 1985, year) ** 1.3

/** Which calendar a place wrote its dates in. A few hundred exceptions are left out. */
export function calendarAt(era: Era, lat: number, lon: number): Calendar {
  const pack = packAt(era, lat, lon)
  if (pack) return pack.calendar.reckoning
  const { year } = era
  if (year < 1583) return 'julian'
  if (year > 1923) return 'gregorian'
  const inside = (s: number, w: number, n: number, e: number) => lat > s && lat < n && lon > w && lon < e
  // Britain and its colonies changed in 1752, Protestant northern Europe in 1700, Sweden in 1753, Russia in 1918, Greece in 1923.
  if (year < 1753 && (inside(50, -11, 61, 1.8) || inside(25, -90, 48, -60))) return 'julian'
  if (year < 1700 && (inside(54.5, 4, 71.5, 13) || inside(51, 7, 55, 15) || inside(52, 5.5, 53.6, 7))) return 'julian'
  if (year < 1754 && inside(55, 11, 70, 31)) return 'julian'
  if (year < 1919 && (inside(44, 28, 78, 180) || inside(41, 38, 60, 50))) return 'julian'
  if (year < 1924 && inside(34, 19.3, 44, 28)) return 'julian'
  return 'gregorian'
}

/** Meters from the middle of a settlement to its last houses, when a pack doesn't say. */
export const settlementRadius = (s: Pick<EraSettlement, 'radius' | 'population' | 'kind'>) =>
  s.radius ?? Math.max(35, Math.sqrt(((s.population / (s.kind === 'city' || s.kind === 'town' ? 150 : 45)) * 10_000) / Math.PI))
