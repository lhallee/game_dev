import { smoothstep } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { B, BODY_BONES, bone, PARENT, SIDES, sideSign } from '../bones.ts'
import { aimLimb, collarbone, elbowHinge, legBasis, REFERENCE } from '../clip/posing.ts'
import { HIPS, type Pose } from '../rig/pose.ts'
import { humanShape } from '../rig/skeleton.ts'

export const shape = humanShape(REFERENCE)
/** From the hips bone to halfway between the hip joints. */
const SEAT = new Vector3().fromArray(shape.offset, B.leftUpperLeg * 3).setX(0)
const REST = new Vector3().fromArray(shape.offset, 0)

/** Shoulders aren't exactly above the hips when we stand straight. */
const UPRIGHT = (() => {
  const joint = (b: number): Vector3 => (b < 0 ? new Vector3() : joint(PARENT[b]).add(new Vector3().fromArray(shape.offset, b * 3)))
  const lean = joint(B.leftUpperArm).sub(joint(B.leftUpperLeg)).setX(0).normalize()
  return new Quaternion().setFromUnitVectors(lean, new Vector3(0, 1, 0))
})()

/** Where the joints of one side are. All of this is in our axes: right, up, and back. */
export interface LimbPoints {
  shoulder: Vector3
  elbow: Vector3
  wrist: Vector3
  hip: Vector3
  knee: Vector3
  ankle: Vector3
  /** The ball of the foot. */
  ball: Vector3
}
export type Points = Record<'left' | 'right', LimbPoints>

/** Rotation whose X axis is exactly `x` and whose Y axis is as near to `y` as that allows. */
export function frame(x: Vector3, y: Vector3, out: Quaternion): Quaternion {
  ax.copy(x).normalize()
  az.crossVectors(ax, y).normalize()
  ay.crossVectors(az, ax)
  return out.setFromRotationMatrix(m.makeBasis(ax, ay, az))
}
const m = new Matrix4()
const ax = new Vector3()
const ay = new Vector3()
const az = new Vector3()
const u = new Vector3()
const f = new Vector3()
const hinge = new Vector3()
const knee = new Vector3()

/**
 * Turn the places of joints into rotations of our bones, in character space.
 * What places can't tell stays at its likeliest: hands go straight on from
 * the forearm, soles are level, and the head faces where the chest does.
 */
export function fitBody(p: Points, out: Quaternion[]) {
  const { left: l, right: r } = p
  const trunk = u.copy(l.shoulder).add(r.shoulder).sub(l.hip).sub(r.hip).normalize().clone()
  frame(f.copy(r.hip).sub(l.hip), trunk, out[B.hips]).multiply(UPRIGHT)
  frame(f.copy(r.shoulder).sub(l.shoulder), trunk, out[B.upperChest]).multiply(UPRIGHT)
  out[B.spine].slerpQuaternions(out[B.hips], out[B.upperChest], 1 / 3)
  out[B.chest].slerpQuaternions(out[B.hips], out[B.upperChest], 2 / 3)
  for (const b of [B.neck, B.head]) out[b].copy(out[B.upperChest])
  for (const side of SIDES) {
    const x = sideSign(side)
    const s = p[side]
    u.copy(s.elbow).sub(s.shoulder).normalize()
    f.copy(s.wrist).sub(s.elbow).normalize()
    collarbone(out[B.upperChest], u, x, undefined, out[bone(side, 'Shoulder')])
    elbowHinge(u, f, out[B.upperChest], x, hinge)
    aimLimb(u, hinge, x, out[bone(side, 'UpperArm')])
    aimLimb(f, hinge, x, out[bone(side, 'LowerArm')])
    out[bone(side, 'Hand')].copy(out[bone(side, 'LowerArm')])

    u.copy(s.knee).sub(s.hip).normalize()
    f.copy(s.ankle).sub(s.knee).normalize()
    // Knees bend forward. A straight leg has no bend to read, so its front is the front of the hips and the foot.
    knee.copy(u).sub(f)
    const straight = smoothstep(0.1, 0.004, knee.lengthSq())
    if (straight > 0) {
      const front = az.set(0, 0, -1).applyQuaternion(out[B.hips]).normalize()
      front.add(ay.copy(s.ball).sub(s.ankle).normalize())
      knee
        .normalize()
        .multiplyScalar(1 - straight)
        .addScaledVector(front.normalize(), straight)
    }
    const pole = knee.clone()
    legBasis(u, pole, out[bone(side, 'UpperLeg')])
    legBasis(f, pole, out[bone(side, 'LowerLeg')])
    level(u.copy(s.ball).sub(s.ankle), out[bone(side, 'Foot')])
    out[bone(side, 'Toes')].copy(out[bone(side, 'Foot')])
  }
}

/** Standing flat, facing along `forward`. */
export function level(forward: Vector3, out: Quaternion): Quaternion {
  return out.setFromAxisAngle(UP, Math.atan2(-forward.x, -forward.z))
}
const UP = new Vector3(0, 1, 0)

/** Write rotations in character space, and where the middle between the hip joints is, as a pose. */
export function writePose(all: readonly Quaternion[], seat: Vector3, out: Pose) {
  for (let b = 0; b < BODY_BONES; b++) {
    if (b === B.leftEye || b === B.rightEye || b === B.jaw) q.set(0, 0, 0, 1)
    else if (PARENT[b] < 0) q.copy(all[b])
    else q.copy(all[PARENT[b]]).invert().multiply(all[b]).normalize()
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
    q.toArray(out, b * 4)
  }
  v.copy(SEAT).applyQuaternion(all[B.hips]).negate().add(seat).sub(REST).divideScalar(shape.legs)
  v.toArray(out, HIPS)
}
const q = new Quaternion()
const v = new Vector3()
