import { clamp, DEG, lerp } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, BODY_BONES, bone, SIDES, sideSign } from '../bones.ts'
import { Clip } from '../clip/clip.ts'
import { BALL, HANDS, HEEL } from '../clip/posing.ts'
import { HAND_L, HAND_R, HIPS, POSE_SIZE, type Pose, restPose } from '../rig/pose.ts'
import { qLerp } from '../rig/quat.ts'
import { Rig } from '../rig/skeleton.ts'
import { type CaptureOptions, makeClip } from './clean.ts'
import { fitBody, frame, type Points, shape, writePose } from './fit.ts'

/** A point on the body as pose trackers give it: meters, with x to the right of the picture, y down, and z away from the camera. */
export interface Landmark {
  x: number
  y: number
  z: number
  /** How sure the tracker is that it saw it, 0..1. */
  visibility?: number
}

export interface RecorderOptions {
  /** How much tremble to take out while recording, 0..1. More is calmer and a little later. Default 0.5. */
  smooth?: number
  /** Move like a mirror: a hand raised on the left of the picture is raised on the left. */
  mirror?: boolean
}

/** Places in the list of 33 landmarks that MediaPipe's pose models return. The left one of each pair comes first. */
const AT = { nose: 0, ear: 7, shoulder: 11, elbow: 13, wrist: 15, little: 17, index: 19, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 }
const COUNT = 33
/** Noses sit this much lower than ears. */
const NOSE = 10 * DEG

/**
 * Turns the landmarks of a pose tracker into motion on our own body, live and
 * as a finished clip. It needs nothing but the points, so any tracker works
 * that gives the 33 of MediaPipe's order: a webcam model, a file, or a network.
 *
 *   const recorder = new Recorder({ mirror: true })
 *   body.play(recorder.live, { loop: true })       // see yourself while recording
 *   recorder.add(landmarks, video.currentTime)     // for each frame of the video
 *   recorder.clip({ name: 'my-wave' })             // joins the library: act('my-wave')
 */
export class Recorder {
  /** The latest pose. */
  readonly pose: Pose = restPose()
  /** A clip that always shows the latest pose. */
  readonly live: Clip
  smooth: number
  mirror: boolean
  private readonly points = Array.from({ length: COUNT }, () => new Vector3())
  private readonly speeds = Array.from({ length: COUNT }, () => new Vector3())
  private readonly upright = new Quaternion()
  private readonly all = Array.from({ length: BODY_BONES }, () => new Quaternion())
  private readonly rig = new Rig(shape)
  private readonly seat = new Vector3()
  private readonly held = new Vector3()
  /** The foot that carries the body: 0 is the left. */
  private carrying = -1
  private times: number[] = []
  private poses: Float32Array[] = []
  private feet: Float32Array[] = []

  constructor(o: RecorderOptions = {}) {
    this.smooth = o.smooth ?? 0.5
    this.mirror = o.mirror ?? false
    this.live = new Live(this.pose)
  }

  /** Seconds recorded so far. */
  get seconds() {
    return this.times.length > 1 ? this.times[this.times.length - 1] - this.times[0] : 0
  }

  /** Forget everything and start again. */
  clear() {
    this.times = []
    this.poses = []
    this.feet = []
    this.carrying = -1
  }

  /** Call this once while the person stands straight, if the camera looks up or down at them. */
  level() {
    const p = this.points
    const mid = (i: number) => p[i].clone().add(p[i + 1])
    const up = mid(AT.shoulder).sub(mid(AT.ankle)).normalize()
    this.upright.premultiply(new Quaternion().setFromUnitVectors(up, new Vector3(0, 1, 0)))
    this.carrying = -1
  }

  /** Take in one frame. Gives back the pose it makes, which is also in `pose`. */
  add(landmarks: readonly Landmark[], seconds: number): Pose {
    if (landmarks.length < COUNT)
      throw new Error(
        `Recorder.add needs the ${COUNT} pose landmarks in MediaPipe's order, but got ${landmarks.length}. Use the world landmarks of a full body model.`,
      )
    const last = this.times[this.times.length - 1]
    if (last !== undefined && seconds <= last) return this.pose
    this.filter(landmarks, last === undefined ? 0 : seconds - last)
    this.fit()
    this.place()
    this.times.push(seconds)
    this.poses.push(this.pose.slice())
    const f = new Float32Array(12)
    SIDES.forEach((s, k) => {
      const foot = bone(s, 'Foot')
      this.rig.position(foot, v).toArray(f, k * 6)
      this.rig.point(foot, BALL, v).toArray(f, k * 6 + 3)
    })
    this.feet.push(f)
    return this.pose
  }

