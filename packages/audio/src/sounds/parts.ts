import type { Curve } from '../synth/dsp.ts'
import type { GrainLayer, Layer, Material, NoiseLayer, StrikeLayer, ToneLayer, VoiceLayer, Vowel } from '../synth/types.ts'

/**
 * Building blocks that sounds are assembled from. Most good effects are the
 * same four things: a sharp start, a body, weight underneath, and a tail.
 */

/** D in useful octaves. Tuned sounds are written around it. */
export const D = { d0: 18.354, d1: 36.708, d2: 73.416, d3: 146.832, d4: 293.665, d5: 587.33, d6: 1174.659, d7: 2349.318 }

/** Notes in semitones above D. None of these contain a third, so they fit both bright and sad music. */
export const notes = {
  open: [0, 7],
  fifths: [0, 2, 7],
  sus: [0, 2, 5, 7, 9],
  cold: [0, 2, 7, 11],
  dread: [0, 1, 6, 7, 8],
} as const

type Common = Pick<Layer, 'at' | 'gain' | 'width' | 'pan' | 'wet' | 'drive' | 'vary' | 'tremolo'>

/** Weight: a low note that falls as it fades. */
export const sub = (from: number, to: number, seconds: number, o: Common = {}): ToneLayer => ({
  kind: 'tone',
  freq: [
    [0, from],
    [seconds * 0.22, from * (to / from) ** 0.72],
    [seconds, to],
  ],
  env: [0.003, seconds * 0.06, seconds],
  vary: { pitch: 0.7, gain: 0.8 },
  ...o,
})

/** Weight that gathers instead of landing. */
export const rise = (from: number, to: number, seconds: number, o: Common = {}): ToneLayer => ({
  kind: 'tone',
  freq: [
    [0, from],
    [seconds, to],
  ],
  env: swell(seconds, 0.2),
  ...o,
})

/** A dull, heavy contact. */
export const thud = (freq: number, o: Common & { decay?: number; hardness?: number; bend?: number } = {}): StrikeLayer => ({
  kind: 'strike',
  material: 'flesh',
  freq,
  decay: 1.4,
  hardness: 0.25,
  bend: 5,
  vary: { pitch: 1.5, gain: 1.5 },
  ...o,
})

export const strike = (material: Material, freq: number, o: Common & Partial<StrikeLayer> = {}): StrikeLayer => ({
  kind: 'strike',
  material,
  freq,
  vary: { pitch: 1.2, gain: 1.5 },
  ...o,
})

/** The first instant of a hard hit. */
export const snap = (o: Common & { low?: number; seconds?: number } = {}): NoiseLayer => {
  const { low = 1500, seconds = 0.022, ...rest } = o
  return {
    kind: 'noise',
    env: [0.0004, 0.0015, seconds],
    filters: [{ type: 'high', freq: low }],
    vary: { gain: 1.5, pitch: 2 },
    ...rest,
  }
}

/** Air pushed aside by something moving past: swells, brightens, and falls. */
export function whoosh(
  o: Common & { seconds: number; low: number; high: number; end?: number; peak?: number; q?: number; color?: NoiseLayer['color'] },
): NoiseLayer {
  const { seconds, low, high, end = low, peak = 0.45, q = 1.1, color = 'pink', ...rest } = o
  const p = seconds * peak
  return {
    kind: 'noise',
    color,
    env: [
      [0, 0],
      [p * 0.35, 0.1],
      [p * 0.75, 0.55],
      [p, 1],
      [p + (seconds - p) * 0.28, 0.5],
      [p + (seconds - p) * 0.6, 0.14],
      [seconds, 0],
    ],
    filters: [
      {
        type: 'band',
        freq: [
          [0, low],
          [p, high],
          [seconds, end],
        ],
        q,
      },
    ],
    vary: { pitch: 2, gain: 1 },
    ...rest,
  }
}

/** Filtered noise with a natural decay: dust, spray, breath, sizzle. */
export const spray = (low: Curve, high: Curve, env: NoiseLayer['env'], o: Common & { color?: NoiseLayer['color'] } = {}): NoiseLayer => ({
  kind: 'noise',
  env,
  filters: [
    { type: 'high', freq: low },
    { type: 'low', freq: high },
  ],
  vary: { pitch: 1.5, gain: 1 },
  ...o,
})

