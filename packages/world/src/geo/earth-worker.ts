import type { EarthReply, EarthRequest } from './earth.ts'
import { EarthCore } from './earth-core.ts'

/** The worker side of `earthSource`. */
const scope = self as unknown as Worker

let core: Promise<EarthCore>
const stops = new Map<number, AbortController>()
const queue: (() => Promise<void>)[] = []
let active = 0
/** Mostly waiting for downloads, so several at once. The rest can still be called off. */
const PARALLEL = 6

function pump() {
  while (active < PARALLEL && queue.length > 0) {
    active++
    const job = queue.shift() as () => Promise<void>
    job().finally(() => {
      active--
      pump()
    })
  }
}

scope.onmessage = ({ data }: MessageEvent<EarthRequest>) => {
  if (data.op === 'start') {
    core = EarthCore.create(data.spec)
    // Each request reports the failure itself.
    core.catch(() => {})
    return
  }
  const { id } = data
  if (data.op === 'cancel') return stops.get(id)?.abort()
  const stop = new AbortController()
  stops.set(id, stop)
  queue.push(async () => {
    try {
      stop.signal.throwIfAborted()
      const earth = await core
      if (data.op === 'tile') {
        const t = await earth.tile(...data.at, stop.signal)
        scope.postMessage({ id, result: t } satisfies EarthReply, [
          t.heights.buffer,
          t.water.buffer,
          t.kinds.buffer,
          t.trees.buffer,
          t.moisture.buffer,
        ] as ArrayBuffer[])
      } else scope.postMessage({ id, result: await earth.features(...data.box) } satisfies EarthReply)
    } catch (err) {
      if (!stop.signal.aborted) scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies EarthReply)
    } finally {
      stops.delete(id)
    }
  })
  pump()
}
