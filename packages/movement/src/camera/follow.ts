import {
  angleDelta,
  clamp,
  DEG,
  damp,
  dampAngle,
  type Entity,
  hypot,
  lerp,
  remap,
  smoothstep,
  springStep,
  Transform,
  tune,
  yawOf,
} from '@gf/core'
import { Body, Layer, type PhysicsService } from '@gf/physics'
import { Vector3 } from 'three'
import { Motor, type MotorData, type MoveEvent } from '../motor.ts'
import { LockTarget } from '../zones.ts'
import { comfort } from './comfort.ts'
import { aim, direction, type Pose, verticalFov } from './pose.ts'
import type { CameraService, Rig } from './service.ts'
import { zoneAt } from './zones.ts'

const feel = tune('camera.follow', {
  distance: 4.3,
  /** Height of the point looked at, as a share of body height. */
  height: 0.88,
  shoulder: 0.42,
  /** How stiffly the camera keeps up with sudden changes of speed, sideways and up. Lower trails more. */
  stiffness: 2.8,
  stiffnessUp: 2.3,
  /** Extra distance and field of view at full speed. */
  speedDistance: 1.5,
  speedFov: 13,
  /** Meters the view shifts toward where the character is heading. */
  lookAhead: 0.55,
  /** How much of a hillside's slope the view takes on, so running downhill shows what lies below. */
  slope: 0.5,
  /** How fast the camera eases back out after an obstacle. */
  pullOut: 3.2,
  aimDistance: 2,
  aimShoulder: 0.58,
  aimFov: 0.8,
  lockDistance: 4.9,
  lockShoulder: 0.8,
})

/** Radius of the ball kept free around the camera. Larger than the distance to the near plane's corners. */
const CLEAR = 0.2
const WALLS = { layers: Layer.terrain | Layer.static }
/** Everything the camera would rather not stand in. */
const SOLID = { layers: WALLS.layers | Layer.giant }
/** How far ahead in time it plans, in seconds, so it is already moving when a corner arrives. */
const AHEAD = 0.2
/**
 * Where else the camera can stand when something is right behind the character:
 * degrees around, and degrees above. A little off to the side shows far more
 * than pressing up against someone's back.
 */
const SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [-14, 0],
  [14, 0],
  [-28, 0],
  [28, 0],
  [0, 14],
  [0, 28],
  [0, -14],
  [0, -28],
  [-16, 14],
  [16, 14],
]
/** The farthest it trails, in meters. */
const MOST_BEHIND = 1.5
const MOST_BELOW = 1

const start = new Vector3()
const pivot = new Vector3()
const soon = new Vector3()
const midway = new Vector3()
const wanted = new Vector3()
const right = new Vector3()
const back = new Vector3()
const ray = new Vector3()
const velocity = new Vector3()
const eye = new Vector3()
const out2: [number, number] = [0, 0]

/** Where something is held in view, and how tall it is. */
export interface FocusBox {
  center: Vector3
  half: number
}

/**
 * The third-person camera. It trails sudden moves and settles, widens with
 * speed, slides around walls before they get in the way, and composes the
 * player with a locked target of any size. Aiming and lock-on are part of it,
 * so changing between them is one continuous motion.
 */
