import { clamp, DEG, type EaseName, ease } from '@gf/core'
import { Vector3 } from 'three'
import { B, BODY_BONES, bone, SIDES } from '../bones.ts'
import type { ExpressionName } from '../model/face.ts'
import { HIPS, mirrorPose, PLANT, POSE_SIZE, type Pose, restPose } from '../rig/pose.ts'
import { type Arr, qBasis, qInvMul, qLerp, qMul } from '../rig/quat.ts'
import { humanShape, Rig } from '../rig/skeleton.ts'
import { bend, makePose, mergePose, type PoseDef, REFERENCE, STAND } from './posing.ts'

/** How a key moves on to the next one. `flow` runs smoothly through both; the rest are eases; `hold` waits, then jumps. */
export type KeyEase = EaseName | 'flow' | 'hold'
/** Time in seconds, what changed since the key before, and how to leave it. */
export type ClipKey = readonly [time: number, pose: PoseDef, ease?: KeyEase]

export interface ClipDef {
  name: string
  /** Seconds at normal speed. */
  length: number
  loop?: boolean
  /** What every key starts from. Default: standing easy. */
  base?: PoseDef
  keys?: readonly ClipKey[]
  /** Instead of keys: the pose at each point of a cycle, 0..1. */
  cycle?: (t: number) => PoseDef
  /** Instead of keys: writes the finished pose for a time in seconds. For generated and recorded motion. */
  pose?: (time: number, out: Pose) => void
  /** Poses per second. Default: 60 for short clips and 30 for long ones. */
  rate?: number
  /** Named moments in seconds, in order. Gameplay can stretch the parts between them to fit. */
  markers?: Record<string, number>
  /** Things to announce on the way: footfalls, a hand touching an anvil. */
  events?: readonly (readonly [time: number, name: string])[]
  /**
   * Seconds by which the hips lead the hands. Bodies move from the ground up,
   * and this offset is most of what makes a motion flow. Default 0.05 for keys.
   */
  lead?: number
  /**
   * Movement of the whole body: [time, right, up, forward, turn left in degrees], easing from one to the next, or a
   * function that writes [right, up, forward, turn left in radians]. Handed to the game rather than drawn.
   */
  travel?: readonly (readonly [number, number, number, number, number?])[] | ((time: number, out: Travel) => void)
  /** Which hands stay on a two-handed weapon. */
  grip?: 'one' | 'two'
  /** How well the feet hold the ground, for clips where they slide on purpose. Default 1. */
  plant?: number
  /** Expression to wear while it plays. */
  face?: ExpressionName
  /** For sitting: how high the seat is, in meters, for a 1.7 m adult. */
  seat?: number
  /** The arms follow a path that matters more than how fast they have to turn for it. */
  exact?: boolean
}

/** Right, up, and forward in meters, and turn to the left in radians. */
export type Travel = [right: number, up: number, forward: number, turn: number]

/** How early each part of the body moves, as a share of `lead`. */
const LEAD = new Float32Array(BODY_BONES)
for (const [names, v] of [
  [['hips'], 1],
  [['spine'], 0.85],
  [['chest'], 0.65],
  [['upperChest'], 0.5],
  [['neck', 'head', 'leftEye', 'rightEye', 'jaw'], 0.35],
  [['leftShoulder', 'rightShoulder'], 0.4],
  [['leftUpperArm', 'rightUpperArm'], 0.22],
  [['leftLowerArm', 'rightLowerArm'], 0.1],
] as const)
  for (const n of names) LEAD[B[n]] = v

const ref = new Rig(humanShape(REFERENCE))
const HIP_JOINT = [B.leftUpperLeg, B.rightUpperLeg].map((b) => new Vector3().fromArray(ref.shape.offset, b * 3))
const THIGH = REFERENCE.offsets[B.rightLowerLeg].length()
const SHIN = REFERENCE.offsets[B.rightFoot].length()

/** Extra numbers per key: where each foot is (3) and how it is turned (4). */
const FOOT = 7
const WIDE = POSE_SIZE + FOOT * 2

