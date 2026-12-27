import { lerp, smoothstep } from '@gf/core'
import { type Quaternion, Vector3 } from 'three'
import type { Paint, Skin } from '../model/mesh.ts'
import type { P3, Sculptor } from './sculpt.ts'

export interface BlockOptions {
  /** Width at the top (+Y) as a share of the width at the bottom. */
  taper?: number
  /** How much is knocked off the edges and corners, 0..1. */
  worn?: number
  /** How irregular it is, 0..1. */
  rough?: number
}

const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]

interface Facet {
  points: Vector3[]
  /** Made by a chisel rather than left over from the block. */
  cut: boolean
}

/**
 * A hewn block of rock: a box with its edges and corners knocked off, so every
 * facet is flat and catches the light on its own. `look` paints a spot, given
 * where it is, which way it faces, and how close it is to a worn edge.
 */
export function block(
  s: Sculptor,
  center: Vector3,
  half: P3,
  turn: Quaternion,
  look: (p: Vector3, n: Vector3, edge: number) => Paint,
  skin: Skin,
  o: BlockOptions = {},
) {
  const { rng, mesh } = s
  const taper = o.taper ?? 1
  const worn = o.worn ?? 0.5
  const rough = o.rough ?? 0.5
  const small = Math.min(...half)
  const corner = (x: number, y: number, z: number) => {
    const k = lerp(1, taper, (y + 1) / 2)
    return new Vector3(x * half[0] * k, y * half[1], z * half[2] * k).addScaledVector(
      new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)),
      small * 0.12 * rough,
    )
  }
  const c = [
    corner(-1, -1, -1),
    corner(1, -1, -1),
    corner(1, 1, -1),
    corner(-1, 1, -1),
    corner(-1, -1, 1),
    corner(1, -1, 1),
    corner(1, 1, 1),
    corner(-1, 1, 1),
  ]
  // Jittered corners make the sides slightly crooked, so start from the planes the box would have.
  let facets: Facet[] = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 4, 7, 3],
    [1, 2, 6, 5],
    [3, 7, 6, 2],
    [0, 1, 5, 4],
  ].map((f) => ({ points: f.map((i) => c[i].clone()), cut: false }))
  const chip = (n: Vector3, depth: number) => {
    n.normalize()
    let far = -Infinity
    for (const p of c) far = Math.max(far, p.dot(n))
    facets = clip(facets, n, far - depth)
  }
  // Edges, then corners.
  for (let a = 0; a < 3; a++)
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const n = AXES[(a + 1) % 3]
          .clone()
          .multiplyScalar(i)
          .addScaledVector(AXES[(a + 2) % 3], j * rng.range(0.75, 1.3))
        chip(n, small * worn * rng.range(0.16, 0.42))
      }
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1])
        if (rng.chance(0.4 + rough * 0.6))
          chip(new Vector3(x * rng.range(0.6, 1.4), y * rng.range(0.6, 1.4), z * rng.range(0.6, 1.4)), small * worn * rng.range(0.4, 1.05))
  // A few larger pieces have broken away.
  for (let i = 0; i < 2 * rough; i++)
    chip(new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)), small * worn * rng.range(0.3, 0.6))

  const fine = s.detail > 0.8 ? 2 : 1
  const u = new Vector3()
  const v = new Vector3()
  for (const f of facets) {
    if (f.points.length < 3) continue
    const mid = f.points.reduce((m, p) => m.add(p), new Vector3()).divideScalar(f.points.length)
    const n = new Vector3()
    for (let i = 0; i < f.points.length; i++)
      n.add(u.subVectors(f.points[i], mid).cross(v.subVectors(f.points[(i + 1) % f.points.length], mid)))
    if (n.lengthSq() < 1e-14) continue
    n.normalize()
    if (n.dot(mid) < 0) {
      n.negate()
      f.points.reverse()
    }
    const out = n.clone().applyQuaternion(turn)
    const put = (p: Vector3, edge: number) => {
      const w = p.clone().applyQuaternion(turn).add(center)
      const i = mesh.vertex(w, w.x, w.y, look(w, out, edge), skin)
      mesh.normal[i * 3] = out.x
      mesh.normal[i * 3 + 1] = out.y
      mesh.normal[i * 3 + 2] = out.z
      return i
    }
    // Rings from the middle out to the rim, so the paint has somewhere to change.
    const rim = f.points.flatMap((p, i) => (fine > 1 ? [p, p.clone().lerp(f.points[(i + 1) % f.points.length], 0.5)] : [p]))
    const heart = put(mid, f.cut ? 0.8 : 0)
    let inner: number[] | null = null
    for (let r = 1; r <= fine; r++) {
      const t = fine === 1 ? 1 : [0.72, 1][r - 1]
      const ring = rim.map((p) => put(mid.clone().lerp(p, t), f.cut ? 1 : r === fine ? 0.65 : 0))
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length
        if (inner) mesh.quad(inner[i], ring[i], ring[j], inner[j])
        else mesh.triangle(heart, ring[i], ring[j])
      }
      inner = ring
    }
  }
}

/** Keep what is behind a plane, and close the hole with a new facet. */
function clip(facets: Facet[], n: Vector3, d: number): Facet[] {
  const out: Facet[] = []
  const edge: Vector3[] = []
  for (const f of facets) {
    const kept: Vector3[] = []
    for (let i = 0; i < f.points.length; i++) {
      const a = f.points[i]
      const b = f.points[(i + 1) % f.points.length]
      const da = a.dot(n) - d
      const db = b.dot(n) - d
      if (da <= 0) kept.push(a)
      if (da < 0 !== db < 0 && Math.abs(da - db) > 1e-9) {
        const p = a.clone().lerp(b, da / (da - db))
        kept.push(p)
        edge.push(p)
      }
    }
    if (kept.length > 2) out.push({ points: kept, cut: f.cut })
  }
  if (edge.length > 2) {
    const mid = edge.reduce((m, p) => m.add(p), new Vector3()).divideScalar(edge.length)
    const x = edge[0].clone().sub(mid).normalize()
    const y = new Vector3().crossVectors(n, x)
    const at = (p: Vector3) => Math.atan2(p.clone().sub(mid).dot(y), p.clone().sub(mid).dot(x))
    const around = edge.map((p) => ({ p, a: at(p) })).sort((p, q) => p.a - q.a)
    // Every corner of the hole was found twice, once from each side.
    const points = around.filter((e, i) => i === 0 || e.p.distanceToSquared(around[i - 1].p) > 1e-10).map((e) => e.p.clone())
    if (points.length > 2) out.push({ points, cut: true })
  }
  return out
}

/** Moss settles where rain does. Gives how much of it there is on a spot. */
export const moss = (n: Vector3, noise: number, amount: number) => smoothstep(0.35, 0.75, n.y * 0.8 + noise * 0.55 + amount - 0.6)
