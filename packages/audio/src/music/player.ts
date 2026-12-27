import { clamp, damp } from '@gf/core'
import { channelsOf, type SynthQueue, toBuffer } from '../engine/bank.ts'
import { impulse, rooms } from '../engine/rooms.ts'
import type { AudioEngine } from '../engine/service.ts'
import { fromDb, semitones } from '../synth/dsp.ts'
import { type ComposeOptions, compose, freshMemory, type Memory, type Phrase } from './composer.ts'
import { allCues, type Cue, readCue } from './cues.ts'
import { findInstrument, type Instrument } from './instruments.ts'
import { entrance, moodLevels, notesNeeded, partGain, presence, touchCutoff, touchGain, zoneFor } from './mixing.ts'
import { findMotif, type Motif } from './motif.ts'
import { allScores, findScore, type Mood, type MoodDef, moodOf, type ScoreDef, type Stem } from './score.ts'
import { allStingers, findStinger, type Stinger, writeStinger } from './stingers.ts'
import { type Key, makeKey } from './theory.ts'

/** Notes are handed to the audio clock this many seconds early, so a slow frame never causes a gap. */
const AHEAD = 1.1
/** Instruments don't need more than this, and it saves a third of the memory. */
const NOTE_RATE = 32000
/** Wait this long for instruments to be made before starting with whatever is ready. */
const PATIENCE = 6

interface Sample {
  buffer: AudioBuffer | null
  loop?: [number, number]
}

/** Notes of instruments, made on demand and shared by all scores. */
class Orchestra {
  private readonly queue: SynthQueue
  private readonly samples = new Map<string, Sample>()
  constructor(queue: SynthQueue) {
    this.queue = queue
  }
  private key(i: Instrument, z: number) {
    return `${i.name}:${z}`
  }
  ready(i: Instrument, z: number) {
    return !!this.samples.get(this.key(i, z))?.buffer
  }
  /** The best sample available for a pitch, asking for the exact one if it's missing. */
  get(i: Instrument, midi: number): { sample: Sample; zone: number } | null {
    const want = zoneFor(i, midi)
    if (want !== null && !this.ready(i, want)) this.load(i, want, 1)
    const zone = zoneFor(i, midi, (z) => this.ready(i, z))
    // Stretched much further than this, it stops sounding like the instrument.
    if (zone === null || Math.abs(zone - midi) > 9) return null
    return { sample: this.samples.get(this.key(i, zone)) as Sample, zone }
  }
  load(i: Instrument, zone: number, rank: number): Promise<void> {
    const key = this.key(i, zone)
    if (this.samples.has(key)) return Promise.resolve()
    const s: Sample = { buffer: null }
    this.samples.set(key, s)
    return this.queue.run({ kind: 'note', patch: i, note: zone, rate: NOTE_RATE }, rank).then((r) => {
      s.buffer = toBuffer(r)
      s.loop = r.loop
    })
  }
  /** Forget instruments that nothing playing uses. */
  keep(names: ReadonlySet<string>) {
    for (const k of this.samples.keys()) if (!names.has(k.split(':')[0])) this.samples.delete(k)
  }
  get megabytes() {
    let n = 0
    for (const s of this.samples.values()) if (s.buffer) n += s.buffer.length * s.buffer.numberOfChannels * 4
    return n / 1024 / 1024
  }
}

interface Playing {
  src: AudioBufferSourceNode
  gain: GainNode
  start: number
  end: number
  release: number
  sting: boolean
}

interface Strip {
  gain: GainNode
  pan: StereoPannerNode
  send: GainNode
  now: number
}

/** The recording of one mood, if someone has made one. */
interface Tape {
  /** Null until everything has arrived, and if anything is missing. */
  stems: { buffer: AudioBuffer; from: number; full: number; level: number }[] | null
  loading: boolean
  done: Promise<void>
}

/** One mood of one score, being played. */
interface Movement {
  score: ScoreDef
  mood: Mood
  def: MoodDef
  phrase: Phrase
  /** When the phrase began, on the audio clock. */
  start: number
  /** Next note to hand over. */
  next: number
  index: number
  memory: Memory
  /** A recording is playing, so the written notes only keep time. */
  recorded: boolean
}

