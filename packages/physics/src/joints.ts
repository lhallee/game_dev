import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, type Entity, type Game, hypot } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { Body, type BodyData, type PhysicsService } from './service.ts'
import type { Structure } from './structure.ts'

/**
 * What a joint or a rope can hold on to: an entity with a `Body`, a piece of a
 * building, or null for the world itself. Whatever hangs from a piece of a
 * building goes along when that piece comes loose.
 */
export type Holder = Entity | PieceOf | null
export interface PieceOf {
  structure: Structure
  piece: number
}

/** What joints need from the service that owns them. */
export interface JointHost {
  readonly game: Game
  readonly physics: PhysicsService
}

const p = new Vector3()
const q = new Quaternion()
const g = new Vector3()

/** One side of a joint: a body, or a peg that stands in for the world or for a piece of a building. */
export class Grip {
  readonly holder: Holder
  readonly rigid: RAPIER.RigidBody
  readonly data: BodyData | null
  /** Where it holds on, in the body's own coordinates. */
  readonly local = new Vector3()
  private readonly host: JointHost
  /** The same point in the piece's coordinates, for pieces of buildings. */
  private readonly onPiece = new Vector3()
  /** World velocity right before the solver last ran. */
  readonly velocity = new Vector3()

  constructor(host: JointHost, holder: Holder, at: Vector3) {
    this.host = host
    this.holder = holder
    const { physics, game } = host
    if (typeof holder === 'number') {
      const data = game.world.get(holder, Body)
      if (!data?.rigid) throw new Error(`Entity ${holder} has no Body to join to. Give it one first, or use null to join to the world.`)
      this.data = data
      this.rigid = data.rigid
      physics.absolute(this.rigid.translation(p), p)
      this.local.subVectors(at, p).applyQuaternion(q.copy(this.rigid.rotation() as Quaternion).conjugate())
      return
    }
    this.data = null
    const desc = holder ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.fixed()
    physics.local(at, p)
    desc.setTranslation(p.x, p.y, p.z)
    if (holder) {
      placeOf(holder, p, q)
      desc.setRotation(q)
      this.onPiece.subVectors(at, p).applyQuaternion(q.conjugate())
    }
    this.rigid = physics.world.createRigidBody(desc)
  }

  /** False once whatever it held on to is gone. */
  get alive(): boolean {
    const { holder, host } = this
    if (typeof holder === 'number') return host.game.world.exists(holder) && host.game.world.get(holder, Body)?.rigid === this.rigid
    if (!holder) return true
    return holderAlive(holder)
  }

  /** Where the held point is now, in the world. */
  at(out: Vector3): Vector3 {
    this.host.physics.absolute(this.rigid.translation(out), out)
    return out.add(g.copy(this.local).applyQuaternion(q.copy(this.rigid.rotation() as Quaternion)))
  }
  turn(out: Quaternion): Quaternion {
    return out.copy(this.rigid.rotation() as Quaternion)
  }

  /** Move a peg along with its piece. Returns true if it moved. */
  follow(): boolean {
    const { holder, host } = this
    if (typeof holder === 'number' || !holder) return false
    placeOf(holder, p, q)
    p.add(g.copy(this.onPiece).applyQuaternion(q))
    host.physics.local(p, p)
    const was = this.rigid.translation(g) as Vector3
    if (Math.abs(was.x - p.x) + Math.abs(was.y - p.y) + Math.abs(was.z - p.z) < 1e-4) return false
    this.rigid.setNextKinematicTranslation(p)
    this.rigid.setNextKinematicRotation(q)
    return true
  }

  /** Remember how it moves right before the solver runs, so that `load` can tell what the solver did to it. */
  note() {
    if (this.data) this.rigid.linvel(this.velocity)
  }
  /** It's at rest, and so is whatever it was carrying a moment ago. */
  get asleep(): boolean {
    return !this.data || !this.rigid.isDynamic() || this.rigid.isSleeping()
  }
  /** Newtons it took in the last step to hold it, apart from what gravity did. */
  load(gravity: number, dt: number): number {
    const { rigid, velocity } = this
    if (this.asleep) return 0
    const v = rigid.linvel(g) as Vector3
    return hypot(v.x - velocity.x, v.y - velocity.y + gravity * rigid.gravityScale() * dt, v.z - velocity.z) * (rigid.mass() / dt)
  }