/** Write down a pose along with where its feet are, so feet can stay put while the hips move between keys. */
function withFeet(pose: Pose): Float32Array {
  const out = new Float32Array(WIDE)
  out.set(pose)
  ref.setPose(pose)
  ref.solve()
  SIDES.forEach((s, i) => {
    const o = POSE_SIZE + i * FOOT
    const foot = bone(s, 'Foot')
    for (let k = 0; k < 3; k++) out[o + k] = ref.p[foot * 3 + k]
    for (let k = 0; k < 4; k++) out[o + 3 + k] = ref.q[foot * 4 + k]
  })
  return out
}

const vA = new Vector3()
const vB = new Vector3()
const mid = new Vector3()
const pole = new Vector3()
const legQ = new Float32Array(12)
const solved = new Float32Array(12)

/** Put the legs back under the hips so the feet land where the keys said. */
function solveLegs(w: Float32Array) {
  SIDES.forEach((s, i) => {
    const o = POSE_SIZE + i * FOOT
    const upper = bone(s, 'UpperLeg')
    // Legs in the air swing from the hip. Only feet on the ground need to stay where they are.
    const down = clamp(w[PLANT + i] * 1.25, 0, 1)
    if (down === 0) return
    // Hips in character space.
    const hq = ref.q
    for (let k = 0; k < 4; k++) hq[k] = w[k]
    const root = ref.shape.offset
    vA.copy(HIP_JOINT[i])
    qApply(vA, w, 0)
    vA.x += root[0] + w[HIPS] * ref.shape.legs
    vA.y += root[1] + w[HIPS + 1] * ref.shape.legs
    vA.z += root[2] + w[HIPS + 2] * ref.shape.legs
    vB.fromArray(w, o)
    // The knee keeps facing the way the interpolated leg does. Only the foot is held in place.
    qMul(legQ, 0, w, 0, w, upper * 4)
    qMul(legQ, 4, legQ, 0, w, (upper + 1) * 4)
    pole.set(0, -1, -0.12)
    qApply(pole, legQ, 0)
    mid.set(0, 1, 0)
    qApply(mid, legQ, 4)
    pole.add(mid)
    const end = bend(vA, vB, THIGH, SHIN, pole, mid)
    const t = mid.clone().sub(vA).normalize()
    const sh = end.sub(mid).normalize()
    legBone(legQ, 0, t, pole)
    legBone(legQ, 4, sh, pole)
    qInvMul(solved, 0, w, 0, legQ, 0)
    qInvMul(solved, 4, legQ, 0, legQ, 4)
    const l = Math.hypot(w[o + 3], w[o + 4], w[o + 5], w[o + 6]) || 1
    for (let k = 0; k < 4; k++) legQ[8 + k] = w[o + 3 + k] / l
    qInvMul(solved, 8, legQ, 4, legQ, 8)
    for (let k = 0; k < 12; k += 4) qLerp(w, upper * 4 + k, w, upper * 4 + k, solved, k, down)
  })
}

function qApply(v: Vector3, q: Arr, i: number) {
  const x = q[i]
  const y = q[i + 1]
  const z = q[i + 2]
  const w = q[i + 3]
  const tx = 2 * (y * v.z - z * v.y)
  const ty = 2 * (z * v.x - x * v.z)
  const tz = 2 * (x * v.y - y * v.x)
  v.set(v.x + w * tx + y * tz - z * ty, v.y + w * ty + z * tx - x * tz, v.z + w * tz + x * ty - y * tx)
}

const ax = new Vector3()
const az = new Vector3()
/** Rotation of a leg bone along `dir` with its front toward `front`. */
export function legBone(o: Arr, i: number, dir: Vector3, front: Vector3) {
  az.copy(front).addScaledVector(dir, -front.dot(dir)).normalize().negate()
  // X = Y x Z, with Y = -dir.
  ax.set(-dir.y * az.z + dir.z * az.y, -dir.z * az.x + dir.x * az.z, -dir.x * az.y + dir.y * az.x)
  qBasis(o, i, ax.x, ax.y, ax.z, -dir.x, -dir.y, -dir.z, az.x, az.y, az.z)
}

