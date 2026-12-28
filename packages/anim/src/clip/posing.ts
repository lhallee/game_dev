import { clamp, DEG, smoothstep } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { B, bone, SIDES, type Side, sideSign } from '../bones.ts'
import { Body } from '../model/body.ts'
import { HAND_L, HAND_R, HIPS, PLANT, type Pose, restPose } from '../rig/pose.ts'
import { humanShape, type SkeletonShape } from '../rig/skeleton.ts'

/**
 * How poses are written down. Directions and places read like stage
 * directions and need no knowledge of bone axes:
 *
 *   - Triples of a limb are [out, up, forward]: `out` is away from the body, to
 *     that limb's own side. The same numbers on the other limb give a mirror image.
 *   - Triples of the body are [right, up, forward].
 *   - Angles are [bend forward, turn left, lean right] in degrees.
 *   - Distances are meters on a 1.7 m adult and scale with the body.
 */
export type V3 = readonly [number, number, number]

export interface ArmPose {
  /** Direction of the upper arm, relative to the chest. */
  upper?: V3
  /** Direction of the forearm, relative to the chest. */
  fore?: V3
  /** Instead of directions: where the wrist goes, measured from between the feet, and the elbow follows. */
  reach?: V3
  /** Which way the elbow points when using `reach`. */
  elbow?: V3
  /** Bend toward the palm, bend toward the thumb, and roll (palm up is positive), in degrees. */
  wrist?: V3
  /** Which way a held weapon points, [right, up, forward] in body space. Sets the wrist. */
  blade?: V3
  /** Which way its edge faces. */
  edge?: V3
  /** Raises and pushes forward the shoulder, in degrees. */
  shrug?: readonly [up: number, forward: number]
  hand?: HandShape
}

export interface LegPose {
  /** Where the sole is, measured from between the feet. A lifted heel turns about the ball of the foot, so 0 stays on the ground. */
  at?: V3
  /** Which way the knee points. */
  knee?: V3
  /** Angles of the foot itself: heel up, toes turned out, rolled outward. */
  foot?: V3
  /** Extra bend of the toes. They stay flat on the ground by themselves. */
  toe?: number
  /** Instead of a place: directions of the thigh and shin, for legs in the air. */
  thigh?: V3
  shin?: V3
  /** 0 when the foot is off the ground. Defaults from its height. */
  plant?: number
}

export interface PoseDef {
  /** How far the hips have moved from standing. */
  hips?: V3
  turn?: V3
  /** Bend from the hips to the chest. */
  spine?: V3
  /** Where the head faces in body space, so it stays level by itself. */
  head?: V3
  /** How much of the chest's motion the head follows, 0..1. */
  headFollows?: number
  armR?: ArmPose
  armL?: ArmPose
  legR?: LegPose
  legL?: LegPose
  /** Shorthands for both sides. */
  arms?: ArmPose
  legs?: LegPose
}

/** Curl of thumb, index, middle, ring, little (0 straight, 1 fist), then spread. */
export const HANDS = {
  relaxed: [0.22, 0.2, 0.28, 0.34, 0.4, 0.2],
  open: [0, 0.03, 0.03, 0.04, 0.06, 0.75],
  flat: [0.25, 0.02, 0.02, 0.02, 0.02, 0],
  fist: [0.95, 1, 1, 1, 1, 0],
  grip: [0.62, 0.78, 0.84, 0.88, 0.9, 0],
  point: [0.85, 0.02, 0.92, 0.96, 0.98, 0],
  cast: [0.02, 0.06, 0.3, 0.42, 0.24, 1],
  claw: [0.3, 0.42, 0.4, 0.42, 0.46, 1],
  pinch: [0.6, 0.52, 0.36, 0.26, 0.18, 0.4],
  cup: [0.4, 0.34, 0.36, 0.38, 0.42, 0],
  two: [0.7, 0.04, 0.06, 0.94, 0.96, 0.6],
} satisfies Record<string, readonly number[]>
export type HandShape = keyof typeof HANDS | readonly number[]

/** The body that clips are made on. Anyone can play them. */
export const REFERENCE = new Body({ age: 25, figure: 0.5, height: 1.7 })
const shape: SkeletonShape = humanShape(REFERENCE)
const joint = (b: number) => REFERENCE.joints[b]
const offset = (b: number, out: Vector3) => out.fromArray(shape.offset, b * 3)

