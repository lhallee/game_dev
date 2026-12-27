/** Signal processing building blocks. Everything here is plain math on arrays, so it runs in Node, a page, or a worker. */

export const RATE = 44100
export const fromDb = (db: number) => 10 ** (db / 20)
export const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x))
/** Frequency of a MIDI note number, which may be fractional. A4 = 69 = 440 Hz. */
export const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12)
export const hzMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
export const semitones = (n: number) => 2 ** (n / 12)

/** A number, or one that changes over time: `[[seconds, value], ...]`. */
export type Curve = number | readonly (readonly [seconds: number, value: number])[]

/**
 * Read a curve at a time. `ratio` interpolates by proportion instead of
 * difference, which is how ears hear pitch and brightness.
 */
export function curveAt(c: Curve, t: number, ratio = false): number {
  if (typeof c === 'number') return c
  if (t <= c[0][0]) return c[0][1]
  for (let i = 1; i < c.length; i++) {
    const [t1, v1] = c[i]
    if (t > t1) continue
    const [t0, v0] = c[i - 1]
    const k = t1 > t0 ? (t - t0) / (t1 - t0) : 1
    return ratio && v0 > 0 && v1 > 0 ? v0 * (v1 / v0) ** k : v0 + (v1 - v0) * k
  }
  return c[c.length - 1][1]
}

/** Multiply every value of a curve. */
export const scaleCurve = (c: Curve, k: number): Curve => (typeof c === 'number' ? c * k : c.map(([t, v]) => [t, v * k] as const))

/** Fast white noise source, seeded. Much quicker than `Rng` for millions of samples. */
export class Noise {
  private s: number
  // Pink filter state (Paul Kellet's coefficients).
  private p0 = 0
  private p1 = 0
  private p2 = 0
  private p3 = 0
  private p4 = 0
  private p5 = 0
  private p6 = 0
  private b = 0
  constructor(seed: number) {
    this.s = (Math.imul(seed ^ 0x5bd1e995, 0x9e3779b1) ^ 0x2545f491) | 1
  }
  /** Uniform in [-1, 1). */
  white(): number {
    let s = this.s
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    this.s = s
    return s / 2147483648
  }
  /** Equal energy per octave. About the same loudness as white. */
  pink(): number {
    const w = this.white()
    this.p0 = 0.99886 * this.p0 + w * 0.0555179
    this.p1 = 0.99332 * this.p1 + w * 0.0750759
    this.p2 = 0.969 * this.p2 + w * 0.153852
    this.p3 = 0.8665 * this.p3 + w * 0.3104856
    this.p4 = 0.55 * this.p4 + w * 0.5329522
    this.p5 = -0.7616 * this.p5 - w * 0.016898
    const out = this.p0 + this.p1 + this.p2 + this.p3 + this.p4 + this.p5 + this.p6 + w * 0.5362
    this.p6 = w * 0.115926
    return out * 0.18
  }
  /** Deep rumble: energy falls 6 dB per octave. */
  brown(): number {
    this.b = (this.b + 0.02 * this.white()) / 1.02
    return this.b * 3.5
  }
}

export type FilterType = 'low' | 'high' | 'band' | 'notch' | 'peak' | 'lowshelf' | 'highshelf'

/**
 * State-variable filter in its trapezoidal form. Unlike a biquad, it stays
 * stable while its frequency sweeps quickly, which nearly every sound here does.
 */
