import { hashInt, hypot, Rng } from '@gf/core'
import { Vector3 } from 'three'
import { ConvexHull } from 'three/addons/math/ConvexHull.js'
import type { Shape } from './service.ts'
import type { StructureMaterial } from './structure-types.ts'

/**
 * Exact fracture of convex solids. A solid is a list of flat faces. Cutting it
 * with a plane gives another solid, and a Voronoi cell is what is left after
 * cutting by the plane halfway to every other site. Nothing here is
 * approximate: the pieces fill the original with no gaps and no overlaps.
 */
export interface ConvexSolid {
  faces: Face[]
}

export interface Face {
  /** Outward unit normal. Points inside satisfy n·p <= d. */
  nx: number
  ny: number
  nz: number
  d: number
  /** Corners as x, y, z in a row, counterclockwise seen from outside. */
  loop: number[]
  /** `OUTER` for the original surface, `INNER` for a fresh break, or a neighbor's number while cells are being cut. */
  tag: number
}

export const OUTER = -1
export const INNER = -2

/** One piece of a broken solid. */
export interface Cell {
  solid: ConvexSolid
  /** The pieces it touches, and the area of each contact in square meters. */
  neighbors: { cell: number; area: number }[]
}

const EPS = 1e-7

// --- making solids ---

export function boxSolid(hx: number, hy: number, hz: number): ConvexSolid {
  const c = (x: number, y: number, z: number) => [x * hx, y * hy, z * hz]
  const face = (nx: number, ny: number, nz: number, d: number, ...corners: number[][]): Face => ({
    nx,
    ny,
    nz,
    d,
    loop: corners.flat(),
    tag: OUTER,
  })
  return {
    faces: [
      face(1, 0, 0, hx, c(1, -1, 1), c(1, -1, -1), c(1, 1, -1), c(1, 1, 1)),
      face(-1, 0, 0, hx, c(-1, -1, -1), c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1)),
      face(0, 1, 0, hy, c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1), c(-1, 1, -1)),
      face(0, -1, 0, hy, c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1)),
      face(0, 0, 1, hz, c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)),
      face(0, 0, -1, hz, c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1)),
    ],
  }
}

/** The smallest convex solid around a set of points, given as x, y, z in a row. */
export function hullSolid(points: ArrayLike<number>): ConvexSolid {
  const v: Vector3[] = []
  for (let i = 0; i < points.length; i += 3) v.push(new Vector3(points[i], points[i + 1], points[i + 2]))
  const hull = new ConvexHull().setFromPoints(v)
  let size = 0
  for (const p of v) size = Math.max(size, Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))
  const tol = Math.max(1e-6, size * 1e-5)
  const faces: Face[] = []
  for (const f of hull.faces) {
    const { x: nx, y: ny, z: nz } = f.normal
    const d = f.constant
    // The hull comes as triangles. Flat areas should be one face, or cuts leave needless seams.
    if (faces.some((g) => g.nx * nx + g.ny * ny + g.nz * nz > 1 - 1e-6 && Math.abs(g.d - d) < tol)) continue
    const flat: number[] = []
    for (const p of v) if (Math.abs(p.x * nx + p.y * ny + p.z * nz - d) < tol) flat.push(p.x, p.y, p.z)
    const loop = cornersOnly(orderLoop(flat, flat.length, nx, ny, nz, tol), nx, ny, nz, tol)
    if (loop.length >= 9) faces.push({ nx, ny, nz, d, loop, tag: OUTER })
  }
  if (faces.length < 4) throw new Error('These points have no volume, so there is no solid to break')
  return { faces }
}

