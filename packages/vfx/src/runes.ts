import { type GlyphSet, glyphSets } from './glyphs.ts'

interface Common {
  /** Turns per second. Give neighbors opposite signs. */
  spin?: number
  /** Starting angle, in turns. */
  phase?: number
  /** Brightness, 0..1. Vary it: a few strong lines and many faint ones read better than all the same. */
  level?: number
  /** When it's drawn, as a share of the whole drawing. */
  order?: readonly [start: number, end: number]
}

/**
 * Parts of a rune circle. Lengths are shares of the circle's radius, so 1 is
 * the outer edge. Angles run in turns.
 */
export type RuneElement = Common &
  (
    | { kind: 'ring'; r: number; width?: number }
    | { kind: 'dashes'; r: number; width?: number; count: number; duty?: number }
    /** Radial lines starting at `r`. */
    | { kind: 'ticks'; r: number; length: number; count: number; width?: number }
    /** A polygon, or a star when `skip` is above 1: 5 points skipping 2 is a pentagram. */
    | { kind: 'star'; r: number; points: number; skip?: number; width?: number }
    /** Writing around a band, or one large sign in the middle when `r` is 0. */
    | { kind: 'glyphs'; r: number; size: number; count: number; set?: GlyphSet; seed?: number }
    /** Circles spaced around radius `r`. Large ones overlap like petals. */
    | { kind: 'circles'; r: number; radius: number; count: number; width?: number }
    | { kind: 'dots'; r: number; radius: number; count: number }
    | { kind: 'wave'; r: number; amount: number; count: number; width?: number }
    /** Solid triangles pointing outward, or inward when `length` is negative. */
    | { kind: 'spikes'; r: number; length: number; count: number; duty?: number }
  )

export interface RuneDef {
  id: string
  elements: RuneElement[]
}
export const defineRune = (d: RuneDef): RuneDef => d

const KINDS = { ring: 0, dashes: 1, ticks: 2, star: 3, glyphs: 4, circles: 5, dots: 6, wave: 7, spikes: 8 } as const
export const RUNE_VEC4S = 3
export const MAX_RUNE_ELEMENTS = 768

/**
 * Rune circles in use, packed for the shader.
 *
 *   0 kind, r, size, width   1 count, option, spin, phase   2 level, start, end, seed
 */
export class RuneTable {
  readonly data = new Float32Array(MAX_RUNE_ELEMENTS * RUNE_VEC4S * 4)
  /** Called when the data changes. */
  onChange: () => void = () => {}
  private used = 0
  private readonly index = new Map<string, { start: number; count: number }>()

  constructor() {
    for (const d of runeDesigns) this.define(d)
  }

  define(d: RuneDef) {
    const n = d.elements.length
    const old = this.index.get(d.id)
    const start = old && old.count >= n ? old.start : this.used
    if (start + n > MAX_RUNE_ELEMENTS)
      throw new Error(`Rune circle "${d.id}" doesn't fit: the limit is ${MAX_RUNE_ELEMENTS} elements across all designs`)
    if (start === this.used) this.used += n
    this.index.set(d.id, { start, count: n })
    d.elements.forEach((e, i) => {
      // Elements drawn in the order listed, overlapping a little, unless told otherwise.
      const [s, f] = e.order ?? [(i / n) * 0.62, (i / n) * 0.62 + 0.38]
      const size = 'length' in e ? e.length : 'radius' in e ? e.radius : 'size' in e ? e.size : 'amount' in e ? e.amount : 0
      const option =
        e.kind === 'star'
          ? (e.skip ?? 1)
          : e.kind === 'glyphs'
            ? glyphSets.indexOf(e.set ?? 'runic')
            : e.kind === 'dashes'
              ? (e.duty ?? 0.6)
              : e.kind === 'spikes'
                ? (e.duty ?? 0.7)
                : 0
      const width = ('width' in e ? e.width : undefined) ?? (e.kind === 'glyphs' ? 0.075 : 0.0055)
      this.data.set(
        [
          KINDS[e.kind],
          e.r,
          size,
          width,
          'count' in e ? e.count : 'points' in e ? e.points : 1,
          option,
          (e.spin ?? 0) * Math.PI * 2,
          (e.phase ?? 0) * Math.PI * 2,
          e.level ?? 0.8,
          s,
          f,
          'seed' in e ? (e.seed ?? i) : i,
        ],
        (start + i) * RUNE_VEC4S * 4,
      )
    })
    this.onChange()
  }

