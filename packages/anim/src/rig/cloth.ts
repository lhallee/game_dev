import { lerp, smoothstep } from '@gf/core'
import { type Quaternion, Vector3 } from 'three'
import { B, bone, SIDES } from '../bones.ts'
import type { Body } from '../model/body.ts'
import { strongest } from '../model/mesh.ts'
import { type ColliderGroup, offSheet, type Padding, type Sheet } from '../model/sheet.ts'
import { qBetween, qInvMul, qLerp, qMul, qRot } from './quat.ts'
import { type Rig, writeMatrix } from './skeleton.ts'

/** A capsule that cloth and hair can't enter, fixed to one or two bones. */
export interface BodyCollider {
  group: ColliderGroup
  /** Bone and offset of each end, in the bone's own space with rotations at rest. */
  a: number
  ao: readonly [number, number, number]
  b: number
  bo: readonly [number, number, number]
  ra: number
  rb: number
}

const GROUPS: readonly ColliderGroup[] = ['head', 'torso', 'arms', 'legs']
const ARMS = 1 << GROUPS.indexOf('arms')

/** Capsules that follow a person's shape. */
export function bodyColliders(body: Body, worn: Padding): BodyCollider[] {
  const k = body.k
  const j = body.joints
  const out: BodyCollider[] = []
  const rel = (b: number, x: number, y: number, z: number) => [x - j[b].x, y - j[b].y, z - j[b].z] as const
  const hh = body.headHeight
  const top = body.height
  out.push(
    {
      group: 'head',
      a: B.head,
      ao: rel(B.head, 0, top - hh * 0.42, 0.012 * k),
      b: B.head,
      bo: rel(B.head, 0, top - hh * 0.36, 0.022 * k),
      ra: hh * 0.385,
      rb: hh * 0.385,
    },
    { group: 'torso', a: B.neck, ao: [0, 0, 0], b: B.head, bo: [0, 0, 0], ra: body.neckRadius(0.2), rb: body.neckRadius(1) },
  )
  // Two rounded columns side by side make the flat, wide shape of a chest.
  const back = (y: number) => body.torso(y, 0).z
  const front = (y: number) => body.torso(y, Math.PI).z
  const wide = (y: number) => body.torso(y, Math.PI / 2).x
  const slice = (y: number, clothes = worn.torso) => {
    const r = ((back(y) - front(y)) / 2) * 0.97 + clothes
    return { r, z: (back(y) + front(y)) / 2, x: Math.max(0, wide(y) + clothes - r) }
  }
  const hip = slice(body.torsoY(0.06))
  const mid = slice(body.torsoY(0.36))
  const chest = slice(body.torsoY(0.76))
  for (const s of [-1, 1]) {
    out.push(
      {
        group: 'torso',
        a: B.hips,
        ao: rel(B.hips, s * hip.x, body.torsoY(0.02), hip.z),
        b: B.spine,
        bo: rel(B.spine, s * mid.x, body.torsoY(0.36), mid.z),
        ra: hip.r,
        rb: mid.r,
      },
      {
        group: 'torso',
        a: B.spine,
        ao: rel(B.spine, s * mid.x, body.torsoY(0.36), mid.z),
        b: B.upperChest,
        bo: rel(B.upperChest, s * chest.x, body.torsoY(0.78), chest.z),
        ra: mid.r,
        rb: chest.r,
      },
    )
  }
  // The seat. Someone who bends pushes a tunic out between the legs, too.
  const seat = slice(j[B.leftUpperLeg].y, worn.legs)
  const across = Math.abs(j[B.leftUpperLeg].x) * 0.7
  out.push({
    group: 'legs',
    a: B.hips,
    ao: rel(B.hips, -across, j[B.leftUpperLeg].y, seat.z),
    b: B.hips,
    bo: rel(B.hips, across, j[B.leftUpperLeg].y, seat.z),
    ra: seat.r,
    rb: seat.r,
  })
  for (const s of SIDES) {
    const arm = (t: number) => (body.armShape(t).across + body.armShape(t).deep) / 2 + worn.arms
    // A little thicker than the leg, because cloth is flat between its points.
    const leg = (t: number) => ((body.legShape(t).across + body.legShape(t).deep) / 2) * 1.1 + 0.004 * k + worn.legs
    out.push(
      { group: 'torso', a: bone(s, 'Shoulder'), ao: [0, 0, 0], b: bone(s, 'UpperArm'), bo: [0, 0, 0], ra: arm(0.1) * 0.9, rb: arm(0.1) },
      { group: 'arms', a: bone(s, 'UpperArm'), ao: [0, 0, 0], b: bone(s, 'LowerArm'), bo: [0, 0, 0], ra: arm(0.1), rb: arm(1) },
      { group: 'arms', a: bone(s, 'LowerArm'), ao: [0, 0, 0], b: bone(s, 'Hand'), bo: [0, 0, 0], ra: arm(1), rb: arm(1.9) },
      {
        group: 'legs',
        a: bone(s, 'UpperLeg'),
        ao: [0, -0.02 * k, 0],
        b: bone(s, 'LowerLeg'),
        bo: [0, 0, 0],
        ra: leg(0.1) + 0.014 * k,
        rb: leg(0.95),
      },
      { group: 'legs', a: bone(s, 'LowerLeg'), ao: [0, 0, 0], b: bone(s, 'Foot'), bo: [0, 0, 0], ra: leg(1.1), rb: leg(1.95) },
    )
  }
  return out
}

