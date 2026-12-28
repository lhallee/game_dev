import { clamp, hash01, hypot, lerp, smoothstep } from '@gf/core'
import type { Vector3 } from 'three'
import { mixRgb, type PatternName, rgb, scaleRgb } from '../model/mesh.ts'
import type { CoatDef } from './define.ts'
import type { Coat, Rgb } from './sculpt.ts'

/** Smooth value noise, 0..1. Creatures are painted per vertex, so this runs once per vertex while building. */
export function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  const f = (t: number) => t * t * (3 - 2 * t)
  const u = f(x - xi)
  const v = f(y - yi)
  const w = f(z - zi)
  const at = (i: number, j: number, k: number) => hash01(xi + i, yi + j, zi + k)
  return lerp(
    lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v),
    lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v),
    w,
  )
}

/** Distance to the nearest scattered point, and to the wall between the two nearest. */
function cells(x: number, y: number, z: number): [near: number, wall: number, id: number] {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const zi = Math.floor(z)
  let a = 9
  let b = 9
  let id = 0
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const cx = xi + i
        const cy = yi + j
        const cz = zi + k
        const d = hypot(cx + hash01(cx, cy, cz, 1) - x, cy + hash01(cx, cy, cz, 2) - y, cz + hash01(cx, cy, cz, 3) - z)
        if (d < a) {
          b = a
          a = d
          id = hash01(cx, cy, cz, 4)
        } else if (d < b) b = d
      }
  return [a, b - a, id]
}

const LOOK: Record<CoatDef['surface'], { pattern: PatternName; rough: number }> = {
  fur: { pattern: 'fur', rough: 0.88 },
  scale: { pattern: 'scale', rough: 0.42 },
  skin: { pattern: 'skin', rough: 0.55 },
  leather: { pattern: 'leather', rough: 0.72 },
  bone: { pattern: 'bone', rough: 0.6 },
  stone: { pattern: 'plain', rough: 0.95 },
  shell: { pattern: 'plain', rough: 0.3 },
  plain: { pattern: 'plain', rough: 0.8 },
}

/**
 * Paint for a body: darker along the back, lighter underneath, with points
 * and markings. `unit` is the size of the creature, and `points` says how much
 * a spot belongs to the lower legs or muzzle, and `high` how much to the back.
 */
export function coatOf(c: CoatDef, unit: number, points: (p: Vector3) => number = () => 0, high: (p: Vector3) => number = () => 1): Coat {
  const base = rgb(c.color)
  const back = rgb(c.back)
  const belly = rgb(c.belly)
  const tips = rgb(c.points)
  const look = LOOK[c.surface]
  const m = c.marks
  const ink = m ? rgb(m.color) : base
  const mark = (p: Vector3): number => {
    if (!m) return 0
    const s = (m.size || 1) * unit
    switch (m.kind) {
      case 'spots': {
        const k = 1 / (0.11 * s)
        const [d, , id] = cells(p.x * k, p.y * k, p.z * k)
        return smoothstep(0.42 * m.amount + 0.06, 0.26 * m.amount, d) * (id < 0.85 ? 1 : 0)
      }
      case 'stripes': {
        const k = 1 / (0.12 * s)
        const w = Math.sin(p.z * k * 3 + (noise3(p.x * k * 0.7, p.y * k * 0.9, p.z * k * 0.5) - 0.5) * 5 + p.y * k * 0.4)
        return smoothstep(1 - m.amount * 1.1, 1.12 - m.amount, w)
      }
      case 'patches': {
        const k = 1 / (0.34 * s)
        return smoothstep(
          1 - m.amount - 0.05,
          1 - m.amount + 0.05,
          noise3(p.x * k + 9, p.y * k, p.z * k) * 0.75 + noise3(p.x * k * 2.3, p.y * k * 2.3, p.z * k * 2.3 + 5) * 0.25,
        )
      }
      case 'cracks': {
        const k = 1 / (0.24 * s)
        const [, wall] = cells(p.x * k, p.y * k, p.z * k)
        return smoothstep(0.16 * m.amount + 0.02, 0.02, wall)
      }
    }
  }
  return {
    pattern: look.pattern,
    roughness: clamp(look.rough * (c.rough || 1), 0.05, 1),
    thin: c.surface === 'fur' ? 0.08 : c.surface === 'skin' ? 0.12 : 0,
    glow: m && m.glow > 0 ? (p) => mark(p) * m.glow : undefined,
    color(p, n) {
      const k = 3.2 / unit
      const rag = (noise3(p.x * k * 2, p.y * k * 2, p.z * k * 2) - 0.5) * 0.7
      let o: Rgb = mixRgb(base, back, smoothstep(0.15, 0.85, n.y + rag * 0.7) * high(p))
      o = mixRgb(o, belly, smoothstep(-0.12, -0.75, n.y + rag * 0.5))
      o = mixRgb(o, tips, clamp(points(p) + rag * 0.25 * points(p), 0, 1))
      const a = mark(p)
      if (a > 0) o = mixRgb(o, ink, a)
      // Nothing alive is one flat color.
      return scaleRgb(o, 0.92 + 0.16 * noise3(p.x * k, p.y * k, p.z * k)) as Rgb
    },
  }
}