  get(id: string): { start: number; count: number } {
    const d = this.index.get(id)
    if (!d) throw new Error(`No rune circle named "${id}". Known: ${[...this.index.keys()].join(', ')}`)
    return d
  }
  names() {
    return [...this.index.keys()]
  }
}

/** Built-in designs. Each has its own silhouette, so players learn to tell spells apart by their circle. */
export const runeDesigns: RuneDef[] = [
  defineRune({
    // Small and quick, for the palm of a hand.
    id: 'spark',
    elements: [
      { kind: 'ring', r: 0.96, width: 0.014, level: 1, spin: 0.1 },
      { kind: 'glyphs', r: 0.78, size: 0.2, count: 12, set: 'runic', spin: 0.12, level: 0.8 },
      { kind: 'ring', r: 0.62, width: 0.01, level: 0.7 },
      { kind: 'star', r: 0.62, points: 3, width: 0.012, spin: -0.2, level: 0.95 },
      { kind: 'star', r: 0.62, points: 3, width: 0.008, spin: -0.2, phase: 1 / 6, level: 0.6 },
      { kind: 'ring', r: 0.2, width: 0.016, level: 1 },
    ],
  }),
  defineRune({
    // The all-purpose circle: a hexagram between two bands of writing.
    id: 'seal',
    elements: [
      { kind: 'ring', r: 0.985, width: 0.009, level: 1 },
      { kind: 'ring', r: 0.945, width: 0.0035, level: 0.6 },
      { kind: 'glyphs', r: 0.865, size: 0.115, count: 36, set: 'runic', spin: 0.022, level: 0.85 },
      { kind: 'ring', r: 0.785, width: 0.006, level: 0.9 },
      { kind: 'ticks', r: 0.785, length: -0.03, count: 72, width: 0.0028, spin: -0.03, level: 0.55 },
      { kind: 'star', r: 0.785, points: 6, skip: 2, width: 0.0065, spin: -0.018, level: 0.95 },
      { kind: 'circles', r: 0.785, radius: 0.075, count: 6, width: 0.005, spin: -0.018, level: 0.85 },
      { kind: 'ring', r: 0.452, width: 0.005, level: 0.75 },
      { kind: 'glyphs', r: 0.375, size: 0.1, count: 18, set: 'arcane', spin: -0.05, level: 0.75 },
      { kind: 'ring', r: 0.3, width: 0.004, level: 0.7 },
      { kind: 'star', r: 0.3, points: 3, width: 0.005, spin: 0.08, level: 0.9 },
      { kind: 'dots', r: 0.3, radius: 0.016, count: 3, spin: 0.08, level: 1 },
      { kind: 'ring', r: 0.15, width: 0.007, level: 1 },
    ],
  }),
  defineRune({
    // Fire and light: rays around a disc.
    id: 'sun',
    elements: [
      { kind: 'ring', r: 0.86, width: 0.011, level: 1 },
      { kind: 'spikes', r: 0.875, length: 0.12, count: 24, duty: 0.55, spin: 0.03, level: 0.9 },
      { kind: 'ring', r: 0.82, width: 0.0035, level: 0.55 },
      { kind: 'glyphs', r: 0.74, size: 0.12, count: 28, set: 'arcane', spin: -0.03, level: 0.8 },
      { kind: 'ring', r: 0.655, width: 0.007, level: 0.9 },
      { kind: 'star', r: 0.655, points: 8, skip: 3, width: 0.0055, spin: 0.025, level: 0.9 },
      { kind: 'dots', r: 0.655, radius: 0.022, count: 8, spin: 0.025, level: 1 },
      { kind: 'wave', r: 0.36, amount: 0.035, count: 16, width: 0.006, spin: -0.06, level: 0.85 },
      { kind: 'ring', r: 0.29, width: 0.005, level: 0.7 },
      { kind: 'spikes', r: 0.2, length: 0.075, count: 12, duty: 0.6, spin: 0.09, level: 0.9 },
      { kind: 'ring', r: 0.19, width: 0.009, level: 1 },
    ],
  }),
  defineRune({
    // Frost: six-fold and spare.
    id: 'snow',
    elements: [
      { kind: 'ring', r: 0.98, width: 0.007, level: 0.95 },
      { kind: 'dashes', r: 0.93, width: 0.0045, count: 48, duty: 0.5, spin: 0.02, level: 0.6 },
      { kind: 'glyphs', r: 0.85, size: 0.1, count: 42, set: 'seal', spin: -0.015, level: 0.7 },
      { kind: 'star', r: 0.78, points: 6, width: 0.008, spin: 0.012, level: 1 },
      { kind: 'ticks', r: 0.1, length: 0.66, count: 6, width: 0.006, spin: 0.012, phase: 1 / 12, level: 0.95 },
      { kind: 'star', r: 0.62, points: 6, skip: 2, width: 0.0045, spin: 0.012, level: 0.7 },
      { kind: 'spikes', r: 0.6, length: 0.12, count: 6, duty: 0.16, spin: 0.012, phase: 1 / 12, level: 1 },
      { kind: 'circles', r: 0.36, radius: 0.12, count: 6, width: 0.004, spin: -0.03, level: 0.7 },
      { kind: 'star', r: 0.24, points: 6, width: 0.006, spin: -0.03, level: 0.9 },
      { kind: 'dots', r: 0.24, radius: 0.014, count: 6, spin: -0.03, level: 1 },
    ],
  }),
  defineRune({
    // Lightning: sharp triangles that turn against each other.
    id: 'storm',
    elements: [
      { kind: 'dashes', r: 0.97, width: 0.014, count: 9, duty: 0.82, spin: 0.07, level: 1 },
      { kind: 'ring', r: 0.915, width: 0.004, level: 0.6 },
      { kind: 'star', r: 0.915, points: 3, width: 0.008, spin: -0.05, level: 1 },
      { kind: 'star', r: 0.915, points: 9, skip: 4, width: 0.0032, spin: 0.035, level: 0.5 },
      { kind: 'spikes', r: 0.915, length: -0.09, count: 9, duty: 0.35, spin: 0.035, level: 0.9 },
      { kind: 'glyphs', r: 0.56, size: 0.13, count: 18, set: 'runic', spin: -0.08, level: 0.85 },
      { kind: 'ring', r: 0.47, width: 0.007, level: 0.9 },
      { kind: 'star', r: 0.47, points: 3, width: 0.007, spin: 0.14, level: 1 },
      { kind: 'dashes', r: 0.2, width: 0.012, count: 3, duty: 0.7, spin: -0.3, level: 1 },
    ],
  }),
  defineRune({
    // Void: teeth pointing inward at a hole.
    id: 'abyss',
    elements: [
      { kind: 'ring', r: 0.975, width: 0.014, level: 1 },
      { kind: 'spikes', r: 0.955, length: -0.13, count: 20, duty: 0.62, spin: -0.02, level: 0.85 },
      { kind: 'glyphs', r: 0.7, size: 0.13, count: 26, set: 'seal', spin: 0.035, level: 0.75 },
      { kind: 'ring', r: 0.61, width: 0.004, level: 0.6 },
      { kind: 'star', r: 0.61, points: 7, skip: 3, width: 0.006, spin: -0.04, level: 0.95 },
      { kind: 'circles', r: 0.61, radius: 0.055, count: 7, width: 0.005, spin: -0.04, level: 0.9 },
      { kind: 'spikes', r: 0.36, length: -0.12, count: 12, duty: 0.5, spin: 0.09, level: 0.9 },
      { kind: 'ring', r: 0.37, width: 0.009, level: 1 },
      { kind: 'ring', r: 0.16, width: 0.02, level: 1 },
    ],
  }),
  defineRune({
    // Growth and healing: overlapping petals.
    id: 'bloom',
    elements: [
      { kind: 'wave', r: 0.95, amount: 0.028, count: 24, width: 0.008, spin: 0.015, level: 0.95 },
      { kind: 'ring', r: 0.89, width: 0.004, level: 0.6 },
      { kind: 'glyphs', r: 0.815, size: 0.105, count: 30, set: 'arcane', spin: -0.02, level: 0.75 },
      { kind: 'ring', r: 0.74, width: 0.006, level: 0.85 },
      { kind: 'circles', r: 0.37, radius: 0.37, count: 8, width: 0.005, spin: 0.02, level: 0.8 },
      { kind: 'dots', r: 0.74, radius: 0.02, count: 8, spin: 0.02, level: 1 },
      { kind: 'circles', r: 0.16, radius: 0.16, count: 6, width: 0.005, spin: -0.05, level: 0.9 },
      { kind: 'ring', r: 0.32, width: 0.005, level: 0.75 },
      { kind: 'dots', r: 0, radius: 0.028, count: 1, level: 1 },
    ],
  }),
  defineRune({
    // Summoning and grand rituals: medallions on an octagram, dense enough to hold up at the size of a town.
    id: 'gate',
    elements: [
      { kind: 'ring', r: 0.99, width: 0.007, level: 1 },
      { kind: 'ring', r: 0.965, width: 0.0025, level: 0.55 },
      { kind: 'glyphs', r: 0.918, size: 0.07, count: 72, set: 'runic', spin: 0.008, level: 0.75 },
      { kind: 'ring', r: 0.872, width: 0.0045, level: 0.8 },
      { kind: 'dashes', r: 0.85, width: 0.004, count: 96, duty: 0.4, spin: -0.012, level: 0.45 },
      { kind: 'star', r: 0.83, points: 8, skip: 2, width: 0.005, spin: 0.006, level: 0.9 },
      { kind: 'star', r: 0.83, points: 8, skip: 3, width: 0.003, spin: 0.006, level: 0.5 },
      { kind: 'circles', r: 0.72, radius: 0.095, count: 8, width: 0.0055, spin: 0.006, phase: 1 / 16, level: 0.95 },
      { kind: 'glyphs', r: 0.72, size: 0.125, count: 8, set: 'arcane', spin: 0.006, phase: 1 / 16, level: 0.95 },
      { kind: 'ring', r: 0.56, width: 0.006, level: 0.9 },
      { kind: 'glyphs', r: 0.5, size: 0.075, count: 40, set: 'seal', spin: -0.02, level: 0.65 },
      { kind: 'ring', r: 0.445, width: 0.004, level: 0.7 },
      { kind: 'star', r: 0.445, points: 5, skip: 2, width: 0.0055, spin: 0.03, level: 0.95 },
      { kind: 'ring', r: 0.17, width: 0.006, level: 0.9 },
      { kind: 'glyphs', r: 0, size: 0.24, count: 1, set: 'arcane', seed: 3, level: 1 },
    ],
  }),
  defineRune({
    // Time and wards: a clock face.
    id: 'dial',
    elements: [
      { kind: 'ring', r: 0.98, width: 0.01, level: 1 },
      { kind: 'ticks', r: 0.97, length: -0.05, count: 60, width: 0.003, level: 0.55 },
      { kind: 'ticks', r: 0.97, length: -0.1, count: 12, width: 0.007, level: 0.95 },
      { kind: 'glyphs', r: 0.76, size: 0.15, count: 12, set: 'runic', level: 0.95 },
      { kind: 'ring', r: 0.65, width: 0.005, level: 0.75 },
      { kind: 'dashes', r: 0.6, width: 0.012, count: 4, duty: 0.35, spin: 0.12, level: 0.9 },
      { kind: 'dashes', r: 0.52, width: 0.007, count: 3, duty: 0.6, spin: -0.09, level: 0.8 },
      { kind: 'star', r: 0.46, points: 4, width: 0.005, spin: 0.05, level: 0.85 },
      { kind: 'star', r: 0.46, points: 4, width: 0.005, spin: -0.05, level: 0.85 },
      { kind: 'ring', r: 0.22, width: 0.008, level: 1 },
      { kind: 'ticks', r: 0, length: 0.42, count: 1, width: 0.012, spin: 0.25, level: 1 },
    ],
  }),
]
