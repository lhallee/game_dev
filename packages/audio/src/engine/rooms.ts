import { hashString, Rng } from '@gf/core/math/rng'
import { fromDb, Noise, Svf } from '../synth/dsp.ts'

/**
 * Echo by place. Each room is a short description from which a stereo impulse
 * response is generated: a few early reflections, then a tail that fades at a
 * different rate in each band. Soft things such as snow, leaves, and cloth
 * swallow the highs first; stone keeps them.
 */
export interface Room {
  /** Seconds for each band to fade by 60 dB: below 250 Hz, to 2 kHz, to 6 kHz, and above. */
  decay: readonly [low: number, mid: number, high: number, air: number]
  /** Seconds before the first reflection. Bigger spaces wait longer. */
  delay: number
  /** Early reflections: how many, over how many seconds, and how strong, 0..1. */
  early: { count: number; spread: number; gain: number }
  /** Separate, distant echoes, as from a cliff: `[seconds, decibels, brightness in Hz]`. */
  echoes?: readonly (readonly [seconds: number, db: number, cutoff: number])[]
  /** How dense the tail is. 1 is smooth, 0.02 is scattered, like trunks in a forest. */
  density: number
  /** Level of the whole echo, in decibels. */
  level: number
  /** Muffles everything, not just the echo. In Hz. */
  muffle?: number
}

export const rooms = {
  field: {
    decay: [0.5, 0.45, 0.3, 0.15],
    delay: 0.03,
    early: { count: 2, spread: 0.05, gain: 0.35 },
    echoes: [
      [0.31, -17, 1500],
      [0.52, -24, 900],
    ],
    density: 0.05,
    level: -19,
  },
  forest: { decay: [0.9, 1.2, 0.75, 0.3], delay: 0.022, early: { count: 14, spread: 0.16, gain: 0.5 }, density: 0.09, level: -15 },
  valley: {
    decay: [1.8, 1.5, 0.8, 0.3],
    delay: 0.05,
    early: { count: 3, spread: 0.12, gain: 0.3 },
    echoes: [
      [0.46, -8, 2000],
      [0.93, -14, 1300],
      [1.55, -21, 800],
    ],
    density: 0.12,
    level: -15,
  },
  street: { decay: [0.9, 1, 0.7, 0.35], delay: 0.012, early: { count: 9, spread: 0.09, gain: 0.8 }, density: 0.4, level: -13 },
  room: { decay: [0.5, 0.42, 0.34, 0.22], delay: 0.004, early: { count: 10, spread: 0.03, gain: 0.9 }, density: 1, level: -12 },
  hall: { decay: [2.6, 2.3, 1.6, 0.8], delay: 0.022, early: { count: 12, spread: 0.09, gain: 0.7 }, density: 1, level: -11 },
  cave: {
    decay: [3.6, 3, 1.7, 0.7],
    delay: 0.016,
    early: { count: 9, spread: 0.13, gain: 0.8 },
    echoes: [
      [0.24, -9, 2200],
      [0.41, -13, 1600],
    ],
    density: 0.7,
    level: -9,
  },
  underwater: {
    decay: [1.8, 1, 0.25, 0.1],
    delay: 0.006,
    early: { count: 6, spread: 0.04, gain: 0.5 },
    density: 1,
    level: -9,
    muffle: 620,
  },
} satisfies Record<string, Room>
export type RoomName = keyof typeof rooms

/** Render a room's impulse response: left and right, with unit energy before `level` is applied. */
export function impulse(name: string, r: Room, rate: number): [Float32Array, Float32Array] {
  const longest = Math.max(...r.decay, ...(r.echoes ?? []).map((e) => e[0] + 0.3))
  const n = Math.ceil(Math.min(4.2, longest * 1.05 + r.delay) * rate)
  const start = Math.round(r.delay * rate)
  const sides = [0, 1].map((side) => {
    const rng = new Rng(hashString(`${name}:${side}`))
    const out = new Float32Array(n)
    const noise = new Noise(rng.int(1, 1e9))
    // Four bands split from the same noise, each with its own fade.
    const filters = [250, 2000, 6000].map((f) => {
      const s = new Svf(rate)
      s.set('low', f, 0.6)
      return s
    })
    const fade = r.decay.map((d) => Math.exp(-6.9 / (d * rate)))
    const g = [1.6, 1, 0.8, 0.6]
    const keep = r.density
    const scale = 1 / Math.sqrt(Math.max(0.01, keep))
    for (let i = start; i < n; i++) {
      const x = keep >= 1 || rng.float() < keep ? noise.white() * scale : 0
      const a = filters[0].tick(x)
      const b = filters[1].tick(x)
      const c = filters[2].tick(x)
      // The tail builds up over the first moments instead of starting at once.
      const rise = Math.min(1, (i - start) / (r.early.spread * rate + 1))
      out[i] = (a * g[0] + (b - a) * g[1] + (c - b) * g[2] + (x - c) * g[3]) * rise
      for (let k = 0; k < 4; k++) g[k] *= fade[k]
    }
    let energy = 0
    for (const v of out) energy += v * v
    const tail = 1 / Math.sqrt(energy + 1e-9)
    for (let i = 0; i < n; i++) out[i] *= tail
    const tap = (at: number, gain: number, cutoff: number) => {
      // A reflection is a click softened by what it bounced off.
      const s = new Svf(rate)
      s.set('low', cutoff, 0.6)
      const p = Math.round(at * rate)
      for (let i = 0; i < 260 && p + i < n; i++) out[p + i] += s.tick(i === 0 ? gain : 0) * 2.4
    }
    for (let i = 0; i < r.early.count; i++) {
      const t = (i + rng.range(0.2, 0.9)) / r.early.count
      tap(r.delay + t * r.early.spread, r.early.gain * (1 - 0.6 * t) * rng.range(0.5, 1) * rng.sign(), 7000 - 4000 * t)
    }
    for (const [at, db, cutoff] of r.echoes ?? []) tap(at * rng.range(0.96, 1.04), fromDb(db) * 6, cutoff)
    return out
  })
  let energy = 0
  for (const s of sides) for (const v of s) energy += v * v
  const k = 1 / Math.sqrt(energy / 2 + 1e-9)
  for (const s of sides) {
    for (let i = 0; i < n; i++) s[i] *= k
    const end = Math.min(n, Math.round(rate * 0.05))
    for (let i = 0; i < end; i++) s[n - 1 - i] *= i / end
  }
  return [sides[0], sides[1]]
}
