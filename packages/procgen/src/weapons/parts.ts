import type { Builder, PartOptions } from '../geo/builder.ts'
import { mix3, ngon, rect, spline, type V2, type V3 } from '../geo/shapes.ts'

// Weapons point up: the hand is at the origin, the blade runs along +Y, and its edge faces -Z.

export interface BladeOptions extends PartOptions {
  /** Where the blade starts and ends along Y. */
  from: number
  to: number
  /** Half width at `t` from 0 at the guard to 1 at the tip: one number, or [toward the edge, toward the back]. */
  width: (t: number) => number | V2
  /** Half thickness in the middle. */
  thick: (t: number) => number
  /** Sweeps the blade toward the back. Meters. */
  bend?: (t: number) => number
  /** Only the front is sharp; the back is a flat spine. */
  single?: boolean
  /** A groove down the middle: its share of the width, its depth as a share of the thickness, and where it ends. */
  fuller?: { wide: number; deep: number; until: number; from?: number }
  rows?: number
  /** Extra places along the blade that need a row, for notches and steps. */
  stops?: number[]
}

export function blade(b: Builder, o: BladeOptions) {
  const { from, to, width, thick, bend = () => 0, single, fuller, rows = 22, stops = [], ...look } = o
  const n = b.level === 0 ? rows : b.level === 1 ? Math.ceil(rows / 2) : Math.ceil(rows / 4)
  const ts = [...new Set([...Array.from({ length: n + 1 }, (_, i) => 1 - (1 - i / n) ** 1.25), ...stops])].sort((p, q) => p - q)
  const ring = (t: number): V3[] => {
    const w = width(t)
    const [f, k] = typeof w === 'number' ? [w, w] : w
    const T = Math.max(thick(t), 0.0002)
    const y = from + (to - from) * t
    const c = bend(t)
    const open = fuller ? Math.min(1, Math.max(0, (fuller.until - t) * 14)) * Math.min(1, Math.max(0, (t - (fuller.from ?? -1)) * 14)) : 0
    const q = fuller ? fuller.wide * (0.35 + 0.65 * open) : 0.05
    const d = T * (1 - (fuller?.deep ?? 0) * open)
    const side: V2[] = single
      ? [
          [0, -f],
          [T * 0.78, -f * 0.32],
          [T, (k - f) * 0.5 - (f + k) * 0.5 * q + k * 0.24],
          [d, (k - f) * 0.5 - (f + k) * 0.25 * q + k * 0.24],
          [d, (k - f) * 0.5 + (f + k) * 0.25 * q + k * 0.24],
          [T, (k - f) * 0.5 + (f + k) * 0.5 * q + k * 0.24],
          [T * 0.92, k * 0.95],
          [T * 0.5, k],
        ]
      : [
          [0, -f],
          [T * 0.6, -f * 0.6],
          [T, -f * q],
          [d, -f * q * 0.55],
          [d, k * q * 0.55],
          [T, k * q],
          [T * 0.6, k * 0.6],
          [0, k],
        ]
    const back = [...side].reverse().slice(0, single ? undefined : -1)
    const other = (single ? back : back.slice(1)).filter((_, i, all) => (single ? i < all.length - 1 : true))
    return [...side, ...other.map(([x, z]): V2 => [-x, z])].map(([x, z]) => [x, y, z + c])
  }
  const count = ring(0).length
  const wear = Array.from({ length: count }, (_, i) => (i === 0 || (!single && i === 7) ? 1 : 0.15))
  b.loft(ts.map(ring), { crease: 16, wearU: wear, bevel: 0, surface: 'steel', ...look })
}

export interface HeadOptions extends PartOptions {
  /** How far the edge stands out from the shaft. */
  reach: number
  /** Height at the shaft and at the edge. */
  neck: number
  top: number
  bottom: number
  /** Half thickness at the shaft. */
  thick: number
  /** How far the middle of the edge bulges past its corners. */
  bulge: number
  /** 1 is a straight flare; larger stays narrow and then opens. */
  flare?: number
}