/** Wind velocity at a place, in m/s. */
export type WindAt = (x: number, z: number, out: { x: number; z: number }) => void

const STEP = 1 / 90
const G = 9.81

const wind = { x: 0, z: 0 }
const tq = new Float64Array(8)
const tv = new Float64Array(6)
const way = new Float64Array(4)

interface Strip {
  start: number
  cols: number
  rows: number
  closed: boolean
  sheet: Sheet
  mask: number
  phase: number
  /** A skirt: hangs from the hips and goes around the legs. */
  drapes: boolean
  /** Strips it hangs over, and how far off each row of theirs it stays, in meters. */
  over: { base: Strip; lift: readonly number[] }[]
}

/**
 * Hair, cloaks, skirts, and straps in motion. Each sheet is a grid of points
 * pulled by gravity, wind, and its own stiffness, and pushed out of the body.
 *
 * Points live in world space at double precision, so they trail behind a
 * running character on their own and never notice the render origin moving.
 */
export class Cloth {
  /** Multiplies the wind. */
  windScale = 1
  private readonly strips: Strip[] = []
  private readonly n: number
  private readonly pos: Float64Array
  private readonly prev: Float64Array
  private readonly goal: Float64Array
  private readonly goalWas: Float64Array
  /** How much each point of a skirt was pushed out by the legs. */
  private readonly pushed: Float64Array
  private readonly bind: Float64Array
  private readonly normal: Float64Array
  private readonly len: Float64Array
  /** Distance to the farther neighbor across the cloth. */
  private readonly gap: Float64Array
  /** Turn of each segment away from its bind pose, in world space. */
  private readonly rot: Float64Array
  private readonly anchorRot: Float64Array
  private readonly anchorWas: Float64Array
  private readonly colliders: readonly BodyCollider[]
  private readonly capsules: Float64Array
  private readonly capsulesWas: Float64Array
  /** Where the capsules are during a substep, on the way from one frame to the next. */
  private readonly caps: Float64Array
  /** How cloth near each leg is turned, in world space. */
  private readonly swung: Float64Array
  private readonly at = new Float64Array(3)
  private fresh = true
  private h = STEP
  private time = 0

  constructor(sheets: readonly Sheet[], colliders: readonly BodyCollider[], center: { x: number; z: number } = { x: 0, z: 0 }) {
    let n = 0
    sheets.forEach((s, i) => {
      this.strips.push({
        start: n,
        cols: s.cols,
        rows: s.rows,
        closed: s.closed,
        sheet: s,
        mask: s.avoid.reduce((m, g) => m | (1 << GROUPS.indexOf(g)), 0),
        phase: i * 1.7,
        drapes: s.cols > 2 && s.avoid.includes('legs') && strongest(s.anchor[0])[0][0] === B.hips,
        over: this.strips.flatMap((base) => (s.over ?? []).filter((o) => o.sheet === base.sheet).map(({ lift }) => ({ base, lift }))),
      })
      n += s.points.length
    })
    this.n = n
    this.pos = new Float64Array(n * 3)
    this.prev = new Float64Array(n * 3)
    this.goal = new Float64Array(n * 3)
    this.goalWas = new Float64Array(n * 3)
    this.pushed = new Float64Array(n)
    this.bind = new Float64Array(n * 3)
    this.normal = new Float64Array(n * 3)
    this.len = new Float64Array(n)
    this.gap = new Float64Array(n)
    this.rot = new Float64Array(n * 4)
    this.colliders = colliders
    this.capsules = new Float64Array(colliders.length * 6)
    this.capsulesWas = new Float64Array(colliders.length * 6)
    this.caps = new Float64Array(colliders.length * 6)
    this.swung = new Float64Array(colliders.length * 4)
    let columns = 0
    for (const { start, cols, rows, closed, sheet } of this.strips) {
      columns += cols
      for (const [i, p] of sheet.points.entries()) p.toArray(this.bind as unknown as number[], (start + i) * 3)
      const b = this.bind
      for (let r = 0; r <= rows; r++)
        for (let c = 0; c < cols; c++) {
          const i = start + r * cols + c
          if (r > 0)
            this.len[i] = Math.hypot(
              b[i * 3] - b[(i - cols) * 3],
              b[i * 3 + 1] - b[(i - cols) * 3 + 1],
              b[i * 3 + 2] - b[(i - cols) * 3 + 2],
            )
          // Which way is out: across the cloth for sheets, away from the body's axis for a lock of hair.
          let nx = b[i * 3] - center.x
          let ny = 0
          let nz = b[i * 3 + 2] - center.z
          if (cols > 2) {
            const c0 = closed ? (c + cols - 1) % cols : Math.max(0, c - 1)
            const c1 = closed ? (c + 1) % cols : Math.min(cols - 1, c + 1)
            for (const o of [c0, c1]) {
              const e = (start + r * cols + o) * 3
              this.gap[i] = Math.max(this.gap[i], Math.hypot(b[e] - b[i * 3], b[e + 1] - b[i * 3 + 1], b[e + 2] - b[i * 3 + 2]))
            }
            const r0 = Math.max(0, r - 1)
            const r1 = Math.min(rows, r + 1)
            const at = (rr: number, cc: number, k: number) => b[(start + rr * cols + cc) * 3 + k]
            const ax = at(r, c1, 0) - at(r, c0, 0)
            const ay = at(r, c1, 1) - at(r, c0, 1)
            const az = at(r, c1, 2) - at(r, c0, 2)
            const dx = at(r1, c, 0) - at(r0, c, 0)
            const dy = at(r1, c, 1) - at(r0, c, 1)
            const dz = at(r1, c, 2) - at(r0, c, 2)
            const x = ay * dz - az * dy
            const y = az * dx - ax * dz
            const z = ax * dy - ay * dx
            const s = x * nx + z * nz < 0 ? -1 : 1
            nx = x * s
            ny = y * s
            nz = z * s
          }
          const l = Math.hypot(nx, ny, nz) || 1
          this.normal[i * 3] = nx / l
          this.normal[i * 3 + 1] = ny / l
          this.normal[i * 3 + 2] = nz / l
        }
    }
    this.anchorRot = new Float64Array(columns * 4)
    this.anchorWas = new Float64Array(columns * 4)
  }

