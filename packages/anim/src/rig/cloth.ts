import { hypot, smoothstep } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, bone, SIDES } from '../bones.ts'
import type { Body } from '../model/body.ts'
import { strongest } from '../model/mesh.ts'
import { BESIDE, type ColliderGroup, offSheet, type Padding, type Sheet } from '../model/sheet.ts'
import { qBetweenV, qInvMul, qLerp, qMul, qRotV } from './quat.ts'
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

const GROUPS: readonly ColliderGroup[] = ['head', 'torso', 'arms', 'legs', 'collar']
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
  // A collar, as pieces of a ring around the back of the neck. In front it's open.
  if (worn.collar) {
    const { size, off, up } = worn.collar
    const at = (piece: number) => {
      const p = body.torso(body.torsoTop, (piece - 2) * 0.7, off)
      return rel(B.upperChest, p.x, p.y + up, p.z)
    }
    for (let i = 0; i < 4; i++)
      out.push({ group: 'collar', a: B.upperChest, ao: at(i), b: B.upperChest, bo: at(i + 1), ra: size, rb: size })
  }
  // A pouch fits between the points of a cloak, just as an arm does.
  for (const { at, bone, size } of worn.gear ?? []) {
    const o = rel(bone, at.x, at.y, at.z)
    out.push({ group: 'arms', a: bone, ao: o, b: bone, bo: o, ra: size, rb: size })
  }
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
/** How fast things push a point of cloth that is in their way, in m/s. */
const SLIDE = 4.5
/** What seems farther inside a sheet than this is somewhere else, in meters. */
const DEEP = 0.12
const G = 9.81

const UP = [0, 1, 0]
const wind = { x: 0, z: 0 }
const tq = new Float64Array(8)
const tv = new Float64Array(6)
/** The turn of the whole character, and its inverse. */
const world = new Float64Array(4)
const back = new Float64Array(4)
/**
 * A place to check, and how far it has to stay away from things. Every point asks many times a frame, and numbers
 * that are handed over in an array make no garbage.
 */
