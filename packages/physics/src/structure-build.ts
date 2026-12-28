import { hypot, Rng } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { boxSolid, type ConvexSolid, clip, INNER, solidPoints } from './fracture.ts'
import { planFrom } from './structure-geometry.ts'
import type { StructureMaterial, StructurePiece, StructurePlan } from './structure-types.ts'

/**
 * Small parametric buildings made of real parts. Use them for tests, for
 * prototypes, and as examples of how a plan is put together. The base is at
 * y = 0 and the front faces -Z.
 */

type P3 = [number, number, number]
const UP = new Vector3(0, 1, 0)

/** Collects pieces. Everything is placed in the structure's own coordinates. */
export class PlanBuilder {
  readonly pieces: StructurePiece[] = []

  /** A box by center and full size. `rotation` is a quaternion, or a yaw in radians. */
  box(material: StructureMaterial, at: P3, size: P3, rotation: Quaternion | number = 0, anchored = false): this {
    const q = typeof rotation === 'number' ? new Quaternion().setFromAxisAngle(UP, rotation) : rotation
    this.pieces.push({
      shape: { kind: 'box', half: [size[0] / 2, size[1] / 2, size[2] / 2] },
      position: at,
      quaternion: q.toArray() as [number, number, number, number],
      volume: size[0] * size[1] * size[2],
      material,
      anchored,
    })
    return this
  }

  /** A straight member from one point to another. `width` is across, `depth` is up and down. */
  beam(material: StructureMaterial, from: P3, to: P3, width: number, depth: number, anchored = false): this {
    const a = new Vector3(...from)
    const along = new Vector3(...to).sub(a)
    const length = along.length()
    along.divideScalar(length)
    const side = new Vector3().crossVectors(Math.abs(along.y) > 0.95 ? new Vector3(0, 0, 1) : UP, along).normalize()
    const over = new Vector3().crossVectors(along, side)
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, over, along))
    return this.box(material, a.addScaledVector(along, length / 2).toArray(), [width, depth, length], q, anchored)
  }

  /** Any convex solid, given in the structure's coordinates. `yaw` turns its own axes, so that stone and wood grain follow a curved wall. */
  solid(material: StructureMaterial, s: ConvexSolid, yaw = 0, anchored = false): this {
    return this.hull(material, solidPoints(s), yaw, anchored)
  }
  hull(material: StructureMaterial, points: ArrayLike<number>, yaw = 0, anchored = false): this {
    const n = points.length / 3
    const c = new Vector3()
    for (let i = 0; i < points.length; i += 3) c.add(p.set(points[i], points[i + 1], points[i + 2]))
    c.divideScalar(n)
    const q = new Quaternion().setFromAxisAngle(UP, yaw)
    const back = q.clone().invert()
    const local = new Float32Array(points.length)
    for (let i = 0; i < points.length; i += 3)
      p.set(points[i], points[i + 1], points[i + 2])
        .sub(c)
        .applyQuaternion(back)
        .toArray(local, i)
    this.pieces.push({
      shape: { kind: 'hull', points: local },
      position: c.toArray(),
      quaternion: q.toArray() as [number, number, number, number],
      volume: 0,
      material,
      anchored,
    })
    return this
  }

  build(gap = 0.03): StructurePlan {
    return planFrom(this.pieces, gap)
  }
}
const p = new Vector3()

export interface TowerOptions {
  radius?: number
  height?: number
  /** Thickness of the wall. */
  thickness?: number
  top?: 'battlement' | 'roof' | 'open'
  door?: boolean
  seed?: number
  material?: StructureMaterial
}