export interface MusicOptions {
  mood?: Mood
  intensity?: number
  theme?: string | null
  seed?: number
  /** Seconds to fade in. */
  fade?: number
}

type When = 'now' | 'beat' | 'bar' | 'phrase'

const danger: Partial<Record<Mood, number>> = { tension: 1, combat: 2, boss1: 3, boss2: 4, boss3: 5 }

/**
 * Plays a score and follows the action.
 *
 *   music.play('long-road')
 *   music.setMood('combat')      changes on the next beat
 *   music.intensity = 0.8        brings in more players
 *   music.sting('found')         a short figure in the current key
 *   music.setTheme('mara')       her tune takes the lead
 */
export class MusicPlayer {
  /** 0..1. The music glides toward it, quickly up and slowly down. */
  intensity = 0.4
  readonly orchestra: Orchestra
  /** Notes so far: how many played, how many used a neighbor's sample, and how many had none to use. */
  readonly counts = { played: 0, borrowed: 0, missed: 0 }
  /** Called when the mood really changes, on the beat. */
  onMood: ((mood: Mood) => void) | null = null

  private readonly audio: AudioEngine
  private level = 0.4
  private movement: Movement | null = null
  private pending: {
    score: ScoreDef
    mood: Mood
    when: When
    asked: number
    fade: number
    first: Phrase
    needs: [Instrument, number][]
    tape: Tape | null
  } | null = null
  private theme: Motif | null = null
  private seed = 1
  private readonly notes: Playing[] = []
  private readonly strips = new Map<string, Strip>()
  private bus: GainNode | null = null
  private hall: ConvolverNode | null = null
  private stems: { src: AudioBufferSourceNode; gain: GainNode; from: number; full: number; level: number; now: number; start: number }[] =
    []
  private readonly tapes = new Map<string, Tape>()
  private rest = 0
  private clock = 0
  private readonly warned = new Set<string>()

  constructor(audio: AudioEngine) {
    this.audio = audio
    this.orchestra = new Orchestra(audio.bank.queue)
  }

  /** The score that is playing or about to. */
  get score(): string | null {
    return (this.pending?.score ?? this.movement?.score)?.name ?? null
  }
  get mood(): Mood | null {
    return this.pending?.mood ?? this.movement?.mood ?? null
  }
  /** True once it can be heard. Until then its recording or instruments are being made ready. */
  get playing() {
    return this.movement !== null
  }
  /** The key of the moment. Tuned sound effects follow it. */
  get key(): Key | null {
    return this.movement?.phrase.key ?? null
  }
  /** Seconds until the next beat, for lining things up with the music. 0 when it's silent. */
  get untilBeat(): number {
    const now = this.audio.now
    return this.movement ? this.boundary('beat', now) - now : 0
  }
  /** What is being played, for display. */
  get phrase(): { phrase: Phrase; at: number } | null {
    const m = this.movement
    return m ? { phrase: m.phrase, at: (this.audio.now - m.start) / m.phrase.step } : null
  }

  /** Begin a score, or change to another at the end of the bar. */
  play(name: string, o: MusicOptions = {}) {
    const score = findScore(name)
    if (o.seed !== undefined) this.seed = o.seed
    if (o.intensity !== undefined) this.intensity = o.intensity
    if (o.theme !== undefined) this.setTheme(o.theme)
    const mood = o.mood ?? this.mood ?? 'explore'
    if (this.movement?.score === score && !this.pending) return this.setMood(mood)
    this.ask(score, mood, this.movement ? 'bar' : 'now', o.fade ?? (this.movement ? 0 : 1.2))
  }

