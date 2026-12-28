import { hypot } from '@gf/core'
import { CatmullRomCurve3, ShapeUtils, Vector2, Vector3 } from 'three'

/** Points and small vector math used by the builder. Meters. */
export type V2 = readonly [number, number]
export type V3 = readonly [number, number, number]

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
export const mix3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
// `Math.hypot` guards against overflow that can't happen here, and takes many times longer.
export const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z)
export const len3 = (a: V3) => length3(a[0], a[1], a[2])
export const unit = (a: V3): V3 => {
  const l = len3(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const dist = (a: V3, b: V3) => length3(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// --- flat outlines, counterclockwise ---

export const rect = (w: number, h: number): V2[] => [
  [-w / 2, -h / 2],
  [w / 2, -h / 2],
  [w / 2, h / 2],
  [-w / 2, h / 2],
]

/** A regular polygon or circle. `turn` rotates the first corner away from +X. */
export const ngon = (r: number, n: number, turn = 0, squash = 1): V2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 + turn
    return [Math.cos(a) * r, Math.sin(a) * r * squash]
  })

/** A rectangle with quarter-circle corners. */
export function roundRect(w: number, h: number, r: number, n = 3): V2[] {
  const k = Math.min(r, w / 2, h / 2)
  const out: V2[] = []
  for (let c = 0; c < 4; c++) {
    const cx = (c === 0 || c === 3 ? 1 : -1) * (w / 2 - k)
    const cy = (c < 2 ? 1 : -1) * (h / 2 - k)
    for (let i = 0; i <= n; i++) {
      const a = ((c + i / n) * Math.PI) / 2
      out.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k])
    }
  }
  return out
}

/**
 * The outline of an arch standing on y = 0: straight sides up to `spring`, then
 * the curve. `point` 0 is a round arch and 1 a sharp gothic one.
 */
export function arch(w: number, h: number, n = 8, point = 0): V2[] {
  const r = w / 2
  const rise = r * (1 + point * 0.75)
  const spring = Math.max(0, h - rise)
  const out: V2[] = [
    [-r, 0],
    [r, 0],
  ]
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const a = t * Math.PI
    const x = Math.cos(a) * r
    const round = Math.sin(a) * rise
    // A pointed arch is two circles that meet in the middle.
    const sharp = Math.sqrt(Math.max(0, 1 - (Math.abs(x) / r) ** (2 - point * 0.75))) * rise
    out.push([x, spring + round * (1 - point) + sharp * point])
  }
  if (spring < 1e-4) out.splice(0, 2)
  return out
}

export const signedArea = (p: readonly V2[]) => {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const [q, r] = [p[i], p[(i + 1) % p.length]]
    a += q[0] * r[1] - r[0] * q[1]
  }
  return a / 2
}
export const ccw = (p: V2[]): V2[] => (signedArea(p) < 0 ? [...p].reverse() : p)

/** Move every edge of a closed outline inward. Negative grows it. */
export function inset(p: readonly V2[], d: number): V2[] {
  const n = p.length
  return p.map((c, i) => {
    const a = p[(i + n - 1) % n]
    const b = p[(i + 1) % n]
    const e0 = dir2(a, c)
    const e1 = dir2(c, b)
    // Inward normals of a counterclockwise outline point left of each edge.
    const nx = -e0[1] - e1[1]
    const ny = e0[0] + e1[0]
    const l2 = nx * nx + ny * ny
    // Sharp spikes would shoot far away, so limit how far a corner may travel.
    const k = l2 < 1e-6 ? 0 : Math.min(2 / l2, 2.4) * d
    return [c[0] + nx * k, c[1] + ny * k]
  })
}
const dir2 = (a: V2, b: V2): V2 => {
  const l = hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
}

export interface Line {
  points: V2[]
  /** 1 on the new bevel corners, 0 elsewhere. */
  wear: number[]
}

/** Replace sharp corners with small bevels. Smooth curves pass through untouched. */
export function chamfer(p: readonly V2[], size: number, closed: boolean, angle = 32): Line {
  const n = p.length
  const points: V2[] = []
  const wear: number[] = []
  const limit = Math.cos((angle * Math.PI) / 180)
  for (let i = 0; i < n; i++) {
    const c = p[i]
    if (size <= 0 || (!closed && (i === 0 || i === n - 1))) {
      points.push(c)
      wear.push(0)
      continue
    }
    const a = p[(i + n - 1) % n]
    const b = p[(i + 1) % n]
    const e0 = dir2(a, c)
    const e1 = dir2(c, b)
    if (e0[0] * e1[0] + e0[1] * e1[1] > limit) {
      points.push(c)
      wear.push(0)
      continue
    }
    const l0 = hypot(c[0] - a[0], c[1] - a[1])
    const l1 = hypot(b[0] - c[0], b[1] - c[1])
    const [k0, k1] = [Math.min(size, l0 * 0.45), Math.min(size, l1 * 0.45)]
    points.push([c[0] - e0[0] * k0, c[1] - e0[1] * k0], [c[0] + e1[0] * k1, c[1] + e1[1] * k1])
    wear.push(1, 1)
  }
  return { points, wear }
}

// --- curves ---

/** A smooth curve through points, resampled to `n` even segments. */
export function spline(points: readonly V3[], n: number, closed = false): V3[] {
  if (points.length === 2 && !closed) return Array.from({ length: n + 1 }, (_, i) => mix3(points[0], points[1], i / n))
  const c = new CatmullRomCurve3(
    points.map((p) => new Vector3(...p)),
    closed,
    'centripetal',
  )
  const out = c.getSpacedPoints(n).map((p): V3 => [p.x, p.y, p.z])
  if (closed) out.pop()
  return out
}

/** The same in 2D, for profiles and outlines. */
export const spline2 = (points: readonly V2[], n: number, closed = false): V2[] =>
  spline(
    points.map((p) => [p[0], p[1], 0]),
    n,
    closed,
  ).map((p) => [p[0], p[1]])

/** A hanging rope or cable between two points. */
export function hang(a: V3, b: V3, sag: number, n = 10): V3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const p = mix3(a, b, t)
    return [p[0], p[1] - sag * 4 * t * (1 - t), p[2]]
  })
}

export const triangulate = (p: readonly V2[], holes: readonly V2[][] = []): number[][] =>
  ShapeUtils.triangulateShape(
    p.map((q) => new Vector2(q[0], q[1])),
    holes.map((h) => h.map((q) => new Vector2(q[0], q[1]))),
  )