export class Svf {
  private ic1 = 0
  private ic2 = 0
  private a1 = 0
  private a2 = 0
  private a3 = 0
  private m0 = 0
  private m1 = 0
  private m2 = 0
  private readonly rate: number
  constructor(rate = RATE) {
    this.rate = rate
  }
  /** `gain` is in decibels and only matters for peak and shelf shapes. */
  set(type: FilterType, freq: number, q = Math.SQRT1_2, gain = 0) {
    const f = Math.min(Math.max(freq, 8), this.rate * 0.47)
    let g = Math.tan((Math.PI * f) / this.rate)
    let k = 1 / Math.max(0.05, q)
    let A = 1
    if (type === 'peak' || type === 'lowshelf' || type === 'highshelf') {
      A = 10 ** (gain / 40)
      if (type === 'peak') k = 1 / (Math.max(0.05, q) * A)
      else g *= type === 'lowshelf' ? 1 / Math.sqrt(A) : Math.sqrt(A)
    }
    this.a1 = 1 / (1 + g * (g + k))
    this.a2 = g * this.a1
    this.a3 = g * this.a2
    switch (type) {
      case 'low':
        this.mix(0, 0, 1)
        break
      case 'high':
        this.mix(1, -k, -1)
        break
      case 'band':
        // Scaled so the peak stays at unity whatever the Q.
        this.mix(0, k, 0)
        break
      case 'notch':
        this.mix(1, -k, 0)
        break
      case 'peak':
        this.mix(1, k * (A * A - 1), 0)
        break
      case 'lowshelf':
        this.mix(1, k * (A - 1), A * A - 1)
        break
      case 'highshelf':
        this.mix(A * A, k * (1 - A) * A, 1 - A * A)
        break
    }
  }
  private mix(a: number, b: number, c: number) {
    this.m0 = a
    this.m1 = b
    this.m2 = c
  }
  tick(v0: number): number {
    const v3 = v0 - this.ic2
    const v1 = this.a1 * this.ic1 + this.a2 * v3
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3
    this.ic1 = 2 * v1 - this.ic1
    this.ic2 = 2 * v2 - this.ic2
    return this.m0 * v0 + this.m1 * v1 + this.m2 * v2
  }
}

export interface FilterSpec {
  type: FilterType
  freq: Curve
  q?: number
  /** Decibels, for `peak`, `lowshelf`, and `highshelf`. */
  gain?: number
  /** Run it this many times for a steeper slope. */
  poles?: 1 | 2 | 3
}

/** How often moving parameters are refreshed, in samples. */
const BLOCK = 16

/** Filter a buffer in place. */
export function applyFilter(x: Float32Array, f: FilterSpec, rate = RATE, pitch = 1) {
  const stages = f.poles ?? 1
  for (let s = 0; s < stages; s++) {
    const svf = new Svf(rate)
    const fixed = typeof f.freq === 'number'
    if (fixed) svf.set(f.type, (f.freq as number) * pitch, f.q, f.gain)
    for (let i = 0; i < x.length; i++) {
      if (!fixed && i % BLOCK === 0) svf.set(f.type, curveAt(f.freq, i / rate, true) * pitch, f.q, f.gain)
      x[i] = svf.tick(x[i])
    }
  }
}

/** Warm saturation. `amount` 0 leaves the sound alone and 1 is heavy. Level stays roughly constant. */
export function saturate(x: Float32Array, amount: number) {
  if (amount <= 0) return
  let peak = 0
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]))
  if (peak < 1e-6) return
  const pre = (1 + amount * amount * 14) / peak
  // A little asymmetry adds even harmonics, which ears read as warmth.
  const bias = amount * 0.12
  const zero = Math.tanh(bias)
  const post = peak / Math.max(Math.tanh(pre * peak + bias) - zero, 1e-3)
  for (let i = 0; i < x.length; i++) x[i] = (Math.tanh(x[i] * pre + bias) - zero) * post
}

/** Remove any constant offset and rumble below hearing. */
export function blockDc(x: Float32Array, rate = RATE, hz = 18) {
  const r = 1 - (Math.PI * 2 * hz) / rate
  let px = 0
  let py = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]
    py = v - px + r * py
    px = v
    x[i] = py
  }
}

/** Fade the very start and end so nothing clicks. */
export function fadeEdges(x: Float32Array, inSamples: number, outSamples: number) {
  const n = x.length
  for (let i = 0; i < Math.min(inSamples, n); i++) x[i] *= i / inSamples
  for (let i = 0; i < Math.min(outSamples, n); i++) x[n - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / outSamples)
}

/**
 * Bring peaks under a ceiling by turning the level down just before each one,
 * the way a mastering limiter does. Works on all channels together.
 */
export function limit(channels: Float32Array[], ceiling: number, rate = RATE) {
  const n = channels[0].length
  const gain = new Float32Array(n).fill(1)
  let over = false
  for (const c of channels)
    for (let i = 0; i < n; i++) {
      const a = Math.abs(c[i])
      if (a > ceiling) {
        gain[i] = Math.min(gain[i], ceiling / a)
        over = true
      }
    }
  if (!over) return
  // Ramp down ahead of a peak and recover after it.
  const attack = Math.exp(-1 / (rate * 0.0012))
  const release = Math.exp(-1 / (rate * 0.06))
  for (let i = n - 2; i >= 0; i--) gain[i] = Math.min(gain[i], 1 - (1 - gain[i + 1]) * attack)
  for (let i = 1; i < n; i++) gain[i] = Math.min(gain[i], 1 - (1 - gain[i - 1]) * release)
  for (const c of channels) for (let i = 0; i < n; i++) c[i] *= gain[i]
}