  /** Follow a cue from a story, a place, or a boss. */
  cue(name: string | null) {
    if (!name) return
    const cue: Cue | null = readCue(name, (n) => allScores().some((s) => s.name === n))
    if (!cue) {
      if (!this.warned.has(name))
        console.warn(
          `Audio: there is no music cue called "${name}". Add it with defineCue('${name}', { mood: 'explore' }), or use one of: ${allCues().join(', ')}.`,
        )
      this.warned.add(name)
      return
    }
    if (cue.intensity !== undefined) this.intensity = cue.intensity
    if (cue.theme !== undefined) this.setTheme(cue.theme)
    if (cue.score) this.play(cue.score, { mood: cue.mood })
    else if (cue.mood) this.setMood(cue.mood)
    if (cue.stinger) this.sting(cue.stinger)
  }

  /** Change mood. Rising danger comes in on the next beat; anything else waits for the bar. */
  setMood(mood: Mood, o: { when?: When } = {}) {
    const score = this.pending?.score ?? this.movement?.score
    if (!score) return
    const real = moodOf(score, mood)
    if (this.pending ? this.pending.mood === real : this.movement?.mood === real) return
    if (!this.pending || this.movement?.mood !== real || this.movement.score !== score) {
      const worse = (danger[real] ?? 0) > (danger[this.movement?.mood ?? 'explore'] ?? 0)
      this.ask(score, real, o.when ?? (worse ? 'beat' : 'bar'), 0)
    } else this.pending = null
  }

  /** Weave someone's motif into the melody until it's set to null. */
  setTheme(name: string | null) {
    this.theme = name ? findMotif(name) : null
  }

  stop(fade = 2.5) {
    this.pending = null
    const ctx = this.audio.mixer?.ctx
    if (ctx && this.bus) {
      this.cut(ctx.currentTime, fade)
      this.dropStems(ctx.currentTime, fade)
    }
    this.movement = null
  }

  /** Play a short figure on the next beat, in the current key. Without music, it plays at once. */
  sting(name: string) {
    const s = findStinger(name)
    const ctx = this.audio.mixer?.ctx
    if (!s) {
      console.warn(
        `Audio: there is no stinger called "${name}". Choose from: ${allStingers()
          .map((x) => x.name)
          .join(', ')}.`,
      )
      return
    }
    if (!ctx) return
    this.connect(ctx)
    const m = this.movement
    const key = m?.phrase.key ?? makeKey('D', 'dorian')
    // Fast music would rush it and slow music would drag it.
    let beat = m ? m.phrase.step * m.phrase.meter.beat : 0.6
    while (beat < 0.42) beat *= 2
    while (beat > 0.95) beat /= 2
    const events = writeStinger(s, key)
    const needs: Promise<void>[] = []
    for (const e of events) {
      if (e.drum) this.audio.bank.prepare([`drum/${e.drum}`], { takes: 1 })
      else {
        const i = findInstrument(s.lines[e.line].instrument)
        const z = zoneFor(i, e.midi)
        if (z !== null) needs.push(this.orchestra.load(i, z, 0))
      }
    }
    const asked = this.clock
    Promise.all(needs).then(() => {
      if (this.clock - asked > 1.5) return
      const at = this.movement ? this.boundary('beat', ctx.currentTime + 0.04) : ctx.currentTime + 0.05
      if (s.dip) this.audio.duck(s.dip * 0.6, s.beats * beat, AMBIENCE)
      this.rest = Math.max(this.rest, at - ctx.currentTime + s.beats * beat * 0.75)
      this.dipBy = s.dip ?? 4
      this.playStinger(s, events, at, beat / 4)
    })
  }
  private dipBy = 4

  /** Load the recordings or make the instruments a score needs ahead of time, for these moods. */
  async prepare(name: string, moods?: readonly Mood[]) {
    const score = findScore(name)
    await Promise.all(
      (moods ?? (Object.keys(score.moods) as Mood[])).map((mood) => {
        const tape = this.tape(score, mood)
        return tape ? tape.done.then(() => (tape.stems ? undefined : this.makeInstruments(score, mood))) : this.makeInstruments(score, mood)
      }),
    )
  }

