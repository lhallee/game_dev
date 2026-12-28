import { type FloraJob, workFlora } from '@gf/procgen/flora/work'
import { NoiseField, type NoiseLand } from '../noise-land.ts'
import type { LandTile } from '../source.ts'
import { waterPattern } from '../water/pattern.ts'
import { type LightJob, type LightResult, lightLand } from './far-light.ts'
import { type ShapedTile, type ShapeJob, shapeTile } from './shape.ts'

/**
 * Runs the heavy land math off the main thread. Falls back to running inline
 * where there are no Web Workers, such as Node tests, with identical results.
 */
export interface LandPool {
  noise(land: NoiseLand, x: number, z: number, size: number, cells: number, signal?: AbortSignal): Promise<LandTile>
  shape(job: ShapeJob, signal?: AbortSignal): Promise<ShapedTile>
  light(job: LightJob): Promise<LightResult>
  /** The texture behind small waves, foam, and light on the bottom. */
  water(): Promise<{ bytes: Uint8Array<ArrayBuffer> }>
  /** Growing plants and painting leaves and bark. For `floraWork`. */
  flora(job: FloraJob): Promise<object>
  /** How many jobs run at once. */
  readonly size: number
}

export type Request =
  | { op: 'noise'; land: NoiseLand; x: number; z: number; size: number; cells: number }
  | { op: 'shape'; job: ShapeJob }
  | { op: 'light'; job: LightJob }
  | { op: 'water' }
  | { op: 'flora'; job: FloraJob }

const fields = new Map<string, NoiseField>()

/** @internal Do one job. Workers and the inline fallback both call this. */
export function work(r: Request): { result: object; transfer: ArrayBuffer[] } {
  if (r.op === 'noise') {
    const key = JSON.stringify(r.land)
    let f = fields.get(key)
    if (!f) {
      if (fields.size > 4) fields.clear()
      fields.set(key, (f = new NoiseField(r.land)))
    }
    const t = f.tile(r.x, r.z, r.size, r.cells)
    return { result: t, transfer: buffersOf(t) }
  }
  if (r.op === 'flora') return workFlora(r.job)
  const result = r.op === 'shape' ? shapeTile(r.job) : r.op === 'light' ? lightLand(r.job) : { bytes: waterPattern() }
  return { result, transfer: buffersOf(result) }
}

/** Every distinct array buffer in a result, so it can be handed over instead of copied. */
export function buffersOf(o: object): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>()
  for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer)
  return [...out]
}

let shared: LandPool | null = null

export function landPool(): LandPool {
  shared ??= typeof Worker === 'undefined' ? inlinePool() : workerPool()
  return shared
}

function inlinePool(): LandPool {
  const run = async (r: Request, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    return work(r).result as any
  }
  return {
    size: 4,
    noise: (land, x, z, size, cells, signal) => run({ op: 'noise', land, x, z, size, cells }, signal),
    shape: (job, signal) => run({ op: 'shape', job }, signal),
    light: (job) => run({ op: 'light', job }),
    water: () => run({ op: 'water' }),
    flora: (job) => run({ op: 'flora', job }),
  }
}

interface Pending {
  id: number
  request: Request
  resolve(v: any): void
  reject(e: unknown): void
  signal?: AbortSignal
}

/** Jobs handed to each worker at once. With a spare or two they keep going while the main thread is busy. */
const DEPTH = 3

interface Hand {
  worker: Worker
  jobs: Pending[]
}

function workerPool(): LandPool {
  // Leave a core for the game and one for the browser.
  const count = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))
  const hands: Hand[] = []
  const land: Pending[] = []
  const flora: Pending[] = []
  let next = 1

  /** Which jobs to take from now, and who gets the next one. */
  const choose = (): [Pending[], Hand?] | null => {
    if (hands.length === 0) return land.length > 0 ? [land] : flora.length > 0 ? [flora] : null
    // Growing a plant takes as long as dozens of tiles. Nothing lines up behind that, and the land always keeps a worker.
    const open = hands.filter((h) => !h.jobs.some((j) => j.request.op === 'flora'))
    if (open.length === 0) return null
    const free = open.reduce((a, b) => (b.jobs.length < a.jobs.length ? b : a))
    if (land.length > 0 && free.jobs.length < DEPTH) return [land, free]
    const most = Math.max(1, land.length > 0 ? hands.length >> 1 : hands.length - 1)
    return flora.length > 0 && hands.length - open.length < most ? [flora, free] : null
  }
  const pump = () => {
    for (let turn = choose(); turn; turn = choose()) {
      const [from, hand] = turn
      const job = from.shift() as Pending
      if (job.signal?.aborted) {
        job.reject(job.signal.reason)
        continue
      }
      if (hand) {
        hand.jobs.push(job)
        hand.worker.postMessage({ id: job.id, request: job.request })
        continue
      }
      // No worker could start. Do one job per turn here instead, which is slow but still a game.
      try {
        job.resolve(work(job.request).result)
      } catch (e) {
        job.reject(e)
      }
      setTimeout(pump, 0)
      return
    }
  }
  for (let i = 0; i < count; i++) {
    const hand: Hand = { worker: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'land' }), jobs: [] }
    hand.worker.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const { id, result, error } = e.data
      const job = hand.jobs.find((j) => j.id === id)
      hand.jobs = hand.jobs.filter((j) => j !== job)
      if (error) job?.reject(new Error(error))
      else if (job?.signal?.aborted) job.reject(job.signal.reason)
      else job?.resolve(result)
      pump()
    }
    hand.worker.onerror = (e) => {
      // Only a worker that can't load ends up here. Hand its jobs to the others.
      console.warn(`A land worker could not start: ${e.message || 'check that its script is served'}`)
      hand.worker.terminate()
      if (hands.includes(hand)) hands.splice(hands.indexOf(hand), 1)
      for (const j of hand.jobs) (j.request.op === 'flora' ? flora : land).unshift(j)
      pump()
    }
    hands.push(hand)
  }

  const run = (request: Request, signal?: AbortSignal) =>
    new Promise<any>((resolve, reject) => {
      const job = { id: next++, request, resolve, reject, signal }
      // Finish tiles that are half done before starting new ones.
      const fresh = request.op === 'noise' ? -1 : land.findIndex((j) => j.request.op === 'noise')
      if (request.op === 'flora') flora.push(job)
      else if (fresh < 0) land.push(job)
      else land.splice(fresh, 0, job)
      pump()
    })
  return {
    size: count,
    noise: (land, x, z, size, cells, signal) => run({ op: 'noise', land, x, z, size, cells }, signal),
    shape: (job, signal) => run({ op: 'shape', job }, signal),
    light: (job) => run({ op: 'light', job }),
    water: () => run({ op: 'water' }),
    flora: (job) => run({ op: 'flora', job }),
  }
}
