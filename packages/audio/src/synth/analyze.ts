import { RATE, toDb } from './dsp.ts'
import { spectrum } from './fft.ts'

/** Direct-form biquad with fixed coefficients, for the loudness filters. */
function biquad(x: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float32Array {
  const y = new Float32Array(x.length)
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = x[i]
    y2 = y1
    y1 = v
    y[i] = v
  }
  return y
}

/**
 * The K-weighting curve from ITU-R BS.1770: a rough model of how loud each
 * frequency sounds. Everything in the package is balanced with it.
 */
export function kWeight(x: Float32Array, rate = RATE): Float32Array {
  const shelf = () => {
    const G = 3.99984385397
    const Q = 0.7071752369554193
    const K = Math.tan((Math.PI * 1681.9744509555319) / rate)
    const Vh = 10 ** (G / 20)
    const Vb = Vh ** 0.499666774155
    const a0 = 1 + K / Q + K * K
    return biquad(
      x,
      (Vh + (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - Vh)) / a0,
      (Vh - (Vb * K) / Q + K * K) / a0,
      (2 * (K * K - 1)) / a0,
      (1 - K / Q + K * K) / a0,
    )
  }
  const Q = 0.5003270373253953
  const K = Math.tan((Math.PI * 38.13547087613982) / rate)
  const a0 = 1 + K / Q + K * K
  return biquad(shelf(), 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0)
}

/** Mean K-weighted power over a sliding window, one value per hop. */
function windowPower(channels: readonly Float32Array[], seconds: number, hopSeconds: number, rate: number): number[] {
  const weighted = channels.map((c) => kWeight(c, rate))
  const n = channels[0].length
  const w = Math.max(1, Math.round(seconds * rate))
  const hop = Math.max(1, Math.round(hopSeconds * rate))
  const out: number[] = []
  for (let s = 0; s === 0 || s + w <= n; s += hop) {
    let sum = 0
    for (const c of weighted) for (let i = s; i < Math.min(n, s + w); i++) sum += c[i] * c[i]
    // One channel plays from both speakers, so it counts twice.
    out.push((sum / w) * (channels.length === 1 ? 2 : 1))
  }
  return out
}

const lufs = (power: number) => -0.691 + 10 * Math.log10(Math.max(1e-12, power))

/** Loudness of the loudest moment, over 100 ms. The right measure for short sounds, where integrated loudness means little. */
export const punch = (channels: readonly Float32Array[], rate = RATE) => lufs(Math.max(...windowPower(channels, 0.1, 0.02, rate)))

/** Integrated loudness in LUFS with the standard gates. For music and loops. */
export function loudness(channels: readonly Float32Array[], rate = RATE): number {
  const blocks = windowPower(channels, 0.4, 0.1, rate).filter((p) => lufs(p) > -70)
  if (blocks.length === 0) return -120
  const mean = (b: number[]) => b.reduce((a, x) => a + x, 0) / b.length
  const gate = lufs(mean(blocks)) - 10
  const kept = blocks.filter((p) => lufs(p) > gate)
  return lufs(mean(kept.length > 0 ? kept : blocks))
}

export interface SoundReport {
  seconds: number
  channels: number
  /** Highest sample, in dBFS. */
  peak: number
  /** Loudest 100 ms, in LUFS. */
  punch: number
  /** Integrated, in LUFS. */
  loudness: number
  /** Peak minus RMS, in dB. High for clicks and hits, low for drones. */
  crest: number
  /** Balance point of the spectrum, in Hz. Higher sounds brighter. */
  centroid: number
  dc: number
  /** Size of the first and last samples compared with the peak. Above a few percent, it clicks. */
  edges: number
  /** Seconds until the sound reaches its loudest 5 ms. */
  attack: number
  /** Seconds from the loudest moment until it has faded by 40 dB. */
  decay: number
  /** Share of time quieter than 60 dB below the peak. */
  silence: number
  broken: boolean
}

