import RAPIER from '@dimforge/rapier3d-compat'
import { clamp } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { driveAxis, facing, type JointHost, limitAxis } from './joints.ts'
import { Layer } from './layers.ts'

type Range = [number, number]

/**
 * One solid part of a body. Angles are relative to its parent, in radians, and
 * 0 is the pose in which every bone's rotation is identity.
 */
export interface RagdollPart {
  /** The bone at its joint. */
  bone: string
  /** Leave out for the root. */
  parent?: string
  /** The bone at its far end, or how far it reaches from the joint as shares of the body's height. */
  to: string | [number, number, number]
  /** Thickness, as a share of the body's height. */
  radius: number
  /** Share of the body's mass. */
  share: number
  /** How far it bends about each axis. An axis that's left out is locked, and a part with only one is a hinge. */
  bend: { x?: Range; y?: Range; z?: Range }
}

/**
 * A person, by VRM bone names, standing in a T-pose that faces -Z when every
 * rotation is identity. Bones that aren't listed keep still relative to their parent.
 */
export const humanRagdoll: readonly RagdollPart[] = [
  { bone: 'hips', to: 'spine', radius: 0.072, share: 0.17, bend: {} },
  { bone: 'spine', parent: 'hips', to: 'neck', radius: 0.078, share: 0.33, bend: { x: [-0.85, 0.35], y: [-0.55, 0.55], z: [-0.4, 0.4] } },
  {
    bone: 'head',
    parent: 'spine',
    to: [0, 0.095, 0],
    radius: 0.055,
    share: 0.08,
    bend: { x: [-0.7, 0.6], y: [-0.9, 0.9], z: [-0.5, 0.5] },
  },
  ...(['left', 'right'] as const).flatMap((s): RagdollPart[] => {
    // Limits are written for the left side, and mirrored for the right.
    const m = (a: number, b: number): Range => (s === 'left' ? [a, b] : [-b, -a])
    return [
      {
        bone: `${s}UpperArm`,
        parent: 'spine',
        to: `${s}LowerArm`,
        radius: 0.026,
        share: 0.03,
        bend: { x: [-1.2, 1.2], y: m(-1.9, 0.7), z: m(-1.2, 1.65) },
      },
      { bone: `${s}LowerArm`, parent: `${s}UpperArm`, to: `${s}Hand`, radius: 0.021, share: 0.025, bend: { y: m(-2.4, 0) } },
      {
        bone: `${s}UpperLeg`,
        parent: 'hips',
        to: `${s}LowerLeg`,
        radius: 0.04,
        share: 0.105,
        bend: { x: [-0.35, 1.9], y: [-0.5, 0.5], z: m(-0.7, 0.35) },
      },
      { bone: `${s}LowerLeg`, parent: `${s}UpperLeg`, to: `${s}Foot`, radius: 0.029, share: 0.055, bend: { x: [-2.3, 0] } },
      {
        bone: `${s}Foot`,
        parent: `${s}LowerLeg`,
        to: `${s}Toes`,
        radius: 0.02,
        share: 0.02,
        bend: { x: [-0.6, 0.5], y: [-0.25, 0.25], z: [-0.3, 0.3] },
      },
    ]
  }),
]

export interface RagdollOptions {
  /** Where each bone is right now, in the world. Write into the arguments, and return false for a bone that doesn't exist. */
  pose: (bone: string, position: Vector3, quaternion: Quaternion) => boolean
  /** Default `humanRagdoll`. */
  parts?: readonly RagdollPart[]
  /** Meters. Default 1.7. */
  height?: number
  /** Kilograms. Default 70. */
  mass?: number
  velocity?: Vector3
  /** Seconds over which the muscles let go. 0 goes limp at once. Default 0.35. */
  relax?: number
  /** Default `Layer.debris`, which touches the world and rubble and never blocks characters. */
  layer?: number
}

interface Limb {
  part: RagdollPart
  /** Null while it's frozen. */
  body: RAPIER.RigidBody | null
  joint: RAPIER.ImpulseJoint | null
  /** Bends at the moment it went limp: about X, Y, and Z, or about its one axis for a hinge. */
  start: number[]
  /** From the joint to the limb's middle, in the bone's own space. Twice that is its far end. */
  middle: Vector3
  position: Vector3
  quaternion: Quaternion
  lastPosition: Vector3
  lastQuaternion: Quaternion
}

const AXES = ['x', 'y', 'z'] as const
const UNIT = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) }
/** Slower than this, in m/s and rad/s, counts as lying still. */
const STILL = [0.14, 0.7]
const p = new Vector3()
const v = new Vector3()
const r = new Vector3()

/**
 * A character gone limp. Bodies follow the skeleton's shape, and joints bend
 * only the ways that joints do. Once it lies still, its bodies go away until
 * something disturbs it.
 */