/**
 * A motion, ready to play on any human rig. It is a grid of poses sampled at a
 * steady rate, made the first time someone asks for it.
 */
export class Clip {
  readonly name: string
  readonly length: number
  readonly loop: boolean
  readonly def: ClipDef
  readonly markers: Readonly<Record<string, number>>
  readonly events: readonly (readonly [number, string])[]
  private data: Float32Array | null = null
  private count = 0
  private flipped: Clip | null = null
  private readonly source: Clip | null

  constructor(def: ClipDef, mirrorOf: Clip | null = null) {
    this.def = def
    this.name = mirrorOf ? `${def.name}~` : def.name
    this.length = def.length
    this.loop = def.loop ?? false
    this.markers = def.markers ?? {}
    this.events = def.events ?? []
    this.source = mirrorOf
    if (!(def.length > 0)) throw new Error(`Clip "${def.name}": length must be more than 0 seconds`)
    if (!def.keys?.length && !def.cycle && !def.pose) throw new Error(`Clip "${def.name}" needs keys, a cycle, or a pose function`)
    let last = -1
    for (const [t] of def.keys ?? []) {
      if (t <= last) throw new Error(`Clip "${def.name}": keys must be in order, but ${t} comes after ${last}`)
      if (t > def.length + 1e-6) throw new Error(`Clip "${def.name}": the key at ${t} s is past its length of ${def.length} s`)
      last = t
    }
  }

  /** The same motion with left and right swapped. */
  get mirror(): Clip {
    if (this.source) return this.source
    this.flipped ??= new Clip(this.def, this)
    return this.flipped
  }

  /** Frames of the baked motion. */
  get frames() {
    this.bake()
    return this.count
  }

  /** The pose at a time in seconds. Loops wrap; others stop at their ends. */
  sample(time: number, out: Pose = restPose()): Pose {
    const data = this.bake()
    const n = this.count
    let f: number
    if (this.loop) {
      const u = time / this.length
      f = (u - Math.floor(u)) * n
    } else f = clamp(time / this.length, 0, 1) * (n - 1)
    const a = Math.min(n - 1, Math.floor(f))
    const b = this.loop ? (a + 1) % n : Math.min(n - 1, a + 1)
    const t = f - a
    const i = a * POSE_SIZE
    const j = b * POSE_SIZE
    for (let k = 0; k < BODY_BONES * 4; k += 4) qLerp(out, k, data, i + k, data, j + k, t)
    for (let k = HIPS; k < POSE_SIZE; k++) out[k] = data[i + k] + (data[j + k] - data[i + k]) * t
    return out
  }

  /** Where the whole body has traveled to at a time: right, up, forward in meters, and turn in radians. */
  travelAt(time: number, out: Travel = [0, 0, 0, 0]): Travel {
    const keys = this.def.travel
    out[0] = out[1] = out[2] = out[3] = 0
    if (!keys?.length) return out
    const flip = this.source ? -1 : 1
    if (typeof keys === 'function') {
      keys(time, out)
      out[0] *= flip
      out[3] *= flip
      return out
    }
    let i = 0
    while (i < keys.length - 2 && keys[i + 1][0] <= time) i++
    const a = keys[i]
    const b = keys[Math.min(keys.length - 1, i + 1)]
    const t = b[0] > a[0] ? clamp((time - a[0]) / (b[0] - a[0]), 0, 1) : 0
    const s = t * t * (3 - 2 * t)
    out[0] = (a[1] + (b[1] - a[1]) * s) * flip
    out[1] = a[2] + (b[2] - a[2]) * s
    out[2] = a[3] + (b[3] - a[3]) * s
    out[3] = (((a[4] ?? 0) + ((b[4] ?? 0) - (a[4] ?? 0)) * s) * flip * Math.PI) / 180
    return out
  }

