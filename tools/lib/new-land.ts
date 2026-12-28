import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { smoothstep } from '../../packages/core/src/index.ts'
import {
  anomalyAt,
  Climate,
  calendarAt,
  formatDate,
  formatYear,
  type GameDate,
  sunTimes,
  toCalendar,
} from '../../packages/world/src/geo/index.ts'
import { DRY, type LandSource, type LandTile } from '../../packages/world/src/source.ts'
import { bearingBetween, directionOf, type LandSurvey, type Site, surveyLand, type Way } from '../../packages/world/src/survey/index.ts'
import { townCustoms } from '../../packages/world/src/towns/index.ts'
import type { LatLon } from '../../packages/world/src/types.ts'
import type { WaterName } from '../../packages/world/src/water/look.ts'
import { root, UserError } from './games.ts'
import { bakePack } from './geo-bake.ts'
import { drawMap, legendOf } from './geo-preview.ts'
import { earthFor, landOf, type Setup, type SetupOptions, setUp, TOOL_ZOOMS } from './geo-setup.ts'
import { saveMapSheet } from './geo-sheet.ts'

type Spot = { x: number; z: number }

/** A real place and year, and where in it the starter's story can happen. */
export interface NewLand {
  setup: Setup
  /** The place, as it was asked for. */
  title: string
  earth: Awaited<ReturnType<typeof earthFor>>
  /** Folder of the baked land, inside the game's `public/land`. */
  name: string
  /** The first day, in the calendar people there went by. */
  date: Omit<GameDate, 'hour'>
  /** When the story begins, a while after sunrise. */
  hour: number
  /** Compass degrees from the village toward the road. */
  facing: number
  houses: string
  /** Whether nobody chose the houses. */
  guessed: boolean
  /** What the sea looks like. Null if there is none near. */
  sea: WaterName | null
  spots: Record<'village' | 'road' | 'hill', { at: LatLon; about: string }>
  /** What to tell the person who started the game. */
  report: string[]
}

export interface NewLandOptions extends SetupOptions {
  place: string
  houses?: string
}

const round = (v: number, digits: number) => Number(v.toFixed(digits))
/** Five digits are about a meter. */
export const spotText = (p: LatLon) => `{ lat: ${round(p.lat, 5)}, lon: ${round(p.lon, 5)} }`

