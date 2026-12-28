import { hypot } from '@gf/core'
import type { Rng } from '@gf/core/math/rng'
import { applyFilter, type Curve, curveAt, fromDb, Noise, Svf, saturate, semitones } from './dsp.ts'
import type { Envelope, GrainLayer, Layer, Material, NoiseLayer, PluckLayer, StrikeLayer, ToneLayer, VoiceLayer, Vowel } from './types.ts'

const TAU = Math.PI * 2

/** D, the pitch that tuned sounds are written in. */
export const D3 = 146.832

/** Everything a layer needs to know while rendering. `pitch` already includes its random variation. */
interface Take {
  rng: Rng
  pitch: number
  rate: number
  /** Seconds that a steady layer lasts. */
  hold: number
  /** Length of the loop being made, or 0. Steady pitches are nudged to fit it a whole number of times. */
  loop: number
}

const fit = (perSecond: number, loop: number) => (loop > 0 ? Math.max(1, Math.round(perSecond * loop)) / loop : perSecond)

const isPoints = (e: Envelope): e is readonly (readonly [number, number])[] => typeof e[0] !== 'number'

function samples(e: Envelope, t: Take): number {
  const seconds = e === 'hold' ? t.hold : isPoints(e) ? e[e.length - 1][0] : e[0] + e[1] + e[2]
  return Math.ceil(seconds * t.rate)
}

function applyEnvelope(x: Float32Array, e: Envelope, rate: number) {
  if (e === 'hold') return
  if (isPoints(e)) {
    let k = 0
    for (let i = 0; i < x.length; i++) {
      const t = i / rate
      while (k < e.length - 2 && t > e[k + 1][0]) k++
      const [t0, v0] = e[k]
      const [t1, v1] = e[Math.min(k + 1, e.length - 1)]
      const f = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 1
      x[i] *= v0 + (v1 - v0) * f
    }
    return
  }
  const [a, h, d] = e
  const an = a * rate
  const dn = (a + h) * rate
  // 60 dB down by the end of the decay, then eased to true silence.
  const k = d > 0 ? Math.exp(-6.9 / (d * rate)) : 0
  let g = 1
  for (let i = 0; i < x.length; i++) {
    if (i < an) {
      const t = i / an
      x[i] *= t * (2 - t)
    } else if (i > dn) {
      g *= k
      x[i] *= g
    }
  }
}

// --- materials ---

interface MaterialModel {
  ratios: readonly number[]
  /** Loudness of each mode in dB. Missing entries fall off with frequency. */
  tilt: number
  /** Seconds to fall 60 dB at 1 kHz, and how much faster high modes die. */
  ring: number
  damping: number
  /** Splits each mode into a close pair, in cents. The beating is what makes metal shimmer. */
  split?: number
  /** Random detune per take, in cents. Real objects are never struck in quite the same place. */
  loose: number
}

const plateRatios = [1, 2.5, 4, 5, 6.5, 8.5, 9, 10, 12.5, 13, 14.5, 16, 17, 18.5, 20].map((r) => r ** 0.92)

export const materials: Record<Material, MaterialModel> = {
  wood: { ratios: [1, 1.58, 2.24, 2.92, 3.7, 4.52, 5.6, 7.1, 8.9], tilt: -2.8, ring: 0.055, damping: 0.6, loose: 60 },
  hollow: { ratios: [0.52, 1, 1.49, 2.1, 2.8, 3.9, 5.3, 6.9], tilt: -3.6, ring: 0.05, damping: 0.62, loose: 40 },
  stone: { ratios: [1, 1.37, 1.73, 2.21, 2.64, 3.31, 4.07, 5.2, 6.4, 7.7, 9.3], tilt: -1.8, ring: 0.045, damping: 0.35, loose: 90 },
  blade: {
    ratios: [1, 1.93, 2.756, 3.84, 5.404, 7.21, 8.933, 11.1, 13.34, 16.2, 18.64],
    tilt: -1.5,
    ring: 0.95,
    damping: 0.42,
    split: 5,
    loose: 18,
  },
  plate: { ratios: plateRatios, tilt: -1.9, ring: 0.42, damping: 0.6, split: 7, loose: 35 },
  glass: { ratios: [1, 2.32, 4.25, 6.63, 9.38, 12.2], tilt: -2.6, ring: 0.42, damping: 0.55, split: 4, loose: 40 },
  crystal: { ratios: [1, 2, 3.01, 4.17, 5.43, 6.8, 8.21], tilt: -4.5, ring: 2.6, damping: 0.8, split: 6, loose: 4 },
  bell: {
    ratios: [0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011, 4.166, 5.433, 6.796, 8.215],
    tilt: -2.4,
    ring: 2.8,
    damping: 0.75,
    split: 3,
    loose: 3,
  },
  bone: { ratios: [1, 2.3, 3.9, 5.1, 7.2], tilt: -2.4, ring: 0.05, damping: 0.4, loose: 80 },
  ice: { ratios: [1, 1.61, 2.32, 3.4, 4.25, 5.5, 6.63, 8.1, 9.38], tilt: -1.4, ring: 0.2, damping: 0.45, split: 9, loose: 90 },
  skin: { ratios: [1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 4.06], tilt: -3.4, ring: 0.11, damping: 0.75, loose: 14 },
  flesh: { ratios: [1, 1.7, 2.45, 3.6], tilt: -4.5, ring: 0.0095, damping: 0.8, loose: 90 },
  coin: { ratios: [1, 1.52, 2.31, 2.89, 3.77, 4.71], tilt: -1.6, ring: 0.95, damping: 0.4, split: 6, loose: 45 },
}

