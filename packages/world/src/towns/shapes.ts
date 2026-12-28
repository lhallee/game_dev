import { hypot } from '@gf/core'
import type { Spot, Square } from './types.ts'

/** `Math.hypot` also guards against overflow, and costs several times as much for it. */
export const gap = (dx: number, dz: number) => Math.sqrt(dx * dx + dz * dz)

/** How far the nearest of some points is. Infinity if there are none. */
export function nearest(points: readonly { x: number; z: number }[], x: number, z: number): number {
  let d = Infinity
  for (let i = 0; i < points.length; i++) d = Math.min(d, gap(points[i].x - x, points[i].z - z))
  return d
}

/** A rectangle that may be turned: its middle, half its sides, and the sine and cosine of its yaw. */
export interface Rect extends Spot {
  hw: number
  hd: number
  sin: number
  cos: number
}

/** `box` is least x and z, then greatest, around (x, z) before turning. */
export function rectOf(x: number, z: number, yaw: number, box: readonly [number, number, number, number], margin = 0): Rect {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
  const [cx, cz] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
  return {
    x: x + cx * cos + cz * sin,
    z: z - cx * sin + cz * cos,
    hw: (box[2] - box[0]) / 2 + margin,
    hd: (box[3] - box[1]) / 2 + margin,
    sin,
    cos,
  }
}
export const rect = (x: number, z: number, yaw: number, width: number, depth: number): Rect => ({
  x,
  z,
  hw: width / 2,
  hd: depth / 2,
  sin: Math.sin(yaw),
  cos: Math.cos(yaw),
})

/** From a point's own axes to the world's. */
export const turned = (x: number, z: number, yaw: number, lx: number, lz: number): Spot => {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
  return { x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos }
}

/** The height of a square's paving. */
export const heightOfSquare = (s: Square, x: number, z: number) => s.y + s.tilt.x * (x - s.x) + s.tilt.z * (z - s.z)

/** Meters from a rectangle's edge, negative inside. `round` rounds its corners. */
export function outside(r: Rect, x: number, z: number, round = 0): number {
  const [dx, dz] = [x - r.x, z - r.z]
  const qx = Math.abs(dx * r.cos - dz * r.sin) - r.hw + round
  const qz = Math.abs(dx * r.sin + dz * r.cos) - r.hd + round
  return gap(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - round
}

/** The nearest point of a rectangle to `p`. */
export function nearestIn(r: Rect, p: Spot): Spot {
  const [dx, dz] = [p.x - r.x, p.z - r.z]
  const lx = Math.min(r.hw, Math.max(-r.hw, dx * r.cos - dz * r.sin))
  const lz = Math.min(r.hd, Math.max(-r.hd, dx * r.sin + dz * r.cos))
  return { x: r.x + lx * r.cos + lz * r.sin, z: r.z - lx * r.sin + lz * r.cos }
}

/** Do two rectangles come within `gap` meters of each other? */
export function touching(a: Rect, b: Rect, gap = 0): boolean {
  const [dx, dz] = [b.x - a.x, b.z - a.z]
  // Turn of one against the other. Sides of either are the only directions that can separate them.
  const c = Math.abs(a.cos * b.cos + a.sin * b.sin)
  const s = Math.abs(a.sin * b.cos - a.cos * b.sin)
  return (
    Math.abs(dx * a.cos - dz * a.sin) < a.hw + b.hw * c + b.hd * s + gap &&
    Math.abs(dx * a.sin + dz * a.cos) < a.hd + b.hw * s + b.hd * c + gap &&
    Math.abs(dx * b.cos - dz * b.sin) < b.hw + a.hw * c + a.hd * s + gap &&
    Math.abs(dx * b.sin + dz * b.cos) < b.hd + a.hw * s + a.hd * c + gap
  )
}

export function corners(r: Rect): Spot[] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([i, j]) => ({ x: r.x + i * r.hw * r.cos + j * r.hd * r.sin, z: r.z - i * r.hw * r.sin + j * r.hd * r.cos }))
}

