import { clamp, lerp, smoothstep } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { B, bone, SIDES, type Side, sideSign } from '../bones.ts'
import { PLANT, type Pose } from './pose.ts'
import { qAxis, qBetween, qLerp, qMul, qRot } from './quat.ts'
import type { Rig } from './skeleton.ts'
import { toward } from './smooth.ts'

/**
 * Inverse kinematics: move joints so a hand, foot, or gaze lands where it
 * should. Everything works on a solved `Rig`, in character space, before
 * `rig.write()`.
 */
const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const t = new Vector3()
const ab = new Vector3()
const bc = new Vector3()
const at = new Vector3()
const axis = new Vector3()
const side = new Vector3()
const back = new Vector3()
const r0 = new Float32Array(4)
const r1 = new Float32Array(4)
const r2 = new Float32Array(4)
const g = new Float32Array(4)
const keep = new Float32Array(4)

const angle = (x: number) => Math.acos(clamp(x, -1, 1))

export interface LimbOptions {
  /** 0..1. Default 1. */
  weight?: number
  /** Direction the elbow or knee should point. Without it, the limb keeps bending the way it already does. */
  pole?: Vector3 | null
  /** Rotation of the hand or foot in character space. Without it, the hand or foot keeps the one it has. */
  turn?: Quaternion | null
}

/**
 * Bend a two-part limb so its end reaches `target`. Gives the distance left
 * over in meters, which is more than 0 only when the target is out of reach.
 */
export function twoBone(rig: Rig, upper: number, lower: number, end: number, target: Vector3, o: LimbOptions = {}): number {
  const w = o.weight ?? 1
  if (w <= 0) return 0
  rig.position(upper, a)
  rig.position(lower, b)
  rig.position(end, c)
  for (let k = 0; k < 4; k++) keep[k] = rig.q[end * 4 + k]
  t.copy(target)
  if (w < 1) t.lerpVectors(c, target, w)
  ab.subVectors(b, a)
  bc.subVectors(c, b)
  const l1 = ab.length()
  const l2 = bc.length()
  at.subVectors(t, a)
  const far = at.length()
  // A hair short of straight, where the bend direction would be lost.
  const d = clamp(far, Math.abs(l1 - l2) * 1.001 + 1e-4, (l1 + l2) * 0.9995)
  axis.crossVectors(ab, bc)
  const s0 = axis.length()
  if (s0 < 1e-3 * l1 * l2) hinge(rig, lower, axis)
  else axis.multiplyScalar(1 / s0)

  // Open or close the joint to the right distance.
  const now = angle(-ab.dot(bc) / (l1 * l2))
  const want = angle((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2))
  // Interior angle grows as the limb straightens, which turns the lower part back against the hinge.
  qAxis(r1, 0, axis.x, axis.y, axis.z, now - want)
  const e = Math.cos(now - want)
  const f = Math.sin(now - want)
  side.crossVectors(axis, bc)
  bc.multiplyScalar(e).addScaledVector(side, f)
  // Swing the whole limb so the end points at the target.
  c.addVectors(b, bc).sub(a)
  const len = c.length()
  at.multiplyScalar(1 / (far || 1))
  qBetween(r2, 0, c.x / len, c.y / len, c.z / len, at.x, at.y, at.z)
  if (o.pole) {
    // Roll about the line to the target until the joint faces the pole.
    qRot(r0, 0, r2, 0, ab.x, ab.y, ab.z)
    side.set(r0[0], r0[1], r0[2])
    side.addScaledVector(at, -side.dot(at))
    axis.copy(o.pole).addScaledVector(at, -o.pole.dot(at))
    if (side.lengthSq() > 1e-8 && axis.lengthSq() > 1e-8) {
      side.normalize()
      axis.normalize()
      const roll = Math.atan2(t.crossVectors(side, axis).dot(at), side.dot(axis))
      qAxis(r0, 0, at.x, at.y, at.z, roll * w)
      qMul(r2, 0, r0, 0, r2, 0)
    }
  }
  qMul(g, 0, rig.q, lower * 4, IDENTITY, 0)
  qMul(r1, 0, r2, 0, r1, 0)
  qMul(r1, 0, r1, 0, g, 0)
  qMul(r0, 0, r2, 0, rig.q, upper * 4)
  rig.setRotation(upper, r0)
  rig.setRotation(lower, r1)
  if (o.turn) {
    o.turn.toArray(g as unknown as number[])
    qLerp(keep, 0, keep, 0, g, 0, w)
  }
  rig.setRotation(end, keep)
  return Math.max(0, far - (l1 + l2))
}
const IDENTITY = Float32Array.of(0, 0, 0, 1)

