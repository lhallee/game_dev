import type { Vector3 } from 'three'
import type { Skin } from './mesh.ts'

/** How cloth or hair moves. */
export interface SheetFeel {
  /** How strongly it keeps its rest shape, at the root and at the tip, 0..1. Stiff hair is 0.6, silk is 0.02. */
  hold: [root: number, tip: number]
  /** How quickly motion dies out, 0..1. */
  drag: number
  /** Multiple of real gravity. Below 1 floats, which often looks better. */
  weight: number
  /** How much the wind catches it. */
  wind: number
  /** Thickness used for collisions, in meters. */
  radius: number
}

/**
 * A moving part: a skirt, a cloak, or one lock of hair. It is a grid of
 * points hanging from the body. Each point but the last in a column drives one
 * extra bone, and the mesh is skinned to those bones.
 */
export interface Sheet {
  name: string
  cols: number
  /** Segments from the root to the tip. There are `rows + 1` points per column. */
  rows: number
  /** The last column joins the first, as in a skirt. */
  closed: boolean
  /** Rest positions in the bind pose, row by row from the root. */
  points: Vector3[]
  /** Body bones that hold each column's root. */
  anchor: Skin[]
  /** Index of its first bone in the skeleton. */
  firstBone: number
  feel: SheetFeel
  /** Body parts it can't pass through. */
  avoid: ColliderGroup[]
  /** Distance in meters each row keeps from the body on top of its thickness, where it lies over other cloth. */
  room?: number[]
  /** How many rows lie on the body before the rest hangs, such as a cloak's over the shoulders. They keep their shape. */
  lies?: number
  /** Sheets it hangs over, such as a coat's under a scarf, and how many meters it stays off each row of theirs. */
  over?: { sheet: Sheet; lift: number[] }[]
}

export type ColliderGroup = 'head' | 'torso' | 'arms' | 'legs'

/** How thick the clothes on a body are, in meters. */
export interface Padding {
  torso: number
  arms: number
  legs: number
}

export const FEEL = {
  silk: { hold: [0.05, 0.012], drag: 0.1, weight: 0.7, wind: 1.2, radius: 0.012 },
  cloth: { hold: [0.12, 0.03], drag: 0.12, weight: 1, wind: 0.9, radius: 0.014 },
  heavy: { hold: [0.2, 0.06], drag: 0.16, weight: 1.25, wind: 0.5, radius: 0.016 },
  leather: { hold: [0.34, 0.14], drag: 0.2, weight: 1.3, wind: 0.3, radius: 0.016 },
  hair: { hold: [0.42, 0.07], drag: 0.14, weight: 0.75, wind: 0.8, radius: 0.012 },
  tail: { hold: [0.24, 0.04], drag: 0.12, weight: 0.85, wind: 0.7, radius: 0.02 },
  strap: { hold: [0.1, 0.03], drag: 0.16, weight: 1.2, wind: 0.6, radius: 0.008 },
} satisfies Record<string, SheetFeel>
export type FeelName = keyof typeof FEEL

/** Collects sheets and hands out bone indices while a character is being built. */
export class SheetSet {
  readonly sheets: Sheet[] = []
  private next: number
  constructor(firstBone: number) {
    this.next = firstBone
  }
  get boneCount() {
    return this.next
  }
  add(o: Omit<Sheet, 'firstBone'>): Sheet {
    if (o.points.length !== o.cols * (o.rows + 1))
      throw new Error(`Sheet "${o.name}" needs ${o.cols * (o.rows + 1)} points, got ${o.points.length}`)
    const s: Sheet = { ...o, firstBone: this.next }
    this.next += o.cols * o.rows
    this.sheets.push(s)
    return s
  }
}

