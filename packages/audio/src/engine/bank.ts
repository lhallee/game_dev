import { Rng } from '@gf/core'
import { allSounds, findSound, matchSounds } from '../sounds/index.ts'
import type { SoundDef } from '../synth/types.ts'
import { runJob, type SynthJob, type SynthResult } from './synth.worker.ts'

type JobBody = SynthJob extends infer J ? (J extends SynthJob ? Omit<J, 'id'> : never) : never

interface Queued {
  job: SynthJob
  /** Lower goes first. */
  rank: number
  done: (r: SynthResult) => void
}

/** Hands jobs to worker threads, most urgent first. Without workers, does them between frames. */
export class SynthQueue {
  private readonly waiting: Queued[] = []
  private readonly running = new Map<number, Queued>()
  private readonly idle: Worker[] = []
  private readonly all: Worker[] = []
  private next = 1
  private local = false
  private busy = false

  constructor(workers = 1) {
    try {
      if (typeof Worker === 'undefined') throw new Error('no workers')
      for (let i = 0; i < workers; i++) {
        const w = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module', name: 'audio-synth' })
        w.onmessage = (e: MessageEvent<SynthResult>) => {
          this.idle.push(w)
          this.finish(e.data)
        }
        w.onerror = () => this.fallBack()
        this.idle.push(w)
        this.all.push(w)
      }
    } catch {
      this.local = true
    }
  }

  get pending() {
    return this.waiting.length + this.running.size
  }

  run(job: JobBody, rank = 5): Promise<SynthResult> {
    return new Promise((done) => {
      const q: Queued = { job: { ...job, id: this.next++ } as SynthJob, rank, done }
      let i = this.waiting.length
      while (i > 0 && this.waiting[i - 1].rank > rank) i--
      this.waiting.splice(i, 0, q)
      this.pump()
    })
  }

  dispose() {
    for (const w of this.all) w.terminate()
    this.waiting.length = 0
    this.running.clear()
  }

  private pump() {
    if (this.local) {
      if (this.busy || this.waiting.length === 0) return
      this.busy = true
      setTimeout(async () => {
        const q = this.waiting.shift()
        if (q) {
          this.running.set(q.job.id, q)
          this.finish(await runJob(q.job))
        }
        this.busy = false
        this.pump()
      }, 4)
      return
    }
    while (this.idle.length > 0 && this.waiting.length > 0) {
      const w = this.idle.pop() as Worker
      const q = this.waiting.shift() as Queued
      this.running.set(q.job.id, q)
      w.postMessage(q.job)
    }
  }

  private finish(r: SynthResult) {
    const q = this.running.get(r.id)
    this.running.delete(r.id)
    if (r.error) console.error(`Audio: could not render a sound. ${r.error}`)
    q?.done(r)
    if (!this.local) this.pump()
  }

  /** A blocked or broken worker: move its work back to this thread. */
  private fallBack() {
    if (this.local) return
    this.local = true
    for (const w of this.all) w.terminate()
    this.waiting.unshift(...this.running.values())
    this.running.clear()
    this.pump()
  }
}

/** Sounds longer than this loop at a lower sample rate. They are weather and rumble, with nothing up high to lose. */
const LONG_LOOP = 6

interface Take {
  buffer: AudioBuffer | null
  loading: Promise<AudioBuffer | null> | null
  used: number
  /** Its file is missing. Don't ask again. */
  failed?: boolean
}

interface Entry {
  def: SoundDef
  takes: Take[]
  /** Which take played last, so it doesn't repeat. */
  last: number
}

/**
 * Finished sounds, ready to play. Each is rendered the first time it is
 * needed, or ahead of time with `prepare`. When memory runs over budget, the
 * ones unused for longest are dropped and rendered again if they come back.
 */
export class SoundBank {
  readonly queue: SynthQueue
  private readonly entries = new Map<string, Entry>()
  private readonly files = new Map<string, { urls: readonly string[]; def: SoundDef }>()
  private readonly rate: number
  private readonly budget: number
  private readonly rng = new Rng(1)
  private bytes = 0
  private clock = 0
  private fetching = 0

  constructor(o: { rate: number; megabytes: number; workers: number }) {
    this.rate = o.rate
    this.budget = o.megabytes * 1024 * 1024
    this.queue = new SynthQueue(o.workers)
  }

  get megabytes() {
    return this.bytes / 1024 / 1024
  }

  /** Sounds still being made and files still on their way. */
  get pending() {
    return this.queue.pending + this.fetching
  }

  /** Download and decode a recording. */
  async open(url: string): Promise<AudioBuffer> {
    this.fetching++
    try {
      return await decode(url, this.rate)
    } finally {
      this.fetching--
    }
  }

  /**
   * Use recordings in place of a synthesized sound, or for a new name. Several
   * files become variations. They are brought to the level of the sound they
   * replace, so it doesn't matter how loud they were saved.
   *
   *   bank.useFiles('door/open', ['/audio/door-1.ogg', '/audio/door-2.ogg'])
   *   bank.useFiles('ship/horn', ['/audio/horn.ogg'], { loudness: 'huge' })
   */
  useFiles(name: string, urls: readonly string[], o: Partial<SoundDef> = {}) {
    const base: SoundDef = findSound(name) ?? { name, loudness: 'normal', layers: [] }
    this.files.set(name, { urls, def: { ...base, ...o, name, variations: urls.length } })
    this.forget(name)
  }

  find(name: string): SoundDef | undefined {
    return this.files.get(name)?.def ?? findSound(name)
  }