export class Ragdoll {
  readonly limbs = new Map<string, Limb>()
  /** Seconds since it went limp. */
  age = 0
  gone = false
  /** It has no bodies right now, and stays the way it fell. */
  frozen = false
  readonly mass: number
  readonly height: number
  private readonly host: JointHost
  private readonly relax: number
  private readonly layer: number
  private readonly ordered: Limb[] = []
  private still = 0
  private tone = 1

  constructor(host: JointHost, o: RagdollOptions) {
    this.host = host
    this.mass = o.mass ?? 70
    this.height = o.height ?? 1.7
    this.relax = o.relax ?? 0.35
    this.layer = o.layer ?? Layer.debris
    for (const part of o.parts ?? humanRagdoll) {
      const position = new Vector3()
      const quaternion = new Quaternion()
      if (!o.pose(part.bone, position, quaternion))
        throw new Error(`The ragdoll needs a bone named "${part.bone}", and pose() has none. Pass \`parts\` that match this skeleton.`)
      quaternion.normalize()
      // Which way the limb runs, in the bone's own space.
      const along = new Vector3()
      if (typeof part.to === 'string') {
        if (!o.pose(part.to, along, new Quaternion()))
          throw new Error(`The ragdoll needs a bone named "${part.to}", where "${part.bone}" ends, and pose() has none.`)
        along.sub(position).applyQuaternion(quaternion.clone().conjugate())
      } else along.fromArray(part.to).multiplyScalar(this.height)
      if (part.parent && !this.limbs.has(part.parent))
        throw new Error(`Ragdoll part "${part.bone}" hangs from "${part.parent}", which must come earlier in the list.`)
      const limb: Limb = {
        part,
        body: null,
        joint: null,
        start: [],
        middle: along.multiplyScalar(0.5),
        position,
        quaternion,
        lastPosition: position.clone(),
        lastQuaternion: quaternion.clone(),
      }
      this.limbs.set(part.bone, limb)
      this.ordered.push(limb)
    }
    this.embody(o.velocity)
  }

  /** Give every limb a body where it is now. */
  private embody(velocity?: Vector3) {
    const { physics } = this.host
    for (const l of this.ordered) {
      physics.local(l.position, p)
      const desc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(l.quaternion)
        .setLinearDamping(0.05)
        .setAngularDamping(0.9)
      l.body = physics.world.createRigidBody(desc.setCcdEnabled((velocity?.length() ?? 0) > 12))
      const radius = l.part.radius * this.height
      const half = Math.max(1e-3, l.middle.length())
      const shape = RAPIER.ColliderDesc.capsule(Math.max(0.005, half - radius * 0.5), radius)
        .setTranslation(l.middle.x, l.middle.y, l.middle.z)
        .setRotation(new Quaternion().setFromUnitVectors(UNIT.y, p.copy(l.middle).divideScalar(half)))
        .setMass(l.part.share * this.mass)
      physics.addCollider(shape, { layer: this.layer, surface: 'flesh', friction: 0.8, restitution: 0 }, l.body)
      if (velocity) l.body.setLinvel(velocity, true)
      if (l.part.parent) this.connect(l, this.limbs.get(l.part.parent) as Limb)
    }
    this.frozen = false
    this.still = 0
    this.tense(this.tone)
  }