  dispose() {
    if (typeof this.holder !== 'number') this.host.physics.world.removeRigidBody(this.rigid)
  }
}

const holderAlive = ({ structure: s, piece }: PieceOf): boolean => {
  if (!s.active) return true
  const { state } = s.nodes[piece]
  return state !== 'gone' && state !== 'split'
}

/** Where a piece of a building is now, standing or not. */
export function placeOf({ structure: s, piece }: PieceOf, position: Vector3, quaternion: Quaternion) {
  const n = s.nodes[piece]
  if (n) {
    position.copy(n.position)
    quaternion.copy(n.quaternion)
    return
  }
  s.toWorld(s.blueprint.homes[piece], position)
  quaternion.copy(s.quaternion).multiply(turn.fromArray(s.plan.pieces[piece].quaternion))
}
const turn = new Quaternion()

export interface JointOptions {
  /** Where the two meet, in the world. */
  at: Vector3
  /**
   * Newtons it takes before it gives way. Unbreakable if left out. A weight
   * pulls with 13.5 N per kilogram. A blow counts as its momentum spread over
   * one step, so 10 kg at 3 m/s is 1800 N: give a lantern 1500 and a door 40000.
   */
  strength?: number
  /** Let the two things touch each other. Default false. */
  touch?: boolean
}

export type JointKind = 'weld' | 'ball' | 'hinge' | 'slider' | 'spring'

/** Two things joined together. */
export class Joint {
  readonly kind: JointKind
  readonly a: Grip
  readonly b: Grip
  strength: number
  /** Newtons it carried in the last step. */
  load = 0
  /** @internal Newtons with which something pressed on either side in the last step, and where it was. */
  pressed = 0
  readonly pressedFrom = new Vector3()
  /** @internal The last load came from something hitting it. */
  rammed = false
  /** It gave way, or one of its ends is gone. */
  broken = false
  /** @internal */
  readonly raw: RAPIER.ImpulseJoint
  protected readonly host: JointHost

  constructor(host: JointHost, kind: JointKind, a: Grip, b: Grip, data: RAPIER.JointData, o: JointOptions) {
    this.host = host
    this.kind = kind
    this.a = a
    this.b = b
    this.strength = o.strength ?? Number.POSITIVE_INFINITY
    this.raw = host.physics.world.createImpulseJoint(data, a.rigid, b.rigid, true)
    this.raw.setContactsEnabled(o.touch ?? false)
  }

  get alive(): boolean {
    return !this.broken && this.a.alive && this.b.alive
  }

  /** @internal Pegs move before the step. */
  follow() {
    if (this.a.follow()) this.b.rigid.wakeUp()
    if (this.b.follow()) this.a.rigid.wakeUp()
    this.a.note()
    this.b.note()
  }

  /** @internal Returns true if the last step was too much for it. */
  strained(gravity: number, dt: number): boolean {
    if (this.a.asleep && this.b.asleep) return false
    // Something rammed against a joint that doesn't budge barely changes speed, so count the ram itself too.
    const pulled = Math.max(this.a.load(gravity, dt), this.b.load(gravity, dt))
    this.rammed = this.pressed > pulled
    this.load = Math.max(pulled, this.pressed)
    this.pressed = 0
    if (this.strength === Number.POSITIVE_INFINITY) return false
    // The solver holds joints tight, so a gap means that it was overpowered.
    return (
      this.load > this.strength ||
      (this.kind !== 'slider' && this.kind !== 'spring' && this.a.at(m1).distanceToSquared(this.b.at(m2)) > 0.09)
    )
  }

  /** @internal */
  dispose() {
    if (this.raw.isValid()) this.host.physics.world.removeImpulseJoint(this.raw, true)
    this.broken = true
    this.a.dispose()
    this.b.dispose()
  }
}
const m1 = new Vector3()
const m2 = new Vector3()