/** A round stone tower with a door, arrow slits, timber floors, and a crown. */
export function towerPlan(o: TowerOptions = {}): StructurePlan {
  const { radius = 3, height = 13, thickness = 0.7, top = 'battlement', door = true, seed = 1, material = 'stone' } = o
  const rng = new Rng(seed)
  const b = new PlanBuilder()
  const inner = radius - thickness
  /** One block of a ring. Angle 0 faces -Z. */
  const block = (a0: number, a1: number, y0: number, y1: number, r0: number, r1: number, anchored = false, m = material) => {
    const pts: number[] = []
    for (const a of [a0, a1]) for (const y of [y0, y1]) for (const r of [r0, r1]) pts.push(Math.sin(a) * r, y, -Math.cos(a) * r)
    b.hull(m, pts, -(a0 + a1) / 2, anchored)
  }
  interface Hole {
    a: number
    half: number
    y0: number
    y1: number
  }
  const holes: Hole[] = []
  if (door) holes.push({ a: 0, half: 0.62 / radius, y0: 0, y1: 2.3 })
  for (let y = 3.4, k = 0; y < height - 2.2; y += 2.1, k++)
    holes.push({ a: (k * 2.2 + 1.7) % (Math.PI * 2), half: 0.17 / radius, y0: y, y1: y + 1.15 })

  let y = 0
  let course = 0
  const floors = [4.4, 8.6].filter((f) => f < height - 1.5)
  while (y < height - 0.05) {
    let h = y === 0 ? 0.55 : rng.range(0.38, 0.6)
    // Courses line up with the tops of openings, as a mason would make them.
    for (const w of holes) for (const edge of [w.y0, w.y1]) if (edge > y + 0.2 && edge < y + h + 0.22) h = edge - y
    if (height - (y + h) < 0.25) h = height - y
    const plinth = course < 2 ? 0.22 - course * 0.08 : 0
    const r1 = radius + plinth
    const count = Math.round((Math.PI * 2 * radius) / rng.range(0.85, 1.05))
    const cuts: number[] = []
    let sum = 0
    for (let i = 0; i < count; i++) {
      cuts.push(sum)
      sum += rng.range(0.72, 1.3)
    }
    const spin = rng.range(0, Math.PI * 2)
    const edges = cuts.map((c) => (c / sum) * Math.PI * 2 + spin)
    edges.push(edges[0] + Math.PI * 2)
    const open = holes.filter((w) => w.y0 < y + h - 0.02 && w.y1 > y + 0.02)
    const lintel = holes.filter((w) => Math.abs(w.y1 - y) < 0.02)
    for (const w of lintel) {
      const extra = 0.34 / radius
      block(w.a - w.half - extra, w.a + w.half + extra, y, y + h, inner, r1 + 0.05)
    }
    const gaps = [
      ...open.map((w) => [w.a - w.half, w.a + w.half]),
      ...lintel.map((w) => [w.a - w.half - 0.34 / radius, w.a + w.half + 0.34 / radius]),
    ]
    for (let i = 0; i < count; i++) {
      let parts = [[edges[i], edges[i + 1]]]
      for (const [g0, g1] of gaps)
        parts = parts.flatMap(([a0, a1]) => {
          const turn = Math.PI * 2 * Math.round(((a0 + a1) / 2 - (g0 + g1) / 2) / (Math.PI * 2))
          const [s, e] = [g0 + turn, g1 + turn]
          if (e <= a0 || s >= a1) return [[a0, a1]]
          return [
            [a0, Math.min(a1, s)],
            [Math.max(a0, e), a1],
          ]
        })
      for (const [a0, a1] of parts) if (a1 - a0 > 0.07 / radius) block(a0, a1, y, y + h, inner, r1 + rng.range(-0.02, 0.03), course === 0)
    }
    y += h
    course++
  }

  for (const f of floors) {
    // Beams rest on ledges in the wall, so they reach a little way into it.
    const n = 4
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * 2 * inner * 0.92
      const half = Math.sqrt(Math.max(0, inner ** 2 - x * x)) + 0.12
      b.beam('wood', [x, f, -half], [x, f, half], 0.2, 0.26)
    }
    const planks = Math.round((inner * 2) / 0.42)
    for (let i = 0; i < planks; i++) {
      const z = ((i + 0.5) / planks - 0.5) * 2 * inner
      const half = Math.sqrt(Math.max(0, inner ** 2 - (Math.abs(z) + 0.2) ** 2)) - 0.04
      if (half > 0.4) b.box('wood', [0, f + 0.155, z], [half * 2, 0.05, (inner * 2) / planks - 0.02])
    }
  }

  if (top === 'battlement') {
    const n = 14
    const out = radius + 0.34
    for (let i = 0; i < n * 2; i++)
      block((i / n / 2) * Math.PI * 2, ((i + 1) / n / 2) * Math.PI * 2, height, height + 0.34, inner + 0.05, out)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      const w = Math.PI / n
      block(a, a + w * 2, height + 0.34, height + 0.9, out - 0.42, out)
      block(a + w * 0.45, a + w * 1.55, height + 0.9, height + 1.65, out - 0.42, out)
    }
  } else if (top === 'roof') {
    const n = 14
    const eave = radius + 0.4
    const foot = height + 0.24
    const pitch = 1.75
    for (let i = 0; i < n; i++)
      block((i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2, height, foot, radius - 0.42, radius - 0.06, false, 'wood')
    // The rafters rest on that ring and hang over the wall.
    const at = (a: number, r: number, lift = 0): P3 => [Math.sin(a) * r, foot + 0.06 + (radius - 0.24 - r) * pitch + lift, -Math.cos(a) * r]
    const peak = at(0, 0)[1]
    b.hull('wood', disc(0.24, peak - 0.9, peak + 0.7, 8))
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2
      b.beam('wood', at(a, eave * 0.97), at(a, 0.2), 0.14, 0.18)
    }
    // Courses of slate, thin wedges lying on the rafters.
    const rows = 7
    for (let j = 0; j < rows; j++) {
      const r0 = eave * (1 - j / rows) + 0.05
      const r1 = eave * (1 - (j + 1) / rows) - 0.03
      const m = Math.max(7, Math.round((Math.PI * 2 * r0) / 0.95))
      const spin = rng.float()
      for (let i = 0; i < m; i++) {
        const [a0, a1] = [((i + spin) / m) * Math.PI * 2, ((i + 1 + spin) / m) * Math.PI * 2]
        const pts: number[] = []
        for (const a of [a0 + 0.006, a1 - 0.006])
          for (const r of [r0, Math.max(0.04, r1)]) pts.push(...at(a, r, 0.16), ...at(a, r, 0.24 + (r === r0 ? 0.05 : 0)))
        b.hull('tile', pts, -(a0 + a1) / 2)
      }
    }
  }
  return b.build(0.04)
}