const L_UPPER = REFERENCE.offsets[B.rightLowerArm].length()
const L_FORE = REFERENCE.offsets[B.rightHand].length()
const L_THIGH = REFERENCE.offsets[B.rightLowerLeg].length()
const L_SHIN = REFERENCE.offsets[B.rightFoot].length()
export const ANKLE = joint(B.rightFoot)
const STANCE = joint(B.rightUpperLeg).x
/** Ball and heel relative to the ankle. */
export const BALL = new Vector3(0, -ANKLE.y, -0.105)
export const HEEL = new Vector3(0, -ANKLE.y, 0.045)

/** Standing easy. Anything a pose leaves out comes from here. */
export const STAND = {
  hips: [0, -0.012, 0],
  turn: [0, 0, 0],
  spine: [2, 0, 0],
  head: [0, 0, 0],
  arms: { upper: [0.24, -1, -0.05], fore: [0.12, -1, 0.26], wrist: [8, 0, 10], hand: 'relaxed' },
  legs: { at: [0.085, 0, 0], foot: [0, 0, 0], knee: [0.14, 0, 1] },
} satisfies PoseDef

/** Angles to a rotation. */
export function angles(a: V3, out = new Quaternion()): Quaternion {
  const [p, y, r] = a
  return out
    .setFromAxisAngle(Y, y * DEG)
    .multiply(q1.setFromAxisAngle(X, -p * DEG))
    .multiply(q1.setFromAxisAngle(Z, -r * DEG))
}
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const q1 = new Quaternion()
const m1 = new Matrix4()

/** A limb triple as a vector in body space. */
const limb = (v: V3, side: number, out = new Vector3()) => out.set(v[0] * side, v[1], -v[2])

/** Combine a pose with changes to it, limb by limb. */
export function mergePose(base: PoseDef, change: PoseDef): PoseDef {
  const out: PoseDef = { ...base, ...change }
  delete out.arms
  delete out.legs
  for (const k of ['armR', 'armL'] as const) {
    const a = { ...base.arms, ...base[k] }
    const b = { ...change.arms, ...change[k] }
    // A new way of placing the arm replaces the old one.
    if (b.reach) {
      delete a.upper
      delete a.fore
    }
    if (b.upper || b.fore) {
      delete a.reach
      delete a.elbow
    }
    if (b.wrist) {
      delete a.blade
      delete a.edge
    }
    if (b.blade) delete a.wrist
    out[k] = { ...a, ...b }
  }
  for (const k of ['legR', 'legL'] as const) {
    const a = { ...base.legs, ...base[k] }
    const b = { ...change.legs, ...change[k] }
    if (b.at) {
      delete a.thigh
      delete a.shin
      if (b.foot === undefined) a.foot = [0, a.foot?.[1] ?? 0, 0]
      delete a.plant
    }
    if (b.thigh || b.shin) {
      delete a.at
      delete a.plant
    }
    out[k] = { ...a, ...b }
  }
  return out
}

/** The same pose on the other side of the body. */
export function flipPose(d: PoseDef): PoseDef {
  const turn = (v?: V3) => v && ([v[0], -v[1], -v[2]] as const)
  const side = (v?: V3) => v && ([-v[0], v[1], v[2]] as const)
  const arm = (a?: ArmPose) => a && { ...a, ...(a.blade ? { blade: side(a.blade) } : {}), ...(a.edge ? { edge: side(a.edge) } : {}) }
  const leg = (l?: LegPose) => l && { ...l }
  const out: PoseDef = {}
  if (d.hips) out.hips = side(d.hips)
  if (d.turn) out.turn = turn(d.turn)
  if (d.spine) out.spine = turn(d.spine)
  if (d.head) out.head = turn(d.head)
  if (d.headFollows !== undefined) out.headFollows = d.headFollows
  if (d.armL) out.armR = arm(d.armL)
  if (d.armR) out.armL = arm(d.armR)
  if (d.arms) out.arms = d.arms
  if (d.legL) out.legR = leg(d.legL)
  if (d.legR) out.legL = leg(d.legR)
  if (d.legs) out.legs = d.legs
  return out
}

