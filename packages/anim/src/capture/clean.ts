import { clamp, DEG, lerp, smoothstep } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, BODY_BONES, bone, SIDES } from '../bones.ts'
import { type Clip, defineClip, type Travel } from '../clip/clip.ts'
import { BALL, HEEL } from '../clip/posing.ts'
import type { ExpressionName } from '../model/face.ts'
import { reachLeg } from '../rig/ik.ts'
import { HAND_L, HIPS, PLANT, POSE_SIZE } from '../rig/pose.ts'
import { qInvMul, qLerp, qMul } from '../rig/quat.ts'
import { Rig } from '../rig/skeleton.ts'
import { level, shape } from './fit.ts'

/** Recorded motion on our own body. The hips carry it over the ground: nothing has been taken out yet. */
export interface Motion {
  /** Frames per second. */
  rate: number
  count: number
  /** A pose per frame. */
  poses: Float32Array
  /** Where the recording's own feet were: ankle and ball of the left foot, then of the right, per frame. */
  feet: Float32Array
}

export interface CaptureOptions {
  /** What to call the clip. It joins the library under this name, so `act(name)` finds it. Default 'capture'. */
  name?: string
  /** The part to keep, in seconds. */
  from?: number
  to?: number
  /** Repeat without a seam. Finds the part between `from` and `to` that does so best. */
  loop?: boolean
  /** Hold standing feet still and level on the ground. Default true. */
  feet?: boolean
  /** How much tremble to take out, 0..1. Quick moves stay quick. Default 0.3. */
  smooth?: number
  /**
   * Movement over the ground goes to `clip.travelAt`, for the game to apply. With false it is left out, and the
   * motion happens on the spot. Default true. Motions that hardly leave the spot are never changed.
   */
  travel?: boolean
  /** Expression to wear while it plays. */
  face?: ExpressionName
}

const S = POSE_SIZE
const rig = new Rig(shape)
const LEG =
  Math.hypot(...shape.offset.slice(B.leftLowerLeg * 3, B.leftLowerLeg * 3 + 3)) +
  Math.hypot(...shape.offset.slice(B.leftFoot * 3, B.leftFoot * 3 + 3))
const at = (v: Float32Array | Float64Array | number[], share: number) =>
  [...v].sort((a, b) => a - b)[Math.floor(clamp(share, 0, 0.999) * v.length)]

/** Turn recorded motion into a clip. Changes the motion it is given. */
export function makeClip(motion: Motion, o: CaptureOptions = {}): Clip {
  const { name = 'capture', feet = true, smooth = 0.3, travel = true } = o
  let m = motion
  steady(m, smooth)
  let step: Ground = STILL
  let first = 0
  let count = m.count
  if (o.loop) {
    const closed = close(m, ...findLoop(m))
    step = closed.step
    count = first = closed.motion.count
    // What happens at the seam depends on both sides of it, so clean three rounds and keep the middle one.
    m = rounds(closed.motion, step)
  }
  const down = contacts(m)
  stand(m, down, feet)
  const path = split(m, first, count, step)

  const { rate, poses } = m
  const length = o.loop ? count / rate : (count - 1) / rate
  const events: [number, string][] = []
  SIDES.forEach((s, k) => {
    for (let i = Math.max(first, 1); i < first + count; i++)
      if (down[k][i] && !down[k][i - 1]) events.push([(i - first) / rate, `step-${s}`])
  })
  events.sort((a, b) => a[0] - b[0])
  const onTheSpot = path && !travel
  return defineClip({
    name,
    length,
    loop: o.loop,
    rate,
    events,
    face: o.face,
    // Feet that slide over the ground on purpose must not be held there.
    plant: feet && !onTheSpot ? 1 : 0,
    // Somebody really moved like this, however quick it looks.
    exact: true,
    travel: path && travel ? path : undefined,
    pose(time, out) {
      const f = clamp(time * rate, 0, o.loop ? count : count - 1)
      const a = Math.min(first + Math.floor(f), m.count - 1)
      const b = Math.min(a + 1, m.count - 1)
      const t = f - Math.floor(f)
      for (let k = 0; k < BODY_BONES * 4; k += 4) qLerp(out, k, poses, a * S + k, poses, b * S + k, t)
      for (let k = HIPS; k < S; k++) out[k] = lerp(poses[a * S + k], poses[b * S + k], t)
    },
  })
}

