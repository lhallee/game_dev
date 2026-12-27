import type { Builder, PartOptions } from '../geo/builder.ts'
import { dist, hang, ngon, rect, roundRect, spline, type V2, type V3 } from '../geo/shapes.ts'

// Pieces that several props share. Each faces +Z and stands on Y = 0 unless noted.

export const FIRE = '#ff9a4a'
/** Dyes that sit well together and with wood and stone. */
export const dyes = ['#8f3b2e', '#2f5470', '#6d7a3a', '#b98a35', '#5a3f63', '#3e6b5c', '#a65a35', '#7c7468'] as const

export interface BoardsOptions extends PartOptions {
  /** Size of the whole panel. Boards stand upright unless `flat`. */
  width: number
  height: number
  thick?: number
  count: number
  gap?: number
  /** Boards run across instead of up. */
  across?: boolean
  /** Uneven ends, in meters. */
  ragged?: number
  /** Chance that a board is gone or broken off, 0..1. */
  broken?: number
  /** Cut the top of each board: takes the board's center from -0.5 to 0.5 and returns its share of the height. */
  shape?: (x: number) => number
}

/** Boards side by side: the front of a crate, a door, a table top. Centered in X, from Y = 0 up. */
export function boards(b: Builder, o: BoardsOptions) {
  const { width, height, count, thick = 0.022, gap = 0.004, ragged = 0, broken = 0, across = false, shape, at, turn, ...look } = o
  b.group({ at, turn }, () => {
    const total = across ? height : width
    const long = across ? width : height
    // Boards vary in width but fill the panel exactly.
    const sizes = Array.from({ length: count }, () => b.rng.range(0.85, 1.15))
    const sum = sizes.reduce((s, v) => s + v, 0)
    let run = -total / 2
    for (let i = 0; i < count; i++) {
      const w = (sizes[i] / sum) * total
      const mid = run + w / 2
      run += w
      const lost = b.rng.float()
      const stub = b.rng.range(0.25, 0.7)
      const tilt = b.rng.range(-1, 1) * b.finish.loose * 1.2
      const push = b.rng.range(-1, 1) * thick * 0.12
      const end = b.rng.range(-ragged, ragged)
      if (lost < broken * 0.5) {
        b.rng.float()
        continue
      }
      const l = long * (shape?.(mid / total) ?? 1) * (lost < broken ? stub : 1) + end
      const size: V3 = across ? [l, w - gap, thick] : [w - gap, l, thick]
      const pos: V3 = across ? [(lost < broken ? -(long - l) / 2 : 0) + end * 0.3, height / 2 + mid, push] : [mid, l / 2, push]
      b.piece('wood', () => b.box(size, { at: pos, turn: [0, 0, tilt], ...look }))
    }
  })
}

/** Curved boards around a circle, as in barrels and buckets. `radius` takes a height from 0 to 1. */
export function staves(
  b: Builder,
  o: { count: number; height: number; thick: number; radius: (t: number) => number; rows?: number; broken?: number },
) {
  const { count, height, thick, radius, rows = 6, broken = 0 } = o
  const widest = Math.max(...Array.from({ length: rows + 1 }, (_, i) => radius(i / rows)))
  const n = b.level === 0 ? rows : 2
  for (let i = 0; i < count; i++) {
    const wide = 2 * Math.tan(Math.PI / count) * widest * 0.985
    const lift = b.rng.range(-0.004, 0.004) - (b.rng.float() < broken ? b.rng.range(0.1, 0.4) * height : 0)
    const path = Array.from(
      { length: n + 1 },
      (_, k): V3 => [radius(k / n) - thick / 2, (k / n) * (height + Math.min(0, lift)) + Math.max(0, lift), 0],
    )
    b.group({ turn: (i / count) * Math.PI * 2 }, () => {
      b.piece('wood', () => b.sweep(path, rect(wide, thick), { up: [1, 0, 0], size: (t) => [radius(t) / widest, 1], crease: 30 }))
    })
  }
}

/** A flat iron band around something round. Staves have corners, so it sits a little proud of `low` and `high`. */
export function hoop(b: Builder, low: number, high: number, y: number, tall: number, thick = 0.004) {
  low *= 1.021
  high *= 1.021
  b.lathe(
    [
      [low - thick, y],
      [low + thick, y],
      [high + thick, y + tall],
      [high - thick, y + tall],
    ],
    { caps: false, surface: 'iron', bevel: 0.001, segments: 28 },
  )
}

