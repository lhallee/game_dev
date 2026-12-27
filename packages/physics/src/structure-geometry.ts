import { Matrix4, Quaternion, Vector3 } from 'three'
import { boundsOf, type ConvexSolid, type Face, faceArea, type Measure, measure, solidOf } from './fracture.ts'
import type { StructurePiece, StructurePlan } from './structure-types.ts'

/** Turn and move a solid. */
export function placeSolid(s: ConvexSolid, position: { x: number; y: number; z: number }, quaternion: Quaternion): ConvexSolid {
  const e = mat.makeRotationFromQuaternion(quaternion).elements
  const { x: px, y: py, z: pz } = position
  return {
    faces: s.faces.map((f) => {
      const loop = new Array<number>(f.loop.length)
      for (let i = 0; i < loop.length; i += 3) {
        const x = f.loop[i]
        const y = f.loop[i + 1]
        const z = f.loop[i + 2]
        loop[i] = e[0] * x + e[4] * y + e[8] * z + px
        loop[i + 1] = e[1] * x + e[5] * y + e[9] * z + py
        loop[i + 2] = e[2] * x + e[6] * y + e[10] * z + pz
      }
      const nx = e[0] * f.nx + e[4] * f.ny + e[8] * f.nz
      const ny = e[1] * f.nx + e[5] * f.ny + e[9] * f.nz
      const nz = e[2] * f.nx + e[6] * f.ny + e[10] * f.nz
      return { nx, ny, nz, d: loop[0] * nx + loop[1] * ny + loop[2] * nz, loop, tag: f.tag }
    }),
  }
}
const mat = new Matrix4()

export interface Contact {
  /** Square meters. */
  area: number
  /** Middle of the shared surface. */
  x: number
  y: number
  z: number
  /** From the first solid toward the second. */
  nx: number
  ny: number
  nz: number
}

/**
 * Where two convex solids touch, or null if they don't. Solids that overlap
 * count as touching across the overlap. `gap` is how far apart they may be.
 */
export function contactBetween(a: ConvexSolid, b: ConvexSolid, gap = 0.03): Contact | null {
  // The face that best separates them is the one they meet at.
  let best: Face | null = null
  let sep = -Infinity
  let fromA = true
  for (const [s, o, mine] of [
    [a, b, true],
    [b, a, false],
  ] as const) {
    for (const f of s.faces) {
      let near = Infinity
      for (const { loop: l } of o.faces)
        for (let i = 0; i < l.length; i += 3) near = Math.min(near, l[i] * f.nx + l[i + 1] * f.ny + l[i + 2] * f.nz - f.d)
      if (near > gap) return null
      if (near > sep + 1e-5) {
        sep = near
        best = f
        fromA = mine
      }
    }
  }
  if (!best) return null
  // Trim that face to the part the other solid covers.
  const other = fromA ? b : a
  let loop = best.loop
  for (const g of other.faces) {
    if (g.nx * best.nx + g.ny * best.ny + g.nz * best.nz < -0.98) continue
    loop = trim(loop, g.nx, g.ny, g.nz, g.d + gap * 0.2)
    if (loop.length < 9) return null
  }
  const area = faceArea({ ...best, loop })
  if (area < 1e-6) return null
  let x = 0
  let y = 0
  let z = 0
  for (let i = 0; i < loop.length; i += 3) {
    x += loop[i]
    y += loop[i + 1]
    z += loop[i + 2]
  }
  const n = loop.length / 3
  const k = fromA ? 1 : -1
  return { area, x: x / n, y: y / n, z: z / n, nx: best.nx * k, ny: best.ny * k, nz: best.nz * k }
}

/** Keep the part of a flat polygon where n·p <= d. */
export function trim(l: number[], nx: number, ny: number, nz: number, d: number): number[] {
  const out: number[] = []
  for (let i = 0; i < l.length; i += 3) {
    const j = i + 3 < l.length ? i + 3 : 0
    const ka = l[i] * nx + l[i + 1] * ny + l[i + 2] * nz - d
    const kb = l[j] * nx + l[j + 1] * ny + l[j + 2] * nz - d
    if (ka <= 0) out.push(l[i], l[i + 1], l[i + 2])
    if (ka > 0 !== kb > 0) {
      const t = ka / (ka - kb)
      out.push(l[i] + (l[j] - l[i]) * t, l[i + 1] + (l[j + 1] - l[i + 1]) * t, l[i + 2] + (l[j + 2] - l[i + 2]) * t)
    }
  }
  return out
}

/** Pairs of boxes that come within `gap` of each other. */
export function touchingPairs(
  boxes: { min: ArrayLike<number>; max: ArrayLike<number> }[],
  gap: number,
  visit: (a: number, b: number) => void,
) {
  const order = boxes.map((_, i) => i).sort((p, q) => boxes[p].min[0] - boxes[q].min[0] || p - q)
  for (let i = 0; i < order.length; i++) {
    const a = order[i]
    const A = boxes[a]
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j]
      const B = boxes[b]
      if (B.min[0] > A.max[0] + gap) break
      if (B.min[1] > A.max[1] + gap || A.min[1] > B.max[1] + gap || B.min[2] > A.max[2] + gap || A.min[2] > B.max[2] + gap) continue
      visit(Math.min(a, b), Math.max(a, b))
    }
  }
}

/**
 * Work out which pieces touch, so that a builder only has to place them.
 * `gap` bridges mortar and small modeling gaps.
 */
export function planFrom(pieces: StructurePiece[], gap = 0.03): StructurePlan {
  const solids = pieces.map(pieceSolid)
  const bonds: StructurePlan['bonds'] = []
  touchingPairs(solids.map(boundsOf), gap, (a, b) => {
    const c = contactBetween(solids[a], solids[b], gap)
    if (c && c.area > 2e-4) bonds.push({ a, b, area: c.area, at: [c.x, c.y, c.z], normal: [c.nx, c.ny, c.nz] })
  })
  bonds.sort((p, q) => p.a - q.a || p.b - q.b)
  return { pieces, bonds }
}

const q = new Quaternion()
const p = new Vector3()

/** A piece's solid in the structure's coordinates. */
export const pieceSolid = (piece: StructurePiece): ConvexSolid =>
  placeSolid(solidOf(piece.shape), p.fromArray(piece.position), q.fromArray(piece.quaternion))

/** The solid of a shape around its own center, and its measurements. Shared between pieces of the same shape. */
export function shapeSolid(piece: StructurePiece): { solid: ConvexSolid; measure: Measure } {
  const s = piece.shape
  if (s.kind !== 'box') {
    const solid = solidOf(s)
    return { solid, measure: measure(solid) }
  }
  const key = s.half.join()
  let hit = boxes.get(key)
  if (!hit) {
    if (boxes.size > 4096) boxes.clear()
    const solid = solidOf(s)
    boxes.set(key, (hit = { solid, measure: measure(solid) }))
  }
  return hit
}
const boxes = new Map<string, { solid: ConvexSolid; measure: Measure }>()
