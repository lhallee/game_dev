import { clamp, DEG, damp, hypot, Transform } from '@gf/core'
import { Layer } from '@gf/physics'
import { CatmullRomCurve3, type Quaternion, Vector3 } from 'three'
import { Motor } from '../motor.ts'
import { comfort } from './comfort.ts'
import { aim, direction, lookFrom, type Pose, verticalFov } from './pose.ts'
import type { CameraService, Rig } from './service.ts'

const v = new Vector3()
const dir = new Vector3()
const side = new Vector3()
const SOLID = { layers: Layer.terrain | Layer.static | Layer.giant }

/** Through the character's eyes. Hide the character's own head while this is in use. */
export class FirstPersonRig implements Rig {
  readonly steers = true
  private height = 1.6
  private y = Number.NaN
  private bob = 0
  private roll = 0

  enter() {
    this.y = Number.NaN
  }
  update(dt: number, out: Pose, cam: CameraService) {
    const t = cam.target === null ? undefined : cam.game.world.get(cam.target, Transform)
    if (!t || cam.target === null) return
    const m = cam.game.world.get(cam.target, Motor)
    this.height = damp(this.height, (m?.bodyHeight ?? 1.75) * 0.93, 14, dt)
    // Steps are smoothed. Falls are not.
    const y = t.viewPosition.y
    this.y = Number.isNaN(this.y) || Math.abs(this.y - y) > 0.8 ? y : damp(this.y, y, m?.grounded ? 16 : 60, dt)
    const speed = m ? hypot(m.velocity.x, m.velocity.z) : 0
    const walking = m?.mode === 'ground' ? Math.min(1, speed / 8) : 0
    this.bob += speed * dt * 1.15
    const k = comfort.motion * walking
    const sway = m?.mode === 'wallrun' ? -(m.wallNormal.x * Math.cos(cam.yaw) - m.wallNormal.z * Math.sin(cam.yaw)) * 11 : 0
    this.roll = damp(this.roll, sway * comfort.motion, 7, dt)
    out.position.set(t.viewPosition.x, this.y + this.height + Math.sin(this.bob * 2) * 0.022 * k, t.viewPosition.z)
    out.position.x += Math.cos(cam.yaw) * Math.sin(this.bob) * 0.02 * k
    out.position.z -= Math.sin(cam.yaw) * Math.sin(this.bob) * 0.02 * k
    aim(cam.yaw, cam.pitch, this.roll * DEG, out.quaternion)
    out.fov = damp(out.fov, verticalFov(comfort.fov + 14) + Math.min(9, Math.max(0, speed - 8) * 0.9) * comfort.motion, 6, dt)
  }
}

/** Circle a point, for menus, inspecting an item, or showing off a character. */
export class OrbitRig implements Rig {
  /** A point in the world, or a function that finds one each frame. */
  center: Vector3 | (() => Vector3)
  yaw: number
  pitch: number
  distance: number
  fov: number
  /** Radians per second when left alone. */
  spin: number
  /** Let the mouse or stick turn it. */
  interactive: boolean
  constructor(
    o: {
      center?: Vector3 | (() => Vector3)
      yaw?: number
      pitch?: number
      distance?: number
      fov?: number
      spin?: number
      interactive?: boolean
    } = {},
  ) {
    this.center = o.center ?? new Vector3()
    this.yaw = o.yaw ?? 0
    this.pitch = o.pitch ?? -0.2
    this.distance = o.distance ?? 4
    this.fov = o.fov ?? 40
    this.spin = o.spin ?? 0
    this.interactive = o.interactive ?? true
  }
  update(dt: number, out: Pose, cam: CameraService) {
    if (this.interactive) {
      this.yaw -= cam.game.input.look.x
      this.pitch = clamp(this.pitch + cam.game.input.look.y, -1.45, 1.2)
    }
    this.yaw += this.spin * dt
    const c = typeof this.center === 'function' ? this.center() : this.center
    direction(this.yaw, this.pitch, dir)
    out.position.copy(c).addScaledVector(dir, -this.distance)
    aim(this.yaw, this.pitch, 0, out.quaternion)
    out.fov = this.fov
  }
}

/**
 * A camera flown by the player: photo mode, and looking around while building
 * a level. Move with the stick, rise with jump, sink with slide, hurry with
 * sprint, and zoom with the wheel.
 */
export class PhotoRig implements Rig {
  yaw = 0
  pitch = 0
  /** Degrees. */
  roll = 0
  fov = 50
  speed = 5
  /** How far it may stray from where it began, in meters. */
  range: number
  /** Stop at walls. */
  solid: boolean
  private readonly home = new Vector3()
  private readonly at = new Vector3()
  private readonly velocity = new Vector3()