  get count() {
    return this.n
  }

  /** Forget all motion. The next step starts from the rest shape. */
  reset() {
    this.fresh = true
  }

  /**
   * Move forward `dt` seconds and write the bones. `at` and `turn` place the
   * character in the world. `floor` is a height nothing falls below.
   */
  step(rig: Rig, at: Vector3, turn: Quaternion, dt: number, windAt?: WindAt, floor = -Infinity) {
    if (this.n === 0) return
    this.aim(rig, at, turn)
    const jump = Math.hypot(at.x - this.at[0], at.y - this.at[1], at.z - this.at[2])
    this.at[0] = at.x
    this.at[1] = at.y
    this.at[2] = at.z
    if (this.fresh) {
      this.pos.set(this.goal)
      this.prev.set(this.goal)
      this.goalWas.set(this.goal)
      this.anchorWas.set(this.anchorRot)
      this.capsulesWas.set(this.capsules)
      this.fresh = false
    } else if (jump > 3 + dt * 60) {
      // Teleported: bring everything along in its current shape, at rest.
      for (let i = 0; i < this.pos.length; i++) {
        this.pos[i] += this.goal[i] - this.goalWas[i]
        this.prev[i] = this.pos[i]
      }
      this.goalWas.set(this.goal)
      this.capsulesWas.set(this.capsules)
      this.anchorWas.set(this.anchorRot)
    }
    wind.x = 0
    wind.z = 0
    windAt?.(at.x, at.z, wind)
    // Past a tenth of a second, slowing down looks better than catching up.
    const total = Math.min(dt, 0.1)
    if (total > 0) {
      const steps = Math.ceil(total / STEP - 1e-6)
      const h = total / steps
      for (let s = 1; s <= steps; s++) this.substep(h, dt, s / steps, floor)
    }
    this.goalWas.set(this.goal)
    this.anchorWas.set(this.anchorRot)
    this.capsulesWas.set(this.capsules)
    this.turnSegments(1)
    this.write(rig, at, turn)
  }

  /** Place everything rigidly, with no simulation. For distant characters. */
  rest(rig: Rig, at: Vector3, turn: Quaternion) {
    if (this.n === 0) return
    this.aim(rig, at, turn)
    this.pos.set(this.goal)
    this.fresh = true
    this.turnSegments(1)
    this.write(rig, at, turn)
  }

  /** Where the body would carry each point if it were stiff, and where the colliders are. */
  private aim(rig: Rig, at: Vector3, turn: Quaternion) {
    const { bindQ, bindP } = rig.shape
    const { q, p } = rig
    const { goal, bind, anchorRot } = this
    const world = [turn.x, turn.y, turn.z, turn.w]
    let column = 0
    for (const { start, cols, rows, sheet } of this.strips) {
      for (let c = 0; c < cols; c++, column++) {
        const skin = sheet.anchor[c] ?? sheet.anchor[0]
        let first = true
        let sum = 0
        for (let r = 0; r <= rows; r++) for (let k = 0; k < 3; k++) goal[(start + r * cols + c) * 3 + k] = 0
        for (const [b, w] of skin) {
          tq[0] = -bindQ[b * 4]
          tq[1] = -bindQ[b * 4 + 1]
          tq[2] = -bindQ[b * 4 + 2]
          tq[3] = bindQ[b * 4 + 3]
          qMul(tq, 0, q, b * 4, tq, 0)
          sum += w
          if (first) for (let k = 0; k < 4; k++) anchorRot[column * 4 + k] = tq[k]
          else qLerp(anchorRot, column * 4, anchorRot, column * 4, tq, 0, w / sum)
          first = false
          for (let r = 0; r <= rows; r++) {
            const i = (start + r * cols + c) * 3
            qRot(tv, 0, tq, 0, bind[i] - bindP[b * 3], bind[i + 1] - bindP[b * 3 + 1], bind[i + 2] - bindP[b * 3 + 2])
            goal[i] += (tv[0] + p[b * 3]) * w
            goal[i + 1] += (tv[1] + p[b * 3 + 1]) * w
            goal[i + 2] += (tv[2] + p[b * 3 + 2]) * w
          }
        }
        qMul(anchorRot, column * 4, world, 0, anchorRot, column * 4)
        for (let r = 0; r <= rows; r++) {
          const i = (start + r * cols + c) * 3
          qRot(tv, 0, world, 0, goal[i], goal[i + 1], goal[i + 2])
          goal[i] = tv[0] + at.x
          goal[i + 1] = tv[1] + at.y
          goal[i + 2] = tv[2] + at.z
        }
      }
    }
    this.colliders.forEach((c, i) => {
      if (c.group === 'legs') {
        for (let k = 0; k < 3; k++) tq[k] = -bindQ[c.a * 4 + k]
        tq[3] = bindQ[c.a * 4 + 3]
        qMul(tq, 0, q, c.a * 4, tq, 0)
        // Between the hips and the leg. Follow the leg all the way, and cloth would ride up over a lifted knee.
        for (let k = 0; k < 3; k++) tq[4 + k] = -bindQ[B.hips * 4 + k]
        tq[7] = bindQ[B.hips * 4 + 3]
        qMul(tq, 4, q, B.hips * 4, tq, 4)
        qLerp(tq, 0, tq, 4, tq, 0, 0.5)
        qMul(this.swung, i * 4, world, 0, tq, 0)
      }
      for (const [b, o, k] of [
        [c.a, c.ao, 0],
        [c.b, c.bo, 3],
      ] as const) {
        qRot(tv, 0, q, b * 4, o[0], o[1], o[2])
        qRot(tv, 0, world, 0, tv[0] + p[b * 3], tv[1] + p[b * 3 + 1], tv[2] + p[b * 3 + 2])
        this.capsules[i * 6 + k] = tv[0] + at.x
        this.capsules[i * 6 + k + 1] = tv[1] + at.y
        this.capsules[i * 6 + k + 2] = tv[2] + at.z
      }
    })
    for (const strip of this.strips) if (strip.drapes) this.drape(strip, rig, world)
  }

