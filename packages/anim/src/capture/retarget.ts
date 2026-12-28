import { clamp, DEG } from '@gf/core'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { B, BODY_BONES, bone, type HumanBone, SIDES, type Side, sideSign } from '../bones.ts'
import type { Clip } from '../clip/clip.ts'
import { collarbone, HANDS } from '../clip/posing.ts'
import { HAND_L, HAND_R, POSE_SIZE, restPose } from '../rig/pose.ts'
import { FAN } from '../rig/skeleton.ts'
import { parseBvh, Take, writeBvh } from './bvh.ts'
import { type CaptureOptions, type Motion, makeClip, yawOf } from './clean.ts'
import { fitBody, level, type Points, shape, writePose } from './fit.ts'
import { FINGERS, type Match, matchBones } from './match.ts'

export interface RecordingOptions {
  /** Joints by our names, for skeletons whose own names and shape don't tell: `{ leftUpperLeg: 'Bone_12' }`. */
  bones?: Partial<Record<HumanBone, string>>
  /** Which axis points up, if the guess is wrong. */
  up?: 'x' | 'y' | 'z'
}

const offset = (b: number) => new Vector3().fromArray(shape.offset, b * 3)
const mean = (a: Vector3, b: Vector3) => a.clone().add(b).multiplyScalar(0.5)
const between = (a: Vector3, b: Vector3) => new Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize())
/** How far each finger joint bends in a fist, in radians. See `curl` in the rig. */
const FIST = [
  [34, 34, 52],
  [78, 96, 58],
].map((r) => r.map((d) => d * DEG))

/** The main axis that a direction is nearest to. */
function snap(v: Vector3): Vector3 {
  const a = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]
  const i = a.indexOf(Math.max(...a))
  return new Vector3().setComponent(i, Math.sign(v.getComponent(i)) || 1)
}
/** Rotation from a file's axes to ours, given which ways are right and up in it. */
function axes(right: Vector3, up: Vector3): Quaternion {
  const x = right.clone().addScaledVector(up, -right.dot(up)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, up, x.clone().cross(up))).invert()
}

/**
 * Somebody else's recording, understood: which joints are which bones, which
 * way is up, and how large its body is next to ours. Clips are cut from it.
 */
export class Recording {
  readonly take: Take
  readonly match: Match
  /** Meters on our 1.7 m adult for one of the file's units. */
  readonly scale: number
  /** Bones between two of the points that `joints` gives, for drawing. */
  readonly lines: [number, number][]
  /** Joints at the end of a limb, whose bones go on to a point of their own. */
  private readonly ends: number[]
  /** From the file's axes to ours. */
  private readonly world: Quaternion
  /** For each joint, what makes its rotation into our bone's. */
  private readonly turn: Quaternion[]
  /** The axis that fingers bend about, in the file's axes, if they are straight when nothing is turned. */
  private readonly knuckles: Vector3 | null = null
  /** What brings the start of the last clip to the origin, facing -Z. */
  private start = { x: 0, y: 0, z: 0, yaw: 0 }
  private readonly q: Float64Array
  private readonly p: Float64Array

