import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { CLIMATE_CREDIT, COVER_CREDIT, ELEVATION_CREDIT, PLACES_CREDIT } from '../../packages/world/src/geo/credits.ts'
import type { EarthCore, EarthSpec } from '../../packages/world/src/geo/earth-core.ts'
import { mercToGeo, mercU, mercV, pixelSize, TILE } from '../../packages/world/src/geo/mercator.ts'
import { type PackEntry, type PackInfo, writePack } from '../../packages/world/src/geo/pack.ts'
import { finestZoom } from '../../packages/world/src/geo/regions.ts'
import { GROUND_KINDS } from '../../packages/world/src/source.ts'
import type { LatLon } from '../../packages/world/src/types.ts'
import type { BakeJob } from './geo-bake-worker.ts'
import { distanceToPath, TOOL_ZOOMS } from './geo-setup.ts'

export interface BakePlan {
  name: string
  /** One point for a region, several for a journey. */
  path: LatLon[]
  /** Meters across: the side of a region's square, or the breadth of the strip along a journey. */
  width: number
  /** Finest zoom of ground. 13 has about 12 m per pixel, 12 about 25 m. */
  zoom: number
  /** Include heights, so nothing has to be streamed. */
  heights: boolean
  /** Also cover the surroundings coarsely, out to the horizon. */
  far: boolean
}

/**
 * Coarser land around the baked area, out to the horizon: how many meters past
 * it each zoom reaches. From a high place that is a hundred kilometers off, and
 * a game loads the whole of any square that begins before it. `round` is how
 * finely heights are kept there, in meters. Nobody gets close enough to tell.
 */
const RINGS = [
  { zoom: 11, past: 25_000, round: 0.5 },
  { zoom: 9, past: 110_000, round: 1 },
  { zoom: 7, past: 145_000, round: 2 },
]

/** Whether a map square of `side` meters around a point lies near enough. A region is a square itself, so its corners count. The horizon is round. */
function near(path: LatLon[], reach: number, at: LatLon, side: number, round: boolean): boolean {
  if (path.length > 1) return distanceToPath(path, at) < reach + side * 0.71
  const [home] = path
  const across = Math.abs(at.lon - home.lon) * 111_320 * Math.cos((at.lat * Math.PI) / 180)
  const along = Math.abs(at.lat - home.lat) * 110_900
  if (!round) return Math.max(across, along) < reach * 1.005 + side / 2
  return Math.hypot(Math.max(0, across - side / 2), Math.max(0, along - side / 2)) < reach * 1.005
}

/** Map tiles that belong to a region or a journey. `reach` is half its width in meters. */
export function tilesNear(path: LatLon[], reach: number, z: number, round = false): { x: number; y: number }[] {
  const n = 2 ** z
  const south = Math.min(...path.map((p) => p.lat))
  const north = Math.max(...path.map((p) => p.lat))
  const margin = (reach * 1.01) / 110_000
  const wide = margin / Math.cos((Math.min(80, Math.max(Math.abs(south), Math.abs(north))) * Math.PI) / 180)
  const x0 = Math.floor(mercU(Math.min(...path.map((p) => p.lon)) - wide) * n)
  const x1 = Math.floor(mercU(Math.max(...path.map((p) => p.lon)) + wide) * n)
  const out: { x: number; y: number }[] = []
  for (let y = Math.max(0, Math.floor(mercV(north + margin) * n)); y <= Math.min(n - 1, Math.floor(mercV(south - margin) * n)); y++)
    for (let x = x0; x <= x1; x++) {
      const at = mercToGeo((x + 0.5) / n, (y + 0.5) / n)
      if (near(path, reach, at, pixelSize(z, at.lat) * TILE, round)) out.push({ x, y })
    }
  return out
}

/** Everything a pack has to hold. */
export function planPack(earth: EarthCore, p: BakePlan): BakeJob[] {
  const jobs: BakeJob[] = []
  const reach = p.width / 2
  const middle = p.path[Math.floor(p.path.length / 2)]
  const zoom = Math.min(p.zoom, finestZoom(middle.lat, middle.lon))
  for (const { x, y } of tilesNear(p.path, reach, zoom)) jobs.push({ type: 'ground', z: zoom, x, y })
  const rings = p.far ? RINGS.filter((r) => r.zoom < zoom) : []
  for (const r of rings)
    for (const { x, y } of tilesNear(p.path, reach + r.past, r.zoom, true)) jobs.push({ type: 'ground', z: r.zoom, x, y })
  // Streams only show up close, and nobody gets close to a map this coarse.
  if (zoom >= 12) {
    const seen = new Set<string>()
    for (const { x, y } of tilesNear(p.path, reach + (p.far ? 6000 : 0), 11)) {
      const [a, b] = [mercToGeo(x / 2048, y / 2048), mercToGeo((x + 1) / 2048, (y + 1) / 2048)]
      const corners = [
        earth.frame.toWorld(a.lat, a.lon),
        earth.frame.toWorld(b.lat, b.lon),
        earth.frame.toWorld(a.lat, b.lon),
        earth.frame.toWorld(b.lat, a.lon),
      ]
      const xs = corners.map((c) => c.x)
      const zs = corners.map((c) => c.z)
      for (const k of earth.streamBlocksIn(Math.min(...xs) + 50, Math.min(...zs) + 50, Math.max(...xs) - 50, Math.max(...zs) - 50)) {
        const key = `${k.z}/${k.x}/${k.y}`
        const n = (TILE * 2 ** k.z) / 512
        const at = mercToGeo((k.x + 0.5) / n, (k.y + 0.5) / n)
        if (seen.has(key) || !near(p.path, reach + (p.far ? 6000 : 0), at, pixelSize(k.z, at.lat) * 512, false)) continue
        seen.add(key)
        jobs.push({ type: 'streams', z: k.z, x: k.x, y: k.y })
      }
    }
  }
  if (p.heights) {
    // Reading heights smoothly needs a few pixels past the edge.
    for (const { x, y } of tilesNear(p.path, reach + 400, zoom)) jobs.push({ type: 'heights', z: zoom, x, y })
    for (const r of rings)
      for (const { x, y } of tilesNear(p.path, reach + r.past * 1.03, r.zoom, true)) jobs.push({ type: 'heights', z: r.zoom, x, y })
  }
  return jobs
}

