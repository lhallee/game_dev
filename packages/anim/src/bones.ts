/**
 * The human skeleton every character shares. Names follow VRM, so models made
 * in VRoid Studio and most mocap data map onto it directly.
 *
 * In the zero pose every bone's rotation is identity and the character stands
 * in a T-pose facing -Z: arms along X, palms down, fingers straight.
 */
export const HUMAN_BONES = [
  'hips',
  'spine',
  'chest',
  'upperChest',
  'neck',
  'head',
  'leftEye',
  'rightEye',
  'jaw',
  'leftShoulder',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightShoulder',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'leftToes',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
  'rightToes',
  'leftThumbMetacarpal',
  'leftThumbProximal',
  'leftThumbDistal',
  'leftIndexProximal',
  'leftIndexIntermediate',
  'leftIndexDistal',
  'leftMiddleProximal',
  'leftMiddleIntermediate',
  'leftMiddleDistal',
  'leftRingProximal',
  'leftRingIntermediate',
  'leftRingDistal',
  'leftLittleProximal',
  'leftLittleIntermediate',
  'leftLittleDistal',
  'rightThumbMetacarpal',
  'rightThumbProximal',
  'rightThumbDistal',
  'rightIndexProximal',
  'rightIndexIntermediate',
  'rightIndexDistal',
  'rightMiddleProximal',
  'rightMiddleIntermediate',
  'rightMiddleDistal',
  'rightRingProximal',
  'rightRingIntermediate',
  'rightRingDistal',
  'rightLittleProximal',
  'rightLittleIntermediate',
  'rightLittleDistal',
] as const

export type HumanBone = (typeof HUMAN_BONES)[number]
export const BONE_COUNT = HUMAN_BONES.length
/** Bones before this index are animated by clips. The rest are fingers, driven by hand shapes. */
export const BODY_BONES = 25
export const FINGER_BONES = 15

/** Index of each bone by name. */
export const B = Object.fromEntries(HUMAN_BONES.map((n, i) => [n, i])) as Record<HumanBone, number>

const parents: Partial<Record<HumanBone, HumanBone>> = {
  spine: 'hips',
  chest: 'spine',
  upperChest: 'chest',
  neck: 'upperChest',
  head: 'neck',
  leftEye: 'head',
  rightEye: 'head',
  jaw: 'head',
}
for (const s of ['left', 'right'] as const) {
  Object.assign(parents, {
    [`${s}Shoulder`]: 'upperChest',
    [`${s}UpperArm`]: `${s}Shoulder`,
    [`${s}LowerArm`]: `${s}UpperArm`,
    [`${s}Hand`]: `${s}LowerArm`,
    [`${s}UpperLeg`]: 'hips',
    [`${s}LowerLeg`]: `${s}UpperLeg`,
    [`${s}Foot`]: `${s}LowerLeg`,
    [`${s}Toes`]: `${s}Foot`,
    [`${s}ThumbMetacarpal`]: `${s}Hand`,
    [`${s}ThumbProximal`]: `${s}ThumbMetacarpal`,
    [`${s}ThumbDistal`]: `${s}ThumbProximal`,
  })
  for (const f of ['Index', 'Middle', 'Ring', 'Little']) {
    Object.assign(parents, {
      [`${s}${f}Proximal`]: `${s}Hand`,
      [`${s}${f}Intermediate`]: `${s}${f}Proximal`,
      [`${s}${f}Distal`]: `${s}${f}Intermediate`,
    })
  }
}

/** Parent index of each bone, or -1 for the hips. Parents always come first. */
export const PARENT = Int8Array.from(HUMAN_BONES, (n) => (parents[n] ? B[parents[n] as HumanBone] : -1))

/** The same bone on the other side of the body. */
export const MIRROR = Uint8Array.from(HUMAN_BONES, (n) => {
  const other = n.startsWith('left') ? n.replace('left', 'right') : n.replace('right', 'left')
  return B[other as HumanBone]
})

export type Side = 'left' | 'right'
export const SIDES: readonly Side[] = ['left', 'right']
/** -1 for the left side, which is toward -X, and 1 for the right. */
export const sideSign = (s: Side) => (s === 'left' ? -1 : 1)
export const bone = (side: Side, part: string) => B[`${side}${part}` as HumanBone]