/** Find ground for a village, a hill to climb, and the road between them, near a real place. */
export async function chooseLand(o: NewLandOptions, say: (line: string) => void): Promise<NewLand> {
  if (o.houses && !townCustoms.styles.includes(o.houses))
    throw new UserError(`Nobody builds "${o.houses}" yet. Towns can have ${townCustoms.styles.join(', ')}.`)
  const setup = await setUp([o.place], { ...o, date: o.date ?? '9-10' })
  const earth = await earthFor(setup, { zooms: TOOL_ZOOMS, keep: 60 })
  const land = landOf(earth)
  const [place] = setup.places
  // "Lofoten, Norway" says more than the name alone. Coordinates don't.
  const title = /^[-\d]/.test(o.place.trim()) ? [place.name, place.region].filter(Boolean).join(', ') : o.place.trim()
  const { year } = setup.era
  const { month, day } = setup.date as NonNullable<Setup['date']>
  const geo = (p: Spot) => earth.frame.toGeo(p.x, p.z)

  say(`Looking for a place to live and a hill to climb near ${place.name}`)
  const towns = setup.era.packs
    .flatMap((p) => p.settlements ?? [])
    .map((s) => ({ ...s, ...earth.frame.toWorld(s.at[0], s.at[1]) }))
    .sort((a, b) => gap(a, MIDDLE) - gap(b, MIDDLE))
  const found = await findStart(
    land,
    towns.filter((t) => gap(t, MIDDLE) < 12_000),
  )
  if (!found)
    throw new UserError(
      `There is no level, dry ground with a hill in reach within 12 km of ${place.name}. Try a place nearby: pnpm world sites ${JSON.stringify(o.place)} --size 20km`,
    )
  const { village, hill, road, length, climb, known } = found

  const calendar = calendarAt(setup.era, place.lat, place.lon)
  const noon: GameDate = { year, month, day, hour: 12, calendar }
  const sun = sunTimes(geo(village).lat, geo(village).lon, noon)
  // Two hours after sunrise the light is still low and warm, but hills and houses no longer keep the village dark.
  const hour = sun.rise !== null ? Math.min(11, Math.max(5, Math.round((sun.rise + 2) * 2) / 2)) : sun.dayLength === 0 ? 11.5 : 7.5
  const climate = await Climate.load()
  // How people build in the next town says more than the weather does.
  const near = known ?? towns.filter((t) => townCustoms.styles.includes(t.style))[0]
  const weather = climate.year(place.lat, place.lon, village.y, anomalyAt(setup.era, place.lat, place.lon))
  const guess = near?.style ?? housesFor(weather, year)
  const houses = o.houses ?? (townCustoms.styles.includes(guess) ? guess : 'cottage')

  const map = join(root, '.shots', `${setup.slug}-${year}-start.png`)
  await drawStart(land, setup, found, map)
  const facing = Math.round(bearingBetween(village, road))
  return {
    setup,
    title,
    earth,
    name: setup.slug,
    date: { year, month, day, calendar },
    hour,
    facing,
    houses,
    guessed: !o.houses && !near,
    sea: seaFor(weather, await land.tile(village.x - 8192, village.z - 8192, 16_384, 64)),
    spots: {
      village: { at: geo(village), about: known ? `Where the era pack has "${known.name}". ${village.about}` : village.about },
      road: { at: geo(road), about: `${Math.round(length / 10) * 10} m of road lead from the village to the hill. This is about halfway.` },
      hill: { at: geo(hill), about: hill.about },
    },
    report: [
      `Village   ${known ? `${known.name}. ` : ''}${village.about}`,
      `Hill      ${hill.about}`,
      `Road      ${Math.round(length / 10) * 10} m, ${directionOf(facing)} from the village, and ${Math.round(climb)} m up`,
      `Light     ${sun.rise === null ? (sun.dayLength === 0 ? 'the sun doesn’t rise that day' : 'the sun doesn’t set that day') : `the sun rises at ${clock(sun.rise)}`}, and the story begins at ${clock(hour)}`,
      ...(calendar === 'julian'
        ? [`Calendar  Julian, as people there used it. Their ${formatDate(noon)} is our ${formatDate(toCalendar(noon, 'gregorian'))}`]
        : []),
      `Houses    ${houses}${o.houses || known ? '' : near ? `, as in ${near.name}. --houses picks another` : ', a guess from the climate. --houses picks another'}`,
      `Map       ${map}`,
    ],
  }
}

