import type { Builder } from '../geo/builder.ts'
import { hang, ngon, spline2, type V2, type V3 } from '../geo/shapes.ts'
import { defineProp } from './define.ts'
import { binding, dyes } from './parts.ts'

/** Simple signs for flags and shields, about 2 units across, as filled outlines. */
export const emblems: Record<string, () => { line: V2[]; holes?: V2[][] }[]> = {
  sun: () => [
    { line: ngon(0.42, 24) },
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2
      const at = (r: number, w: number): V2 => [Math.cos(a + w) * r, Math.sin(a + w) * r]
      return { line: [at(0.52, -0.14), at(i % 2 ? 0.8 : 0.98, 0), at(0.52, 0.14)] }
    }),
  ],
  moon: () => [
    {
      line: [
        ...Array.from({ length: 17 }, (_, i): V2 => [Math.cos(0.75 + (i / 16) * 4.8) * 0.85, Math.sin(0.75 + (i / 16) * 4.8) * 0.85]),
        ...Array.from(
          { length: 14 },
          (_, i): V2 => [0.32 + Math.cos(5.15 - (i / 13) * 4.02) * 0.64, Math.sin(5.15 - (i / 13) * 4.02) * 0.64],
        ),
      ],
    },
  ],
  star: () => [
    {
      line: Array.from(
        { length: 16 },
        (_, i): V2 => [
          Math.sin((i / 8) * Math.PI) * (i % 2 ? 0.28 : i % 4 ? 0.62 : 0.98),
          Math.cos((i / 8) * Math.PI) * (i % 2 ? 0.28 : i % 4 ? 0.62 : 0.98),
        ],
      ),
    },
  ],
  leaf: () => [
    {
      line: spline2(
        [
          [0, -0.72],
          [0.42, -0.36],
          [0.5, 0.18],
          [0, 0.95],
          [-0.5, 0.18],
          [-0.42, -0.36],
        ],
        36,
        true,
      ),
    },
    {
      line: [
        [-0.05, -0.98],
        [0.05, -0.98],
        [0.04, -0.6],
        [-0.04, -0.6],
      ],
    },
  ],
  tree: () => [
    {
      line: [
        [-0.11, -0.95],
        [0.11, -0.95],
        [0.08, -0.2],
        [-0.08, -0.2],
      ],
    },
    ...[
      [0, 0.5, 0.42],
      [-0.42, 0.18, 0.34],
      [0.42, 0.18, 0.34],
      [-0.2, -0.12, 0.26],
      [0.2, -0.12, 0.26],
    ].map(([x, y, r]) => ({ line: ngon(r, 18).map(([p, q]): V2 => [p + x, q + y]) })),
  ],
  wave: () =>
    [-0.5, 0, 0.5].map((y) => ({
      line: [
        ...Array.from({ length: 19 }, (_, i): V2 => [(i / 9 - 1) * 0.9, y - 0.09 + Math.sin((i / 18) * Math.PI * 4) * 0.13]),
        ...Array.from({ length: 19 }, (_, i): V2 => [(1 - i / 9) * 0.9, y + 0.09 + Math.sin((1 - i / 18) * Math.PI * 4) * 0.13]),
      ],
    })),
  flame: () => [
    {
      line: spline2(
        [
          [0, -0.9],
          [0.5, -0.55],
          [0.52, 0],
          [0.24, 0.34],
          [0.16, 0.95],
          [-0.2, 0.46],
          [-0.3, 0.12],
          [-0.56, 0.24],
          [-0.52, -0.5],
        ],
        44,
        true,
      ),
    },
  ],
  tower: () => [
    {
      line: [
        [-0.45, -0.9],
        [0.45, -0.9],
        [0.4, 0.35],
        [0.55, 0.45],
        [0.55, 0.9],
        [0.32, 0.9],
        [0.32, 0.68],
        [0.12, 0.68],
        [0.12, 0.9],
        [-0.12, 0.9],
        [-0.12, 0.68],
        [-0.32, 0.68],
        [-0.32, 0.9],
        [-0.55, 0.9],
        [-0.55, 0.45],
        [-0.4, 0.35],
      ],
      holes: [
        [
          [-0.14, -0.88],
          [0.14, -0.88],
          [0.14, -0.45],
          [0, -0.28],
          [-0.14, -0.45],
        ],
      ],
    },
  ],
}