function disc(r: number, y0: number, y1: number, n: number): number[] {
  const pts: number[] = []
  for (let i = 0; i < n; i++)
    for (const y of [y0, y1]) pts.push(Math.cos((i / n) * Math.PI * 2) * r, y, Math.sin((i / n) * Math.PI * 2) * r)
  return pts
}

export interface WallOptions {
  length?: number
  height?: number
  thickness?: number
  material?: StructureMaterial
  seed?: number
}

/** A straight masonry wall along X. */
export function wallPlan(o: WallOptions = {}): StructurePlan {
  const { length = 8, height = 3, thickness = 0.55, material = 'stone', seed = 1 } = o
  const rng = new Rng(seed)
  const b = new PlanBuilder()
  let y = 0
  let course = 0
  while (y < height - 0.05) {
    let h = rng.range(0.32, 0.52)
    if (height - (y + h) < 0.25) h = height - y
    let x = -length / 2
    let first = true
    while (x < length / 2 - 0.01) {
      let w = rng.range(0.55, 1.15) * (first && course % 2 ? 0.55 : 1)
      if (length / 2 - (x + w) < 0.4) w = length / 2 - x
      b.box(material, [x + w / 2, y + h / 2, rng.range(-0.015, 0.015)], [w, h, thickness], 0, course === 0)
      x += w
      first = false
    }
    y += h
    course++
  }
  return b.build()
}

export interface HouseOptions {
  /** Along the ridge, X. */
  length?: number
  depth?: number
  /** Height of the walls. */
  walls?: number
  roof?: 'thatch' | 'tile'
  chimney?: boolean
  seed?: number
}