interface Mode {
  freq: number
  gain: number
  t60: number
}

function modesOf(m: MaterialModel, freq: number, decay: number, t: Take): Mode[] {
  const out: Mode[] = []
  m.ratios.forEach((ratio, i) => {
    const f = freq * t.pitch * ratio * semitones((t.rng.gauss() * m.loose) / 100)
    if (f > t.rate * 0.45) return
    // Where it is struck decides which modes speak.
    const gain = fromDb(m.tilt * i + t.rng.range(-3.5, 1.5))
    const free = (m.ring * decay * t.rng.range(0.85, 1.15)) / (f / 1000) ** m.damping
    // Large bells really do ring for a minute. In a game, six seconds is plenty.
    const t60 = free / hypot(1, free / 6)
    if (m.split) {
      const s = semitones((m.split * t.rng.range(0.6, 1.4)) / 200)
      out.push({ freq: f * s, gain: gain * 0.6, t60 }, { freq: f / s, gain: gain * 0.5, t60: t60 * 0.85 })
    } else out.push({ freq: f, gain, t60 })
  })
  return out
}

/** Ring a bank of modes with any input. Output is about as loud as a single unit-strength mode. */
function ring(input: Float32Array, modes: Mode[], out: Float32Array, rate: number, bend = 0) {
  for (const m of modes) {
    const r = 10 ** (-3 / (m.t60 * rate))
    const w = (TAU * m.freq) / rate
    let c = 2 * r * Math.cos(w)
    const r2 = r * r
    // Feeding the difference of inputs keeps each mode silent at 0 Hz. Otherwise a soft push would shove the speaker.
    const g = m.gain * 0.5
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    // Once it has rung out and nothing drives it, stop early.
    const last = Math.min(out.length, input.length + Math.ceil(m.t60 * rate * 1.35))
    const bendRate = bend !== 0 ? Math.exp(-1 / (0.035 * rate)) : 0
    let b = bend
    for (let i = 0; i < last; i++) {
      if (bend !== 0 && i % 16 === 0) {
        c = 2 * r * Math.cos(w * semitones(b))
        b *= bendRate ** 16
      }
      const x = i < input.length ? input[i] : 0
      const y = (x - x2) * g + c * y1 - r2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      out[i] += y
    }
  }
}

function renderStrike(l: StrikeLayer, t: Take): Float32Array {
  const m = materials[l.material]
  const hard = l.hardness ?? 0.6
  const modes = modesOf(m, l.freq, l.decay ?? 1, t)
  const longest = Math.max(...modes.map((x) => x.t60))
  const out = new Float32Array(Math.ceil((longest * 1.1 + 0.02) * t.rate))
  // The blow: a brief push, longer and rounder for soft things, with grit for hard ones.
  const contact = Math.max(3, Math.round((0.0002 + (1 - hard) ** 2 * 0.006) * t.rate))
  const hit = new Float32Array(contact * 2 + 40)
  const noise = new Noise(t.rng.int(1, 1e9))
  const grit = (0.9 * hard * hard) / Math.sqrt(hit.length)
  for (let i = 0; i < hit.length; i++) {
    // The push has unit area, so slow modes always ring at unit strength.
    const s = i < contact ? Math.sin((Math.PI * i) / contact) : 0
    hit[i] = (s * Math.PI) / 2 / contact + noise.white() * grit * Math.exp((-4 * i) / hit.length)
  }
  ring(hit, modes, out, t.rate, l.bend ?? 0)
  return out
}