/** Axis a straight elbow or knee bends about. */
function hinge(rig: Rig, lower: number, out: Vector3) {
  const left = rig.shape.names[lower].startsWith('left')
  const leg = rig.shape.names[lower].endsWith('Leg')
  qRot(r0, 0, rig.q, lower * 4, leg ? -1 : 0, leg ? 0 : left ? -1 : 1, 0)
  out.set(r0[0], r0[1], r0[2])
}

export const reachArm = (rig: Rig, s: Side, target: Vector3, o?: LimbOptions) =>
  twoBone(rig, bone(s, 'UpperArm'), bone(s, 'LowerArm'), bone(s, 'Hand'), target, o)
export const reachLeg = (rig: Rig, s: Side, target: Vector3, o?: LimbOptions) =>
  twoBone(rig, bone(s, 'UpperLeg'), bone(s, 'LowerLeg'), bone(s, 'Foot'), target, o)

const p1 = new Vector3()
const q1 = new Quaternion()
const q2 = new Quaternion()
const basis = new Matrix4()

/**
 * Put a hand around something: the handle's center at `target`, running along
 * the grip's +Y when `turn` is given. For weapons, ledges, levers, and reins.
 */
export function gripHand(rig: Rig, s: Side, target: Vector3, turn: Quaternion | null = null, weight = 1): number {
  const socket = rig.shape.sockets.find((x) => x.name === (s === 'left' ? 'handL' : 'handR'))
  if (!socket) return 0
  const hand = bone(s, 'Hand')
  if (turn) q1.copy(turn).multiply(q2.copy(socket.turn).invert())
  else rig.rotation(hand, q1)
  p1.copy(socket.at).applyQuaternion(q1)
  return reachArm(rig, s, p1.multiplyScalar(-1).add(target), { weight, turn: turn ? q1 : null })
}

/** How far an open hand can reach, from the shoulder to the fingertips. */
const armLength = (rig: Rig, s: Side) => {
  const { offset } = rig.shape
  const long = (b: number) => Math.hypot(offset[b * 3], offset[b * 3 + 1], offset[b * 3 + 2])
  return long(bone(s, 'LowerArm')) + long(bone(s, 'Hand')) + HAND * rig.shape.height
}
/** From the wrist to the fingertips, as a share of the body's height. */
const HAND = 0.098

/** Turn and bend the chest to help a hand get to `target`. Call it before the head looks anywhere. */
export function leanTo(rig: Rig, s: Side, target: Vector3, weight = 1) {
  if (weight <= 0) return
  rig.position(bone(s, 'UpperArm'), a)
  b.subVectors(target, a)
  const flat = Math.hypot(b.x, b.z)
  // Nothing within easy reach needs the whole body.
  const strain = smoothstep(0.55, 1.15, b.length() / armLength(rig, s)) * weight
  if (strain <= 0) return
  qRot(r0, 0, rig.q, B.upperChest * 4, 0, 0, -1)
  let yaw = Math.atan2(-b.x, -b.z) - Math.atan2(-r0[0], -r0[2])
  yaw -= Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI
  // The reaching shoulder goes first, so even straight ahead there is some turn.
  yaw = clamp(yaw * 0.3 - sideSign(s) * -0.16, -0.62, 0.62)
  const down = Math.atan2(-b.y, flat + 0.25 * rig.shape.height)
  aimSpine(rig, clamp(-down * 0.85 - 0.07, -0.75, 0.16) * strain, yaw * strain)
}

