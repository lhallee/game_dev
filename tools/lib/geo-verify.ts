import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { earthSource, eraFor, geoDistance, placeFrame, routeFrame } from '../../packages/world/src/geo/index.ts'
import { LandPack } from '../../packages/world/src/geo/pack.ts'
import { DRY } from '../../packages/world/src/source.ts'
import { readCover } from './geo-cover.ts'
import { diskFetcher } from './geo-node.ts'

type Log = (line: string) => void

/** Points with well-known heights, in meters. Surveys see squares about 30 m wide, so the sharpest summits come out low. */
const HEIGHTS: [name: string, lat: number, lon: number, height: number, within: number][] = [
  ['Mount Fuji, summit', 35.3606, 138.7274, 3776, 30],
  ['Mount Everest, summit', 27.9882, 86.925, 8849, 110],
  ['Bidean nam Bian above Glencoe', 56.643, -5.0297, 1150, 45],
  ['Dalsnibba above Geiranger', 62.0489, 7.2706, 1476, 20],
  ['Badwater Basin, Death Valley', 36.2461, -116.8186, -85, 5],
  ['Highland Light, Cape Cod', 42.0395, -70.062, 40, 8],
  ['Grand Canyon, Bright Angel Point', 36.1929, -112.0488, 2480, 45],
]

/** Water that should be there, or shouldn't, in a given year. `level` is the height of its surface. */
const WATERS: [name: string, lat: number, lon: number, year: number, wet: boolean, level?: number][] = [
  ['Geirangerfjord', 62.1105, 7.105, 2021, true, 0],
  ['Boston Harbor', 42.345, -71.02, 1666, true, 0],
  ['New York Harbor', 40.67, -74.04, 1666, true, 0],
  ['Chesapeake Bay', 38.5, -76.42, 1666, true, 0],
  ['Beacon Hill, Boston', 42.3582, -71.0637, 1666, false],
  ['Lower Manhattan, Broadway', 40.7105, -74.0095, 1666, false],
  ['Cape Cod Canal', 41.7605, -70.5715, 2021, true, 0],
  ['Cape Cod Canal, before it was dug', 41.7605, -70.5715, 1666, false],
  ['Suez Canal', 30.87, 32.3161, 2021, true, 0],
  ['Suez Canal, before it was dug', 30.87, 32.3161, 1800, false],
  ['Flevoland', 52.46, 5.5, 2021, false],
  ['Flevoland, before it was drained', 52.46, 5.5, 1900, true, 0],
  ['Lake Titicaca', -15.8, -69.4, 2021, true, 3812], // swings by a few meters,
  ['Dead Sea, as of the survey in 2000', 31.55, 35.48, 2021, true, -413],
  ['Fontana Lake, before the dam', 35.4475, -83.72, 1800, false],
]

