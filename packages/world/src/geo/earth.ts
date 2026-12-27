import type { LandFeature, LandSource, LandTile } from '../source.ts'
import type { LatLon } from '../types.ts'
import type { GameDate } from './calendar.ts'
import { CLIMATE_CREDIT, COVER_CREDIT, ELEVATION_CREDIT, PLACES_CREDIT } from './credits.ts'
import { EarthCore, type EarthSpec } from './earth-core.ts'
import { type Era, eraFor, PRESENT } from './era.ts'
import type { FetchBytes } from './fetcher.ts'
import { type EarthFrame, geoDistance } from './geodesy.ts'
import type { ReadCover } from './ground.ts'
import { seedFrom } from './sampler.ts'

export interface EarthOptions {
  /** Where the game happens, from `placeFrame` or `routeFrame`. */
  frame: EarthFrame
  /** A year, or an era from `eraFor`. Today if left out. 1250 BC is -1249. */
  era?: Era | number
  /** Decides where snow lies. Without it, only snow that never melts does. */
  date?: GameDate | null
  /**
   * Folders written by `pnpm world bake`, such as `land/fuji` in the game's
   * public directory. They hold real land cover, which can't be streamed.
   * Without one, cover is worked out from the climate and the shape of the land.
   * Packs of other years may be listed too. Only their heights are used, so a
   * game that visits several years needs to ship those just once.
   */
  packs?: string | string[]
  seed?: number
  /** Strength of invented detail below what surveys can see. 1 looks natural, 0 leaves only the survey. */
  detail?: number
  /** Address of elevation tiles, with `{z}`, `{x}`, and `{y}` in it, to use your own copy. */
  elevation?: string
  /** Background threads. 0 runs everything on this one. */
  workers?: number
  /** Loads files, for tools and tests. Implies `workers: 0`. */
  fetch?: FetchBytes
  /** Reads today's land cover, which only Node can. Implies `workers: 0`. */
  cover?: ReadCover
}

export interface EarthSource extends LandSource {
  readonly frame: EarthFrame
  readonly era: Era
  /** Lines the game has to show in its credits. */
  readonly credits: readonly string[]
}

/**
 * The real Earth in any year, at true scale. Streams elevation from public
 * tiles and turns today's planet into that year's.
 *
 *     const frame = placeFrame({ lat: 62.1, lon: 7.1 })
 *     landModule({ source: earthSource({ frame, era: 950, packs: 'land/geiranger' }) })
 */
export function earthSource(o: EarthOptions): EarthSource {
  const era = typeof o.era === 'number' ? eraFor(pointsOf(o.frame), o.era) : (o.era ?? PRESENT)
  const packs = o.packs === undefined ? [] : Array.isArray(o.packs) ? o.packs : [o.packs]
  const spec: EarthSpec = {
    frame: o.frame.spec,
    era,
    date: o.date ?? null,
    // Workers have their own idea of what a relative address starts from.
    packs: packs.map((p) => (typeof document === 'undefined' ? p : new URL(p, document.baseURI).href)),
    seed: seedFrom(era.year, o.seed ?? 0),
    detail: o.detail ?? 1,
    elevation: o.elevation,
  }
  const inline = o.workers === 0 || !!o.fetch || !!o.cover || typeof Worker === 'undefined'
  const crew = inline ? inlineCrew(spec, o) : workerCrew(spec, o.workers)
  return {
    frame: o.frame,
    era,
    planetRadius: o.frame.planetRadius,
    credits: [ELEVATION_CREDIT, ...(packs.length > 0 || o.cover ? [COVER_CREDIT] : []), CLIMATE_CREDIT, PLACES_CREDIT],
    ...crew,
  }
}