/** A disc of boards. */
export function lid(b: Builder, radius: number, y: number, thick = 0.02, count = 5) {
  for (let i = 0; i < count; i++) {
    const x0 = -radius + (i / count) * radius * 2
    const x1 = -radius + ((i + 1) / count) * radius * 2 - 0.003
    const edge = (x: number): number => Math.sqrt(Math.max(0, radius * radius - x * x))
    const steps = b.level === 0 ? 5 : 2
    const top: V2[] = []
    const bottom: V2[] = []
    for (let k = 0; k <= steps; k++) {
      const x = x0 + ((x1 - x0) * k) / steps
      top.unshift([x, edge(x)])
      bottom.push([x, -edge(x)])
    }
    const line = [...bottom, ...top].filter((p, k, all) => dist([...p, 0], [...all[(k + 1) % all.length], 0]) > 1e-4)
    if (line.length >= 3) b.piece('wood', () => b.extrude(line, thick, { at: [0, y, 0], turn: [-Math.PI / 2, 0, 0], crease: 35 }))
  }
}

/** Burning logs' remains: a heap of glowing lumps, with the anchors a fire needs. */
export function embers(b: Builder, radius: number, at: V3, power = 3) {
  // A bed that glows between the lumps, so the heap has no holes.
  b.lathe(
    [
      [radius * 1.02, at[1] - radius * 0.12],
      [radius * 0.8, at[1] + radius * 0.06],
      [radius * 0.4, at[1] + radius * 0.16],
      [0, at[1] + radius * 0.19],
    ],
    { at: [at[0], 0, at[2]], segments: 14, caps: false, surface: 'basalt', tint: '#ff5a1c', glow: 0.75 },
  )
  const n = 26
  for (let i = 0; i < n; i++) {
    const a = i * 2.4
    const out = Math.sqrt((i + 0.4) / n)
    const s = radius * b.rng.range(0.2, 0.34)
    const heap = (1 - out * out) * radius * 0.24
    b.stone([s * 1.15, s * 0.75, s], {
      at: [at[0] + Math.cos(a) * out * radius * 0.92, at[1] + heap + b.rng.range(-0.004, 0.012), at[2] + Math.sin(a) * out * radius * 0.92],
      turn: [b.rng.range(-0.5, 0.5), a, b.rng.range(-0.5, 0.5)],
      surface: 'basalt',
      cuts: 8,
      rounded: 0.65,
      bevel: 0,
      // Hottest in the middle, gray at the rim.
      glow: b.rng.range(0, 0.35) + (1 - out) * 0.5,
      tint: b.rng.pick(['#ff7a2a', '#ff6a1f', '#c9552a', '#8a8078']),
    })
  }
  fire(b, [at[0], at[1] + radius * 0.3, at[2]], radius * 2.4, power)
}

export function fire(b: Builder, at: V3, size: number, power: number, color = FIRE) {
  b.anchor('flame', at, { power: size })
  b.anchor('light', [at[0], at[1] + size * 0.5, at[2]], { color, power })
  b.anchor('smoke', [at[0], at[1] + size, at[2]], { power: size })
}

/** A spoked wheel standing upright, facing +Z, centered on `at`. */
export function wheel(b: Builder, radius: number, o: { at?: V3; turn?: number | V3; spokes?: number; broken?: number } = {}) {
  const spokes = o.spokes ?? 10
  b.group({ at: o.at, turn: o.turn }, () => {
    b.piece('wood', () => {
      b.group({ turn: [Math.PI / 2, 0, 0] }, () => {
        const h = radius * 0.17
        b.lathe(
          [
            [h * 0.62, -h * 1.5],
            [h * 0.8, -h * 1.2],
            [h, -h * 0.5],
            [h, h * 0.5],
            [h * 0.8, h * 1.2],
            [h * 0.62, h * 1.5],
          ],
          { segments: 14, ends: 'end-grain' },
        )
        for (const y of [-1.15, 0.95]) hoop(b, h * 0.86, h * 0.86, h * y, h * 0.2)
      })
    })
    const rimAt = radius * 0.93
    for (let i = 0; i < spokes; i++) {
      const gone = b.rng.float() < (o.broken ?? 0)
      const a = (i / spokes) * Math.PI * 2
      const from: V3 = [Math.cos(a) * radius * 0.14, Math.sin(a) * radius * 0.14, 0]
      const to: V3 = [Math.cos(a) * rimAt, Math.sin(a) * rimAt, 0]
      if (gone) {
        b.rng.float()
        continue
      }
      b.piece('wood', () => b.beam(from, to, radius * 0.075, radius * 0.06, { top: [0.72, 0.8], front: [0, 0, 1] }))
    }
    const parts = Math.round(spokes / 2)
    for (let i = 0; i < parts; i++) {
      const [a0, a1] = [(i / parts) * Math.PI * 2 + 0.012, ((i + 1) / parts) * Math.PI * 2 - 0.012]
      const n = b.level === 0 ? 6 : 3
      const path = Array.from({ length: n + 1 }, (_, k): V3 => {
        const a = a0 + ((a1 - a0) * k) / n
        return [Math.cos(a) * rimAt, Math.sin(a) * rimAt, 0]
      })
      b.piece('wood', () => b.sweep(path, rect(radius * 0.1, radius * 0.13), { up: [0, 0, 1] }))
    }
    const r = radius * 0.995
    b.use({ surface: 'iron' }, () =>
      b.sweep(
        ngon(r, b.segments(32)).map(([x, y]): V3 => [x, y, 0]),
        rect(radius * 0.016, radius * 0.105),
        { loop: true, up: [0, 0, 1], bevel: 0.002 },
      ),
    )
  })
}

