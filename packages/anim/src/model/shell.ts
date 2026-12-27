import { Vector3 } from 'three'
import type { MeshBuilder, Paint, Skin } from './mesh.ts'

/**
 * A flexible surface: `u` runs around the body to the right as seen from
 * outside, `v` runs up. `lift` raises the point off the surface. Writes the
 * point and returns the bones that move it.
 */
export type Surface = (u: number, v: number, lift: number, out: Vector3) => Skin

export interface Trim {
  /** An edge with a width in the units of u or v, or a range along v. */
  edge: 'top' | 'bottom' | 'left' | 'right' | readonly [v0: number, v1: number]
  width?: number
  paint: Paint
}

export interface ShellOptions {
  cols: number
  rows: number
  paint: Paint | ((u: number, v: number) => Paint)
  /** Inside color. Without one, only the outside is drawn. */
  lining?: Paint
  /** Meters between outside and inside. */
  thickness?: number
  /** Edges that show their thickness. */
  rims?: ('top' | 'bottom' | 'left' | 'right')[]
  trims?: Trim[]
  /** Positions of the columns and rows, when even spacing isn't right. */
  us?: number[]
  vs?: number[]
  crease?: number
  flip?: boolean
}

const even = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n)

/** Add lines to a grid exactly where a color changes, moving nearby lines instead of making slivers. */
function withCuts(at: number[], cuts: number[]): number[] {
  const out = [...at]
  for (const c of cuts) {
    if (c <= 1e-4 || c >= 1 - 1e-4) continue
    let near = 0
    for (let i = 1; i < out.length; i++) if (Math.abs(out[i] - c) < Math.abs(out[near] - c)) near = i
    const gap = 1 / (out.length - 1)
    const fixed = near === 0 || near === out.length - 1 || cuts.includes(out[near])
    if (!fixed && Math.abs(out[near] - c) < gap * 0.35) out[near] = c
    else if (Math.abs(out[near] - c) > 1e-5) out.splice(out[near] < c ? near + 1 : near, 0, c)
  }
  return out
}

/** Turn a surface into cloth with thickness, a lining, and trims. */
export function shell(mesh: MeshBuilder, s: Surface, o: ShellOptions) {
  const { cols, rows, thickness = 0.004, rims = ['bottom', 'left', 'right', 'top'], flip = false } = o
  // Trims are colored bands of the same surface, so they follow every fold and never flicker against it.
  const bands = (o.trims ?? []).map((t) => {
    const w = t.width ?? 0.05
    if (t.edge === 'left' || t.edge === 'right')
      return { along: 'u', a: t.edge === 'left' ? 0 : 1 - w, b: t.edge === 'left' ? w : 1, paint: t.paint }
    const [a, b] = t.edge === 'top' ? [1 - w, 1] : t.edge === 'bottom' ? [0, w] : t.edge
    return { along: 'v', a, b, paint: t.paint }
  })
  const us = withCuts(
    o.us ?? even(cols),
    bands.filter((b) => b.along === 'u').flatMap((b) => [b.a, b.b]),
  )
  const vs = withCuts(
    o.vs ?? even(rows),
    bands.filter((b) => b.along === 'v').flatMap((b) => [b.a, b.b]),
  )
  const nu = us.length - 1
  const nv = vs.length - 1
  const p = new Vector3()
  const base = (u: number, v: number) => (typeof o.paint === 'function' ? o.paint(u, v) : o.paint)
  const bandAt = (u: number, v: number) => {
    for (let k = bands.length - 1; k >= 0; k--) {
      const x = bands[k].along === 'u' ? u : v
      if (x > bands[k].a - 1e-6 && x < bands[k].b + 1e-6) return k
    }
    return -1
  }
  const start = mesh.count
  let first = mesh.index.length
  const ids = new Map<number, number>()
  const vertex = (i: number, j: number, k: number) => {
    const key = ((k + 1) * (nv + 1) + j) * (nu + 1) + i
    let id = ids.get(key)
    if (id === undefined) {
      const skin = s(us[i], vs[j], 0, p)
      id = mesh.vertex(p, us[i], vs[j], k < 0 ? base(us[i], vs[j]) : bands[k].paint, skin)
      ids.set(key, id)
    }
    return id
  }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const k = bands.length ? bandAt((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2) : -1
      const [a, b, c, d] = [vertex(i, j, k), vertex(i + 1, j, k), vertex(i + 1, j + 1, k), vertex(i, j + 1, k)]
      if (flip) mesh.quad(a, d, c, b)
      else mesh.quad(a, b, c, d)
    }
  mesh.smooth(start, first, o.crease)
  if (!o.lining) return
  const lining = o.lining
  const from = mesh.count
  first = mesh.index.length
  mesh.grid(
    nu,
    nv,
    (_u, _v, i, j) => {
      const skin = s(us[i], vs[j], -thickness, p)
      return mesh.vertex(p, us[i], vs[j], lining, skin)
    },
    !flip,
  )
  mesh.smooth(from, first, o.crease)
  // Close the open edges, so cloth has a visible thickness.
  const rim = (count: number, at: (i: number) => [number, number], turn: boolean) => {
    const a = mesh.count
    const f = mesh.index.length
    mesh.grid(
      count,
      1,
      (_t, side, i) => {
        const [u, v] = at(i)
        const k = bandAt(u, v)
        const skin = s(u, v, side > 0 ? 0 : -thickness, p)
        return mesh.vertex(p, u, v, k < 0 ? base(u, v) : bands[k].paint, skin)
      },
      turn !== flip,
    )
    mesh.smooth(a, f)
  }
  if (rims.includes('bottom')) rim(nu, (i) => [us[i], vs[0]], false)
  if (rims.includes('top')) rim(nu, (i) => [us[i], vs[nv]], true)
  if (rims.includes('left')) rim(nv, (i) => [us[0], vs[i]], true)
  if (rims.includes('right')) rim(nv, (i) => [us[nu], vs[i]], false)
}

