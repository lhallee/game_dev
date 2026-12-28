/**
 * Look at real places, in any year, and bake them for a game.
 *
 *   pnpm world find Kyoto                                   where is it?
 *   pnpm world info "Mount Fuji" --year 1700                climate, daylight, terrain, cover, neighbors
 *   pnpm world preview Geirangerfjord --year 950 --size 20km
 *   pnpm world preview Rotterdam --year 1300 --beside 2021          two years side by side
 *   pnpm world profile Glencoe "Loch Leven"                 heights along a line
 *   pnpm world sites Geirangerfjord --year 950              where a village, a harbor, or a hilltop fight could go
 *   pnpm world sites --game my-game --around old-mill --for bluff,clearing --size 3km
 *   pnpm world bake "Mount Fuji" --year 1700 --width 30km --game my-game
 *   pnpm world bake Boston "New York" Norfolk --year 1700 --width 20km --zoom 12
 *   pnpm world verify                                       check the pipeline against known places
 *   pnpm world verify games/my-game/public/land/fuji        check a baked pack
 *
 * Quote names with spaces. Several places make a journey. Places can also be
 * "35.36, 138.73", "12 km north of Kyoto", or "between Boston and Providence".
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  anomalyAt,
  Climate,
  calendarAt,
  farmlandAt,
  formatDate,
  formatLatLon,
  formatYear,
  Gazetteer,
  geoBearing,
  geoDestination,
  geoDistance,
  seaLevelAt,
  sunTimes,
  toCalendar,
} from '../packages/world/src/geo/index.ts'
import { finestZoom, surveyMeters } from '../packages/world/src/geo/regions.ts'
import { DRY, GROUND_KINDS, type LandSource } from '../packages/world/src/source.ts'
import { siteKinds, surveyLand } from '../packages/world/src/survey/index.ts'
import { gameLand } from './lib/game-land.ts'
import { main, pickGame, root, UserError } from './lib/games.ts'
import { bakePack } from './lib/geo-bake.ts'
import { boxAround, drawMap, legendOf, statsOf, totalLength } from './lib/geo-preview.ts'
import { earthFor, landOf, parseLength, parseYear, type Setup, setUp, TOOL_ZOOMS } from './lib/geo-setup.ts'
import { saveMapSheet } from './lib/geo-sheet.ts'
import { verifyEarth, verifyPack } from './lib/geo-verify.ts'

// Node only uses the network proxy of cloud sessions when told to at startup.
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const r = spawnSync(process.execPath, process.argv.slice(1), {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  })
  process.exit(r.status ?? 1)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const km = (m: number) => (m < 10_000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString('en')} km`)
const clock = (h: number) => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`
const heading = (b: number) =>
  ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round((((b % 360) + 360) % 360) / 45) % 8]
const row = (label: string, text: string) => console.log(`${label.padEnd(11)} ${text}`)

main(async () => {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      year: { type: 'string' },
      beside: { type: 'string' },
      date: { type: 'string' },
      size: { type: 'string' },
      width: { type: 'string' },
      pixels: { type: 'string' },
      toward: { type: 'string' },
      length: { type: 'string' },
      zoom: { type: 'string' },
      pack: { type: 'string', multiple: true },
      seed: { type: 'string' },
      game: { type: 'string' },
      name: { type: 'string' },
      out: { type: 'string' },
      heights: { type: 'boolean' },
      near: { type: 'boolean' },
      for: { type: 'string' },
      count: { type: 'string' },
      around: { type: 'string' },
      streamed: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const [command, ...names] = positionals
  const commands: Record<string, () => Promise<number | void>> = { find, info, preview, profile, sites, bake, verify }
  if (!command || o.help) return usage()
  if (!commands[command]) throw new UserError(`No command "${command}". Try find, info, preview, profile, sites, bake, or verify.`)
  return commands[command]()

  async function find() {
    if (!names.length) throw new UserError('What should I find? Try: pnpm world find Kyoto')
    const words = names.join(' ')
    const g = await Gazetteer.load()
    const list = g.search(words, 8)
    if (list.length === 0) {
      const s = await setUp([words], {})
      row(s.title, `${formatLatLon(s.places[0], 4)}   ${s.places[0].region}`)
      return
    }
    for (const p of list)
      console.log(
        `${p.name.padEnd(26)} ${formatLatLon(p).padEnd(22)} ${p.kind.padEnd(10)} ${p.region}${p.size ? `, ${p.kind === 'mountain' ? `${p.size} m` : `${p.size.toLocaleString('en')} people`}` : ''}`,
      )
  }

  async function info() {
    const s = await setUp([names.join(' ')], o)
    const [p] = s.places
    const { lat, lon } = p
    const climate = await Climate.load()
    const anomaly = anomalyAt(s.era, lat, lon)
    const earth = await earthFor(s, { zooms: TOOL_ZOOMS })
    const reach = o.size ? parseLength(o.size, '--size') : 10_000
    const t = await earth.tile(-reach / 2, -reach / 2, reach, 256)
    const st = statsOf(t)
    const mid = 128 * 257 + 128
    const wet = t.water[mid] > DRY / 2 && t.water[mid] > t.heights[mid]
    const here = wet ? t.water[mid] : t.heights[mid]
    const y = climate.year(lat, lon, here, anomaly)
    const calendar = calendarAt(s.era, lat, lon)

    console.log(`${p.name}, ${formatYear(s.era.year)}`)
    row('Position', `${formatLatLon(p, 4)}${p.region ? `, ${p.region}` : ''}`)
    row(
      'Era',
      s.era.packs.length
        ? s.era.packs.map((e) => `${e.name} (${e.id}). ${e.summary}`).join('\n            ')
        : 'No era pack describes this. Everything below follows general rules.',
    )
    if (calendar === 'julian')
      row(
        'Calendar',
        `Julian. ${formatDate({ year: s.era.year, month: 1, day: 1, hour: 12, calendar })} there is ${formatDate(toCalendar({ year: s.era.year, month: 1, day: 1, hour: 12, calendar }, 'gregorian'))} in today's calendar.`,
      )
    row(
      'Climate',
      `${y.koppen}, ${y.biome.replace(/-/g, ' ')}. ${y.annualMean.toFixed(1)} °C and ${Math.round(y.annualRain)} mm a year. Compared with today: winter ${sign(anomaly.winter)} °C, summer ${sign(anomaly.summer)} °C.`,
    )
    row('', MONTHS.map((m) => m.padStart(5)).join(''))
    row('  °C', y.temperature.map((v) => v.toFixed(0).padStart(5)).join(''))
    row('  mm', y.rain.map((v) => v.toFixed(0).padStart(5)).join(''))
    row(
      '  snow cm',
      MONTHS.map((_, i) => (climate.snow(lat, lon, (i + 0.5) / 12, anomaly).depth(here) * 100).toFixed(0).padStart(5)).join(''),
    )
    for (const [month, name] of [
      [6, 'June'],
      [12, 'December'],
    ] as const) {
      const sun = sunTimes(lat, lon, { year: s.era.year, month, day: 21, hour: 12 })
      row(
        month === 6 ? 'Daylight' : '',
        `21 ${name}: ${sun.dayLength.toFixed(1)} h${sun.rise !== null && sun.set !== null ? `, ${clock(sun.rise)} to ${clock(sun.set)} by the sun` : ''}`,
      )
    }
    row(
      'Ground',
      `${wet ? 'Water' : GROUND_KINDS[t.kinds[mid]]} at ${here.toFixed(1)} m. Within ${km(reach / 2)}: ${st.low.toFixed(0)} to ${st.high.toFixed(0)} m, average ${st.mean.toFixed(0)} m, ${(st.steep * 100).toFixed(0)}% steeper than 35°.`,
    )
    row('Sea level', `${sign(seaLevelAt(s.era, lat, lon), 2)} m against today. Heights count from the sea of that year.`)
    row(
      'Cover',
      legendOf([t])
        .slice(0, 7)
        .map((l) => l.text)
        .join(', '),
    )
    row('Farmland', `about ${Math.round(farmlandAt(s.era, lat, lon) * 100)}% of ground that can be farmed`)
    row('Survey', `heights every ${surveyMeters(lat, lon)} m or better, up to zoom ${finestZoom(lat, lon)}`)
    const g = await Gazetteer.load()
    const near = g.near(lat, lon, 60_000, 9).filter((q) => q.distance > 300)
    if (near.length) row('Nearby', near.map((q) => `${q.name} (${q.kind}, ${km(q.distance)} ${heading(q.bearing)})`).join(', '))
    for (const e of s.era.packs)
      for (const c of e.settlements ?? [])
        if (geoDistance({ lat: c.at[0], lon: c.at[1] }, p) < 60_000)
          row('', `${c.name}: ${c.kind}, about ${c.population.toLocaleString('en')} people (${c.confidence})`)
  }

  async function preview() {
    const s = await setUp(names, o)
    const size = o.size ? parseLength(o.size, '--size') : null
    const pixels = Math.max(200, Math.min(1600, Number(o.pixels ?? (o.beside ? 640 : 900))))
    const setups: Setup[] = [
      s,
      ...(o.beside ? [{ ...(await setUp(names, { ...o, year: String(parseYear(o.beside)) })), title: s.title }] : []),
    ]
    const views = []
    for (const one of setups) {
      const earth = await earthFor(one, { zooms: TOOL_ZOOMS, cover: !o.streamed, keep: 60 })
      const box = boxAround(earth, one.places, size)
      const v = await drawMap(earth, box.center, box.size, pixels)
      const st = statsOf(v.tile)
      v.map.caption = `${setups.length > 1 ? `${formatYear(one.era.year)}: ` : ''}${st.low.toFixed(0)} to ${st.high.toFixed(0)} m above the sea${st.deepest > 0 ? `, water to ${st.deepest.toFixed(0)} m` : ''}, ${(st.steep * 100).toFixed(st.steep < 0.1 ? 1 : 0)}% steep`
      if (one.places.length > 1) {
        const per = v.map.metersPerPixel
        const line = one.places
          .map((p) => earth.frame.toWorld(p.lat, p.lon))
          .map((p) => ({ x: (p.x - box.center.x) / per + pixels / 2, y: (p.z - box.center.z) / per + pixels / 2 }))
        v.map.lines.push({ points: line, color: '#a8321f', width: 1.5, dashed: true })
        v.map.labels.unshift(...one.places.map((p, i) => ({ ...line[i], text: p.name, kind: 'town' as const, major: true, weight: 20 })))
      }
      views.push({ v, size: box.size, one })
    }
    const out = resolve(o.out ?? join(root, '.cache/maps', `${s.slug}-${setups.map((x) => x.era.year).join('-')}.png`))
    mkdirSync(dirname(out), { recursive: true })
    const span = views[0].size
    const packs = [...new Set(setups.flatMap((x) => x.era.packs))]
    await saveMapSheet(
      {
        title: `${s.title}, ${setups.map((x) => formatYear(x.era.year)).join(' and ')}`,
        subtitle: `${s.places.length > 1 ? `${km(totalLength(s.places))} long, ` : `${formatLatLon(s.places[0])}, `}${km(span)} across, north up${o.date ? `, on ${s.date && formatDate(s.date)}` : ''}`,
        maps: views.map((x) => x.v.map),
        legend: legendOf(views.map((x) => x.v.tile)),
        notes: [
          ...packs.map((e) => `Era pack ${e.id}: ${e.summary}`),
          ...(packs.length ? ['Dashed roads and anything marked low or invented in the pack are guesses.'] : []),
          ...(setups.some((x) => x.era.year < 1990)
            ? ['Coasts, cover, and reservoirs without a pack are worked out from general rules, not from old maps.']
            : []),
        ],
      },
      out,
    )
    console.log(out)
    for (const { v, one } of views)
      console.log(
        `${formatYear(one.era.year)}: ${v.map.caption?.replace(/^.*?: /, '')}. ${legendOf([v.tile])
          .slice(0, 6)
          .map((l) => l.text)
          .join(', ')}`,
      )
  }

  async function profile() {
    let path = names
    let length = 0
    if (names.length < 2) {
      if (!o.toward) throw new UserError('Name two places, or add --toward north --length 10km.')
      const s = await setUp(names, o)
      length = o.length ? parseLength(o.length, '--length') : 10_000
      const bearing =
        { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 }[
          o.toward.toLowerCase()
        ] ?? Number(o.toward)
      if (!Number.isFinite(bearing))
        throw new UserError(`--toward is "${o.toward}". Use a compass direction such as northeast, or degrees.`)
      const to = geoDestination(s.places[0], bearing, length)
      path = [names[0], `${to.lat.toFixed(6)}, ${to.lon.toFixed(6)}`]
    }
    const s = await setUp(path, o)
    const [a, b] = [s.places[0], s.places[s.places.length - 1]]
    length = geoDistance(a, b)
    const earth = await earthFor(s, { zooms: TOOL_ZOOMS })
    const COLUMNS = 100
    const ROWS = 18
    const [p, q] = [earth.frame.toWorld(a.lat, a.lon), earth.frame.toWorld(b.lat, b.lon)]
    const cell = length / COLUMNS
    const points: { h: number; water: number | null }[] = []
    for (let i = 0; i <= COLUMNS; i++) {
      const x = p.x + ((q.x - p.x) * i) / COLUMNS
      const z = p.z + ((q.z - p.z) * i) / COLUMNS
      const t = await earth.tile(x - cell / 2, z - cell / 2, cell, 2)
      points.push({ h: t.heights[4], water: t.water[4] > DRY / 2 && t.water[4] > t.heights[4] ? t.water[4] : null })
    }
    const tops = points.map((v) => v.water ?? v.h)
    const low = Math.min(...tops)
    const high = Math.max(...tops)
    const per = Math.max(1, high - low) / (ROWS - 1)
    console.log(`${a.name} to ${b.name}, ${formatYear(s.era.year)}: ${km(length)} ${heading(geoBearing(a, b))}`)
    for (let r = ROWS - 1; r >= 0; r--)
      console.log(
        `${(low + r * per).toFixed(0).padStart(6)} |${tops.map((v, i) => (v >= low + (r - 0.5) * per ? (points[i].water !== null ? '~' : '#') : ' ')).join('')}`,
      )
    let climb = 0
    let drop = 0
    for (let i = 1; i < tops.length; i++) tops[i] > tops[i - 1] ? (climb += tops[i] - tops[i - 1]) : (drop += tops[i - 1] - tops[i])
    const steepest = Math.max(...tops.slice(1).map((v, i) => Math.abs(v - tops[i]))) / cell
    console.log(`${' '.repeat(7)}0${km(length).padStart(COLUMNS)}`)
    console.log(
      `Lowest ${low.toFixed(0)} m, highest ${high.toFixed(0)} m, climbs ${climb.toFixed(0)} m and drops ${drop.toFixed(0)} m, steepest stretch ${Math.round(Math.atan(steepest) * 57.3)}° over ${km(cell)}, ${points.filter((v) => v.water !== null).length}% water`,
    )
  }

  async function sites() {
    const kinds = (o.for ?? 'village,harbor,summit,bluff,clearing').split(',').map((k) => {
      const kind = siteKinds.find((x) => x === k.trim().toLowerCase().replace(/s$/, '')) ?? siteKinds.find((x) => x === k.trim())
      if (!kind) throw new UserError(`"${k}" isn't something I can look for. Try ${siteKinds.join(', ')}.`)
      return kind
    })
    const count = Number(o.count ?? 3)
    const size = o.size ? parseLength(o.size, '--size') : 5000
    let [title, slug, land, center]: [string, string, LandSource, { x: number; z: number }] = [] as never
    if (o.game || !names.length) {
      const game = pickGame(o.game)
      const own = await gameLand(game, o.around)
      ;[title, slug, land, center] = [
        `${own.title}${own.around ? `, around ${own.around}` : ''}`,
        `${game.slug}-land`,
        own.land,
        own.center,
      ]
    } else {
      const s = await setUp(names, o)
      if (s.places.length > 1) throw new UserError('Look around one place at a time.')
      const earth = await earthFor(s, { zooms: TOOL_ZOOMS, keep: 60 })
      ;[title, slug, center] = [`${s.title}, ${formatYear(s.era.year)}`, `${s.slug}-${s.era.year}`, { x: 0, z: 0 }]
      land = landOf(earth)
    }
    const survey = await surveyLand(land, { ...center, reach: size / 2 })
    const found = (await Promise.all(kinds.map((k) => survey.find(k, { count })))).flat()
    console.log(`${title}, ${km(size)} across`)
    const { frame } = land
    for (const [i, s] of found.entries()) {
      if (s.kind !== found[i - 1]?.kind) console.log(`\n${s.kind}`)
      const spot = frame ? formatSpot(frame.toGeo(s.x, s.z)) : `[${s.x}, ${s.z}]`
      console.log(`${String(i + 1).padStart(3)}  ${spot.padEnd(frame ? 34 : 16)} ${s.score.toFixed(2)}  ${s.about}`)
    }
    for (const k of kinds)
      if (!found.some((s) => s.kind === k)) console.log(`\n${k}\n     nothing here is good enough. Try a larger --size.`)

    const pixels = Math.max(200, Math.min(1600, Number(o.pixels ?? 900)))
    const { map, tile } = await drawMap(land, center, size, pixels)
    const at = (p: { x: number; z: number }) => ({
      x: (p.x - center.x + size / 2) / map.metersPerPixel,
      y: (p.z - center.z + size / 2) / map.metersPerPixel,
    })
    map.labels.unshift(
      ...found.map((s, i) => ({ ...at(s), text: `${i + 1} ${s.kind}`, kind: 'town' as const, major: true, weight: 90 - i })),
    )
    const out = resolve(o.out ?? join(root, '.cache/maps', `${slug}-sites.png`))
    mkdirSync(dirname(out), { recursive: true })
    await saveMapSheet(
      {
        title,
        subtitle: `${km(size)} across, north up`,
        maps: [map],
        legend: legendOf([tile]),
        notes: found.map((s, i) => `${i + 1}. ${s.about}`),
      },
      out,
    )
    console.log(`\n${out}`)
  }

  async function bake() {
    const s = await setUp(names, o)
    const width = parseLength(o.width ?? '20km', '--width')
    const zoom = o.zoom ? Number(o.zoom) : s.places.length > 1 ? 12 : 13
    if (!Number.isInteger(zoom) || zoom < 9 || zoom > 13)
      throw new UserError('--zoom takes 9 to 13. 13 has about 12 m per pixel, and each step down doubles that.')
    const name = o.name ?? s.slug
    const out = resolve(o.out ?? (o.game ? join(pickGame(o.game).dir, 'public/land', name) : join(root, '.cache/land', name)))
    const earth = await earthFor(s, { zooms: TOOL_ZOOMS })
    const started = Date.now()
    console.log(
      `Baking ${s.title} in ${formatYear(s.era.year)}, ${km(width)} wide${s.places.length > 1 ? ` and ${km(totalLength(s.places))} long` : ''}`,
    )
    const r = await bakePack(earth, { name, path: s.places, width, zoom, heights: !!o.heights, far: !o.near }, out, (line) =>
      console.log(`  ${line}`),
    )
    console.log(
      `${out}\n${r.info.files.length} files, ${(r.bytes / 1e6).toFixed(2)} MB (${Object.entries(r.byType)
        .map(([k, v]) => `${k} ${(v / 1e6).toFixed(2)}`)
        .join(', ')}), in ${Math.round((Date.now() - started) / 1000)} s`,
    )
    const at =
      s.places.length === 1
        ? `placeFrame({ lat: ${s.places[0].lat}, lon: ${s.places[0].lon} })`
        : `routeFrame([${s.places.map((p) => `{ lat: ${p.lat}, lon: ${p.lon} }`).join(', ')}])`
    console.log(`Use it:  earthSource({ frame: ${at}, era: ${s.era.year}, packs: 'land/${name}' })`)
  }

  async function verify() {
    return names.length ? verifyPack(names[0], console.log) : verifyEarth(console.log)
  }
})

/** A position the way a game's content writes it. Five digits are about a meter. */
const formatSpot = (p: { lat: number; lon: number }) => `{ lat: ${p.lat.toFixed(5)}, lon: ${p.lon.toFixed(5)} }`

const sign = (v: number, digits = 1) => (v > 0 ? `+${v.toFixed(digits)}` : v.toFixed(digits))

function usage() {
  console.log(`pnpm world find <name>
pnpm world info <place> [--year 950]
pnpm world preview <place> [more places] [--year 950] [--beside 2021] [--size 20km] [--date 12-21] [--pixels 900] [--out map.png]
pnpm world profile <from> <to> [--year 950]        or: profile <from> --toward north --length 10km
pnpm world sites <place> [--for village,harbor,summit] [--size 5km] [--count 3] [--year 950]     or: sites --game <slug> [--around <place id>]
pnpm world bake <place> [more places] --year 950 --width 30km [--game <slug>] [--zoom 13] [--heights] [--near]
pnpm world verify [folder]

Years: 950, "1250 BC". Quote names with spaces. Several places make a journey.
--pack file.ts   use the eras this file defines or imports, as a game does, instead of the factory's samples
--heights        bake heights too, so the game needs no network for them
--near           leave out the coarse surroundings
--streamed       preview what players see without a baked pack`)
}