function renderNoise(l: NoiseLayer, t: Take): Float32Array {
  const n = samples(l.env, t)
  const x = new Float32Array(n)
  const src = new Noise(t.rng.int(1, 1e9))
  const color = l.color ?? 'white'
  if (color === 'white') for (let i = 0; i < n; i++) x[i] = src.white()
  else if (color === 'pink') for (let i = 0; i < n; i++) x[i] = src.pink()
  else for (let i = 0; i < n; i++) x[i] = src.brown()
  if (!l.through) {
    applyEnvelope(x, l.env, t.rate)
    return x
  }
  const modes = modesOf(materials[l.through.material], l.through.freq, l.through.decay ?? 1, t)
  applyEnvelope(x, l.env, t.rate)
  const out = new Float32Array(n + Math.ceil(Math.max(...modes.map((m) => m.t60)) * t.rate))
  ring(x, modes, out, t.rate)
  let peak = 0
  for (const v of out) peak = Math.max(peak, Math.abs(v))
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] /= peak
  return out
}

/** Smooths the corner of a saw or square wave so it doesn't alias. */
function blep(phase: number, step: number): number {
  if (phase < step) {
    const x = phase / step
    return x + x - x * x - 1
  }
  if (phase > 1 - step) {
    const x = (phase - 1) / step
    return x * x + x + x + 1
  }
  return 0
}

/** Slow random wander between -1 and 1. */
function wander(rng: Rng, perSecond: number, rate: number) {
  let from = rng.range(-1, 1)
  let to = rng.range(-1, 1)
  let p = rng.float()
  return () => {
    p += perSecond / rate
    if (p >= 1) {
      p -= 1
      from = to
      to = rng.range(-1, 1)
    }
    const s = p * p * (3 - 2 * p)
    return from + (to - from) * s
  }
}

function renderTone(l: ToneLayer, t: Take): Float32Array {
  const n = samples(l.env, t)
  const out = new Float32Array(n)
  const copies = Math.max(1, l.unison ?? 1)
  const notes = l.chord ?? [0]
  const wave = l.wave ?? 'sine'
  const gain = 1 / Math.sqrt(copies * notes.length)
  for (const note of notes)
    for (let u = 0; u < copies; u++) {
      const spread = copies > 1 ? (u / (copies - 1)) * 2 - 1 : 0
      const cents = spread * (l.detune ?? 12) + (copies > 1 ? t.rng.range(-2, 2) : 0)
      const mul = t.pitch * semitones(note + cents / 100)
      const move = l.drift ? wander(t.rng, 3.5, t.rate) : null
      const steady = t.loop > 0 && typeof l.freq === 'number' ? fit(l.freq * mul, t.loop) : 0
      const wobble = l.vibrato ? fit(l.vibrato.rate, t.loop) : 0
      const ratio = l.fm ? (steady > 0 ? fit(steady * l.fm.ratio, t.loop) / steady : l.fm.ratio) : 0
      let phase = t.rng.float()
      let mod = 0
      let base = 0
      let step = 0
      let index = 0
      for (let i = 0; i < n; i++) {
        if (i % 16 === 0) {
          const s = i / t.rate
          base = steady > 0 ? steady : curveAt(l.freq, s, true) * mul
          if (l.vibrato) {
            const v = l.vibrato
            const on = t.loop > 0 ? 1 : Math.min(1, Math.max(0, (s - (v.delay ?? 0)) / 0.25))
            base *= semitones(v.depth * on * Math.sin(TAU * wobble * s + u))
          }
          if (move) {
            let w = 0
            for (let k = 0; k < 16; k++) w = move()
            base *= semitones(w * (l.drift as number))
          }
          step = Math.min(0.49, base / t.rate)
          if (l.fm) index = curveAt(l.fm.index, s)
        }
        let p = phase
        if (l.fm) {
          mod += step * ratio
          if (mod >= 1) mod -= Math.floor(mod)
          p += (index * Math.sin(TAU * mod)) / TAU
          p -= Math.floor(p)
        }
        let v: number
        if (wave === 'sine') v = Math.sin(TAU * p)
        else if (wave === 'saw') v = (2 * p - 1 - blep(p, step)) * 0.62
        else if (wave === 'square') {
          const q = p + 0.5 >= 1 ? p - 0.5 : p + 0.5
          v = ((p < 0.5 ? 1 : -1) + blep(p, step) - blep(q, step)) * 0.55
        } else v = 1 - 4 * Math.abs(p - 0.5)
        out[i] += v * gain
        phase += step
        if (phase >= 1) phase -= 1
      }
    }
  applyEnvelope(out, l.env, t.rate)
  return out
}

