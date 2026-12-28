import { clamp, type TransformData } from '@gf/core'
import { drive, type MotorData } from '@gf/movement'
import { Quaternion, Vector3 } from 'three'
import type { Travel } from '../clip/clip.ts'
import type { Playing } from '../play/animator.ts'

const UP = new Vector3(0, 1, 0)
const target = new Vector3()
const v = new Vector3()
const q = new Quaternion()
const way: Travel = [0, 0, 0, 0]
/** Meters per second on top of its own speed with which a body catches up. Whoever is farther behind was held up by something. */
const HURRY = 1.5

/**
 * Takes a body along with a clip that goes somewhere, such as a recorded walk.
 * The motor does the moving, so walls and slopes count, and whoever is held up
 * goes on from there.
 */
export class Trip {
  readonly playing: Playing
  /** How far this body gets with a step, next to the adult that clips are made for. */
  private readonly stride: number
  private readonly from = new Vector3()
  private readonly yaw: number
  private readonly last = new Vector3()
  private turned: number
  /** Clip time when the body was last posed, how fast the clip runs, and the seconds of movement since. */
  private time: number
  private rate: number
  private since = 0
  private mine: MotorData['drive'] = null

  constructor(playing: Playing, stride: number, at: Vector3, yaw: number) {
    this.playing = playing
    this.stride = stride
    this.time = playing.time
    this.rate = playing.speed
    playing.clip.travelAt(playing.time, way)
    this.turned = way[3]
    this.yaw = yaw - way[3]
    this.last.copy(at)
    this.place(target)
    this.from.subVectors(at, target)
  }

  /** The body has been posed again after `dt` seconds. */
  posed(dt: number) {
    const { time } = this.playing
    if (dt > 0) this.rate = (time - this.time) / dt
    this.time = time
    // Pictures and steps of movement drift apart by less than a step, unless the game skipped some.
    this.since = clamp(this.since - dt, -1 / 60, 1 / 60)
  }

  /** Before each step of movement. */
  step(dt: number, t: TransformData, m: MotorData | undefined) {
    this.since += dt
    // Bodies are drawn one step behind, so be one step ahead.
    this.playing.clip.travelAt(this.time + (this.since + dt) * this.rate, way)
    this.place(target)
    v.subVectors(target, t.position).setY(0)
    if (m?.drive && m.drive !== this.mine) {
      // Thrown by a blow. The way goes on from wherever that ends.
      this.from.sub(v)
      this.last.copy(t.position)
      this.turned = way[3]
      return
    }
    const most = target.distanceTo(this.last) + HURRY * dt
    const far = v.length()
    if (far > most) {
      const over = most / far - 1
      this.from.addScaledVector(v, over)
      target.addScaledVector(v, over)
      v.multiplyScalar(most / far)
    }
    this.last.copy(target)
    const turn = way[3] - this.turned
    this.turned = way[3]
    if (!m) {
      t.position.add(v)
      t.quaternion.premultiply(q.setFromAxisAngle(UP, turn))
      return
    }
    v.divideScalar(dt)
    m.yaw += turn
    if (m.drive) {
      m.drive.velocity.copy(v)
      m.drive.left = dt * 1.5
    } else {
      drive(m, v, dt * 1.5)
      this.mine = m.drive
    }
  }

  /** Where `way` leads, in the world. */
  private place(out: Vector3) {
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    const right = way[0] * this.stride
    const ahead = way[2] * this.stride
    return out.set(this.from.x + c * right - s * ahead, this.from.y, this.from.z - s * right - c * ahead)
  }
}