/** How far along a segment its nearest point to (x, z) is, 0 to 1. */
export function along(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const [ex, ez] = [bx - ax, bz - az]
  const t = ((x - ax) * ex + (z - az) * ez) / Math.max(1e-9, ex * ex + ez * ez)
  return t < 0 ? 0 : t > 1 ? 1 : t
}
export function fromSegment(a: Spot, b: Spot, x: number, z: number): number {
  const t = along(a.x, a.z, b.x, b.z, x, z)
  return gap(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z)
}

/** Meters between a segment and a rectangle, 0 where they cross. */
export function segmentToRect(a: Spot, b: Spot, r: Rect): number {
  const local = (p: Spot) => {
    const [dx, dz] = [p.x - r.x, p.z - r.z]
    return [dx * r.cos - dz * r.sin, dx * r.sin + dz * r.cos]
  }
  const [ax, az] = local(a)
  const [bx, bz] = local(b)
  let [t0, t1] = [0, 1]
  for (const [p, d, h] of [
    [ax, bx - ax, r.hw],
    [az, bz - az, r.hd],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > h) t0 = 2
      continue
    }
    const [u, v] = [(-h - p) / d, (h - p) / d]
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  if (t0 <= t1) return 0
  let least = Math.min(outside(r, a.x, a.z), outside(r, b.x, b.z))
  for (const c of corners(r)) least = Math.min(least, fromSegment(a, b, c.x, c.z))
  return least
}

/** Where two segments cross, as a share of the first one's length, or null. */
export function crossing(a: Spot, b: Spot, c: Spot, d: Spot): number | null {
  const [rx, rz, sx, sz] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z]
  const k = rx * sz - rz * sx
  if (Math.abs(k) < 1e-9) return null
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / k
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / k
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null
}

/** A line of points with distances along it. */
export class Line<T extends Spot = Spot> {
  readonly points: readonly T[]
  readonly closed: boolean
  /** Meters from the start to each point. A closed line has one more, for the way back. */
  readonly at: number[] = [0]
  constructor(points: readonly T[], closed = false) {
    this.points = points
    this.closed = closed
    for (let i = 1; i < points.length + (closed ? 1 : 0); i++) {
      const [a, b] = [points[i - 1], points[i % points.length]]
      this.at.push(this.at[i - 1] + hypot(b.x - a.x, b.z - a.z))
    }
  }
  get length() {
    return this.at[this.at.length - 1]
  }
  get segments() {
    return this.at.length - 1
  }
  end(i: number): T {
    return this.points[i % this.points.length]
  }
  /** The segment that holds a distance, and how far along it that is, 0 to 1. */
  locate(s: number): [number, number] {
    const l = this.length
    const d = this.closed ? ((s % l) + l) % l : Math.min(l, Math.max(0, s))
    let [lo, hi] = [0, this.segments - 1]
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (this.at[mid] <= d) lo = mid
      else hi = mid - 1
    }
    return [lo, Math.min(1, (d - this.at[lo]) / Math.max(1e-6, this.at[lo + 1] - this.at[lo]))]
  }
  /** Position, and direction of travel averaged over `span` meters so that corners turn smoothly. */
  pose(s: number, span = 4): { x: number; z: number; tx: number; tz: number } {
    const p = this.point(s)
    const [a, b] = [this.point(s - span / 2), this.point(s + span / 2)]
    const l = hypot(b.x - a.x, b.z - a.z) || 1
    return { ...p, tx: (b.x - a.x) / l, tz: (b.z - a.z) / l }
  }
  point(s: number): Spot {
    const [i, t] = this.locate(s)
    const [a, b] = [this.end(i), this.end(i + 1)]
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
  }
  /** The nearest place on the line: how far away, and how far along. */
  nearest(x: number, z: number): { d: number; s: number } {
    const best = { d: Infinity, s: 0 }
    for (let i = 0; i < this.segments; i++) {
      const [a, b] = [this.end(i), this.end(i + 1)]
      const t = along(a.x, a.z, b.x, b.z, x, z)
      const d = gap(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z)
      if (d < best.d) {
        best.d = d
        best.s = this.at[i] + t * (this.at[i + 1] - this.at[i])
      }
    }
    return best
  }
  /** How close it comes to a rectangle. Zero if it crosses. */
  under(r: Rect): number {
    let d = Infinity
    for (let i = 0; i < this.segments; i++) d = Math.min(d, segmentToRect(this.end(i), this.end(i + 1), r))
    return d
  }
  /** Points no more than `step` meters apart. */
  dense(step: number): Spot[] {
    const out: Spot[] = []
    for (let i = 0; i < this.segments; i++) {
      const [a, b] = [this.end(i), this.end(i + 1)]
      const n = Math.max(1, Math.ceil((this.at[i + 1] - this.at[i]) / step))
      for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n })
    }
    if (!this.closed) out.push({ x: this.end(this.segments).x, z: this.end(this.segments).z })
    return out
  }
}