/** Bones for a spot on a sheet. `c` is in columns and `r` in rows from the root; both may fall between points. */
export function sheetSkin(s: Sheet, c: number, r: number): Skin {
  const out: [number, number][] = []
  let c0 = Math.floor(c)
  let cf = c - c0
  if (s.closed) c0 = ((c0 % s.cols) + s.cols) % s.cols
  else if (c0 >= s.cols - 1) {
    c0 = Math.max(0, s.cols - 2)
    cf = s.cols > 1 ? 1 : 0
  } else if (c0 < 0) {
    c0 = 0
    cf = 0
  }
  const c1 = s.closed ? (c0 + 1) % s.cols : Math.min(s.cols - 1, c0 + 1)
  // Bone r moves the segment from point r to r + 1, so blend across the points.
  const q = Math.min(s.rows - 1e-4, Math.max(0, r)) - 0.5
  const r0 = Math.max(0, Math.floor(q))
  const r1 = Math.min(s.rows - 1, Math.floor(q) + 1)
  const rf = q < 0 ? 1 : q - Math.floor(q)
  for (const [ci, cw] of [
    [c0, 1 - cf],
    [c1, cf],
  ])
    for (const [ri, rw] of [
      [q < 0 ? 0 : r0, 1 - rf],
      [q < 0 ? 0 : r1, rf],
    ])
      out.push([s.firstBone + ri * s.cols + ci, cw * rw])
  return out
}

/**
 * How many meters a place lies outside the cloth between a sheet's points, which are in `pos` from index `start` on.
 * Infinity where there is none behind it. Writes the way out and the row it is at to `at`. Expects columns that go
 * around the body the way angles grow, as a skirt's do.
 */
export function offSheet(
  { cols, rows, closed }: Sheet,
  pos: ArrayLike<number>,
  start: number,
  x: number,
  y: number,
  z: number,
  at: Float64Array,
): number {
  let least = Infinity
  let near = 0
  for (let id = 0; id < (rows + 1) * cols; id++) {
    const i = (start + id) * 3
    const d = (pos[i] - x) ** 2 + (pos[i + 1] - y) ** 2 + (pos[i + 2] - z) ** 2
    if (d < least) {
      least = d
      near = id
    }
  }
  const c = near % cols
  const r = (near - c) / cols
  const p = (start + near) * 3
  const point = (row: number, col: number) => (start + row * cols + (closed ? (col + cols) % cols : col)) * 3
  /** How far along the edge to a neighbor the place is, as a share of it. */
  const along = (n: number) => {
    const [ex, ey, ez] = [pos[n] - pos[p], pos[n + 1] - pos[p + 1], pos[n + 2] - pos[p + 2]]
    return ((x - pos[p]) * ex + (y - pos[p + 1]) * ey + (z - pos[p + 2]) * ez) / (ex * ex + ey * ey + ez * ez || 1)
  }
  let [u, v, dc, dr] = [-Infinity, -Infinity, 1, 1]
  for (const d of [1, -1]) {
    const cu = closed || (c + d >= 0 && c + d < cols) ? along(point(r, c + d)) : -Infinity
    if (cu > u) [u, dc] = [cu, d]
    const rv = r + d >= 0 && r + d <= rows ? along(point(r + d, c)) : -Infinity
    if (rv > v) [v, dr] = [rv, d]
  }
  // Past an edge. A little is allowed, so that nothing slips in at a hem or right next to a narrow strip.
  if (u < (cols > 2 ? -0.1 : -0.6) || v < -0.1) return Infinity
  u = Math.min(1, Math.max(0, u))
  v = Math.min(1, Math.max(0, v))
  const [a, b, q] = [point(r, c + dc), point(r + dr, c), point(r + dr, c + dc)]
  const [e, f, o] = [_e, _f, _o]
  for (let k = 0; k < 3; k++) {
    const across = pos[a + k] - pos[p + k]
    const down = pos[b + k] - pos[p + k]
    const skew = pos[q + k] - pos[b + k] - across
    o[k] = pos[p + k] + u * across + v * down + u * v * skew
    e[k] = (across + v * skew) * dc
    f[k] = (down + u * skew) * dr
  }
  const nx = f[1] * e[2] - f[2] * e[1]
  const ny = f[2] * e[0] - f[0] * e[2]
  const nz = f[0] * e[1] - f[1] * e[0]
  const l = Math.hypot(nx, ny, nz) || 1
  at[0] = nx / l
  at[1] = ny / l
  at[2] = nz / l
  at[3] = r + v * dr
  return (x - o[0]) * at[0] + (y - o[1]) * at[1] + (z - o[2]) * at[2]
}
const _e = new Float64Array(3)
const _f = new Float64Array(3)
const _o = new Float64Array(3)
