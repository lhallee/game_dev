import { DEG, TAU } from '@gf/core'
import type { Vector3 } from 'three'
import type { Area } from '../types.ts'

/** Shapes for attacks and danger zones. */
export const area = {
  circle: (radius: number): Area => ({ kind: 'circle', radius }),
  ring: (inner: number, outer: number): Area => ({ kind: 'ring', inner, outer }),
  /** `angle` is the full width in degrees. */
  cone: (radius: number, angle: number, inner = 0): Area => ({ kind: 'cone', radius, angle, inner }),
  line: (length: number, width: number): Area => ({ kind: 'line', length, width }),
  star: (length: number, width: number, arms = 4): Area => ({ kind: 'star', length, width, arms }),
  except: (radius: number, safe: readonly { x: number; z: number; radius: number }[]): Area => ({ kind: 'except', radius, safe }),
}

/** Farthest distance from the area's position that it can touch. */
export function reachOf(a: Area): number {
  switch (a.kind) {
    case 'circle':
    case 'cone':
    case 'except':
      return a.radius
    case 'ring':
      return a.outer
    case 'line':
    case 'star':
      return Math.hypot(a.length, a.width / 2)
  }
}

/**
 * Distance from a point to the edge of an area, in meters: negative inside,
 * positive outside. Hit tests, bots, and the shader that draws the warning all
 * use this same formula.
 */
export function areaDistance(a: Area, at: { x: number; z: number }, yaw: number, x: number, z: number): number {
  // Turn into the area's own space: `f` meters ahead and `s` meters to its left.
  const dx = x - at.x
  const dz = z - at.z
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const f = -dx * sin - dz * cos
  const s = -dx * cos + dz * sin
  switch (a.kind) {
    case 'circle':
      return Math.hypot(f, s) - a.radius
    case 'ring': {
      const d = Math.hypot(f, s)
      return Math.max(d - a.outer, a.inner - d)
    }
    case 'cone': {
      const d = Math.hypot(f, s)
      const edge = d - a.radius
      if (a.angle >= 359) return Math.max(edge, a.inner - d)
      const half = (a.angle / 2) * DEG
      const off = Math.abs(Math.atan2(s, f))
      // Distance to the straight side, measured to the tip when the point is behind it.
      const past = off - half
      const side = Math.abs(past) > Math.PI / 2 ? Math.sign(past) * d : Math.sin(past) * d
      return Math.max(edge, side, a.inner - d)
    }
    case 'line':
      return box(f - a.length / 2, s, a.length / 2, a.width / 2)
    case 'star': {
      // Fold every arm onto one.
      const d = Math.hypot(f, s)
      const step = TAU / a.arms
      const ang = Math.atan2(s, f)
      const folded = ang - Math.round(ang / step) * step
      return box(Math.cos(folded) * d - a.length / 2, Math.sin(folded) * d, a.length / 2, a.width / 2)
    }
    case 'except': {
      let safe = Number.POSITIVE_INFINITY
      for (const c of a.safe) {
        // Offsets are given as x to the right and z backward, like the world at yaw 0.
        safe = Math.min(safe, Math.hypot(f + c.z, s + c.x) - c.radius)
      }
      return Math.max(Math.hypot(f, s) - a.radius, -safe)
    }
  }
}

const box = (x: number, y: number, hx: number, hy: number) => {
  const dx = Math.abs(x) - hx
  const dy = Math.abs(y) - hy
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0)
}

/** Is a body standing inside? Someone whose middle is outside the drawn edge is safe. */
export const inArea = (a: Area, at: { x: number; z: number }, yaw: number, x: number, z: number, radius = 0) =>
  areaDistance(a, at, yaw, x, z) < radius * 0.3

/**
 * The quickest way out of an area. Writes a horizontal unit direction and
 * returns the distance to safety, or 0 when already outside.
 */
export function wayOut(a: Area, at: { x: number; z: number }, yaw: number, x: number, z: number, out: Vector3): number {
  const d = areaDistance(a, at, yaw, x, z)
  out.set(0, 0, 0)
  if (d >= 0) return 0
  const e = 0.05
  const gx = areaDistance(a, at, yaw, x + e, z) - areaDistance(a, at, yaw, x - e, z)
  const gz = areaDistance(a, at, yaw, x, z + e) - areaDistance(a, at, yaw, x, z - e)
  const len = Math.hypot(gx, gz)
  // Dead center has no best way out, so any will do.
  if (len < 1e-6) out.set(1, 0, 0)
  else out.set(gx / len, 0, gz / len)
  return -d
}

/** The area `live` seconds after landing, for ones that grow. */
export function grown(a: Area, by: number): Area {
  if (by === 0) return a
  switch (a.kind) {
    case 'circle':
      return { ...a, radius: a.radius + by }
    case 'ring':
      return { ...a, inner: a.inner + by, outer: a.outer + by }
    case 'cone':
      return { ...a, radius: a.radius + by, inner: a.inner + by }
    case 'line':
    case 'star':
      return { ...a, length: a.length + by }
    case 'except':
      return a
  }
}