  /** A finished take, or null while the first one is being made. Prefers one that didn't just play. */
  take(def: SoundDef, rank = 0): AudioBuffer | null {
    const e = this.entry(def)
    const ready: number[] = []
    e.takes.forEach((t, i) => {
      if (t.buffer) ready.push(i)
    })
    // Fill in one more variation each time it's used, so memory goes to what is actually heard.
    const missing = e.takes.findIndex((t) => !t.buffer && !t.loading && !t.failed)
    if (missing >= 0) this.load(e, missing, ready.length > 0 ? rank + 4 : rank)
    if (ready.length === 0) return null
    let pick = this.rng.pick(ready)
    if (pick === e.last && ready.length > 1) pick = ready[(ready.indexOf(pick) + 1) % ready.length]
    e.last = pick
    const t = e.takes[pick]
    t.used = ++this.clock
    return t.buffer
  }

  /** Wait for a sound that isn't ready. */
  async wait(def: SoundDef, rank = 0): Promise<AudioBuffer | null> {
    const e = this.entry(def)
    const ready = e.takes.find((t) => t.buffer)
    if (ready) return ready.buffer
    const loading = e.takes.find((t) => t.loading)
    return loading
      ? loading.loading
      : this.load(
          e,
          Math.max(
            0,
            e.takes.findIndex((t) => !t.failed),
          ),
          rank,
        )
  }

  /**
   * Render sounds ahead of time: `prepare('fire/*', 'step/snow-*')`. The first
   * take of each comes first, then the rest, so everything can play early on.
   */
  async prepare(
    patterns: readonly string[],
    o: { takes?: number; onProgress?: (done: number, total: number) => void } = {},
  ): Promise<void> {
    const names = new Set(
      patterns.flatMap((p) =>
        p === '*'
          ? allSounds().map((s) => s.name)
          : matchSounds(p).length > 0
            ? matchSounds(p)
            : findSound(p)
              ? [(findSound(p) as SoundDef).name]
              : [],
      ),
    )
    const jobs: Promise<unknown>[] = []
    let done = 0
    for (let k = 0; k < (o.takes ?? 2); k++)
      for (const n of names) {
        const e = this.entry(this.find(n) as SoundDef)
        if (k >= e.takes.length || e.takes[k].buffer) continue
        jobs.push((e.takes[k].loading ?? this.load(e, k, 6 + k * 2)).then(() => o.onProgress?.(++done, jobs.length)))
      }
    await Promise.all(jobs)
  }

  dispose() {
    this.queue.dispose()
    this.entries.clear()
  }

  private entry(def: SoundDef): Entry {
    let e = this.entries.get(def.name)
    if (!e || e.def !== def) {
      this.forget(def.name)
      const count = Math.max(1, def.variations ?? 3)
      e = { def, last: -1, takes: Array.from({ length: count }, () => ({ buffer: null, loading: null, used: 0 })) }
      this.entries.set(def.name, e)
    }
    return e
  }

  private load(e: Entry, i: number, rank: number): Promise<AudioBuffer | null> {
    const t = e.takes[i]
    const file = this.files.get(e.def.name)
    const url = file?.def === e.def ? file.urls[i] : undefined
    const rate = (e.def.loop ?? 0) > LONG_LOOP ? 32000 : this.rate
    const work = url
      ? this.openAs(url, e.def, rank)
      : this.queue.run({ kind: 'sound', def: e.def, variation: i, rate }, rank).then(toBuffer)
    t.loading = work.then(
      (b) => {
        t.loading = null
        t.buffer = b
        t.used = ++this.clock
        if (!b) t.failed = true
        else {
          this.bytes += size(b)
          this.trim()
        }
        return b
      },
      (err) => {
        t.loading = null
        t.failed = true
        console.warn(`Audio: could not load "${e.def.name}" from ${url}. ${err}`)
        const next = e.takes.findIndex((x) => !x.failed)
        if (next >= 0) return e.takes[next].buffer ?? e.takes[next].loading ?? this.load(e, next, rank)
        // None of its recordings exist, so go back to the synthesized sound.
        this.files.delete(e.def.name)
        this.forget(e.def.name)
        const made = findSound(e.def.name)
        return made ? this.wait(made, rank) : null
      },
    )
    return t.loading
  }

  private async openAs(url: string, def: SoundDef, rank: number) {
    const b = await this.open(url)
    return toBuffer(await this.queue.run({ kind: 'fit', channels: channelsOf(b), def, rate: b.sampleRate }, rank))
  }

  private forget(name: string) {
    for (const t of this.entries.get(name)?.takes ?? []) if (t.buffer) this.bytes -= size(t.buffer)
    this.entries.delete(name)
  }

  private trim() {
    if (this.bytes < this.budget) return
    const loaded = [...this.entries.values()].flatMap((e) => e.takes.filter((t) => t.buffer)).sort((a, b) => a.used - b.used)
    for (const t of loaded) {
      if (this.bytes < this.budget * 0.8) break
      this.bytes -= size(t.buffer as AudioBuffer)
      t.buffer = null
    }
  }
}

const size = (b: AudioBuffer) => b.length * b.numberOfChannels * 4

export function toBuffer(r: SynthResult): AudioBuffer | null {
  if (r.channels.length === 0 || r.channels[0].length === 0) return null
  const b = new AudioBuffer({ length: r.channels[0].length, numberOfChannels: r.channels.length, sampleRate: r.rate })
  for (const [i, c] of r.channels.entries()) b.copyToChannel(c, i)
  return b
}

export const channelsOf = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c))

/** Decode a recording without needing a running audio context. */
export async function decode(url: string, rate: number): Promise<AudioBuffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return new OfflineAudioContext(2, 1, rate).decodeAudioData(await res.arrayBuffer())
}