  constructor(source: Take | string, options: RecordingOptions = {}) {
    let take = typeof source === 'string' ? parseBvh(source) : source
    this.q = new Float64Array(take.joints.length * 4)
    this.p = new Float64Array(take.joints.length * 3)
    this.match = matchBones(take, options.bones)
    const { left: l, right: r } = this.match
    if (jumps(take, l.upperArm, r.upperArm)) take = without(take, 1)
    this.take = take
    this.ends = take.joints.flatMap((j, i) => (j.tip?.lengthSq() ? [i] : []))
    this.lines = take.joints.flatMap((j, i): [number, number][] => (j.parent < 0 ? [] : [[j.parent, i]]))
    this.ends.forEach((j, k) => void this.lines.push([j, take.joints.length + k]))

    // --- which way is up, and does it stand when nothing is turned? ---
    const some = Math.min(take.count, 60)
    const frames = Array.from({ length: some }, (_, i) => Math.floor((i * take.count) / some))
    const middle = (part: 'upperArm' | 'upperLeg' | 'foot') => mean(this.at(l[part]), this.at(r[part]))
    take.solve(null, this.q, this.p)
    const rest = take.joints.map((_, i) => this.at(i))
    const size = SIDES.reduce((sum, s) => {
      const m = this.match[s]
      return sum + (rest[m.upperLeg].distanceTo(rest[m.lowerLeg]) + rest[m.lowerLeg].distanceTo(rest[m.foot])) / 2
    }, 0)
    if (!(size > 0)) throw new Error('The legs of this recording have no length, so there is nothing to measure it by.')
    this.scale = (offset(B.leftLowerLeg).length() + offset(B.leftFoot).length()) / size
    const legs = middle('upperLeg').sub(middle('foot'))
    const trunk = middle('upperArm').sub(middle('upperLeg'))
    const standing =
      legs.length() > 0.8 * size &&
      legs.angleTo(trunk) < 40 * DEG &&
      SIDES.every((s) => {
        const m = this.match[s]
        return rest[m.lowerLeg].clone().sub(rest[m.upperLeg]).angleTo(rest[m.foot].clone().sub(rest[m.lowerLeg])) < 40 * DEG
      })
    const moving = new Vector3()
    const seat = new Vector3()
    const across = new Vector3()
    /** Above 0 if the toes point where the names of the sides say the front is. */
    let ahead = 0
    const front = (up: Vector3) => {
      const right = this.at(r.upperLeg).sub(this.at(l.upperLeg)).normalize()
      const toes = [l, r].reduce((sum, m) => (m.toes < 0 ? sum : sum.add(this.at(m.toes)).sub(this.at(m.foot))), new Vector3())
      return toes.normalize().dot(right.cross(up).negate())
    }
    if (standing) ahead = front(snap(legs))
    for (const f of frames) {
      take.solve(f, this.q, this.p)
      moving.add(middle('upperArm').sub(middle('foot')).normalize())
      seat.addScaledVector(middle('upperLeg'), 1 / frames.length)
      if (!standing) ahead += front(snap(moving)) / frames.length
    }
    take.solve(frames[0], this.q, this.p)
    across.copy(this.at(r.upperLeg)).sub(this.at(l.upperLeg))
    const restUp = snap(legs.clone().add(trunk))
    let up = standing ? restUp : snap(moving)
    // Some files stand up one way and move in a world that is up another way. Then the hips are at hip height along that other axis.
    const high = (axis: Vector3) => Math.abs(seat.dot(axis) / size - 1.05) < 0.4
    if (standing && !snap(moving).equals(restUp) && high(snap(moving)) && !high(restUp)) up = snap(moving)
    if (options.up) up = new Vector3().setComponent('xyz'.indexOf(options.up), 1)
    if (ahead < -0.2) {
      // Sides named as seen from the front.
      Object.assign(this.match, { left: r, right: l })
      across.negate()
    }
    const { match } = this

    // --- what makes each joint's rotation into our bone's ---
    this.turn = take.joints.map(() => new Quaternion())
    if (standing) {
      const side = rest[match.right.upperLeg].clone().sub(rest[match.left.upperLeg])
      const toOurs = axes(side, restUp)
      this.world = up.equals(restUp) ? toOurs : toOurs.clone().multiply(between(up, restUp))
      this.turnFromRest(rest, toOurs)
      this.knuckles = new Vector3(0, 0, 1).applyQuaternion(toOurs.clone().invert())
    } else {
      this.world = axes(across, up)
      this.turnFromMotion()
    }

    // --- the ground is where its lowest points usually are ---
    const lowest = frames.map((f) => {
      take.solve(f, this.q, this.p)
      const tips = SIDES.map((s) => {
        const j = match[s].toes >= 0 ? match[s].toes : match[s].foot
        const tip = take.joints[j].tip?.clone() ?? new Vector3()
        return this.placed(j, tip.applyQuaternion(new Quaternion().fromArray(this.q, j * 4))).y
      })
      return Math.min(...tips, ...take.joints.map((_, j) => this.placed(j).y))
    })
    this.start.y = -lowest.sort((a, b) => a - b)[Math.floor(some * 0.15)]
    this.begin(0, take.seconds)
  }

