import { hashString, Rng } from '@gf/core/math/rng'
import { loudness, punch } from './analyze.ts'
import { applyFilter, blockDc, fadeEdges, fromDb, limit, RATE, reverb, Svf, saturate, semitones } from './dsp.ts'
import { renderLayer } from './layers.ts'
import type { Loudness, SoundDef } from './types.ts'

export interface Rendered {
  channels: Float32Array[]
  rate: number
  /** True when the whole buffer repeats seamlessly. */
  loop: boolean
}

/**
 * Level each class is balanced to: the loudest 100 ms in LUFS for one-shots,
 * integrated loudness for loops. The steps between classes are the mix.
 */
export const levels: Record<Loudness, number> = { whisper: -38, soft: -31, normal: -24, loud: -18, huge: -13, ui: -27 }

/** Nothing is ever louder than this before it reaches the mixer. */
const CEILING = fromDb(-1)

/** Render one take of a sound. The same definition and variation always give the same samples. */
export function renderSound(def: SoundDef, variation = 0, rate = RATE): Rendered {
  const rng = new Rng(hashString(`${def.name}#${variation}`))
  const stereo = def.stereo ?? false
  const sides = stereo ? 2 : 1
  // Layers of a loop render a little extra, which is folded back over their start.
  const loop = def.loop ?? 0
  const size = Math.round(loop * rate)
  const hold = loop > 0 ? loop + Math.min(loop * 0.4, 1.5) : 1
  const parts: { x: Float32Array[]; at: number; wet: number }[] = []
  let length = 0
  def.layers.forEach((l, i) => {
    const r = rng.fork(i)
    const v = l.vary ?? {}
    const at = Math.max(0, (l.at ?? 0) + r.range(-1, 1) * (v.at ?? 0))
    const g = fromDb((l.gain ?? 0) + r.range(-1, 1) * (v.gain ?? 0))
    const take = (key: string) => {
      const y = renderLayer(l, r.fork(key), rate, hold, loop)
      return loop > 0 ? foldLoop(y, size, l.kind === 'tone' && typeof l.freq === 'number' && !l.drift) : y
    }
    const mid = take('mid')
    for (let k = 0; k < mid.length; k++) mid[k] *= g
    let x = [mid]
    if (stereo) {
      const side = (l.width ?? 0) > 0 ? take('side') : null
      const w = (l.width ?? 0) * g
      const pan = l.pan ?? 0
      const gl = Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2
      const gr = Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2
      const n = Math.max(mid.length, side?.length ?? 0)
      const left = new Float32Array(n)
      const right = new Float32Array(n)
      const mk = side ? 1 / Math.sqrt(1 + (l.width ?? 0) ** 2) : 1
      for (let k = 0; k < n; k++) {
        const m = (mid[k] ?? 0) * mk
        const s = side ? (side[k] ?? 0) * w * mk : 0
        left[k] = (m + s) * gl
        right[k] = (m - s) * gr
      }
      x = [left, right]
    }
    parts.push({ x, at, wet: l.wet ?? 1 })
    length = Math.max(length, Math.round(at * rate) + x[0].length)
  })
  // A loop is played through first, so echoes and filters are already settled when it starts.
  const lead = loop > 0 ? size * Math.ceil(Math.max(0.3, def.reverb?.decay ?? 0, def.echo ? def.echo.time * 6 : 0) / loop) : 0
  if (loop > 0) length = lead + size

  const dry = Array.from({ length: sides }, () => new Float32Array(length))
  const send = def.reverb || def.echo ? Array.from({ length: sides }, () => new Float32Array(length)) : null
  for (const p of parts) {
    const at = Math.round(p.at * rate)
    for (let c = 0; c < sides; c++) {
      const src = p.x[c]
      if (loop > 0) {
        for (let i = 0; i < length; i++) {
          const v = src[(i + at) % size]
          dry[c][i] += v
          if (send) send[c][i] += v * p.wet
        }
        continue
      }
      const n = Math.min(src.length, length - at)
      for (let i = 0; i < n; i++) dry[c][at + i] += src[i]
      if (send && p.wet > 0) for (let i = 0; i < n; i++) send[c][at + i] += src[i] * p.wet
    }
  }
  for (const c of dry) {
    blockDc(c, rate)
    if (def.drive) saturate(c, def.drive)
  }

  let out: Float32Array[] = dry
  if (send && def.echo) out = mixIn(out, echo(send, def.echo, rate), 1)
  if (send && def.reverb) {
    const { mix, ...o } = def.reverb
    const [l, r] = reverb(send, { ...o, tail: def.loop ? 0 : o.decay * 1.05 }, rate)
    const wet = stereo ? [l, r] : [average(l, r)]
    out = mixIn(out, wet, mix)
  }
  for (const f of def.filters ?? []) for (const c of out) applyFilter(c, f, rate)

  if (loop > 0) out = out.map((c) => c.slice(lead, lead + size))
  else {
    out = trim(out, rate)
    const n = out[0].length
    for (const c of out) fadeEdges(c, Math.min(12, n >> 3), Math.min(Math.round(rate * 0.012), n >> 2))
  }
  setLevel(out, def, rate)
  return { channels: out, rate, loop: !!def.loop }
}