/** Reach out with an open hand, so its fingertips arrive at `target`. Gives the distance left over in meters. */
export function reachOut(rig: Rig, s: Side, target: Vector3, weight = 1): number {
  if (weight <= 0) return 0
  const upper = bone(s, 'UpperArm')
  const collar = bone(s, 'Shoulder')
  const k = rig.shape.height
  rig.position(upper, a)
  at.subVectors(target, a)
  // The shoulder rises toward whatever is almost out of reach.
  const strain = smoothstep(0.75, 1.1, at.length() / armLength(rig, s)) * weight
  at.normalize()
  if (strain > 0) {
    rig.position(collar, b)
    ab.subVectors(a, b).normalize()
    bc.copy(ab)
      .addScaledVector(at, 0.4 * strain)
      .normalize()
    qBetween(r0, 0, ab.x, ab.y, ab.z, bc.x, bc.y, bc.z)
    qMul(r1, 0, r0, 0, rig.q, collar * 4)
    rig.setRotation(collar, r1)
    rig.position(upper, a)
    at.subVectors(target, a).normalize()
  }
  // Fingers point at it, with the palm down and a little inward, and the wrist bent back.
  const out = sideSign(s)
  axis.set(-out * 0.45, -0.9, 0.1).addScaledVector(at, 0.35)
  axis.addScaledVector(at, -axis.dot(at)).normalize()
  bc.copy(at).addScaledVector(axis, -0.16).normalize()
  side.copy(axis).addScaledVector(bc, -axis.dot(bc)).normalize()
  p1.copy(bc).multiplyScalar(out)
  const up = side.negate()
  basis.makeBasis(p1, up, t.crossVectors(p1, up))
  q1.setFromRotationMatrix(basis)
  // The elbow hangs under the arm.
  axis.set(out * 0.35, -1, 0.35)
  c.copy(target).addScaledVector(bc, -HAND * k)
  p1.copy(c)
  return reachArm(rig, s, p1, { weight, turn: q1, pole: axis.clone() })
}

/**
 * Pull a chain of points so its last one reaches `target`, keeping every
 * segment's length (FABRIK). The first point stays put. For tails, tentacles,
 * necks, and ropes. `points` is x, y, z per joint; `lengths[i]` joins i and i + 1.
 */
export function fabrik(
  points: Float32Array | number[],
  lengths: ArrayLike<number>,
  target: { x: number; y: number; z: number },
  iterations = 12,
  tolerance = 1e-3,
): number {
  const n = lengths.length
  const x0 = points[0]
  const y0 = points[1]
  const z0 = points[2]
  let total = 0
  for (let i = 0; i < n; i++) total += lengths[i]
  const far = Math.hypot(target.x - x0, target.y - y0, target.z - z0)
  if (far >= total) {
    // Out of reach: point straight at it.
    const k = 1 / (far || 1)
    let d = 0
    for (let i = 1; i <= n; i++) {
      d += lengths[i - 1]
      points[i * 3] = x0 + (target.x - x0) * k * d
      points[i * 3 + 1] = y0 + (target.y - y0) * k * d
      points[i * 3 + 2] = z0 + (target.z - z0) * k * d
    }
    return far - total
  }
  const pull = (i: number, to: number, l: number) => {
    const dx = points[i * 3] - points[to * 3]
    const dy = points[i * 3 + 1] - points[to * 3 + 1]
    const dz = points[i * 3 + 2] - points[to * 3 + 2]
    const m = Math.hypot(dx, dy, dz)
    const k = m > 1e-9 ? l / m : 0
    points[i * 3] = points[to * 3] + dx * k
    points[i * 3 + 1] = points[to * 3 + 1] + (m > 1e-9 ? dy * k : l)
    points[i * 3 + 2] = points[to * 3 + 2] + dz * k
  }
  let miss = Infinity
  for (let pass = 0; pass < iterations; pass++) {
    points[n * 3] = target.x
    points[n * 3 + 1] = target.y
    points[n * 3 + 2] = target.z
    for (let i = n - 1; i >= 0; i--) pull(i, i + 1, lengths[i])
    points[0] = x0
    points[1] = y0
    points[2] = z0
    for (let i = 1; i <= n; i++) pull(i, i - 1, lengths[i - 1])
    miss = Math.hypot(points[n * 3] - target.x, points[n * 3 + 1] - target.y, points[n * 3 + 2] - target.z)
    if (miss < tolerance) break
  }
  return miss
}

/** Turn a run of bones so each points at the next of `points`, as left by `fabrik`. The first bone sits at the first point. */
export function fitChain(rig: Rig, bones: readonly number[], points: ArrayLike<number>) {
  for (let i = 0; i + 1 < bones.length; i++) {
    const k = bones[i]
    rig.position(k, a)
    rig
      .position(bones[i + 1], b)
      .sub(a)
      .normalize()
    c.set(points[i * 3 + 3] - points[i * 3], points[i * 3 + 4] - points[i * 3 + 1], points[i * 3 + 5] - points[i * 3 + 2]).normalize()
    qBetween(r0, 0, b.x, b.y, b.z, c.x, c.y, c.z)
    qMul(r1, 0, r0, 0, rig.q, k * 4)
    rig.setRotation(k, r1)
  }
}