// --- tremble --------------------------------------------------------------------------

/** Radians per second, or meters per second, that raise the cutoff by one hertz each. */
const QUICK_TURN = 0.9
const QUICK_MOVE = 0.25

/**
 * Take out the tremble of a recording but keep its quick moves crisp: the
 * faster something moves, the less it is held back. Runs forward and then
 * backward, so nothing comes late.
 */
export function steady(m: Motion, amount: number) {
  const { rate, count: n, poses, feet } = m
  let cut = 0
  const reach = Math.max(1, Math.round(rate * 0.05))
  const share = new Float32Array(n)
  const settle = (speed: (a: number, b: number) => number, mix: (i: number, from: number, t: number) => void, quick: number) => {
    for (let i = 0; i < n; i++) {
      // Measured across a tenth of a second, so that tremble doesn't pass for speed.
      const a = Math.max(0, i - reach)
      const b = Math.min(n - 1, i + reach)
      share[i] = 1 - Math.exp((-2 * Math.PI * (cut + (speed(a, b) * rate) / Math.max(1, b - a) / quick)) / rate)
    }
    for (let i = 1; i < n; i++) mix(i, i - 1, share[i])
    for (let i = n - 2; i >= 0; i--) mix(i, i + 1, share[i])
  }
  const points = (data: Float32Array, size: number, first: number, width: number, meters: number) =>
    settle(
      (a, b) => {
        let d = 0
        for (let c = first; c < first + width; c++) d += (data[a * size + c] - data[b * size + c]) ** 2
        return Math.sqrt(d) * meters
      },
      (i, from, t) => {
        for (let c = first; c < first + width; c++) data[i * size + c] = lerp(data[from * size + c], data[i * size + c], t)
      },
      QUICK_MOVE,
    )
  // The recording's feet only tell when each of them stands, which nobody could see through a tremble.
  cut = cutoff(Math.max(0.3, amount))
  for (let c = 0; c < 12; c += 3) points(feet, 12, c, 3, 1)
  if (amount <= 0) return
  cut = cutoff(amount)
  points(poses, S, HIPS, 3, shape.legs)
  points(poses, S, HAND_L, 12, 0.05)
  for (let k = 0; k < BODY_BONES * 4; k += 4)
    settle(
      (a, b) => apart(poses, a * S + k, b * S + k),
      (i, from, t) => qLerp(poses, i * S + k, poses, from * S + k, poses, i * S + k, t),
      QUICK_TURN,
    )
}
/** Hertz above which slow movement counts as tremble. */
const cutoff = (amount: number) => 14 * (2 / 14) ** clamp(amount, 0, 1)
function apart(q: Float32Array, a: number, b: number) {
  return 2 * Math.acos(Math.min(1, Math.abs(q[a] * q[b] + q[a + 1] * q[b + 1] + q[a + 2] * q[b + 2] + q[a + 3] * q[b + 3])))
}

// --- places on the ground --------------------------------------------------------------

/** A move over the ground: turn about the origin, then go. */
interface Ground {
  x: number
  z: number
  yaw: number
}
const STILL: Ground = { x: 0, z: 0, yaw: 0 }
const turnAbout = (g: Ground, x: number, z: number) => {
  const c = Math.cos(g.yaw)
  const s = Math.sin(g.yaw)
  return { x: x * c + z * s + g.x, z: -x * s + z * c + g.z }
}
const inverse = (g: Ground): Ground => {
  const p = turnAbout({ x: 0, z: 0, yaw: -g.yaw }, -g.x, -g.z)
  return { ...p, yaw: -g.yaw }
}
/** `a` after `b`. */
const after = (a: Ground, b: Ground): Ground => ({ ...turnAbout(a, b.x, b.z), yaw: a.yaw + b.yaw })
const power = (g: Ground, n: number): Ground => {
  let out = STILL
  for (let i = 0; i < Math.abs(n); i++) out = after(n < 0 ? inverse(g) : g, out)
  return out
}