/** One plucked string by the Karplus-Strong method: a burst of noise circling a delay line that dulls on every pass. */
export function pluckString(
  freq: number,
  decay: number,
  bright: number,
  position: number,
  rng: Rng,
  rate: number,
  seconds = decay,
): Float32Array {
  const n = Math.ceil(seconds * rate)
  const out = new Float32Array(n)
  const period = rate / freq
  const src = new Noise(rng.int(1, 1e9))
  const len = Math.ceil(period) + 4
  const burst = new Float32Array(len)
  for (let i = 0; i < period; i++) burst[i] = src.white()
  // A soft fingertip rounds the burst; a nail or pick leaves it sharp.
  const lp = new Svf(rate)
  lp.set('low', Math.min(rate * 0.45, 500 + bright ** 1.6 * 12000 + freq * 2), 0.6)
  let mean = 0
  for (let i = 0; i < len; i++) {
    burst[i] = lp.tick(burst[i])
    mean += burst[i] / len
  }
  for (let i = 0; i < len; i++) burst[i] -= mean
  // Plucking at a point silences the harmonics that have a node there.
  const comb = Math.max(1, Math.round(period * position))
  const shaped = new Float32Array(len)
  for (let i = 0; i < len; i++) shaped[i] = burst[i] - (i >= comb ? burst[i - comb] : 0) * 0.85
  const damp = 0.5 - 0.44 * bright
  // The averaging filter delays by `damp` samples, so the line is that much shorter.
  const delay = period - damp
  const whole = Math.floor(delay)
  const frac = delay - whole
  const line = new Float32Array(whole + 2)
  const g = 10 ** (-3 / (freq * decay))
  let pos = 0
  let prev = 0
  for (let i = 0; i < n; i++) {
    const a = line[(pos + 1) % line.length]
    const b = line[(pos + 2) % line.length]
    const read = a * frac + b * (1 - frac)
    const y = (i < len ? shaped[i] : 0) + ((1 - damp) * read + damp * prev) * g
    prev = read
    line[pos] = y
    pos = (pos + 1) % line.length
    out[i] = y
  }
  return out
}

function renderPluck(l: PluckLayer, t: Take): Float32Array {
  const notes = l.chord ?? [0]
  const strum = l.strum ?? 0
  const out = new Float32Array(Math.ceil((l.decay + strum * notes.length) * t.rate))
  notes.forEach((note, i) => {
    const s = pluckString(l.freq * t.pitch * semitones(note), l.decay, l.bright ?? 0.5, l.position ?? 0.18, t.rng, t.rate)
    const at = Math.round(i * strum * t.rng.range(0.9, 1.1) * t.rate)
    for (let k = 0; k < s.length && at + k < out.length; k++) out[at + k] += s[k] / Math.sqrt(notes.length)
  })
  return out
}