/** A wedge that widens from a shaft toward a curved edge at -Z. Centered on Y = 0. */
export function axeHead(b: Builder, o: HeadOptions) {
  const { reach, neck, top, bottom, thick, bulge, flare = 1.8, ...look } = o
  const n = b.level === 0 ? 9 : 4
  const m = b.level === 0 ? 12 : 5
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n
    const hi = neck + (top - neck) * s ** flare
    const lo = -neck - (bottom - neck) * s ** flare
    const T = Math.max(0.0004, s > 0.82 ? thick * 0.3 * (1 - (s - 0.82) / 0.18) : thick * (0.3 + 0.7 * (1 - s / 0.82) ** 1.4))
    const at = (v: number, side: number): V3 => {
      const y = lo + (hi - lo) * v
      const out = s * reach + bulge * s * s * (1 - (v * 2 - 1) ** 2) - bulge * 0.2 * s
      return [side * T * (0.75 + 0.25 * Math.sin(v * Math.PI)), y, -out]
    }
    return [...Array.from({ length: m + 1 }, (_, j) => at(j / m, 1)), ...Array.from({ length: m + 1 }, (_, j) => at(1 - j / m, -1))]
  })
  b.loft(rows, { crease: 24, surface: 'steel', bevel: 0, wearV: rows.map((_, i) => (i === n ? 1 : 0.1)), ...look })
}

/** A cut stone in a metal collar, facing `out`. */
export function gem(b: Builder, at: V3, r: number, out: V3, tint: string, glow = 0.3, metal = 'gold') {
  const pitch = Math.acos(Math.max(-1, Math.min(1, out[1])))
  const yaw = Math.atan2(out[0], out[2])
  b.group({ at, turn: [pitch, yaw, 0] }, () => {
    b.lathe(
      [
        [r * 1.25, -r * 0.35],
        [r * 1.3, r * 0.12],
        [r * 1.02, r * 0.3],
      ],
      { surface: metal, segments: 16, bevel: r * 0.08, caps: false },
    )
    b.lathe(
      [
        [r * 1.04, 0],
        [r * 0.98, r * 0.3],
        [r * 0.62, r * 0.66],
        [0, r * 0.72],
      ],
      { surface: 'crystal', tint, glow, segments: 8, crease: 12, caps: false, bevel: 0, wear: 0 },
    )
  })
}

export type Wrap = 'leather' | 'wire' | 'cord' | 'bare'