/** Cloth with a border and a sign that all move together. Hangs down from `at`. */
export function heraldry(
  b: Builder,
  o: {
    at?: V3
    width: number
    height: number
    field: string
    trim: string
    emblem?: string
    end?: 'flat' | 'points' | 'tail'
    sway?: number
  },
) {
  const { width: w, height: h, field, trim, end = 'tail', sway = 0.22 } = o
  const n = b.level === 0 ? 16 : 6
  const m = b.level === 0 ? 10 : 4
  const phase = b.rng.range(0, 6)
  const depth = (x: number, t: number) => 0.022 * t * Math.sin((x / w) * 7 + phase) + 0.012 * Math.sin(t * 5 + phase)
  const drop = (u: number) =>
    end === 'tail' ? 1 - 0.16 * (1 - Math.abs(u * 2 - 1)) : end === 'points' ? 1 - 0.07 * Math.abs(Math.sin(u * Math.PI * 3)) ** 0.7 : 1
  const sheet = (u0: number, u1: number, v0: number, v1: number, z: number, tint: string) => {
    const rows = Array.from({ length: n + 1 }, (_, i) =>
      Array.from({ length: m + 1 }, (_, j): V3 => {
        const u = u0 + ((u1 - u0) * j) / m
        const t = v0 + ((v1 - v0) * i) / n
        const y = t * h * drop(u)
        const x = (u - 0.5) * w
        return [x, -y, depth(x, y / h) + z]
      }),
    )
    b.sheet(rows, { surface: 'linen', tint })
  }
  b.group({ at: o.at }, () => {
    b.use({ sway })
    b.flutter(
      (p) => Math.max(0, Math.min(1, -p[1] / h)) ** 1.2,
      () => {
        sheet(0, 1, 0, 1, 0, field)
        const e = 0.055 / w
        for (const z of [-0.004, 0.004]) {
          sheet(0, e * 1.4, 0, 1, z, trim)
          sheet(1 - e * 1.4, 1, 0, 1, z, trim)
          sheet(0, 1, 0.93, 1, z, trim)
        }
        const parts = o.emblem ? emblems[o.emblem]?.() : undefined
        if (!parts) return
        const s = w * 0.33
        const y = -h * 0.42
        for (const side of [1, -1])
          b.bend(
            (p) => [p[0], p[1], p[2] + depth(p[0], -p[1] / h)],
            () => {
              for (const q of parts)
                b.extrude(
                  q.line.map(([x, k]): V2 => [x * s, k * s]),
                  0.003,
                  {
                    at: [0, y, side * 0.0045],
                    holes: q.holes?.map((a) => a.map(([x, k]): V2 => [x * s, k * s])),
                    surface: 'silk',
                    tint: trim,
                    bevel: 0,
                  },
                )
            },
          )
      },
    )
  })
}

const pairs: [string, string][] = [
  ['#8f3b2e', '#e8d9b4'],
  ['#2f5470', '#e2c56a'],
  ['#4b5f35', '#e8d9b4'],
  ['#5a3f63', '#d9b45a'],
  ['#c9a04a', '#5a2f2a'],
  ['#33363c', '#c9d2d8'],
]
const palette = (b: Builder, color?: string): [string, string] => {
  const p = b.rng.pick(pairs)
  return color ? [color, p[1]] : p
}

