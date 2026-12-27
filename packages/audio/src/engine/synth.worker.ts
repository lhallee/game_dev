import { loudness } from '../synth/analyze.ts'
import { renderSound, setLevel, skipSilence } from '../synth/render.ts'
import type { SoundDef } from '../synth/types.ts'
import { impulse, type Room } from './rooms.ts'

/** Renders sounds off the main thread. It only sees plain data, so games can add their own sounds. */
export type SynthJob =
  | { id: number; kind: 'sound'; def: SoundDef; variation: number; rate: number }
  | { id: number; kind: 'room'; name: string; room: Room; rate: number }
  | { id: number; kind: 'note'; patch: unknown; note: number; rate: number }
  /** Fit a recording into the mix in the role of a sound. */
  | { id: number; kind: 'fit'; channels: Float32Array[]; def: SoundDef; rate: number }
  /** How loud is this? */
  | { id: number; kind: 'measure'; channels: Float32Array[]; rate: number }
export interface SynthResult {
  id: number
  channels: Float32Array<ArrayBuffer>[]
  rate: number
  /** Loop points in seconds, for instruments that can hold a note. */
  loop?: [start: number, end: number]
  /** The answer to `measure`, in LUFS. */
  level?: number
  error?: string
}

let notes: Promise<typeof import('../music/instruments.ts')> | null = null

/** Do one job. Also used directly when workers aren't available. */
export async function runJob(job: SynthJob): Promise<SynthResult> {
  if (job.kind === 'sound') {
    const r = renderSound(job.def, job.variation, job.rate)
    return { id: job.id, channels: r.channels as Float32Array<ArrayBuffer>[], rate: r.rate }
  }
  if (job.kind === 'room')
    return { id: job.id, channels: impulse(job.name, job.room, job.rate) as Float32Array<ArrayBuffer>[], rate: job.rate }
  if (job.kind === 'fit') {
    const x = job.def.loop ? job.channels : skipSilence(job.channels, job.rate)
    setLevel(x, job.def, job.rate)
    return { id: job.id, channels: x as Float32Array<ArrayBuffer>[], rate: job.rate }
  }
  if (job.kind === 'measure') return { id: job.id, channels: [], rate: job.rate, level: loudness(job.channels, job.rate) }
  notes ??= import('../music/instruments.ts')
  const { renderNote } = await notes
  const r = renderNote(job.patch as Parameters<typeof renderNote>[0], job.note, job.rate)
  return { id: job.id, channels: r.channels as Float32Array<ArrayBuffer>[], rate: job.rate, loop: r.loop }
}

const scope = globalThis as unknown as {
  WorkerGlobalScope?: unknown
  onmessage: ((e: MessageEvent<SynthJob>) => void) | null
  postMessage(m: SynthResult, transfer: Transferable[]): void
}
if (scope.WorkerGlobalScope) {
  scope.onmessage = async (e) => {
    try {
      const r = await runJob(e.data)
      scope.postMessage(
        r,
        r.channels.map((c) => c.buffer),
      )
    } catch (err) {
      scope.postMessage({ id: e.data.id, channels: [], rate: 0, error: String(err) }, [])
    }
  }
}