  /** The recording as a clip, cleaned up like any other. */
  clip(options: CaptureOptions = {}): Clip {
    const { times } = this
    const from = Math.max(0, options.from ?? 0)
    const to = Math.min(this.seconds, options.to ?? Number.POSITIVE_INFINITY)
    if (!(to > from))
      throw new Error(`There is nothing to make a clip of between ${from} and ${to} s: ${this.seconds.toFixed(2)} s were recorded.`)
    // Cameras are uneven. Clips are not.
    const rate = clamp(Math.round((times.length - 1) / this.seconds), 24, 60)
    const count = Math.max(2, Math.floor((to - from) * rate) + 1)
    const poses = new Float32Array(count * POSE_SIZE)
    const feet = new Float32Array(count * 12)
    let j = 0
    for (let i = 0; i < count; i++) {
      const t = times[0] + from + i / rate
      while (j < times.length - 2 && times[j + 1] < t) j++
      const u = clamp((t - times[j]) / (times[j + 1] - times[j]), 0, 1)
      const [a, b] = [this.poses[j], this.poses[j + 1]]
      for (let k = 0; k < BODY_BONES * 4; k += 4) qLerp(poses, i * POSE_SIZE + k, a, k, b, k, u)
      for (let k = HIPS; k < POSE_SIZE; k++) poses[i * POSE_SIZE + k] = lerp(a[k], b[k], u)
      for (let k = 0; k < 12; k++) feet[i * 12 + k] = lerp(this.feet[j][k], this.feet[j + 1][k], u)
    }
    return makeClip({ rate, count, poses, feet }, options)
  }

  /** Calm the points: the faster one moves, the less it is held back. */
  private filter(marks: readonly Landmark[], dt: number) {
    const cut = 9 * (0.9 / 9) ** clamp(this.smooth, 0, 1)
    for (let i = 0; i < COUNT; i++) {
      // A mirror swaps the sides of the body as well.
      const from = this.mirror && i > 0 ? SWAP[i] : i
      const m = marks[from]
      v.set(this.mirror ? m.x : -m.x, -m.y, m.z).applyQuaternion(this.upright)
      const p = this.points[i]
      if (dt <= 0) {
        p.copy(v)
        this.speeds[i].set(0, 0, 0)
        continue
      }
      const speed = this.speeds[i]
      speed.lerp(w.copy(v).sub(p).divideScalar(dt), 1 - Math.exp(-2 * Math.PI * 1.5 * dt))
      // What the tracker only guesses at may not jump.
      const sure = m.visibility === undefined ? 1 : clamp(m.visibility * 1.4 - 0.1, 0.12, 1)
      p.lerp(v, 1 - Math.exp(-2 * Math.PI * (cut + speed.length() * 3.5) * sure * dt))
    }
  }