const clock = (h: number) => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`

/** A settlement that an era pack describes. */
interface Known extends Spot {
  name: string
  style: string
}
interface Start {
  /** The settlement that was really there. */
  known?: Known
  village: Site
  hill: Site
  road: Spot
  /** Meters along the road, and up it. */
  length: number
  climb: number
  /** How good a first climb it is. About 1 at best, and below 0 for a poor one. */
  climbWorth: number
}

const MIDDLE: Spot = { x: 0, z: 0 }
/** Good enough to stop looking: ground a village would choose, and a climb someone would start a story with. */
const [FINE_VILLAGE, FINE_CLIMB] = [0.6, 0.35]

/** A town that was really there, or else good ground near the place, and farther out only if there's none. */
async function findStart(land: LandSource, towns: Known[]): Promise<Start | null> {
  let best: { start: Start; worth: number } | null = null
  const offer = (start: Start | null, village: number): boolean => {
    if (!start) return false
    const worth = village + start.climbWorth
    if (!best || worth > best.worth) best = { start, worth }
    return village >= FINE_VILLAGE && start.climbWorth >= FINE_CLIMB
  }
  for (const known of towns.slice(0, 2)) {
    const survey = await surveyLand(land, { x: known.x, z: known.z, reach: 2600 })
    // So close that the story's village takes the place of the one in the era pack. Whoever settled there knew the ground.
    const [village] = await survey.find('village', { near: known, within: 80, radius: 50, count: 1 })
    const start = village ? await climbFrom(survey, village) : null
    if (start) offer({ ...start, known }, 0.8)
    if (start && start.climbWorth >= 0) return { ...start, known }
  }
  for (const reach of [2600, 6000, 12_000]) {
    const survey = await surveyLand(land, { ...MIDDLE, reach })
    const villages = await survey.find('village', { count: 5, near: MIDDLE, within: reach })
    // People name a place because they want to be there.
    const wish = (s: Site) => s.score - (0.25 * gap(s, MIDDLE)) / 2600
    for (const village of villages.sort((a, b) => wish(b) - wish(a))) {
      if (village.score < FINE_VILLAGE && best) continue
      if (towns.some((t) => gap(t, village) < 400)) continue
      if (offer(await climbFrom(survey, village), village.score)) return (best as unknown as { start: Start }).start
    }
  }
  return (best as { start: Start } | null)?.start ?? null
}

/** The best hill for a first climb from a village, and a level spot halfway up the road. */
async function climbFrom(survey: LandSurvey, village: Site): Promise<Start | null> {
  // Ten minutes of walking is a journey and two are a corridor. Nobody wants to begin with a mountain, either.
  const worth = (hill: Site, length: number) => {
    const climb = hill.y - village.y
    return hill.score - 0.5 * smoothstep(900, 2600, length) - 0.6 * smoothstep(160, 420, climb) - 0.3 * smoothstep(30, 8, climb)
  }
  let best: Start | null = null
  for (const [beyond, within] of [
    [450, 1300],
    [350, 2400],
  ]) {
    const query = { near: village, beyond, within, count: 5, apart: 120 }
    const hills = [...(await survey.find('summit', query)), ...(await survey.find('bluff', query))]
      .map((hill) => ({ hill, hope: worth(hill, gap(hill, village)) }))
      .sort((a, b) => b.hope - a.hope)
    for (const { hill, hope } of hills.slice(0, 5)) {
      // A road is never shorter than the straight line, so nothing further down the list can win anymore.
      if (best && best.climbWorth >= hope) break
      const way = await survey.way(village, hill)
      if (!way || way.wet > 12 || way.steepest > 0.75) continue
      const climbWorth = worth(hill, way.length)
      if (!best || climbWorth > best.climbWorth)
        best = { village, hill, road: halfway(way, village, hill), length: way.length, climb: hill.y - village.y, climbWorth }
    }
    if (best && best.climbWorth >= FINE_CLIMB) break
  }
  return best
}

/** Somewhere in the middle of a road, where it's most level. */
function halfway({ points }: Way, from: Spot, to: Spot): Spot {
  // Points are about six meters apart. Compare how steep the road is around each.
  const steep = (i: number) => {
    const [a, b] = [points[Math.max(0, i - 5)], points[Math.min(points.length - 1, i + 5)]]
    return Math.abs(b.y - a.y) / Math.max(1, gap(a, b))
  }
  let best = Math.floor(points.length / 2)
  for (let i = Math.floor(points.length * 0.35); i < points.length * 0.65; i++)
    if (Math.min(gap(points[i], from), gap(points[i], to)) > 150 && steep(i) < steep(best) - 0.01) best = i
  return points[best]
}
const gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)

/** What people build where nobody has described a town: whatever the ground and the climate give them. A start, not history. */
function housesFor(y: ReturnType<Climate['year']>, year: number): string {
  if (y.wetness < 0.35) return 'adobe-house'
  if (y.coldest > 17) return 'stilt-house'
  if (y.warmest < 10 || y.biome === 'tundra' || y.biome === 'ice') return 'turf-house'
  if (y.coldest < 0.5 || y.biome === 'boreal') return year >= 1650 ? 'plank-house' : 'log-cabin'
  return 'cottage'
}

/**
 * What the sea near a place looks like, or null without one. Over a steep
 * bottom, in warm water, and off dry land it's clear. Low, rainy land gives it
 * silt and plankton. A start, not a survey.
 */
export function seaFor(y: ReturnType<Climate['year']>, around: LandTile): WaterName | null {
  let [sea, land, height] = [0, 0, 0]
  for (let i = 0; i < around.heights.length; i++) {
    if (around.water[i] > DRY / 2 && around.water[i] < 1) sea++
    else {
      land++
      height += Math.max(0, around.heights[i])
    }
  }
  if (sea < around.heights.length * 0.01) return null
  if (y.coldest > 20) return 'tropical'
  return height / Math.max(1, land) < 90 && !/^(Cs|B)/.test(y.koppen) ? 'coastal' : 'sea'
}

async function drawStart(land: LandSource, setup: Setup, s: Start, out: string) {
  const center = { x: (s.village.x + s.hill.x) / 2, z: (s.village.z + s.hill.z) / 2 }
  const size = Math.max(2400, gap(s.village, s.hill) * 2.2)
  const { map, tile } = await drawMap(land, center, size, 900)
  const mark = (p: Spot, text: string, weight: number) => ({
    x: (p.x - center.x + size / 2) / map.metersPerPixel,
    y: (p.z - center.z + size / 2) / map.metersPerPixel,
    text,
    kind: 'town' as const,
    major: true,
    weight,
  })
  map.labels.unshift(mark(s.village, 'Village', 99), mark(s.hill, 'Hill', 98), mark(s.road, 'Road', 97))
  mkdirSync(dirname(out), { recursive: true })
  await saveMapSheet(
    {
      title: `${setup.title}, ${formatYear(setup.era.year)}`,
      subtitle: `${(size / 1000).toFixed(1)} km across, north up`,
      maps: [map],
      legend: legendOf([tile]),
      notes: [`Village: ${s.village.about}`, `Hill: ${s.hill.about}`],
    },
    out,
  )
}

/** The game's `src/world.ts`. `packs` once the land has been baked. */
export function worldFile(l: NewLand, packs: boolean): string {
  const [place] = l.setup.places
  const { year, month, day, calendar } = l.date
  const known = l.setup.era.packs.length > 0
  const source = ['frame', 'era: date.year', 'date', ...(packs ? [`packs: 'land/${l.name}'`] : [])]
  return `import type { WorldDef } from '@gf/kit'
