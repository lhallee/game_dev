import type { Entity } from '@gf/core'
import type { Vector3 } from 'three'
import type { AudioEngine, PlayOptions, SoundHandle } from '../engine/service.ts'
import type { SoundDef } from '../synth/types.ts'
import { planSpeech, type SpeechPlan, speechShapes, syllable } from './speech.ts'
import { findVoice, type VoiceDef } from './voices.ts'

export interface SayOptions {
  /** Whose voice. Also who `mouth` asks about. */
  who: string
  /** Use this voice instead of the one named after `who`. */
  voice?: string
  mood?: string
  /** Characters per second of the typewriter it goes with. */
  perSecond?: number
  /** Where it comes from. Leave both out for a conversation, which is heard clearly wherever the camera is. */
  at?: Vector3 | null
  follow?: Entity | null
  volume?: number
  /** A recording to play instead: a URL, or the name of a sound. */
  clip?: string | null
  /** Something said in passing. It overlaps with others and doesn't quiet the music. */
  aside?: boolean
}

/** A line being spoken. */
export interface Speech {
  readonly who: string
  readonly text: string
  readonly playing: boolean
  /** Total length in seconds. For a recording it is an estimate until the file has loaded. */
  readonly seconds: number
  /** How many characters have been said so far, to drive a typewriter from the voice. */
  readonly chars: number
  /** How far the mouth is open right now, 0..1. */
  readonly mouth: number
  stop(): void
}

interface Line {
  o: SayOptions
  text: string
  voice: VoiceDef
  id: string
  plan: SpeechPlan
  start: number
  next: number
  seconds: number
  /** The recording is on its way. Nothing is said yet. */
  waiting: boolean
  clip: SoundHandle | null
  /** How open the mouth is through a recording, `MOUTH_RATE` times a second. */
  openings: Float32Array | null
  over: boolean
}

/** Syllables are handed over this many seconds early, so frame rate doesn't make speech uneven. */
const AHEAD = 0.12
/** Longest to wait for a recording before saying the line in syllables. */
const PATIENCE = 4
const MOUTH_RATE = 50

/**
 * Speaks lines of text.
 *
 *   audio.voices.say('Not tonight. The ice is thin.', { who: 'mara', mood: 'wary' })
 *
 * Without recordings, people babble in their own voice. To use a recording for
 * a line, give it a `clip`, or set `recording` to look one up.
 */
export class Speaker {
  /** Find a recording for a line: a URL or a sound name. Null means babble. */
  recording: ((text: string, o: SayOptions) => string | null) | null = null
  /** Called when a line begins, for subtitles, and with null when it ends. */
  onLine: ((line: Speech | null) => void) | null = null
  /** Where someone is, for lines said in passing. */
  where: ((who: string) => Entity | Vector3 | null) | null = null
  /** Speak without recordings. Turn it off to hear recorded lines only. */
  babble = true
  /** Typing speed that speech follows unless told otherwise. */
  perSecond = 48

  private readonly audio: AudioEngine
  private readonly lines: Line[] = []
  private readonly prepared = new Set<string>()
  private clock = 0

  constructor(audio: AudioEngine) {
    this.audio = audio
  }

  /** True while someone in a conversation is speaking aloud. */
  get active() {
    return this.lines.some((l) => !l.o.aside && !l.over && (l.waiting || l.clip !== null || l.voice.style !== 'none'))
  }

  /** Say a line. A new line in a conversation cuts off the one before. */
  say(text: string, o: SayOptions): Speech {
    if (!o.aside) this.hush()
    const id = o.voice ?? o.who
    const voice = findVoice(id)
    if (o.aside && !o.at && o.follow === undefined) {
      const place = this.where?.(o.who)
      if (typeof place === 'number') o = { ...o, follow: place }
      else if (place) o = { ...o, at: place }
    }
    const plan = planSpeech(text, voice, { perSecond: o.perSecond ?? this.perSecond, mood: o.mood })
    const line: Line = {
      o,
      text,
      voice,
      id,
      plan,
      start: this.clock,
      next: 0,
      seconds: plan.seconds,
      waiting: false,
      clip: null,
      openings: null,
      over: false,
    }
    const clip = o.clip ?? this.recording?.(text, o) ?? null
    if (clip) this.playClip(line, clip)
    else this.prepare(id)
    this.lines.push(line)
    const speech = this.handle(line)
    if (!o.aside) this.onLine?.(speech)
    return speech
  }

  /** Stop the conversation's current line. */
  hush() {
    for (const l of this.lines) if (!l.o.aside) this.finish(l)
  }

  /** How far someone's mouth is open right now, 0..1. Animation can ask every frame. */
  mouth(who: string): number {
    let m = 0
    for (const l of this.lines) if (l.o.who === who) m = Math.max(m, this.openness(l))
    return m
  }