/** The solid for a collision shape. Round shapes become polyhedra. */
export function solidOf(shape: Shape): ConvexSolid {
  switch (shape.kind) {
    case 'box':
      return boxSolid(...shape.half)
    case 'hull':
      return hullSolid(shape.points)
    case 'cylinder': {
      const n = 12
      const pts: number[] = []
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        for (const s of [-1, 1]) pts.push(Math.cos(a) * shape.radius, s * shape.halfHeight, Math.sin(a) * shape.radius)
      }
      return hullSolid(pts)
    }
    case 'sphere':
    case 'capsule': {
      const h = shape.kind === 'capsule' ? shape.halfHeight : 0
      const pts: number[] = []
      for (let j = 0; j <= 6; j++) {
        const b = (j / 6) * Math.PI
        const r = Math.sin(b) * shape.radius
        const y = Math.cos(b) * shape.radius + (j < 3 ? h : j > 3 ? -h : 0)
        const n = j === 0 || j === 6 ? 1 : 10
        for (let i = 0; i < n; i++) {
          const a = ((i + (j % 2) * 0.5) / n) * Math.PI * 2
          pts.push(Math.cos(a) * r, y, Math.sin(a) * r)
        }
      }
      return hullSolid(pts)
    }
    default:
      throw new Error(`A ${shape.kind} isn't convex, so it can't be fractured. Describe it as convex pieces.`)
  }
}

// --- cutting ---

/**
 * A blast makes hundreds of cells, and each is cut by a dozen planes. Working
 * in the same few lists every time keeps that from making megabytes of garbage.
 */
const scratch = () => {
  const list: number[] = []
  for (let i = 0; i < 288; i++) list.push(0.5)
  return list
}
const kept = scratch()
const rim = scratch()
const ring = scratch()
const angles = scratch()
const starts: number[] = []

/** Keep the part of a solid where n·p <= d. Returns the same solid if the plane misses it, or null if nothing is left. */
export function clip(s: ConvexSolid, nx: number, ny: number, nz: number, d: number, tag: number): ConvexSolid | null {
  let out = false
  let inside = false
  for (const f of s.faces) {
    const l = f.loop
    for (let i = 0; i < l.length; i += 3) {
      const k = l[i] * nx + l[i + 1] * ny + l[i + 2] * nz - d
      if (k > EPS) out = true
      else if (k < -EPS) inside = true
    }
  }
  if (!out) return s
  if (!inside) return null

  const faces: Face[] = []
  let edge = 0
  for (const f of s.faces) {
    const l = f.loop
    let n = 0
    let cut = false
    for (let i = 0; i < l.length; i += 3) {
      const j = i + 3 < l.length ? i + 3 : 0
      const ax = l[i]
      const ay = l[i + 1]
      const az = l[i + 2]
      const bx = l[j]
      const by = l[j + 1]
      const bz = l[j + 2]
      const ka = ax * nx + ay * ny + az * nz - d
      const kb = bx * nx + by * ny + bz * nz - d
      if (ka <= EPS) {
        kept[n++] = ax
        kept[n++] = ay
        kept[n++] = az
        if (ka >= -EPS) {
          rim[edge++] = ax
          rim[edge++] = ay
          rim[edge++] = az
        }
      } else cut = true
      if ((ka > EPS && kb < -EPS) || (ka < -EPS && kb > EPS)) {
        // Two faces share this edge and walk it in opposite directions. Always measuring from
        // the same end gives both exactly the same corner, so the solid stays watertight.
        const flip = ax > bx || (ax === bx && (ay > by || (ay === by && az > bz)))
        const t = flip ? kb / (kb - ka) : ka / (ka - kb)
        const x = flip ? bx + (ax - bx) * t : ax + (bx - ax) * t
        const y = flip ? by + (ay - by) * t : ay + (by - ay) * t
        const z = flip ? bz + (az - bz) * t : az + (bz - az) * t
        kept[n++] = x
        kept[n++] = y
        kept[n++] = z
        rim[edge++] = x
        rim[edge++] = y
        rim[edge++] = z
        cut = true
      }
    }
    if (!cut) faces.push(f)
    else if (n >= 9) faces.push({ nx: f.nx, ny: f.ny, nz: f.nz, d: f.d, loop: kept.slice(0, n), tag: f.tag })
  }
  const loop = orderLoop(rim, edge, nx, ny, nz, EPS)
  if (loop.length >= 9) faces.push({ nx, ny, nz, d, loop, tag })
  return faces.length >= 4 ? { faces } : null
}