defineProp({
  name: 'banner',
  about: 'A tall cloth hanging from a crossbar on a pole, or from a wall bracket at the origin.',
  tags: ['cloth', 'civic', 'military'],
  variants: ['standing', 'wall'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const [field, trim] = palette(b, color)
    const emblem = b.rng.pick(Object.keys(emblems))
    const end = b.rng.pick(['tail', 'points', 'flat'] as const)
    b.use({ surface: 'wood', bevel: 0.005 })
    const wall = variant === 'wall'
    const y = wall ? -0.02 : 2.95
    const z = wall ? 0.22 : 0.055
    if (wall) {
      b.box([0.1, 0.22, 0.02], { at: [0, 0, 0.01], surface: 'iron' })
      b.tube(
        [
          [0, 0.03, 0.01],
          [0, 0.03, 0.25],
        ],
        0.012,
        { surface: 'iron', sides: 7 },
      )
      b.tube(
        [
          [0, -0.08, 0.01],
          [0, 0.02, 0.2],
        ],
        0.008,
        { surface: 'iron', sides: 6 },
      )
    } else {
      b.piece('stone', () => b.stone([0.42, 0.26, 0.42], { at: [0, 0.08, 0], surface: 'stone', rounded: 0.3 }), { anchored: true })
      b.piece('wood', () =>
        b.tube(
          [
            [0, 0.05, 0],
            [0, 3.15, 0],
          ],
          (t) => 0.032 - t * 0.008,
          { sides: 10 },
        ),
      )
      b.lathe(
        spline2(
          [
            [0.018, 3.14],
            [0.03, 3.17],
            [0.014, 3.2],
            [0.034, 3.24],
            [0.028, 3.3],
            [0.002, 3.42],
          ],
          14,
        ),
        { surface: 'gold', segments: 12 },
      )
      binding(b, 0.028, 2.9, 2.98, 0.006)
    }
    b.piece('wood', () => {
      b.tube(
        [
          [-0.48, y, z],
          [0.48, y, z],
        ],
        0.017,
        { sides: 9 },
      )
      for (const s of [-1, 1]) b.ball(0.028, { at: [s * 0.49, y, z], surface: 'gold' })
      for (let i = 0; i < 6; i++)
        b.ring(0.021, 0.0042, {
          at: [(i / 5 - 0.5) * 0.74, y - 0.004, z],
          turn: [0, 0, Math.PI / 2],
          surface: 'gold',
          segments: 12,
          sides: 5,
        })
    })
    b.piece('cloth', () =>
      heraldry(b, { at: [0, y - 0.026, z], width: 0.82, height: wall ? 1.7 : 2.0, field, trim, emblem, end, sway: wall ? 0.12 : 0.24 }),
    )
  },
})

defineProp({
  name: 'flag',
  about: 'A flag flying from a tall mast.',
  tags: ['cloth', 'civic', 'military'],
  variants: ['square', 'pennant'],
  collide: 'cylinder',
  build(b, { variant, color }) {
    const [field, trim] = palette(b, color)
    const h = 5.2
    b.piece(
      'stone',
      () =>
        b.lathe(
          [
            [0.3, 0],
            [0.3, 0.16],
            [0.2, 0.26],
          ],
          { surface: 'stone', segments: 8, bevel: 0.016 },
        ),
      { anchored: true },
    )
    b.piece('wood', () =>
      b.tube(
        [
          [0, 0.2, 0],
          [0, h, 0],
        ],
        (t) => 0.052 - t * 0.022,
        { surface: 'wood', sides: 12 },
      ),
    )
    b.lathe(
      spline2(
        [
          [0.028, h - 0.01],
          [0.045, h + 0.02],
          [0.02, h + 0.05],
          [0.055, h + 0.1],
          [0.03, h + 0.16],
          [0.002, h + 0.22],
        ],
        14,
      ),
      { surface: 'gold', segments: 14 },
    )
    const [w, tall] = variant === 'pennant' ? [1.9, 0.75] : [1.45, 0.95]
    const n = b.level === 0 ? 18 : 7
    const phase = b.rng.range(0, 6)
    const at = (u: number, v: number, z: number): V3 => {
      const k = variant === 'pennant' ? 1 - u * 0.92 : 1
      const wave = 0.13 * Math.sin(u * 7.5 + phase) * u ** 0.6
      return [0.045 + u * w * 0.97, h - 0.12 - tall / 2 + (0.5 - v) * tall * k - u * u * 0.12, wave + z]
    }
    b.use({ surface: 'linen', sway: 0.3 })
    b.flutter(
      (p) => Math.max(0, Math.min(1, p[0] / w)),
      () => {
        const bands =
          variant === 'pennant'
            ? [
                [0, 0.5, field],
                [0.5, 1, trim],
              ]
            : [
                [0, 0.28, field],
                [0.28, 0.72, trim],
                [0.72, 1, field],
              ]
        b.piece('cloth', () => {
          for (const [v0, v1, tint] of bands as [number, number, string][])
            b.sheet(
              Array.from({ length: 5 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => at(j / n, v0 + ((v1 - v0) * i) / 4, 0))),
              { tint },
            )
        })
      },
    )
    b.rope(
      [
        [0.04, h - 0.1, 0.02],
        [0.055, 1.1, 0.03],
      ],
      0.0055,
    )
    b.box([0.02, 0.09, 0.02], { at: [0.05, 1.1, 0.03], surface: 'iron' })
  },
})