/** Rotation of a limb bone from its direction and its hinge axis. */
export function aimLimb(dir: Vector3, hinge: Vector3, side: number, out: Quaternion): Quaternion {
  // In the zero pose the arm runs along side * X and its elbow turns about side * Y.
  ax.copy(dir).multiplyScalar(side)
  ay.copy(hinge).addScaledVector(dir, -hinge.dot(dir)).normalize().multiplyScalar(side)
  az.crossVectors(ax, ay)
  return out.setFromRotationMatrix(m1.makeBasis(ax, ay, az))
}
const ax = new Vector3()
const ay = new Vector3()
const az = new Vector3()

/** Which way the kneecap faces on a straight leg pointing along [out, up, forward], if the leg only swung there from standing. */
export function kneecap(thigh: V3): V3 {
  const pitch = Math.atan2(thigh[2], -thigh[1])
  return [0.12, Math.sin(pitch), Math.cos(pitch)]
}

/** Where the middle joint goes so two segments reach a target. Returns the target, pulled in if it was too far. */
export function bend(from: Vector3, to: Vector3, a: number, b: number, pole: Vector3, mid: Vector3): Vector3 {
  const d = to.clone().sub(from)
  const far = d.length()
  const len = clamp(far, Math.abs(a - b) + 0.01, (a + b) * 0.9995)
  d.divideScalar(Math.max(far, 1e-6))
  const x = (a * a - b * b + len * len) / (2 * len)
  const h = Math.sqrt(Math.max(0, a * a - x * x))
  const side = pole.clone().addScaledVector(d, -pole.dot(d))
  if (side.lengthSq() < 1e-8) side.set(d.y, -d.x, 0.01)
  side.normalize()
  mid.copy(from).addScaledVector(d, x).addScaledVector(side, h)
  return from.clone().addScaledVector(d, len)
}

/** How a collarbone turns when its arm points along `dir`: it goes along with a raised or reaching arm. */
export function collarbone(chest: Quaternion, dir: Vector3, side: number, shrug: ArmPose['shrug'], out = new Quaternion()): Quaternion {
  const local = vC.copy(dir).applyQuaternion(qA.copy(chest).invert())
  const up = smoothstep(-0.25, 1, local.y) * 26 + (shrug?.[0] ?? 0)
  const fwd = clamp(-local.z, -0.6, 1) * 13 * smoothstep(-1.1, -0.2, local.y) + (shrug?.[1] ?? 0)
  return out
    .copy(chest)
    .multiply(q1.setFromAxisAngle(Z, up * DEG * side))
    .multiply(q1.setFromAxisAngle(Y, fwd * DEG * side))
}

/** Which way the elbow turns for an arm along `u` and then `f`. A straight arm has no bend to read, so its elbow is taken to point down and back. */
export function elbowHinge(u: Vector3, f: Vector3, chest: Quaternion, side: number, out = new Vector3()): Vector3 {
  out.crossVectors(u, f)
  const straight = smoothstep(0.12, 0.02, out.length())
  vA.set(0.3 * side, -0.3, 0.9).applyQuaternion(chest)
  vA.addScaledVector(u, -vA.dot(u)).normalize()
  vB.crossVectors(vA, u).normalize()
  return out
    .normalize()
    .multiplyScalar(1 - straight)
    .addScaledVector(vB, straight)
    .normalize()
}

const vA = new Vector3()
const vB = new Vector3()
const vC = new Vector3()
const vD = new Vector3()
const qA = new Quaternion()
const qB = new Quaternion()
const qC = new Quaternion()
const ID = new Quaternion()