/** Scale samples in place to the level this sound should have. */
export function setLevel(x: Float32Array[], def: Pick<SoundDef, 'loudness' | 'level' | 'loop'>, rate: number) {
  const now = def.loop ? loudness(x, rate) : punch(x, rate)
  // Silence stays silent.
  if (now < -90) return
  const g = fromDb(levels[def.loudness] + (def.level ?? 0) - now)
  for (const c of x) for (let i = 0; i < c.length; i++) c[i] *= g
  limit(x, CEILING, rate)
}

/** Cut the silence before a recording begins, so it answers as promptly as a synthesized sound. */
export function skipSilence(x: Float32Array[], rate: number): Float32Array[] {
  let peak = 0
  for (const c of x) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]))
  let first = x[0].length
  for (const c of x) {
    const i = c.findIndex((v) => Math.abs(v) > peak * 0.004)
    if (i >= 0) first = Math.min(first, i)
  }
  const from = Math.max(0, first - Math.round(rate * 0.003))
  if (from < rate * 0.004) return x
  const out = x.map((c) => c.slice(from))
  for (const c of out) fadeEdges(c, Math.round(rate * 0.002), 0)
  return out
}

function average(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(a.length)
  for (let i = 0; i < out.length; i++) out[i] = (a[i] + b[i]) * 0.7
  return out
}

/** Add `wet` to `dry`, growing the result to fit the longer one. */
function mixIn(dry: Float32Array[], wet: Float32Array[], amount: number): Float32Array[] {
  return dry.map((d, c) => {
    const w = wet[c] ?? wet[0]
    const out = new Float32Array(Math.max(d.length, w.length))
    out.set(d)
    for (let i = 0; i < w.length; i++) out[i] += w[i] * amount
    return out
  })
}

function echo(input: Float32Array[], o: { time: number; feedback: number; mix: number; damp?: number }, rate: number): Float32Array[] {
  const d = Math.round(o.time * rate)
  const repeats = Math.min(12, Math.ceil(Math.log(0.004) / Math.log(Math.max(0.05, o.feedback))))
  return input.map((x, c) => {
    const out = new Float32Array(x.length + d * repeats)
    // Offset the sides a little so echoes spread out.
    const delay = Math.round(d * (c === 1 ? 1.07 : 1))
    const svf = new Svf(rate)
    svf.set('low', o.damp ?? 4000, 0.6)
    for (let i = delay; i < out.length; i++) {
      const src = i - delay
      out[i] = svf.tick((src < x.length ? x[src] * o.mix : 0) + out[src] * o.feedback)
    }
    return out
  })
}

/**
 * Lay the overhang on top of the beginning, so the end runs straight into the
 * start. Steady tones line up with themselves and blend evenly; noise doesn't,
 * and needs an equal-power blend to stay level.
 */
function foldLoop(x: Float32Array, n: number, steady: boolean): Float32Array {
  const out = new Float32Array(n)
  out.set(x.subarray(0, Math.min(n, x.length)))
  const extra = Math.min(n, x.length - n)
  for (let i = 0; i < extra; i++) {
    const k = i / extra
    out[i] = steady ? x[i] * k + x[n + i] * (1 - k) : x[i] * Math.sin((k * Math.PI) / 2) + x[n + i] * Math.cos((k * Math.PI) / 2)
  }
  return out
}

/** Cut the silence off the end. */
function trim(x: Float32Array[], rate: number): Float32Array[] {
  let peak = 0
  for (const c of x) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]))
  const floor = peak * 0.0009
  let end = 0
  for (const c of x) {
    let i = c.length - 1
    while (i > end && Math.abs(c[i]) < floor) i--
    end = Math.max(end, i)
  }
  const n = Math.min(x[0].length, end + Math.round(rate * 0.02))
  return n < x[0].length * 0.98 ? x.map((c) => c.slice(0, n)) : x
}

/** Shift a tuned sound from D to another key by the shortest way, in semitones. `tonic` is a pitch class, C = 0. */
export const shiftToKey = (tonic: number) => ((((tonic - 2 + 6) % 12) + 12) % 12) - 6
export const keyRatio = (tonic: number) => semitones(shiftToKey(tonic))