/** Cut a solid in two along a plane. The first part is behind the plane, the second in front. */
export function slice(s: ConvexSolid, nx: number, ny: number, nz: number, d: number): [ConvexSolid | null, ConvexSolid | null] {
  return [clip(s, nx, ny, nz, d, INNER), clip(s, -nx, -ny, -nz, -d, INNER)]
}

/** Put the corners of a convex polygon in order around its normal and drop repeats. `length` says how much of the list to read. */
function orderLoop(rim: number[], length: number, nx: number, ny: number, nz: number, tol: number): number[] {
  const n = length / 3
  if (n < 3) return []
  let cx = 0
  let cy = 0
  let cz = 0
  for (let i = 0; i < length; i += 3) {
    cx += rim[i]
    cy += rim[i + 1]
    cz += rim[i + 2]
  }
  cx /= n
  cy /= n
  cz /= n
  // Any two axes across the plane, right-handed with the normal.
  let ux = 0
  let uy = 0
  let uz = 0
  if (Math.abs(nx) < 0.6) {
    uy = -nz
    uz = ny
  } else {
    ux = nz
    uz = -nx
  }
  const ul = hypot(ux, uy, uz)
  ux /= ul
  uy /= ul
  uz /= ul
  const vx = ny * uz - nz * uy
  const vy = nz * ux - nx * uz
  const vz = nx * uy - ny * ux
  // Sorted by angle as they come. There are rarely more than ten.
  let count = 0
  for (let i = 0; i < length; i += 3) {
    const x = rim[i] - cx
    const y = rim[i + 1] - cy
    const z = rim[i + 2] - cz
    const a = Math.atan2(x * vx + y * vy + z * vz, x * ux + y * uy + z * uz)
    let at = count++
    for (; at > 0 && angles[at - 1] > a; at--) {
      angles[at] = angles[at - 1]
      starts[at] = starts[at - 1]
    }
    angles[at] = a
    starts[at] = i
  }
  let m = 0
  for (let k = 0; k < count; k++) {
    const i = starts[k]
    if (m > 0 && same(rim, i, ring, m - 3, tol)) continue
    ring[m++] = rim[i]
    ring[m++] = rim[i + 1]
    ring[m++] = rim[i + 2]
  }
  if (m > 3 && same(ring, 0, ring, m - 3, tol)) m -= 3
  return ring.slice(0, m)
}

const same = (p: number[], i: number, q: number[], j: number, tol: number) =>
  Math.abs(p[i] - q[j]) <= tol && Math.abs(p[i + 1] - q[j + 1]) <= tol && Math.abs(p[i + 2] - q[j + 2]) <= tol

/** Drop points that lie inside a flat face or along its edges, which hull input often has. */
function cornersOnly(l: number[], nx: number, ny: number, nz: number, tol: number): number[] {
  const n = l.length / 3
  if (n < 4) return l
  let cx = 0
  let cy = 0
  let cz = 0
  for (let i = 0; i < l.length; i += 3) {
    cx += l[i] / n
    cy += l[i + 1] / n
    cz += l[i + 2] / n
  }
  // The point farthest from the middle is certainly a corner, so the scan starts there.
  let start = 0
  let far = -1
  for (let i = 0; i < n; i++) {
    const d = (l[i * 3] - cx) ** 2 + (l[i * 3 + 1] - cy) ** 2 + (l[i * 3 + 2] - cz) ** 2
    if (d > far) {
      far = d
      start = i
    }
  }
  /** How far b sticks out from the line between a and c. */
  const bulge = (a: number, b: number, c: number) => {
    const ex = l[c] - l[a]
    const ey = l[c + 1] - l[a + 1]
    const ez = l[c + 2] - l[a + 2]
    const fx = l[b] - l[a]
    const fy = l[b + 1] - l[a + 1]
    const fz = l[b + 2] - l[a + 2]
    const k = (fy * ez - fz * ey) * nx + (fz * ex - fx * ez) * ny + (fx * ey - fy * ex) * nz
    return k / Math.max(1e-12, hypot(ex, ey, ez))
  }
  const keep: number[] = [start * 3]
  for (let k = 1; k <= n; k++) {
    const i = ((start + k) % n) * 3
    while (keep.length > 1 && bulge(keep[keep.length - 2], keep[keep.length - 1], i) <= tol) keep.pop()
    if (k < n) keep.push(i)
  }
  return keep.flatMap((i) => [l[i], l[i + 1], l[i + 2]])
}

