import { hashString, Rng } from '@gf/core/math/rng'
import { punch } from '../synth/analyze.ts'
import { applyFilter, blockDc, type FilterSpec, fadeEdges, fromDb, limit, midiHz, Noise, readAt, Svf, semitones } from '../synth/dsp.ts'
import { pluckString, renderLayer } from '../synth/layers.ts'
import type { Material } from '../synth/types.ts'

/**
 * Instruments described as data. A few notes of each are rendered once and
 * stretched to the notes between, the way sampled instruments work.
 */
interface InstrumentBase {
  name: string
  about?: string
  /** MIDI notes where it sounds like itself. */
  range: readonly [low: number, high: number]
  /** Semitones between rendered notes. */
  every?: number
  /** Decibels against other instruments playing equally hard. */
  level?: number
  /** Seconds a note takes to die once it is let go. */
  release: number
  /** Low-pass for the softest and loudest playing, in Hz. Hard playing is brighter. */
  tone?: readonly [soft: number, loud: number]
  /** Shape of the body it resonates in. */
  body?: readonly FilterSpec[]
}

/** Strings set moving by a finger, nail, or pick. */
export interface PluckedInstrument extends InstrumentBase {
  kind: 'plucked'
  /** Seconds to fade by 60 dB at the bottom and top of the range. */
  decay: readonly [low: number, high: number]
  bright: number
  position: number
  /** Strings per note, and how far apart they are tuned, in cents. */
  strings?: number
  detune?: number
  /** Semitones sharp at the moment of the pluck. Hard-plucked strings start sharp. */
  twang?: number
  /** Knock of the hand on the body, in decibels. */
  knock?: number
}

/** Things that ring in fixed proportions: bells, bars, tines, and piano strings. */
export interface StruckInstrument extends InstrumentBase {
  kind: 'struck'
  /** `[times the pitch, decibels, seconds to fade 60 dB]` for each partial. */
  partials: readonly (readonly [ratio: number, db: number, seconds: number])[] | PianoString
  /** How ringing shortens as pitch rises: 0 not at all, 1 halves it every octave. */
  shorten?: number
  strings?: number
  detune?: number
  /** 0 is a felt mallet, 1 is metal. */
  hardness: number
  knock?: { material: Material; freq: number; gain: number }
}
interface PianoString {
  count: number
  /** Decibels lost with each doubling of frequency. */
  slope: number
  /** How far stiffness pushes high partials sharp. */
  stiffness: number
  /** Seconds the lowest partial rings at middle C. */
  seconds: number
}

/** One or more players holding a note: bows, breath, brass, and voices. */
export interface HeldInstrument extends InstrumentBase {
  kind: 'held'
  players: number
  /** Cents between the outermost players. */
  detune: number
  /** Seconds to speak. */
  attack: number
  /** Decibels lost with each doubling of frequency, when dark and when bright. */
  slope: readonly [dark: number, bright: number]
  /** Brightness as the note starts and once it settles, 0..1. */
  bright: readonly [start: number, settled: number]
  /** Decibels taken from even partials. Closed pipes have few. */
  hollow?: number
  /** Beats per second, depth in cents, and seconds before it begins. */
  vibrato: readonly [rate: number, cents: number, delay: number]
  /** Decibels of breath or bow noise, the frequency it centers on as a multiple of the pitch, and its resonance. */
  air?: { gain: number; at: number; q: number; hiss?: number }
  /** Extra noise as the note begins, in decibels. */
  chiff?: number
  /** Semitones below the note where it starts, and seconds to arrive. */
  scoop?: readonly [semitones: number, seconds: number]
  /** Resonances of a throat, side by side: `[Hz, decibels, width in Hz]`. */
  throat?: readonly (readonly [hz: number, db: number, width: number])[]
  /** Fades by itself in this many seconds, for short strokes. */
  fade?: number
  /** How far apart players sit, 0..1. */
  width?: number
}

export type Instrument = PluckedInstrument | StruckInstrument | HeldInstrument

const instruments = new Map<string, Instrument>()
export function registerInstruments(...list: Instrument[]) {
  for (const i of list) instruments.set(i.name, i)
}
export const allInstruments = () => [...instruments.values()]
export function findInstrument(name: string): Instrument {
  const i = instruments.get(name)
  if (!i) throw new Error(`There is no instrument called "${name}". Choose from: ${[...instruments.keys()].join(', ')}.`)
  return i
}