/** Falling pieces, splinters, gravel. Dense at first, then scattered. */
export const debris = (
  o: Common & {
    seconds: number
    density: number
    low: number
    high: number
    length?: readonly [number, number]
    grain?: GrainLayer['grain']
    range?: number
    q?: number
    start?: number
  },
): GrainLayer => {
  const { seconds, density, low, high, length = [0.008, 0.04], grain = 'noise', range = 26, q = 3, start = 0, ...rest } = o
  return {
    kind: 'grains',
    grain,
    density: [
      [0, start > 0 ? 1 : density],
      ...(start > 0 ? ([[start, density]] as const) : []),
      [start + (seconds - start) * 0.25, density * 0.5],
      [start + (seconds - start) * 0.6, density * 0.14],
      [seconds, 1],
    ],
    freq: [low, high],
    length,
    range,
    q,
    vary: { pitch: 1.5 },
    ...rest,
  }
}

/** Tiny bells: magic settling, dust in light, frost forming. */
export const sparkle = (
  o: Common & {
    seconds: number
    density: number
    low?: number
    high?: number
    notes?: readonly number[]
    length?: readonly [number, number]
    range?: number
    rise?: boolean
    swell?: boolean
  },
): GrainLayer => {
  const { seconds, density, low = 1800, high = 7000, length = [0.12, 0.5], range = 24, rise, swell, ...rest } = o
  return {
    kind: 'grains',
    grain: 'ping',
    density: swell
      ? [
          [0, density * 0.12],
          [seconds * 0.7, density],
          [seconds, density],
        ]
      : [
          [0, density],
          [seconds * 0.4, density * 0.45],
          [seconds, density * 0.05],
        ],
    freq: rise
      ? [
          [
            [0, low * 0.5],
            [seconds, low],
          ],
          [
            [0, low],
            [seconds, high],
          ],
        ]
      : [low, high],
    length,
    range,
    notes: notes.sus,
    width: 0.9,
    ...rest,
  }
}

/** A warm sustained chord. */
export const pad = (
  freq: Curve,
  chord: readonly number[],
  env: ToneLayer['env'],
  o: Common & { bright?: Curve; unison?: number; detune?: number; wave?: ToneLayer['wave'] } = {},
): ToneLayer => {
  const { bright = 1400, unison = 4, detune = 14, wave = 'saw', ...rest } = o
  return {
    kind: 'tone',
    wave,
    freq,
    chord,
    unison,
    detune,
    env,
    filters: [{ type: 'low', freq: bright, q: 0.8 }],
    width: 0.7,
    ...rest,
  }
}

/** Many throats holding a vowel. */
export const choir = (
  freq: number,
  chord: readonly number[],
  env: VoiceLayer['env'],
  o: Common & { vowel?: VoiceLayer['vowel']; breath?: number; size?: number } = {},
): VoiceLayer[] => {
  const { vowel = 'a', breath = 0.16, size = 1, gain = 0, ...rest } = o
  // Each note is sung by two slightly different people.
  return chord.flatMap((n, i) =>
    [-1, 1].map((side) => ({
      kind: 'voice' as const,
      freq: freq * 2 ** ((n + side * 0.07) / 12),
      vowel: vowel as Vowel,
      env,
      breath,
      size: size * (1 + side * 0.04 + i * 0.015),
      vibrato: { rate: 4.9 + side * 0.35 + i * 0.13, depth: 0.16, delay: 0.25 },
      drift: 0.12,
      pan: side * (0.25 + 0.15 * i),
      width: 0.4,
      gain: gain - i * 1.2,
      ...rest,
    })),
  )
}

/** Swells to a peak and stops, leading into a release or an impact. */
export const swell = (seconds: number, tail = 0.12): readonly (readonly [number, number])[] => [
  [0, 0],
  [seconds * 0.35, 0.09],
  [seconds * 0.65, 0.3],
  [seconds * 0.88, 0.72],
  [seconds, 1],
  [seconds + tail, 0],
]