// --- measuring ---

export interface Measure {
  /** Cubic meters. */
  volume: number
  /** Center of mass. */
  x: number
  y: number
  z: number
  /** Distance from the center of mass to the farthest corner. */
  radius: number
}

export function measure(s: ConvexSolid): Measure {
  let v6 = 0
  let x = 0
  let y = 0
  let z = 0
  for (const { loop: l } of s.faces) {
    for (let i = 3; i + 5 < l.length; i += 3) {
      const ax = l[0]
      const ay = l[1]
      const az = l[2]
      const bx = l[i]
      const by = l[i + 1]
      const bz = l[i + 2]
      const ex = l[i + 3]
      const ey = l[i + 4]
      const ez = l[i + 5]
      const v = ax * (by * ez - bz * ey) + ay * (bz * ex - bx * ez) + az * (bx * ey - by * ex)
      v6 += v
      x += v * (ax + bx + ex)
      y += v * (ay + by + ey)
      z += v * (az + bz + ez)
    }
  }
  const k = v6 === 0 ? 0 : 1 / (4 * v6)
  x *= k
  y *= k
  z *= k
  let r = 0
  for (const { loop: l } of s.faces)
    for (let i = 0; i < l.length; i += 3) r = Math.max(r, (l[i] - x) ** 2 + (l[i + 1] - y) ** 2 + (l[i + 2] - z) ** 2)
  return { volume: v6 / 6, x, y, z, radius: Math.sqrt(r) }
}

export function faceArea(f: Face): number {
  const l = f.loop
  let x = 0
  let y = 0
  let z = 0
  for (let i = 3; i + 5 < l.length; i += 3) {
    const ax = l[i] - l[0]
    const ay = l[i + 1] - l[1]
    const az = l[i + 2] - l[2]
    const bx = l[i + 3] - l[0]
    const by = l[i + 4] - l[1]
    const bz = l[i + 5] - l[2]
    x += ay * bz - az * by
    y += az * bx - ax * bz
    z += ax * by - ay * bx
  }
  return hypot(x, y, z) / 2
}

export function boundsOf(s: ConvexSolid): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const { loop: l } of s.faces)
    for (let i = 0; i < l.length; i++) {
      const a = i % 3
      if (l[i] < min[a]) min[a] = l[i]
      if (l[i] > max[a]) max[a] = l[i]
    }
  return { min, max }
}

export function moveSolid(s: ConvexSolid, x: number, y: number, z: number): ConvexSolid {
  return {
    faces: s.faces.map((f) => {
      const loop = f.loop.slice()
      for (let i = 0; i < loop.length; i += 3) {
        loop[i] += x
        loop[i + 1] += y
        loop[i + 2] += z
      }
      return { ...f, loop, d: f.d + f.nx * x + f.ny * y + f.nz * z }
    }),
  }
}

/** Every distinct corner, for a convex collider. `inset` pulls corners toward the origin by that many meters, so neighbors don't start out touching. */
export function solidPoints(s: ConvexSolid, inset = 0): Float32Array {
  const seen = new Set<string>()
  const out: number[] = []
  for (const { loop: l } of s.faces)
    for (let i = 0; i < l.length; i += 3) {
      const key = `${Math.round(l[i] * 1e4)},${Math.round(l[i + 1] * 1e4)},${Math.round(l[i + 2] * 1e4)}`
      if (seen.has(key)) continue
      seen.add(key)
      const len = hypot(l[i], l[i + 1], l[i + 2])
      const k = len > inset * 2 ? 1 - inset / len : 1
      out.push(l[i] * k, l[i + 1] * k, l[i + 2] * k)
    }
  return new Float32Array(out)
}

// --- Voronoi cells ---

/**
 * Split a solid into the regions nearest to each site. Sites are x, y, z in a
 * row; any that end up with nothing are dropped.
 *
 * `stretch` makes cells longer along an axis: 6 gives splinters along a grain,
 * 0.2 gives flat plates across it.
 */