// --- looking ----------------------------------------------------------------

/** How a gaze is shared: the chest, neck, and head each take part of the turn, and the eyes make up the rest. */
const GAZE = [
  { bone: B.upperChest, yaw: 0.16, pitch: 0.06, lag: 0.16 },
  { bone: B.neck, yaw: 0.32, pitch: 0.34, lag: 0.09 },
  { bone: B.head, yaw: 0.52, pitch: 0.6, lag: 0.065 },
] as const
const LIMIT_YAW = 1.32
const LIMIT_PITCH = 0.72

/**
 * Follows a point with the eyes, head, and chest. The eyes arrive first and
 * the body follows, which is what makes someone look alive.
 */
export class Gaze {
  /** Where the eyes ended up: right and up, -1..1. For the face. */
  readonly eyes = { x: 0, y: 0 }
  /** How far the head turned to look. */
  private readonly turned = new Float32Array(GAZE.length * 2)
  private ease = 0

  /** Aim at a point in character space, or look ahead again with null. `weight` limits how much the body joins in. */
  apply(rig: Rig, target: Vector3 | null, dt: number, weight = 1) {
    this.ease = toward(this.ease, target ? weight : 0, 0.1, dt)
    let yaw = 0
    let pitch = 0
    if (target) {
      rig.position(B.head, a)
      a.y += rig.shape.height * 0.05
      b.subVectors(target, a)
      // Relative to the chest, so a turned body doesn't break the neck.
      qRot(r0, 0, rig.q, B.upperChest * 4, 0, 0, -1)
      const facing = Math.atan2(-r0[0], -r0[2])
      yaw = Math.atan2(-b.x, -b.z) - facing
      yaw -= Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI
      pitch = Math.atan2(b.y, Math.hypot(b.x, b.z))
      // Behind the back there is nothing to look at: face forward instead of twisting to one side.
      const behind = smoothstep(2.6, 1.9, Math.abs(yaw))
      yaw *= behind
      pitch *= behind
      yaw = clamp(yaw, -LIMIT_YAW, LIMIT_YAW)
      pitch = clamp(pitch, -LIMIT_PITCH, LIMIT_PITCH)
    }
    let doneYaw = 0
    let donePitch = 0
    GAZE.forEach((j, i) => {
      const ty = this.turned
      ty[i * 2] = toward(ty[i * 2], yaw * j.yaw * this.ease, j.lag, dt)
      ty[i * 2 + 1] = toward(ty[i * 2 + 1], pitch * j.pitch * this.ease, j.lag, dt)
      const y = ty[i * 2]
      const p = ty[i * 2 + 1]
      doneYaw += y
      donePitch += p
      if (Math.abs(y) + Math.abs(p) < 1e-4) return
      qAxis(r1, 0, 0, 1, 0, y)
      // Pitch about the direction the bone faces after turning.
      qRot(r0, 0, rig.q, j.bone * 4, 1, 0, 0)
      const l = Math.hypot(r0[0], r0[2]) || 1
      qAxis(r2, 0, r0[0] / l, 0, r0[2] / l, p)
      qMul(r2, 0, r1, 0, r2, 0)
      qMul(r2, 0, r2, 0, rig.q, j.bone * 4)
      rig.setRotation(j.bone, r2)
    })
    // About 32 degrees of eye turn fills the socket.
    this.eyes.x = toward(this.eyes.x, clamp(-(yaw - doneYaw) * 1.8, -1, 1) * this.ease, 0.018, dt)
    this.eyes.y = toward(this.eyes.y, clamp((pitch - donePitch) * 1.8, -1, 1) * this.ease, 0.018, dt)
  }
}

/** Lean the chest up or down so an aimed weapon, hand, or spell follows the target. `pitch` in radians, up is positive. */
export function aimSpine(rig: Rig, pitch: number, yaw = 0) {
  if (Math.abs(pitch) + Math.abs(yaw) < 1e-3) return
  const share = [0.24, 0.32, 0.44]
  ;[B.spine, B.chest, B.upperChest].forEach((k, i) => {
    qAxis(r0, 0, 1, 0, 0, pitch * share[i])
    qAxis(r1, 0, 0, 1, 0, yaw * share[i])
    qMul(r0, 0, r1, 0, r0, 0)
    qMul(r0, 0, r0, 0, rig.q, k * 4)
    rig.setRotation(k, r0)
  })
}