  /**
   * Work out where a skirt hangs for this pose, from scratch: straight down
   * from the hips, then out around each leg. Cloth simulated on its own can
   * end up on the wrong side of a fast leg and stay there. Pulling it toward
   * this shape always brings it back.
   */
  private drape(s: Strip, rig: Rig, world: number[]) {
    const { goal, bind, normal, len, gap, pushed, colliders, capsules, swung } = this
    const { start, cols, rows, closed, sheet } = s
    // Upright hips let it hang to the ground. Tumbling ones carry it along.
    qMul(tq, 0, world, 0, rig.q, B.hips * 4)
    qRot(tv, 0, tq, 0, 0, 1, 0)
    const upright = 0.75 * smoothstep(0.1, 0.7, tv[1])
    qBetween(tq, 4, tv[0], tv[1], tv[2], 0, 1, 0)
    qMul(tq, 4, tq, 4, tq, 0)
    qLerp(tq, 4, tq, 0, tq, 4, upright)
    for (let c = 0; c < cols; c++) pushed[start + c] = 0
    for (let r = 1; r <= rows; r++) {
      const radius = sheet.feel.radius + (sheet.room?.[r] ?? 0)
      for (let c = 0; c < cols; c++) {
        const id = start + r * cols + c
        const i = id * 3
        const u = i - cols * 3
        qRot(tv, 0, tq, 4, bind[i] - bind[u], bind[i + 1] - bind[u + 1], bind[i + 2] - bind[u + 2])
        goal[i] = goal[u] + tv[0]
        goal[i + 1] = goal[u + 1] + tv[1]
        goal[i + 2] = goal[u + 2] + tv[2]
        pushed[id] = pushed[id - cols] * 0.6
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < colliders.length; k++) {
            if (colliders[k].group !== 'legs') continue
            const a = k * 6
            const go = this.clear(
              goal,
              i,
              capsules[a],
              capsules[a + 1],
              capsules[a + 2],
              capsules[a + 3],
              capsules[a + 4],
              capsules[a + 5],
              colliders[k],
              radius,
              gap[id],
              swung,
              k * 4,
              normal,
            )
            pushed[id] += go
          }
          this.length(i, u, len[id], goal)
        }
      }
      // Cloth between a leg and its neighbors is pulled out with it.
      for (let pass = 0; pass < 3; pass++)
        for (let c = 0; c < (closed ? cols : cols - 1); c++) {
          const ia = start + r * cols + c
          const ib = start + r * cols + ((c + 1) % cols)
          const a = ia * 3
          const b = ib * 3
          const dx = goal[b] - goal[a]
          const dy = goal[b + 1] - goal[a + 1]
          const dz = goal[b + 2] - goal[a + 2]
          const d = Math.hypot(dx, dy, dz) || 1e-6
          const most = Math.hypot(bind[b] - bind[a], bind[b + 1] - bind[a + 1], bind[b + 2] - bind[a + 2]) * 1.08
          if (d <= most) continue
          const k = (d - most) / d
          // The one that wasn't pushed follows the one that was.
          const wa = (pushed[ib] + 0.01) / (pushed[ia] + pushed[ib] + 0.02)
          goal[a] += dx * k * wa
          goal[a + 1] += dy * k * wa
          goal[a + 2] += dz * k * wa
          goal[b] -= dx * k * (1 - wa)
          goal[b + 1] -= dy * k * (1 - wa)
          goal[b + 2] -= dz * k * (1 - wa)
        }
    }
  }

  /**
   * Hold a point of a skirt on the outer side of a leg. Points are farther
   * apart than a leg is thick, so one could slip out between two of them;
   * this moves a whole stretch of cloth as wide as `w`. Returns how far.
   */
  private clear(
    o: Float64Array,
    i: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    col: BodyCollider,
    radius: number,
    w: number,
    turn: Float64Array,
    ti: number,
    normal: Float64Array,
  ): number {
    bx -= ax
    by -= ay
    bz -= az
    const px = o[i] - ax
    const py = o[i + 1] - ay
    const pz = o[i + 2] - az
    const l2 = bx * bx + by * by + bz * bz
    const s = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / l2))
    const rad = col.ra + (col.rb - col.ra) * s + radius
    const ox = px - bx * s
    const oy = py - by * s
    const oz = pz - bz * s
    const d2 = ox * ox + oy * oy + oz * oz
    qRot(tv, 3, turn, ti, normal[i], normal[i + 1], normal[i + 2])
    const out = ox * tv[3] + oy * tv[4] + oz * tv[5]
    // Past the end of this bone, the next one takes over.
    const over = s >= 1 ? Math.abs(ox * bx + oy * by + oz * bz) / Math.sqrt(l2) : 0
    const side = Math.sqrt(Math.max(0, d2 - out * out)) + over
    const past = Math.max(0, side - w * 0.5) / (w * 0.5 + 1e-6)
    const least = rad * (1 - 0.95 * past * past)
    if (past >= 1 || out >= least) return 0
    const go = least - out
    o[i] += tv[3] * go
    o[i + 1] += tv[4] * go
    o[i + 2] += tv[5] * go
    return go
  }

  private substep(h: number, dt: number, t: number, floor: number) {
    const { pos, prev, goal, goalWas, bind, len, gap, normal, rot, anchorRot, anchorWas, colliders, caps, swung } = this
    this.time += h
    const ratio = h / this.h
    this.h = h
    const f = h * 60
    for (let k = 0; k < caps.length; k++) caps[k] = this.capsulesWas[k] + (this.capsules[k] - this.capsulesWas[k]) * t
    let column = 0
    for (const { start, cols, rows, closed, sheet, mask, phase, drapes, over } of this.strips) {
      const { feel } = sheet
      const arms = cols > 2 && (mask & ARMS) !== 0
      const lies = sheet.lies ?? 0
      const keep = (1 - feel.drag) ** f
      const g = G * feel.weight
      const catches = feel.wind * this.windScale
      const push = 1.15 * catches
      for (let c = 0; c < cols; c++) {
        const i = (start + c) * 3
        for (let k = 0; k < 3; k++) {
          prev[i + k] = pos[i + k]
          pos[i + k] = goalWas[i + k] + (goal[i + k] - goalWas[i + k]) * t
        }
        qLerp(rot, (start + c) * 4, anchorWas, (column + c) * 4, anchorRot, (column + c) * 4, t)
      }
      column += cols
      for (let r = 1; r <= rows; r++) {
        const along = rows > 1 + lies ? Math.max(0, (r - 1 - lies) / (rows - 1 - lies)) : 0
        const stiff = r <= lies ? 0.5 : feel.hold[0] + (feel.hold[1] - feel.hold[0]) * Math.sqrt(along)
        const hold = drapes ? 0.16 + stiff : stiff
        const pull = 1 - (1 - hold) ** f
        // At rest gravity would drag the shape down from how it was modelled, so aim higher by just as much.
        const lift = (g * h * h * (1 - pull)) / pull
        for (let c = 0; c < cols; c++) {
          const id = start + r * cols + c
          const i = id * 3
          const u = i - cols * 3
          // --- momentum, relative to the body so a steady run doesn't count as motion ---
          const gx = ((goal[i] - goalWas[i]) / dt) * h
          const gy = ((goal[i + 1] - goalWas[i + 1]) / dt) * h
          const gz = ((goal[i + 2] - goalWas[i + 2]) / dt) * h
          const vx = (pos[i] - prev[i]) * ratio
          const vy = (pos[i + 1] - prev[i + 1]) * ratio
          const vz = (pos[i + 2] - prev[i + 2]) * ratio
          let nx = gx + (vx - gx) * keep
          let ny = gy + (vy - gy) * keep
          let nz = gz + (vz - gz) * keep
          // --- air ---
          const bx = normal[i]
          const by = normal[i + 1]
          const bz = normal[i + 2]
          qRot(tv, 0, rot, (id - cols) * 4, bx, by, bz)
          const rx = wind.x - vx / h
          const ry = -vy / h
          const rz = wind.z - vz / h
          const speed = Math.hypot(rx, ry, rz)
          const facing = cols > 2 ? 0.3 + (0.7 * Math.abs(rx * tv[0] + ry * tv[1] + rz * tv[2])) / Math.max(speed, 1e-3) : 1
          // Twice the wind pushes nearly four times as hard: a breeze stirs a cape, a gale flies it.
          const air = Math.min(push * (0.5 + 0.3 * speed) * facing * h * h, h * 0.7)
          // Moving air makes cloth ripple, in waves that run toward the free end.
          const ripple =
            Math.sin(this.time * (4 + speed * 0.75) - r * 1.25 + c * 0.5 + phase) *
            Math.min(speed, 9) *
            0.34 *
            along *
            (0.6 + 0.4 * Math.sin(this.time * 1.3 + phase))
          nx += (rx + tv[0] * ripple) * air
          ny += (ry + tv[1] * ripple) * air - g * h * h
          nz += (rz + tv[2] * ripple) * air
          prev[i] = pos[i]
          prev[i + 1] = pos[i + 1]
          prev[i + 2] = pos[i + 2]
          let x = pos[i] + nx
          let y = pos[i + 1] + ny
          let z = pos[i + 2] + nz
          // --- stiffness: continue in the direction the segment above points ---
          if (drapes) {
            // A skirt aims for how it should hang around the legs instead.
            for (let k = 0; k < 3; k++)
              tv[k] = goalWas[i + k] - goalWas[u + k] + (goal[i + k] - goalWas[i + k] - goal[u + k] + goalWas[u + k]) * t
            tv[1] += lift
          } else qRot(tv, 0, rot, (id - cols) * 4, bind[i] - bind[u], bind[i + 1] - bind[u + 1] + lift, bind[i + 2] - bind[u + 2])
          x += (pos[u] + tv[0] - x) * pull
          y += (pos[u + 1] + tv[1] - y) * pull
          z += (pos[u + 2] + tv[2] - z) * pull
          pos[i] = x
          pos[i + 1] = y
          pos[i + 2] = z
        }
        // --- neighbors stay together; cloth may bunch up but not stretch ---
        if (cols > 1)
          for (let c = 0; c < (closed ? cols : cols - 1); c++) {
            const a = (start + r * cols + c) * 3
            const b = (start + r * cols + ((c + 1) % cols)) * 3
            const dx = pos[b] - pos[a]
            const dy = pos[b + 1] - pos[a + 1]
            const dz = pos[b + 2] - pos[a + 2]
            const d = Math.hypot(dx, dy, dz) || 1e-6
            const rest = Math.hypot(bind[b] - bind[a], bind[b + 1] - bind[a + 1], bind[b + 2] - bind[a + 2])
            const wantLess = d > rest * 1.04 ? rest * 1.04 : d < rest * 0.6 ? rest * 0.6 : d
            const k = ((d - wantLess) / d) * 0.5
            if (k !== 0) {
              pos[a] += dx * k
              pos[a + 1] += dy * k
              pos[a + 2] += dz * k
              pos[b] -= dx * k
              pos[b + 1] -= dy * k
              pos[b + 2] -= dz * k
            }
          }
        const radius = feel.radius + (sheet.room?.[r] ?? 0)
        if (arms) this.between(start + r * cols, cols, closed, radius, r > lies)
        for (let c = 0; c < cols; c++) {
          const id = start + r * cols + c
          const i = id * 3
          const u = i - cols * 3
          this.length(i, u, len[id])
          // --- keep out of the body ---
          if (mask) {
            for (let k = 0; k < colliders.length; k++) {
              const col = colliders[k]
              if (!(mask & (1 << GROUPS.indexOf(col.group)))) continue
              if (drapes && col.group === 'legs') {
                const a = k * 6
                const x = pos[i]
                const y = pos[i + 1]
                const z = pos[i + 2]
                const [ax, ay, az, bx, by, bz] = [caps[a], caps[a + 1], caps[a + 2], caps[a + 3], caps[a + 4], caps[a + 5]]
                if (this.clear(pos, i, ax, ay, az, bx, by, bz, col, radius, gap[id], swung, k * 4, normal) > 0) {
                  prev[i] += (pos[i] - x) * 0.6
                  prev[i + 1] += (pos[i + 1] - y) * 0.6
                  prev[i + 2] += (pos[i + 2] - z) * 0.6
                }
                // A calf can come through in the middle of the segment above as well.
                if (
                  r > 1 &&
                  this.wayOut(k, (pos[i] + pos[u]) / 2, (pos[i + 1] + pos[u + 1]) / 2, (pos[i + 2] + pos[u + 2]) / 2, radius, id, id - cols)
                )
                  this.move(i, 1)
                continue
              }
              const near = arms && col.group === 'arms' ? this.bulge(col, radius, id) : 0
              if (
                near &&
                r > lies &&
                this.wayOut(
                  k,
                  (pos[i] + pos[u]) / 2,
                  (pos[i + 1] + pos[u + 1]) / 2,
                  (pos[i + 2] + pos[u + 2]) / 2,
                  radius + near,
                  id,
                  id - cols,
                )
              )
                this.move(i, 2)
              if (this.wayOut(k, pos[i], pos[i + 1], pos[i + 2], radius + near, id, id - cols)) this.move(i, 1)
            }
            for (const { base, lift } of over) {
              if (this.wayOff(base, (pos[i] + pos[u]) / 2, (pos[i + 1] + pos[u + 1]) / 2, (pos[i + 2] + pos[u + 2]) / 2, lift))
                this.move(i, 2)
              if (this.wayOff(base, pos[i], pos[i + 1], pos[i + 2], lift)) this.move(i, 1)
            }
            this.length(i, u, len[id])
          }
          if (pos[i + 1] < floor + feel.radius) pos[i + 1] = floor + feel.radius
          // The next segment starts from how this one turned.
          qRot(tv, 0, rot, (id - cols) * 4, bind[i] - bind[u], bind[i + 1] - bind[u + 1], bind[i + 2] - bind[u + 2])
          const L = len[id] || 1e-6
          const e = Math.hypot(pos[i] - pos[u], pos[i + 1] - pos[u + 1], pos[i + 2] - pos[u + 2]) || 1e-6
          qBetween(
            tq,
            0,
            tv[0] / L,
            tv[1] / L,
            tv[2] / L,
            (pos[i] - pos[u]) / e,
            (pos[i + 1] - pos[u + 1]) / e,
            (pos[i + 2] - pos[u + 2]) / e,
          )
          qMul(rot, id * 4, tq, 0, rot, (id - cols) * 4)
        }
      }
    }
  }

  /**
   * Push a row away from arms that are between its points. Cloth is flat there, so an arm that keeps clear of every
   * point can still come through. Looks at the middle between two neighbors, and where the cloth `hangs` also at the
   * middle of the cell above. What lies on the body bends around it instead.
   */
  private between(row: number, cols: number, closed: boolean, radius: number, hangs: boolean) {
    const { pos, colliders } = this
    for (let c = 0; c < (closed ? cols : cols - 1); c++) {
      const id = row + c
      const [i, j] = [id * 3, (row + ((c + 1) % cols)) * 3]
      const [u, v] = [i - cols * 3, j - cols * 3]
      for (let k = 0; k < colliders.length; k++) {
        if (colliders[k].group !== 'arms') continue
        const near = radius + this.bulge(colliders[k], radius, id)
        const x = (pos[i] + pos[j]) / 2
        const y = (pos[i + 1] + pos[j + 1]) / 2
        const z = (pos[i + 2] + pos[j + 2]) / 2
        if (this.wayOut(k, x, y, z, near, id, id - cols)) {
          this.move(i, 1)
          this.move(j, 1)
        }
        if (
          hangs &&
          this.wayOut(
            k,
            (pos[i] + pos[j] + pos[u] + pos[v]) / 4,
            (pos[i + 1] + pos[j + 1] + pos[u + 1] + pos[v + 1]) / 4,
            (pos[i + 2] + pos[j + 2] + pos[u + 2] + pos[v + 2]) / 4,
            near,
            id,
            id - cols,
          )
        ) {
          // The row above stays, so this one has to move twice as far as the middle.
          this.move(i, 2)
          this.move(j, 2)
        }
      }
    }
  }

  /** How far a round arm bulges past the flat cloth between two places that are half a column apart. */
  private bulge(col: BodyCollider, radius: number, id: number) {
    return Math.min(0.015, this.gap[id] ** 2 / (32 * (Math.min(col.ra, col.rb) + radius)))
  }

  /**
   * Whether a place on the cloth is inside collider `k`, and how it gets out, in `way`. That is always toward the
   * outside of the cloth at point `id`: a fast leg can overtake it.
   */
  private wayOut(k: number, x: number, y: number, z: number, radius: number, id: number, above: number): boolean {
    const { caps, normal } = this
    const col = this.colliders[k]
    const a = k * 6
    const bx = caps[a + 3] - caps[a]
    const by = caps[a + 4] - caps[a + 1]
    const bz = caps[a + 5] - caps[a + 2]
    const l2 = bx * bx + by * by + bz * bz
    const s = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - caps[a]) * bx + (y - caps[a + 1]) * by + (z - caps[a + 2]) * bz) / l2))
    const rad = col.ra + (col.rb - col.ra) * s + radius
    const cx = caps[a] + bx * s
    const cy = caps[a + 1] + by * s
    const cz = caps[a + 2] + bz * s
    let ox = x - cx
    let oy = y - cy
    let oz = z - cz
    if (ox * ox + oy * oy + oz * oz >= rad * rad) return false
    qRot(tv, 3, this.rot, above * 4, normal[id * 3], normal[id * 3 + 1], normal[id * 3 + 2])
    const outward = ox * tv[3] + oy * tv[4] + oz * tv[5]
    if (outward < 0) {
      ox -= tv[3] * outward * 1.6
      oy -= tv[4] * outward * 1.6
      oz -= tv[5] * outward * 1.6
    }
    const d = Math.hypot(ox, oy, oz)
    if (d < 1e-5) {
      ox = tv[3]
      oy = tv[4]
      oz = tv[5]
    } else {
      ox /= d
      oy /= d
      oz /= d
    }
    way[0] = cx + ox * rad - x
    way[1] = cy + oy * rad - y
    way[2] = cz + oz * rad - z
    return true
  }

  /** Whether a place is closer than `lift` to the outside of another sheet, and how it gets away, in `way`. */
  private wayOff({ sheet, start }: Strip, x: number, y: number, z: number, lift: readonly number[]): boolean {
    const off = offSheet(sheet, this.pos, start, x, y, z, way)
    if (off === Infinity) return false
    const r = Math.min(Math.floor(way[3]), sheet.rows - 1)
    const need = lerp(lift[r], lift[r + 1], way[3] - r) - off
    if (need <= 0) return false
    for (let k = 0; k < 3; k++) way[k] *= need
    return true
  }

  /** Move a point some of the `way`. Rubbing takes away some of its speed. */
  private move(i: number, times: number) {
    const { pos, prev } = this
    for (let k = 0; k < 3; k++) {
      pos[i + k] += way[k] * times
      prev[i + k] += (pos[i + k] - prev[i + k]) * 0.25
    }
  }

  private length(i: number, u: number, rest: number, pos = this.pos) {
    const dx = pos[i] - pos[u]
    const dy = pos[i + 1] - pos[u + 1]
    const dz = pos[i + 2] - pos[u + 2]
    const k = rest / (Math.hypot(dx, dy, dz) || 1e-6)
    pos[i] = pos[u] + dx * k
    pos[i + 1] = pos[u + 1] + dy * k
    pos[i + 2] = pos[u + 2] + dz * k
  }

  /** Work out how each segment is turned, including the twist that neighbors give a wide sheet. */
  private turnSegments(t: number) {
    const { pos, bind, rot, anchorRot, anchorWas, len } = this
    let column = 0
    for (const { start, cols, rows, closed } of this.strips) {
      for (let c = 0; c < cols; c++) {
        qLerp(tq, 4, anchorWas, (column + c) * 4, anchorRot, (column + c) * 4, t)
        for (let r = 0; r < rows; r++) {
          const id = start + r * cols + c
          const i = id * 3
          const n = i + cols * 3
          const L = len[id + cols] || 1e-6
          qRot(tv, 0, tq, 4, bind[n] - bind[i], bind[n + 1] - bind[i + 1], bind[n + 2] - bind[i + 2])
          const e = Math.hypot(pos[n] - pos[i], pos[n + 1] - pos[i + 1], pos[n + 2] - pos[i + 2]) || 1e-6
          const dx = (pos[n] - pos[i]) / e
          const dy = (pos[n + 1] - pos[i + 1]) / e
          const dz = (pos[n + 2] - pos[i + 2]) / e
          qBetween(tq, 0, tv[0] / L, tv[1] / L, tv[2] / L, dx, dy, dz)
          qMul(tq, 4, tq, 0, tq, 4)
          if (cols > 2) {
            const c0 = closed ? (c + cols - 1) % cols : Math.max(0, c - 1)
            const c1 = closed ? (c + 1) % cols : Math.min(cols - 1, c + 1)
            const a = (start + r * cols + c0) * 3
            const b = (start + r * cols + c1) * 3
            const a2 = a + cols * 3
            const b2 = b + cols * 3
            qRot(
              tv,
              0,
              tq,
              4,
              bind[b] - bind[a] + bind[b2] - bind[a2],
              bind[b + 1] - bind[a + 1] + bind[b2 + 1] - bind[a2 + 1],
              bind[b + 2] - bind[a + 2] + bind[b2 + 2] - bind[a2 + 2],
            )
            tv[3] = pos[b] - pos[a] + pos[b2] - pos[a2]
            tv[4] = pos[b + 1] - pos[a + 1] + pos[b2 + 1] - pos[a2 + 1]
            tv[5] = pos[b + 2] - pos[a + 2] + pos[b2 + 2] - pos[a2 + 2]
            for (const o of [0, 3]) {
              const k = tv[o] * dx + tv[o + 1] * dy + tv[o + 2] * dz
              tv[o] -= dx * k
              tv[o + 1] -= dy * k
              tv[o + 2] -= dz * k
              const l = Math.hypot(tv[o], tv[o + 1], tv[o + 2]) || 1e-6
              tv[o] /= l
              tv[o + 1] /= l
              tv[o + 2] /= l
            }
            if (tv[0] * tv[3] + tv[1] * tv[4] + tv[2] * tv[5] > -0.2) {
              qBetween(tq, 0, tv[0], tv[1], tv[2], tv[3], tv[4], tv[5])
              qMul(tq, 4, tq, 0, tq, 4)
            }
          }
          for (let k = 0; k < 4; k++) rot[id * 4 + k] = tq[4 + k]
        }
      }
      column += cols
    }
  }

  private write(rig: Rig, at: Vector3, turn: Quaternion) {
    const { pos, rot, bind } = this
    const world = [turn.x, turn.y, turn.z, turn.w]
    const back = [-turn.x, -turn.y, -turn.z, turn.w]
    for (const { start, cols, rows, sheet } of this.strips)
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const id = start + r * cols + c
          const i = id * 3
          qRot(tv, 0, back, 0, pos[i] - at.x, pos[i + 1] - at.y, pos[i + 2] - at.z)
          qInvMul(tq, 0, world, 0, rot, id * 4)
          writeMatrix(rig.matrices, (sheet.firstBone + r * cols + c) * 16, tq, 0, tv[0], tv[1], tv[2], bind[i], bind[i + 1], bind[i + 2])
        }
  }

  /** Every line of points from root to tip, for drawing what swings. `kind` is what the sheet is called. */
  lines(draw: (points: Vector3[], kind: string) => void) {
    for (const { start, cols, rows, sheet } of this.strips)
      for (let c = 0; c < cols; c++)
        draw(
          Array.from({ length: rows + 1 }, (_, r) => new Vector3().fromArray(this.pos, (start + r * cols + c) * 3)),
          sheet.name,
        )
  }
  /** Position of a point in world space, for tests and debug drawing. */
  pointAt(sheet: number, column: number, row: number): [number, number, number] {
    const s = this.strips[sheet]
    const i = (s.start + row * s.cols + column) * 3
    return [this.pos[i], this.pos[i + 1], this.pos[i + 2]]
  }
}

/** Fade for characters far away: 1 simulate, 0 stiff. */
export const clothDetail = (distance: number) => smoothstep(46, 30, distance)