export function voronoi(solid: ConvexSolid, sites: ArrayLike<number>, stretch?: { axis: [number, number, number]; by: number }): Cell[] {
  const by = stretch && Math.abs(stretch.by - 1) > 1e-3 ? stretch.by : 1
  const space = stretch && by !== 1 ? scaleAlong(solid, stretch.axis, 1 / by) : solid
  const n = sites.length / 3
  const p = new Float64Array(n * 3)
  for (let i = 0; i < n * 3; i += 3) {
    let x = sites[i]
    let y = sites[i + 1]
    let z = sites[i + 2]
    if (stretch && by !== 1) {
      const [ax, ay, az] = stretch.axis
      const k = (x * ax + y * ay + z * az) * (1 / by - 1)
      x += ax * k
      y += ay * k
      z += az * k
    }
    p[i] = x
    p[i + 1] = y
    p[i + 2] = z
  }

  // Clipping never changes a face, so every cell can start from the same ones.
  const whole: ConvexSolid = { faces: space.faces.map((f) => (f.tag >= 0 ? { ...f, tag: INNER } : f)) }
  const found: (ConvexSolid | null)[] = []
  const order = Array.from({ length: n }, (_, i) => i)
  const dist = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const x = p[i * 3]
    const y = p[i * 3 + 1]
    const z = p[i * 3 + 2]
    for (let j = 0; j < n; j++) dist[j] = (p[j * 3] - x) ** 2 + (p[j * 3 + 1] - y) ** 2 + (p[j * 3 + 2] - z) ** 2
    order.sort((a, b) => dist[a] - dist[b] || a - b)
    let cell: ConvexSolid | null = whole
    let reach = farthest(cell, x, y, z)
    for (const j of order) {
      if (j === i || !cell) continue
      // Once a site is more than twice as far as the cell reaches, its plane can't touch the cell.
      if (dist[j] > reach * 4) break
      const len = Math.sqrt(dist[j])
      if (len < 1e-9) {
        // Two sites in the same place: the first one keeps the region.
        if (j < i) cell = null
        continue
      }
      const nx = (p[j * 3] - x) / len
      const ny = (p[j * 3 + 1] - y) / len
      const nz = (p[j * 3 + 2] - z) / len
      const next: ConvexSolid | null = clip(cell, nx, ny, nz, x * nx + y * ny + z * nz + len / 2, j)
      if (next !== cell) {
        cell = next
        if (cell) reach = farthest(cell, x, y, z)
      }
    }
    found.push(cell)
  }

  const index = new Int32Array(n).fill(-1)
  const kept: number[] = []
  for (let i = 0; i < n; i++) {
    const c = found[i]
    if (!c || measure(c).volume < 1e-9) continue
    index[i] = kept.length
    kept.push(i)
  }
  const cells: Cell[] = kept.map((i) => {
    const s = found[i] as ConvexSolid
    return { solid: stretch && by !== 1 ? scaleAlong(s, stretch.axis, by) : s, neighbors: [] }
  })
  for (const c of cells) {
    for (const f of c.solid.faces) {
      if (f.tag < 0) continue
      const cell = index[f.tag]
      const area = faceArea(f)
      if (cell >= 0 && area > 1e-8) c.neighbors.push({ cell, area })
      f.tag = INNER
    }
  }
  return cells
}

const farthest = (s: ConvexSolid, x: number, y: number, z: number) => {
  let r = 0
  for (const { loop: l } of s.faces)
    for (let i = 0; i < l.length; i += 3) r = Math.max(r, (l[i] - x) ** 2 + (l[i + 1] - y) ** 2 + (l[i + 2] - z) ** 2)
  return r
}

