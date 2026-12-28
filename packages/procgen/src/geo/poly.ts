import type { Rng } from '@gf/core'
import { hypot } from '@gf/core'
import { add, cross3, dot3, mix3, mul, sub, unit, type V3 } from './shapes.ts'

/** A solid with flat faces. Loops are counterclockwise seen from outside. */
export interface Poly {
  verts: V3[]
  faces: number[][]
}

/** Eight corners of a box, bottom then top, each counterclockwise from (-x, +z). */
export const boxFaces: number[][] = [
  [1, 2, 6, 5], // +x
  [3, 0, 4, 7], // -x
  [4, 5, 6, 7], // +y
  [3, 2, 1, 0], // -y
  [0, 1, 5, 4], // +z
  [2, 3, 7, 6], // -z
]

export function boxPoly(w: number, h: number, d: number, at: V3 = [0, 0, 0]): Poly {
  const [x, y, z] = [w / 2, h / 2, d / 2]
  const c: V3[] = [
    [-x, -y, z],
    [x, -y, z],
    [x, -y, -z],
    [-x, -y, -z],
    [-x, y, z],
    [x, y, z],
    [x, y, -z],
    [-x, y, -z],
  ]
  return { verts: c.map((p) => add(p, at)), faces: boxFaces }
}

/** Cut away everything on the far side of a plane. Works on convex solids. */
export function cut(p: Poly, normal: V3, d: number): Poly {
  const n = unit(normal)
  const eps = 1e-5
  const side = p.verts.map((v) => dot3(v, n) - d)
  if (!side.some((s) => s > eps)) return p
  if (!side.some((s) => s < -eps)) return { verts: [], faces: [] }
  const verts: V3[] = []
  const kept = new Map<number, number>()
  const split = new Map<string, number>()
  const keep = (i: number) => {
    let k = kept.get(i)
    if (k === undefined) {
      k = verts.push(p.verts[i]) - 1
      kept.set(i, k)
    }
    return k
  }
  const between = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`
    let k = split.get(key)
    if (k === undefined) {
      k = verts.push(mix3(p.verts[a], p.verts[b], side[a] / (side[a] - side[b]))) - 1
      split.set(key, k)
    }
    return k
  }
  const faces: number[][] = []
  const rim = new Map<number, number>()
  for (const f of p.faces) {
    const loop: number[] = []
    let leave = -1
    let enter = -1
    for (let i = 0; i < f.length; i++) {
      const a = f[i]
      const b = f[(i + 1) % f.length]
      const inA = side[a] <= eps
      const inB = side[b] <= eps
      if (inA) loop.push(keep(a))
      if (inA && !inB) {
        leave = side[a] >= -eps ? keep(a) : between(a, b)
        if (loop[loop.length - 1] !== leave) loop.push(leave)
      } else if (!inA && inB) {
        enter = side[b] >= -eps ? keep(b) : between(a, b)
        if (side[b] < -eps) loop.push(enter)
      }
    }
    const clean = loop.filter((v, i) => v !== loop[(i + 1) % loop.length])
    if (clean.length >= 3) faces.push(clean)
    // The new face runs the other way along every cut edge.
    if (leave >= 0 && enter >= 0 && leave !== enter) rim.set(enter, leave)
  }
  const start = rim.keys().next().value
  if (start !== undefined) {
    const cap = [start]
    let at = rim.get(start)
    while (at !== undefined && at !== start && cap.length <= rim.size) {
      cap.push(at)
      at = rim.get(at)
    }
    if (cap.length >= 3) faces.push(cap)
  }
  return { verts, faces }
}

/**
 * Triangles for a convex face, as places in its loop. Picks the least stretched
 * ones, so a corner in the middle of a straight edge never gets a flat triangle.
 */
export function faceTriangles(verts: readonly V3[], face: readonly number[]): number[] {
  const n = face.length
  const cost = new Float64Array(n * n)
  const via = new Uint8Array(n * n)
  const stretched = (i: number, j: number, k: number) => {
    const [a, b, c] = [verts[face[i]], verts[face[j]], verts[face[k]]]
    const [u, v, w] = [sub(b, a), sub(c, b), sub(a, c)]
    const area = cross3(u, v)
    return (dot3(u, u) + dot3(v, v) + dot3(w, w)) / (Math.sqrt(dot3(area, area)) + 1e-9)
  }
  for (let span = 2; span < n; span++)
    for (let i = 0; i + span < n; i++) {
      const j = i + span
      let best = Number.POSITIVE_INFINITY
      for (let k = i + 1; k < j; k++) {
        const total = cost[i * n + k] + cost[k * n + j] + stretched(i, k, j)
        if (total >= best) continue
        best = total
        via[i * n + j] = k
      }
      cost[i * n + j] = best
    }
  const out: number[] = []
  const split = (i: number, j: number) => {
    if (j - i < 2) return
    const k = via[i * n + j]
    out.push(i, k, j)
    split(i, k)
    split(k, j)
  }
  split(0, n - 1)
  return out
}

/** Merge corners that nearly touch, so bevels have room. */
export function tidy(p: Poly, min: number): Poly {
  const map: number[] = []
  const verts: V3[] = []
  for (const v of p.verts) {
    let k = verts.findIndex((w) => hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) < min)
    if (k < 0) k = verts.push(v) - 1
    map.push(k)
  }
  const faces = p.faces
    .map((f) => f.map((i) => map[i]).filter((v, i, all) => v !== all[(i + 1) % all.length]))
    .filter((f) => new Set(f).size >= 3)
  return { verts, faces }
}

/**
 * A rough block or boulder: a box with its corners and edges knocked off by
 * random cuts. `rounded` 0 leaves a squared block, 1 a lumpy boulder.
 */
export function rockPoly(rng: Rng, size: V3, o: { cuts?: number; rounded?: number } = {}): Poly {
  const { cuts = 12, rounded = 0.6 } = o
  let p = boxPoly(2, 2, 2)
  // Corners of the unit cube are 1.73 from the middle and faces are 1, so this range shaves corners first.
  const depth = (n: V3) => {
    const corner = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2])
    return corner + (1.02 - corner) * (rounded * 0.75 + rng.float() * 0.3)
  }
  for (let i = 0; i < cuts; i++) {
    // Spread the cuts evenly with a golden-angle spiral, then shake them.
    const y = 1 - ((i + 0.5) / cuts) * 2
    const a = i * 2.39996 + rng.float() * 0.9
    const r = Math.sqrt(1 - y * y)
    const n = unit([Math.cos(a) * r + rng.range(-0.25, 0.25), y + rng.range(-0.25, 0.25), Math.sin(a) * r + rng.range(-0.25, 0.25)])
    const next = cut(p, n, depth(n))
    if (next.faces.length >= 4) p = next
  }
  const half: V3 = [size[0] / 2, size[1] / 2, size[2] / 2]
  return { verts: p.verts.map((v): V3 => [v[0] * half[0], v[1] * half[1], v[2] * half[2]]), faces: p.faces }
}

export function faceNormal(p: Poly, f: number[]): V3 {
  // Newell's method, so slightly bent faces still get a sensible normal.
  let [x, y, z] = [0, 0, 0]
  for (let i = 0; i < f.length; i++) {
    const a = p.verts[f[i]]
    const b = p.verts[f[(i + 1) % f.length]]
    x += (a[1] - b[1]) * (a[2] + b[2])
    y += (a[2] - b[2]) * (a[0] + b[0])
    z += (a[0] - b[0]) * (a[1] + b[1])
  }
  return unit([x, y, z])
}

export function polyCenter(p: Poly): V3 {
  let c: V3 = [0, 0, 0]
  for (const v of p.verts) c = add(c, v)
  return mul(c, 1 / Math.max(1, p.verts.length))
}

export function polyVolume(p: Poly): number {
  const o = p.verts[0]
  let v = 0
  for (const f of p.faces)
    for (let i = 1; i < f.length - 1; i++) v += dot3(sub(p.verts[f[0]], o), cross3(sub(p.verts[f[i]], o), sub(p.verts[f[i + 1]], o))) / 6
  return Math.abs(v)
}
