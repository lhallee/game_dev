import type { BufferGeometry } from 'three'
import { cross3, dot3, len3, mix3, sub, unit, type V2, type V3 } from '../geo/shapes.ts'

/** A flat region of a mesh. `u` runs to the right and `v` up, as seen from outside. */
export interface Face {
  /** The lower left corner of its bounds. */
  origin: V3
  u: V3
  v: V3
  n: V3
  width: number
  height: number
  area: number
  /** It fills its bounds, so trim can run along its edges. */
  square: boolean
  /** The breakable piece of the mesh under a point, or -1 where the face has a hole. */
  pieceAt: (x: number, y: number) => number
}

/** A point on a curved part of a mesh. */
export interface Spot {
  at: V3
  n: V3
  piece: number
}

interface Tri {
  a: V3
  b: V3
  c: V3
  n: V3
  area: number
  piece: number
}

/** Split a mesh into flat faces, plus the triangles that belong to no large face. */
export function flatFaces(geometry: BufferGeometry, minSize: number): { faces: Face[]; rest: Tri[] } {
  const pos = geometry.getAttribute('position')
  const owner = geometry.getAttribute('piece')
  const index = geometry.index
  const count = index ? index.count : pos.count
  const vert = (i: number): V3 => {
    const k = index ? index.getX(i) : i
    return [pos.getX(k), pos.getY(k), pos.getZ(k)]
  }
  // Triangles on the same plane go together; then each plane splits into connected islands.
  const planes = new Map<string, Tri[]>()
  const rest: Tri[] = []
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [vert(i), vert(i + 1), vert(i + 2)]
    const m = cross3(sub(b, a), sub(c, a))
    const l = len3(m)
    if (l < 1e-10) continue
    const n = unit(m)
    const t: Tri = { a, b, c, n, area: l / 2, piece: owner ? owner.getX(index ? index.getX(i) : i) : 0 }
    const d = dot3(n, a)
    const key = `${Math.round(n[0] * 60)},${Math.round(n[1] * 60)},${Math.round(n[2] * 60)},${Math.round(d * 25)}`
    const list = planes.get(key)
    if (list) list.push(t)
    else planes.set(key, [t])
  }
  const faces: Face[] = []
  for (const tris of planes.values())
    for (const island of islands(tris)) {
      const f = toFace(island)
      if (Math.min(f.width, f.height) >= minSize && f.area >= minSize * minSize) faces.push(f)
      else rest.push(...island)
    }
  return { faces: faces.sort((p, q) => q.area - p.area), rest }
}

/** Group triangles that touch. */
function islands(tris: Tri[]): Tri[][] {
  const root = tris.map((_, i) => i)
  const find = (i: number): number => {
    let k = i
    while (root[k] !== k) k = root[k] = root[root[k]]
    return k
  }
  const seen = new Map<string, number>()
  tris.forEach((t, i) => {
    for (const p of [t.a, t.b, t.c]) {
      // Panels of one wall may have a hairline gap between them.
      const key = `${Math.round(p[0] * 40)},${Math.round(p[1] * 40)},${Math.round(p[2] * 40)}`
      const other = seen.get(key)
      if (other === undefined) seen.set(key, i)
      else root[find(i)] = find(other)
    }
  })
  const out = new Map<number, Tri[]>()
  tris.forEach((t, i) => {
    const r = find(i)
    const list = out.get(r)
    if (list) list.push(t)
    else out.set(r, [t])
  })
  return [...out.values()]
}

/** Directions along a surface: right, and as close to up as it goes. */
export function axes(n: V3): { u: V3; v: V3 } {
  const up: V3 = Math.abs(n[1]) > 0.95 ? [0, 0, n[1] > 0 ? -1 : 1] : [0, 1, 0]
  const u = unit(cross3(up, n))
  return { u, v: cross3(n, u) }
}

function toFace(tris: Tri[]): Face {
  const n = tris[0].n
  const { u, v } = axes(n)
  const flat = tris.map((t) => [t.a, t.b, t.c].map((p): V2 => [dot3(p, u), dot3(p, v)]))
  const all = flat.flat()
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))]
  const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))]
  const d = dot3(n, tris[0].a)
  const area = tris.reduce((s, t) => s + t.area, 0)
  const origin: V3 = [0, 1, 2].map((i) => u[i] * x0 + v[i] * y0 + n[i] * d) as unknown as V3
  return {
    origin,
    u,
    v,
    n,
    width: x1 - x0,
    height: y1 - y0,
    area,
    square: area > (x1 - x0) * (y1 - y0) * 0.985,
    pieceAt(x, y) {
      const p: V2 = [x + x0, y + y0]
      for (let i = 0; i < flat.length; i++) if (within(p, flat[i])) return tris[i].piece
      return -1
    },
  }
}

const within = (p: V2, [a, b, c]: V2[]) => {
  const side = (s: V2, e: V2) => (e[0] - s[0]) * (p[1] - s[1]) - (e[1] - s[1]) * (p[0] - s[0])
  return side(a, b) >= -1e-6 && side(b, c) >= -1e-6 && side(c, a) >= -1e-6
}

/** Points scattered over triangles, no closer together than `gap`. */
export function scatter(tris: Tri[], gap: number, tries: number, roll: () => number): Spot[] {
  const sums: number[] = []
  let total = 0
  for (const t of tris) sums.push((total += t.area))
  const out: Spot[] = []
  const grid = new Map<string, V3[]>()
  const cell = (p: V3, dx = 0, dy = 0, dz = 0) =>
    `${Math.floor(p[0] / gap) + dx},${Math.floor(p[1] / gap) + dy},${Math.floor(p[2] / gap) + dz}`
  for (let i = 0; i < tries && total > 0; i++) {
    const pick = roll() * total
    let lo = 0
    let hi = sums.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sums[mid] < pick) lo = mid + 1
      else hi = mid
    }
    const t = tris[lo]
    const [r, s] = [Math.sqrt(roll()), roll()]
    const at = mix3(t.a, mix3(t.b, t.c, s), r)
    let near = false
    for (let x = -1; x <= 1 && !near; x++)
      for (let y = -1; y <= 1 && !near; y++)
        for (let z = -1; z <= 1 && !near; z++) near = (grid.get(cell(at, x, y, z)) ?? []).some((q) => len3(sub(q, at)) < gap)
    if (near) continue
    const key = cell(at)
    const list = grid.get(key)
    if (list) list.push(at)
    else grid.set(key, [at])
    out.push({ at, n: t.n, piece: t.piece })
  }
  return out
}
