import { hypot } from '@gf/core'
import type { StructurePiece, StructurePlan } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import { type Builder, bounds, hullPoints } from './builder.ts'
import type { V3 } from './shapes.ts'

/** A box around a piece in the piece's own axes. */
interface Fit {
  center: Vector3
  half: V3
  /** Unit axes in model space. */
  axes: [Vector3, Vector3, Vector3]
  lo: V3
  hi: V3
}

/** Parts this close count as touching. Meters. */
const REACH = 0.025

/**
 * Turn the builder's pieces into a plan for the destruction system: a collision
 * shape for each piece, which pieces touch and over how much area, and which
 * rest on the ground. Every piece ends up connected to the ground somehow.
 */
export function planStructure(b: Builder, pos: Float32Array, index: ArrayLike<number>): { plan: StructurePlan; owners: Uint32Array } {
  const fits: Fit[] = []
  const pieces: StructurePiece[] = []
  const volumes = pieceVolumes(b, pos, index)
  for (const [i, d] of b.pieces.entries()) {
    const q = new Quaternion().setFromRotationMatrix(d.frame.clone().extractRotation(d.frame))
    const inv = q.clone().invert()
    const v = new Vector3()
    const points: V3[] = []
    for (let k = d.from; k < d.to; k++) {
      v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).applyQuaternion(inv)
      points.push([v.x, v.y, v.z])
    }
    // A piece whose parts all vanished still needs a place.
    if (!points.length) points.push(new Vector3().setFromMatrixPosition(d.frame).applyQuaternion(inv).toArray())
    const { center, half } = bounds(points)
    const at = new Vector3(...center).applyQuaternion(q)
    const box = half[0] * half[1] * half[2] * 8
    const volume = Math.max(1e-5, Math.min(box, volumes[i] || box * 0.7))
    // A box is the fastest shape, so use it whenever the piece nearly fills one.
    const boxy = volume > box * 0.8 || Math.min(...half) < 0.01
    pieces.push({
      shape: boxy
        ? { kind: 'box', half: [Math.max(half[0], 0.005), Math.max(half[1], 0.005), Math.max(half[2], 0.005)] }
        : { kind: 'hull', points: hullPoints(points, center) },
      position: [at.x, at.y, at.z],
      quaternion: [q.x, q.y, q.z, q.w],
      volume,
      material: d.material,
      ...(d.anchored ? { anchored: true } : {}),
    })
    const axes: Fit['axes'] = [
      new Vector3(1, 0, 0).applyQuaternion(q),
      new Vector3(0, 1, 0).applyQuaternion(q),
      new Vector3(0, 0, 1).applyQuaternion(q),
    ]
    const r = [0, 1, 2].map(
      (k) =>
        Math.abs(axes[0].getComponent(k)) * half[0] +
        Math.abs(axes[1].getComponent(k)) * half[1] +
        Math.abs(axes[2].getComponent(k)) * half[2],
    )
    fits.push({ center: at, half, axes, lo: [at.x - r[0], at.y - r[1], at.z - r[2]], hi: [at.x + r[0], at.y + r[1], at.z + r[2]] })
  }

  if (!pieces.some((p) => p.anchored)) {
    // Nothing was marked, so whatever sits on the ground holds the rest.
    const low = Math.min(...fits.map((f) => f.lo[1]))
    fits.forEach((f, i) => {
      if (f.lo[1] < low + 0.06) pieces[i].anchored = true
    })
  }

  const bonds: StructurePlan['bonds'] = []
  const order = fits.map((_, i) => i).sort((a, c) => fits[a].lo[0] - fits[c].lo[0])
  for (let i = 0; i < order.length; i++) {
    const a = fits[order[i]]
    for (let j = i + 1; j < order.length; j++) {
      const c = fits[order[j]]
      if (c.lo[0] > a.hi[0] + REACH) break
      if (c.lo[1] > a.hi[1] + REACH || a.lo[1] > c.hi[1] + REACH || c.lo[2] > a.hi[2] + REACH || a.lo[2] > c.hi[2] + REACH) continue
      const area = Math.max(contact(a, c), contact(c, a))
      if (area > 2e-5) bonds.push({ a: Math.min(order[i], order[j]), b: Math.max(order[i], order[j]), area })
    }
  }
  tieLoose(fits, pieces, bonds)

  // Vertices built outside any piece go to the nearest one.
  const owners = new Uint32Array(b.count)
  const p = new Vector3()
  for (let i = 0; i < owners.length; i++) {
    let o = b.owners[i]
    if (o < 0) {
      p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
      let best = Number.POSITIVE_INFINITY
      for (let k = 0; k < fits.length; k++) {
        const s = distanceTo(fits[k], p)
        if (s < best) {
          best = s
          o = k
        }
      }
    }
    owners[i] = o
  }
  return { plan: { pieces, bonds }, owners }
}