/** A timber-framed house: stone footing, posts and braces, plaster infill, rafters, roof, and chimney. */
export function housePlan(o: HouseOptions = {}): StructurePlan {
  const { length = 8.4, depth = 6, walls = 3, roof = 'thatch', chimney = true, seed = 1 } = o
  const rng = new Rng(seed)
  const b = new PlanBuilder()
  const T = 0.22
  const X = length / 2
  const Z = depth / 2
  const base = 0.5
  const eave = base + walls
  const pitch = 0.98
  const ridge = eave + Z * pitch

  // Footing.
  const course = (x0: number, x1: number, z: number, across: boolean) => {
    let x = x0
    while (x < x1 - 0.01) {
      let w = rng.range(0.7, 1.2)
      if (x1 - (x + w) < 0.45) w = x1 - x
      const c = x + w / 2
      b.box('stone', across ? [c, base / 2, z] : [z, base / 2, c], across ? [w, base, 0.42] : [0.42, base, w], 0, true)
      x += w
    }
  }
  for (const s of [-1, 1]) {
    course(-X - 0.21, X + 0.21, s * Z, true)
    course(-Z + 0.21, Z - 0.21, s * X, false)
  }

  // Frame.
  const bays = Math.max(2, Math.round(length / 2.1))
  const cross = Math.max(2, Math.round(depth / 2.1))
  const postX = Array.from({ length: bays + 1 }, (_, i) => -X + (i / bays) * length)
  const postZ = Array.from({ length: cross + 1 }, (_, i) => -Z + (i / cross) * depth)
  const sill = base + T / 2
  const plate = eave - T / 2
  const low = base + T
  const high = eave - T
  for (const s of [-1, 1]) {
    for (let i = 0; i < bays; i++) {
      b.beam('wood', [postX[i], sill, s * Z], [postX[i + 1], sill, s * Z], T, T)
      b.beam('wood', [postX[i], plate, s * Z], [postX[i + 1], plate, s * Z], T, T)
    }
    for (let i = 0; i < cross; i++) {
      const z0 = postZ[i] + (i === 0 ? T / 2 : 0)
      const z1 = postZ[i + 1] - (i === cross - 1 ? T / 2 : 0)
      b.beam('wood', [s * X, sill, z0], [s * X, sill, z1], T, T)
      b.beam('wood', [s * X, plate, z0], [s * X, plate, z1], T, T)
    }
  }
  const post = (x: number, z: number) => b.box('wood', [x, (low + high) / 2, z], [T, high - low, T])
  for (const x of postX) for (const s of [-1, 1]) post(x, s * Z)
  for (const z of postZ.slice(1, -1)) for (const s of [-1, 1]) post(s * X, z)

  // Walls between the posts: a rail, plaster panels, a door, and windows.
  const mid = low + (high - low) * 0.42
  const bay = (at: number, u0: number, u1: number, across: boolean, kind: 'panel' | 'door' | 'window' | 'brace') => {
    const [a, c] = [u0 + T / 2, u1 - T / 2]
    const w = c - a
    const place = (u: number, y: number, wide: number, tall: number, thick: number, m: StructureMaterial) =>
      b.box(m, across ? [u, y, at] : [at, y, u], across ? [wide, tall, thick] : [thick, tall, wide])
    if (kind === 'door') {
      place((a + c) / 2, high - 0.32, w, 0.64, 0.12, 'plaster')
      place((a + c) / 2, high - 0.72, w, 0.16, T * 0.8, 'wood')
      const leaf = Math.min(1.1, w)
      place(a + leaf / 2, (low + high - 0.8) / 2, leaf, high - 0.8 - low, 0.08, 'wood')
      if (w - leaf > 0.12) place((a + leaf + c) / 2, (low + high - 0.8) / 2, w - leaf, high - 0.8 - low, 0.12, 'plaster')
      return
    }
    place((a + c) / 2, mid, w, 0.16, T * 0.8, 'wood')
    if (kind === 'brace') {
      const [lo, hi] = [low, mid - 0.08]
      const up = across ? ([a + 0.06, lo + 0.06, at] as P3) : ([at, lo + 0.06, a + 0.06] as P3)
      const to = across ? ([c - 0.06, hi - 0.06, at] as P3) : ([at, hi - 0.06, c - 0.06] as P3)
      b.beam('wood', up, to, T * 0.72, 0.15)
    }
    place((a + c) / 2, (low + mid - 0.08) / 2, w, mid - 0.08 - low, 0.11, 'plaster')
    const [y0, y1] = [mid + 0.08, high]
    if (kind === 'window') {
      const hole = Math.min(0.8, w * 0.5)
      const side = (w - hole) / 2
      place(a + side / 2, (y0 + y1) / 2, side, y1 - y0, 0.11, 'plaster')
      place(c - side / 2, (y0 + y1) / 2, side, y1 - y0, 0.11, 'plaster')
      place((a + c) / 2, y1 - 0.2, hole, 0.4, 0.11, 'plaster')
      place((a + c) / 2, (y0 + y1 - 0.4) / 2, hole, y1 - y0 - 0.4, 0.03, 'glass')
    } else place((a + c) / 2, (y0 + y1) / 2, w, y1 - y0, 0.11, 'plaster')
  }
  const door = Math.floor(bays / 2)
  for (let i = 0; i < bays; i++) {
    bay(-Z, postX[i], postX[i + 1], true, i === door ? 'door' : i === 0 || i === bays - 1 ? 'brace' : 'window')
    bay(Z, postX[i], postX[i + 1], true, i % 2 ? 'window' : 'brace')
  }
  for (let i = 0; i < cross; i++) for (const s of [-1, 1]) bay(s * X, postZ[i], postZ[i + 1], false, i === 1 ? 'window' : 'brace')

  // Ties across the house, then rafters up to the ridge.
  for (const x of postX) {
    b.beam('wood', [x, eave + 0.1, -Z - 0.12], [x, eave + 0.1, Z + 0.12], T * 0.9, 0.2)
    if (x !== postX[0] && x !== postX[bays]) b.box('wood', [x, (eave + 0.2 + ridge - 0.22) / 2, 0], [T * 0.8, ridge - 0.42 - eave, T * 0.8])
  }
  for (let i = 0; i < bays; i++) b.beam('wood', [postX[i], ridge - 0.12, 0], [postX[i + 1], ridge - 0.12, 0], 0.18, 0.2)
  const over = 0.55
  const slope = Math.atan(pitch)
  const pairs = bays * 2
  for (let i = 0; i <= pairs; i++) {
    const x = -X + (i / pairs) * length
    for (const s of [-1, 1])
      b.beam('wood', [x, eave + 0.08 - over * pitch * 0.8, s * (Z + over * 0.8)], [x, ridge + 0.08 - 0.07 * pitch, s * 0.07], 0.13, 0.17)
  }

  // Roof cover, laid in overlapping courses.
  const cols = Math.round((length + over * 1.6) / (roof === 'thatch' ? 1.25 : 0.95))
  const rows = roof === 'thatch' ? 5 : 7
  const thick = roof === 'thatch' ? 0.3 : 0.07
  const long = (Z + over) / Math.cos(slope)
  const full = length + over * 1.6
  for (const s of [-1, 1]) {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), s * slope)
    const out = new Vector3(0, 1, 0).applyQuaternion(q)
    const down = new Vector3(0, 0, s).applyQuaternion(q)
    for (let j = 0; j < rows; j++) {
      const shift = j % 2 ? 0.5 : 0
      for (let i = 0; i < cols + (shift ? 1 : 0); i++) {
        const x0 = Math.max(0, (i - shift) / cols)
        const x1 = Math.min(1, (i + 1 - shift) / cols)
        const c = new Vector3((x0 + x1) / 2 - 0.5, 0, 0).multiplyScalar(full)
        c.y = ridge + 0.2
        c.addScaledVector(down, ((j + 0.5) / rows) * long).addScaledVector(out, thick / 2 + (rows - j) * 0.004)
        b.box(roof, c.toArray(), [(x1 - x0) * full - 0.012, thick, long / rows + 0.02], q)
      }
    }
  }
  // Ridge cap: wedges that straddle the top.
  const crest = ridge + 0.2 + thick / Math.cos(slope)
  for (let i = 0; i < cols; i++) {
    const pts: number[] = []
    for (const e of [i, i + 1]) {
      const x = (e / cols - 0.5) * full + (e === i ? 0.006 : -0.006)
      pts.push(x, crest + thick * 0.5 + 0.03, 0)
      for (const z of [-0.34, 0.34]) pts.push(x, crest - 0.34 * pitch + 0.05, z, x, crest - 0.34 * pitch - 0.03, z)
    }
    b.hull(roof, pts)
  }

  // Gable boards, cut to the slope of the roof.
  const boards = Math.round((depth - 0.4) / 0.42)
  for (const s of [-1, 1])
    for (let i = 0; i < boards; i++) {
      const w = (depth - 0.4) / boards
      const z = -Z + 0.2 + (i + 0.5) * w
      const foot = eave + 0.2
      let solid: ConvexSolid | null = shift(boxSolid(0.035, (ridge - foot) / 2, w / 2 - 0.006), s * X, (foot + ridge) / 2, z)
      const n = hypot(1, pitch)
      for (const t of [-1, 1]) if (solid) solid = clip(solid, 0, 1 / n, (t * pitch) / n, (ridge - 0.12) / n, INNER)
      if (solid) b.solid('wood', solid)
    }

  if (chimney) {
    const x = X + 0.62
    let y = 0
    let k = 0
    const topY = ridge + 1.3
    while (y < topY - 0.05) {
      const h = Math.min(rng.range(0.36, 0.5), topY - y)
      const w = y < 2.2 ? 1.5 : y < 3 ? 1.15 : 0.8
      const d = y < 3 ? 0.8 : 0.72
      const cx = x - (0.8 - d) / 2
      if (k % 2) for (const s of [-1, 1]) b.box('stone', [cx, y + h / 2, (s * w) / 4], [d, h, w / 2], 0, y === 0)
      else {
        const cut = rng.range(-0.12, 0.12) * w
        for (const s of [-1, 1]) b.box('stone', [cx + (s * d) / 4, y + h / 2, 0], [d / 2, h, w - Math.abs(cut) * 0.1], 0, y === 0)
      }
      y += h
      k++
    }
  }
  return b.build(0.05)
}

function shift(s: ConvexSolid, x: number, y: number, z: number): ConvexSolid {
  return {
    faces: s.faces.map((f) => ({
      ...f,
      d: f.d + f.nx * x + f.ny * y + f.nz * z,
      loop: f.loop.map((v, i) => v + (i % 3 === 0 ? x : i % 3 === 1 ? y : z)),
    })),
  }
}