/** Move a pose over the ground. */
function carry(p: Float32Array, i: number, g: Ground) {
  tq[1] = Math.sin(g.yaw / 2)
  tq[3] = Math.cos(g.yaw / 2)
  qMul(p, i, tq, 0, p, i)
  const [ox, , oz] = shape.offset
  const at = turnAbout(g, ox + p[i + HIPS] * shape.legs, oz + p[i + HIPS + 2] * shape.legs)
  p[i + HIPS] = (at.x - ox) / shape.legs
  p[i + HIPS + 2] = (at.z - oz) / shape.legs
}
const tq = [0, 0, 0, 1]
const ID = [0, 0, 0, 1]

/** Which way a body part faces over the ground. Stays right while it lies down or goes head over heels. */
export const yawOf = (q: ArrayLike<number>, i = 0) => wrap(2 * Math.atan2(q[i + 1], q[i + 3]))
/** Where the hips are over the ground and which way they face. */
const under = (p: Float32Array, i: number): Ground => ({
  x: shape.offset[0] + p[i + HIPS] * shape.legs,
  z: shape.offset[2] + p[i + HIPS + 2] * shape.legs,
  yaw: yawOf(p, i),
})
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

// --- loops ----------------------------------------------------------------------------

const SEEN = [
  B.leftHand,
  B.rightHand,
  B.leftLowerArm,
  B.rightLowerArm,
  B.leftFoot,
  B.rightFoot,
  B.leftLowerLeg,
  B.rightLowerLeg,
  B.head,
  B.hips,
]

/** The two frames between which a motion repeats best: alike in pose and in speed. Longer parts win if they are as good. */
export function findLoop(m: Motion): [number, number] {
  const { count: n, rate, poses } = m
  const least = Math.max(4, Math.round(rate * 0.4))
  if (n <= least + 1) return [0, n - 1]
  const width = SEEN.length * 3
  const look = new Float32Array(n * width)
  for (let i = 0; i < n; i++) {
    rig.setPose(poses.subarray(i * S, i * S + S))
    rig.solve()
    const home = inverse(under(poses, i * S))
    SEEN.forEach((b, k) => {
      const p = turnAbout(home, rig.p[b * 3], rig.p[b * 3 + 2])
      look[i * width + k * 3] = p.x
      look[i * width + k * 3 + 1] = rig.p[b * 3 + 1]
      look[i * width + k * 3 + 2] = p.z
    })
  }
  const cost = (a: number, b: number) => {
    let d = 0
    let v = 0
    const a1 = Math.min(a + 1, n - 1)
    const b0 = Math.max(b - 1, 0)
    for (let c = 0; c < width; c++) {
      const pa = look[a * width + c]
      const pb = look[b * width + c]
      d += (pa - pb) ** 2
      v += (look[a1 * width + c] - pa - (pb - look[b0 * width + c])) ** 2
    }
    // Meters that a joint is off, on average, with a small price for leaving parts out.
    return Math.sqrt(d / SEEN.length) + 0.08 * rate * Math.sqrt(v / SEEN.length) + 0.04 * (1 - (b - a) / n)
  }
  const coarse = Math.max(1, Math.ceil(n / 220))
  let best: [number, number] = [0, n - 1]
  let low = cost(0, n - 1)
  const search = (a0: number, a1: number, b0: number, b1: number, by: number) => {
    for (let a = Math.max(0, a0); a <= a1; a += by)
      for (let b = Math.max(a + least, b0); b <= Math.min(n - 1, b1); b += by) {
        const c = cost(a, b)
        if (c < low) {
          low = c
          best = [a, b]
        }
      }
  }
  search(0, n - 1 - least, 0, n - 1, coarse)
  const [a, b] = best
  if (coarse > 1) search(a - coarse, a + coarse, b - coarse, b + coarse, 1)
  return best
}