/** Turn a pose description into bone rotations. Leaves out nothing: merge with `STAND` first, or let this do it. */
export function makePose(def: PoseDef, out: Pose = restPose()): Pose {
  const d = mergePose(STAND, def)
  const G: Quaternion[] = []
  const P: Vector3[] = []
  const put = (b: number, global: Quaternion, parent: number) => {
    G[b] = global
    const l = parent < 0 ? global : qC.copy(G[parent]).invert().multiply(global)
    l.normalize().toArray(out, b * 4)
    const p = new Vector3()
    if (parent >= 0) p.copy(offset(b, vD)).applyQuaternion(G[parent]).add(P[parent])
    P[b] = p
  }

  const h = d.hips as V3
  out[HIPS] = h[0] / shape.legs
  out[HIPS + 1] = h[1] / shape.legs
  out[HIPS + 2] = -h[2] / shape.legs
  put(B.hips, angles(d.turn as V3), -1)
  P[B.hips].copy(offset(B.hips, vD)).add(vA.set(h[0], h[1], -h[2]))

  // A spine bends in the middle, not at one joint.
  const s = d.spine as V3
  const share = [0.32, 0.34, 0.34]
  ;[B.spine, B.chest, B.upperChest].forEach((b, i) => {
    const parent = [B.hips, B.spine, B.chest][i]
    put(b, G[parent].clone().multiply(angles([s[0] * share[i], s[1] * share[i], s[2] * share[i]])), parent)
  })
  const chest = G[B.upperChest]

  const face = angles(d.head as V3, qA)
  if (d.headFollows) face.slerp(qB.copy(chest).multiply(q1.copy(face)), d.headFollows)
  const rel = chest.clone().invert().multiply(face)
  if (rel.w < 0) rel.set(-rel.x, -rel.y, -rel.z, -rel.w)
  const neck = ID.clone().slerp(rel, 0.42)
  put(B.neck, chest.clone().multiply(neck), B.upperChest)
  put(B.head, face.clone(), B.neck)
  for (const b of [B.leftEye, B.rightEye, B.jaw]) put(b, face.clone(), B.head)

  for (const side of SIDES) arm(side, (side === 'left' ? d.armL : d.armR) as ArmPose)
  for (const side of SIDES) leg(side, (side === 'left' ? d.legL : d.legR) as LegPose)
  return out

  function arm(side: Side, a: ArmPose) {
    const x = sideSign(side)
    const ids = [bone(side, 'Shoulder'), bone(side, 'UpperArm'), bone(side, 'LowerArm'), bone(side, 'Hand')]
    const u = new Vector3()
    const f = new Vector3()
    const hinge = new Vector3()

    const shoulder = (dir: Vector3) => {
      const g = collarbone(chest, dir, x, a.shrug)
      put(ids[0], g, B.upperChest)
      return vA.copy(offset(ids[1], vD)).applyQuaternion(g).add(P[ids[0]]).clone()
    }

    if (a.reach) {
      const target = limb(a.reach, x)
      const from = shoulder(vB.copy(target).sub(P[B.upperChest]).normalize())
      const pole = a.elbow ? limb(a.elbow, x) : new Vector3(0.45 * x, -0.75, 0.45).applyQuaternion(qB.copy(chest))
      const mid = new Vector3()
      const end = bend(from, target, L_UPPER, L_FORE, pole, mid)
      u.copy(mid).sub(from).normalize()
      f.copy(end).sub(mid).normalize()
    } else {
      limb(a.upper ?? STAND.arms.upper, x, u)
        .normalize()
        .applyQuaternion(chest)
      limb(a.fore ?? a.upper ?? STAND.arms.fore, x, f)
        .normalize()
        .applyQuaternion(chest)
      shoulder(u)
    }
    elbowHinge(u, f, chest, x, hinge)

    put(ids[1], aimLimb(u, hinge, x, new Quaternion()), ids[0])
    const fore = aimLimb(f, hinge, x, new Quaternion())
    const hand = new Quaternion()
    if (a.blade) {
      const b = vA.set(a.blade[0], a.blade[1], -a.blade[2]).normalize()
      const e = a.edge ? vB.set(a.edge[0], a.edge[1], -a.edge[2]) : vB.copy(f)
      e.addScaledVector(b, -e.dot(b))
      if (e.lengthSq() < 1e-6) e.copy(f).addScaledVector(b, -f.dot(b))
      e.normalize()
      ax.copy(e).multiplyScalar(x)
      az.copy(b).negate()
      ay.crossVectors(az, ax)
      hand.setFromRotationMatrix(m1.makeBasis(ax, ay, az))
    } else {
      const [flex, toThumb, roll] = a.wrist ?? STAND.arms.wrist
      hand
        .copy(fore)
        .multiply(q1.setFromAxisAngle(X, -roll * DEG * x))
        .multiply(q1.setFromAxisAngle(Y, toThumb * DEG * x))
        .multiply(q1.setFromAxisAngle(Z, -flex * DEG * x))
    }
    // The forearm turns with the hand. Share the twist so the wrist doesn't pinch.
    const wrist = qA.copy(fore).invert().multiply(hand)
    const twist = 2 * Math.atan2(wrist.x, wrist.w)
    const wrapped = Math.atan2(Math.sin(twist), Math.cos(twist))
    fore.multiply(q1.setFromAxisAngle(X, wrapped * 0.5))
    put(ids[2], fore, ids[1])
    put(ids[3], hand, ids[2])
    const curls = typeof a.hand === 'string' ? HANDS[a.hand] : (a.hand ?? HANDS.relaxed)
    const at = side === 'left' ? HAND_L : HAND_R
    for (let i = 0; i < 6; i++) out[at + i] = curls[i] ?? 0
  }

  function leg(side: Side, l: LegPose) {
    const x = sideSign(side)
    const ids = [bone(side, 'UpperLeg'), bone(side, 'LowerLeg'), bone(side, 'Foot'), bone(side, 'Toes')]
    const from = vA.copy(offset(ids[0], vD)).applyQuaternion(G[B.hips]).add(P[B.hips]).clone()
    const t = new Vector3()
    const sh = new Vector3()
    const knee = new Vector3()
    const [fp, fy, fr] = l.foot ?? [0, 0, 0]
    const foot = angles([fp, fy * -x, fr * x], new Quaternion())
    let toe = l.toe ?? 0
    let plant = l.plant
    if (l.thigh || l.shin) {
      limb(l.thigh ?? [0.05, -1, 0], x, t)
        .normalize()
        .applyQuaternion(G[B.hips])
      limb(l.shin ?? l.thigh ?? [0, -1, 0], x, sh)
        .normalize()
        .applyQuaternion(G[B.hips])
      // Knees bend one way: forward. A straight leg has no bend to read, so its front is wherever swinging the hip would carry it.
      knee.copy(t).sub(sh)
      const straight = smoothstep(0.16, 0.01, knee.lengthSq())
      if (straight > 0) {
        const front = limb(l.knee ?? kneecap(l.thigh ?? [0.05, -1, 0]), x, vC).applyQuaternion(G[B.hips])
        knee
          .normalize()
          .multiplyScalar(1 - straight)
          .addScaledVector(front.normalize(), straight)
      }
      // The foot follows the shin when it is in the air.
      vB.copy(sh).negate()
      const shin = legBasis(sh, knee, new Quaternion())
      foot.premultiply(shin)
      plant ??= 0
    } else {
      const [px, py, pz] = l.at ?? [STANCE, 0, 0]
      const target = new Vector3(px * x, py, -pz)
      // Turn about the ball when the heel lifts, and about the heel when the toes lift.
      const pivot = fp > 0 ? BALL : HEEL
      const full = vB.copy(pivot).negate().applyQuaternion(foot).add(pivot)
      target.y += ANKLE.y
      target.add(full)
      const pole = limb(l.knee ?? [0.1, 0, 1], x).applyQuaternion(qB.copy(G[B.hips]).slerp(foot, 0.5))
      const mid = new Vector3()
      const end = bend(from, target, L_THIGH, L_SHIN, pole, mid)
      t.copy(mid).sub(from).normalize()
      sh.copy(end).sub(mid).normalize()
      knee.copy(t).sub(sh)
      if (knee.lengthSq() < 1e-5) knee.copy(pole)
      if (fp > 0) toe -= Math.min(fp, 62) * smoothstep(0.14, 0, py)
      plant ??= smoothstep(0.05, 0.01, py)
    }
    put(ids[0], legBasis(t, knee, new Quaternion()), B.hips)
    put(ids[1], legBasis(sh, knee, new Quaternion()), ids[0])
    put(ids[2], foot, ids[1])
    put(ids[3], foot.clone().multiply(q1.setFromAxisAngle(X, -toe * DEG)), ids[2])
    out[PLANT + (side === 'left' ? 0 : 1)] = plant
  }
}

/** Rotation of a leg bone that points along `dir` with its front toward `knee`. */
export function legBasis(dir: Vector3, knee: Vector3, out: Quaternion): Quaternion {
  ay.copy(dir).negate()
  az.copy(knee).addScaledVector(dir, -knee.dot(dir)).normalize().negate()
  ax.crossVectors(ay, az)
  return out.setFromRotationMatrix(m1.makeBasis(ax, ay, az))
}