  private async makeInstruments(score: ScoreDef, mood: Mood) {
    const jobs: Promise<unknown>[] = []
    let memory = freshMemory()
    for (let i = 0; i < 2; i++) {
      const p = compose(score, { mood, index: i, seed: this.seed, memory })
      memory = p.memory
      const { instruments, drums } = notesNeeded(score, p.events)
      for (const [inst, zones] of instruments) for (const z of zones) jobs.push(this.orchestra.load(inst, z, 7 + i))
      jobs.push(this.audio.bank.prepare([...drums], { takes: 2 }))
    }
    await Promise.all(jobs)
  }

  /** Once per frame, with real seconds. */
  update(dt: number) {
    this.clock += dt
    const ctx = this.audio.mixer?.ctx
    if (!ctx) return
    if (this.pending || this.movement) this.connect(ctx)
    if (!this.bus) return
    const now = ctx.currentTime
    this.level = damp(this.level, clamp(this.intensity, 0, 1), this.intensity > this.level ? 1.6 : 0.35, dt)
    this.rest = Math.max(0, this.rest - dt)
    if (this.pending) this.begin(now)
    const m = this.movement
    if (m) {
      this.advance(m, now)
      const quiet = this.rest > 0 ? fromDb(-this.dipBy) : 1
      for (const name of Object.keys(m.def.parts)) {
        const strip = this.strip(ctx, m.score, name)
        const want = presence(m.def, name, this.level) * partGain(m.score, m.def, name) * quiet
        if (Math.abs(want - strip.now) > 0.0005) {
          strip.now = want
          strip.gain.gain.setTargetAtTime(want, now, 0.25)
        }
      }
      for (const s of this.stems) {
        const want = entrance(s.from, s.full, this.level) * s.level * quiet
        if (Math.abs(want - s.now) > 0.0005) {
          s.now = want
          s.gain.gain.setTargetAtTime(want, now, 0.4)
        }
      }
    }
    for (let i = this.notes.length - 1; i >= 0; i--) if (this.notes[i].end + this.notes[i].release * 1.6 < now) this.notes.splice(i, 1)
  }

  dispose() {
    this.stop(0.01)
  }

  // --- changing music ---

  private options(mood: Mood, index: number, memory: Memory): ComposeOptions {
    return { mood, index, seed: this.seed, theme: this.theme, memory }
  }

  private ask(score: ScoreDef, wanted: Mood, when: When, fade: number) {
    const mood = moodOf(score, wanted)
    const memory = this.movement?.score === score ? this.movement.memory : freshMemory()
    const first = compose(score, this.options(mood, 0, memory))
    const needs: [Instrument, number][] = []
    const tape = this.tape(score, mood)
    // Until a recording has arrived it may turn out to be missing, so have instruments ready too.
    if (!tape?.stems) {
      const { instruments, drums } = notesNeeded(score, first.events)
      for (const [i, zones] of instruments)
        for (const z of zones) {
          needs.push([i, z])
          this.orchestra.load(i, z, 2)
        }
      this.audio.bank.prepare([...drums], { takes: 2 })
    }
    this.pending = { score, mood, when, asked: this.clock, fade, first, needs, tape }
  }

  /** Start what was asked for, once its recording or instruments are there and the moment is right. */
  private begin(now: number) {
    const p = this.pending
    if (!p) return
    const ready = p.tape?.stems || (!p.tape?.loading && p.needs.every(([i, z]) => this.orchestra.ready(i, z)))
    const patience = this.movement ? 2.5 : PATIENCE
    if (!ready && this.clock - p.asked < patience) return
    const at = this.movement ? this.boundary(p.when, now + 0.06) : now + 0.08
    // Nothing changes until it's nearly time, so a change of mind costs nothing.
    if (at - now > AHEAD * 0.5) return
    const before = this.movement
    if (before) this.cut(at, before.score === p.score ? 0.5 : 1.4)
    this.dropStems(at, 1.2)
    if (this.bus && p.fade > 0) {
      this.bus.gain.setValueAtTime(0, at)
      this.bus.gain.linearRampToValueAtTime(1, at + p.fade)
    }
    if (before && before.score !== p.score) this.retire(before.score)
    this.movement = {
      score: p.score,
      mood: p.mood,
      def: p.score.moods[p.mood] as MoodDef,
      phrase: p.first,
      start: at,
      next: 0,
      index: 0,
      memory: p.first.memory,
      recorded: false,
    }
    this.pending = null
    this.audio.tonic = this.movement.phrase.key.tonic
    this.startStems(this.movement, at)
    this.onMood?.(this.movement.mood)
    if (before?.score !== p.score) this.expectTrouble(p.score)
  }