  /** Make someone's syllables ahead of time, so their first line starts at once. */
  prepare(who: string) {
    if (this.prepared.has(who)) return
    this.prepared.add(who)
    const v = findVoice(who)
    for (const shape of speechShapes(v)) this.audio.bank.wait(syllableOf(who, v, shape), 3)
  }

  update(dt: number) {
    this.clock += dt
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i]
      if (l.waiting && this.clock - l.start > PATIENCE) this.begin(l)
      const t = this.clock - l.start
      if (!l.over && !l.waiting && !l.clip && this.babble) this.advance(l, t)
      if (!l.over && !l.waiting && t > l.seconds + 0.1) this.finish(l)
      if (l.over) this.lines.splice(i, 1)
    }
  }

  private advance(l: Line, t: number) {
    const v = l.voice
    if (v.style === 'none') return
    const s = l.plan.syllables
    while (l.next < s.length && s[l.next].at < t + AHEAD) {
      const x = s[l.next++]
      if (x.at < t - 0.08) continue
      const o: PlayOptions = { ...this.place(l), delay: Math.max(0.001, x.at - t), pitch: x.pitch, volume: x.gain * (l.o.volume ?? 1) }
      if (v.style === 'blip') this.audio.play(v.blip ?? 'blip/mid', { ...o, pitch: x.pitch * (v.pitch / 150) })
      else this.audio.play(syllableOf(l.id, v, x.shape), o)
    }
  }

  private place(l: Line): PlayOptions {
    return { at: l.o.at, follow: l.o.follow, bus: 'voice', foreground: !l.o.aside, priority: l.o.aside ? 5 : 8, patient: false }
  }

  private playClip(l: Line, clip: string) {
    const { bank } = this.audio
    const name = bank.find(clip) ? clip : `recorded/${clip}`
    if (!bank.find(name)) bank.useFiles(name, [clip], { level: 2 })
    l.waiting = true
    bank.wait(bank.find(name) as SoundDef).then((b) => {
      if (l.over || !l.waiting) return
      this.begin(l)
      if (!b) return this.prepare(l.id)
      l.clip = this.audio.play(name, { ...this.place(l), volume: l.o.volume })
      l.seconds = b.duration
      l.openings = openings(b)
    })
  }

  /** The wait is over. Without a recording by now, the line is said in syllables rather than not at all. */
  private begin(l: Line) {
    l.waiting = false
    l.start = this.clock
  }

  private finish(l: Line) {
    if (l.over) return
    l.over = true
    l.clip?.stop(0.06)
    if (!l.o.aside) this.onLine?.(null)
  }

  private openness(l: Line): number {
    if (l.over || l.waiting) return 0
    const t = this.clock - l.start
    if (l.openings) return l.openings[Math.floor(t * MOUTH_RATE)] ?? 0
    if (l.voice.style === 'none') return 0
    let k = 0
    for (const s of l.plan.syllables) {
      if (s.at > t) break
      const since = t - s.at
      k = s.open * Math.min(1, since / 0.035) * Math.exp(-Math.max(0, since - 0.05) / 0.08)
    }
    return k
  }

  private handle(l: Line): Speech {
    const { finish, openness } = { finish: () => this.finish(l), openness: () => this.openness(l) }
    // The plan is for the typing speed. A recording has a pace of its own.
    const now = () => ((this.clock - l.start) * l.plan.seconds) / l.seconds
    return {
      who: l.o.who,
      text: l.text,
      get playing() {
        return !l.over
      },
      get seconds() {
        return l.seconds
      },
      get chars() {
        if (l.over) return l.text.length
        if (l.waiting) return 0
        const t = now()
        return l.plan.syllables.filter((s) => s.at <= t).at(-1)?.chars ?? 0
      },
      get mouth() {
        return openness()
      },
      stop: finish,
    }
  }
}

/** Definitions are kept, because the bank tells sounds apart by identity. */
const built = new Map<string, { v: VoiceDef; def: ReturnType<typeof syllable> }>()
function syllableOf(id: string, v: VoiceDef, shape: string) {
  const key = `${id}-${shape}`
  let b = built.get(key)
  if (!b || b.v !== v) built.set(key, (b = { v, def: syllable(id, v, shape) }))
  return b.def
}

/** Loudness through a recording, as how open a mouth would be. */
export function openings(b: AudioBuffer): Float32Array {
  const x = b.getChannelData(0)
  const hop = Math.round(b.sampleRate / MOUTH_RATE)
  const out = new Float32Array(Math.ceil(x.length / hop))
  let top = 1e-6
  for (let i = 0; i < out.length; i++) {
    let sum = 0
    // Every fourth sample is plenty to tell loud from quiet.
    for (let k = i * hop; k < Math.min(x.length, (i + 1) * hop); k += 4) sum += x[k] * x[k]
    out[i] = Math.sqrt(sum / (hop / 4))
    top = Math.max(top, out[i])
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, out[i] / top - 0.06) * 1.4) ** 0.8
  return out
}
