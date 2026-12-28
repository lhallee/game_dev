import { smoothstep } from '@gf/core'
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

export type ColliderGroup = 'head' | 'torso' | 'arms' | 'legs' | 'collar'

/** Something thick around the back of the neck that hair falls over: a fur collar, a scarf, a lowered hood. In meters. */
export interface Collar {
  /** Half its thickness. */
  size: number
  /** How far its middle is from the skin. */
  off: number
  /** How high its middle is above the top of the torso. */
  up: number
}

/** How thick the clothes on a body are, in meters. */
export interface Padding {
  torso: number
  arms: number
  legs: number
  collar?: Collar
  /** Pouches under a cloak: the middle of each, the bone that carries it, and half its size. */
  gear?: { at: Vector3; bone: number; size: number }[]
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
 * How many meters the place `x, y, z` in `spot` lies outside the cloth between a sheet's points, which are in `pos`
 * from index `start` on. Writes the way out, the row it is at, the meters, and the column to `at`. Gives 1 where it is
 * over the cloth, less and less past an edge, and 0 where there is no cloth behind it. Expects columns that go around
 * the body the way angles grow, as a skirt's do.
 */
export function offSheet(
  { cols, rows, closed }: Sheet,
  pos: ArrayLike<number>,
  start: number,
  spot: ArrayLike<number>,
  at: Float64Array,
): number {
  const x = spot[0]
  const y = spot[1]
  const z = spot[2]
  let least = Infinity
  let near = 0
  const count = (rows + 1) * cols
  for (let id = 0, i = start * 3; id < count; id++, i += 3) {
    const dx = pos[i] - x
    const dy = pos[i + 1] - y
    const dz = pos[i + 2] - z
    const d = dx * dx + dy * dy + dz * dz
    if (d < least) {
      least = d
      near = id
    }
  }
  const c = near % cols
  const r = (near - c) / cols
  const p = (start + near) * 3
  const px = x - pos[p]
  const py = y - pos[p + 1]
  const pz = z - pos[p + 2]
  // How far toward the nearest neighbor across and along the place is, as a share of the way, and in which direction.
  let u = -Infinity
  let v = -Infinity
  let dc = 1
  let dr = 1
  for (let d = 1; d >= -1; d -= 2) {
    for (let down = 0; down < 2; down++) {
      const row = down ? r + d : r
      let col = down ? c : c + d
      if (closed) col = (col + cols) % cols
      if (row < 0 || row > rows || col < 0 || col >= cols) continue
      const n = (start + row * cols + col) * 3
      const ex = pos[n] - pos[p]
      const ey = pos[n + 1] - pos[p + 1]
      const ez = pos[n + 2] - pos[p + 2]
      const share = (px * ex + py * ey + pz * ez) / (ex * ex + ey * ey + ez * ez || 1)
      if (down) {
        if (share > v) {
          v = share
          dr = d
        }
      } else if (share > u) {
        u = share
        dc = d
      }
    }
  }
  // A little past an edge still counts, so that nothing slips in at a hem or right next to a narrow strip. It fades,
  // because what is pushed on one side of a line and not on the other never comes to rest there.
  const over = smoothstep(cols > 2 ? -0.3 : -0.8, cols > 2 ? 0 : -0.4, u) * smoothstep(-0.3, 0, v)
  if (over <= 0) return 0
  u = Math.min(1, Math.max(0, u))
  v = Math.min(1, Math.max(0, v))
  const side = closed ? (c + dc + cols) % cols : c + dc
  const a = (start + r * cols + side) * 3
  const b = (start + (r + dr) * cols + c) * 3
  const q = (start + (r + dr) * cols + side) * 3
  for (let k = 0; k < 3; k++) {
    const across = pos[a + k] - pos[p + k]
    const down = pos[b + k] - pos[p + k]
    const skew = pos[q + k] - pos[b + k] - across
    _o[k] = pos[p + k] + u * across + v * down + u * v * skew
    _n[k] = 0
  }
  // Smooth across bends in the cloth. If this changed at once from cell to cell, what lies there would twitch.
  faces(pos, start, cols, rows, closed, c, r, (1 - u) * (1 - v))
  faces(pos, start, cols, rows, closed, side, r, u * (1 - v))
  faces(pos, start, cols, rows, closed, c, r + dr, (1 - u) * v)
  faces(pos, start, cols, rows, closed, side, r + dr, u * v)
  const l = Math.sqrt(_n[0] * _n[0] + _n[1] * _n[1] + _n[2] * _n[2]) || 1
  at[0] = _n[0] / l
  at[1] = _n[1] / l
  at[2] = _n[2] / l
  at[3] = r + v * dr
  const ox = x - _o[0]
  const oy = y - _o[1]
  const oz = z - _o[2]
  const off = ox * at[0] + oy * at[1] + oz * at[2]
  at[4] = off
  at[5] = c + u * dc
  // Where cloth is crumpled, a place far beside it can still pass for being over a cell.
  return over * smoothstep(BESIDE, BESIDE / 2, Math.sqrt(Math.max(0, ox * ox + oy * oy + oz * oz - off * off)))
}
/** What is this many meters beside a cell isn't over it. */
export const BESIDE = 0.12
const _o = new Float64Array(3)
const _n = new Float64Array(3)

/** Add which way the cloth faces at one of its points to `_n`, as seen from the points around it. */
function faces(pos: ArrayLike<number>, start: number, cols: number, rows: number, closed: boolean, c: number, r: number, share: number) {
  if (share <= 0) return
  const row = start + r * cols
  const a = (row + (closed ? (c + cols - 1) % cols : Math.max(0, c - 1))) * 3
  const b = (row + (closed ? (c + 1) % cols : Math.min(cols - 1, c + 1))) * 3
  const e = (start + Math.max(0, r - 1) * cols + c) * 3
  const f = (start + Math.min(rows, r + 1) * cols + c) * 3
  const ax = pos[b] - pos[a]
  const ay = pos[b + 1] - pos[a + 1]
  const az = pos[b + 2] - pos[a + 2]
  const dx = pos[f] - pos[e]
  const dy = pos[f + 1] - pos[e + 1]
  const dz = pos[f + 2] - pos[e + 2]
  const x = dy * az - dz * ay
  const y = dz * ax - dx * az
  const z = dx * ay - dy * ax
  const k = share / (Math.sqrt(x * x + y * y + z * z) || 1)
  _n[0] += x * k
  _n[1] += y * k
  _n[2] += z * k
}