  /** A fight can break out at any moment, so have its instruments made while things are calm. */
  private expectTrouble(score: ScoreDef) {
    const moods = new Set((['tension', 'combat', 'boss1'] as const).map((m) => moodOf(score, m)))
    this.prepare(score.name, [...moods])
  }

  /** Let go of a score's channels and instruments once its last notes have faded. */
  private retire(old: ScoreDef) {
    setTimeout(() => {
      if (this.movement?.score === old || this.pending?.score === old) return
      for (const [k, s] of this.strips) {
        if (!k.startsWith(`${old.name}:`)) continue
        this.strips.delete(k)
        s.gain.disconnect()
        s.pan.disconnect()
        s.send.disconnect()
      }
      for (const k of this.tapes.keys()) if (k.startsWith(`${old.name}:`)) this.tapes.delete(k)
      const keep = new Set(allStingers().flatMap((s) => s.lines.map((l) => l.instrument)))
      for (const score of [this.movement?.score, this.pending?.score])
        for (const p of Object.values(score?.parts ?? {})) if (p.instrument) keep.add(p.instrument)
      this.orchestra.keep(keep)
    }, 7000)
  }

  /** The next moment at or after `from` where a change would sound deliberate. */
  private boundary(when: When, from: number): number {
    const m = this.movement
    if (!m || when === 'now') return from
    const { step, meter, length } = m.phrase
    const at = (from - m.start) / step
    if (when === 'phrase') return m.start + length * step
    if (at >= length) return m.start + length * step
    const bar = Math.floor(at / meter.steps) * meter.steps
    if (when === 'bar') return m.start + (at - bar < 0.05 ? bar : bar + meter.steps) * step
    const beats = [...meter.pulses, meter.steps].map((p) => bar + p)
    return m.start + (beats.find((b) => b >= at - 0.05) ?? bar + meter.steps) * step
  }

  private advance(m: Movement, now: number) {
    const until = now + AHEAD
    for (;;) {
      const p = m.phrase
      while (m.next < p.events.length && m.start + p.events[m.next].at * p.step < until) {
        const e = p.events[m.next++]
        if (m.recorded) continue
        const at = m.start + e.at * p.step
        // After a long pause, let missed notes go.
        if (at < now - 0.05 || presence(m.def, e.part, Math.max(this.level, this.intensity)) < 0.02) continue
        const strip = this.strip(this.bus?.context as BaseAudioContext, m.score, e.part)
        if (e.drum) this.hit(strip, e.drum, Math.max(at, now), e.velocity)
        else
          this.note(
            strip,
            findInstrument(m.score.parts[e.part].instrument),
            e.midi,
            Math.max(at, now),
            e.length * p.step,
            e.velocity,
            false,
          )
      }
      if (m.next < p.events.length || m.start + p.length * p.step > until) return
      m.start += p.length * p.step
      m.index++
      m.phrase = compose(m.score, this.options(m.mood, m.index, m.memory))
      m.memory = m.phrase.memory
      m.next = 0
      if (m.recorded) continue
      if (m.start < now - 1) m.start = now + 0.05
      // A recording that arrived late takes over here, where a phrase ends anyway.
      this.startStems(m, m.start)
    }
  }

  // --- sound ---

