import type RAPIER from '@dimforge/rapier3d-compat'
import type { Entity } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import type { PhysicsService } from './service.ts'
import type { Structure, StructureNode } from './structure.ts'

const v = new Vector3()
const r = new Vector3()
const back = new Quaternion()

/** Parts that are still bonded together and fly as one rigid body. */
export class Cluster {
  readonly structure: Structure
  readonly body: RAPIER.RigidBody
  nodes: StructureNode[]
  /** World placement of the body, now and one step ago. Drawing blends between the two. */
  readonly position = new Vector3()
  readonly quaternion = new Quaternion()
  readonly lastPosition = new Vector3()
  readonly lastQuaternion = new Quaternion()
  readonly velocity = new Vector3()
  readonly spin = new Vector3()
  /** World position of the center of mass. */
  readonly center = new Vector3()
  mass = 0
  /** From the center of mass to the farthest corner. */
  radius = 0
  /** Seconds since it formed, and seconds it has been nearly still. */
  age = 0
  still = 0
  awake = true
  alive = true
  /** Bonds inside it have changed, so it may need to come apart. */
  dirty = false
  /** It came to rest: its body is fixed and costs the solver nothing. */
  resting = false
  /** @internal A large group gets its collision over several steps, and only then begins to move. */
  forming: { nodes: StructureNode[]; velocity: Vector3; spin: Vector3 } | null = null
  /** Whoever set it in motion. */
  source: Entity | null = null
  /** Seconds left in which it counts as aimed at something rather than just falling. */
  thrown = 0
  /** The field that holds it, and its place in that field. */
  field: { drop(c: Cluster): void } | null = null
  readonly seat = { ring: 0, radius: 1, tilt: 0, speed: 1, since: 0 }
  /** @internal When and how hard it last hit something. */
  hitAt = -1
  hitSpeed = 0
  /** @internal Its motion just before the last step. Slabs that crack off in a landing keep most of it. */
  readonly before = new Vector3()
  readonly spinBefore = new Vector3()
  /** @internal The part that took a landing hard enough to crack the rest, until it has come apart. */
  struck: StructureNode | null = null
  /** @internal The step in which a landing last ran through its seams. */
  shocked = -1
  private readonly com = new Vector3()

  constructor(structure: Structure, body: RAPIER.RigidBody, nodes: StructureNode[], position: Vector3, quaternion: Quaternion) {
    this.structure = structure
    this.body = body
    this.nodes = nodes
    this.position.copy(position)
    this.quaternion.copy(quaternion)
    this.lastPosition.copy(position)
    this.lastQuaternion.copy(quaternion)
    back.copy(quaternion).invert()
    for (const n of nodes) {
      n.local.subVectors(n.position, position).applyQuaternion(back)
      n.turn.multiplyQuaternions(back, n.quaternion)
      n.cluster = this
      n.state = 'moving'
    }
    this.weigh()
  }

  /** Recompute mass and center after parts are added or removed. */
  weigh() {
    const { com } = this
    com.set(0, 0, 0)
    this.mass = 0
    for (const n of this.nodes) {
      com.addScaledVector(n.local, n.mass)
      this.mass += n.mass
    }
    com.divideScalar(Math.max(1e-6, this.mass))
    this.radius = 0
    for (const n of this.nodes) this.radius = Math.max(this.radius, n.local.distanceTo(com) + n.radius)
    this.locate()
  }

  private locate() {
    this.center.copy(this.com).applyQuaternion(this.quaternion).add(this.position)
  }

  /** Copy the body's state after a step. */
  read(physics: PhysicsService) {
    const { body } = this
    this.before.copy(this.velocity)
    this.spinBefore.copy(this.spin)
    const asleep = body.isSleeping()
    if (asleep && !this.awake) return
    this.awake = !asleep
    this.lastPosition.copy(this.position)
    this.lastQuaternion.copy(this.quaternion)
    physics.absolute(body.translation(v), this.position)
    body.rotation(this.quaternion)
    if (!this.forming) {
      body.linvel(this.velocity)
      body.angvel(this.spin)
    }
    this.locate()
    this.placeNodes()
  }

  placeNodes() {
    for (const n of this.nodes) {
      n.position.copy(n.local).applyQuaternion(this.quaternion).add(this.position)
      n.quaternion.multiplyQuaternions(this.quaternion, n.turn)
    }
  }

  setVelocity(to: Vector3) {
    this.velocity.copy(to)
    this.still = 0
    if (this.forming) this.forming.velocity.copy(to)
    else this.body.setLinvel(to, true)
  }
  setSpin(to: Vector3) {
    this.spin.copy(to)
    if (this.forming) this.forming.spin.copy(to)
    else this.body.setAngvel(to, true)
  }
  /** How fast a point on it is moving. */
  velocityAt(p: Vector3, out: Vector3): Vector3 {
    r.subVectors(p, this.center)
    return out.crossVectors(this.spin, r).add(this.velocity)
  }
  /** How fast a point on it was moving before the last step. */
  velocityBefore(p: Vector3, out: Vector3): Vector3 {
    r.subVectors(p, this.center)
    return out.crossVectors(this.spinBefore, r).add(this.before)
  }
}