const spot = new Float64Array(4)
/** The middle of four points. */
const cell = new Float64Array(3)
/** The answer: the way out. From `offSheet` also row, meters off, and column, and from `clear` how far it moved. */
const way = new Float64Array(6)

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
  /** Strips it hangs over, how far off each row of theirs it stays, and how near something has to be to matter, in meters. */
  over: { base: Strip; lift: readonly number[]; reach: number }[]
  /** The least and the greatest x, y, and z of its points, where something hangs over it. */
  box: Float64Array | null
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
  /** From the point above to this one, at rest. */
  private readonly hang: Float64Array
  private readonly normal: Float64Array
  private readonly len: Float64Array
  /** Distance to the farther neighbor across the cloth. */
  private readonly gap: Float64Array
  /** Where each point was when a substep began. */
  private readonly began: Float64Array
  /** Movement of each point against the body in the last moments, and the distance it covered: meters in a substep. */
  private readonly drift: Float64Array
  private readonly covered: Float64Array
  /** Turn of each segment away from its bind pose, in world space. */
  private readonly rot: Float64Array
  private readonly anchorRot: Float64Array
  private readonly anchorWas: Float64Array
  private readonly colliders: readonly BodyCollider[]
  /** The group of each collider as a bit, as in a strip's `mask`. */
  private readonly bits: readonly number[]
  private readonly capsules: Float64Array
  private readonly capsulesWas: Float64Array
  /** Where the capsules are during a substep, on the way from one frame to the next. */
  private readonly caps: Float64Array
  /** How cloth near each leg is turned, in world space. */
  private readonly swung: Float64Array
  /** Where the body was in the last step, and which way it faced. */
  private readonly at = new Vector3()
  private readonly turned = new Quaternion()
  private fresh = true
  private brought = false
  private h = STEP
  private time = 0

  constructor(sheets: readonly Sheet[], colliders: readonly BodyCollider[], center: { x: number; z: number } = { x: 0, z: 0 }) {
    let n = 0
    sheets.forEach((s, i) => {
      const over = this.strips.flatMap((base) =>
        (s.over ?? [])
          .filter((o) => o.sheet === base.sheet)
          .map(({ lift }) => ({ base, lift, reach: hypot(Math.max(DEEP, ...lift), BESIDE) })),
      )
      for (const { base } of over) base.box ??= new Float64Array(6)
      this.strips.push({
        start: n,
        cols: s.cols,
        rows: s.rows,
        closed: s.closed,
        sheet: s,
        mask: s.avoid.reduce((m, g) => m | (1 << GROUPS.indexOf(g)), 0),
        phase: i * 1.7,
        drapes: s.cols > 2 && s.avoid.includes('legs') && strongest(s.anchor[0])[0][0] === B.hips,
        over,
        box: null,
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
    this.hang = new Float64Array(n * 3)
    this.normal = new Float64Array(n * 3)
    this.len = new Float64Array(n)
    this.gap = new Float64Array(n)
    this.began = new Float64Array(n * 3)
    this.drift = new Float64Array(n * 3)
    this.covered = new Float64Array(n)
    this.rot = new Float64Array(n * 4)
    this.colliders = colliders
    this.bits = colliders.map((c) => 1 << GROUPS.indexOf(c.group))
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
          if (r > 0) {
            for (let k = 0; k < 3; k++) this.hang[i * 3 + k] = b[i * 3 + k] - b[(i - cols) * 3 + k]
            this.len[i] = hypot(this.hang[i * 3], this.hang[i * 3 + 1], this.hang[i * 3 + 2])
          }
          // Which way is out: across the cloth for sheets, away from the body's axis for a lock of hair.
          let nx = b[i * 3] - center.x
          let ny = 0
          let nz = b[i * 3 + 2] - center.z
          if (cols > 2) {
            const c0 = closed ? (c + cols - 1) % cols : Math.max(0, c - 1)
            const c1 = closed ? (c + 1) % cols : Math.min(cols - 1, c + 1)
            for (const o of [c0, c1]) {
              const e = (start + r * cols + o) * 3
              this.gap[i] = Math.max(this.gap[i], hypot(b[e] - b[i * 3], b[e + 1] - b[i * 3 + 1], b[e + 2] - b[i * 3 + 2]))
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
          const l = hypot(nx, ny, nz) || 1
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
  /** The body was put somewhere else at once. Everything comes along in the shape it has, instead of being dragged there. */
  bring() {
    this.brought = true
  }

  /**
   * Move forward `dt` seconds and write the bones. `at` and `turn` place the
   * character in the world. `floor` is a height nothing falls below.
   */
  step(rig: Rig, at: Vector3, turn: Quaternion, dt: number, windAt?: WindAt, floor = -Infinity) {
    if (this.n === 0) return
    turn.toArray(world as unknown as number[])
    this.aim(rig, at)
    const jump = hypot(at.x - this.at.x, at.y - this.at.y, at.z - this.at.z)
    this.at.copy(at)
    this.turned.copy(turn)
    if (this.fresh) {
      this.pos.set(this.goal)
      this.prev.set(this.goal)
      this.goalWas.set(this.goal)
      this.anchorWas.set(this.anchorRot)
      this.capsulesWas.set(this.capsules)
      this.drift.fill(0)
      this.covered.fill(0)
      this.fresh = false
    } else if (this.brought || jump > 3 + dt * 60) {
      for (let i = 0; i < this.pos.length; i++) {
        this.pos[i] += this.goal[i] - this.goalWas[i]
        this.prev[i] = this.pos[i]
      }
      this.goalWas.set(this.goal)
      this.capsulesWas.set(this.capsules)
      this.anchorWas.set(this.anchorRot)
    }
    this.brought = false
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
    this.turnSegments()
    this.write(rig, at)
  }

  /**
   * Write the bones as the last step left them, for frames in which the body
   * holds still. They can't be left alone, because `Rig.deform` bends whatever
   * it finds, and would bend them further each time.
   */
  hold(rig: Rig, at: Vector3, turn: Quaternion) {
    if (this.n === 0) return
    if (this.fresh) return this.rest(rig, at, turn)
    this.turned.toArray(world as unknown as number[])
    this.write(rig, this.at)
  }

  /** Place everything rigidly, with no simulation. For distant characters. */
  rest(rig: Rig, at: Vector3, turn: Quaternion) {
    if (this.n === 0) return
    turn.toArray(world as unknown as number[])
    this.aim(rig, at)
    this.pos.set(this.goal)
    this.fresh = true
    this.turnSegments()
    this.write(rig, at)
  }

  /** Where the body would carry each point if it were stiff, and where the colliders are. */
  private aim(rig: Rig, at: Vector3) {
    const { bindQ, bindP } = rig.shape
    const { q, p } = rig
    const { goal, bind, anchorRot, strips, colliders } = this
    let column = 0
    for (let n = 0; n < strips.length; n++) {
      const { start, cols, rows, sheet } = strips[n]
      for (let c = 0; c < cols; c++, column++) {
        const skin = sheet.anchor[c] ?? sheet.anchor[0]
        let sum = 0
        for (let r = 0; r <= rows; r++) for (let k = 0; k < 3; k++) goal[(start + r * cols + c) * 3 + k] = 0
        for (let j = 0; j < skin.length; j++) {
          const b = skin[j][0]
          const w = skin[j][1]
          tq[0] = -bindQ[b * 4]
          tq[1] = -bindQ[b * 4 + 1]
          tq[2] = -bindQ[b * 4 + 2]
          tq[3] = bindQ[b * 4 + 3]
          qMul(tq, 0, q, b * 4, tq, 0)
          sum += w
          if (j === 0) for (let k = 0; k < 4; k++) anchorRot[column * 4 + k] = tq[k]
          else qLerp(anchorRot, column * 4, anchorRot, column * 4, tq, 0, w / sum)
          for (let r = 0; r <= rows; r++) {
            const i = (start + r * cols + c) * 3
            for (let k = 0; k < 3; k++) tv[k] = bind[i + k] - bindP[b * 3 + k]
            qRotV(tv, 0, tq, 0, tv, 0)
            for (let k = 0; k < 3; k++) goal[i + k] += (tv[k] + p[b * 3 + k]) * w
          }
        }
        qMul(anchorRot, column * 4, world, 0, anchorRot, column * 4)
        for (let r = 0; r <= rows; r++) {
          const i = (start + r * cols + c) * 3
          qRotV(tv, 0, world, 0, goal, i)
          goal[i] = tv[0] + at.x
          goal[i + 1] = tv[1] + at.y
          goal[i + 2] = tv[2] + at.z
        }
      }
    }
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i]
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
      this.end(i * 6, rig, c.a, c.ao, at)
      this.end(i * 6 + 3, rig, c.b, c.bo, at)
    }
    for (let n = 0; n < strips.length; n++) if (strips[n].drapes) this.drape(strips[n], rig)
  }

  /** Where one end of a collider is: `offset` from a bone. */
  private end(to: number, { q, p }: Rig, bone: number, offset: readonly [number, number, number], at: Vector3) {
    for (let k = 0; k < 3; k++) tv[k] = offset[k]
    qRotV(tv, 0, q, bone * 4, tv, 0)
    for (let k = 0; k < 3; k++) tv[k] += p[bone * 3 + k]
    qRotV(tv, 0, world, 0, tv, 0)
    this.capsules[to] = tv[0] + at.x
    this.capsules[to + 1] = tv[1] + at.y
    this.capsules[to + 2] = tv[2] + at.z
  }

  /**
   * Work out where a skirt hangs for this pose, from scratch: straight down
   * from the hips, then out around each leg. Cloth simulated on its own can
   * end up on the wrong side of a fast leg and stay there. Pulling it toward
   * this shape always brings it back.
   */
  private drape(s: Strip, rig: Rig) {
    const { goal, bind, hang, pushed, colliders, capsules } = this
    const { start, cols, rows, closed, sheet } = s
    // Upright hips let it hang to the ground. Tumbling ones carry it along.
    qMul(tq, 0, world, 0, rig.q, B.hips * 4)
    qRotV(tv, 0, tq, 0, UP, 0)
    const upright = 0.75 * smoothstep(0.1, 0.7, tv[1])
    for (let k = 0; k < 3; k++) tv[3 + k] = UP[k]
    qBetweenV(tq, 4, tv, 0)
    qMul(tq, 4, tq, 4, tq, 0)
    qLerp(tq, 4, tq, 0, tq, 4, upright)
    for (let c = 0; c < cols; c++) pushed[start + c] = 0
    for (let r = 1; r <= rows; r++) {
      spot[3] = sheet.feel.radius + (sheet.room?.[r] ?? 0)
      for (let c = 0; c < cols; c++) {
        const id = start + r * cols + c
        const i = id * 3
        const u = i - cols * 3
        qRotV(tv, 0, tq, 4, hang, i)
        goal[i] = goal[u] + tv[0]
        goal[i + 1] = goal[u + 1] + tv[1]
        goal[i + 2] = goal[u + 2] + tv[2]
        pushed[id] = pushed[id - cols] * 0.6
        for (let pass = 0; pass < 2; pass++) {
          for (let k = 0; k < colliders.length; k++)
            if (colliders[k].group === 'legs' && this.clear(goal, id, capsules, k)) pushed[id] += way[3]
          this.length(goal, id, id - cols)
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
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
          const rx = bind[b] - bind[a]
          const ry = bind[b + 1] - bind[a + 1]
          const rz = bind[b + 2] - bind[a + 2]
          const most = Math.sqrt(rx * rx + ry * ry + rz * rz) * 1.08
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
   * Hold a point of a skirt on the outer side of a leg, `spot[3]` meters off. Points are farther apart than a leg is
   * thick, so one could slip out between two of them; this moves a whole stretch of cloth as wide as its columns are
   * apart. With another point as `from`, it's the middle between the two that has to stay off: ask that right after the
   * point itself, because it goes the same way. Whether it moved, and in `way[3]` how far.
   */
  private clear(o: Float64Array, id: number, caps: Float64Array, k: number, from = id): boolean {
    const col = this.colliders[k]
    const i = id * 3
    const u = from * 3
    const a = k * 6
    const bx = caps[a + 3] - caps[a]
    const by = caps[a + 4] - caps[a + 1]
    const bz = caps[a + 5] - caps[a + 2]
    const px = (o[i] + o[u]) / 2 - caps[a]
    const py = (o[i + 1] + o[u + 1]) / 2 - caps[a + 1]
    const pz = (o[i + 2] + o[u + 2]) / 2 - caps[a + 2]
    const l2 = bx * bx + by * by + bz * bz
    const s = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / l2))
    const rad = col.ra + (col.rb - col.ra) * s + spot[3]
    const ox = px - bx * s
    const oy = py - by * s
    const oz = pz - bz * s
    if (from === id) qRotV(tv, 3, this.swung, k * 4, this.normal, i)
    const out = ox * tv[3] + oy * tv[4] + oz * tv[5]
    if (out >= rad) return false
    const w = this.gap[id]
    const beside = ox * ox + oy * oy + oz * oz - out * out
    if (beside >= w * w) return false
    // Past the end of this bone, the next one takes over.
    const over = s >= 1 ? Math.abs(ox * bx + oy * by + oz * bz) / Math.sqrt(l2) : 0
    const side = Math.sqrt(Math.max(0, beside)) + over
    const past = Math.max(0, side - w * 0.5) / (w * 0.5 + 1e-6)
    const least = rad * (1 - 0.95 * past * past)
    if (past >= 1 || out >= least) return false
    const go = least - out
    o[i] += tv[3] * go
    o[i + 1] += tv[4] * go
    o[i + 2] += tv[5] * go
    way[3] = go
    return true
  }

  private substep(h: number, dt: number, t: number, floor: number) {
    const { pos, prev, goal, goalWas, bind, hang, len, normal, rot, anchorRot, anchorWas, colliders, bits, caps, strips } = this
    const { capsules, capsulesWas } = this
    this.time += h
    this.began.set(pos)
    const recent = 1 - Math.exp(-h / 0.05)
    const time = this.time
    const ratio = h / this.h
    this.h = h
    const f = h * 60
    const windX = wind.x
    const windZ = wind.z
    for (let k = 0; k < caps.length; k++) caps[k] = capsulesWas[k] + (capsules[k] - capsulesWas[k]) * t
    let column = 0
    for (let n = 0; n < strips.length; n++) {
      const { start, cols, rows, closed, sheet, mask, phase, drapes, over, box } = strips[n]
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
          qRotV(tv, 0, rot, (id - cols) * 4, normal, i)
          const rx = windX - vx / h
          const ry = -vy / h
          const rz = windZ - vz / h
          const speed = Math.sqrt(rx * rx + ry * ry + rz * rz)
          const facing = cols > 2 ? 0.3 + (0.7 * Math.abs(rx * tv[0] + ry * tv[1] + rz * tv[2])) / Math.max(speed, 1e-3) : 1
          // Twice the wind pushes nearly four times as hard: a breeze stirs a cape, a gale flies it.
          const air = Math.min(push * (0.5 + 0.3 * speed) * facing * h * h, h * 0.7)
          // Moving air makes cloth ripple, in waves that run toward the free end.
          const ripple =
            Math.sin(time * (4 + speed * 0.75) - r * 1.25 + c * 0.5 + phase) *
            Math.min(speed, 9) *
            0.34 *
            along *
            (0.6 + 0.4 * Math.sin(time * 1.3 + phase))
          nx += (rx + tv[0] * ripple) * air
          ny += (ry + tv[1] * ripple) * air - g * h * h
          nz += (rz + tv[2] * ripple) * air
          prev[i] = pos[i]
          prev[i + 1] = pos[i + 1]
          prev[i + 2] = pos[i + 2]
          // --- stiffness: continue in the direction the segment above points ---
          if (drapes) {
            // A skirt aims for how it should hang around the legs instead.
            for (let k = 0; k < 3; k++)
              tv[k] = goalWas[i + k] - goalWas[u + k] + (goal[i + k] - goalWas[i + k] - goal[u + k] + goalWas[u + k]) * t
            tv[1] += lift
          } else {
            for (let k = 0; k < 3; k++) tv[k] = hang[i + k]
            tv[1] += lift
            qRotV(tv, 0, rot, (id - cols) * 4, tv, 0)
          }
          nx += pos[i]
          ny += pos[i + 1]
          nz += pos[i + 2]
          pos[i] = nx + (pos[u] + tv[0] - nx) * pull
          pos[i + 1] = ny + (pos[u + 1] + tv[1] - ny) * pull
          pos[i + 2] = nz + (pos[u + 2] + tv[2] - nz) * pull
        }
        // --- neighbors stay together; cloth may bunch up but not stretch ---
        if (cols > 1)
          for (let c = 0; c < (closed ? cols : cols - 1); c++) {
            const a = (start + r * cols + c) * 3
            const b = (start + r * cols + ((c + 1) % cols)) * 3
            const dx = pos[b] - pos[a]
            const dy = pos[b + 1] - pos[a + 1]
            const dz = pos[b + 2] - pos[a + 2]
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
            const ex = bind[b] - bind[a]
            const ey = bind[b + 1] - bind[a + 1]
            const ez = bind[b + 2] - bind[a + 2]
            const rest = Math.sqrt(ex * ex + ey * ey + ez * ez)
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
        spot[3] = radius
        if (arms) this.between(start + r * cols, cols, closed, r > lies)
        for (let c = 0; c < cols; c++) {
          const id = start + r * cols + c
          const i = id * 3
          const above = id - cols
          const u = above * 3
          this.length(pos, id, above)
          // --- keep out of the body ---
          if (mask) {
            for (let k = 0; k < colliders.length; k++) {
              if (!(mask & bits[k])) continue
              spot[3] = radius
              if (drapes && colliders[k].group === 'legs') {
                const x = pos[i]
                const y = pos[i + 1]
                const z = pos[i + 2]
                if (this.clear(pos, id, caps, k)) {
                  prev[i] += (pos[i] - x) * 0.6
                  prev[i + 1] += (pos[i + 1] - y) * 0.6
                  prev[i + 2] += (pos[i + 2] - z) * 0.6
                }
                // A calf can come through in the middle of the segment above as well.
                if (r > 1) this.clear(pos, id, caps, k, above)
                continue
              }
              if (arms && colliders[k].group === 'arms') {
                this.bulge(k, id)
                if (r > lies) {
                  this.middle(i, u)
                  if (this.wayOut(k, id, above)) this.move(i, 2)
                }
              }
              // A collar is thinner than the points are far apart.
              if (colliders[k].group === 'collar') {
                this.middle(i, u)
                if (this.wayOut(k, id, above)) this.move(i, 2)
                spot[3] = radius
              }
              this.middle(i, i)
              if (this.wayOut(k, id, above)) this.move(i, 1)
            }
            for (let k = 0; k < over.length; k++) {
              this.middle(i, u)
              if (this.wayOff(over[k])) this.move(i, 2)
              this.middle(i, i)
              if (this.wayOff(over[k])) this.move(i, 1)
            }
            this.length(pos, id, above)
          }
          if (this.fidgets(i, id, h / dt, recent)) this.length(pos, id, above)
          if (pos[i + 1] < floor + feel.radius) pos[i + 1] = floor + feel.radius
          // The next segment starts from how this one turned.
          qRotV(tv, 0, rot, above * 4, hang, i)
          const L = len[id] || 1e-6
          const dx = pos[i] - pos[u]
          const dy = pos[i + 1] - pos[u + 1]
          const dz = pos[i + 2] - pos[u + 2]
          const e = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
          tv[0] /= L
          tv[1] /= L
          tv[2] /= L
          tv[3] = dx / e
          tv[4] = dy / e
          tv[5] = dz / e
          qBetweenV(tq, 0, tv, 0)
          qMul(rot, id * 4, tq, 0, rot, above * 4)
        }
      }
      if (!box) continue
      box.fill(Infinity, 0, 3)
      box.fill(-Infinity, 3)
      for (let i = start * 3, end = i + (rows + 1) * cols * 3; i < end; i += 3)
        for (let k = 0; k < 3; k++) {
          const x = pos[i + k]
          if (x < box[k]) box[k] = x
          if (x > box[k + 3]) box[k + 3] = x
        }
    }
  }

  /**
   * Two things that push a point different ways, such as a thigh and a coat, can throw it back and forth without end.
   * Hold on to one that covers much distance without getting anywhere. `share` is how much of a frame this substep is.
   */
  private fidgets(i: number, id: number, share: number, recent: number): boolean {
    const { pos, began, goal, goalWas, drift, covered } = this
    const x = pos[i] - began[i] - (goal[i] - goalWas[i]) * share
    const y = pos[i + 1] - began[i + 1] - (goal[i + 1] - goalWas[i + 1]) * share
    const z = pos[i + 2] - began[i + 2] - (goal[i + 2] - goalWas[i + 2]) * share
    const dx = drift[i] + (x - drift[i]) * recent
    const dy = drift[i + 1] + (y - drift[i + 1]) * recent
    const dz = drift[i + 2] + (z - drift[i + 2]) * recent
    drift[i] = dx
    drift[i + 1] = dy
    drift[i + 2] = dz
    const far = covered[id] + (Math.sqrt(x * x + y * y + z * z) - covered[id]) * recent
    covered[id] = far
    if (far < 0.002) return false
    const hold = 0.85 * smoothstep(0.3, 0.8, 1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / far) * smoothstep(0.002, 0.006, far)
    if (hold <= 0) return false
    pos[i] -= x * hold
    pos[i + 1] -= y * hold
    pos[i + 2] -= z * hold
    return true
  }

  /** Ask about the middle between two points, or about a point itself. */
  private middle(i: number, j: number) {
    const { pos } = this
    for (let k = 0; k < 3; k++) spot[k] = (pos[i + k] + pos[j + k]) / 2
  }

  /**
   * Push a row away from arms that are between its points. Cloth is flat there, so an arm that keeps clear of every
   * point can still come through. Looks at the middle between two neighbors, and where the cloth `hangs` also at the
   * middle of the cell above. What lies on the body bends around it instead.
   */
  private between(row: number, cols: number, closed: boolean, hangs: boolean) {
    const { pos, colliders } = this
    const radius = spot[3]
    for (let c = 0; c < (closed ? cols : cols - 1); c++) {
      const id = row + c
      const i = id * 3
      const j = (row + ((c + 1) % cols)) * 3
      const u = i - cols * 3
      const v = j - cols * 3
      for (let k = 0; k < colliders.length; k++) {
        if (colliders[k].group !== 'arms') continue
        spot[3] = radius
        this.bulge(k, id)
        // The middle of the cell above, from before this arm moved anything.
        for (let n = 0; n < 3; n++) cell[n] = (pos[i + n] + pos[j + n] + pos[u + n] + pos[v + n]) / 4
        this.middle(i, j)
        const moved = this.wayOut(k, id, id - cols)
        if (moved) {
          this.move(i, 1)
          this.move(j, 1)
        }
        if (!hangs) continue
        if (moved) for (let n = 0; n < 3; n++) cell[n] = (pos[i + n] + pos[j + n] + pos[u + n] + pos[v + n]) / 4
        for (let n = 0; n < 3; n++) spot[n] = cell[n]
        if (this.wayOut(k, id, id - cols)) {
          // The row above stays, so this one has to move twice as far as the middle.
          this.move(i, 2)
          this.move(j, 2)
        }
      }
    }
  }

  /** Stay farther off a round arm, by how much it bulges past the flat cloth between two places half a column apart. */
  private bulge(k: number, id: number) {
    const { ra, rb } = this.colliders[k]
    const gap = this.gap[id]
    spot[3] += Math.min(0.015, (gap * gap) / (32 * (Math.min(ra, rb) + spot[3])))
  }

  /**
   * Whether the `spot` is inside collider `k`, and how it gets out, in `way`. That is always toward the outside of the
   * cloth at point `id`: a fast leg can overtake it.
   */
  private wayOut(k: number, id: number, above: number): boolean {
    const { caps } = this
    const col = this.colliders[k]
    const a = k * 6
    const x = spot[0]
    const y = spot[1]
    const z = spot[2]
    const bx = caps[a + 3] - caps[a]
    const by = caps[a + 4] - caps[a + 1]
    const bz = caps[a + 5] - caps[a + 2]
    const l2 = bx * bx + by * by + bz * bz
    const s = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((x - caps[a]) * bx + (y - caps[a + 1]) * by + (z - caps[a + 2]) * bz) / l2))
    const rad = col.ra + (col.rb - col.ra) * s + spot[3]
    const cx = caps[a] + bx * s
    const cy = caps[a + 1] + by * s
    const cz = caps[a + 2] + bz * s
    let ox = x - cx
    let oy = y - cy
    let oz = z - cz
    if (ox * ox + oy * oy + oz * oz >= rad * rad) return false
    qRotV(tv, 3, this.rot, above * 4, this.normal, id * 3)
    const outward = ox * tv[3] + oy * tv[4] + oz * tv[5]
    if (outward < 0) {
      ox -= tv[3] * outward * 1.6
      oy -= tv[4] * outward * 1.6
      oz -= tv[5] * outward * 1.6
    }
    const d = Math.sqrt(ox * ox + oy * oy + oz * oz)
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

  /** Whether the `spot` is closer than `lift` to the outside of another sheet, and how it gets away, in `way`. */
  private wayOff({ base: { sheet, start, box }, lift, reach }: Strip['over'][number]): boolean {
    if (box) for (let k = 0; k < 3; k++) if (spot[k] < box[k] - reach || spot[k] > box[k + 3] + reach) return false
    let held = offSheet(sheet, this.pos, start, spot, way)
    if (!held) return false
    // What seems deep under it is on another fold, or beside a free edge that turned over in the wind.
    const edge = !sheet.closed && (way[5] < 1 || way[5] > sheet.cols - 2)
    held *= edge ? smoothstep(0.05, 0.02, -way[4]) : smoothstep(DEEP, 0.06, -way[4])
    const r = Math.min(Math.floor(way[3]), sheet.rows - 1)
    const need = lift[r] + (lift[r + 1] - lift[r]) * (way[3] - r) - way[4]
    if (need <= 0 || held <= 0) return false
    for (let k = 0; k < 3; k++) way[k] *= need * held
    return true
  }

  /** Move a point some of the `way`. Rubbing takes away some of its speed. */
  private move(i: number, times: number) {
    const { pos, prev } = this
    // One that has far to go slides there. Thrown there at once, it would flicker.
    const far = Math.sqrt(way[0] * way[0] + way[1] * way[1] + way[2] * way[2]) * times
    const share = Math.min(times, (times * SLIDE * this.h) / (far || 1))
    for (let k = 0; k < 3; k++) {
      pos[i + k] += way[k] * share
      prev[i + k] += (pos[i + k] - prev[i + k]) * 0.25
    }
  }

  /** Put a point as far from the one above it as it was made. */
  private length(o: Float64Array, id: number, above: number) {
    const i = id * 3
    const u = above * 3
    const dx = o[i] - o[u]
    const dy = o[i + 1] - o[u + 1]
    const dz = o[i + 2] - o[u + 2]
    const k = this.len[id] / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6)
    o[i] = o[u] + dx * k
    o[i + 1] = o[u + 1] + dy * k
    o[i + 2] = o[u + 2] + dz * k
  }

  /** Work out how each segment is turned, including the twist that neighbors give a wide sheet. */
  private turnSegments() {
    const { pos, bind, hang, rot, anchorRot, len, strips } = this
    let column = 0
    for (let s = 0; s < strips.length; s++) {
      const { start, cols, rows, closed } = strips[s]
      for (let c = 0; c < cols; c++, column++) {
        for (let k = 0; k < 4; k++) tq[4 + k] = anchorRot[column * 4 + k]
        for (let r = 0; r < rows; r++) {
          const id = start + r * cols + c
          const i = id * 3
          const n = i + cols * 3
          const L = len[id + cols] || 1e-6
          qRotV(tv, 0, tq, 4, hang, n)
          const ex = pos[n] - pos[i]
          const ey = pos[n + 1] - pos[i + 1]
          const ez = pos[n + 2] - pos[i + 2]
          const e = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6
          const dx = ex / e
          const dy = ey / e
          const dz = ez / e
          tv[0] /= L
          tv[1] /= L
          tv[2] /= L
          tv[3] = dx
          tv[4] = dy
          tv[5] = dz
          qBetweenV(tq, 0, tv, 0)
          qMul(tq, 4, tq, 0, tq, 4)
          if (cols > 2) {
            const c0 = closed ? (c + cols - 1) % cols : Math.max(0, c - 1)
            const c1 = closed ? (c + 1) % cols : Math.min(cols - 1, c + 1)
            const a = (start + r * cols + c0) * 3
            const b = (start + r * cols + c1) * 3
            const a2 = a + cols * 3
            const b2 = b + cols * 3
            for (let k = 0; k < 3; k++) {
              tv[k] = bind[b + k] - bind[a + k] + bind[b2 + k] - bind[a2 + k]
              tv[3 + k] = pos[b + k] - pos[a + k] + pos[b2 + k] - pos[a2 + k]
            }
            qRotV(tv, 0, tq, 4, tv, 0)
            for (let o = 0; o < 6; o += 3) {
              const k = tv[o] * dx + tv[o + 1] * dy + tv[o + 2] * dz
              const x = tv[o] - dx * k
              const y = tv[o + 1] - dy * k
              const z = tv[o + 2] - dz * k
              const l = Math.sqrt(x * x + y * y + z * z) || 1e-6
              tv[o] = x / l
              tv[o + 1] = y / l
              tv[o + 2] = z / l
            }
            if (tv[0] * tv[3] + tv[1] * tv[4] + tv[2] * tv[5] > -0.2) {
              qBetweenV(tq, 0, tv, 0)
              qMul(tq, 4, tq, 0, tq, 4)
            }
          }
          for (let k = 0; k < 4; k++) rot[id * 4 + k] = tq[4 + k]
        }
      }
    }
  }

  private write(rig: Rig, at: Vector3) {
    const { pos, rot, bind, strips } = this
    for (let k = 0; k < 4; k++) back[k] = k < 3 ? -world[k] : world[k]
    for (let s = 0; s < strips.length; s++) {
      const { start, cols, rows, sheet } = strips[s]
      for (let k = 0; k < rows * cols; k++) {
        const i = (start + k) * 3
        tv[0] = pos[i] - at.x
        tv[1] = pos[i + 1] - at.y
        tv[2] = pos[i + 2] - at.z
        qRotV(tv, 0, back, 0, tv, 0)
        qInvMul(tq, 0, world, 0, rot, (start + k) * 4)
        writeMatrix(rig.matrices, (sheet.firstBone + k) * 16, tq, 0, tv, 0, bind, i)
      }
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