  private connect(ctx: BaseAudioContext) {
    if (this.bus) return
    const out = this.audio.mixer?.input('music') as AudioNode
    this.bus = new GainNode(ctx, { gain: 1 })
    this.bus.connect(out)
    const [l, r] = impulse('music', rooms.hall, ctx.sampleRate)
    const buffer = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: ctx.sampleRate })
    buffer.copyToChannel(l as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(r as Float32Array<ArrayBuffer>, 1)
    this.hall = new ConvolverNode(ctx, { buffer, disableNormalization: true })
    const level = new GainNode(ctx, { gain: fromDb(rooms.hall.level) })
    this.hall.connect(level).connect(this.bus)
  }

  private strip(ctx: BaseAudioContext, score: ScoreDef | null, part: string, o?: { gain: number; pan: number; wet: number }): Strip {
    const key = score ? `${score.name}:${part}` : part
    let s = this.strips.get(key)
    if (!s) {
      const p = score?.parts[part]
      const gain = new GainNode(ctx, { gain: o?.gain ?? 0 })
      const pan = new StereoPannerNode(ctx, { pan: o?.pan ?? p?.pan ?? 0 })
      const send = new GainNode(ctx, { gain: o?.wet ?? p?.wet ?? 0.3 })
      gain.connect(pan)
      pan.connect(this.bus as AudioNode)
      pan.connect(send).connect(this.hall as AudioNode)
      s = { gain, pan, send, now: o?.gain ?? 0 }
      this.strips.set(key, s)
    }
    return s
  }

  private note(strip: Strip, i: Instrument, midi: number, at: number, length: number, velocity: number, sting: boolean) {
    const found = this.orchestra.get(i, midi)
    const buffer = found?.sample.buffer
    if (!found || !buffer) {
      this.counts.missed++
      return
    }
    const { sample, zone } = found
    this.counts.played++
    if (zone !== zoneFor(i, midi)) this.counts.borrowed++
    const ctx = strip.gain.context
    const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: semitones(midi - zone) })
    if (sample.loop) {
      src.loop = true
      src.loopStart = sample.loop[0]
      src.loopEnd = sample.loop[1]
    }
    this.voice(
      strip,
      src,
      at,
      length,
      i.release,
      touchGain(velocity) * (buffer.numberOfChannels === 1 ? Math.SQRT2 : 1),
      touchCutoff(i, velocity),
      sting,
    )
  }

  private hit(strip: Strip, drum: string, at: number, velocity: number, sting = false) {
    const def = this.audio.bank.find(`drum/${drum}`)
    const buffer = def && this.audio.bank.take(def, 1)
    if (!buffer) return
    const src = new AudioBufferSourceNode(strip.gain.context, { buffer })
    this.voice(
      strip,
      src,
      at,
      buffer.duration,
      0.05,
      touchGain(velocity) * (buffer.numberOfChannels === 1 ? Math.SQRT2 : 1),
      1200 * 14 ** Math.min(1, velocity * 1.1),
      sting,
    )
  }

  private voice(
    strip: Strip,
    src: AudioBufferSourceNode,
    at: number,
    length: number,
    release: number,
    level: number,
    cutoff: number,
    sting: boolean,
  ) {
    const ctx = strip.gain.context
    const gain = new GainNode(ctx, { gain: level })
    let filter: BiquadFilterNode | null = null
    if (cutoff > 0 && cutoff < 11000) {
      filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: cutoff, Q: -3 })
      src.connect(filter).connect(gain).connect(strip.gain)
    } else src.connect(gain).connect(strip.gain)
    const end = at + length
    src.start(at)
    gain.gain.setTargetAtTime(0, end, release / 4)
    src.stop(end + release * 1.5)
    src.onended = () => {
      src.disconnect()
      filter?.disconnect()
      gain.disconnect()
    }
    this.notes.push({ src, gain, start: at, end, release, sting })
  }

  private playStinger(s: Stinger, events: ReturnType<typeof writeStinger>, at: number, step: number) {
    const ctx = this.bus?.context as BaseAudioContext
    for (const e of events) {
      const l = s.lines[e.line]
      if (e.drum)
        this.hit(
          this.strip(ctx, null, 'sting:drums', { gain: fromDb(STING - 2), pan: 0, wet: 0.35 }),
          e.drum,
          at + e.at * step,
          e.velocity,
          true,
        )
      else
        this.note(
          this.strip(ctx, null, `sting:${s.name}:${e.line}`, { gain: fromDb(STING + (l.gain ?? 0)), pan: l.pan ?? 0, wet: l.wet ?? 0.4 }),
          findInstrument(l.instrument),
          e.midi,
          at + e.at * step,
          e.length * step,
          e.velocity,
          true,
        )
    }
  }

  /** End the current music at a moment: notes not yet begun are dropped, and the rest let go. */
  private cut(at: number, fade: number) {
    for (const n of this.notes) {
      if (n.sting) continue
      if (n.start >= at - 0.01) {
        n.src.onended = null
        n.src.stop()
        n.src.disconnect()
        n.gain.disconnect()
        n.end = 0
      } else if (n.end > at) {
        const tail = Math.max(fade, n.release)
        n.gain.gain.cancelScheduledValues(at)
        n.gain.gain.setTargetAtTime(0, at, tail / 4)
        n.src.stop(at + tail * 1.5)
        n.end = at
      }
    }
  }

  // --- recordings ---

  /** The recording of a mood, fetched the first time. Null if it has none. */
  private tape(score: ScoreDef, mood: Mood): Tape | null {
    const files = score.stems?.[mood]
    if (!files?.length) return null
    const key = `${score.name}:${mood}`
    const known = this.tapes.get(key)
    if (known) return known
    const tape: Tape = { stems: null, loading: true, done: Promise.resolve() }
    tape.done = this.loadStems(files, mood)
      .then(
        (stems) => {
          tape.stems = stems
        },
        (e) => console.warn(`Audio: could not load the recording of "${score.name}" (${mood}), so its written parts will play. ${e}`),
      )
      .then(() => {
        tape.loading = false
      })
    this.tapes.set(key, tape)
    return tape
  }

  private async loadStems(files: readonly Stem[], mood: Mood): Promise<Tape['stems']> {
    const { bank } = this.audio
    const buffers = await Promise.all(files.map((f) => bank.open(f.url)))
    const [{ sampleRate, duration }] = buffers
    // Listen to the middle of it, as it sounds at an ordinary intensity, and match that to the mood.
    const seconds = Math.min(20, duration)
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate)
    files.forEach((f, i) => {
      const src = new AudioBufferSourceNode(ctx, { buffer: buffers[i] })
      src.connect(new GainNode(ctx, { gain: fromDb(f.gain ?? 0) * entrance(f.from, f.full, 0.6) })).connect(ctx.destination)
      src.start(0, (duration - seconds) / 2)
    })
    const mix = await ctx.startRendering()
    const { level = -120 } = await bank.queue.run({ kind: 'measure', channels: channelsOf(mix), rate: sampleRate }, 4)
    const trim = level > -70 ? moodLevels[mood] - level : 0
    return files.map((f, i) => ({ buffer: buffers[i], from: f.from, full: f.full, level: fromDb((f.gain ?? 0) + trim) }))
  }

  private startStems(m: Movement, at: number) {
    const stems = this.tape(m.score, m.mood)?.stems
    if (!stems || !this.bus) return
    m.recorded = true
    for (const { buffer, from, full, level } of stems) {
      const now = entrance(from, full, this.level) * level
      const gain = new GainNode(this.bus.context, { gain: now })
      const src = new AudioBufferSourceNode(this.bus.context, { buffer, loop: true })
      src.connect(gain).connect(this.bus)
      src.start(at)
      this.stems.push({ src, gain, from, full, level, now, start: at })
    }
  }

  private dropStems(at: number, fade: number) {
    for (const s of this.stems) {
      s.gain.gain.setTargetAtTime(0, at, fade / 4)
      s.src.onended = () => s.gain.disconnect()
      if (s.start >= at - 0.01) s.src.stop()
      else s.src.stop(at + fade * 1.5)
    }
    this.stems = []
  }
}

const AMBIENCE = ['ambience'] as const
/** Level of stingers, in decibels. They sit a little above the score. */
const STING = 7
