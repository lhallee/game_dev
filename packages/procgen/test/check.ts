import type { Model } from '../src/geo/model.ts'
import { triangleCount } from '../src/geo/model.ts'

/** A number that changes when any vertex does. */
export function fingerprint(m: Model): number {
  let h = 2166136261
  const p = m.geometry.getAttribute('position').array
  for (let i = 0; i < p.length; i++) h = Math.imul(h ^ Math.round(p[i] * 1e4), 16777619)
  return (h ^ (m.geometry.index?.count ?? 0)) >>> 0
}

export interface ModelFacts {
  triangles: number[]
  /** Vertices that aren't numbers. */
  broken: number
  min: number[]
  max: number[]
  /** Share of the surface whose texture is far too large or small. */
  stretched: number
  /** Share of the surface that faces away from its own normals. */
  flipped: number
}

/** Measure a model the way a careful artist would look it over. */
export function inspect(m: Model): ModelFacts {
  const g = m.geometry
  const [p, n, t] = ['position', 'normal', 'uv'].map((k) => g.getAttribute(k).array as Float32Array)
  const index = g.index?.array ?? []
  const min = [1e9, 1e9, 1e9]
  const max = [-1e9, -1e9, -1e9]
  let broken = 0
  for (let i = 0; i < p.length; i++) {
    if (!Number.isFinite(p[i]) || !Number.isFinite(n[i])) broken++
    min[i % 3] = Math.min(min[i % 3], p[i])
    max[i % 3] = Math.max(max[i % 3], p[i])
  }
  for (let i = 0; i < t.length; i++) if (!Number.isFinite(t[i])) broken++
  let total = 0
  let stretched = 0
  let flipped = 0
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    const e = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k])
    const f = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k])
    const x = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]
    const area = Math.hypot(...x) / 2
    if (area < 1e-9) continue
    const flat = Math.abs((t[b * 2] - t[a * 2]) * (t[c * 2 + 1] - t[a * 2 + 1]) - (t[c * 2] - t[a * 2]) * (t[b * 2 + 1] - t[a * 2 + 1])) / 2
    total += area
    // Texture coordinates are in meters, so both areas should match.
    const density = Math.sqrt(flat / area)
    if (density < 0.4 || density > 2.5) stretched += area
    if (x[0] * n[a * 3] + x[1] * n[a * 3 + 1] + x[2] * n[a * 3 + 2] < 0) flipped += area
  }
  return {
    triangles: [triangleCount(g), ...m.lods.map((l) => triangleCount(l.geometry))],
    broken,
    min,
    max,
    stretched: stretched / total,
    flipped: flipped / total,
  }
}

/** How many separate groups the pieces form when everything on the ground counts as one. */
export function loosePieces(m: Model): number {
  const plan = m.plan
  if (!plan) return 0
  const links = plan.pieces.map((): number[] => [])
  for (const b of plan.bonds) {
    links[b.a].push(b.b)
    links[b.b].push(b.a)
  }
  const held = new Set<number>()
  const queue = plan.pieces.flatMap((p, i) => (p.anchored ? [i] : []))
  while (queue.length) {
    const i = queue.pop() as number
    if (held.has(i)) continue
    held.add(i)
    queue.push(...links[i])
  }
  return plan.pieces.length - held.size
}
