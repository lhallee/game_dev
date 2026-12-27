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
}

export type ColliderGroup = 'head' | 'torso' | 'arms' | 'legs'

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
