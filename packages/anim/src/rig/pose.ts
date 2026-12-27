import { BODY_BONES, MIRROR } from '../bones.ts'
import { type Arr, qLerp, qMul } from './quat.ts'

/**
 * A pose as one flat array: a rotation per body bone, then the hips, hands,
 * and feet. Every character shares this layout, so any clip plays on anyone.
 */
export const HIPS = BODY_BONES * 4
/** Per hand: curl of thumb, index, middle, ring, and little finger (0 straight, 1 fist), then spread. */
export const HAND_L = HIPS + 3
export const HAND_R = HAND_L + 6
/** How firmly each foot is planted, 0..1: left, right. */
export const PLANT = HAND_R + 6
export const POSE_SIZE = PLANT + 2

export type Pose = Float32Array

export function restPose(): Pose {
  const p = new Float32Array(POSE_SIZE)
  for (let i = 0; i < BODY_BONES; i++) p[i * 4 + 3] = 1
  p[PLANT] = p[PLANT + 1] = 1
  return p
}

/** o = a blended toward b. `mask` holds a weight per body bone; the hips' offset and feet follow the hips' weight. */
export function blendPose(o: Pose, a: Pose, b: Pose, t: number, mask?: ArrayLike<number>) {
  if (t <= 0 && o !== a) o.set(a)
  if (t <= 0) return
  for (let i = 0; i < BODY_BONES; i++) {
    const w = mask ? t * mask[i] : t
    if (w > 0) qLerp(o, i * 4, a, i * 4, b, i * 4, w)
    else if (o !== a) for (let k = 0; k < 4; k++) o[i * 4 + k] = a[i * 4 + k]
  }
  const hips = mask ? t * mask[0] : t
  for (let i = HIPS; i < HIPS + 3; i++) o[i] = a[i] + (b[i] - a[i]) * hips
  const hl = mask ? t * mask[LEFT_HAND] : t
  const hr = mask ? t * mask[RIGHT_HAND] : t
  for (let i = 0; i < 6; i++) {
    o[HAND_L + i] = a[HAND_L + i] + (b[HAND_L + i] - a[HAND_L + i]) * hl
    o[HAND_R + i] = a[HAND_R + i] + (b[HAND_R + i] - a[HAND_R + i]) * hr
  }
  for (let i = PLANT; i < PLANT + 2; i++) o[i] = a[i] + (b[i] - a[i]) * hips
}
const LEFT_HAND = 12
const RIGHT_HAND = 16

const tmp = new Float32Array(4)
const ONE = Float32Array.of(0, 0, 0, 1)

/** Layer the difference between `b` and `base` on top of `o`. */
export function addPose(o: Pose, b: Pose, base: Pose, t: number, mask?: ArrayLike<number>) {
  if (t <= 0) return
  for (let i = 0; i < BODY_BONES; i++) {
    const w = mask ? t * mask[i] : t
    if (w <= 0) continue
    const k = i * 4
    // delta = inverse(base) * b
    tmp[0] = -base[k]
    tmp[1] = -base[k + 1]
    tmp[2] = -base[k + 2]
    tmp[3] = base[k + 3]
    qMul(tmp, 0, tmp, 0, b, k)
    qLerp(tmp, 0, ONE, 0, tmp, 0, w)
    qMul(o, k, o, k, tmp, 0)
  }
  const hips = mask ? t * mask[0] : t
  for (let i = HIPS; i < HIPS + 3; i++) o[i] += (b[i] - base[i]) * hips
}

/** The same pose seen in a mirror. `o` and `a` must be different arrays. */
export function mirrorPose(o: Arr, a: Arr) {
  for (let i = 0; i < BODY_BONES; i++) {
    const m = MIRROR[i] * 4
    o[i * 4] = a[m]
    o[i * 4 + 1] = -a[m + 1]
    o[i * 4 + 2] = -a[m + 2]
    o[i * 4 + 3] = a[m + 3]
  }
  o[HIPS] = -a[HIPS]
  o[HIPS + 1] = a[HIPS + 1]
  o[HIPS + 2] = a[HIPS + 2]
  for (let i = 0; i < 6; i++) {
    o[HAND_L + i] = a[HAND_R + i]
    o[HAND_R + i] = a[HAND_L + i]
  }
  o[PLANT] = a[PLANT + 1]
  o[PLANT + 1] = a[PLANT]
}
