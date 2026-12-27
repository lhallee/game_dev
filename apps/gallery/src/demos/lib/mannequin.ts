/** A jointed wooden figure, the kind artists pose. It shows ragdolls without needing a character. */
import { humanRagdoll, type Mechanics, type Ragdoll } from '@gf/physics'
import { type Builder, type Model, makeModel, type SurfaceLibrary, type V2, type V3 } from '@gf/procgen'
import * as THREE from 'three/webgpu'

const HEIGHT = 1.75

/** Joints of someone standing in a T-pose that faces -Z, as shares of their height: parent, x, y, z. */
const joints: Record<string, [string | null, number, number, number]> = {
  hips: [null, 0, 0.53, 0],
  spine: ['hips', 0, 0.585, 0],
  neck: ['spine', 0, 0.83, 0],
  head: ['neck', 0, 0.868, 0],
  leftUpperLeg: ['hips', -0.056, 0.51, 0],
  leftLowerLeg: ['leftUpperLeg', -0.06, 0.285, 0],
  leftFoot: ['leftLowerLeg', -0.06, 0.045, 0],
  leftToes: ['leftFoot', -0.06, 0.014, -0.078],
  leftUpperArm: ['spine', -0.112, 0.812, 0],
  leftLowerArm: ['leftUpperArm', -0.285, 0.812, 0],
  leftHand: ['leftLowerArm', -0.435, 0.812, 0],
}
for (const [name, [parent, x, y, z]] of Object.entries(joints))
  if (name.startsWith('left')) joints[name.replace('left', 'right')] = [parent?.replace('left', 'right') ?? null, -x, y, z]

/** Profiles of turned wood, from the joint to the far end: [radius, share of the length]. */
const turned: Record<string, V2[]> = {
  arm: [
    [0.012, 0.06],
    [0.026, 0.2],
    [0.03, 0.4],
    [0.024, 0.75],
    [0.013, 0.94],
  ],
  forearm: [
    [0.012, 0.06],
    [0.026, 0.22],
    [0.022, 0.6],
    [0.013, 0.94],
  ],
  thigh: [
    [0.018, 0.05],
    [0.043, 0.2],
    [0.041, 0.45],
    [0.028, 0.86],
    [0.018, 0.95],
  ],
  shin: [
    [0.016, 0.06],
    [0.034, 0.24],
    [0.03, 0.45],
    [0.017, 0.9],
    [0.014, 0.95],
  ],
  chest: [
    [0.03, 0.02],
    [0.058, 0.14],
    [0.078, 0.45],
    [0.09, 0.74],
    [0.066, 0.93],
    [0.028, 1],
  ],
}
const kinds: Record<string, keyof typeof turned> = { UpperArm: 'arm', LowerArm: 'forearm', UpperLeg: 'thigh', LowerLeg: 'shin' }

const wood = (b: Builder) => b.use({ surface: 'wood', tint: '#f3d9ae', wear: 0.3, loose: 0, bevel: 0.004 })
const pin = (b: Builder, r: number, at: V3 = [0, 0, 0]) => b.ball(r * HEIGHT, { at, tint: '#8a5a34' })

/** One limb in its bone's own space, with the joint at the origin. */
function limb(bone: string, end: V3): Model {
  const length = Math.hypot(...end)
  return makeModel(
    (b) => {
      wood(b)
      if (bone === 'head') {
        b.lathe(
          [
            [0.02, -0.02],
            [0.046, 0.02],
            [0.058, 0.07],
            [0.052, 0.12],
            [0.03, 0.15],
            [0, 0.158],
          ].map(([r, y]): V2 => [r * HEIGHT, y * HEIGHT]),
          { crease: 180, turn: [-0.05, 0, 0] },
        )
        pin(b, 0.022, [0, -0.026 * HEIGHT, 0])
        return
      }
      if (bone === 'hips') {
        b.ball(0.068 * HEIGHT, { squash: 0.72, at: [0, 0.006 * HEIGHT, 0] })
        for (const s of [-1, 1]) b.ball(0.046 * HEIGHT, { at: [s * 0.05 * HEIGHT, -0.018 * HEIGHT, 0] })
        pin(b, 0.03, [0, 0.055 * HEIGHT, 0])
        return
      }
      if (bone.endsWith('Foot')) {
        b.lathe(
          [
            [0.012, -0.02],
            [0.026, 0.01],
            [0.03, 0.05],
            [0.018, 0.115],
            [0, 0.125],
          ].map(([r, y]): V2 => [r * HEIGHT, y * HEIGHT]),
          { crease: 180, at: [0, -0.02 * HEIGHT, 0.02 * HEIGHT], turn: [-1.68, 0, 0] },
        )
        pin(b, 0.018)
        return
      }
      const kind = bone === 'spine' ? 'chest' : kinds[bone.replace(/left|right/, '')]
      const profile = turned[kind].map(([r, t]): V2 => [r * HEIGHT, t * length])
      // Limbs run along Y in the profile, and any way in the body.
      const e = new THREE.Euler().setFromQuaternion(
        new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...end).normalize()),
        'YXZ',
      )
      b.lathe(profile, { crease: 180, turn: [e.x, e.y, e.z] })
      pin(b, bone.endsWith('Leg') ? 0.026 : bone === 'spine' ? 0.034 : 0.02)
      if (bone === 'spine') for (const s of [-1, 1]) pin(b, 0.024, [s * 0.104 * HEIGHT, 0.226 * HEIGHT, 0])
      if (bone.endsWith('LowerArm')) b.ball(0.024 * HEIGHT, { at: end, squash: 1.5, turn: [e.x, e.y, e.z] })
    },
    { seed: bone, lods: false, collide: 'none' },
  )
}