defineProp({
  name: 'bunting',
  about: 'A line of small flags, `length` meters long, strung between two points at the origin’s height.',
  tags: ['cloth', 'festival', 'street'],
  variants: ['triangles', 'squares', 'swallowtail'],
  collide: 'none',
  build(b, { variant, length }) {
    const l = length ?? 5
    const line = hang([-l / 2, 0, 0], [l / 2, 0, 0], l * 0.075, b.level === 0 ? 24 : 10)
    b.rope(line, 0.0065)
    const colors = b.rng.shuffle([...dyes]).slice(0, 4)
    const n = Math.round(l / 0.3)
    b.use({ surface: 'linen', sway: 0.16, wear: 0 })
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const x = (t - 0.5) * l
      const y = -l * 0.075 * 4 * t * (1 - t)
      const w = 0.19
      const h = 0.27
      const rows = Array.from({ length: 4 }, (_, r) =>
        Array.from({ length: 5 }, (_, c): V3 => {
          const [v, u] = [r / 3, c / 4 - 0.5]
          const k = variant === 'triangles' ? 1 - v * 0.97 : 1
          const up = variant === 'swallowtail' ? v * (0.5 - Math.abs(u)) * 0.24 : 0
          return [x + u * w * k, y - 0.004 - v * h + up + (x > 0 ? 1 : -1) * 0, 0.02 * Math.sin(u * 8 + i) * v]
        }),
      )
      b.sheet(rows, { tint: colors[i % 4] })
    }
  },
})

defineProp({
  name: 'laundry',
  about: 'A washing line between two poles.',
  tags: ['cloth', 'home', 'street'],
  collide: 'none',
  build(b, { length }) {
    const l = length ?? 3.6
    for (const s of [-1, 1]) {
      b.piece(
        'wood',
        () =>
          b.tube(
            [
              [s * l * 0.5, -0.1, 0],
              [s * l * 0.51, 2.05, 0],
            ],
            (t) => 0.042 - t * 0.012,
            { surface: 'wood-weathered', sides: 9 },
          ),
        { anchored: true },
      )
      b.piece('wood', () => b.box([0.06, 0.05, 0.62], { at: [s * l * 0.51, 1.94, 0], surface: 'wood-weathered' }))
    }
    b.use({ surface: 'linen', sway: 0.22, wear: 0 })
    for (const z of [-0.24, 0.24]) {
      const line = hang([-l * 0.51, 1.965, z], [l * 0.51, 1.965, z], 0.1, 16)
      b.rope(line, 0.0055, { sway: 0 })
      let x = -l * 0.42 + (z > 0 ? 0 : 0.2)
      while (x < l * 0.34) {
        const w = b.rng.range(0.36, 0.78)
        const h = b.rng.range(0.5, 0.95)
        const y = 1.955 - 0.1 * (1 - ((x + w / 2) / (l * 0.51)) ** 2)
        const kind = b.rng.int(0, 2)
        const tint = b.rng.pick(['#f1ece0', '#e6ddc8', '#c9d3d6', ...dyes.slice(0, 5)])
        const s = b.rng.range(0, 6)
        const from = x
        if (kind === 0 && w > 0.5) {
          // A shirt: wide at the sleeves.
          const shirt = Array.from({ length: 8 }, (_, r) =>
            Array.from({ length: 9 }, (_, c): V3 => {
              const [v, u] = [r / 7, c / 8 - 0.5]
              const k = v < 0.32 ? 1 : 0.6
              return [
                from + w / 2 + u * w * k,
                y - v * h * 0.85 - (v < 0.32 ? Math.abs(u) * 0.28 * h : 0) * (1 - v),
                z + 0.025 * Math.sin(u * 9 + s) * v,
              ]
            }),
          )
          b.piece('cloth', () => b.sheet(shirt, { tint }))
        } else
          b.piece('cloth', () =>
            b.sheet(
              Array.from({ length: 8 }, (_, r) =>
                Array.from(
                  { length: 9 },
                  (_, c): V3 => [from + (c / 8) * w, y - (r / 7) * h, z + 0.03 * Math.sin((c / 8) * 11 + s) * (r / 7)],
                ),
              ),
              { tint },
            ),
          )
        for (const u of [0.08, 0.92]) b.box([0.012, 0.05, 0.02], { at: [x + w * u, y + 0.002, z], surface: 'wood', sway: 0, bevel: 0.002 })
        x += w + b.rng.range(0.06, 0.2)
      }
    }
  },
})