  private bake(): Float32Array {
    if (this.data) return this.data
    if (this.source) {
      const src = this.source.bake()
      this.count = this.source.count
      this.data = new Float32Array(src.length)
      for (let i = 0; i < src.length; i += POSE_SIZE) mirrorPose(this.data.subarray(i, i + POSE_SIZE), src.subarray(i, i + POSE_SIZE))
      return this.data
    }
    const { def } = this
    const rate = def.rate ?? (def.length > 1.6 ? 30 : 60)
    const n = this.loop ? Math.max(4, Math.round(def.length * rate)) : Math.max(2, Math.round(def.length * rate) + 1)
    this.count = n
    const data = new Float32Array(n * POSE_SIZE)
    const timeOf = (i: number) => (this.loop ? (i / n) * def.length : (i / (n - 1)) * def.length)
    if (def.pose) {
      const p = restPose()
      for (let i = 0; i < n; i++) {
        def.pose(timeOf(i), p)
        data.set(p, i * POSE_SIZE)
      }
    } else if (def.cycle) {
      const base = mergePose(STAND, def.base ?? {})
      const p = restPose()
      for (let i = 0; i < n; i++) {
        makePose(mergePose(base, def.cycle(timeOf(i) / def.length)), p)
        data.set(p, i * POSE_SIZE)
      }
    } else {
      const track = new Track(def)
      const w = new Float32Array(WIDE)
      for (let i = 0; i < n; i++) {
        track.at(timeOf(i), w)
        data.set(w.subarray(0, POSE_SIZE), i * POSE_SIZE)
      }
    }
    // Neighbors on the same side of the sphere, so blending between frames never takes the long way.
    for (let i = 1; i < n; i++)
      for (let k = 0; k < BODY_BONES * 4; k += 4) {
        const a = (i - 1) * POSE_SIZE + k
        const b = i * POSE_SIZE + k
        if (data[a] * data[b] + data[a + 1] * data[b + 1] + data[a + 2] * data[b + 2] + data[a + 3] * data[b + 3] < 0)
          for (let c = 0; c < 4; c++) data[b + c] *= -1
      }
    if (!this.loop) calm(data, n, (def.length / (n - 1)) * FASTEST, def.exact ? 2.2 : 1)
    this.data = data
    return data
  }
}

/** Radians per second. Joints that turn faster than this look broken instead of quick. */
const FASTEST = 46 * DEG * 60

/**
 * Spread sudden turns over the frames around them. An arm that passes straight
 * overhead or a leg that swings up past its hip can flip around in one frame,
 * and the eye catches it even in the fastest swing. Everything slower than
 * `limit` radians per frame stays exactly as it was. Arms get `arms` times that.
 */
function calm(data: Float32Array, n: number, limit: number, arms: number) {
  const ahead = new Float32Array(n * 4)
  const back = new Float32Array(n * 4)
  for (let bone = 0; bone < BODY_BONES; bone++) {
    const most = Math.min(3, limit * (bone >= B.leftShoulder && bone <= B.rightHand ? arms : 1))
    let quick = false
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) ahead[i * 4 + c] = back[i * 4 + c] = data[i * POSE_SIZE + bone * 4 + c]
    // Once forward and once backward, so that half of the turn comes early and half late.
    for (let i = 1; i < n; i++) quick = follow(ahead, i * 4, (i - 1) * 4, most) || quick
    if (!quick) continue
    for (let i = n - 2; i >= 0; i--) follow(back, i * 4, (i + 1) * 4, most)
    for (let i = 0; i < n; i++) qLerp(data, i * POSE_SIZE + bone * 4, ahead, i * 4, back, i * 4, 0.5)
  }
}
/** Bring the rotation at `i` within reach of the one at `from`. Says whether it had to. */
function follow(q: Float32Array, i: number, from: number, most: number): boolean {
  let dot = q[i] * q[from] + q[i + 1] * q[from + 1] + q[i + 2] * q[from + 2] + q[i + 3] * q[from + 3]
  const side = dot < 0 ? -1 : 1
  dot = Math.min(1, dot * side)
  const half = Math.acos(dot)
  if (half * 2 <= most) return false
  const s = 1 / Math.sin(half)
  const b = Math.sin(most / 2) * s * side
  const a = Math.sin(half - most / 2) * s
  for (let c = 0; c < 4; c++) q[i + c] = q[from + c] * a + q[i + c] * b
  return true
}