/** Places that decide which era packs matter: the middle of a region, or every bend of a journey and points between. */
function pointsOf(frame: EarthFrame): LatLon[] {
  const { spec } = frame
  if (spec.kind === 'place') return [{ lat: spec.lat, lon: spec.lon }]
  return spec.points.flatMap((p, i) => {
    const next = spec.points[i + 1]
    if (!next) return [p]
    const parts = Math.ceil(geoDistance(p, next) / 20_000)
    return Array.from({ length: parts }, (_, k) => ({
      lat: p.lat + ((next.lat - p.lat) * k) / parts,
      lon: p.lon + ((next.lon - p.lon) * k) / parts,
    }))
  })
}

type Crew = Required<Pick<LandSource, 'tile' | 'features' | 'dispose'>>

function inlineCrew(spec: EarthSpec, o: EarthOptions): Crew {
  let core: Promise<EarthCore> | null = null
  const start = () => (core ??= EarthCore.create(spec, { fetch: o.fetch, cover: o.cover }))
  return {
    tile: async (x, z, size, cells, signal) => (await start()).tile(x, z, size, cells, signal),
    features: async (a, b, c, d) => (await start()).features(a, b, c, d),
    dispose() {
      core = null
    },
  }
}

export type EarthRequest =
  | { op: 'start'; spec: EarthSpec }
  | { op: 'tile'; id: number; at: [x: number, z: number, size: number, cells: number] }
  | { op: 'features'; id: number; box: [minX: number, minZ: number, maxX: number, maxZ: number] }
  | { op: 'cancel'; id: number }
export interface EarthReply {
  id: number
  result?: LandTile | LandFeature[]
  error?: string
}

/** About one map tile. Requests in the same square go to the same worker, so they share what it has already worked out. */
const SQUARE = 4096

function workerCrew(spec: EarthSpec, wanted?: number): Crew {
  const count = Math.max(1, wanted ?? Math.min(3, (navigator.hardwareConcurrency || 4) - 2))
  const waiting = new Map<number, { resolve(v: any): void; reject(e: unknown): void; worker: number }>()
  const crew: Worker[] = []
  let next = 1

  // Started on first use, so making a source costs nothing.
  const worker = (i: number) => {
    if (crew[i]) return crew[i]
    const w = new Worker(new URL('./earth-worker.ts', import.meta.url), { type: 'module', name: 'earth' })
    w.onmessage = (e: MessageEvent<EarthReply>) => {
      const job = waiting.get(e.data.id)
      waiting.delete(e.data.id)
      if (e.data.error !== undefined) job?.reject(new Error(e.data.error))
      else job?.resolve(e.data.result)
    }
    w.onerror = (e) => {
      for (const [id, job] of waiting)
        if (job.worker === i) {
          waiting.delete(id)
          job.reject(new Error(`The Earth worker failed: ${e.message || 'it could not start'}`))
        }
    }
    w.postMessage({ op: 'start', spec } satisfies EarthRequest)
    crew[i] = w
    return w
  }
  const ask = (i: number, make: (id: number) => EarthRequest, signal?: AbortSignal) =>
    new Promise<any>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason)
      const id = next++
      const w = worker(i)
      const stop = () => {
        if (!waiting.delete(id)) return
        w.postMessage({ op: 'cancel', id } satisfies EarthRequest)
        reject(signal?.reason)
      }
      const done =
        <T>(then: (v: T) => void) =>
        (v: T) => {
          signal?.removeEventListener('abort', stop)
          then(v)
        }
      waiting.set(id, { worker: i, resolve: done(resolve), reject: done(reject) })
      signal?.addEventListener('abort', stop, { once: true })
      w.postMessage(make(id))
    })
  return {
    tile(x, z, size, cells, signal) {
      const square = Math.max(SQUARE, size)
      const i = Math.floor((x + size / 2) / square) + Math.floor((z + size / 2) / square) * 2
      return ask(((i % count) + count) % count, (id) => ({ op: 'tile', id, at: [x, z, size, cells] }), signal)
    },
    features: (a, b, c, d) => ask(0, (id) => ({ op: 'features', id, box: [a, b, c, d] })),
    dispose() {
      for (const w of crew) w?.terminate()
      crew.length = 0
      for (const job of waiting.values()) job.reject(new Error('This Earth source was disposed.'))
      waiting.clear()
    },
  }
}