export interface HingeOptions extends JointOptions {
  /** What it turns about, in the world. */
  axis: Vector3
  /** How far it can turn, in radians from where it was made. */
  limits?: [number, number]
  /** Share of its speed lost each second to a stiff or rusty pin. Default 0.4. */
  drag?: number
}

/** Turns about one axis: doors, wheels, seesaws, signs. */
export class Hinge extends Joint {
  private readonly pin: RAPIER.RevoluteImpulseJoint
  private readonly drag: number
  /** The pin's directions in each body's own coordinates. */
  private readonly frameA = new Quaternion()
  private readonly frameB = new Quaternion()
  limits: [number, number] | null = null

  constructor(host: JointHost, a: Grip, b: Grip, o: HingeOptions) {
    const axis = p.copy(o.axis).normalize()
    const frame = facing(axis, new Quaternion())
    const qa = a.turn(new Quaternion()).conjugate()
    const qb = b.turn(new Quaternion()).conjugate()
    super(
      host,
      'hinge',
      a,
      b,
      RAPIER.JointData.revoluteWithAxes(a.local, b.local, axis.clone().applyQuaternion(qa), axis.clone().applyQuaternion(qb)),
      o,
    )
    this.pin = this.raw as RAPIER.RevoluteImpulseJoint
    // Matching frames make its angle 0 right now.
    this.pin.setFrameX1(this.frameA.copy(qa).multiply(frame))
    this.pin.setFrameX2(this.frameB.copy(qb).multiply(frame))
    this.drag = o.drag ?? 0.4
    if (o.limits) this.limit(...o.limits)
    this.loose()
  }

  /** How far it has turned, in radians, from -π to π. */
  get angle(): number {
    this.a.turn(q).multiply(this.frameA).conjugate().multiply(this.b.turn(turn)).multiply(this.frameB)
    const a = 2 * Math.atan2(q.x, q.w)
    return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a
  }
  /** Radians per second. */
  get speed(): number {
    this.axis(along)
    return along.dot(this.b.rigid.angvel(g) as Vector3) - along.dot(this.a.rigid.angvel(g) as Vector3)
  }
  /** What it turns about right now, in the world. */
  axis(out: Vector3): Vector3 {
    return out.set(1, 0, 0).applyQuaternion(this.a.turn(q).multiply(this.frameA))
  }

  limit(low: number, high: number) {
    this.limits = [low, high]
    this.pin.setLimits(low, high)
  }

  /** Pull toward an angle like a spring. `stiffness` 20 is a lazy swing and 300 snaps to it. */
  drive(angle: number, stiffness = 60, damping = 2 * Math.sqrt(stiffness)) {
    const to = this.limits ? clamp(angle, ...this.limits) : angle
    this.pin.configureMotorPosition(to, stiffness, damping)
    this.wake()
  }
  /** Turn at a steady speed. `grip` says how firmly it keeps that speed against resistance. */
  spin(speed: number, grip = 12) {
    this.pin.configureMotorVelocity(speed, grip)
    this.wake()
  }
  /** Turn freely again. */
  loose() {
    this.pin.configureMotorVelocity(0, this.drag)
  }

  private wake() {
    this.a.rigid.wakeUp()
    this.b.rigid.wakeUp()
  }
}
const along = new Vector3()

/** A turn whose X axis points along `x`. */
export function facing(x: Vector3, out: Quaternion): Quaternion {
  const y = Math.abs(x.y) < 0.9 ? m1.set(0, 1, 0) : m1.set(0, 0, 1)
  const z = m2.crossVectors(x, y).normalize()
  y.crossVectors(z, x)
  return out.setFromRotationMatrix(basis.makeBasis(x, y, z))
}
const basis = new Matrix4()

export interface SliderOptions extends JointOptions {
  /** Which way it slides, in the world. */
  axis: Vector3
  /** How far it can go each way, in meters from where it was made. */
  limits?: [number, number]
}

/** Slides along one axis: a portcullis, a drawer, a lift. */
export class Slider extends Joint {
  private readonly rail: RAPIER.PrismaticImpulseJoint
  private readonly way: Vector3
  limits: [number, number] | null