function renderGrains(l: GrainLayer, t: Take): Float32Array {
  const end = typeof l.density === 'number' ? t.hold : l.density[l.density.length - 1][0]
  const out = new Float32Array(Math.ceil((end + l.length[1]) * t.rate))
  const range = l.range ?? 24
  const src = new Noise(t.rng.int(1, 1e9))
  let clock = 0
  while (clock < end) {
    // Exponential gaps: the way independent random events really fall.
    const d = Math.max(0.05, curveAt(l.density, clock))
    clock += -Math.log(1 - t.rng.float()) / Math.max(d, 1)
    if (clock >= end || t.rng.float() > d) continue
    const lo = curveAt(l.freq[0], clock, true) * t.pitch
    const hi = curveAt(l.freq[1], clock, true) * t.pitch
    let f = lo * (hi / lo) ** t.rng.float()
    if (l.notes) f = snap(f, l.notes, t.pitch)
    if (f > t.rate * 0.45) continue
    const seconds = l.length[0] * (l.length[1] / l.length[0]) ** t.rng.float()
    const gain = fromDb(-range * t.rng.float() ** 0.7)
    const n = Math.max(4, Math.round(seconds * t.rate))
    const at = Math.round(clock * t.rate)
    if (l.grain === 'click') {
      for (let i = 0; i < n && at + i < out.length; i++) out[at + i] += src.white() * gain * Math.exp((-9 * i) / n)
    } else if (l.grain === 'noise') {
      const svf = new Svf(t.rate)
      svf.set('band', f, l.q ?? 2)
      const g = gain * Math.sqrt(l.q ?? 2) * 1.6
      for (let i = 0; i < n && at + i < out.length; i++) {
        const e = Math.min(1, i / 24) * Math.exp((-6 * i) / n)
        out[at + i] += svf.tick(src.white()) * g * e
      }
    } else {
      // Sine with a decaying body. A chirp also slides in pitch.
      const sweep = l.grain === 'chirp' ? (l.sweep ?? 5) : 0
      const w0 = (TAU * f) / t.rate
      const slide = semitones(sweep) ** (1 / n)
      let w = w0
      let ph = 0
      for (let i = 0; i < n && at + i < out.length; i++) {
        const e = Math.min(1, i / 40) * Math.exp((-6 * i) / n)
        out[at + i] += Math.sin(ph) * gain * e
        ph += w
        w *= slide
      }
    }
  }
  return out
}

/** Nearest allowed note to a frequency. Notes are semitones above D. */
export function snap(f: number, notes: readonly number[], pitch = 1): number {
  const s = 12 * Math.log2(f / (D3 * pitch))
  let best = 0
  let gap = 99
  for (const n of notes)
    for (let o = -4; o <= 7; o++) {
      const d = Math.abs(n + o * 12 - s)
      if (d < gap) {
        gap = d
        best = n + o * 12
      }
    }
  return D3 * pitch * semitones(best)
}

/** First four resonances of the vocal tract for each vowel, in Hz, with levels in dB. */
const vowels: Record<Vowel, { f: readonly number[]; g: readonly number[] }> = {
  a: { f: [760, 1180, 2500, 3500], g: [0, -5, -16, -22] },
  ae: { f: [660, 1720, 2410, 3500], g: [0, -9, -14, -22] },
  e: { f: [500, 1850, 2520, 3500], g: [0, -12, -15, -22] },
  i: { f: [290, 2250, 3010, 3650], g: [0, -20, -18, -22] },
  o: { f: [480, 850, 2450, 3300], g: [0, -8, -26, -30] },
  u: { f: [320, 800, 2250, 3200], g: [0, -15, -30, -34] },
  uh: { f: [500, 1400, 2450, 3400], g: [0, -10, -19, -26] },
  mm: { f: [250, 1050, 2200, 3200], g: [0, -26, -32, -38] },
}