export interface Road {
  points: readonly Spot[]
  width: number
}

/** Maps cut roads into pieces, often in the middle of a town. Put those together that carry on into each other. */
export function joined(roads: readonly Road[], snap = 15): Road[] {
  const left = roads.filter((r) => r.points.length > 1)
  const out: Road[] = []
  for (let road = left.shift(); road; road = left.shift()) {
    for (const forward of [true, false]) {
      // Always add to the end, and turn it around for the other one.
      let points: Spot[] = forward ? [...road.points].reverse() : [...road.points]
      let width: number = road.width
      for (;;) {
        const tip = points[points.length - 1]
        const from = points.findLast((p) => gap(p.x - tip.x, p.z - tip.z) > 4) ?? points[0]
        let next: { piece: Road; points: readonly Spot[] } | null = null
        // Up to a right angle still counts as the same road, but the straightest wins.
        let straight = 0.1
        for (const piece of left)
          for (const run of [piece.points, [...piece.points].reverse()]) {
            if (gap(run[0].x - tip.x, run[0].z - tip.z) > snap) continue
            const to = run.find((p) => gap(p.x - run[0].x, p.z - run[0].z) > 4) ?? run[run.length - 1]
            const [ax, az, bx, bz] = [tip.x - from.x, tip.z - from.z, to.x - run[0].x, to.z - run[0].z]
            const c = (ax * bx + az * bz) / (gap(ax, az) * gap(bx, bz) || 1)
            if (c <= straight) continue
            straight = c
            next = { piece, points: run }
          }
        if (!next) break
        left.splice(left.indexOf(next.piece), 1)
        points = [...points, ...next.points.slice(1)]
        width = Math.max(width, next.piece.width)
      }
      road = { points, width }
    }
    out.push(road)
  }
  return out
}

/** Finds things near a place without looking at everything. */
export class Bins<T> {
  private readonly cell: number
  private readonly bins = new Map<number, { item: T; box: number[] }[]>()
  constructor(cell = 24) {
    this.cell = cell
  }
  add(item: T, minX: number, minZ: number, maxX: number, maxZ: number) {
    const entry = { item, box: [minX, minZ, maxX, maxZ] }
    this.each(minX, minZ, maxX, maxZ, (key) => {
      const list = this.bins.get(key)
      if (list) list.push(entry)
      else this.bins.set(key, [entry])
    })
  }
  addRect(item: T, r: Rect) {
    const w = Math.abs(r.hw * r.cos) + Math.abs(r.hd * r.sin)
    const d = Math.abs(r.hw * r.sin) + Math.abs(r.hd * r.cos)
    this.add(item, r.x - w, r.z - d, r.x + w, r.z + d)
  }
  /** Is there anything here for which `test` is true? The same thing may be asked about more than once. */
  some(x: number, z: number, reach: number, test: (item: T) => boolean): boolean {
    let found = false
    this.each(x - reach, z - reach, x + reach, z + reach, (key) => {
      if (found) return
      for (const { item, box } of this.bins.get(key) ?? [])
        if (box[0] <= x + reach && box[2] >= x - reach && box[1] <= z + reach && box[3] >= z - reach && test(item)) {
          found = true
          return
        }
    })
    return found
  }
  near(x: number, z: number, reach: number): Set<T> {
    const out = new Set<T>()
    this.some(x, z, reach, (item) => {
      out.add(item)
      return false
    })
    return out
  }
  private each(minX: number, minZ: number, maxX: number, maxZ: number, fn: (key: number) => void) {
    const c = this.cell
    for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++)
      for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++) fn(i * 73856093 + j * 19349663)
  }
}