/** One round from frame a to b, bent a little at both ends so that they meet. `step` is how far each round moves on. */
function close(m: Motion, a: number, b: number): { motion: Motion; step: Ground } {
  const { rate, feet } = m
  const n = b - a
  const from = under(m.poses, a * S)
  const to = under(m.poses, b * S)
  let step: Ground = after(to, inverse(from))
  step.yaw = wrap(step.yaw)
  if (Math.hypot(to.x - from.x, to.z - from.z) < 0.35 && Math.abs(step.yaw) < 25 * DEG) step = STILL
  const poses = m.poses.slice(a * S, (b + 1) * S)
  const back = inverse(step)
  // Both ends give way by half.
  const start = poses.slice(0, S)
  const end = poses.slice(n * S, (n + 1) * S)
  carry(end, 0, back)
  const middle = new Float32Array(S)
  for (let k = 0; k < BODY_BONES * 4; k += 4) qLerp(middle, k, start, k, end, k, 0.5)
  for (let k = HIPS; k < S; k++) middle[k] = (start[k] + end[k]) / 2
  const span = Math.max(1, Math.min(n / 2, rate * 0.4))
  const give = (i: number, edge: Float32Array, share: number) => {
    for (let k = 0; k < BODY_BONES * 4; k += 4) {
      qInvMul(tq2, 0, edge, k, middle, k)
      qLerp(tq2, 0, ID, 0, tq2, 0, share)
      qMul(poses, i + k, poses, i + k, tq2, 0)
    }
    for (let k = HIPS; k < S; k++) poses[i + k] += (middle[k] - edge[k]) * share
  }
  for (let i = 0; i < n; i++) {
    const near = 1 - smoothstep(0, span, i)
    if (near > 0) give(i * S, start, near)
    const far = 1 - smoothstep(0, span, n - i)
    if (far > 0) {
      carry(poses, i * S, back)
      give(i * S, end, far)
      carry(poses, i * S, step)
    }
  }
  return { motion: { rate, count: n, poses: poses.slice(0, n * S), feet: feet.slice(a * 12, b * 12) }, step }
}
const tq2 = new Float32Array(4)

/** The round before, the round itself, and the one after, on their way over the ground. */
function rounds(m: Motion, step: Ground): Motion {
  const n = m.count
  const poses = new Float32Array(n * 3 * S)
  const feet = new Float32Array(n * 3 * 12)
  for (let r = 0; r < 3; r++) {
    const g = power(step, r - 1)
    poses.set(m.poses, r * n * S)
    feet.set(m.feet, r * n * 12)
    for (let i = r * n; i < (r + 1) * n; i++) {
      carry(poses, i * S, g)
      for (let c = i * 12; c < i * 12 + 12; c += 3) {
        const p = turnAbout(g, feet[c], feet[c + 2])
        feet[c] = p.x
        feet[c + 2] = p.z
      }
    }
  }
  return { rate: m.rate, count: n * 3, poses, feet }
}

// --- feet -----------------------------------------------------------------------------

