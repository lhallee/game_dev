import { clamp } from '@gf/core'
import { BODY_BONES } from '../bones.ts'
import { HAND_L, HIPS, type Pose, restPose } from '../rig/pose.ts'
import { qExp, qLog, qMul } from '../rig/quat.ts'

const TURNS = BODY_BONES * 3
/** Hips and fingers follow the rotations. */
const SIZE = TURNS + 3 + 12
/** Joints faster than this are treated as jumps, in radians per second. */
const FASTEST = 22

const q = new Float32Array(4)
const d = new Float32Array(3)

/**
 * Smooth transitions without cross-fading. When the motion changes, the
 * difference between the old and the new pose, and its speed, is remembered
 * and faded to exactly nothing. The new motion plays at full strength from its
 * first frame, so timing stays exact and momentum carries over.
 */
export class Inertia {
  private readonly out: Pose = restPose()
  private readonly want: Pose = restPose()
  private readonly speed = new Float32Array(SIZE)
  private readonly gap = new Float32Array(SIZE)
  private readonly rush = new Float32Array(SIZE)
  private time = 1
  private span = 0
  private pending = 0
  private second = false
  private fresh = true

  /** The motion is about to change. Fade the difference over this many seconds. */
  start(seconds: number) {
    this.pending = Math.max(this.pending, seconds, 1e-3)
  }
  /** Show the next pose as it is. */
  reset() {
    this.fresh = true
    this.pending = 0
    this.span = 0
  }
  get active() {
    return this.pending > 0 || this.time < this.span
  }

  /** Smooth `pose` in place. */
  apply(pose: Pose, dt: number) {
    const { out, want, speed, gap, rush } = this
    if (this.fresh) {
      this.fresh = false
      out.set(pose)
      want.set(pose)
      speed.fill(0)
      return
    }
    // Time stands still, as in hit stop: so does everyone.
    if (dt <= 1e-6) {
      pose.set(out)
      return
    }
    if (this.pending > 0) {
      difference(gap, out, pose)
      for (let i = 0; i < SIZE; i++) rush[i] = i < TURNS ? clamp(speed[i], -FASTEST, FASTEST) : speed[i]
      this.span = this.pending
      this.time = 0
      this.pending = 0
      this.second = true
    } else if (this.second) {
      // Now that the new motion has moved, its own speed can be taken off.
      this.second = false
      difference(d2, pose, want)
      for (let i = 0; i < SIZE; i++) rush[i] -= i < TURNS ? clamp(d2[i] / dt, -FASTEST, FASTEST) : d2[i] / dt
    }
    want.set(pose)
    if (this.time < this.span) {
      this.time = Math.min(this.span, this.time + dt)
      const u = this.time / this.span
      const u2 = u * u
      const u3 = u2 * u
      const u4 = u3 * u
      const u5 = u4 * u
      // Quintics that start at the gap with its speed and reach zero, at rest, exactly at the end.
      const f = 1 - 10 * u2 + 20 * u3 - 15 * u4 + 4 * u5
      const g = (u - 4 * u2 + 6 * u3 - 4 * u4 + u5) * this.span
      for (let b = 0; b < BODY_BONES; b++) {
        const i = b * 3
        qExp(q, 0, gap[i] * f + rush[i] * g, gap[i + 1] * f + rush[i + 1] * g, gap[i + 2] * f + rush[i + 2] * g)
        qMul(pose, b * 4, q, 0, pose, b * 4)
      }
      for (let i = 0; i < 3; i++) pose[HIPS + i] += gap[TURNS + i] * f + rush[TURNS + i] * g
      for (let i = 0; i < 12; i++) pose[HAND_L + i] += gap[TURNS + 3 + i] * f
    }
    difference(speed, pose, out)
    for (let i = 0; i < SIZE; i++) speed[i] /= dt
    out.set(pose)
  }
}
const d2 = new Float32Array(SIZE)

/** How to get from `b` to `a`: rotation vectors for bones, then plain differences. */
function difference(o: Float32Array, a: Pose, b: Pose) {
  for (let k = 0; k < BODY_BONES; k++) {
    const i = k * 4
    // a * inverse(b)
    q[0] = -b[i]
    q[1] = -b[i + 1]
    q[2] = -b[i + 2]
    q[3] = b[i + 3]
    qMul(q, 0, a, i, q, 0)
    qLog(d, 0, q, 0)
    o[k * 3] = d[0]
    o[k * 3 + 1] = d[1]
    o[k * 3 + 2] = d[2]
  }
  for (let i = 0; i < 3; i++) o[TURNS + i] = a[HIPS + i] - b[HIPS + i]
  for (let i = 0; i < 12; i++) o[TURNS + 3 + i] = a[HAND_L + i] - b[HAND_L + i]
}