  private fit() {
    const { points: p, all } = this
    const body = Object.fromEntries(
      SIDES.map((s, k) => [
        s,
        {
          shoulder: p[AT.shoulder + k],
          elbow: p[AT.elbow + k],
          wrist: p[AT.wrist + k],
          hip: p[AT.hip + k],
          knee: p[AT.knee + k],
          ankle: p[AT.ankle + k],
          ball: p[AT.toe + k],
        },
      ]),
    ) as unknown as Points
    fitBody(body, all)

    // --- head: ears give its sides and the nose its front ---
    x.copy(p[AT.ear + 1]).sub(p[AT.ear])
    v.copy(p[AT.nose])
      .addScaledVector(p[AT.ear], -0.5)
      .addScaledVector(p[AT.ear + 1], -0.5)
    if (x.lengthSq() > 1e-6 && v.lengthSq() > 1e-6) {
      frame(x, w.crossVectors(x, v), q).multiply(r.setFromAxisAngle(X, NOSE))
      within(q, all[B.upperChest], 80 * DEG)
      all[B.head].copy(q)
      all[B.neck].slerpQuaternions(all[B.upperChest], q, 0.42)
    }
    SIDES.forEach((s, k) => {
      // --- hands: from the wrist to the knuckles, with the index finger on its side ---
      const sign = sideSign(s)
      const wrist = p[AT.wrist + k]
      x.copy(p[AT.index + k])
        .add(p[AT.little + k])
        .multiplyScalar(0.5)
        .sub(wrist)
        .multiplyScalar(sign)
      v.copy(p[AT.little + k]).sub(p[AT.index + k])
      const lower = all[bone(s, 'LowerArm')]
      const hand = all[bone(s, 'Hand')]
      if (x.lengthSq() > 1e-6 && v.lengthSq() > 1e-6) {
        frame(x, w.crossVectors(v, x), q)
        within(q, lower, 100 * DEG)
        hand.copy(q)
        // The forearm turns along with it.
        q.premultiply(r.copy(lower).invert())
        const twist = 2 * Math.atan2(q.x, q.w)
        lower.multiply(r.setFromAxisAngle(X, Math.atan2(Math.sin(twist), Math.cos(twist)) / 2))
      }
      // --- feet: from heel to toe ---
      v.copy(p[AT.toe + k]).sub(p[AT.heel + k])
      if (v.lengthSq() > 1e-6) {
        x.set(-v.z, 0, v.x)
        if (x.lengthSq() > 1e-6) {
          frame(x, w.crossVectors(x, v), all[bone(s, 'Foot')])
          all[bone(s, 'Toes')].copy(all[bone(s, 'Foot')])
        }
      }
    })
    for (let i = 0; i < 6; i++) this.pose[HAND_L + i] = this.pose[HAND_R + i] = HANDS.relaxed[i]
  }

  /**
   * Trackers only know where points are from the hips. So one foot carries the
   * body: it stays where it is, and the hips move over it.
   */
  private place() {
    const { rig, pose, seat, held } = this
    writePose(this.all, seat.set(0, 0, 0), pose)
    rig.setPose(pose)
    rig.solve()
    const soles = SIDES.map((s) => {
      const f = bone(s, 'Foot')
      const ball = rig.point(f, BALL, new Vector3())
      return { ball, low: Math.min(ball.y, rig.point(f, HEEL, v).y) }
    })
    const other = this.carrying === 0 ? 1 : 0
    const lower =
      this.carrying < 0 ? (soles[0].low < soles[1].low ? 0 : 1) : soles[other].low < soles[this.carrying].low - 0.02 ? other : this.carrying
    if (this.carrying < 0) held.set(soles[lower].ball.x, 0, soles[lower].ball.z)
    else if (lower !== this.carrying) {
      // The next foot takes over from where it is now.
      const { ball } = soles[this.carrying]
      held.set(held.x + soles[lower].ball.x - ball.x, 0, held.z + soles[lower].ball.z - ball.z)
    }
    this.carrying = lower
    const { ball, low } = soles[lower]
    seat.set(held.x - ball.x, -low, held.z - ball.z)
    writePose(this.all, seat, pose)
    rig.setPose(pose)
    rig.solve()
  }
}

/** The landmark on the other side of the body. */
const SWAP = Array.from({ length: COUNT }, (_, i) => {
  if (i === 0) return 0
  // The eyes come as three of the left and then three of the right. Everything after goes left, right, left, right.
  if (i <= 6) return i <= 3 ? i + 3 : i - 3
  return i % 2 === 1 ? i + 1 : i - 1
})

/** Shows whatever pose it was given, whenever it is asked. */
class Live extends Clip {
  private readonly now: Pose
  constructor(now: Pose) {
    super({ name: 'live', length: 1, loop: true, exact: true, pose: (_t, out) => out.set(now) })
    this.now = now
  }
  override sample(_time: number, out: Pose = restPose()): Pose {
    out.set(this.now)
    return out
  }
}

/** Bring a rotation to within an angle of another. */
function within(a: Quaternion, b: Quaternion, most: number) {
  const off = a.angleTo(b)
  if (off > most) a.slerp(b, 1 - most / off)
}
const X = new Vector3(1, 0, 0)
const v = new Vector3()
const w = new Vector3()
const x = new Vector3()
const q = new Quaternion()
const r = new Quaternion()