export class FollowRig implements Rig {
  readonly steers = true
  private readonly lag = new Vector3()
  private readonly behind = new Vector3()
  private readonly lagVelocity = new Vector3()
  private readonly lastVelocity = new Vector3()
  private readonly lastPosition = new Vector3(Number.NaN, 0, 0)
  private rise = 0
  private height = 1.75
  private boom = 4
  private reach = 4
  private side = 0.42
  private fov = 55
  private roll = 0
  private ahead = 0
  private lastYaw = 0
  private turning = 0
  private hidden = 0
  /** The slope of the ground in the direction of view, in radians. Negative when looking downhill. */
  private grade = 0
  private tilt = 0
  /** Where the camera stands, away from straight behind the view, in radians. */
  private around = 0
  private aroundSpeed = 0
  private above = 0
  private aboveSpeed = 0
  /** How long the boom can be a moment from now. */
  private later = 4
  private zoneDistance = 1
  private zoneFov = 0
  private zoneHeight = 0
  private zoneShoulder = 1
  private settled = false
  /**
   * What the camera can't pass through. A giant that steps over the character
   * would press it against their back, and then you'd see neither. So it goes
   * around giants if there's room and through them if there isn't. Whoever
   * draws a giant opens a window in it. The one someone stands on is ground.
   */
  private stops = WALLS
  /** How much of the character the camera should see, 0..1. Fades out when the camera is pressed right up against it. */
  visibility = 1

  enter(_cam: CameraService) {
    this.settled = false
  }