const UP = new THREE.Vector3(0, 1, 0)
const models = new Map<string, Model>()
const rest = (name: string) => {
  const [, x, y, z] = joints[name]
  return new THREE.Vector3(x, y, z).multiplyScalar(HEIGHT)
}

export class Mannequin {
  readonly group = new THREE.Group()
  ragdoll: Ragdoll | null = null
  private readonly meshes = new Map<string, THREE.Object3D>()
  private readonly placed = new Map<string, { p: THREE.Vector3; q: THREE.Quaternion }>()

  constructor(surfaces: SurfaceLibrary) {
    for (const part of humanRagdoll) {
      const end = typeof part.to === 'string' ? rest(part.to).sub(rest(part.bone)) : new THREE.Vector3(...part.to).multiplyScalar(HEIGHT)
      let m = models.get(part.bone)
      if (!m) models.set(part.bone, (m = limb(part.bone, end.toArray())))
      const mesh = surfaces.mesh(m, { lods: false })
      this.meshes.set(part.bone, mesh)
      this.group.add(mesh)
    }
  }

  /** Stand it on a spot. `bends` turns single joints, in radians about X, Y, and Z. */
  pose(at: THREE.Vector3, yaw: number, bends: Record<string, V3> = {}, tilt: V3 = [0, 0, 0]): this {
    this.ragdoll = null
    this.placed.clear()
    for (const name of Object.keys(joints)) this.solve(name, at, yaw, bends, tilt)
    this.show()
    return this
  }

  private solve(
    name: string,
    at: THREE.Vector3,
    yaw: number,
    bends: Record<string, V3>,
    tilt: V3,
  ): { p: THREE.Vector3; q: THREE.Quaternion } {
    const [parent] = joints[name]
    const own = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(bends[name] ?? [0, 0, 0])))
    let p: THREE.Vector3
    let q: THREE.Quaternion
    if (parent) {
      const up = this.placed.get(parent) ?? this.solve(parent, at, yaw, bends, tilt)
      p = rest(name).sub(rest(parent)).applyQuaternion(up.q).add(up.p)
      q = up.q.clone().multiply(own)
    } else {
      q = new THREE.Quaternion()
        .setFromAxisAngle(UP, yaw)
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...tilt)))
        .multiply(own)
      p = rest(name).applyQuaternion(q).add(at)
    }
    const out = { p, q }
    this.placed.set(name, out)
    return out
  }

  /** Go limp from the pose it has. */
  drop(mechanics: Mechanics, velocity = new THREE.Vector3(), relax = 0.5) {
    this.ragdoll = mechanics.ragdoll({
      height: HEIGHT,
      mass: 46,
      velocity,
      relax,
      pose: (bone, p, q) => {
        const at = this.placed.get(bone)
        if (!at) return false
        p.copy(at.p)
        q.copy(at.q)
        return true
      },
    })
  }

  private show() {
    for (const [bone, mesh] of this.meshes) {
      const at = this.placed.get(bone) as { p: THREE.Vector3; q: THREE.Quaternion }
      mesh.position.copy(at.p)
      mesh.quaternion.copy(at.q)
    }
  }
  update(alpha: number) {
    if (!this.ragdoll) return
    for (const [bone, mesh] of this.meshes) this.ragdoll.read(bone, mesh.position, mesh.quaternion, alpha)
  }
}