/** Reads a motion between its keys. */
class Track {
  private readonly times: number[]
  private readonly eases: KeyEase[]
  private readonly poses: Float32Array[] = []
  private readonly loop: boolean
  private readonly length: number
  private readonly lead: number

  constructor(def: ClipDef) {
    const keys = def.keys as readonly ClipKey[]
    this.loop = def.loop ?? false
    this.length = def.length
    this.lead = def.lead ?? 0.05
    this.times = keys.map((k) => k[0])
    this.eases = keys.map((k) => k[2] ?? 'flow')
    let cur = mergePose(STAND, def.base ?? {})
    for (const [, pose] of keys) {
      cur = mergePose(cur, pose)
      const w = withFeet(makePose(cur))
      const before = this.poses[this.poses.length - 1]
      if (before) align(w, before)
      this.poses.push(w)
    }
  }

  at(time: number, out: Float32Array) {
    const { lead } = this
    // Feet and hands keep the written time; everything above the hips comes in early.
    this.read(time, out, HIPS, WIDE)
    this.read(time + lead, out, HIPS, HIPS + 3)
    let from = 0
    for (let b = 1; b <= BODY_BONES; b++)
      if (b === BODY_BONES || LEAD[b] !== LEAD[from]) {
        this.read(time + lead * LEAD[from], out, from * 4, b * 4)
        from = b
      }
    for (let k = 0; k < BODY_BONES * 4; k += 4) unit(out, k)
    for (let i = 0; i < 2; i++) unit(out, POSE_SIZE + i * FOOT + 3)
    solveLegs(out)
    for (let i = PLANT; i < PLANT + 2; i++) out[i] = clamp(out[i], 0, 1)
  }

  private read(time: number, out: Float32Array, from: number, to: number) {
    const { times, poses, loop, length, eases } = this
    const n = times.length
    let t = time
    if (loop) t = ((t % length) + length) % length
    if (n === 1 || (!loop && t <= times[0])) return copy(out, poses[0], from, to)
    if (!loop && t >= times[n - 1]) return copy(out, poses[n - 1], from, to)
    let i = n - 1
    while (i > 0 && times[i] > t) i--
    if (loop && t < times[0]) i = n - 1
    const j = (i + 1) % n
    const t0 = times[i] > t ? times[i] - length : times[i]
    const t1 = j <= i ? times[j] + (t0 < 0 ? 0 : length) : times[j]
    const span = t1 - t0
    const u = clamp((t - t0) / span, 0, 1)
    const a = poses[i]
    const b = poses[j]
    // A loop's last key may sit on the far side of the sphere from its first.
    const e = eases[i]
    if (e === 'hold') return copy(out, a, from, to)
    if (e !== 'flow') {
      const k = ease(e, u)
      for (let c = from; c < to; c++) out[c] = a[c] + (b[c] - a[c]) * k
      return
    }
    // Speed through a key is the slope between its neighbors, or nothing where an ease brings it to rest.
    const h = (loop ? (i - 1 + n) % n : i - 1) as number
    const g = loop ? (j + 1) % n : j + 1
    const inFlow = h >= 0 && eases[h] === 'flow'
    const outFlow = g < n && eases[j] === 'flow'
    const before = inFlow ? span / (span + gap(times, h, i, length)) : 0
    const after = outFlow ? span / (span + gap(times, j, g, length)) : 0
    const u2 = u * u
    const u3 = u2 * u
    const h1 = 2 * u3 - 3 * u2 + 1
    const h2 = u3 - 2 * u2 + u
    const h3 = -2 * u3 + 3 * u2
    const h4 = u3 - u2
    const p = inFlow ? poses[h] : a
    const q = outFlow ? poses[g] : b
    for (let c = from; c < to; c++) out[c] = h1 * a[c] + h2 * (b[c] - p[c]) * before + h3 * b[c] + h4 * (q[c] - a[c]) * after
  }
}

