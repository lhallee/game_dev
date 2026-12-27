import { impulse, rooms } from '../engine/rooms.ts'
import { findSound } from '../sounds/index.ts'
import { fromDb, readAt, Svf, semitones } from '../synth/dsp.ts'
import { fft } from '../synth/fft.ts'
import { renderSound } from '../synth/render.ts'
import type { SoundDef } from '../synth/types.ts'
import { compose, freshMemory, type NoteEvent, type Phrase } from './composer.ts'
import { findInstrument, type RenderedNote, renderNote } from './instruments.ts'
import { partGain, presence, touchCutoff, touchGain, zoneFor } from './mixing.ts'
import type { Motif } from './motif.ts'
import { type Mood, type MoodDef, moodOf, type ScoreDef } from './score.ts'

/**
 * Plays a score into memory instead of the speakers, with the same samples,
 * levels, and echo as the live player. For checking balance, exporting music
 * to a file, and seeing what it looks like.
 */
export interface OfflineOptions {
  mood: Mood
  /** 0..1. */
  intensity?: number
  phrases?: number
  /** First phrase. */
  from?: number
  seed?: number
  theme?: Motif | null
  rate?: number
  /** Only these parts. */
  solo?: readonly string[]
}

const notes = new Map<string, RenderedNote>()
const drums = new Map<string, Float32Array[]>()

export function renderMusic(
  score: ScoreDef,
  o: OfflineOptions,
): { channels: [Float32Array, Float32Array]; rate: number; phrases: Phrase[] } {
  const rate = o.rate ?? 32000
  const intensity = o.intensity ?? 0.6
  const def = score.moods[moodOf(score, o.mood)] as MoodDef
  const phrases: Phrase[] = []
  let memory = freshMemory()
  let seconds = 0
  const starts: number[] = []
  const first = o.from ?? 0
  for (let i = 0; i < first + (o.phrases ?? 2); i++) {
    const p = compose(score, { mood: o.mood, index: i, seed: o.seed, theme: o.theme, memory })
    memory = p.memory
    if (i < first) continue
    phrases.push(p)
    starts.push(seconds)
    seconds += p.length * p.step
  }
  const n = Math.ceil((seconds + 3.5) * rate)
  const dry: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  const wet: [Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n)]
  phrases.forEach((p, k) => {
    for (const e of p.events) {
      const here = presence(def, e.part, intensity)
      if (here <= 0.01 || (o.solo && !o.solo.includes(e.part))) continue
      play(score, def, e, starts[k] + e.at * p.step, e.length * p.step, here, rate, dry, wet)
    }
  })
  const [l, r] = impulse('music', rooms.hall, rate)
  const g = fromDb(rooms.hall.level)
  convolve(wet[0], l, g, dry[0])
  convolve(wet[1], r, g, dry[1])
  return { channels: dry, rate, phrases }
}

function play(
  s: ScoreDef,
  def: MoodDef,
  e: NoteEvent,
  at: number,
  length: number,
  here: number,
  rate: number,
  dry: Float32Array[],
  wet: Float32Array[],
) {
  const part = s.parts[e.part]
  const level = partGain(s, def, e.part) * touchGain(e.velocity) * here
  let channels: Float32Array[]
  let speed = 1
  let loop: RenderedNote['loop']
  let cutoff = 0
  let release = 0
  if (e.drum) {
    const name = `drum/${e.drum}`
    const take = Math.round(e.at * 7) % 4
    const key = `${name}:${take}:${rate}`
    let r = drums.get(key)
    if (!r) {
      const sound = findSound(name)
      if (!sound) throw new Error(`Score "${s.name}": there is no drum called "${e.drum}".`)
      r = renderSound(sound as SoundDef, take % (sound.variations ?? 3), rate).channels
      drums.set(key, r)
    }
    channels = r
    cutoff = 1200 * 14 ** Math.min(1, e.velocity * 1.1)
  } else {
    const i = findInstrument(part.instrument)
    const z = zoneFor(i, e.midi) as number
    const key = `${i.name}:${z}:${rate}`
    let r = notes.get(key)
    if (!r) {
      r = renderNote(i, z, rate)
      notes.set(key, r)
    }
    channels = r.channels
    loop = r.loop
    speed = semitones(e.midi - z)
    cutoff = touchCutoff(i, e.velocity)
    release = i.release
  }
  const start = Math.round(at * rate)
  const off = release > 0 ? length * rate : Infinity
  const fade = release > 0 ? Math.exp(-4 / (release * rate)) : 1
  const pan = part.pan ?? 0
  const mono = channels.length === 1
  const gl = mono ? Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2 : Math.min(1, 1 - pan)
  const gr = mono ? Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2 : Math.min(1, 1 + pan)
  const send = part.wet ?? 0.3
  for (let c = 0; c < 2; c++) {
    const x = channels[mono ? 0 : c]
    const g = level * (c === 0 ? gl : gr)
    const svf = new Svf(rate)
    if (cutoff > 0) svf.set('low', cutoff, 0.6)
    let env = 1
    let p = 0
    for (let i = start; i < dry[c].length; i++) {
      if (i - start > off) {
        env *= fade
        if (env < 0.001) break
      }
      if (loop && p >= loop[1] * rate - 1) p -= (loop[1] - loop[0]) * rate
      if (!loop && p >= x.length) break
      let v = readAt(x, p) * g * env
      if (cutoff > 0) v = svf.tick(v)
      if (i >= 0) {
        dry[c][i] += v
        wet[c][i] += v * send
      }
      p += speed
    }
  }
}

/** Add `x` heard through an impulse response to `out`, in blocks. */
export function convolve(x: Float32Array, h: Float32Array, gain: number, out: Float32Array) {
  let size = 1
  while (size < h.length * 2) size <<= 1
  const step = size - h.length
  const hr = new Float64Array(size)
  const hi = new Float64Array(size)
  hr.set(h)
  fft(hr, hi)
  for (let at = 0; at < x.length; at += step) {
    const re = new Float64Array(size)
    const im = new Float64Array(size)
    for (let i = 0; i < step && at + i < x.length; i++) re[i] = x[at + i]
    fft(re, im)
    for (let k = 0; k < size; k++) {
      const a = re[k] * hr[k] - im[k] * hi[k]
      // Conjugated, so another forward transform acts as the inverse.
      im[k] = -(re[k] * hi[k] + im[k] * hr[k])
      re[k] = a
    }
    fft(re, im)
    for (let i = 0; i < size && at + i < out.length; i++) out[at + i] += (re[i] / size) * gain
  }
}