  /** Have the part between two times start at the origin, facing -Z. */
  private begin(from: number, to: number) {
    const { take } = this
    const all = this.bones()
    take.solve(from * take.rate, this.q, this.p)
    const first = this.seat()
    let sin = 0
    let cos = 0
    for (let i = 0; i < 8; i++) {
      this.read((from + Math.min(0.5, to - from) * (i / 7)) * take.rate, all)
      // Archers and fencers stand sideways, but they look where they aim.
      for (const b of [B.hips, B.upperChest, B.head, B.head]) {
        const yaw = yawOf(all[b].toArray())
        sin += Math.sin(yaw)
        cos += Math.cos(yaw)
      }
    }
    const looks = Math.atan2(sin, cos)
    // A stance may face a little to the side on purpose, so trust the file's own front if it is near.
    let yaw = this.knuckles && Math.abs(looks) < 60 * DEG ? 0 : looks
    // Who walks where they look goes straight ahead. Averages over about a stride leave out the sway.
    const stride = Math.min(1.1, (to - from) / 2)
    const middle = (start: number) => {
      const sum = new Vector3()
      for (let i = 0; i < 12; i++) {
        take.solve((start + (stride * (i + 0.5)) / 12) * take.rate, this.q, this.p)
        sum.addScaledVector(this.seat(), 1 / 12)
      }
      return sum
    }
    const way = middle(from + stride).sub(middle(from))
    const heads = Math.atan2(-way.x, -way.z)
    if (Math.hypot(way.x, way.z) > 0.4 && Math.cos(heads - looks) > Math.cos(35 * DEG)) yaw = heads
    this.start = { x: first.x, y: this.start.y, z: first.z, yaw }
  }

  get seconds() {
    return this.take.seconds
  }

  /**
   * Where each joint is at a time, followed by the ends of the limbs. In meters, as
   * large as our adult, and where the clip that was cut last has it.
   */
  joints(time: number, out: Vector3[] = []): Vector3[] {
    const { joints, rate } = this.take
    this.take.solve(time * rate, this.q, this.p)
    const put = (i: number, joint: number, beyond?: Vector3) => {
      out[i] ??= new Vector3()
      this.settle(out[i].copy(this.placed(joint, beyond)))
    }
    for (let j = 0; j < joints.length; j++) put(j, j)
    this.ends.forEach((j, k) => {
      put(joints.length + k, j, va.copy(joints[j].tip as Vector3).applyQuaternion(qa.fromArray(this.q, j * 4)))
    })
    return out
  }

  /** Cut a clip from the recording, cleaned up and ready to play on anyone. */
  clip(options: CaptureOptions = {}): Clip {
    const from = Math.max(0, options.from ?? 0)
    const to = Math.min(this.seconds, options.to ?? Number.POSITIVE_INFINITY)
    if (!(to > from)) throw new Error(`There is nothing between ${from} and ${to} s: this recording lasts ${this.seconds.toFixed(2)} s.`)
    this.begin(from, to)
    return makeClip(this.motion(from, to), options)
  }

