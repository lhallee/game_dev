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
  /** How many jobs run at once. */
  readonly size: number
}

export type Request =
  | { op: 'noise'; land: NoiseLand; x: number; z: number; size: number; cells: number }
  | { op: 'shape'; job: ShapeJob }
  | { op: 'light'; job: LightJob }
  | { op: 'water' }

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
  }
}

interface Pending {
  id: number
  request: Request
  resolve(v: any): void
  reject(e: unknown): void
  signal?: AbortSignal
}

function workerPool(): LandPool {
  // Leave a core for the game and one for the browser.
  const count = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))
  const idle: Worker[] = []
  const queue: Pending[] = []
  const running = new Map<Worker, Pending>()
  let next = 1
  let alive = count

  const pump = () => {
    while (queue.length > 0 && (idle.length > 0 || alive === 0)) {
      const job = queue.shift() as Pending
      if (job.signal?.aborted) {
        job.reject(job.signal.reason)
        continue
      }
      const w = idle.pop()
      if (w) {
        running.set(w, job)
        w.postMessage({ id: job.id, request: job.request })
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
  const spawn = () => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'land' })
    w.onmessage = (e: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const job = running.get(w)
      running.delete(w)
      idle.push(w)
      if (job) e.data.error ? job.reject(new Error(e.data.error)) : job.resolve(e.data.result)
      pump()
    }
    w.onerror = (e) => {
      // Only a worker that can't load ends up here. Hand its job to another.
      console.warn(`A land worker could not start: ${e.message || 'check that its script is served'}`)
      const job = running.get(w)
      running.delete(w)
      if (idle.includes(w)) idle.splice(idle.indexOf(w), 1)
      w.terminate()
      alive--
      if (job) queue.unshift(job)
      pump()
    }
    idle.push(w)
  }
  for (let i = 0; i < count; i++) spawn()

  const run = (request: Request, signal?: AbortSignal) =>
    new Promise<any>((resolve, reject) => {
      queue.push({ id: next++, request, resolve, reject, signal })
      pump()
    })
  return {
    size: count,
    noise: (land, x, z, size, cells, signal) => run({ op: 'noise', land, x, z, size, cells }, signal),
    shape: (job, signal) => run({ op: 'shape', job }, signal),
    light: (job) => run({ op: 'light', job }),
    water: () => run({ op: 'water' }),
  }
}