// --- feet --------------------------------------------------------------------

/** What is underfoot: a height in world coordinates, and which way the surface faces. */
export interface GroundHit {
  y: number
  nx: number
  ny: number
  nz: number
}
/** Finds the ground near a point. Gives false where there is none. */
export type GroundAt = (x: number, y: number, z: number, out: GroundHit) => boolean

interface Foot {
  /** Height of the ground under this foot above the character's own ground. */
  rise: number
  nx: number
  nz: number
  /** World position the foot is holding, while it does. */
  held: boolean
  x: number
  z: number
  yaw: number
  /** How far the foot is from where the animation wants it. */
  offX: number
  offZ: number
  offYaw: number
  /** Extra lift while hurrying to a new spot. */
  hop: number
  /** Height of the ground when it was last looked at, to tell a moving floor from a new step. */
  floor: number
  /** Where the animation wanted the foot last frame, in the world. */
  wasX: number
  wasZ: number
  readonly contact: Footing
}

/** Where a foot meets the ground: for dust, prints, and debug drawings. */
export interface Footing {
  /** Under the ball of the foot, in the world. */
  readonly at: Vector3
  /** Which way the ground faces there. */
  readonly normal: Vector3
  /** Standing, rather than on its way to the next spot. */
  down: boolean
}

export interface FeetOptions {
  /** How firmly feet hold their spot, 0..1. */
  lock?: number
  /** How far the hips may sink or rise to reach uneven ground, in meters. */
  reach?: number
  /** Turn off ground following, for swimming and flying. */
  level?: number
}

const hit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0 }

/**
 * Keeps feet on the ground. Each foot follows the surface under it and tilts
 * to match; planted feet hold still instead of sliding; the hips sink so the
 * lower foot can reach.
 */
export class Feet {
  /** How much the hips moved to reach the ground, in meters. */
  drop = 0
  private readonly feet: Foot[] = SIDES.map(() => ({
    rise: 0,
    nx: 0,
    nz: 0,
    held: false,
    x: 0,
    z: 0,
    yaw: 0,
    offX: 0,
    offZ: 0,
    offYaw: 0,
    hop: 0,
    floor: Number.NaN,
    wasX: 0,
    wasZ: 0,
    contact: { at: new Vector3(), normal: new Vector3(0, 1, 0), down: false },
  }))
  private readonly ankle = [new Vector3(), new Vector3()]
  private readonly turn = [new Quaternion(), new Quaternion()]
  private fresh = true
  /** Height of the character's own ground last frame. */
  private wasY = 0

  /** Forget where the feet were, after a teleport. */
  reset() {
    this.fresh = true
  }
  /** Left and right, as of the last frame. */
  get footing(): readonly Footing[] {
    return this.contacts
  }
  private readonly contacts = this.feet.map((f) => f.contact)

  /** Remember where the animation put the feet. Call it before anything leans or shifts the body. */
  capture(rig: Rig) {
    SIDES.forEach((s, i) => {
      rig.position(bone(s, 'Foot'), this.ankle[i])
      rig.rotation(bone(s, 'Foot'), this.turn[i])
    })
  }

  /** How far back a foot has to land for its toes to clear the next step. Leaves the way there in `back`. */
  private toeRoom(i: number, x: number, z: number, y: number, k: number, cos: number, sin: number, ground: GroundAt) {
    if (!ground(x, y + 0.5 * k, z, hit)) return
    const floor = hit.y
    side.set(0, 0, -1).applyQuaternion(this.turn[i])
    const l = Math.hypot(side.x, side.z) || 1
    const dx = (side.x * cos + side.z * sin) / l
    const dz = (side.z * cos - side.x * sin) / l
    for (let by = 0; by <= 0.12; by += 0.03) {
      const reach = (TOES - by) * k
      if (ground(x + dx * reach, y + 0.5 * k, z + dz * reach, hit) && hit.y - floor > 0.05 * k && hit.y - floor < 0.5 * k) continue
      back.set(-dx * by * k, 0, -dz * by * k)
      return
    }
  }