  /** A part of the recording on our own body, as it was. */
  private motion(from: number, to: number): Motion {
    const { take, match } = this
    const rate = Math.min(60, take.rate)
    const count = Math.max(2, Math.round((to - from) * rate) + 1)
    const poses = new Float32Array(count * POSE_SIZE)
    const feet = new Float32Array(count * 12)
    const all = this.bones()
    const pose = restPose()
    const turned = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -this.start.yaw)
    const curls = this.fingers()
    for (let i = 0; i < count; i++) {
      this.read((from + i / rate) * take.rate, all)
      for (const b of all) b.premultiply(turned)
      const seat = this.settle(this.seat())
      writePose(all, seat, pose)
      curls(pose)
      poses.set(pose, i * POSE_SIZE)
      SIDES.forEach((s, k) => {
        const ankle = this.settle(this.placed(match[s].foot))
        const ball =
          match[s].toes >= 0
            ? this.settle(this.placed(match[s].toes))
            : ankle.clone().add(offset(bone(s, 'Toes')).applyQuaternion(all[bone(s, 'Foot')]))
        ankle.toArray(feet, i * 12 + k * 6)
        ball.toArray(feet, i * 12 + k * 6 + 3)
      })
    }
    return { rate, count, poses, feet }
  }

  private at(joint: number) {
    return new Vector3().fromArray(this.p, joint * 3)
  }
  /** A joint in our axes and size, but wherever it was recorded. */
  private placed(joint: number, beyond?: Vector3) {
    const p = this.at(joint)
    if (beyond) p.add(beyond)
    return p.applyQuaternion(this.world).multiplyScalar(this.scale)
  }
  private seat() {
    return mean(this.placed(this.match.left.upperLeg), this.placed(this.match.right.upperLeg))
  }
  /** Move a point so that the recording starts at the origin, facing -Z. */
  private settle(v: Vector3) {
    const { x, y, z, yaw } = this.start
    const c = Math.cos(yaw)
    const s = Math.sin(yaw)
    const a = v.x - x
    const b = v.z - z
    return v.set(a * c - b * s, v.y + y, a * s + b * c)
  }
  private bones() {
    return Array.from({ length: BODY_BONES }, () => new Quaternion())
  }

  /** Our bones at a frame, turned as the recording's are, in our axes. */
  private read(frame: number, out: Quaternion[]) {
    const { match, turn, world } = this
    this.take.solve(frame, this.q, this.p)
    const of = (joint: number, to: Quaternion) =>
      to
        .fromArray(this.q, joint * 4)
        .premultiply(world)
        .multiply(turn[joint])
    // Any number of joints share the bend of our three.
    const trunk = [match.hips, ...match.spine]
    const along = (t: number, to: Quaternion) => {
      const f = t * (trunk.length - 1)
      const a = Math.min(trunk.length - 1, Math.floor(f + 1e-6))
      of(trunk[a], to)
      if (f - a > 1e-3) to.slerp(of(trunk[a + 1], qa), f - a)
    }
    along(0, out[B.hips])
    along(1 / 3, out[B.spine])
    along(2 / 3, out[B.chest])
    along(1, out[B.upperChest])
    if (match.head >= 0) of(match.head, out[B.head])
    else out[B.head].copy(out[B.upperChest])
    const { neck } = match
    if (neck.length) {
      of(neck[0], out[B.neck])
      if (neck.length > 1) out[B.neck].slerp(of(neck[neck.length - 1], qa), 0.5)
    } else out[B.neck].slerpQuaternions(out[B.upperChest], out[B.head], 0.42)
    for (const s of SIDES) {
      const m = match[s]
      const x = sideSign(s)
      of(m.upperArm, out[bone(s, 'UpperArm')])
      const lower = of(m.lowerArm, out[bone(s, 'LowerArm')])
      const hand = of(m.hand, out[bone(s, 'Hand')])
      if (m.shoulder >= 0) of(m.shoulder, out[bone(s, 'Shoulder')])
      else collarbone(out[B.upperChest], va.set(x, 0, 0).applyQuaternion(out[bone(s, 'UpperArm')]), x, undefined, out[bone(s, 'Shoulder')])
      // Where only the hand turns, the forearm has to turn along or the wrist gets pinched.
      qa.copy(lower).invert().multiply(hand)
      const twist = 2 * Math.atan2(qa.x, qa.w)
      const wrapped = Math.atan2(Math.sin(twist), Math.cos(twist))
      const over = Math.abs(wrapped) - 85 * DEG
      if (over > 0) lower.multiply(qa.setFromAxisAngle(va.set(1, 0, 0), over * Math.sign(wrapped)))
      of(m.upperLeg, out[bone(s, 'UpperLeg')])
      of(m.lowerLeg, out[bone(s, 'LowerLeg')])
      of(m.foot, out[bone(s, 'Foot')])
      if (m.toes >= 0) of(m.toes, out[bone(s, 'Toes')])
      else out[bone(s, 'Toes')].copy(out[bone(s, 'Foot')])
    }
  }

  /** A skeleton that stands when nothing is turned: compare how its limbs hang with ours. */
  private turnFromRest(rest: readonly Vector3[], toOurs: Quaternion) {
    const { match, turn, take } = this
    const back = toOurs.clone().invert()
    for (const t of turn) t.copy(back)
    const way = (from: number, to: number) => rest[to].clone().sub(rest[from]).applyQuaternion(toOurs)
    for (const s of SIDES) {
      const m = match[s]
      const put = (joint: number, ours: Vector3, theirs: Vector3) => {
        const a = between(ours, theirs)
        turn[joint].copy(back).multiply(a)
        return a
      }
      put(m.upperLeg, offset(bone(s, 'LowerLeg')), way(m.upperLeg, m.lowerLeg))
      put(m.lowerLeg, offset(bone(s, 'Foot')), way(m.lowerLeg, m.foot))
      put(m.upperArm, offset(bone(s, 'LowerArm')), way(m.upperArm, m.lowerArm))
      const fore = put(m.lowerArm, offset(bone(s, 'Hand')), way(m.lowerArm, m.hand))

      // --- hands: along the middle finger, with the thumb on the right side ---
      const base = m.fingers.map((f) => f[0] ?? -1)
      const knuckle = [2, 1, 3, 4].find((f) => base[f] >= 0)
      const tip = take.joints[m.hand].tip
      const straight = knuckle === undefined ? new Vector3(sideSign(s), 0, 0) : offset(bone(s, `${FINGERS[knuckle]}Proximal`)).normalize()
      const palm =
        knuckle !== undefined ? way(m.hand, base[knuckle]) : tip && tip.lengthSq() > 0 ? tip.clone().applyQuaternion(toOurs) : null
      const hand = palm ? put(m.hand, straight, palm) : fore.clone()
      if (!palm) turn[m.hand].copy(back).multiply(fore)
      if (base[0] >= 0) {
        const axis = straight.clone().applyQuaternion(hand)
        const last = m.fingers[0][m.fingers[0].length - 1]
        const flat = (v: Vector3) => v.addScaledVector(axis, -v.dot(axis))
        const theirs = flat(way(m.hand, last))
        const ours = flat(new Vector3(0, -0.35, -1).applyQuaternion(hand))
        const off = Math.atan2(ours.clone().cross(theirs).dot(axis), ours.dot(theirs))
        // Hands differ, so only believe in quarter turns: palms down, or to the front.
        const quarter = Math.round(off / (Math.PI / 2)) * (Math.PI / 2)
        if (quarter && theirs.length() > 1e-6)
          turn[m.hand].copy(back).multiply(hand.premultiply(new Quaternion().setFromAxisAngle(axis, quarter)))
      }

      // --- feet: the soles are level, whichever way they point ---
      const end = m.toes >= 0 ? way(m.foot, m.toes) : (take.joints[m.foot].tip?.clone().applyQuaternion(toOurs) ?? new Vector3(0, 0, -1))
      const steep = Math.hypot(end.x, end.z) < 0.4 * end.length()
      const ours = offset(bone(s, 'Toes'))
      const foot = steep ? between(ours, end) : level(end, new Quaternion()).multiply(level(ours, new Quaternion()).invert())
      turn[m.foot].copy(back).multiply(foot)
      if (m.toes >= 0) turn[m.toes].copy(back).multiply(foot)
    }
  }

  /**
   * A skeleton whose bones all point the same way when nothing is turned. It
   * has no stance to compare, so see over many frames how its joints are
   * turned when the body it makes looks one way or another.
   */
  private turnFromMotion() {
    const { take, match, turn, world } = this
    const sums = turn.map(() => new Quaternion(0, 0, 0, 0))
    const all = this.bones()
    const steps = Math.min(take.count, 240)
    const trunk = [match.hips, ...match.spine]
    const lowest = this.floor(steps)
    const g = new Quaternion()
    for (let i = 0; i < steps; i++) {
      take.solve(Math.floor((i * take.count) / steps), this.q, this.p)
      const points = Object.fromEntries(
        SIDES.map((s) => {
          const m = match[s]
          const ankle = this.placed(m.foot)
          return [
            s,
            {
              shoulder: this.placed(m.upperArm),
              elbow: this.placed(m.lowerArm),
              wrist: this.placed(m.hand),
              hip: this.placed(m.upperLeg),
              knee: this.placed(m.lowerLeg),
              ankle,
              ball: m.toes >= 0 ? this.placed(m.toes) : ankle.clone().add(new Vector3(0, 0, -0.1)),
            },
          ]
        }),
      ) as unknown as Points
      fitBody(points, all)
      const see = (joint: number, want: Quaternion, weight: number) => {
        if (joint < 0) return
        g.fromArray(this.q, joint * 4)
          .premultiply(world)
          .invert()
          .multiply(want)
        const sum = sums[joint]
        const w = sum.x * g.x + sum.y * g.y + sum.z * g.z + sum.w * g.w < 0 ? -weight : weight
        sum.set(sum.x + g.x * w, sum.y + g.y * w, sum.z + g.z * w, sum.w + g.w * w)
      }
      trunk.forEach((j, k) => {
        see(j, qa.slerpQuaternions(all[B.hips], all[B.upperChest], trunk.length > 1 ? k / (trunk.length - 1) : 0), 1)
      })
      for (const j of [...match.neck, match.head]) see(j, all[B.head], 1)
      for (const s of SIDES) {
        const m = match[s]
        const { shoulder, elbow, wrist, hip, knee, ankle } = points[s]
        // A bent limb shows which way its hinge faces. A straight one hardly does.
        const bent = (a: Vector3, b: Vector3, c: Vector3) => 0.01 + b.clone().sub(a).angleTo(c.clone().sub(b)) ** 2
        const arm = bent(shoulder, elbow, wrist)
        const leg = bent(hip, knee, ankle)
        see(m.shoulder, all[bone(s, 'Shoulder')], 1)
        see(m.upperArm, all[bone(s, 'UpperArm')], arm)
        see(m.lowerArm, all[bone(s, 'LowerArm')], arm)
        see(m.hand, all[bone(s, 'Hand')], arm)
        see(m.upperLeg, all[bone(s, 'UpperLeg')], leg)
        see(m.lowerLeg, all[bone(s, 'LowerLeg')], leg)
        const down = ankle.y - lowest < 0.03 ? 1 : 0.001
        see(m.foot, all[bone(s, 'Foot')], down)
        see(m.toes, all[bone(s, 'Toes')], down)
      }
    }
    turn.forEach((t, i) => {
      if (sums[i].lengthSq() > 0) t.copy(sums[i].normalize())
    })
  }
  /** Height of an ankle that stands on the ground. */
  private floor(steps: number) {
    const heights: number[] = []
    for (let i = 0; i < steps; i++) {
      this.take.solve(Math.floor((i * this.take.count) / steps), this.q, this.p)
      for (const s of SIDES) heights.push(this.placed(this.match[s].foot).y)
    }
    heights.sort((a, b) => a - b)
    return heights[Math.floor(heights.length * 0.1)]
  }

  /** Curls and spread of the fingers at the frame that was read last, or a relaxed hand if the recording has none. */
  private fingers(): (pose: Float32Array) => void {
    const { take, match, knuckles } = this
    const n = take.joints.length
    const sides = SIDES.map((s) => {
      const f = match[s].fingers
      let least = 1
      const step = Math.max(1, Math.floor(take.count / 40))
      if (knuckles)
        for (let i = 0; i < take.count; i += step)
          for (const j of f.flat()) least = Math.min(least, Math.abs(take.turns[(i * n + j) * 4 + 3]))
      // Hands that nobody recorded are perfectly straight all the time.
      return least < Math.cos(1.5 * DEG) ? f : null
    })
    return (pose) => {
      SIDES.forEach((s, k) => {
        const at = s === 'left' ? HAND_L : HAND_R
        for (let i = 0; i < 6; i++) pose[at + i] = HANDS.relaxed[i]
        const found = sides[k]
        if (!found) return
        found.forEach((chain, f) => {
          if (!chain.length) return
          let sum = 0
          let full = 0
          // The joints were last read in the world. What bends a finger is the difference from one to the next.
          chain.slice(0, 3).forEach((j, i) => {
            // How far the thumb stands away from the hand says nothing about how bent it is.
            if (f === 0 && i === 0 && chain.length > 1) return
            const a = take.joints[j].parent
            qa.fromArray(this.q, a * 4)
              .invert()
              .multiply(qb.fromArray(this.q, j * 4))
            if (qa.w < 0) qa.set(-qa.x, -qa.y, -qa.z, -qa.w)
            // Thumbs fold about an axis of their own. The rest close toward the palm, which faces down on both sides.
            if (f === 0) sum += 2 * Math.acos(Math.min(1, qa.w))
            else if (knuckles) sum -= 2 * sideSign(s) * Math.atan2(qa.x * knuckles.x + qa.y * knuckles.y + qa.z * knuckles.z, qa.w)
            full += FIST[f === 0 ? 0 : 1][i]
          })
          pose[at + f] = clamp(sum / full, -0.1, 1.1)
        })
        // The angle between the first and the last finger, seen from above the hand.
        const [first, last] = [found[1], found[4]]
        const open = 1 - Math.max(pose[at + 1], pose[at + 4])
        if (!knuckles || first.length < 2 || last.length < 2 || open < 0.3) return
        const { hand } = match[s]
        qa.fromArray(this.q, hand * 4)
          .premultiply(this.world)
          .multiply(this.turn[hand])
          .invert()
        const way = (chain: number[]) =>
          heading(va.copy(this.at(chain[1])).sub(this.at(chain[0])).applyQuaternion(this.world).applyQuaternion(qa), s)
        const ours = (f: 1 | 4) => heading(va.fromArray(shape.offset, bone(s, `${FINGERS[f]}Intermediate`) * 3), s)
        pose[at + 5] = clamp((way(first) - way(last) - ours(1) + ours(4)) / ((FAN[1] - FAN[4]) * DEG * open), -0.2, 1)
      })
    }
  }
}
const qa = new Quaternion()
const qb = new Quaternion()
const va = new Vector3()
/** Where a finger points, in the plane of the palm: more is farther toward the thumb. */
const heading = (v: Vector3, s: Side) => Math.atan2(-v.z, v.x * sideSign(s))