/** When each foot stands: its ankle or its ball is low and hardly moves. */
export function contacts(m: Motion): [Uint8Array, Uint8Array] {
  const { rate, count: n, feet } = m
  const reach = Math.max(1, Math.round(rate * 0.035))
  // How high ankles and balls are on a standing foot, for this recording.
  const floor = [0, 1].map((part) =>
    at(
      Float32Array.from({ length: n * 2 }, (_, i) => feet[(i >> 1) * 12 + (i & 1) * 6 + part * 3 + 1]),
      0.08,
    ),
  )
  return SIDES.map((_, side) => {
    const on = new Uint8Array(n)
    let was = false
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - reach)
      const b = Math.min(n - 1, i + reach)
      let down = false
      for (let part = 0; part < 2; part++) {
        const c = side * 6 + part * 3
        const speed =
          (Math.hypot(
            feet[b * 12 + c] - feet[a * 12 + c],
            feet[b * 12 + c + 1] - feet[a * 12 + c + 1],
            feet[b * 12 + c + 2] - feet[a * 12 + c + 2],
          ) *
            rate) /
          Math.max(1, b - a)
        const up = feet[i * 12 + c + 1] - floor[part]
        // Harder to land than to stay, so that a foot at the edge doesn't flicker.
        if (speed < (was ? 0.6 : 0.38) && up < (was ? 0.085 : 0.05)) down = true
      }
      on[i] = down ? 1 : 0
      was = down
    }
    tidy(on, 1, Math.round(rate * 0.06))
    tidy(on, 0, Math.round(rate * 0.07))
    return on
  }) as [Uint8Array, Uint8Array]
}
/** Fill runs of the other value that are shorter than `least`. */
function tidy(on: Uint8Array, value: 0 | 1, least: number) {
  for (let i = 0; i < on.length; ) {
    let j = i
    while (j < on.length && on[j] === on[i]) j++
    if (on[i] !== value && j - i < least && i > 0 && j < on.length) on.fill(value, i, j)
    i = j
  }
}

const q = new Quaternion()
const flat = new Quaternion()
const NONE = new Quaternion()
const v = new Vector3()
const heel = new Vector3()
const ball = new Vector3()