  update(dt: number, out: Pose, cam: CameraService) {
    const { game } = cam
    const e = cam.target
    const t = e === null ? undefined : game.world.get(e, Transform)
    if (e === null || !t) return
    const m = game.world.get(e, Motor)
    const physics = game.maybe('physics')
    const at = t.viewPosition
    if (!this.settled || at.distanceTo(this.lastPosition) > 4 + 90 * dt) this.reset(at, m, cam)
    const first = !this.settled
    this.settled = true
    const under = m?.groundEntity ?? null
    this.stops = under !== null && game.world.get(under, Body)?.layer === Layer.giant ? SOLID : WALLS

    this.trail(dt, game.time.dt, at, m)
    const speed = hypot(this.lastVelocity.x, this.lastVelocity.z)
    const pace = hypot(speed, this.lastVelocity.y)
    const size = m ? m.height / 1.75 : 1
    const ease = (from: number, to: number, rate: number) => (first ? to : damp(from, to, rate, dt))

    // --- zones ---
    const zone = zoneAt(game.world, at)?.zone
    const zr = 3 / Math.max(0.05, zone?.seconds ?? 1.2)
    this.zoneDistance = ease(this.zoneDistance, zone?.distance ?? 1, zr)
    this.zoneFov = ease(this.zoneFov, zone?.fov ?? 0, zr)
    this.zoneHeight = ease(this.zoneHeight, zone?.height ?? 0, zr)
    this.zoneShoulder = ease(this.zoneShoulder, zone?.shoulder ?? 1, zr)
    if (zone && cam.idle > 0.8) {
      if (zone.yaw !== null) cam.yaw = dampAngle(cam.yaw, zone.yaw * DEG, zr, dt)
      if (zone.pitch !== null) cam.pitch = damp(cam.pitch, zone.pitch * DEG, zr, dt)
    }

    // --- how far, how wide ---
    const mode = m?.mode ?? 'ground'
    const { motion } = comfort
    const rush = smoothstep(9, 27, pace)
    let distance = feel.distance * comfort.distance * clamp(size, 0.6, 4) * this.zoneDistance
    let fov = verticalFov(comfort.fov) + this.zoneFov
    let shoulder = feel.shoulder * this.zoneShoulder
    if (cam.aiming) {
      distance = feel.aimDistance * comfort.distance * size
      shoulder = feel.aimShoulder
      fov *= feel.aimFov
    } else {
      distance += feel.speedDistance * rush * motion
      fov += feel.speedFov * rush * motion
      if (mode === 'glide' || mode === 'fly') distance *= 1.35
      else if (mode === 'climb' || mode === 'mantle' || mode === 'wallrun') distance *= 1.08
    }

    // --- turning on its own ---
    if (cam.locked !== null && !cam.aiming) {
      const framed = this.compose(cam, dt, distance, fov, m, at)
      distance = framed.distance
      fov = framed.fov
      shoulder = feel.lockShoulder
    } else this.recenter(cam, dt, speed, m)

    right.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw))
    // Along a wall, look past the open side, and stay there until the next landing.
    const sign = comfort.shoulder === 'center' ? 0 : comfort.shoulder === 'left' ? -1 : 1
    const wanting = m && mode === 'wallrun' ? m.wallNormal.dot(right) * 0.9 : shoulder * sign
    this.side = ease(this.side, wanting, cam.aiming ? 12 : mode === 'wallrun' ? 5 : mode === 'air' ? 1.2 : 7)
    this.reach = ease(this.reach, distance, cam.aiming ? 12 : 3.4)
    this.fov = ease(this.fov, fov, cam.aiming ? 12 : 4.5)

    // --- place it ---
    const across = clamp((this.lastVelocity.x * right.x + this.lastVelocity.z * right.z) / 12, -1, 1)
    this.ahead = ease(this.ahead, cam.aiming || cam.locked !== null ? 0 : across * feel.lookAhead * motion, 2.4)
    this.height = ease(this.height, m?.bodyHeight ?? 1.75, 9)

    // From inside the body, outward: up to the pivot, across to the shoulder, then back. Each leg stops at walls.
    start.copy(at)
    start.y += Math.max(0.35, this.height * 0.62)
    wanted.set(at.x, at.y + this.height * feel.height + this.zoneHeight, at.z).add(this.behind)
    wanted.addScaledVector(right, this.ahead)
    // Climbing over an edge puts the body partly inside it.
    if (physics) stepClear(physics, start, this.stops)
    this.leg(physics, start, wanted, pivot)
    wanted.copy(pivot).addScaledVector(right, this.side)
    this.leg(physics, pivot, wanted, pivot)

    this.incline(dt, cam, m, first)
    const swing = this.boomPitch(cam.pitch + this.tilt, this.reach, cam.locked !== null && !cam.aiming)
    this.search(physics, swing, dt, cam, first)
    // When the camera has to climb, look down a little, or the character would sink out of the picture.
    cam.tilt = this.tilt - Math.max(0, this.above) * 0.45
    direction(cam.yaw + this.around, swing - this.above, back).negate()
    this.boom = this.clearance(physics, back, swing, dt, cam, mode, first)
    eye.copy(pivot).addScaledVector(back, this.boom)
    this.visibility = remap(eye.distanceTo(wanted.copy(at).setY(at.y + this.height * 0.75)), 0.5, 1.1, 0, 1)

    this.lean(dt, cam, m)
    out.position.copy(eye)
    aim(cam.yaw, cam.pitch + cam.tilt, this.roll * DEG, out.quaternion)
    out.fov = this.fov
  }

  /**
   * The angle the camera swings to around the character. It follows the view
   * until it would sink into the ground. From there the view tilts up while the
   * camera stays low, which leaves the character at the bottom of the frame and
   * whatever towers above in full view.
   */
  private boomPitch(pitch: number, distance: number, strict: boolean): number {
    const limit = Math.asin(clamp((this.height * feel.height - 0.5) / Math.max(1, distance), 0, 0.6)) + Math.min(0, this.grade)
    return pitch <= limit ? pitch : limit + (pitch - limit) * (strict ? 0 : 0.35)
  }

  /** Moves worth feeling. */
  react(e: MoveEvent, cam: CameraService) {
    const s = cam.shaker
    switch (e.kind) {
      case 'land':
        if (e.speed > 5) s.kick({ down: Math.min(0.4, (e.speed - 4) * 0.017), pitch: -Math.min(3, (e.speed - 5) * 0.12) })
        if (e.speed > 17) s.add(Math.min(0.75, (e.speed - 12) * 0.03), 0.4)
        break
      case 'dash':
        s.punch(6)
        s.kick({ back: 0.12 })
        break
      case 'dodge':
        s.punch(3)
        break
      case 'slide':
        s.punch(2.5)
        s.kick({ down: 0.07 })
        break
      case 'airjump':
      case 'walljump':
        s.punch(2)
        break
      case 'grapple':
        s.punch(5)
        break
      case 'mantle':
        s.kick({ pitch: -1.3 })
        break
      case 'splash':
        if (e.speed > 6) s.add(Math.min(0.4, e.speed * 0.02), 0.35)
        break
    }
  }

  private reset(at: Vector3, m: MotorData | undefined, cam: CameraService) {
    this.settled = false
    this.lag.set(0, 0, 0)
    this.behind.set(0, 0, 0)
    this.lagVelocity.set(0, 0, 0)
    this.lastPosition.copy(at)
    this.lastVelocity.set(0, 0, 0)
    if (m) this.lastVelocity.copy(m.velocity)
    this.rise = 0
    this.hidden = 0
    this.around = this.aroundSpeed = this.above = this.aboveSpeed = 0
    this.turning = 0
    this.lastYaw = cam.yaw
  }

  /** Tilt with the hillside, so the view runs along the ground instead of into it or off into the sky. */
  private incline(dt: number, cam: CameraService, m: MotorData | undefined, first: boolean) {
    let grade = 0
    if (m?.grounded) {
      const n = m.groundNormal
      grade = Math.atan2(n.x * Math.sin(cam.yaw) + n.z * Math.cos(cam.yaw), n.y)
    }
    // Hops down a slope shouldn't make it nod.
    this.grade = first ? grade : damp(this.grade, grade, m?.grounded ? 4 : 1.2, dt)
    const steep = Math.sign(this.grade) * Math.max(0, Math.abs(this.grade) - 5 * DEG)
    const want = cam.aiming || cam.locked !== null ? 0 : clamp(steep * feel.slope, -20 * DEG, 12 * DEG) * comfort.motion
    this.tilt = first ? want : damp(this.tilt, want, 4, dt)
  }

  /**
   * Find the best place to stand, both now and for where the character will be
   * in a moment. The view keeps the direction the player chose. Only the camera
   * moves.
   */
  private search(physics: PhysicsService | undefined, pitch: number, dt: number, cam: CameraService, first: boolean) {
    let around = 0
    let above = 0
    this.later = this.reach
    if (physics && !cam.aiming) {
      wanted.copy(pivot).addScaledVector(this.lastVelocity, AHEAD)
      const wall = this.leg(physics, pivot, wanted, soon, 0.1)
      if (wall) {
        // It will slide along whatever it runs into.
        wanted.sub(soon)
        wanted.addScaledVector(wall.normal, -wanted.dot(wall.normal)).add(soon)
        this.leg(physics, start.copy(soon), wanted, soon, 0.1)
      }
      stepClear(physics, soon, this.stops)
      midway.lerpVectors(pivot, soon, 0.5)
      const turn = clamp(this.turning * AHEAD, -0.4, 0.4)
      let best = Number.NEGATIVE_INFINITY
      for (const [a, b] of SPOTS) {
        const off = hypot(a, b) / 28
        const cost = off * off * 0.3 + hypot(a * DEG - this.around, b * DEG - this.above) * 0.12
        if (1 - cost <= best) continue
        const later = Math.min(
          this.room(physics, soon, cam.yaw + turn + a * DEG, pitch - b * DEG),
          this.room(physics, midway, cam.yaw + turn * 0.5 + a * DEG, pitch - b * DEG),
        )
        const open = Math.min(later, this.room(physics, pivot, cam.yaw + a * DEG, pitch - b * DEG))
        const score = 1 - (1 - open) ** 2 - cost
        if (score > best) {
          best = score
          around = a * DEG
          above = b * DEG
          this.later = later * this.reach
        }
        if (off === 0 && open === 1) break
      }
      // A giant in the way is no reason to come closer.
      if (this.stops !== SOLID && this.later < this.reach)
        this.later =
          this.reach *
          Math.min(
            this.room(physics, soon, cam.yaw + turn + around, pitch - above, this.stops),
            this.room(physics, midway, cam.yaw + turn * 0.5 + around, pitch - above, this.stops),
          )
    }
    if (first) {
      this.around = around
      this.above = above
      return
    }
    // Quick to get out of trouble or to take aim, slow to come back.
    springStep(this.around, this.aroundSpeed, around, cam.aiming || Math.abs(around) > Math.abs(this.around) ? 2.2 : 0.7, 1, dt, out2)
    ;[this.around, this.aroundSpeed] = out2
    springStep(this.above, this.aboveSpeed, above, cam.aiming || Math.abs(above) > Math.abs(this.above) ? 2.2 : 0.7, 1, dt, out2)
    ;[this.above, this.aboveSpeed] = out2
  }

  /** How much of the boom fits in that direction, 0..1. */
  private room(physics: PhysicsService, from: Vector3, yaw: number, pitch: number, among = SOLID): number {
    direction(yaw, pitch, ray).negate()
    const h = physics.sphereCast(from, CLEAR, ray, this.reach, among)
    return h ? h.distance / this.reach : 1
  }

  /**
   * Trail behind sudden changes. The camera already moves at the character's
   * speed, so steady running never drifts off center; only a dash, a jump, or
   * a landing makes it swing and catch up. Steps underfoot are smoothed away.
   *
   * Speed is measured from the motion on screen, which runs a little behind the
   * simulation. Using the simulation's own would jolt the camera a frame early.
   */
  private trail(dt: number, worldDt: number, at: Vector3, m: MotorData | undefined) {
    if (dt <= 0) return
    // While time stands still in a hit stop, the speed carries over.
    if (worldDt > 1e-6) velocity.subVectors(at, this.lastPosition).divideScalar(worldDt)
    else velocity.copy(this.lastVelocity)
    const grounded = m?.grounded ?? true
    if (grounded) {
      // On stairs the height jumps while the speed stays level. Follow the average climb instead.
      this.lag.y -= at.y - this.lastPosition.y - this.rise * worldDt
      this.rise = damp(this.rise, velocity.y, 9, worldDt)
      velocity.y = this.rise
    } else {
      this.rise = velocity.y
      this.lagVelocity.y -= velocity.y - this.lastVelocity.y
    }
    this.lagVelocity.x -= velocity.x - this.lastVelocity.x
    this.lagVelocity.z -= velocity.z - this.lastVelocity.z
    this.lastVelocity.copy(velocity)
    this.lastPosition.copy(at)
    for (const k of ['x', 'y', 'z'] as const) {
      springStep(this.lag[k], this.lagVelocity[k], 0, k === 'y' ? feel.stiffnessUp : feel.stiffness, 1, dt, out2)
      this.lag[k] = out2[0]
      this.lagVelocity[k] = out2[1]
    }
    // However violent the change, stay within reach, with no sudden stop at the limit.
    const { lag } = this
    const level = MOST_BEHIND / Math.sqrt(MOST_BEHIND ** 2 + lag.x ** 2 + lag.z ** 2)
    this.behind.set(lag.x * level, (lag.y * MOST_BELOW) / Math.sqrt(MOST_BELOW ** 2 + lag.y ** 2), lag.z * level)
  }

  /** Swing back behind the character. Only for devices that have no spare hand for the camera. */
  private recenter(cam: CameraService, dt: number, speed: number, m: MotorData | undefined) {
    const helping = cam.game.input.device !== 'keyboard' ? comfort.follow * 2 : 0
    if (helping <= 0 || cam.aiming || cam.idle < 0.7 || speed < 1.5) return
    const warm = smoothstep(0.7, 1.6, cam.idle) * helping
    const heading = yawOf(this.lastVelocity.x, this.lastVelocity.z)
    const off = angleDelta(cam.yaw, heading)
    // Running at the camera shouldn't whip it around.
    const swing = Math.sin(Math.min(Math.abs(off), Math.PI)) * smoothstep(1.5, 8, speed)
    cam.yaw += Math.sign(off) * Math.min(Math.abs(off), swing * 1.5 * warm * dt)
    const slope = m?.grounded ? Math.atan2(this.lastVelocity.y, Math.max(speed, 0.1)) * 0.5 : 0
    cam.pitch = damp(cam.pitch, clamp(-10 * DEG + slope, -40 * DEG, 25 * DEG), 0.7 * warm, dt)
  }

  /**
   * Keep the player and the locked target in one well-composed picture. Small
   * targets need only a turn. For something huge the camera drops low, backs
   * away, and widens, with the player always standing at the bottom of the frame.
   */
  private compose(cam: CameraService, dt: number, base: number, baseFov: number, m: MotorData | undefined, at: Vector3) {
    const box = focusOf(cam, cam.locked as Entity)
    if (!box) return { distance: base, fov: baseFov }
    const dx = box.center.x - at.x
    const dz = box.center.z - at.z
    const far = hypot(dx, dz)
    // Close in, a small sidestep swings the heading wildly, so follow it less.
    const grip = smoothstep(0.6, 3.2, far)
    cam.yaw = angleDelta(0, dampAngle(cam.yaw, yawOf(dx, dz), 7.5 * grip, dt))

    let distance = Math.max(base, feel.lockDistance * comfort.distance * (m ? clamp(m.height / 1.75, 0.6, 4) : 1))
    let fov = baseFov
    let pitch = cam.pitch
    const feet = at.y - 0.1
    const top = box.center.y + box.half * 1.12
    const most = distance * 2.7
    for (let i = 0; i < 5; i++) {
      const swing = this.boomPitch(pitch, distance, true)
      const away = Math.cos(swing) * distance
      const y = at.y + this.height * feel.height - Math.sin(swing) * distance
      const low = Math.atan2(feet - y, away)
      const high = Math.atan2(top - y, away + far)
      const room = fov * DEG * 0.84
      const spread = high - low
      if (spread > room) {
        distance = Math.min(most, distance * Math.min(1.4, spread / room))
        fov = Math.min(baseFov + 14, fov * Math.min(1.15, spread / room))
      }
      pitch = clamp(Math.min(lerp(low, high, 0.56), low + room * 0.5), -34 * DEG, 45 * DEG)
    }
    cam.pitch = damp(cam.pitch, pitch, 4.5, dt)
    return { distance, fov }
  }

  /** One leg of the way out to the camera, stopping short of anything solid. Returns what stopped it. */
  private leg(physics: PhysicsService | undefined, from: Vector3, to: Vector3, out: Vector3, gap = 0.02) {
    ray.subVectors(to, from)
    const length = ray.length()
    if (!physics || length < 1e-4) {
      out.copy(to)
      return null
    }
    ray.divideScalar(length)
    const h = physics.sphereCast(from, CLEAR, ray, length, this.stops)
    const free = h ? Math.max(0, h.distance - gap) : length
    out.copy(from).addScaledVector(ray, free)
    return h
  }

  /** How long the boom may be right now. Shortens at once when something is in the way, and eases back out. */
  private clearance(
    physics: PhysicsService | undefined,
    dir: Vector3,
    pitch: number,
    dt: number,
    cam: CameraService,
    mode: string,
    first: boolean,
  ): number {
    const full = this.reach
    if (!physics) return full
    const h = physics.sphereCast(pivot, CLEAR, dir, full, this.stops)
    const hard = h ? Math.max(0.05, h.distance - 0.02) : full
    let leftOpen = 1
    let rightOpen = 1
    for (const degrees of WHISKERS) {
      direction(cam.yaw + degrees * DEG, pitch, ray).negate()
      const near = (physics.raycast(pivot, ray, full, this.stops)?.distance ?? full) / full
      if (degrees > 0) rightOpen = Math.min(rightOpen, near)
      else leftOpen = Math.min(leftOpen, near)
    }
    // With a wall closing in on one side, drift toward the open one while the player isn't steering.
    const lean = rightOpen - leftOpen
    if (mode !== 'wallrun' && cam.idle > 0.5 && Math.abs(lean) > 0.05 && cam.locked === null && !cam.aiming)
      cam.yaw += lean * 0.55 * comfort.follow * dt

    const goal = Math.min(hard, lerp(this.later, full, 0.25))
    if (first) return goal
    const patience = h && h.distance < this.boom ? this.patience(physics, dir, h.distance) : 0
    if (patience > 0) {
      this.hidden += dt
      if (this.hidden < patience) return this.boom
    } else this.hidden = Math.max(0, this.hidden - dt * 2)
    return Math.min(damp(this.boom, goal, goal < this.boom ? 9 : feel.pullOut, dt), hard)
  }

  /**
   * How many seconds to stay put and let something between the camera and the
   * character go by, instead of jumping in front of it: a tree trunk, a post, or
   * a corner that will be out of the way in a moment. 0 for a wall.
   */
  private patience(physics: PhysicsService, dir: Vector3, near: number): number {
    // Look back from where the camera is now. It needs free space of its own.
    wanted.copy(pivot).addScaledVector(dir, this.boom)
    ray.copy(dir).negate()
    const back = physics.sphereCast(wanted, CLEAR * 1.2, ray, this.boom, this.stops)
    if (!back || back.distance < 0.02) return 0
    const thick = this.boom - near - back.distance
    const wait = thick < 1.4 ? 0.8 : thick < 2.8 ? 0.4 : 0
    if (this.later > this.reach * 0.95 && thick < 4) return Math.max(wait, 0.4)
    if (wait === 0) return 0
    // Narrow things leave a clear line on one side of the character or the other.
    for (const side of [-0.9, 0.9]) {
      soon.copy(pivot).addScaledVector(right, side)
      wanted.copy(soon).addScaledVector(dir, this.boom)
      if (physics.clear(soon, wanted, this.stops)) return wait
    }
    return 0
  }

  /** Lean with the motion: into turns when gliding, away from the wall when running along one. */
  private lean(dt: number, cam: CameraService, m: MotorData | undefined) {
    if (dt <= 0) return
    this.turning = damp(this.turning, clamp(angleDelta(this.lastYaw, cam.yaw) / dt, -12, 12), 6, dt)
    this.lastYaw = cam.yaw
    let want = 0
    if (m?.mode === 'wallrun') {
      const side = m.wallNormal.x * right.x + m.wallNormal.z * right.z
      want = -side * 7
    } else if (m?.mode === 'glide' || m?.mode === 'fly') want = clamp(this.turning * 6, -11, 11)
    else if (m?.mode === 'slide') want = clamp(this.turning * 2, -3, 3)
    this.roll = damp(this.roll, want * comfort.motion, 5, dt)
  }
}

const WHISKERS = [-13, 13, -28, 28]
const UP = new Vector3(0, 1, 0)

/** Move a point off whatever it touches. From inside a wall, every direction looks blocked. */
function stepClear(physics: PhysicsService, p: Vector3, among: { layers: number }) {
  for (let i = 0; i < 4; i++) {
    const h = physics.sphereCast(p, CLEAR, UP, 0.01, among)
    if (!h || h.distance > 0.001) return
    p.addScaledVector(h.normal, 0.07)
  }
}

/** What to frame when looking at an entity: its body if it has one, or a sensible guess. */
export function focusOf(cam: CameraService, e: Entity): FocusBox | null {
  const t = cam.game.world.get(e, Transform)
  if (!t) return null
  const focus = cam.game.world.get(e, LockTarget)
  const m = cam.game.world.get(e, Motor)
  const half = focus?.half ?? (m ? m.height / 2 : 0.9) * t.scale.y
  box.half = half
  box.center.copy(t.viewPosition)
  box.center.y += focus?.height ?? half
  return box
}
const box: FocusBox = { center: new Vector3(), half: 1 }