/** Many files begin with one frame of T-pose that belongs to nothing. */
function jumps(take: Take, ...joints: number[]): boolean {
  if (take.count < 4) return false
  const n = take.joints.length
  const apart = (a: number, b: number) =>
    Math.max(
      ...joints.map((j) => {
        const i = (a * n + j) * 4
        const k = (b * n + j) * 4
        const { turns: t } = take
        return 2 * Math.acos(Math.min(1, Math.abs(t[i] * t[k] + t[i + 1] * t[k + 1] + t[i + 2] * t[k + 2] + t[i + 3] * t[k + 3])))
      }),
    )
  return apart(0, 1) > 30 * DEG && apart(1, 2) < 12 * DEG
}
function without(take: Take, frames: number): Take {
  const n = take.joints.length
  return new Take(take.joints, take.rate, take.turns.subarray(frames * n * 4), take.places.subarray(frames * n * 3))
}

/**
 * Read a BVH file, the common format for motion capture, and get a clip that
 * plays on anyone. Understands the skeletons of Mixamo, Rokoko, the CMU
 * library, MotionBuilder, and others, in any unit and with any axis up.
 *
 *   loadBvh(await (await fetch('/moves/bow.bvh')).text(), { name: 'deep-bow' })
 *   game.service('anim').of(hero)?.act('deep-bow')
 */
export function loadBvh(text: string, options: CaptureOptions & RecordingOptions = {}): Clip {
  return new Recording(text, options).clip(options)
}
export { writeBvh }