/** A handle with an oval section, wrapped so it reads as something to hold. */
export function grip(
  b: Builder,
  from: number,
  to: number,
  r: number,
  o: { wrap: Wrap; tint: string; metal: string; swell?: number; wood?: string /** For poles, which are not flattened. */; round?: boolean },
) {
  const long = to - from
  const swell = o.swell ?? 0.1
  const radius = (t: number) => r * (1 + swell * Math.sin(t * Math.PI))
  const wrapping = o.wrap === 'wire' ? o.metal : o.wrap === 'cord' ? 'rope' : 'leather'
  b.group({ scale: o.round ? 1 : [0.84, 1, 1.14] }, () => {
    const n = 8
    b.lathe(
      Array.from(
        { length: n + 1 },
        (_, i): V2 => [radius(i / n) * (o.wrap === 'bare' || b.level ? 1 : o.round ? 0.985 : 0.94), from + (i / n) * long],
      ),
      {
        surface: o.wrap !== 'bare' && b.level ? wrapping : (o.wood ?? 'wood-dark'),
        tint: o.wrap === 'leather' && b.level ? o.tint : '#ffffff',
        segments: 14,
        crease: 60,
        bevel: 0,
      },
    )
    if (o.wrap === 'bare') return
    // The strands are too fine to see from a distance.
    if (b.level) return void b.rng.float()
    const thick = o.wrap === 'wire' ? 0.0016 : o.wrap === 'leather' ? 0.0052 : 0.0034
    const turns = Math.max(3, Math.round(long / (thick * (o.wrap === 'leather' ? 2.2 : 2.3))))
    const steps = turns * 9
    const spiral = (dir: number) =>
      Array.from({ length: steps + 1 }, (_, i): V3 => {
        const t = i / steps
        const a = dir * t * turns * Math.PI * 2
        return [Math.cos(a) * radius(t), from + t * long, Math.sin(a) * radius(t)]
      })
    b.use({
      surface: wrapping,
      tint: o.wrap === 'wire' ? '#ffffff' : o.tint,
      wear: 0.4,
    })
    if (o.wrap === 'leather') b.sweep(spiral(1), rect(thick * 0.55, thick * 2.05), { up: [0, 1, 0], bevel: 0.0008, crease: 70 })
    else b.tube(spiral(1), thick, { sides: 5 })
  })
  for (const y of [from, to])
    b.lathe(
      [
        [r * 1.02, y - 0.004],
        [r * 1.16, y - 0.002],
        [r * 1.16, y + 0.002],
        [r * 1.02, y + 0.004],
      ],
      { surface: o.metal, segments: 16, bevel: 0.0008, scale: o.round ? 1 : [0.9, 1, 1.16] },
    )
}

export type Pommel = 'wheel' | 'ball' | 'pear' | 'lobed' | 'ring' | 'cap' | 'spike'

export function pommel(b: Builder, kind: Pommel, y: number, r: number, metal: string, jewel?: string) {
  b.use({ surface: metal, bevel: r * 0.09 }, () => {
    if (kind === 'wheel') {
      b.group({ at: [0, y - r * 0.8, 0], turn: [0, 0, Math.PI / 2] }, () =>
        b.lathe(
          [
            [r * 0.62, -r * 0.5],
            [r, -r * 0.24],
            [r, r * 0.24],
            [r * 0.62, r * 0.5],
          ],
          { segments: 22 },
        ),
      )
      if (jewel) for (const s of [-1, 1]) gem(b, [s * r * 0.48, y - r * 0.8, 0], r * 0.36, [s, 0, 0], jewel, 0.15, metal)
    } else if (kind === 'ball') {
      b.lathe(
        [
          [r * 0.5, y],
          [r * 0.62, y - r * 0.18],
        ].reverse() as [number, number][],
        { segments: 14 },
      )
      b.ball(r * 0.86, { at: [0, y - r * 0.9, 0] })
      b.ball(r * 0.22, { at: [0, y - r * 1.8, 0] })
    } else if (kind === 'pear') {
      b.lathe(
        [
          [0.001, y - r * 2.1],
          [r * 0.4, y - r * 2.02],
          [r * 0.78, y - r * 1.45],
          [r * 0.7, y - r * 0.8],
          [r * 0.42, y],
        ],
        { segments: 8, crease: 22, caps: false },
      )
    } else if (kind === 'lobed') {
      b.box([r * 0.95, r * 0.5, r * 2.3], { at: [0, y - r * 0.25, 0] })
      for (const [z, k] of [
        [-0.75, 0.62],
        [0, 0.86],
        [0.75, 0.62],
      ])
        b.ball(r * k, { at: [0, y - r * 0.62, z * r], scale: [0.68, 0.95, 1] })
    } else if (kind === 'ring') {
      b.ring(r * 0.85, r * 0.24, { at: [0, y - r * 0.95, 0], turn: [0, 0, Math.PI / 2] })
    } else if (kind === 'cap') {
      b.lathe(
        [
          [r * 0.62, y - r * 0.85],
          [r * 0.8, y - r * 0.6],
          [r * 0.78, y],
        ],
        { segments: 16, scale: [0.82, 1, 1.15] },
      )
    } else {
      b.lathe(
        [
          [0.001, y - r * 3],
          [r * 0.38, y - r * 1.1],
          [r * 0.8, y - r * 0.7],
          [r * 0.45, y],
        ],
        { segments: 6, crease: 20, caps: false },
      )
    }
  })
}