export function report(channels: readonly Float32Array[], rate = RATE): SoundReport {
  const n = channels[0].length
  let peak = 0
  let sum = 0
  let dc = 0
  let broken = false
  for (const c of channels)
    for (let i = 0; i < n; i++) {
      const v = c[i]
      if (!Number.isFinite(v)) broken = true
      peak = Math.max(peak, Math.abs(v))
      sum += v * v
      dc += v
    }
  const rms = Math.sqrt(sum / (n * channels.length))
  const mono = mixdown(channels)
  const w = Math.round(rate * 0.005)
  const env: number[] = []
  for (let i = 0; i < n; i += w) {
    let e = 0
    for (let j = i; j < Math.min(n, i + w); j++) e = Math.max(e, Math.abs(mono[j]))
    env.push(e)
  }
  const top = env.indexOf(Math.max(...env))
  let end = env.length - 1
  while (end > top && env[end] < env[top] * 0.01) end--
  let edge = 0
  for (const c of channels) edge = Math.max(edge, Math.abs(c[0]), Math.abs(c[n - 1]))
  return {
    seconds: n / rate,
    channels: channels.length,
    peak: toDb(peak),
    punch: punch(channels, rate),
    loudness: loudness(channels, rate),
    crest: toDb(peak / Math.max(1e-9, rms)),
    centroid: centroid(mono, rate),
    dc: dc / (n * channels.length),
    edges: peak > 0 ? edge / peak : 0,
    attack: (top * w) / rate,
    decay: ((end - top) * w) / rate,
    silence: env.filter((e) => e < env[top] * 0.001).length / env.length,
    broken,
  }
}

export function mixdown(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const out = new Float32Array(channels[0].length)
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length
  return out
}

/** Energy-weighted mean frequency. */
export function centroid(x: Float32Array, rate = RATE): number {
  const size = 1024
  let num = 0
  let den = 0
  for (let s = 0; s < Math.max(1, x.length - size / 2); s += size) {
    const p = spectrum(x, s, size)
    for (let k = 1; k < p.length; k++) {
      const a = Math.sqrt(p[k]) * p[k] ** 0.25
      num += a * ((k * rate) / size)
      den += a
    }
  }
  return den > 0 ? num / den : 0
}

export interface Spectrogram {
  columns: number
  rows: number
  /** Decibels, row 0 at the lowest frequency. */
  data: Float32Array
  minHz: number
  maxHz: number
}

/** Time across, frequency up on a musical (logarithmic) scale. */
export function spectrogram(x: Float32Array, columns: number, rows: number, rate = RATE, minHz = 30, maxHz = 18000): Spectrogram {
  const data = new Float32Array(columns * rows)
  const top = Math.min(maxHz, rate / 2 - 1)
  // Long frames separate low pitches; short ones show exactly when highs happen.
  const sizes = [4096, 2048, 1024, 512]
  const from = [0, 220, 700, 2200]
  for (let c = 0; c < columns; c++) {
    const mid = Math.floor(((c + 0.5) / columns) * x.length)
    const frames = sizes.map((n) => spectrum(x, mid - n / 2, n))
    for (let r = 0; r < rows; r++) {
      const f0 = minHz * (top / minHz) ** (r / rows)
      const f1 = minHz * (top / minHz) ** ((r + 1) / rows)
      const which = f0 >= from[3] ? 3 : f0 >= from[2] ? 2 : f0 >= from[1] ? 1 : 0
      const s = frames[which]
      const bin = rate / sizes[which]
      const a = Math.max(0, Math.floor(f0 / bin))
      const b = Math.max(a + 1, Math.ceil(f1 / bin))
      let p = 0
      for (let k = a; k < b && k < s.length; k++) p = Math.max(p, s[k])
      data[r * columns + c] = 10 * Math.log10(p + 1e-12)
    }
  }
  return { columns, rows, data, minHz, maxHz: top }
}

/** Dark blue through magenta to pale yellow, evenly spaced to the eye. `t` is 0..1. */
export function heat(t: number): [number, number, number] {
  const stops = [
    [8, 9, 20],
    [44, 24, 84],
    [122, 32, 110],
    [204, 66, 82],
    [246, 136, 60],
    [252, 214, 120],
    [255, 252, 224],
  ]
  const x = Math.max(0, Math.min(0.9999, t)) * (stops.length - 1)
  const i = Math.floor(x)
  const f = x - i
  return [0, 1, 2].map((k) => Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f)) as [number, number, number]
}