/** Put the body on the ground, and with `hold` keep each standing foot level and in one place, bending the legs to suit. */
export function stand(m: Motion, down: readonly Uint8Array[], hold: boolean) {
  const { rate, count: n, poses } = m
  const soles = new Float32Array(n * 2 * 4)
  const places = new Float32Array(n * 2 * 3)
  const low = new Float32Array(n * 2)
  const lows: number[] = []
  const all: number[] = []
  for (let i = 0; i < n; i++) {
    rig.setPose(poses.subarray(i * S, i * S + S))
    rig.solve()
    SIDES.forEach((s, k) => {
      const f = bone(s, 'Foot')
      rig.rotation(f, q)
      if (hold && down[k][i]) {
        // A sole that is nearly level is meant to be. Any more and the heel is coming up.
        const tilt = Math.acos(clamp(v.set(0, 1, 0).applyQuaternion(q).y, -1, 1))
        level(v.set(0, 0, -1).applyQuaternion(q), flat)
        q.slerp(flat, 1 - smoothstep(8 * DEG, 20 * DEG, tilt))
      }
      q.toArray(soles, (i * 2 + k) * 4)
      rig.position(f, v)
      ball
        .copy(BALL)
        .applyQuaternion(q)
        .add(v)
        .toArray(places, (i * 2 + k) * 3)
      heel.copy(HEEL).applyQuaternion(q).add(v)
      low[i * 2 + k] = Math.min(ball.y, heel.y)
      if (down[k][i]) lows.push(low[i * 2 + k])
    })
    all.push(Math.min(low[i * 2], low[i * 2 + 1]))
  }
  const ground = lows.length > 2 ? at(lows, 0.5) : at(all, 0.05)
  for (let i = 0; i < n; i++) {
    poses[i * S + HIPS + 1] -= ground / shape.legs
    for (let k = 0; k < 2; k++) {
      low[i * 2 + k] -= ground
      places[(i * 2 + k) * 3 + 1] -= ground
      poses[i * S + PLANT + k] = hold ? down[k][i] : 0
    }
  }
  if (!hold) return

  // --- how far each foot has to move from where the legs put it ---
  const shift = new Float32Array(n * 2 * 3)
  const ease = Math.max(2, Math.round(rate * 0.22))
  SIDES.forEach((_, k) => {
    const stands: [number, number][] = []
    for (let i = 0; i < n; ) {
      let j = i
      while (j < n && down[k][j] === down[k][i]) j++
      if (down[k][i]) stands.push([i, j - 1])
      i = j
    }
    for (const [a, b] of stands) {
      let x = 0
      let z = 0
      const quarter = Math.floor((b - a) / 4)
      for (let i = a + quarter; i <= b - quarter; i++) {
        x += places[(i * 2 + k) * 3] / (b - a - quarter * 2 + 1)
        z += places[(i * 2 + k) * 3 + 2] / (b - a - quarter * 2 + 1)
      }
      for (let i = a; i <= b; i++) {
        const c = (i * 2 + k) * 3
        shift[c] = x - places[c]
        shift[c + 1] = -low[i * 2 + k]
        shift[c + 2] = z - places[c + 2]
      }
    }
    // In the air a foot drifts from one correction to the next.
    for (let g = 0; g <= stands.length; g++) {
      const a = g > 0 ? stands[g - 1][1] : null
      const b = g < stands.length ? stands[g][0] : null
      for (let i = (a ?? -1) + 1; i < (b ?? n); i++) {
        const c = (i * 2 + k) * 3
        const near = a !== null && b !== null && b - a <= ease * 2
        const s = near ? smoothstep(a, b, i) : 0
        for (let e = 0; e < 3; e++) {
          const was = a === null ? 0 : shift[(a * 2 + k) * 3 + e]
          const next = b === null ? 0 : shift[(b * 2 + k) * 3 + e]
          shift[c + e] = near
            ? lerp(was, next, s)
            : was * (1 - smoothstep(0, ease, i - (a ?? 0))) + next * (1 - smoothstep(0, ease, (b ?? 0) - i))
        }
        shift[c + 1] = Math.max(shift[c + 1], -low[i * 2 + k])
      }
    }
  })

  // --- sink the hips where a leg would be too short ---
  const ankles = new Float32Array(n * 2 * 3)
  const drop = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    rig.setPose(poses.subarray(i * S, i * S + S))
    rig.solve()
    SIDES.forEach((s, k) => {
      const c = (i * 2 + k) * 3
      q.fromArray(soles, (i * 2 + k) * 4)
      v.copy(BALL).applyQuaternion(q)
      for (let e = 0; e < 3; e++) ankles[c + e] = places[c + e] + shift[c + e] - v.getComponent(e)
      if (!down[k][i]) return
      rig.position(bone(s, 'UpperLeg'), v)
      const flatways = Math.hypot(v.x - ankles[c], v.z - ankles[c + 2])
      const most = Math.sqrt(Math.max(0, (LEG * 0.998) ** 2 - flatways ** 2))
      drop[i] = Math.max(drop[i], Math.min(0.12, v.y - ankles[c + 1] - most))
    })
  }
  const wide = Math.max(1, Math.round(rate * 0.06))
  const most = drop.map((_, i) => Math.max(...drop.subarray(Math.max(0, i - wide), i + wide + 1)))
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let j = -wide; j <= wide; j++) sum += most[clamp(i + j, 0, n - 1)]
    const p = poses.subarray(i * S, i * S + S)
    p[HIPS + 1] -= sum / (wide * 2 + 1) / shape.legs
    rig.setPose(p)
    rig.solve()
    SIDES.forEach((s, k) => {
      reachLeg(rig, s, v.fromArray(ankles, (i * 2 + k) * 3), { turn: q.fromArray(soles, (i * 2 + k) * 4) })
      for (const part of ['UpperLeg', 'LowerLeg', 'Foot']) for (let b = bone(s, part) * 4, e = 0; e < 4; e++) p[b + e] = rig.local[b + e]
      if (!down[k][i]) return
      // Toes stay on the ground when the heel comes up.
      const lift = v.copy(HEEL).sub(BALL).applyQuaternion(q).y
      if (lift <= 0) return
      level(v.set(0, 0, -1).applyQuaternion(q), flat)
      flat.premultiply(q.invert())
      // No toe bends further than this.
      const turn = 2 * Math.acos(Math.min(1, Math.abs(flat.w)))
      if (turn > 62 * DEG) flat.slerp(NONE, 1 - (62 * DEG) / turn)
      const t = bone(s, 'Toes') * 4
      qLerp(p, t, p, t, [flat.x, flat.y, flat.z, flat.w], 0, smoothstep(0, 0.02, lift))
    })
  }
}