/** A soft stuffed shape: pillow, mattress, saddle bag. `at` is the bottom center. */
export function cushion(b: Builder, size: V3, o: PartOptions & { round?: number; sag?: number } = {}) {
  const [w, h, d] = size
  const n = b.level === 0 ? 7 : 4
  const corner = o.round ?? Math.min(w, d) * 0.24
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const k = (1 - Math.abs(t * 2 - 1) ** 3.2) ** 0.42
    const shrink = 0.62 + 0.38 * k
    return [...roundRect(w * shrink, d * shrink, corner, 4)].map(([x, z]): V3 => {
      const mid = 1 - Math.max(Math.abs(x / w), Math.abs(z / d)) * 2
      return [x, t * h * (1 + mid * 0.1) - (o.sag ?? 0) * mid * (t > 0.5 ? 1 : 0), -z]
    })
  })
  b.loft(rows, { crease: 60, ...o })
}

/** A pot, jar, or cup from its outline, hollow at the top. */
export function vessel(b: Builder, outline: V2[], o: PartOptions & { wall?: number; deep?: number; segments?: number } = {}) {
  const wall = o.wall ?? 0.012
  const top = outline[outline.length - 1]
  const inner: V2[] = []
  const floor = o.deep ?? 0.5
  for (let i = outline.length - 1; i >= 0; i--) {
    const [r, y] = outline[i]
    if (y < top[1] * (1 - floor)) break
    if (i < outline.length - 1 || top[0] - wall > 0) inner.push([Math.max(0.004, r - wall), i === outline.length - 1 ? y : y])
  }
  const last = inner[inner.length - 1] ?? [top[0] - wall, top[1]]
  b.lathe([...outline, ...inner, [0, last[1]]], { crease: 60, bevel: 0.002, ...o })
}

/** Rope wound around a post or handle. */
export function binding(b: Builder, radius: number, from: number, to: number, thick = 0.007, o: PartOptions = {}) {
  const turns = Math.max(2, Math.round((to - from) / (thick * 1.9)))
  const n = turns * 8
  const path = Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = (i / 8) * Math.PI * 2
    return [Math.cos(a) * (radius + thick * 0.6), from + ((to - from) * i) / n, Math.sin(a) * (radius + thick * 0.6)]
  })
  b.use({ surface: 'rope', wear: 0, ...(o.surface ? { surface: o.surface } : {}), ...(o.tint ? { tint: o.tint } : {}) }, () =>
    b.tube(path, thick, { sides: 5, at: o.at, turn: o.turn }),
  )
}

/** A strap or line sagging between two points. */
export const sagLine = (b: Builder, from: V3, to: V3, sag: number, thick = 0.012) =>
  b.rope(hang(from, to, sag, b.level === 0 ? 10 : 5), thick)

/** A curved stick that looks grown, not milled. */
export function branch(
  b: Builder,
  from: V3,
  to: V3,
  radius: number,
  o: { bow?: number; surface?: string; taper?: number; tint?: string } = {},
) {
  const l = dist(from, to)
  const bow = (o.bow ?? 0.05) * l
  const [s, t] = [b.rng.range(-bow, bow), b.rng.range(-bow, bow)]
  const path = spline(
    [
      from,
      [from[0] * 0.65 + to[0] * 0.35 + s, from[1] * 0.65 + to[1] * 0.35 + t * 0.5, from[2] * 0.65 + to[2] * 0.35 + t],
      [from[0] * 0.3 + to[0] * 0.7 - s * 0.6, from[1] * 0.3 + to[1] * 0.7, from[2] * 0.3 + to[2] * 0.7 - t * 0.6],
      to,
    ],
    b.level === 0 ? 7 : 3,
  )
  const end = o.taper ?? 0.7
  b.log(path, (k) => radius * (1 - k * (1 - end)), { surface: o.surface ?? 'bark-oak', tint: o.tint, bevel: 0.004 })
}
