import { hypot } from '@gf/core'
import { Vector3 } from 'three'

/** Signed distance to a surface: negative inside, in meters. */
export type Sdf = (x: number, y: number, z: number) => number

/** Smooth union. `k` is roughly how far the blend reaches. */
export const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return a < b ? a : b
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return (a < b ? a : b) - h * h * k * 0.25
}
/** Smoothly carve `b` out of `a`. */
export const scut = (a: number, b: number, k: number) => -smin(-a, b, k)

export const sphere =
  (cx: number, cy: number, cz: number, r: number): Sdf =>
  (x, y, z) =>
    hypot(x - cx, y - cy, z - cz) - r

export const ellipsoid =
  (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf =>
  (x, y, z) => {
    const px = (x - cx) / rx
    const py = (y - cy) / ry
    const pz = (z - cz) / rz
    const k0 = Math.sqrt(px * px + py * py + pz * pz)
    if (k0 < 1e-6) return -Math.min(rx, ry, rz)
    const k1 = Math.sqrt((px / rx) ** 2 + (py / ry) ** 2 + (pz / rz) ** 2)
    return (k0 * (k0 - 1)) / k1
  }

type V3 = readonly [number, number, number]

/** A rounded cone from one ball to another: the building block of limbs. */
export function limb(a: V3, ra: number, b: V3, rb: number): Sdf {
  const bx = b[0] - a[0]
  const by = b[1] - a[1]
  const bz = b[2] - a[2]
  const l2 = Math.max(1e-9, bx * bx + by * by + bz * bz)
  const rr = ra - rb
  const a2 = l2 - rr * rr
  const il2 = 1 / l2
  return (x, y, z) => {
    const px = x - a[0]
    const py = y - a[1]
    const pz = z - a[2]
    if (a2 <= 0) return Math.min(hypot(px, py, pz) - ra, hypot(x - b[0], y - b[1], z - b[2]) - rb)
    const yy = px * bx + py * by + pz * bz
    const zz = yy - l2
    const cx = px * l2 - bx * yy
    const cy = py * l2 - by * yy
    const cz = pz * l2 - bz * yy
    const x2 = cx * cx + cy * cy + cz * cz
    const y2 = yy * yy * l2
    const z2 = zz * zz * l2
    const k = Math.sign(rr) * rr * rr * x2
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - rb
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - ra
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - ra
  }
}

/** The surface direction at a point. */
export function gradient(f: Sdf, x: number, y: number, z: number, e = 1e-3, out = new Vector3()): Vector3 {
  out.set(f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e))
  const l = out.length()
  return l > 1e-9 ? out.divideScalar(l) : out.set(0, 1, 0)
}

/** Distance from `c` along `dir` to the surface, approached from outside. */
export function reach(f: Sdf, c: Vector3, dir: Vector3, max: number): number {
  let t = max
  for (let i = 0; i < 24; i++) {
    const d = f(c.x + dir.x * t, c.y + dir.y * t, c.z + dir.z * t)
    if (d < 1e-5) break
    t -= d * 0.9
    if (t <= 0) return 0
  }
  return t
}

export interface NetMesh {
  position: Float32Array
  normal: Float32Array
  index: Uint32Array
}

/**
 * Mesh the surface of an SDF with surface nets: even, rounded quads that
 * suit organic shapes. Vertices are pulled onto the true surface afterward.
 */
export function surfaceNets(f: Sdf, min: Vector3, max: Vector3, cell: number): NetMesh {
  const nx = Math.ceil((max.x - min.x) / cell) + 1
  const ny = Math.ceil((max.y - min.y) / cell) + 1
  const nz = Math.ceil((max.z - min.z) / cell) + 1
  const val = new Float32Array(nx * ny * nz).fill(1e3)
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i
  // Only sample blocks the surface can pass through.
  const S = 6
  const diag = Math.sqrt(3) * S * 0.5 * cell * 1.15 + cell
  for (let k0 = 0; k0 < nz; k0 += S)
    for (let j0 = 0; j0 < ny; j0 += S)
      for (let i0 = 0; i0 < nx; i0 += S) {
        const c = f(min.x + (i0 + S / 2) * cell, min.y + (j0 + S / 2) * cell, min.z + (k0 + S / 2) * cell)
        if (c > diag * 1.2) continue
        const inside = c < -diag * 2.5
        for (let k = k0; k < Math.min(nz, k0 + S); k++)
          for (let j = j0; j < Math.min(ny, j0 + S); j++)
            for (let i = i0; i < Math.min(nx, i0 + S); i++)
              val[at(i, j, k)] = inside ? -1 : f(min.x + i * cell, min.y + j * cell, min.z + k * cell)
      }
  const ids = new Int32Array(nx * ny * nz).fill(-1)
  const pos: number[] = []
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let n = 0
        let sx = 0
        let sy = 0
        let sz = 0
        const v: number[] = []
        let mask = 0
        for (let c = 0; c < 8; c++) {
          const d = val[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]
          v.push(d)
          if (d < 0) mask |= 1 << c
        }
        if (mask === 0 || mask === 255) continue
        for (const [a, b] of EDGES) {
          if (v[a] < 0 === v[b] < 0) continue
          const t = v[a] / (v[a] - v[b])
          sx += (a & 1) + ((b & 1) - (a & 1)) * t
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t
          n++
        }
        ids[at(i, j, k)] = pos.length / 3
        pos.push(min.x + (i + sx / n) * cell, min.y + (j + sy / n) * cell, min.z + (k + sz / n) * cell)
      }
  const index: number[] = []
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) index.push(a, c, b, a, d, c)
    else index.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = val[at(i, j, k)] < 0
        if (s !== val[at(i + 1, j, k)] < 0) quad(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], !s)
        if (s !== val[at(i, j + 1, k)] < 0) quad(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], !s)
        if (s !== val[at(i, j, k + 1)] < 0) quad(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], !s)
      }
  const position = Float32Array.from(pos)
  const normal = new Float32Array(pos.length)
  const g = new Vector3()
  for (let i = 0; i < position.length; i += 3) {
    for (let step = 0; step < 2; step++) {
      const [x, y, z] = [position[i], position[i + 1], position[i + 2]]
      const d = f(x, y, z)
      gradient(f, x, y, z, cell * 0.25, g)
      const m = Math.max(-cell * 0.5, Math.min(cell * 0.5, d))
      position[i] -= g.x * m
      position[i + 1] -= g.y * m
      position[i + 2] -= g.z * m
    }
    gradient(f, position[i], position[i + 1], position[i + 2], cell * 0.4, g)
    normal[i] = g.x
    normal[i + 1] = g.y
    normal[i + 2] = g.z
  }
  return { position, normal, index: Uint32Array.from(index) }
}

const EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
]