/** Work out a pack on several cores and write it. Returns what it wrote. */
export async function bakePack(
  earth: EarthCore,
  p: BakePlan,
  out: string,
  log: (line: string) => void,
): Promise<{ info: PackInfo; bytes: number; byType: Record<string, number> }> {
  if (existsSync(out) && readdirSync(out).length > 0 && !existsSync(join(out, 'index.json')))
    throw new Error(`${out} has files in it that aren't a land pack. Choose another folder.`)
  const jobs = planPack(earth, p)
  const crew = Math.max(1, Math.min(cpus().length - 1, Math.ceil(jobs.length / 6), 4))
  log(`${jobs.length} pieces on ${crew} thread${crew > 1 ? 's' : ''}`)
  const entries = await share(earth.spec, jobs, crew, log)
  const finest = Math.max(...jobs.filter((j) => j.type === 'heights').map((j) => j.z))
  for (const e of entries) {
    const round = e.type === 'heights' && e.z < finest && RINGS.find((r) => r.zoom === e.z)?.round
    if (round) e.heights = e.heights.map((v) => Math.round(v / round) * round)
  }

  const roads: PackInfo['roads'] = []
  for (const { road, index, key } of earth.legs()) {
    if (![road.through[index], road.through[index + 1]].some(([lat, lon]) => distanceToPath(p.path, { lat, lon }) < p.width)) continue
    log(`Laying ${road.name}, part ${index + 1}`)
    const way = await earth.way(road, index)
    roads.push({
      key,
      width: road.width,
      kind: GROUND_KINDS.indexOf(road.surface),
      points: way.flatMap((w) => {
        const g = mercToGeo(w.u, w.v)
        return [Math.round(g.lon * 1e6) / 1e6, Math.round(g.lat * 1e6) / 1e6]
      }),
    })
  }

  const files = writePack(entries)
  const byType: Record<string, number> = {}
  for (const type of ['ground', 'streams', 'heights'] as const) {
    const part = entries.filter((e) => e.type === type)
    if (part.length) byType[type] = [...writePack(part).values()].reduce((sum, b) => sum + b.length, 0)
  }
  const zoomsOf = (type: PackEntry['type']) => [...new Set(jobs.filter((j) => j.type === type).map((j) => j.z))].sort((a, b) => b - a)
  const info: PackInfo = {
    format: 1,
    name: p.name,
    year: earth.era.year,
    eras: earth.era.packs.map((e) => e.id),
    zooms: zoomsOf('ground'),
    heights: zoomsOf('heights'),
    files: [...files.keys()].sort(),
    roads,
    credits: [ELEVATION_CREDIT, COVER_CREDIT, CLIMATE_CREDIT, PLACES_CREDIT],
  }
  // Replace an older bake completely, but only the files it lists.
  const index = join(out, 'index.json')
  if (existsSync(index))
    for (const f of (JSON.parse(readFileSync(index, 'utf8')) as PackInfo).files ?? []) rmSync(join(out, `${f}.bin`), { force: true })
  let bytes = 0
  for (const [name, body] of files) {
    const file = join(out, `${name}.bin`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body)
    bytes += body.length
  }
  const text = `${JSON.stringify(info)}\n`
  writeFileSync(index, text)
  return { info, bytes: bytes + text.length, byType }
}

function share(spec: EarthSpec, jobs: BakeJob[], crew: number, log: (line: string) => void): Promise<PackEntry[]> {
  return new Promise((resolve, reject) => {
    const entries = new Array<PackEntry>(jobs.length)
    const workers: Worker[] = []
    // Neighbors share most of their data, so each worker takes a run of them.
    const RUN = 8
    let next = 0
    let done = 0
    let told = Date.now()
    const stop = (err?: Error) => {
      for (const w of workers) w.terminate()
      if (err) reject(err)
      else resolve(entries)
    }
    for (let i = 0; i < crew; i++) {
      const w = new Worker(new URL('./geo-bake-worker.ts', import.meta.url), { workerData: { spec, zooms: TOOL_ZOOMS } })
      workers.push(w)
      let left = 0
      const feed = () => {
        while (left < 2 && next < jobs.length) {
          const from = next
          next = Math.min(jobs.length, next + RUN)
          for (let k = from; k < next; k++) {
            left++
            w.postMessage({ id: k, job: jobs[k] })
          }
        }
      }
      w.on('message', (m: { id: number; result?: PackEntry; error?: string }) => {
        if (!m.result) return stop(new Error(`${jobs[m.id].type} ${jobs[m.id].z}/${jobs[m.id].x}/${jobs[m.id].y} failed: ${m.error}`))
        entries[m.id] = m.result
        left--
        done++
        if (Date.now() - told > 10_000) {
          told = Date.now()
          log(`${done} of ${jobs.length}`)
        }
        if (done === jobs.length) stop()
        else feed()
      })
      w.on('error', stop)
      feed()
    }
  })
}