/**
 * Feedback delay network: eight echoes feeding each other through a mixing
 * matrix. Returns only the reverberation, in stereo, with `tail` extra seconds.
 */
export function reverb(
  input: readonly Float32Array[],
  o: { decay: number; size?: number; damp?: number; predelay?: number; low?: number; tail?: number; seed?: number },
  rate = RATE,
): [Float32Array, Float32Array] {
  const { decay, size = 1, damp = 5000, predelay = 0.012, low = 120 } = o
  const n = input[0].length + Math.round((o.tail ?? decay) * rate)
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  // Lengths share no common factors, so echoes never line up into a ringing pitch.
  const base = [1031, 1327, 1523, 1871, 2089, 2371, 2677, 2999]
  const lens = base.map((b) => Math.max(8, Math.round((b * size * rate) / 44100)))
  const lines = lens.map((l) => new Float32Array(l + 64))
  const pos = lens.map(() => 0)
  const fb = lens.map((l) => 10 ** ((-3 * l) / rate / decay))
  const lp = new Float32Array(8)
  const k = 1 - Math.exp((-2 * Math.PI * damp) / rate)
  // Two short allpasses per side blur the first echoes into a wash.
  const ap = [113, 337, 241, 421].map((l) => ({ buf: new Float32Array(Math.max(4, Math.round((l * size * rate) / 44100))), i: 0 }))
  const allpass = (a: (typeof ap)[0], x: number) => {
    const d = a.buf[a.i]
    const y = d - 0.6 * x
    a.buf[a.i] = x + 0.6 * y
    a.i = (a.i + 1) % a.buf.length
    return y
  }
  const pre = Math.round(predelay * rate)
  const hp = [new Svf(rate), new Svf(rate)]
  hp[0].set('high', low, 0.6)
  hp[1].set('high', low, 0.6)
  const inR = input[1] ?? input[0]
  const o8 = new Float32Array(8)
  const drift = new Float32Array(8)
  for (let i = 0; i < n; i++) {
    // Slow drift in the delay times keeps the tail from sounding metallic.
    if (i % 32 === 0) for (let j = 0; j < 8; j++) drift[j] = 4 + 3.5 * Math.sin((i / rate) * (0.35 + j * 0.07) * 6.283 + j)
    const s = i - pre
    let xl = s >= 0 && s < input[0].length ? input[0][s] : 0
    let xr = s >= 0 && s < inR.length ? inR[s] : 0
    xl = allpass(ap[1], allpass(ap[0], xl))
    xr = allpass(ap[3], allpass(ap[2], xr))
    let sum = 0
    for (let j = 0; j < 8; j++) {
      const buf = lines[j]
      let p = pos[j] - lens[j] - drift[j]
      while (p < 0) p += buf.length
      const p0 = p | 0
      const f = p - p0
      const v = buf[p0] * (1 - f) + buf[p0 + 1 === buf.length ? 0 : p0 + 1] * f
      lp[j] += (v - lp[j]) * k
      o8[j] = lp[j] * fb[j]
      sum += o8[j]
    }
    left[i] = hp[0].tick(o8[0] - o8[2] + o8[4] - o8[6]) * 0.5
    right[i] = hp[1].tick(o8[1] - o8[3] + o8[5] - o8[7]) * 0.5
    // Householder mixing: each line gets itself minus a share of everything.
    for (let j = 0; j < 8; j++) {
      const buf = lines[j]
      buf[pos[j]] = o8[j] - sum * 0.25 + (j % 2 === 0 ? xl : xr) * 0.5
      pos[j] = pos[j] + 1 === buf.length ? 0 : pos[j] + 1
    }
  }
  return [left, right]
}

/** Four-point interpolated read from a buffer. Outside it, silence. */
export function readAt(x: Float32Array, p: number): number {
  const i = Math.floor(p)
  if (i < 0 || i >= x.length - 1) return 0
  const f = p - i
  const a = i > 0 ? x[i - 1] : 0
  const b = x[i]
  const c = x[i + 1]
  const d = i + 2 < x.length ? x[i + 2] : 0
  return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
}