export type Guard = 'cross' | 'curved' | 'crescent' | 'disc' | 'wings' | 'swept' | 'short' | 'none'

/** `span` is the reach on each side. */
export function guard(b: Builder, kind: Guard, y: number, span: number, metal: string, o: { jewel?: string; tint?: string } = {}) {
  const tint = o.tint ?? '#ffffff'
  b.use({ surface: metal, tint, bevel: 0.002 }, () => {
    const block = () =>
      b.lathe(
        [
          [0.0145, y - 0.015],
          [0.021, y - 0.006],
          [0.021, y + 0.006],
          [0.014, y + 0.016],
        ],
        { segments: 12, scale: [0.85, 1, 1.45] },
      )
    if (kind === 'cross' || kind === 'curved' || kind === 'short') {
      const lift = kind === 'curved' ? span * 0.4 : 0
      const path = Array.from({ length: 13 }, (_, i): V3 => {
        const u = i / 6 - 1
        return [0, y + lift * Math.abs(u) ** 2.2, u * span]
      })
      b.sweep(path, rect(0.019, 0.017), {
        up: [0, 1, 0],
        size: (t) => 0.72 + 0.5 * Math.abs(t * 2 - 1) ** 5 + 0.32 * Math.exp(-(((t - 0.5) / 0.1) ** 2)),
      })
      for (const s of [-1, 1]) b.ball(kind === 'short' ? 0.0125 : 0.0145, { at: [0, y + lift, s * span], squash: 1 })
      block()
    } else if (kind === 'crescent') {
      const n = 13
      const outline: V2[] = [
        ...Array.from({ length: n }, (_, i): V2 => {
          const u = (i / (n - 1)) * 2 - 1
          return [u * span, 0.034 * u * u * (span / 0.09) - 0.011]
        }),
        ...Array.from({ length: n }, (_, i): V2 => {
          const u = 1 - (i / (n - 1)) * 2
          return [u * span * 0.97, 0.034 * u * u * (span / 0.09) - 0.011 + 0.026 * (1 - u * u) + 0.006]
        }),
      ]
      b.extrude(outline, 0.019, { at: [0, y, 0], turn: Math.PI / 2, bevel: 0.002 })
    } else if (kind === 'disc') {
      const petals = b.rng.pick([0, 4, 6])
      const line = Array.from({ length: 36 }, (_, i): V2 => {
        const a = (i / 36) * Math.PI * 2
        const r = span * (1 + (petals ? 0.075 * Math.cos(a * petals) : 0))
        return [Math.cos(a) * r, Math.sin(a) * r]
      })
      const cut = Array.from({ length: 4 }, (_, i) =>
        ngon(span * 0.17, 10).map(
          ([p, q]): V2 => [p + Math.cos(i * 1.571 + 0.785) * span * 0.62, q + Math.sin(i * 1.571 + 0.785) * span * 0.62],
        ),
      )
      b.extrude(line, 0.0065, { at: [0, y, 0], turn: [-Math.PI / 2, 0, 0], holes: cut })
      b.ring(span, 0.0042, { at: [0, y, 0], segments: 36, sides: 7 })
      block()
    } else if (kind === 'wings') {
      for (const s of [-1, 1])
        for (let i = 0; i < 4; i++) {
          const long = span * (1.15 - i * 0.2)
          const path = spline(
            [
              [0, y - 0.004, s * 0.01],
              [0, y + 0.004 - i * 0.012, s * long * 0.5],
              [0, y + span * (0.42 - i * 0.2), s * long],
            ],
            9,
          )
          b.sweep(
            path,
            [
              [0.0055, 0],
              [0, 0.013],
              [-0.0055, 0],
              [0, -0.013],
            ],
            { up: [0, 1, 0], size: (t) => Math.max(0.06, Math.sin(Math.min(1, t * 0.9 + 0.22) * Math.PI) ** 0.7), crease: 20, bevel: 0 },
          )
        }
      block()
    } else if (kind === 'swept') {
      b.tube(
        spline(
          [
            [0, y, span],
            [0, y - 0.012, span * 0.4],
            [0, y, 0],
            [0, y - 0.03, -span * 0.55],
            [0, y - 0.09, -span * 0.62],
            [0, y - 0.135, -0.012],
          ],
          26,
        ),
        (t) => 0.0055 - Math.abs(t - 0.4) * 0.003,
        { sides: 8 },
      )
      for (const s of [-1, 1]) {
        b.tube(
          spline(
            [
              [0, y, 0.03],
              [s * 0.034, y + 0.018, 0.008],
              [s * 0.04, y + 0.006, -0.03],
              [s * 0.022, y - 0.045, -span * 0.55],
            ],
            16,
          ),
          0.0038,
          { sides: 7 },
        )
        b.tube(
          spline(
            [
              [0, y + 0.03, 0.012],
              [s * 0.03, y + 0.034, 0],
              [s * 0.028, y + 0.022, -0.035],
              [0, y - 0.004, -span * 0.4],
            ],
            14,
          ),
          0.0034,
          { sides: 7 },
        )
      }
      b.ball(0.0105, { at: [0, y, span] })
      block()
    }
    if (o.jewel && kind !== 'none' && kind !== 'disc' && kind !== 'swept')
      for (const s of [-1, 1]) gem(b, [s * 0.0165, y, 0], 0.0082, [s, 0, 0], o.jewel, 0.25, metal)
  })
}