  constructor(host: JointHost, a: Grip, b: Grip, o: SliderOptions) {
    const way = p.copy(o.axis).normalize()
    const frame = facing(way, new Quaternion())
    const qa = a.turn(new Quaternion()).conjugate()
    const qb = b.turn(new Quaternion()).conjugate()
    super(host, 'slider', a, b, RAPIER.JointData.prismatic(a.local, b.local, way.clone().applyQuaternion(qa)), o)
    this.way = way.clone().applyQuaternion(qa)
    this.rail = this.raw as RAPIER.PrismaticImpulseJoint
    this.rail.setFrameX1(qa.multiply(frame))
    this.rail.setFrameX2(qb.multiply(frame))
    this.limits = o.limits ?? null
    if (o.limits) this.rail.setLimits(...o.limits)
  }

  /** How far it has slid, in meters. */
  get offset(): number {
    this.b.at(m1).sub(this.a.at(m2))
    return m1.dot(m2.copy(this.way).applyQuaternion(this.a.turn(q)))
  }
  /** Pull toward a position like a spring. */
  drive(offset: number, stiffness = 60, damping = 2 * Math.sqrt(stiffness)) {
    this.rail.configureMotorPosition(this.limits ? clamp(offset, ...this.limits) : offset, stiffness, damping)
    this.a.rigid.wakeUp()
    this.b.rigid.wakeUp()
  }
  loose(drag = 0.4) {
    this.rail.configureMotorVelocity(0, drag)
  }
}

export interface BallOptions extends JointOptions {
  /** How far it can turn about each of the world's axes, in radians from where it was made. */
  limits?: { x?: [number, number]; y?: [number, number]; z?: [number, number] }
  /** Share of its spin lost each second. Default 0.4. */
  drag?: number
}

const ANGLES = { x: 3, y: 4, z: 5 } as const

/** Turns every way around one point: a hanging lantern, a shoulder. */
export class Ball extends Joint {
  constructor(host: JointHost, a: Grip, b: Grip, o: BallOptions) {
    super(host, 'ball', a, b, RAPIER.JointData.spherical(a.local, b.local), o)
    const { raw } = this
    raw.setFrameX1(a.turn(new Quaternion()).conjugate())
    raw.setFrameX2(b.turn(new Quaternion()).conjugate())
    for (const k of ['x', 'y', 'z'] as const) {
      const l = o.limits?.[k]
      if (l) limitAxis(raw, ANGLES[k], l[0], l[1])
    }
    this.hold(0, o.drag ?? 0.4)
  }

  /** Pull back toward the angle it was made at. 0 lets it swing freely. */
  hold(stiffness: number, damping: number) {
    for (const k of [3, 4, 5]) driveAxis(this.raw, k, 0, stiffness, damping)
  }
}

/** Rapier 0.21 can limit and drive each axis of a ball joint, but the class it returns for one has no way to ask. */
interface RawJoints {
  jointSetLimits(joint: number, axis: number, low: number, high: number): void
  jointConfigureMotor(joint: number, axis: number, angle: number, speed: number, stiffness: number, damping: number): void
}
const rawOf = (j: RAPIER.ImpulseJoint) => (j as unknown as { rawSet: RawJoints }).rawSet

/** Limit one axis of a ball joint: 3, 4, and 5 are its turns about X, Y, and Z. */
export function limitAxis(j: RAPIER.ImpulseJoint, axis: number, low: number, high: number) {
  rawOf(j).jointSetLimits(j.handle, axis, low, high)
}
/** Pull one axis of a ball joint toward an angle, or only slow it down if `stiffness` is 0. */
export function driveAxis(j: RAPIER.ImpulseJoint, axis: number, angle: number, stiffness: number, damping: number) {
  rawOf(j).jointConfigureMotor(j.handle, axis, angle, 0, stiffness, damping)
}

export interface SpringOptions extends JointOptions {
  /** Where the other end holds on. */
  to: Vector3
  /** Meters at which it neither pulls nor pushes. Defaults to the distance between the ends. */
  length?: number
  /** Newtons per meter. */
  stiffness?: number
  damping?: number
}