/** Check the whole pipeline against facts about real places. Downloads about 40 MB the first time. */
export async function verifyEarth(log: Log): Promise<number> {
  let failures = 0
  const report = (ok: boolean, line: string) => {
    if (!ok) failures++
    log(`${ok ? 'ok  ' : 'FAIL'} ${line}`)
  }
  const fetch = diskFetcher()

  for (const [name, a, b, km] of [
    ['Boston to Miami', { lat: 42.3601, lon: -71.0589 }, { lat: 25.7617, lon: -80.1918 }, 2019],
    ['Kyoto to Tokyo', { lat: 35.0116, lon: 135.7681 }, { lat: 35.6762, lon: 139.6503 }, 364],
  ] as const) {
    const frame = routeFrame([a, b])
    const [p, q] = [frame.toWorld(a.lat, a.lon), frame.toWorld(b.lat, b.lon)]
    const flat = Math.hypot(p.x - q.x, p.z - q.z)
    const real = geoDistance(a, b)
    report(
      Math.abs(flat / real - 1) < 0.001 && Math.abs(real / 1000 - km) < km * 0.01,
      `${name}: ${(real / 1000).toFixed(1)} km on the globe, ${(flat / 1000).toFixed(1)} km in the world`,
    )
  }

  const sample = async (lat: number, lon: number, year: number) => {
    const earth = earthSource({ frame: placeFrame({ lat, lon }), era: eraFor({ lat, lon }, year, []), fetch, cover: readCover })
    const t = await earth.tile(-32, -32, 64, 32)
    const i = 16 * 33 + 16
    return {
      height: t.heights[i],
      high: Math.max(...t.heights),
      water: t.water[i] > DRY / 2 && t.water[i] > t.heights[i] ? t.water[i] : null,
    }
  }
  for (const [name, lat, lon, height, within] of HEIGHTS) {
    const s = await sample(lat, lon, 2021)
    // A published summit is the top of a rock. Take the highest ground within 30 m.
    const h = height > 1000 ? s.high : s.height
    report(Math.abs(h - height) <= within, `${name}: ${h.toFixed(1)} m, should be ${height} ± ${within}`)
  }
  for (const [name, lat, lon, year, wet, level] of WATERS) {
    const s = await sample(lat, lon, year)
    const ok = wet ? s.water !== null && Math.abs(s.water - (level ?? 0)) < (level && Math.abs(level) > 1 ? 4 : 0.06) : s.water === null
    report(
      ok,
      `${name}, ${year}: ${s.water === null ? `dry, ${s.height.toFixed(1)} m` : `water at ${s.water.toFixed(2)} m, ${(s.water - s.height).toFixed(1)} m deep`}`,
    )
  }

  for (const [name, lat, lon, year] of [
    ['Geiranger', 62.1, 7.2, 950],
    ['Boston', 42.36, -71.05, 1666],
  ] as const) {
    const source = () => earthSource({ frame: placeFrame({ lat, lon }), era: year, fetch, cover: readCover })
    const [a, b] = [source(), source()]
    for (const size of [32, 512, 8192]) {
      const cells = 64
      const [t, u] = [await a.tile(0, 0, size, cells), await b.tile(size, 0, size, cells)]
      let worst = 0
      for (let i = 0; i <= cells; i++) worst = Math.max(worst, Math.abs(t.heights[i * (cells + 1) + cells] - u.heights[i * (cells + 1)]))
      report(worst < 0.01, `${name}, ${size} m squares meet within ${(worst * 1000).toFixed(1)} mm`)
    }
  }
  log(failures === 0 ? 'All good.' : `${failures} checks failed.`)
  return failures === 0 ? 0 : 1
}

/** Check that a baked pack is complete and readable. */
export async function verifyPack(folder: string, log: Log): Promise<number> {
  const base = resolve(folder)
  const read = async (url: string) => (existsSync(url) ? new Uint8Array(readFileSync(url)) : null)
  const pack = await LandPack.open(base, read)
  const { info } = pack
  let bytes = statSync(join(base, 'index.json')).size
  let problems = 0
  const counts = { g: 0, s: 0, h: 0 }
  for (const f of info.files) {
    const file = join(base, `${f}.bin`)
    if (!existsSync(file)) {
      log(`FAIL ${f}.bin is missing`)
      problems++
      continue
    }
    bytes += statSync(file).size
    const [z, rest] = f.split('/')
    const [fx, fy] = rest.split('-').map(Number)
    for (let y = fy * 4; y < fy * 4 + 4; y++)
      for (let x = fx * 4; x < fx * 4 + 4; x++) {
        const g = await pack.ground(Number(z), x, y)
        if (g) {
          counts.g++
          if (g.kind.some((k) => k > 20)) {
            log(`FAIL ground ${z}/${x}/${y} has unknown kinds`)
            problems++
          }
        }
        const h = await pack.heights(Number(z), x, y)
        if (h) {
          counts.h++
          if (h.some((v) => !(v > -12_000 && v < 9000))) {
            log(`FAIL heights ${z}/${x}/${y} are out of range`)
            problems++
          }
        }
        if (x % 2 === 0 && y % 2 === 0 && (await pack.streams(Number(z), x / 2, y / 2))) counts.s++
      }
  }
  log(
    `${info.name}, year ${info.year}${info.eras.length ? `, ${info.eras.join(' and ')}` : ''}: ${counts.g} squares of ground at zoom ${info.zooms.join(', ')}, ${counts.s} of streams, ${counts.h} of heights, ${info.roads.length} stretches of road`,
  )
  log(`${info.files.length} files, ${(bytes / 1e6).toFixed(2)} MB`)
  log(problems === 0 ? 'All good.' : `${problems} problems. Bake it again.`)
  return problems === 0 ? 0 : 1
}