function scaleAlong(s: ConvexSolid, [ax, ay, az]: [number, number, number], by: number): ConvexSolid {
  const k = by - 1
  return {
    faces: s.faces.map((f) => {
      const loop = f.loop.slice()
      for (let i = 0; i < loop.length; i += 3) {
        const t = (f.loop[i] * ax + f.loop[i + 1] * ay + f.loop[i + 2] * az) * k
        loop[i] = f.loop[i] + ax * t
        loop[i + 1] = f.loop[i + 1] + ay * t
        loop[i + 2] = f.loop[i + 2] + az * t
      }
      // Normals scale by the inverse.
      const t = (f.nx * ax + f.ny * ay + f.nz * az) * (1 / by - 1)
      let nx = f.nx + ax * t
      let ny = f.ny + ay * t
      let nz = f.nz + az * t
      const len = hypot(nx, ny, nz)
      nx /= len
      ny /= len
      nz /= len
      return { nx, ny, nz, d: loop[0] * nx + loop[1] * ny + loop[2] * nz, loop, tag: f.tag }
    }),
  }
}

// --- patterns ---

/**
 * How a material comes apart.
 *   blocks  a few big pieces, some medium ones, and a cluster of small ones at the weak spot
 *   shards  angular slivers in one random direction
 *   radial  spokes and rings around the hit, through the thin side
 *   grain   splinters along the long axis, dense at the break
 *   plates  flat layers across the thin axis
 *   crumbs  many similar small lumps
 */
export type FracturePattern = 'blocks' | 'shards' | 'radial' | 'grain' | 'plates' | 'crumbs'

export const patternOf: Record<StructureMaterial, FracturePattern> = {
  stone: 'blocks',
  brick: 'blocks',
  wood: 'grain',
  thatch: 'grain',
  plaster: 'radial',
  tile: 'plates',
  metal: 'shards',
  glass: 'radial',
  ice: 'shards',
  earth: 'crumbs',
  cloth: 'grain',
}

export interface FractureOptions {
  pattern: FracturePattern
  /** About how many pieces to make. */
  count: number
  seed: number
  /** Where it was hit, in the solid's own coordinates. Breaks are finest here. Leave out to break at a random weak spot. */
  at?: { x: number; y: number; z: number }
  /** Direction of the grain or layers. Defaults to the longest axis for grain and the shortest for plates. */
  axis?: [number, number, number]
}