  /** `at` and `yaw` place the character in the world. */
  solve(rig: Rig, pose: Pose, at: Vector3, yaw: number, dt: number, ground: GroundAt | null, o: FeetOptions = {}) {
    const k = rig.shape.height / 1.7
    const level = o.level ?? 1
    const lockStrength = (o.lock ?? 1) * level
    const cos = Math.cos(yaw)
    const sin = Math.sin(yaw)
    const soles = SIDES.map((s) => rig.shape.bindP[bone(s, 'Foot') * 3 + 1])
    let lowest = Infinity
    let pull = 0
    // Climbing a stair lifts the body in a moment. Feet and hips answer to the world, not to that.
    const climbed = this.fresh ? 0 : (at.y - this.wasY) * level
    this.wasY = at.y
    let carried = 0
    let standing = 0
    SIDES.forEach((_, i) => {
      const f = this.feet[i]
      const p = this.ankle[i]
      const plant = clamp(pose[PLANT + i], 0, 1) * level
      // Under the ball of the foot, which is where weight rests.
      side.set(0, 0, -0.07 * k).applyQuaternion(this.turn[i])
      const lx = p.x + side.x
      const lz = p.z + side.z
      const wx = at.x + lx * cos + lz * sin
      const wz = at.z - lx * sin + lz * cos

      // --- hold still while planted ---
      if (this.fresh) {
        f.held = false
        f.offX = f.offZ = f.offYaw = f.hop = 0
      }
      const flat = p.y - soles[i] < 0.1 * k
      const down = plant > 0.6 && flat && lockStrength > 0
      if (f.held) {
        const dx = f.x - wx
        const dz = f.z - wz
        let dy = f.yaw - yaw
        dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI
        const slack = 0.17 * k
        f.offX = dx * lockStrength
        f.offZ = dz * lockStrength
        f.offYaw = dy * lockStrength
        if (plant < 0.45 || !flat) f.held = false
        else if (Math.hypot(dx, dz) > slack || Math.abs(dy) > 0.75) {
          // Too far from where the body wants it: take a quick step.
          f.held = false
          f.hop = clamp(Math.hypot(dx, dz) * 0.5, 0.03, 0.09) * k
        }
      } else {
        // About to land with its toes in the next step? Then come down a little farther back.
        back.set(0, 0, 0)
        if (ground && plant > 0.1 && lockStrength > 0 && !this.fresh) this.toeRoom(i, wx, wz, at.y, k, cos, sin, ground)
        const settle = 0.5 ** (dt / 0.035)
        f.offX = back.x + (f.offX - back.x) * settle
        f.offZ = back.z + (f.offZ - back.z) * settle
        f.offYaw *= settle
        if (down && Math.hypot(f.offX - back.x, f.offZ - back.z) < 0.02 * k && Math.abs(f.offYaw) < 0.1) {
          f.held = true
          f.x = wx + f.offX
          f.z = wz + f.offZ
          f.yaw = yaw + f.offYaw
          f.floor = Number.NaN
        }
      }
      f.hop = toward(f.hop, 0, 0.05, dt)
      const gx = wx + f.offX
      const gz = wz + f.offZ

      // --- follow the surface ---
      let rise = 0
      let nx = 0
      let nz = 0
      let moved = 0
      if (ground && level > 0 && ground(gx, at.y + 0.5 * k, gz, hit)) {
        const h = hit.y - at.y
        if (h > -0.75 * k && h < 0.65 * k) {
          rise = h
          // To character space.
          nx = hit.nx * cos - hit.nz * sin
          nz = hit.nx * sin + hit.nz * cos
          // The same spot at another height means the floor itself moved: a lift, a boat, a bridge.
          if (f.held && Math.abs(hit.y - f.floor) < 0.2 * k) moved = hit.y - f.floor
          f.floor = hit.y
          // A foot on its way lifts over what is just ahead of it, and over the edge it is leaving.
          const [dx, dz] = [wx - f.wasX, wz - f.wasZ]
          const far = Math.hypot(dx, dz)
          if (plant < 0.5 && !this.fresh && far > 0.2 * dt)
            for (const reach of STRIDE) {
              if (!ground(gx + (dx / far) * reach * k, at.y + 0.5 * k, gz + (dz / far) * reach * k, hit)) continue
              const e = hit.y - at.y
              if (e > rise && e < 0.5 * k) rise = e
            }
        }
      }
      f.wasX = wx
      f.wasZ = wz
      if (f.held) {
        carried += moved
        standing++
      }
      const quick = this.fresh ? 0 : 1
      f.rise = quick ? toward(f.rise - climbed + moved, rise * level, plant > 0.5 ? 0.022 : 0.04, dt) : rise * level
      f.nx = quick ? toward(f.nx, nx, 0.05, dt) : nx
      f.nz = quick ? toward(f.nz, nz, 0.05, dt) : nz
      f.contact.at.set(gx, at.y + f.rise, gz)
      f.contact.normal.set(f.nx * cos + f.nz * sin, Math.sqrt(Math.max(0, 1 - f.nx * f.nx - f.nz * f.nz)), f.nz * cos - f.nx * sin)
      f.contact.down = plant > 0.5
      const heavy = 0.15 + plant
      pull += heavy
      // Hips go where the lower foot needs them, but a foot in the air gets less of a say.
      lowest = Math.min(lowest, lerp(Math.max(f.rise, 0), f.rise, clamp(plant * 1.4, 0.25, 1)))
    })
    if (pull === 0 || !Number.isFinite(lowest)) lowest = 0
    const limit = (o.reach ?? 0.42) * k
    // Stand a little into a slope rather than hanging from the higher foot.
    const higher = Math.max(this.feet[0].rise, this.feet[1].rise)
    const want = clamp(lerp(lowest, higher, 0.18), -limit, limit)
    this.drop = this.fresh ? want : toward(clamp(this.drop - climbed + carried / Math.max(1, standing), -limit, limit), want, 0.055, dt)
    this.fresh = false
    if (Math.abs(this.drop) > 1e-4) rig.shift(0, this.drop, 0)

    SIDES.forEach((s, i) => {
      const f = this.feet[i]
      const p = this.ankle[i]
      const plant = clamp(pose[PLANT + i], 0, 1) * level
      if (level === 0 && Math.abs(f.rise) + Math.abs(f.offX) + Math.abs(f.offZ) < 1e-4 && Math.abs(this.drop) < 1e-4) return
      // Offsets back into character space.
      const ox = f.offX * cos - f.offZ * sin
      const oz = f.offX * sin + f.offZ * cos
      q1.copy(this.turn[i])
      if (Math.abs(f.offYaw) > 1e-4) {
        qAxis(g, 0, 0, 1, 0, f.offYaw)
        q1.premultiply(q2.fromArray(g as unknown as number[]))
      }
      // Tilt about the point of contact, more when standing on it.
      const tilt = lerp(0.35, 1, plant)
      const ny = Math.sqrt(Math.max(0.2, 1 - f.nx * f.nx - f.nz * f.nz))
      side.set(f.nx * tilt, ny, f.nz * tilt).normalize()
      qBetween(g, 0, 0, 1, 0, side.x, side.y, side.z)
      q2.fromArray(g as unknown as number[])
      t.set(0, 0, -0.07 * k).applyQuaternion(this.turn[i])
      // Arm from the contact point up to the ankle.
      const ax = -t.x
      const az = -t.z
      p1.set(ax, p.y, az).applyQuaternion(q2)
      p1.x += p.x - ax + ox
      p1.y += f.rise + f.hop
      p1.z += p.z - az + oz
      q1.premultiply(q2)
      // Nothing to do on flat ground with nothing leaning.
      rig.position(bone(s, 'Foot'), c)
      if (c.distanceToSquared(p1) < 1e-8 && Math.abs(q1.dot(rig.rotation(bone(s, 'Foot'), q2))) > 0.99999) return
      reachLeg(rig, s, p1, { turn: q1 })
    })
  }
}

/** Meters ahead of and behind a moving foot to look for edges. */
const STRIDE = [0.1, 0.2, -0.12]
/** Meters from the ball of the foot to the tip of the boot. */
const TOES = 0.105

/** Where a hand's palm or a foot's sole rests, in character space. */
export function tipOf(rig: Rig, s: Side, limb: 'hand' | 'foot', out = new Vector3()): Vector3 {
  const k = rig.shape.height / 1.7
  return limb === 'hand'
    ? rig.point(bone(s, 'Hand'), out.set(sideSign(s) * 0.077 * k, -0.03 * k, 0), out)
    : rig.point(bone(s, 'Foot'), out.set(0, -rig.shape.bindP[bone(s, 'Foot') * 3 + 1], 0), out)
}