/** A pole along Y. `bow` curves it toward the back. */
export function shaft(
  b: Builder,
  from: number,
  to: number,
  r: number,
  o: { surface?: string; tint?: string; bow?: number; taper?: number } = {},
) {
  const n = b.level === 0 ? 10 : 4
  const path = Array.from({ length: n + 1 }, (_, i): V3 => {
    const t = i / n
    return [0, from + (to - from) * t, (o.bow ?? 0) * Math.sin(t * Math.PI)]
  })
  b.tube(path, (t) => r * (1 - (o.taper ?? 0.08) * t), { surface: o.surface ?? 'wood', tint: o.tint ?? '#ffffff', sides: 12, crease: 60 })
}

/** Metal bands around a pole. */
export function bands(b: Builder, ys: number[], r: number, metal: string, tall = 0.012) {
  for (const y of ys)
    b.lathe(
      [
        [r * 0.98, y - tall / 2],
        [r * 1.16, y - tall * 0.34],
        [r * 1.16, y + tall * 0.34],
        [r * 0.98, y + tall / 2],
      ],
      { surface: metal, segments: 14, bevel: 0.0008, caps: false },
    )
}

/** Loose strips or a tassel hanging from `at`. */
export function tassel(b: Builder, at: V3, long: number, tint: string, count = 9) {
  b.ball(long * 0.09, { at, surface: 'gold' })
  for (let i = 0; i < count; i++) {
    const a = i * 2.4
    const k = long * 0.1 * Math.sqrt(i / count)
    b.tube(
      [
        mix3(at, [at[0], at[1] - long * 0.12, at[2]], 1),
        [at[0] + Math.cos(a) * k, at[1] - long * 0.5, at[2] + Math.sin(a) * k],
        [at[0] + Math.cos(a) * k * 1.5, at[1] - long * b.rng.range(0.88, 1), at[2] + Math.sin(a) * k * 1.5],
      ],
      long * 0.016,
      { surface: 'silk', tint, sides: 4, sway: 0.06 },
    )
  }
}