const gap = (times: number[], a: number, b: number, length: number) => {
  const d = times[b] - times[a]
  return d > 0 ? d : d + length
}
const copy = (o: Float32Array, a: Float32Array, from: number, to: number) => {
  for (let i = from; i < to; i++) o[i] = a[i]
}
const unit = (q: Float32Array, i: number) => {
  const l = 1 / (Math.hypot(q[i], q[i + 1], q[i + 2], q[i + 3]) || 1)
  for (let k = 0; k < 4; k++) q[i + k] *= l
}
/** Flip quaternions to the side nearest the previous key. */
function align(w: Float32Array, before: Float32Array) {
  const fix = (i: number) => {
    if (w[i] * before[i] + w[i + 1] * before[i + 1] + w[i + 2] * before[i + 2] + w[i + 3] * before[i + 3] < 0)
      for (let k = 0; k < 4; k++) w[i + k] *= -1
  }
  for (let b = 0; b < BODY_BONES; b++) fix(b * 4)
  for (let i = 0; i < 2; i++) fix(POSE_SIZE + i * FOOT + 3)
}

/** Every named clip. */
export const clips = new Map<string, Clip>()

/** Describe a motion and add it to the library. A later clip with the same name replaces the earlier one. */
export function defineClip(def: ClipDef): Clip {
  const c = new Clip(def)
  clips.set(def.name, c)
  return c
}

/** Look up a clip. A name ending in `~` is the mirror image. */
export function clip(name: string): Clip {
  const c = findClip(name)
  if (!c) {
    const near = [...clips.keys()].filter((k) => k.includes(name.split(/[-/]/)[0])).slice(0, 8)
    throw new Error(
      `No clip "${name}".${near.length ? ` Similar: ${near.join(', ')}.` : ''} See \`clips\` for all ${clips.size}, or add one with defineClip.`,
    )
  }
  return c
}
export function findClip(name: string): Clip | undefined {
  if (name.endsWith('~')) return clips.get(name.slice(0, -1))?.mirror
  return clips.get(name)
}

/**
 * Map time in the game to time in a clip, so each part between two markers
 * lasts exactly as long as the rules say. `phases` gives seconds per part, in
 * the order of the clip's markers; the last part runs to the end.
 */
export class Warp {
  /** Matching moments: seconds in the game and seconds in the clip. */
  readonly game: number[] = [0]
  readonly source: number[] = [0]
  /** Pin moments by hand: pairs of game time and clip time, both rising, starting from 0. */
  static through(clip: Clip, points: readonly (readonly [game: number, source: number])[]): Warp {
    const w = new Warp(
      clip,
      [...Object.keys(clip.markers), ''].map(() => 1),
    )
    w.game.length = w.source.length = 1
    for (const [g, s] of points) {
      const last = w.game.length - 1
      w.game.push(Math.max(w.game[last] + 1e-4, g))
      w.source.push(Math.max(w.source[last] + 1e-5, s))
    }
    return w
  }
  constructor(clip: Clip, phases: readonly number[]) {
    const marks = Object.values(clip.markers).sort((a, b) => a - b)
    if (phases.length !== marks.length + 1) {
      const names = Object.keys(clip.markers)
      throw new Error(
        `Clip "${clip.name}" has ${marks.length + 1} parts (split at ${names.join(', ') || 'no markers'}), but got ${phases.length} durations`,
      )
    }
    let t = 0
    phases.forEach((d, i) => {
      t += Math.max(1e-4, d)
      this.game.push(t)
      this.source.push(i < marks.length ? marks[i] : clip.length)
    })
  }
  get length() {
    return this.game[this.game.length - 1]
  }
  /** Game time at which a clip time is reached. */
  when(source: number): number {
    const last = this.source.length - 1
    if (source <= 0) return 0
    if (source >= this.source[last]) return this.game[last]
    let i = 0
    while (this.source[i + 1] <= source) i++
    return this.game[i] + ((this.game[i + 1] - this.game[i]) * (source - this.source[i])) / (this.source[i + 1] - this.source[i])
  }
  /** Clip time for a game time. */
  at(time: number): number {
    const { game, source } = this
    const last = game.length - 1
    if (time <= 0) return 0
    if (time >= game[last]) return source[last]
    let i = 0
    while (game[i + 1] <= time) i++
    return source[i] + ((source[i + 1] - source[i]) * (time - game[i])) / (game[i + 1] - game[i])
  }
}