/** Every note is rendered to this loudness, in LUFS, before its instrument's own level. */
export const NOTE_LEVEL = -24

export interface RenderedNote {
  channels: Float32Array[]
  /** Loop points in seconds, for notes that can be held. */
  loop?: [start: number, end: number]
}

/** The notes of an instrument that are worth rendering. */
export function zones(i: Instrument): number[] {
  const every = i.every ?? 4
  const out: number[] = []
  for (let n = i.range[0] + Math.floor(every / 2); n < i.range[1] + every / 2; n += every) out.push(n)
  return out
}

export function renderNote(i: Instrument, note: number, rate: number): RenderedNote {
  const rng = new Rng(hashString(`${i.name}:${note}`))
  const r =
    i.kind === 'plucked'
      ? renderPlucked(i, note, rate, rng)
      : i.kind === 'struck'
        ? renderStruck(i, note, rate, rng)
        : renderHeld(i, note, rate, rng)
  const g = fromDb(NOTE_LEVEL + (i.level ?? 0) - punch(r.channels, rate))
  for (const c of r.channels) for (let k = 0; k < c.length; k++) c[k] *= g
  limit(r.channels, 0.95, rate)
  return r
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const along = (i: InstrumentBase, note: number) => Math.min(1, Math.max(0, (note - i.range[0]) / (i.range[1] - i.range[0])))

function renderPlucked(i: PluckedInstrument, note: number, rate: number, rng: Rng): RenderedNote {
  const u = along(i, note)
  const decay = i.decay[0] * (i.decay[1] / i.decay[0]) ** u
  const count = i.strings ?? 1
  const n = Math.ceil(Math.min(decay * 0.85, 5) * rate)
  let out: Float32Array = new Float32Array(n)
  for (let s = 0; s < count; s++) {
    const cents = count > 1 ? (s / (count - 1) - 0.5) * (i.detune ?? 4) : 0
    const x = pluckString(midiHz(note + cents / 100), decay * rng.range(0.9, 1.1), i.bright, i.position, rng, rate, n / rate)
    // Two strings of a course are never struck at quite the same moment.
    const late = s === 0 ? 0 : Math.round(rng.range(0.0015, 0.004) * rate)
    for (let k = 0; k + late < n; k++) out[k + late] += x[k]
  }
  if (i.twang) out = repitch(out, rate, i.twang, 0.05)
  for (const f of i.body ?? []) applyFilter(out, f, rate)
  if (i.knock !== undefined)
    addScaled(out, renderLayer({ kind: 'strike', material: 'hollow', freq: 150, hardness: 0.35, decay: 1.2 }, rng, rate), i.knock)
  blockDc(out, rate)
  fadeEdges(out, 8, Math.round(rate * 0.4))
  return { channels: [out] }
}

/** Add something at a level relative to the loudest moment of what is already there. */
function addScaled(out: Float32Array, x: Float32Array, db: number) {
  let a = 0
  let b = 0
  for (const v of out) a = Math.max(a, Math.abs(v))
  for (const v of x) b = Math.max(b, Math.abs(v))
  const g = (fromDb(db) * a) / (b + 1e-9)
  for (let k = 0; k < Math.min(out.length, x.length); k++) out[k] += x[k] * g
}

/** Start sharp by some semitones and settle to pitch. */
function repitch(x: Float32Array, rate: number, sharp: number, seconds: number): Float32Array {
  const out = new Float32Array(x.length)
  let p = 0
  for (let k = 0; k < out.length; k++) {
    out[k] = readAt(x, p)
    p += semitones(sharp * Math.exp(-k / (seconds * rate)))
  }
  return out
}

function renderStruck(i: StruckInstrument, note: number, rate: number, rng: Rng): RenderedNote {
  const hz = midiHz(note)
  const octaves = (note - 60) / 12
  const shorter = 2 ** (-octaves * (i.shorten ?? 0.5))
  const list: [number, number, number][] = []
  if (Array.isArray(i.partials))
    for (const [r, db, s] of i.partials as readonly (readonly [number, number, number])[]) list.push([hz * r, fromDb(db), s * shorter])
  else {
    const p = i.partials as PianoString
    for (let k = 1; k <= p.count; k++) {
      // Low strings are longer and thicker, so their top partials ring sharp.
      const f = hz * k * Math.sqrt((1 + p.stiffness * k * k) / (1 + p.stiffness))
      // The hammer strikes an eighth of the way along, which silences every eighth partial.
      const node = Math.abs(Math.sin((Math.PI * k) / 8.2)) * 0.9 + 0.1
      list.push([f, fromDb(-p.slope * Math.log2(k)) * node * rng.range(0.8, 1.15), (p.seconds * shorter) / (1 + (f / 1500) ** 1.1)])
    }
  }
  const audible = list.filter(([f]) => f < rate * 0.45)
  const longest = Math.min(5.5, Math.max(...audible.map((p) => p[2])) * 0.8)
  const out = new Float32Array(Math.ceil(longest * rate))
  const count = i.strings ?? 1
  // A soft mallet stays in contact longer and only wakes the low partials.
  const contact = 0.0004 + (1 - i.hardness) ** 2 * 0.005
  for (const [f, g, t60] of audible) {
    const soft = 1 / (1 + (f * contact * 0.8) ** 2)
    for (let s = 0; s < count; s++) {
      const cents = count > 1 ? (s / (count - 1) - 0.5) * (i.detune ?? 1.5) * rng.range(0.7, 1.3) : 0
      const w = (2 * Math.PI * f * semitones(cents / 100)) / rate
      // Strings of one note trade energy, so the sound falls quickly and then lingers.
      const r = 10 ** (-3 / (t60 * (s === 0 ? 0.6 : 1.15) * rate))
      const c = 2 * r * Math.cos(w)
      const r2 = r * r
      const amp = (g * soft) / count
      let y1 = 0
      let y2 = -amp * Math.sin(w)
      const last = Math.min(out.length, Math.ceil(t60 * rate * 1.3))
      for (let k = 0; k < last; k++) {
        const y = c * y1 - r2 * y2
        y2 = y1
        y1 = y
        out[k] += y
      }
    }
  }
  const rise = Math.max(4, Math.round(contact * 0.7 * rate))
  for (let k = 0; k < rise; k++) out[k] *= 0.5 - 0.5 * Math.cos((Math.PI * k) / rise)
  if (i.knock)
    addScaled(
      out,
      renderLayer({ kind: 'strike', material: i.knock.material, freq: i.knock.freq, hardness: 0.3 + 0.5 * i.hardness }, rng, rate),
      i.knock.gain,
    )
  for (const f of i.body ?? []) applyFilter(out, f, rate)
  blockDc(out, rate)
  fadeEdges(out, 2, Math.round(rate * Math.min(0.5, longest * 0.3)))
  return { channels: [out] }
}

const TABLE = 2048

/** One cycle of a waveform with partials that fall off at a given slope. */
function table(hz: number, slope: number, hollow: number, rate: number, rng: Rng): Float32Array {
  const t = new Float32Array(TABLE + 1)
  const top = Math.min(rate * 0.45, 13000)
  for (let k = 1; k * hz < top && k < 160; k++) {
    const g = fromDb(slope * Math.log2(k) - (k % 2 === 0 ? hollow : 0))
    if (g < 1e-4) continue
    const phase = rng.range(-0.6, 0.6)
    for (let j = 0; j < TABLE; j++) t[j] += g * Math.sin((2 * Math.PI * k * j) / TABLE + phase)
  }
  let energy = 0
  for (let j = 0; j < TABLE; j++) energy += t[j] * t[j]
  const g = 1 / Math.sqrt(energy / TABLE)
  for (let j = 0; j < TABLE; j++) t[j] *= g
  t[TABLE] = t[0]
  return t
}

/**
 * Hold a note. Every wobble completes a whole number of turns per loop and
 * averages to zero, so the loop's end meets its start exactly.
 */
function renderHeld(i: HeldInstrument, note: number, rate: number, rng: Rng): RenderedNote {
  const hz = midiHz(note)
  // Settled means the attack, scoop, and vibrato are all fully under way.
  const settle = Math.max(i.attack * 1.6, i.vibrato[1] > 0 ? i.vibrato[2] + 0.35 : 0, (i.scoop?.[1] ?? 0) * 2.5, 0.25)
  const loopSeconds = Math.max(1, Math.round((i.players > 1 ? 2.6 : 1.9) * hz)) / hz
  const start = Math.round(settle * rate)
  const size = Math.round(loopSeconds * rate)
  const n = i.fade ? Math.ceil((i.fade * 1.1 + i.attack) * rate) : start + size
  const turn = (perSecond: number) => Math.max(1, Math.round(perSecond * loopSeconds)) / loopSeconds

  const dark = table(hz, i.slope[0], i.hollow ?? 0, rate, rng)
  const vivid = table(hz, i.slope[1], (i.hollow ?? 0) * 0.6, rate, rng)
  const stereo = i.players > 1 && (i.width ?? 0.8) > 0
  const sides = [new Float32Array(n), stereo ? new Float32Array(n) : null]
  for (let p = 0; p < i.players; p++) {
    const seat = i.players > 1 ? (p / (i.players - 1)) * 2 - 1 : 0
    const cents = i.players > 1 ? (seat * i.detune) / 2 + rng.range(-0.12, 0.12) * i.detune : 0
    // Cycles per loop must be whole.
    const f = Math.max(1, Math.round(hz * semitones(cents / 100) * loopSeconds)) / loopSeconds
    const rateV = turn(i.vibrato[0] * rng.range(0.9, 1.1))
    const depth = semitones((i.vibrato[1] * rng.range(0.75, 1.2)) / 100) - 1
    const phaseV = rng.float() * 6.283
    const sway = [1, 2, 3].map((k) => ({ rate: k / loopSeconds, phase: rng.float() * 6.283, amount: rng.range(0.3, 1) / k }))
    const loose = i.players > 1 ? 0.0012 : 0.0006
    const late = i.players > 1 ? rng.range(0, 0.05) * Math.min(1, i.attack * 4) : 0
    const attack = i.attack * rng.range(0.85, 1.2)
    const angle = ((seat * (stereo ? (i.width ?? 0.8) : 0) * rng.range(0.8, 1.1) + 1) * Math.PI) / 4
    const gl = Math.cos(angle) / Math.sqrt(i.players)
    const gr = Math.sin(angle) / Math.sqrt(i.players)
    let phase = rng.float()
    let step = f / rate
    let level = 0
    let shine = 0
    for (let k = 0; k < n; k++) {
      if (k % 16 === 0) {
        const s = k / rate
        const on = Math.min(1, Math.max(0, (s - i.vibrato[2]) / 0.3))
        const wave = Math.sin(6.28318 * rateV * s + phaseV)
        let w = 0
        for (const y of sway) w += y.amount * Math.sin(6.28318 * y.rate * s + y.phase)
        let m = 1 + depth * on * wave + loose * w
        if (i.scoop) m *= semitones(-i.scoop[0] * Math.exp((-3 * s) / i.scoop[1]))
        step = (f * m) / rate
        const x = Math.min(1, Math.max(0, (s - late) / attack))
        level = x * x * (3 - 2 * x) * (1 + 0.1 * on * wave + 0.06 * w)
        if (i.fade) level *= Math.exp((-6.9 * Math.max(0, s - attack)) / i.fade)
        shine = lerp(i.bright[0], i.bright[1], Math.min(1, s / Math.max(0.05, i.attack * 1.5))) * (1 + 0.15 * on * wave)
      }
      const q = phase * TABLE
      const j = q | 0
      const e = q - j
      const a = dark[j] + (dark[j + 1] - dark[j]) * e
      const b = vivid[j] + (vivid[j + 1] - vivid[j]) * e
      const v = (a + (b - a) * shine) * level
      sides[0]![k] += v * gl
      if (sides[1]) sides[1][k] += v * gr
      phase += step
      phase -= phase | 0
    }
  }
  if (!stereo) for (let k = 0; k < n; k++) sides[0]![k] *= Math.SQRT2

  const out = sides.filter((s): s is Float32Array<ArrayBuffer> => s !== null)
  for (const [side, x] of out.entries()) {
    if (i.air) {
      const src = new Noise(rng.fork(side + 40).int(1, 1e9))
      const pipe = new Svf(rate)
      pipe.set('band', hz * i.air.at, i.air.q)
      const hiss = new Svf(rate)
      hiss.set('high', 2500, 0.6)
      const g = fromDb(i.air.gain)
      const h = fromDb(i.air.hiss ?? -60)
      const c = i.chiff !== undefined ? fromDb(i.chiff) : 0
      for (let k = 0; k < n; k++) {
        const s = k / rate
        const w = src.pink() * 3
        const puff = c * Math.min(1, s / 0.012) * Math.exp(-s / 0.045)
        const body = Math.min(1, s / Math.max(0.02, i.attack * 0.6)) * (i.fade ? Math.exp((-6.9 * s) / i.fade) : 1)
        x[k] += pipe.tick(w) * Math.sqrt(i.air.q) * (g * body + puff) + hiss.tick(w) * (h * body + puff * 0.25)
      }
    }
    if (i.throat) sing(x, i.throat, rate)
    for (const f of i.body ?? []) applyFilter(x, f, rate)
    blockDc(x, rate)
  }
  if (i.fade) {
    for (const x of out) fadeEdges(x, 8, Math.round(rate * 0.05))
    return { channels: out }
  }
  // Tones already meet themselves. Blend a moment for the breath and the filters.
  const blend = Math.min(Math.round(rate * 0.06), start)
  for (const x of out) {
    for (let k = 0; k < blend; k++) {
      const t = k / blend
      const end = start + size - blend + k
      x[end] = x[end] * (1 - t) + x[start - blend + k] * t
    }
    fadeEdges(x, 8, 0)
  }
  return { channels: out, loop: [start / rate, (start + size) / rate] }
}

/** Shape a raw tone with the resonances of a throat. */
function sing(x: Float32Array, throat: readonly (readonly [number, number, number])[], rate: number) {
  const src = x.slice()
  x.fill(0)
  for (const [hz, db, width] of throat) {
    const svf = new Svf(rate)
    svf.set('band', hz, hz / width)
    const g = fromDb(db)
    for (let k = 0; k < x.length; k++) x[k] += svf.tick(src[k]) * g
  }
}

/** Wooden box of a lute or harp: a low air resonance, a woody middle, and no glare. */
const box = (air: number, wood: number, top: number): FilterSpec[] => [
  { type: 'peak', freq: air, q: 1.6, gain: 5 },
  { type: 'peak', freq: wood, q: 1.2, gain: 3 },
  { type: 'low', freq: top, q: 0.6 },
]
/** Violin family: air in the f-holes, main wood, a nasal dip, and the bridge's bite. */
const violin = (size: number, bite: number): FilterSpec[] => [
  { type: 'peak', freq: 280 / size, q: 2.2, gain: 5 },
  { type: 'peak', freq: 470 / size, q: 2, gain: 4.5 },
  { type: 'peak', freq: 1250 / size, q: 1.4, gain: -5 },
  { type: 'peak', freq: 2600 / size ** 0.5, q: 1.1, gain: bite },
  { type: 'low', freq: 6000 / size ** 0.4, q: 0.6 },
]
const ooh = [
  [360, 0, 90],
  [750, -7, 110],
  [2400, -26, 180],
  [2900, -28, 220],
] as const
const aah = [
  [680, 0, 110],
  [1100, -4, 130],
  [2500, -15, 190],
  [2950, -17, 230],
  [3500, -22, 300],
] as const

registerInstruments(
  // Plucked
  {
    kind: 'plucked',
    name: 'harp',
    about: 'Gut strings, round and warm.',
    range: [36, 91],
    every: 5,
    decay: [5.5, 1.3],
    bright: 0.42,
    position: 0.34,
    release: 0.9,
    tone: [1500, 7000],
    body: box(170, 420, 6500),
  },
  {
    kind: 'plucked',
    name: 'lute',
    about: 'Paired gut strings in a round-backed body.',
    range: [40, 79],
    decay: [2.8, 1.1],
    bright: 0.52,
    position: 0.17,
    strings: 2,
    detune: 5,
    release: 0.25,
    tone: [1800, 8000],
    knock: -20,
    body: box(125, 330, 7000),
  },
  {
    kind: 'plucked',
    name: 'oud',
    about: 'Fretless and dark, played with a long pick.',
    range: [36, 74],
    decay: [2.2, 0.8],
    bright: 0.4,
    position: 0.11,
    strings: 2,
    detune: 7,
    twang: 0.25,
    release: 0.18,
    tone: [1300, 6500],
    knock: -14,
    body: box(100, 260, 5000),
  },
  {
    kind: 'plucked',
    name: 'koto',
    about: 'Silk strings and ivory picks: a sharp start and a singing middle.',
    range: [45, 88],
    decay: [3.6, 1.2],
    bright: 0.68,
    position: 0.12,
    twang: 0.32,
    release: 0.7,
    tone: [2200, 11000],
    knock: -20,
    body: [
      { type: 'peak', freq: 240, q: 1.4, gain: 3 },
      { type: 'peak', freq: 1700, q: 1, gain: 3 },
    ],
  },
  {
    kind: 'plucked',
    name: 'dulcimer',
    about: 'Wire strings in pairs, struck with light hammers.',
    range: [48, 88],
    decay: [3.4, 1.4],
    bright: 0.78,
    position: 0.13,
    strings: 3,
    detune: 7,
    release: 1.2,
    tone: [2400, 12000],
    knock: -22,
    body: box(200, 620, 9500),
  },
  {
    kind: 'plucked',
    name: 'bass',
    about: 'Big gut strings pulled with a finger.',
    range: [26, 55],
    decay: [2.6, 1.5],
    bright: 0.2,
    position: 0.24,
    twang: 0.12,
    release: 0.2,
    tone: [700, 2600],
    knock: -18,
    body: box(90, 190, 2600),
  },
  // Struck
  {
    kind: 'struck',
    name: 'piano',
    about: 'An upright with felt laid over the strings.',
    range: [28, 96],
    every: 5,
    partials: { count: 26, slope: 5, stiffness: 0.00035, seconds: 7.5 },
    shorten: 0.55,
    strings: 2,
    detune: 1.6,
    hardness: 0.48,
    release: 0.35,
    tone: [900, 6500],
    knock: { material: 'hollow', freq: 110, gain: -25 },
    body: [
      { type: 'peak', freq: 180, q: 0.9, gain: 2.5 },
      { type: 'high', freq: 34 },
    ],
  },
  {
    kind: 'struck',
    name: 'bells',
    about: 'Small tuned bells with a long shimmer.',
    range: [60, 100],
    every: 5,
    partials: [
      [1, 0, 4.2],
      [2.003, -13, 2.4],
      [3.01, -10, 1.5],
      [4.18, -20, 0.9],
      [5.43, -23, 0.55],
      [6.8, -27, 0.3],
    ],
    shorten: 0.6,
    strings: 2,
    detune: 5,
    hardness: 0.75,
    release: 1.6,
    tone: [3000, 14000],
  },
  {
    kind: 'struck',
    name: 'chimes',
    about: 'Long tubes, like a church tower far away.',
    range: [48, 79],
    partials: [
      [0.5, -12, 4],
      [1, -3, 5],
      [1.5, -10, 3],
      [2, 0, 4],
      [3, -5, 2.4],
      [4.2, -10, 1.4],
      [5.4, -15, 0.8],
    ],
    shorten: 0.4,
    strings: 2,
    detune: 4,
    hardness: 0.55,
    release: 2.2,
    tone: [1800, 9000],
  },
  {
    kind: 'struck',
    name: 'glass',
    about: 'A music box: steel teeth on a wooden box.',
    range: [60, 100],
    every: 5,
    partials: [
      [1, 0, 2.6],
      [2, -22, 1],
      [6.24, -17, 0.35],
      [11.2, -28, 0.12],
    ],
    shorten: 0.7,
    strings: 2,
    detune: 3,
    hardness: 0.7,
    release: 0.9,
    tone: [2500, 12000],
    knock: { material: 'wood', freq: 480, gain: -26 },
  },
  {
    kind: 'struck',
    name: 'kalimba',
    about: 'Metal tines on a gourd, played with the thumbs.',
    range: [53, 88],
    partials: [
      [1, 0, 1.7],
      [2, -22, 0.6],
      [5.95, -11, 0.2],
      [13.4, -24, 0.08],
    ],
    shorten: 0.6,
    hardness: 0.55,
    release: 0.35,
    tone: [1500, 8000],
    knock: { material: 'hollow', freq: 210, gain: -13 },
    body: [{ type: 'peak', freq: 330, q: 1.2, gain: 3 }],
  },
  {
    kind: 'struck',
    name: 'marimba',
    about: 'Rosewood bars over gourds.',
    range: [41, 84],
    partials: [
      [1, 0, 1],
      [3.93, -9, 0.3],
      [9.3, -17, 0.1],
    ],
    shorten: 0.65,
    hardness: 0.5,
    release: 0.3,
    tone: [1200, 7000],
    knock: { material: 'wood', freq: 260, gain: -17 },
  },
  // Held
  {
    kind: 'held',
    name: 'strings',
    about: 'A dozen bowed strings in a warm room.',
    range: [36, 91],
    every: 5,
    players: 7,
    detune: 17,
    attack: 0.32,
    slope: [-9.5, -5.5],
    bright: [0.2, 0.62],
    vibrato: [5.3, 20, 0.35],
    air: { gain: -34, at: 6, q: 0.8, hiss: -38 },
    release: 0.45,
    tone: [1400, 7500],
    body: violin(1.25, 3.5),
    width: 0.9,
  },
  {
    kind: 'held',
    name: 'spiccato',
    about: 'The same strings bouncing the bow: short and driving.',
    range: [36, 84],
    every: 5,
    players: 6,
    detune: 13,
    attack: 0.018,
    fade: 0.55,
    slope: [-8.5, -4.5],
    bright: [0.95, 0.4],
    vibrato: [5.3, 0, 0],
    air: { gain: -24, at: 5, q: 0.7, hiss: -30 },
    chiff: -17,
    release: 0.09,
    tone: [1500, 8500],
    body: violin(1.25, 5),
    width: 0.8,
  },
  {
    kind: 'held',
    name: 'cello',
    about: 'One player, close by.',
    range: [36, 76],
    players: 1,
    detune: 0,
    attack: 0.13,
    slope: [-8, -5],
    bright: [0.35, 0.6],
    vibrato: [5.4, 24, 0.28],
    air: { gain: -33, at: 5, q: 0.8, hiss: -40 },
    chiff: -26,
    release: 0.22,
    tone: [1300, 6500],
    body: violin(1.9, 4),
  },
  {
    kind: 'held',
    name: 'fiddle',
    about: 'A folk violin with little vibrato and a grainy bow.',
    range: [55, 93],
    players: 1,
    detune: 0,
    attack: 0.055,
    slope: [-7, -4.5],
    bright: [0.6, 0.6],
    vibrato: [5.8, 13, 0.4],
    air: { gain: -31, at: 4, q: 0.8, hiss: -35 },
    chiff: -21,
    release: 0.12,
    tone: [1800, 8500],
    body: violin(1, 5),
    scoop: [0.4, 0.06],
  },
  {
    kind: 'held',
    name: 'flute',
    about: 'A wooden flute, plain and clear.',
    range: [60, 93],
    players: 1,
    detune: 0,
    attack: 0.07,
    slope: [-20, -12],
    bright: [0.3, 0.5],
    vibrato: [4.9, 13, 0.45],
    air: { gain: -25, at: 1, q: 5, hiss: -36 },
    chiff: -18,
    release: 0.12,
    tone: [1700, 7000],
  },
  {
    kind: 'held',
    name: 'ney',
    about: 'A reed blown across its rim: as much breath as note.',
    range: [57, 88],
    players: 1,
    detune: 0,
    attack: 0.09,
    slope: [-15, -9],
    bright: [0.3, 0.55],
    vibrato: [4.6, 24, 0.4],
    air: { gain: -17, at: 1, q: 3.5, hiss: -25 },
    chiff: -11,
    scoop: [0.7, 0.09],
    release: 0.16,
    tone: [1700, 7500],
    body: [{ type: 'peak', freq: 900, q: 1, gain: 2 }],
  },
  {
    kind: 'held',
    name: 'shakuhachi',
    about: 'A bamboo flute that slides into its notes.',
    range: [55, 86],
    players: 1,
    detune: 0,
    attack: 0.12,
    slope: [-18, -10],
    bright: [0.55, 0.4],
    vibrato: [4.3, 32, 0.6],
    air: { gain: -16, at: 2, q: 2.5, hiss: -23 },
    chiff: -9,
    scoop: [1.1, 0.13],
    release: 0.22,
    tone: [1500, 7500],
  },
  {
    kind: 'held',
    name: 'reed',
    about: 'A low reed pipe, soft and mournful.',
    range: [48, 81],
    players: 1,
    detune: 0,
    attack: 0.08,
    slope: [-9, -6],
    hollow: 12,
    bright: [0.3, 0.5],
    vibrato: [5, 16, 0.4],
    air: { gain: -30, at: 3, q: 1, hiss: -38 },
    chiff: -24,
    scoop: [0.35, 0.07],
    release: 0.13,
    tone: [1200, 5000],
    body: [
      { type: 'peak', freq: 620, q: 1.2, gain: 4 },
      { type: 'low', freq: 4200, q: 0.6 },
    ],
  },
  {
    kind: 'held',
    name: 'choir',
    about: 'Voices singing "ooh", far back.',
    range: [43, 84],
    players: 8,
    detune: 24,
    attack: 0.5,
    slope: [-11, -8],
    bright: [0.3, 0.6],
    vibrato: [5.4, 30, 0.4],
    air: { gain: -30, at: 3, q: 0.6, hiss: -36 },
    throat: ooh,
    release: 0.7,
    tone: [1400, 6000],
    width: 1,
  },
  {
    kind: 'held',
    name: 'chorus',
    about: 'The same voices wide open on "aah".',
    range: [43, 84],
    players: 8,
    detune: 26,
    attack: 0.28,
    slope: [-9, -6],
    bright: [0.45, 0.8],
    vibrato: [5.6, 34, 0.3],
    air: { gain: -30, at: 3, q: 0.6, hiss: -33 },
    throat: aah,
    release: 0.5,
    tone: [1800, 9000],
    width: 1,
  },
  {
    kind: 'held',
    name: 'brass',
    about: 'Low horns and trombones together.',
    range: [31, 69],
    players: 5,
    detune: 12,
    attack: 0.07,
    slope: [-11, -4],
    bright: [0.95, 0.5],
    vibrato: [4.8, 5, 0.6],
    air: { gain: -34, at: 3, q: 1 },
    chiff: -26,
    scoop: [0.25, 0.05],
    release: 0.18,
    tone: [600, 5500],
    body: [
      { type: 'peak', freq: 520, q: 1, gain: 4 },
      { type: 'low', freq: 5200, q: 0.6 },
    ],
    width: 0.6,
  },
  {
    kind: 'held',
    name: 'horn',
    about: 'A single horn across a valley.',
    range: [41, 77],
    players: 1,
    detune: 0,
    attack: 0.11,
    slope: [-14, -8],
    bright: [0.6, 0.45],
    vibrato: [4.7, 7, 0.5],
    scoop: [0.2, 0.06],
    release: 0.22,
    tone: [700, 4000],
    body: [
      { type: 'peak', freq: 420, q: 1, gain: 4 },
      { type: 'low', freq: 3200, q: 0.6 },
    ],
  },
  {
    kind: 'held',
    name: 'pad',
    about: 'A soft bed of tone, neither strings nor voices.',
    range: [36, 84],
    every: 6,
    players: 6,
    detune: 20,
    attack: 0.9,
    slope: [-16, -10],
    bright: [0.1, 0.5],
    vibrato: [0.8, 5, 0],
    release: 1.4,
    tone: [900, 4000],
    body: [{ type: 'low', freq: 2600, q: 0.6 }],
    width: 1,
  },
  {
    kind: 'held',
    name: 'halo',
    about: 'Bowed glass: nearly pure tones that shimmer against each other.',
    range: [55, 96],
    every: 6,
    players: 5,
    detune: 14,
    attack: 0.7,
    slope: [-24, -16],
    bright: [0.2, 0.5],
    vibrato: [3.1, 6, 0.1],
    air: { gain: -34, at: 4, q: 3, hiss: -44 },
    release: 1.6,
    tone: [2000, 9000],
    width: 1,
  },
  {
    kind: 'held',
    name: 'hurdy',
    about: 'A wheel bowing its strings without end.',
    range: [36, 67],
    players: 3,
    detune: 7,
    attack: 0.18,
    slope: [-7, -4.5],
    bright: [0.6, 0.6],
    vibrato: [1.6, 4, 0],
    air: { gain: -30, at: 5, q: 0.8, hiss: -33 },
    release: 0.3,
    tone: [1200, 5200],
    body: violin(1.5, 6),
    width: 0.4,
  },
)