/** Break a solid. The same options always give the same pieces. */
export function fracture(solid: ConvexSolid, o: FractureOptions): Cell[] {
  const rng = new Rng(hashInt(o.seed, 0x51ab))
  const { min, max } = boundsOf(solid)
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  const mid = [(max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2]
  const longest = size.indexOf(Math.max(...size))
  const thinnest = size.indexOf(Math.min(...size))
  const unit = (i: number): [number, number, number] => [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0]
  const count = Math.max(2, Math.round(o.count))
  const sites: number[] = []
  const inside = (x: number, y: number, z: number) => solid.faces.every((f) => x * f.nx + y * f.ny + z * f.nz <= f.d)
  /** Add a site, pulled toward the middle until it lies inside. */
  const put = (x: number, y: number, z: number) => {
    for (let i = 0; i < 6 && !inside(x, y, z); i++) {
      x += (mid[0] - x) * 0.35
      y += (mid[1] - y) * 0.35
      z += (mid[2] - z) * 0.35
    }
    sites.push(x, y, z)
  }
  const anywhere = (): [number, number, number] => [
    mid[0] + rng.range(-0.5, 0.5) * size[0],
    mid[1] + rng.range(-0.5, 0.5) * size[1],
    mid[2] + rng.range(-0.5, 0.5) * size[2],
  ]
  // The hit, or a corner or edge where a real one would likely start.
  const within = (v: number, i: number) => Math.max(min[i], Math.min(max[i], v))
  const hit: [number, number, number] = o.at
    ? [within(o.at.x, 0), within(o.at.y, 1), within(o.at.z, 2)]
    : [
        mid[0] + rng.sign() * size[0] * rng.range(0.25, 0.5),
        mid[1] + rng.sign() * size[1] * rng.range(0.25, 0.5),
        mid[2] + rng.sign() * size[2] * rng.range(0.25, 0.5),
      ]
  const near = (spread: number, power: number): [number, number, number] => {
    // Uniform direction, distance bunched toward the hit.
    const u = rng.range(-1, 1)
    const a = rng.range(0, Math.PI * 2)
    const r = Math.sqrt(1 - u * u)
    const k = rng.float() ** power * spread
    return [hit[0] + Math.cos(a) * r * k * size[0], hit[1] + u * k * size[1], hit[2] + Math.sin(a) * r * k * size[2]]
  }
  /** The candidate farthest from the sites so far, for pieces that should come out large. */
  const apart = (tries: number) => {
    let best: [number, number, number] = anywhere()
    let bestD = -1
    for (let t = 0; t < tries; t++) {
      const c = t === 0 ? best : anywhere()
      let d = (c[0] - hit[0]) ** 2 + (c[1] - hit[1]) ** 2 + (c[2] - hit[2]) ** 2
      for (let i = 0; i < sites.length; i += 3)
        d = Math.min(d, (c[0] - sites[i]) ** 2 + (c[1] - sites[i + 1]) ** 2 + (c[2] - sites[i + 2]) ** 2)
      if (d > bestD) {
        bestD = d
        best = c
      }
    }
    put(...best)
  }

  let stretch: { axis: [number, number, number]; by: number } | undefined
  switch (o.pattern) {
    case 'blocks': {
      const big = Math.max(1, Math.round(count * 0.3))
      for (let i = 0; i < big; i++) apart(10)
      while (sites.length < count * 3) put(...near(0.62, 1.5))
      break
    }
    case 'crumbs':
      for (let i = 0; i < count; i++) apart(3)
      break
    case 'shards': {
      const u = rng.range(-1, 1)
      const a = rng.range(0, Math.PI * 2)
      const r = Math.sqrt(1 - u * u)
      stretch = { axis: o.axis ?? [Math.cos(a) * r, u, Math.sin(a) * r], by: rng.range(1.9, 3) }
      for (let i = 0; i < count; i++) (i < count * 0.35 ? apart : () => put(...near(0.7, 1.3)))(8)
      break
    }
    case 'grain': {
      const axis = o.axis ?? unit(longest)
      stretch = { axis, by: 6.5 }
      const along = axis.map(Math.abs).indexOf(Math.max(...axis.map(Math.abs)))
      // Two sound ends, with splinters bunched where it snapped.
      const ends = Math.min(count - 1, Math.max(2, Math.round(count * 0.35)))
      const snap = o.at ? hit[along] : mid[along] + rng.range(-0.22, 0.22) * size[along]
      for (let i = 0; i < count; i++) {
        const c = anywhere()
        const side = i % 2 ? 1 : -1
        if (i < ends) c[along] = snap + side * size[along] * rng.range(0.3, 0.42)
        else c[along] = snap + rng.gauss() * size[along] * 0.1
        c[along] = Math.max(min[along] + size[along] * 0.02, Math.min(max[along] - size[along] * 0.02, c[along]))
        put(...c)
      }
      break
    }
    case 'plates': {
      stretch = { axis: o.axis ?? unit(thinnest), by: 0.34 }
      for (let i = 0; i < count; i++) (i < count * 0.4 ? apart : () => put(...near(0.8, 1.2)))(8)
      break
    }
    case 'radial': {
      const w = thinnest
      const u = (w + 1) % 3
      const v = (w + 2) % 3
      const reach = hypot(
        Math.max(Math.abs(hit[u] - min[u]), Math.abs(max[u] - hit[u])),
        Math.max(Math.abs(hit[v] - min[v]), Math.abs(max[v] - hit[v])),
      )
      const spokes = Math.max(5, Math.min(13, Math.round(Math.sqrt(count) * 1.9)))
      const rings = Math.max(1, Math.round(count / spokes))
      const growth = 2.05
      let r = (reach * 0.75) / growth ** (rings - 1)
      for (let k = 0; k < rings; k++) {
        const turn = rng.float()
        for (let i = 0; i < spokes; i++) {
          const a = ((i + turn + rng.range(-0.28, 0.28)) / spokes) * Math.PI * 2
          const d = r * rng.range(0.78, 1.25)
          const c: [number, number, number] = [0, 0, 0]
          c[w] = mid[w]
          c[u] = hit[u] + Math.cos(a) * d
          c[v] = hit[v] + Math.sin(a) * d
          // Sites outside the pane still shape the cells inside it.
          sites.push(...c)
        }
        r *= growth
      }
      break
    }
  }
  return voronoi(solid, sites, stretch)
}
