import { type CurveKey, curve } from '@gf/core'

/**
 * A value that may change over an effect's life. Either a constant, or keys of
 * `[life, value, easing?]` where life runs from 0 at the start to 1 at the end.
 *
 *   radius: 3
 *   radius: [[0, 0], [0.2, 4, 'expoOut'], [1, 4.6]]
 */
export type Track = number | readonly CurveKey[]

export const at = (t: Track, life: number): number => (typeof t === 'number' ? t : curve(t, life))

/** Multiply a track by a constant without evaluating it. */
export const scaled = (t: Track, k: number): Track =>
  typeof t === 'number' ? t * k : t.map(([x, v, e]) => (e ? ([x, v * k, e] as const) : ([x, v * k] as const)))

/** Common shapes, so effects share a sense of timing. */
export const tracks = {
  /** Appears at once and burns away slowly. The usual choice for energy. */
  flash: [
    [0, 1],
    [0.12, 1],
    [1, 0, 'quadIn'],
  ],
  /** Eases in, holds, and eases out. */
  swell: [
    [0, 0],
    [0.2, 1, 'sineOut'],
    [0.7, 1],
    [1, 0, 'sineIn'],
  ],
  /** Bursts outward and coasts. */
  burst: [
    [0, 0],
    [0.35, 0.86, 'expoOut'],
    [1, 1, 'sineOut'],
  ],
  /** Grows past its size and settles. */
  pop: [
    [0, 0],
    [0.3, 1, 'backOut'],
    [0.75, 1],
    [1, 0, 'cubicIn'],
  ],
  shrink: [
    [0, 1],
    [1, 0, 'quadIn'],
  ],
  /** Holds together, then dissolves from the edges in. For `erode`. */
  dissolve: [
    [0, 0],
    [0.35, 0.05],
    [1, 1, 'sineIn'],
  ],
} as const satisfies Record<string, Track>