// --- movement over the ground ---------------------------------------------------------

/**
 * Take the way over the ground out of the hips and give it back as a function
 * of time. Null if the body hardly leaves its place: then all of it stays in the pose.
 */
function split(m: Motion, first: number, count: number, step: Ground): ((time: number, out: Travel) => void) | null {
  const { rate, count: n, poses } = m
  const way: Ground[] = []
  const soles: number[] = []
  const on = (list: number[], yaw: number) => (list.length ? list[list.length - 1] + wrap(yaw - list[list.length - 1]) : yaw)
  const middle = (a: number, b: number) => a + wrap(b - a) / 2
  const [l, r] = SIDES.map((s) => bone(s, 'Foot') * 4)
  const yaws: number[] = []
  for (let i = 0; i < n; i++) {
    const g = under(poses, i * S)
    rig.setPose(poses.subarray(i * S, i * S + S))
    rig.solve()
    // Hips and chest swing against each other in every step. Halfway between them is where the body as a whole is going.
    g.yaw = on(yaws, middle(g.yaw, yawOf(rig.q, B.upperChest * 4)))
    yaws.push(g.yaw)
    soles.push(on(soles, middle(yawOf(rig.q, l), yawOf(rig.q, r))))
    way.push(g)
  }
  const kept = way.slice(first, first + count)
  const far = Math.max(...kept.map((g) => Math.hypot(g.x - kept[0].x, g.z - kept[0].z)))
  // A big swing twists the whole body and a spin ends where it began. Only feet that end up facing elsewhere are a turn.
  const turned = Math.abs(wrap(soles[first + count - 1] - soles[first]))
  if (step === STILL && far < 0.5 && turned < 70 * DEG) return null
  // Nobody walks perfectly straight, but that is what was meant.
  if (yaws.slice(first, first + count).every((a) => Math.abs(a - yaws[first]) < 15 * DEG)) for (const g of way) g.yaw = 0

  // The body as a whole goes smoothly. Its sway stays in the pose.
  const wide = Math.max(1, Math.round(rate * 0.24))
  const soft = way.map((_, i) => {
    const g = { x: 0, z: 0, yaw: 0 }
    let sum = 0
    // Narrower at the ends, so that it starts and stops where the body does.
    const r = Math.min(wide, i, n - 1 - i)
    for (let j = -r; j <= r; j++) {
      const w = 1 + Math.cos((Math.PI * j) / (r + 1))
      g.x += way[i + j].x * w
      g.z += way[i + j].z * w
      g.yaw += way[i + j].yaw * w
      sum += w
    }
    return { x: g.x / sum, z: g.z / sum, yaw: g.yaw / sum }
  })
  // From where the body was at the start to where it is now.
  const home = inverse(soft[first])
  const moved = soft.map((g) => after(g, home))
  for (let i = 0; i < n; i++) carry(poses, i * S, inverse(moved[i]))
  const seen = moved.slice(first, first + count)
  return (time, out) => {
    let f = time * rate
    let done: Ground = STILL
    if (step !== STILL) {
      const times = Math.floor(f / count)
      f -= times * count
      done = power(step, times)
    } else f = clamp(f, 0, count - 1)
    const a = Math.min(Math.floor(f), count - 1)
    const p = seen[a]
    const next = a + 1 < count ? seen[a + 1] : step === STILL ? p : step
    const t = f - a
    const g = after(done, { x: lerp(p.x, next.x, t), z: lerp(p.z, next.z, t), yaw: lerp(p.yaw, next.yaw, t) })
    out[0] = g.x
    out[1] = 0
    out[2] = -g.z
    out[3] = g.yaw
  }
}