/** A closed ring or strap following a path of points, with a flat rounded cross-section. */
export function strap(
  mesh: MeshBuilder,
  path: { p: Vector3; out: Vector3; skin: Skin }[],
  o: { width: number; thick: number; paint: Paint; closed?: boolean; segments?: number; taper?: (t: number) => number },
) {
  const { width, thick, segments = 8, closed = false } = o
  const n = path.length
  const start = mesh.count
  const first = mesh.index.length
  const q = new Vector3()
  const along = new Vector3()
  const across = new Vector3()
  const count = closed ? n : n - 1
  mesh.grid(segments, count, (u, v, _i, j) => {
    const i = closed ? j % n : j
    const cur = path[i]
    const a = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)].p
    const b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)].p
    along.subVectors(b, a).normalize()
    across.crossVectors(along, cur.out).normalize()
    const k = o.taper?.(v) ?? 1
    const ang = u * Math.PI * 2
    const cx = Math.cos(ang)
    const cy = Math.sin(ang)
    const e = 0.55
    q.copy(cur.p)
      .addScaledVector(across, Math.sign(cx) * Math.abs(cx) ** e * width * 0.5 * k)
      .addScaledVector(cur.out, (Math.sign(cy) * Math.abs(cy) ** e * 0.5 + 0.5) * thick * Math.max(0.4, k))
    return mesh.vertex(q, u, v, o.paint, cur.skin)
  })
  mesh.outward(start, first)
  mesh.smooth(start, first, 60)
}

/** Simple solids for buckles, buttons, gems, and studs. */
export function blob(
  mesh: MeshBuilder,
  at: Vector3,
  size: [number, number, number],
  axes: { x: Vector3; y: Vector3; z: Vector3 },
  paint: Paint,
  skin: Skin,
  o: { square?: number; cols?: number; rows?: number } = {},
) {
  const { square = 1, cols = 8, rows = 6 } = o
  const start = mesh.count
  const first = mesh.index.length
  const p = new Vector3()
  const pow = (x: number) => Math.sign(x) * Math.abs(x) ** square
  mesh.grid(cols, rows, (u, v) => {
    const a = u * Math.PI * 2
    const e = (v - 0.5) * Math.PI
    const x = pow(Math.sin(a)) * Math.abs(Math.cos(e)) ** square
    const z = pow(Math.cos(a)) * Math.abs(Math.cos(e)) ** square
    const y = pow(Math.sin(e))
    p.copy(at)
      .addScaledVector(axes.x, x * size[0])
      .addScaledVector(axes.y, y * size[1])
      .addScaledVector(axes.z, z * size[2])
    return mesh.vertex(p, u, v, paint, skin)
  })
  mesh.outward(start, first)
  mesh.smooth(start, first, square < 0.6 ? 50 : 180)
}

export const AXES = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
/** Axes for something lying against a surface that faces `out`. */
export function facing(out: Vector3, up = AXES.y) {
  const z = out.clone().normalize()
  const x = new Vector3().crossVectors(up, z).normalize()
  return { x, y: new Vector3().crossVectors(z, x), z }
}
