import { hypot } from '@gf/core'
import type { Builder } from './builder.ts'
import type { V2, V3 } from './shapes.ts'

export interface GlyphOptions {
  at?: V3
  turn?: number | V3
  /** Size of the whole block of writing, in meters. */
  width: number
  height: number
  columns: number
  rows: number
  /** Share of the space around each sign that is empty. Default 0.35. */
  gap?: number
  /** Width of a stroke compared to a sign. Default 0.12. */
  stroke?: number
  /** Meters it stands out from the surface. Default 1.5 mm. */
  raise?: number
  surface?: string
  tint?: string
  /** 0..1, for magic. */
  glow?: number
}

// Points on a 3 x 5 grid that strokes run between. Signs use a tall stem plus branches, like many real carved scripts.
const STEMS: [V2, V2][][] = [
  [
    [
      [1, 0],
      [1, 4],
    ],
  ],
  [
    [
      [0, 0],
      [0, 4],
    ],
  ],
  [
    [
      [0, 0],
      [0, 4],
    ],
    [
      [2, 0],
      [2, 4],
    ],
  ],
  [
    [
      [0, 0],
      [1, 4],
    ],
    [
      [1, 4],
      [2, 0],
    ],
  ],
  [
    [
      [1, 0],
      [1, 4],
    ],
    [
      [0, 2],
      [2, 2],
    ],
  ],
]
const BRANCHES: [V2, V2][] = [
  [
    [1, 4],
    [2, 3],
  ],
  [
    [1, 3],
    [2, 2],
  ],
  [
    [1, 4],
    [0, 3],
  ],
  [
    [1, 2],
    [2, 1],
  ],
  [
    [1, 1],
    [0, 2],
  ],
  [
    [0, 4],
    [2, 3],
  ],
  [
    [0, 2],
    [2, 3],
  ],
  [
    [0, 3],
    [2, 1],
  ],
  [
    [0, 0],
    [2, 1],
  ],
  [
    [1, 2],
    [0, 1],
  ],
]

/**
 * Carved writing in an invented alphabet, on a flat face at `at` looking along
 * +Z. The same seed always writes the same thing.
 */
export function glyphs(b: Builder, o: GlyphOptions) {
  const { width, height, columns, rows, gap = 0.35, stroke = 0.12, raise = 0.0015 } = o
  const [cw, ch] = [width / columns, height / rows]
  const [w, h] = [cw * (1 - gap), ch * (1 - gap * 0.7)]
  const thick = Math.min(w, h * 0.6) * stroke * 2
  b.group({ at: o.at, turn: o.turn }, () => {
    b.use({ surface: o.surface ?? b.finish.surface, tint: o.tint ?? '#5a554e', glow: o.glow ?? 0, bevel: 0, wear: 0, loose: 0 })
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const x0 = -width / 2 + (c + 0.5) * cw - w / 2
        const y0 = height / 2 - (r + 0.5) * ch - h / 2
        const lines = [...b.rng.pick(STEMS), ...b.rng.shuffle([...BRANCHES]).slice(0, b.rng.int(1, 3))]
        for (const [p, q] of lines) {
          const [ax, ay, bx, by] = [x0 + (p[0] / 2) * w, y0 + (p[1] / 4) * h, x0 + (q[0] / 2) * w, y0 + (q[1] / 4) * h]
          const long = hypot(bx - ax, by - ay)
          b.box([thick, long + thick, raise * 2], {
            at: [(ax + bx) / 2, (ay + by) / 2, 0],
            turn: [0, 0, Math.atan2(by - ay, bx - ax) - Math.PI / 2],
          })
        }
      }
  })
}