import { earthSource, type GameDate, placeFrame } from '@gf/world'
${known ? `// What is known about this place in that year: ${l.setup.era.packs.map((p) => p.id).join(', ')}.\nimport '@gf/world/eras'\n` : ''}
/**
 * ${l.title}, in ${formatYear(year)}, at true scale.
 * ${known ? 'Its towns, coast, and fields come from an era pack.' : 'Its coast and forests follow general rules. For towns that stood there and\n * shores that have moved, write an era pack: docs/WORLD.md says how.'}
 */
const frame = placeFrame({ lat: ${round(place.lat, 5)}, lon: ${round(place.lon, 5)} })
${calendar === 'julian' ? '// In the Julian calendar, which people there still went by.\n' : ''}const date: GameDate = { year: ${year}, month: ${month}, day: ${day}, hour: ${l.hour}${calendar === 'julian' ? ", calendar: 'julian'" : ''} }

export const world: WorldDef = {
  land: earthSource({ ${source.join(', ')} }),
  date,
  hour: date.hour,
  facing: ${l.facing},
  weather: 'climate',
${l.sea && l.sea !== 'sea' ? `  // A guess from the climate and the lie of the land.\n  water: { sea: '${l.sea}' },\n` : ''}  ${l.guessed ? '// A guess from the climate. Find out what people built here.\n  ' : ''}towns: { style: '${l.houses}' },
  roads: [{ id: 'old-road', name: 'The Old Road', through: ['hollowmere', 'old-road', 'bell-hill'] }],
}

/**
 * Where the story happens. Everything else counts from these. To find other
 * spots: \`pnpm world sites --game <slug>\`.
 */
export const spots = {
  // ${l.spots.village.about}
  village: ${spotText(l.spots.village.at)},
  // ${l.spots.road.about}
  road: ${spotText(l.spots.road.at)},
  // ${l.spots.hill.about}
  hill: ${spotText(l.spots.hill.at)},
} as const
`
}

/** Save the land around the village with the game, so nothing near it has to be downloaded while playing. */
export async function bakeLand(l: NewLand, gameDir: string, width: number, say: (line: string) => void) {
  const { bytes } = await bakePack(
    l.earth,
    { name: l.name, path: [l.spots.village.at], width, zoom: 13, heights: true, far: true },
    join(gameDir, 'public/land', l.name),
    say,
  )
  return bytes
}