function renderVoice(l: VoiceLayer, t: Take): Float32Array {
  const n = samples(l.env, t)
  const src = new Float32Array(n)
  const breath = l.breath ?? 0.1
  const rasp = l.rasp ?? 0
  const size = l.size ?? 1
  const noise = new Noise(t.rng.int(1, 1e9))
  const move = l.drift ? wander(t.rng, 5, t.rate / 16) : null
  let phase = 0
  let period = 0
  let step = 0
  let pulse = 1
  let jitter = 1
  let base = 0
  let tilt = 0
  for (let i = 0; i < n; i++) {
    if (i % 16 === 0) {
      const s = i / t.rate
      base = curveAt(l.freq, s, true) * t.pitch
      if (l.vibrato) {
        const v = l.vibrato
        base *= semitones(v.depth * Math.min(1, Math.max(0, (s - (v.delay ?? 0)) / 0.3)) * Math.sin(TAU * v.rate * s))
      }
      if (move) base *= semitones(move() * (l.drift as number))
      step = base / t.rate
    }
    phase += step * jitter
    if (phase >= 1) {
      phase -= 1
      period++
      // Rough voices skip and stumble: every other pulse is weaker, and none is quite on time.
      const alternate = period % 2 === 0 ? 1 : 1 - rasp * 0.65
      pulse = alternate * (1 + rasp * t.rng.range(-0.55, 0.35))
      jitter = 1 + (0.008 + rasp * 0.2) * t.rng.range(-1, 1)
    }
    // Airflow through vocal folds: opens gradually, snaps shut, stays shut.
    const open = 0.62
    let v = 0
    if (phase < open) {
      const x = phase / open
      v = x * x * (1 - x) * 6.75
    }
    const y = v * pulse
    // Lips radiate the change in flow, which is where the brightness comes from. Breath is already air.
    const air = noise.pink() * (0.3 + 0.7 * Math.min(1, v)) * 0.1
    src[i] = (y - tilt * 0.97) * (1 - breath) + air * breath
    tilt = y
  }
  // Soft tissue swallows the top end, more so in big animals.
  const soft = new Svf(t.rate)
  soft.set('low', Math.min(t.rate * 0.4, 4600 / Math.sqrt(size)), 0.62)
  for (let i = 0; i < n; i++) src[i] = soft.tick(src[i])
  // Pass the source through the throat's resonances side by side.
  const out = new Float32Array(n)
  const path = typeof l.vowel === 'string' ? ([[0, l.vowel]] as const) : l.vowel
  for (let k = 0; k < 4; k++) {
    const svf = new Svf(t.rate)
    let g = 0
    for (let i = 0; i < n; i++) {
      if (i % 32 === 0) {
        const s = i / t.rate
        let j = 0
        while (j < path.length - 1 && s > path[j + 1][0]) j++
        const a = vowels[path[j][1]]
        const b = vowels[path[Math.min(j + 1, path.length - 1)][1]]
        const [t0] = path[j]
        const [t1] = path[Math.min(j + 1, path.length - 1)]
        const x = t1 > t0 ? Math.min(1, Math.max(0, (s - t0) / (t1 - t0))) : 0
        const m = x * x * (3 - 2 * x)
        const f = (a.f[k] * (b.f[k] / a.f[k]) ** m) / size
        svf.set('band', f, f / ((70 + 25 * k + f * 0.035) / Math.sqrt(size)))
        g = fromDb(a.g[k] + (b.g[k] - a.g[k]) * m) * (1 + k * 0.6)
      }
      out[i] += svf.tick(src[i]) * g
    }
  }
  // Throats differ enormously in how much they let through. Level them, so `gain` means the same as elsewhere.
  let power = 0
  for (const v of out) power += v * v
  const g = 0.35 / Math.sqrt(power / n + 1e-12)
  for (let i = 0; i < n; i++) out[i] *= g
  applyEnvelope(out, l.env, t.rate)
  return out
}

function tremolo(x: Float32Array, spec: { rate: Curve; depth: number; shape?: 'sine' | 'random' }, rng: Rng, rate: number, loop: number) {
  let phase = rng.float()
  let from = rng.float()
  let to = rng.float()
  let step = 0
  let g = 1
  for (let i = 0; i < x.length; i++) {
    if (i % 16 === 0) {
      step = (fit(curveAt(spec.rate, i / rate), spec.shape === 'random' ? 0 : loop) * 16) / rate
      phase += step
      if (phase >= 1) {
        phase -= Math.floor(phase)
        from = to
        to = rng.float()
      }
      const v = spec.shape === 'random' ? from + (to - from) * phase * phase * (3 - 2 * phase) : 0.5 + 0.5 * Math.sin(TAU * phase)
      g = 1 - spec.depth * v
    }
    x[i] *= g
  }
}

/** Render one layer on its own, before it is placed in the mix. */
export function renderLayer(l: Layer, rng: Rng, rate: number, hold = 1, loop = 0): Float32Array {
  const t: Take = { rng, pitch: semitones(rng.range(-1, 1) * (l.vary?.pitch ?? 0)), rate, hold, loop }
  let x: Float32Array
  switch (l.kind) {
    case 'noise':
      x = renderNoise(l, t)
      break
    case 'tone':
      x = renderTone(l, t)
      break
    case 'strike':
      x = renderStrike(l, t)
      break
    case 'pluck':
      x = renderPluck(l, t)
      break
    case 'grains':
      x = renderGrains(l, t)
      break
    case 'voice':
      x = renderVoice(l, t)
      break
  }
  for (const f of l.filters ?? []) applyFilter(x, f, rate, t.pitch)
  if (l.tremolo) tremolo(x, l.tremolo, rng, rate, loop)
  if (l.drive) saturate(x, l.drive)
  return x
}
