import { saturate } from './scalar.ts'

const c1 = 1.70158
const c3 = c1 + 1

/** Easing functions by name, so animation data can stay plain JSON. */
export const Ease = {
  linear: (t: number) => t,
  quadIn: (t: number) => t * t,
  quadOut: (t: number) => 1 - (1 - t) * (1 - t),
  quadInOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  cubicIn: (t: number) => t * t * t,
  cubicOut: (t: number) => 1 - (1 - t) ** 3,
  cubicInOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  quartOut: (t: number) => 1 - (1 - t) ** 4,
  quintOut: (t: number) => 1 - (1 - t) ** 5,
  expoIn: (t: number) => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  expoOut: (t: number) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  sineIn: (t: number) => 1 - Math.cos((t * Math.PI) / 2),
  sineOut: (t: number) => Math.sin((t * Math.PI) / 2),
  sineInOut: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  circOut: (t: number) => Math.sqrt(1 - (t - 1) ** 2),
  /** Pulls back before moving: anticipation. */
  backIn: (t: number) => c3 * t * t * t - c1 * t * t,
  /** Overshoots and settles: follow-through. */
  backOut: (t: number) => 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2,
  elasticOut: (t: number) =>
    t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * Math.PI * 2) / 3) + 1,
  bounceOut: (t: number) => {
    const n = 7.5625
    const d = 2.75
    if (t < 1 / d) return n * t * t
    if (t < 2 / d) return n * (t - 1.5 / d) ** 2 + 0.75
    if (t < 2.5 / d) return n * (t - 2.25 / d) ** 2 + 0.9375
    return n * (t - 2.625 / d) ** 2 + 0.984375
  },
  /** Fast rise, slow fall, back to zero. Good for flashes and impulses. */
  pulse: (t: number) => (t <= 0 || t >= 1 ? 0 : t < 0.15 ? t / 0.15 : 1 - ((t - 0.15) / 0.85) ** 0.6),
} as const

export type EaseName = keyof typeof Ease

export const ease = (name: EaseName | undefined, t: number) => Ease[name ?? 'linear'](saturate(t))

/** A curve key: [time, value] or [time, value, easing used to reach this key]. */
export type CurveKey = readonly [t: number, value: number, ease?: EaseName]

/** Evaluate a keyframed scalar curve. Clamps outside the key range. */
export function curve(keys: readonly CurveKey[], t: number): number {
  if (keys.length === 0) return 0
  if (t <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i]
    if (t <= t1) {
      const [t0, v0] = keys[i - 1]
      return v0 + (v1 - v0) * ease(e, (t - t0) / Math.max(1e-9, t1 - t0))
    }
  }
  return keys[keys.length - 1][1]
}