  constructor(o: { range?: number; solid?: boolean } = {}) {
    this.range = o.range ?? 25
    this.solid = o.solid ?? true
  }
  enter(_cam: CameraService, from: Pose) {
    this.home.copy(from.position)
    this.at.copy(from.position)
    this.velocity.set(0, 0, 0)
    direction(0, 0, dir).applyQuaternion(from.quaternion)
    this.yaw = Math.atan2(-dir.x, -dir.z)
    this.pitch = Math.asin(clamp(dir.y, -1, 1))
    this.fov = from.fov
  }
  update(dt: number, out: Pose, cam: CameraService) {
    const { input } = cam.game
    const zoom = this.fov / 55
    this.yaw -= input.look.x * zoom
    this.pitch = clamp(this.pitch + input.look.y * zoom, -1.5, 1.5)
    if (input.consume('spellPrev', 0.1)) this.fov = Math.max(12, this.fov * 0.92)
    if (input.consume('spellNext', 0.1)) this.fov = Math.min(95, this.fov / 0.92)
    direction(this.yaw, this.pitch, dir)
    side.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))
    v.set(0, (input.down('jump') ? 1 : 0) - (input.down('slide') ? 1 : 0), 0)
    v.addScaledVector(dir, input.move.y).addScaledVector(side, input.move.x)
    v.multiplyScalar(this.speed * (input.down('sprint') ? 3 : 1))
    this.velocity.lerp(v, 1 - Math.exp(-9 * dt))
    const step = v.copy(this.velocity).multiplyScalar(dt)
    const length = step.length()
    if (length > 1e-6) {
      const physics = this.solid ? cam.game.maybe('physics') : undefined
      step.divideScalar(length)
      const h = physics?.sphereCast(this.at, 0.25, step, length, SOLID)
      this.at.addScaledVector(step, h ? Math.max(0, h.distance - 0.02) : length)
      if (h) this.velocity.addScaledVector(h.normal, -Math.min(0, this.velocity.dot(h.normal)))
    }
    v.subVectors(this.at, this.home)
    if (v.length() > this.range) this.at.copy(this.home).add(v.setLength(this.range))
    out.position.copy(this.at)
    aim(this.yaw, this.pitch, this.roll * DEG, out.quaternion)
    out.fov = this.fov
  }
}

/** Stands at one spot and keeps the subject in view. */
export class FixedRig implements Rig {
  readonly from: Vector3
  fov: number
  private readonly look = new Vector3(Number.NaN, 0, 0)
  constructor(from: Vector3, fov = 45) {
    this.from = from.clone()
    this.fov = fov
  }
  enter() {
    this.look.x = Number.NaN
  }
  update(dt: number, out: Pose, cam: CameraService) {
    subject(cam, v)
    if (Number.isNaN(this.look.x)) this.look.copy(v)
    this.look.lerp(v, 1 - Math.exp(-5 * dt))
    out.position.copy(this.from)
    lookFrom(this.from, this.look, 0, out.quaternion)
    out.fov = this.fov
  }
}

/** Rides along a path beside the subject, always at the nearest point. For side views, canyons, and staircases. */
export class RailRig implements Rig {
  readonly path: CatmullRomCurve3
  fov: number
  /** How far ahead of the subject to ride, in meters along the path. */
  lead: number
  private readonly length: number
  private u = Number.NaN
  private readonly look = new Vector3()
  constructor(points: Vector3[], o: { fov?: number; lead?: number } = {}) {
    this.path = new CatmullRomCurve3(points, false, 'centripetal')
    this.length = this.path.getLength()
    this.fov = o.fov ?? 48
    this.lead = o.lead ?? 0
  }
  enter() {
    this.u = Number.NaN
  }
  update(dt: number, out: Pose, cam: CameraService) {
    subject(cam, v)
    let best = 0
    let near = Number.POSITIVE_INFINITY
    for (let i = 0; i <= 64; i++) {
      const d = this.path.getPointAt(i / 64, side).distanceToSquared(v)
      if (d < near) {
        near = d
        best = i / 64
      }
    }
    for (let step = 1 / 128; step > 1e-4; step /= 2) {
      for (const u of [best - step, best + step]) {
        if (u < 0 || u > 1) continue
        const d = this.path.getPointAt(u, side).distanceToSquared(v)
        if (d < near) {
          near = d
          best = u
        }
      }
    }
    const goal = clamp(best + this.lead / this.length, 0, 1)
    if (Number.isNaN(this.u)) {
      this.u = goal
      this.look.copy(v)
    }
    this.u = damp(this.u, goal, 4, dt)
    this.look.lerp(v, 1 - Math.exp(-6 * dt))
    this.path.getPointAt(this.u, out.position)
    lookFrom(out.position, this.look, 0, out.quaternion)
    out.fov = this.fov
  }
}

/** The middle of whoever the camera follows. */
function subject(cam: CameraService, out: Vector3) {
  const t = cam.target === null ? undefined : cam.game.world.get(cam.target, Transform)
  if (!t || cam.target === null) return
  const m = cam.game.world.get(cam.target, Motor)
  out.copy(t.viewPosition)
  out.y += (m?.bodyHeight ?? 1.75) * 0.65
}

export const forwardOf = (q: Quaternion, out: Vector3) => out.set(0, 0, -1).applyQuaternion(q)