  private connect(l: Limb, parent: Limb) {
    const { bend } = l.part
    const back = parent.quaternion.clone().conjugate()
    // Where the joint is on the parent, and how far it's bent already.
    const at = l.position.clone().sub(parent.position).applyQuaternion(back)
    const q = back.multiply(l.quaternion)
    if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w)
    const { world } = this.host.physics
    const zero = { x: 0, y: 0, z: 0 }
    const free = AXES.filter((k) => bend[k])
    const [a, b] = [parent.body, l.body] as [RAPIER.RigidBody, RAPIER.RigidBody]
    // A pose that's already past a limit widens it. Otherwise the joint would snap back.
    const limit = (axis: number, [low, high]: Range, now: number) => {
      limitAxis(l.joint as RAPIER.ImpulseJoint, axis, Math.min(low, now), Math.max(high, now))
      l.start.push(now)
    }
    l.start = []
    if (free.length === 1) {
      const [k] = free
      // Whatever twist the pose has about other axes stays as it is.
      const now = 2 * Math.atan2(q[k], q.w)
      const turn = new Quaternion().setFromAxisAngle(UNIT[k], now)
      const rest = turn.conjugate().multiply(q)
      l.joint = world.createImpulseJoint(RAPIER.JointData.revolute(at, zero, UNIT[k]), a, b, true)
      const frame = facing(UNIT[k], new Quaternion())
      l.joint.setFrameX1(frame)
      l.joint.setFrameX2(rest.conjugate().multiply(frame))
      limit(3, bend[k] as Range, now)
    } else {
      l.joint = world.createImpulseJoint(RAPIER.JointData.spherical(at, zero), a, b, true)
      for (const [i, k] of AXES.entries()) limit(3 + i, bend[k] ?? [0, 0], 2 * Math.asin(clamp(q[k], -1, 1)))
    }
    l.joint.setContactsEnabled(false)
  }

  /** How strongly the muscles hold on to the pose it had when it went limp, 0..1. Set it for someone who is stunned and not dead. */
  tense(tone: number) {
    this.tone = tone
    for (const { joint, start } of this.ordered) {
      if (!joint) continue
      for (const [i, a] of start.entries()) driveAxis(joint, 3 + i, a, 160 * tone * tone, 3 + 14 * tone)
    }
  }

  get root(): Vector3 {
    return this.ordered[0].position
  }

  /** Where a bone is, between the last two steps. Returns false for bones that only follow their parent. */
  read(bone: string, position: Vector3, quaternion: Quaternion, alpha = this.host.game.time.alpha): boolean {
    const l = this.limbs.get(bone)
    if (!l) return false
    position.lerpVectors(l.lastPosition, l.position, alpha)
    quaternion.slerpQuaternions(l.lastQuaternion, l.quaternion, alpha)
    return true
  }

  /** Knock it. `velocity` is what a part right at the point gets, in m/s. */
  push(at: Vector3, velocity: Vector3, radius = 0.6) {
    this.wake()
    for (const l of this.ordered) {
      this.center(l, p)
      const k = 1 - p.distanceTo(at) / Math.max(1e-3, radius)
      // Joints pass it on, so even the far side gets some.
      l.body?.applyImpulse(v.copy(velocity).multiplyScalar(l.part.share * this.mass * Math.max(0.15, k)), true)
    }
  }
  /** Blow every part away from a point, or along a direction. */
  blast(at: Vector3, radius: number, speed: number, direction?: Vector3) {
    if (this.root.distanceTo(at) > radius + this.height) return
    this.wake()
    for (const l of this.ordered) {
      const { body } = l
      r.subVectors(this.center(l, p), at)
      const d = r.length()
      if (!body || d > radius) continue
      const m = l.part.share * this.mass
      if (direction) r.copy(direction)
      r.y += 0.35 * Math.max(0.2, r.length())
      body.applyImpulse(r.setLength(speed * (1 - d / radius) ** 0.7 * m), true)
      body.applyTorqueImpulse(v.set(r.z, 0, -r.x).multiplyScalar(0.02), true)
    }
  }
  /** Change every part's velocity toward the air's, for wind and whirlwinds. */
  drift(air: (at: Vector3, out: Vector3) => Vector3, dt: number) {
    for (const l of this.ordered) {
      if (air(this.center(l, p), r).lengthSq() < 9) continue
      this.wake()
      const body = l.body as RAPIER.RigidBody
      body.applyImpulse(r.sub(body.linvel(v) as Vector3).multiplyScalar(l.part.share * this.mass * Math.min(1, dt * 2.6)), true)
    }
  }

  /** World position of a limb's middle. */
  center(l: Limb, out: Vector3): Vector3 {
    return out.copy(l.middle).applyQuaternion(l.quaternion).add(l.position)
  }

  /** @internal After each step. */
  step(dt: number) {
    if (this.frozen) return
    const before = this.age
    this.age += dt
    if (before < this.relax) this.tense(Math.max(0, 1 - this.age / this.relax))
    const { physics } = this.host
    let quiet = true
    for (const l of this.ordered) {
      const body = l.body as RAPIER.RigidBody
      l.lastPosition.copy(l.position)
      l.lastQuaternion.copy(l.quaternion)
      physics.absolute(body.translation(p), l.position)
      l.quaternion.copy(body.rotation() as Quaternion)
      quiet &&= (body.linvel(p) as Vector3).length() < STILL[0] && (body.angvel(p) as Vector3).length() < STILL[1]
    }
    this.still = quiet ? this.still + dt : 0
    if (this.still > 0.7) this.freeze()
  }

  /** Keep the pose and stop simulating it. Happens by itself once it lies still. */
  freeze() {
    if (this.frozen) return
    this.frozen = true
    for (const l of this.ordered) {
      if (l.body) this.host.physics.removeBody(l.body)
      l.body = l.joint = null
      l.lastPosition.copy(l.position)
      l.lastQuaternion.copy(l.quaternion)
    }
  }
  /** Make it limp again after it froze. */
  wake() {
    if (this.frozen && !this.gone) this.embody()
  }

  /** @internal */
  dispose() {
    this.freeze()
    this.gone = true
  }
}