/** Which piece each vertex of a simpler version belongs to, given the full model's plan. */
export function nearestPieces(own: ArrayLike<number>, pos: Float32Array, plan: StructurePlan): Uint32Array {
  const out = new Uint32Array(own.length)
  for (let i = 0; i < own.length; i++) {
    let o = own[i]
    if (o < 0 || o >= plan.pieces.length) {
      let best = Number.POSITIVE_INFINITY
      for (let k = 0; k < plan.pieces.length; k++) {
        const [x, y, z] = plan.pieces[k].position
        const d = (x - pos[i * 3]) ** 2 + (y - pos[i * 3 + 1]) ** 2 + (z - pos[i * 3 + 2]) ** 2
        if (d < best) {
          best = d
          o = k
        }
      }
    }
    out[i] = o
  }
  return out
}

/** Closed meshes know their own volume: the sum of a thin pyramid under every triangle. */
function pieceVolumes(b: Builder, pos: Float32Array, index: ArrayLike<number>): number[] {
  const out = new Array<number>(b.pieces.length).fill(0)
  for (let t = 0; t < index.length; t += 3) {
    const o = b.owners[index[t]]
    if (o < 0 || index[t] < b.pieces[o].from || index[t] >= b.pieces[o].to) continue
    const k = b.pieces[o].from * 3
    const i = index[t] * 3
    const j = index[t + 1] * 3
    const l = index[t + 2] * 3
    const ax = pos[i] - pos[k]
    const ay = pos[i + 1] - pos[k + 1]
    const az = pos[i + 2] - pos[k + 2]
    const bx = pos[j] - pos[k]
    const by = pos[j + 1] - pos[k + 1]
    const bz = pos[j + 2] - pos[k + 2]
    const cx = pos[l] - pos[k]
    const cy = pos[l + 1] - pos[k + 1]
    const cz = pos[l + 2] - pos[k + 2]
    out[o] += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6
  }
  return out.map(Math.abs)
}

/** Area of the faces of `a` that lie against or inside `b`, by testing a grid of points on each face. */
function contact(a: Fit, b: Fit): number {
  const N = 5
  let best = 0
  const [dx, dy, dz] = [a.center.x - b.center.x, a.center.y - b.center.y, a.center.z - b.center.z]
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    const [n, s, t] = [a.axes[axis], a.axes[u], a.axes[v]]
    const [hn, hu, hv] = [a.half[axis], a.half[u], a.half[v]]
    if (hu * hv * 4 <= best) continue
    for (const sign of [-1, 1]) {
      let hits = 0
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          const p = ((i + 0.5) / N) * 2 - 1
          const q = ((j + 0.5) / N) * 2 - 1
          const x = dx + n.x * hn * sign + s.x * hu * p + t.x * hv * q
          const y = dy + n.y * hn * sign + s.y * hu * p + t.y * hv * q
          const z = dz + n.z * hn * sign + s.z * hu * p + t.z * hv * q
          let inside = true
          for (let k = 0; k < 3 && inside; k++) {
            const e = b.axes[k]
            inside = Math.abs(x * e.x + y * e.y + z * e.z) <= b.half[k] + REACH
          }
          if (inside) hits++
        }
      best = Math.max(best, (hits / (N * N)) * hu * hv * 4)
    }
  }
  return best
}

function distanceTo(f: Fit, p: Vector3): number {
  const [x, y, z] = [p.x - f.center.x, p.y - f.center.y, p.z - f.center.z]
  let s = 0
  for (let k = 0; k < 3; k++) {
    const e = f.axes[k]
    const out = Math.max(0, Math.abs(x * e.x + y * e.y + z * e.z) - f.half[k])
    s += out * out
  }
  return s
}

/** Join any group of pieces that doesn't reach the ground to its nearest neighbor that does. */
function tieLoose(fits: Fit[], pieces: StructurePiece[], bonds: StructurePlan['bonds']) {
  const n = fits.length
  const root = Array.from({ length: n + 1 }, (_, i) => i)
  const find = (i: number): number => {
    while (root[i] !== i) {
      root[i] = root[root[i]]
      i = root[i]
    }
    return i
  }
  const GROUND = n
  for (let i = 0; i < n; i++) if (pieces[i].anchored) root[find(i)] = find(GROUND)
  for (const b of bonds) root[find(b.a)] = find(b.b)
  for (;;) {
    let best = Number.POSITIVE_INFINITY
    let pair: [number, number] | null = null
    const ground = find(GROUND)
    for (let i = 0; i < n; i++) {
      if (find(i) === ground) continue
      for (let j = 0; j < n; j++) {
        if (find(j) !== ground) continue
        const gap = hypot(
          Math.max(0, fits[i].lo[0] - fits[j].hi[0], fits[j].lo[0] - fits[i].hi[0]),
          Math.max(0, fits[i].lo[1] - fits[j].hi[1], fits[j].lo[1] - fits[i].hi[1]),
          Math.max(0, fits[i].lo[2] - fits[j].hi[2], fits[j].lo[2] - fits[i].hi[2]),
        )
        if (gap < best) {
          best = gap
          pair = [i, j]
        }
      }
    }
    if (!pair) return
    const [a, b] = pair
    const small = Math.min(
      ...[a, b].map((i) =>
        Math.min(fits[i].half[0] * fits[i].half[1], fits[i].half[1] * fits[i].half[2], fits[i].half[0] * fits[i].half[2]),
      ),
    )
    bonds.push({ a: Math.min(a, b), b: Math.max(a, b), area: Math.max(1e-4, small) })
    root[find(a)] = find(b)
  }
}
