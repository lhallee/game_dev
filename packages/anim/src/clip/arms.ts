import { clamp, DEG, smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import { B, bone, type Side } from '../bones.ts'
import type { Pose } from '../rig/pose.ts'
import { qAxis, qBasis, qInvMul, qMul, qRot, qUnrot } from '../rig/quat.ts'
import { humanShape, Rig } from '../rig/skeleton.ts'
import { REFERENCE } from './posing.ts'

/** A fist around a handle, in character space. */
export interface Grip {
  /** The point of the handle inside the fist. */
  at: Vector3
  /** Which way the weapon points. Unit length. */
  blade: Vector3
  /** Which way its edge should face. */
  edge: Vector3
  /** How much the edge matters, 0..1. At 0 the wrist rolls however is most comfortable. */
  align: number
}

const rig = new Rig(humanShape(REFERENCE))
const UPPER = REFERENCE.offsets[B.rightLowerArm].length()
const FORE = REFERENCE.offsets[B.rightHand].length()
const SOCKET = rig.shape.sockets.find((s) => s.name === 'handR')?.at.clone() ?? new Vector3(0.07, -0.03, 0)
const COLLAR = REFERENCE.offsets[B.rightShoulder]
const ARM = REFERENCE.offsets[B.rightUpperArm]

/** Choices per joint: elbow and wrist each turn in steps of 15 degrees. */
const N = 24
const STEP = (Math.PI * 2) / N
/** Farthest a joint may turn between two frames, in steps. */
const FAST = 3

/** Everything about one frame that doesn't depend on the choices. All of it is mirrored to the right arm. */
interface Setup {
  chest: Float32Array
  collar: Float32Array
  shoulder: Vector3
  at: Vector3
  blade: Vector3
  edge: Vector3
  align: number
  /** References the elbow and wrist angles are measured from. They follow the arm, so equal angles mean no twisting. */
  pole: Vector3
  roll: Vector3
}

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const tq = new Float32Array(4)
const tr = new Float32Array(4)
const tv = new Float32Array(3)

/** Carry `v` along as `from` turns into `to`. */
function transport(v: Vector3, from: Vector3, to: Vector3) {
  c.crossVectors(from, to)
  const k = 1 / Math.max(0.02, 1 + from.dot(to))
  // Rodrigues with sin = |c| and cos = from.to.
  a.crossVectors(c, v)
  b.crossVectors(c, a)
  v.add(a).addScaledVector(b, k)
  return v.addScaledVector(to, -v.dot(to)).normalize()
}

const e = new Vector3()
const y = new Vector3()
const z = new Vector3()
const wrist = new Vector3()
const d = new Vector3()
const k = new Vector3()
const m = new Vector3()
const n = new Vector3()
const u = new Vector3()
const f = new Vector3()
const h = new Vector3()

/** Place the hand for a wrist angle. Fills e, y, z, wrist, d, k, m and returns the distance to reach. */
function hand(s: Setup, roll: number): number {
  const co = Math.cos(roll)
  const si = Math.sin(roll)
  c.crossVectors(s.blade, s.roll)
  e.copy(s.roll).multiplyScalar(co).addScaledVector(c, si)
  z.copy(s.blade).negate()
  y.crossVectors(z, e)
  wrist.copy(s.at).addScaledVector(e, -SOCKET.x).addScaledVector(y, -SOCKET.y).addScaledVector(z, -SOCKET.z)
  d.subVectors(wrist, s.shoulder)
  const far = d.length()
  d.divideScalar(Math.max(1e-5, far))
  k.copy(s.pole).addScaledVector(d, -s.pole.dot(d)).normalize()
  m.crossVectors(d, k)
  return far
}
/** Bend the elbow for a swivel angle. Fills n, u, f, h. */
function elbow(far: number, swivel: number) {
  const len = clamp(far, Math.abs(UPPER - FORE) + 0.01, (UPPER + FORE) * 0.9995)
  const x = (UPPER * UPPER - FORE * FORE + len * len) / (2 * len)
  const out = Math.sqrt(Math.max(0, UPPER * UPPER - x * x))
  n.copy(k).multiplyScalar(Math.cos(swivel)).addScaledVector(m, Math.sin(swivel))
  u.copy(d)
    .multiplyScalar(x / UPPER)
    .addScaledVector(n, out / UPPER)
  f.copy(d)
    .multiplyScalar((len - x) / FORE)
    .addScaledVector(n, -out / FORE)
  h.crossVectors(n, d)
}
/** How far the hand is rolled relative to the forearm. Fills `c` with the fore frame's third axis. */
function twist(): number {
  c.crossVectors(f, h)
  const r21 = c.dot(y)
  const r12 = h.dot(z)
  return 2 * Math.atan2(r21 - r12, 1 + f.dot(e) + h.dot(y) + c.dot(z))
}

const over = (x: number, limit: number) => Math.max(0, x - limit) ** 2

/** How uncomfortable this arm is, given the twist of its forearm. */
function strain(s: Setup, far: number, turn: number): number {
  const tw = Math.abs(turn)
  let cost = 0.2 * tw * tw + 7 * over(tw, 1.25)
  // Bend of the wrist, split into toward the palm and toward the little finger.
  const bendAngle = Math.acos(clamp(f.dot(e), -1, 1))
  const py = h.dot(e)
  const pz = c.dot(e)
  const l = Math.hypot(py, pz) || 1
  const flex = (-bendAngle * py) / l
  const ulnar = (bendAngle * pz) / l
  cost += 0.35 * flex * flex + 7 * over(Math.abs(flex), 0.95)
  cost += 0.25 * (ulnar - 0.2) ** 2 + 3 * over(ulnar, 0.85) + 8 * over(-ulnar, 0.35)
  // Elbows hang below and outside the hand, and lift outward when the hand is high.
  qUnrot(tv, 0, s.chest, 0, n.x, n.y, n.z)
  const nx = tv[0]
  const ny = tv[1]
  const nz = tv[2]
  qUnrot(tv, 0, s.chest, 0, d.x, d.y, d.z)
  const high = smoothstep(0.1, 0.8, tv[1])
  const across = smoothstep(0.1, -0.7, tv[0])
  const wx = 0.5 + 0.35 * high + 0.1 * across
  const wy = -0.8 + 0.75 * high + 0.25 * across
  const wz = 0.3 - 0.6 * high - 0.35 * across
  cost += 0.9 * (1 - (nx * wx + ny * wy + nz * wz) / Math.hypot(wx, wy, wz))
  // Not through the ribs.
  a.copy(s.shoulder).addScaledVector(u, UPPER)
  qUnrot(tv, 0, s.chest, 0, u.x, u.y, u.z)
  const ex = COLLAR.x + ARM.x + tv[0] * UPPER
  const ez = tv[2] * UPPER
  const inside = 1 - Math.hypot(ex / 0.19, ez / 0.15)
  if (inside > 0) cost += 8 * inside * inside
  cost += 60 * over(far, (UPPER + FORE) * 0.995)
  const el = s.edge.lengthSq()
  if (s.align > 0 && el > 0) cost += 3.2 * s.align * (1 - e.dot(s.edge) / Math.sqrt(el))
  return cost
}

/**
 * Bend an arm so its hand follows a handle through a whole clip. An arm can
 * reach the same place in many ways, and picking frame by frame makes elbows
 * flip. This weighs comfort against sudden turns over all frames at once, so
 * the elbow and wrist take one smooth path.
 */
export function solveArm(side: Side, grips: readonly Grip[], poses: readonly Pose[]) {
  const mirror = side === 'left' ? -1 : 1
  const count = poses.length
  const setups: Setup[] = []
  for (let i = 0; i < count; i++) {
    rig.setPose(poses[i])
    rig.solve()
    const o = B.upperChest
    const chest = Float32Array.of(rig.q[o * 4], rig.q[o * 4 + 1] * mirror, rig.q[o * 4 + 2] * mirror, rig.q[o * 4 + 3])
    const base = new Vector3(rig.p[o * 3] * mirror, rig.p[o * 3 + 1], rig.p[o * 3 + 2])
    const flip = (v: Vector3) => new Vector3(v.x * mirror, v.y, v.z)
    const g = grips[i]
    const at = flip(g.at)
    const collar = new Float32Array(4)
    // The collarbone goes along with a raised or reaching arm.
    a.subVectors(at, base).normalize()
    qUnrot(tv, 0, chest, 0, a.x, a.y, a.z)
    const up = smoothstep(-0.25, 1, tv[1]) * 26
    const fwd = clamp(-tv[2], -0.6, 1) * 15 * smoothstep(-1.1, -0.2, tv[1])
    qAxis(tq, 0, 0, 0, 1, up * DEG)
    qMul(collar, 0, chest, 0, tq, 0)
    qAxis(tq, 0, 0, 1, 0, fwd * DEG)
    qMul(collar, 0, collar, 0, tq, 0)
    const shoulder = base
    qRot(tv, 0, chest, 0, COLLAR.x, COLLAR.y, COLLAR.z)
    shoulder.x += tv[0]
    shoulder.y += tv[1]
    shoulder.z += tv[2]
    qRot(tv, 0, collar, 0, ARM.x, ARM.y, ARM.z)
    shoulder.x += tv[0]
    shoulder.y += tv[1]
    shoulder.z += tv[2]
    const blade = flip(g.blade).normalize()
    const edge = flip(g.edge)
    edge.addScaledVector(blade, -edge.dot(blade))
    const s: Setup = { chest, collar, shoulder, at, blade, edge, align: g.align, pole: new Vector3(), roll: new Vector3() }
    const before = setups[i - 1]
    if (before) {
      s.roll.copy(before.roll)
      transport(s.roll, before.blade, blade)
      const was = b.subVectors(before.at, before.shoulder).normalize().clone()
      const now = a.subVectors(at, shoulder).normalize().clone()
      s.pole.copy(before.pole)
      transport(s.pole, was, now)
    } else {
      s.roll.copy(edge)
      if (s.roll.lengthSq() < 1e-4) s.roll.set(0, 0, -1).addScaledVector(blade, blade.z)
      if (s.roll.lengthSq() < 1e-4) s.roll.set(0, 1, 0)
      s.roll.normalize()
      a.subVectors(at, shoulder).normalize()
      qRot(tv, 0, chest, 0, 0.5, -0.8, 0.3)
      s.pole.set(tv[0], tv[1], tv[2])
      s.pole.addScaledVector(a, -s.pole.dot(a))
      if (s.pole.lengthSq() < 1e-4) s.pole.set(1, 0, 0).addScaledVector(a, -a.x)
      s.pole.normalize()
    }
    setups.push(s)
  }

  // Cheapest way to be at each pair of angles, frame by frame.
  const S = N * N
  let cost = new Float32Array(S)
  let next = new Float32Array(S)
  // Twist of the forearm for each choice. It must not jump from one end of its range to the other.
  let twists = new Float32Array(S)
  let nextTwists = new Float32Array(S)
  const from = new Uint16Array(S * count)
  const turnCost = Float32Array.from({ length: FAST + 1 }, (_, i) => (i * STEP) ** 2)
  for (let i = 0; i < count; i++) {
    const s = setups[i]
    for (let r = 0; r < N; r++) {
      const far = hand(s, r * STEP)
      for (let w = 0; w < N; w++) {
        elbow(far, w * STEP)
        const tw = twist()
        const here = strain(s, far, tw)
        const id = r * N + w
        nextTwists[id] = tw
        if (i === 0) {
          next[id] = here
          continue
        }
        let best = Infinity
        let arg = 0
        for (let dr = -FAST; dr <= FAST; dr++) {
          const row = ((r + dr + N) % N) * N
          const cr = turnCost[Math.abs(dr)] * 1.6
          for (let dw = -FAST; dw <= FAST; dw++) {
            const j = row + ((w + dw + N) % N)
            const v = cost[j] + cr + turnCost[Math.abs(dw)] * 2.6 + (tw - twists[j]) ** 2 * 1.5
            if (v < best) {
              best = v
              arg = j
            }
          }
        }
        next[id] = here + best
        from[i * S + id] = arg
      }
    }
    ;[cost, next] = [next, cost]
    ;[twists, nextTwists] = [nextTwists, twists]
  }

  // Walk back along the best path, then smooth away the steps.
  let id = 0
  for (let j = 1; j < S; j++) if (cost[j] < cost[id]) id = j
  const rolls = new Float32Array(count)
  const swivels = new Float32Array(count)
  for (let i = count - 1; i >= 0; i--) {
    rolls[i] = Math.floor(id / N)
    swivels[i] = id % N
    id = from[i * S + id]
  }
  unwrap(rolls)
  unwrap(swivels)
  soften(rolls)
  soften(swivels)

  const x = side === 'left' ? -1 : 1
  const ids = [bone(side, 'Shoulder'), bone(side, 'UpperArm'), bone(side, 'LowerArm'), bone(side, 'Hand')]
  const g = new Float32Array(16)
  for (let i = 0; i < count; i++) {
    const s = setups[i]
    const far = hand(s, rolls[i] * STEP)
    elbow(far, swivels[i] * STEP)
    g.set(s.collar, 0)
    c.crossVectors(u, h)
    qBasis(g, 4, u.x, u.y, u.z, h.x, h.y, h.z, c.x, c.y, c.z)
    const tw = twist()
    qBasis(g, 8, f.x, f.y, f.z, h.x, h.y, h.z, c.x, c.y, c.z)
    qAxis(tr, 0, 1, 0, 0, tw * 0.5)
    qMul(g, 8, g, 8, tr, 0)
    qBasis(g, 12, e.x, e.y, e.z, y.x, y.y, y.z, z.x, z.y, z.z)
    const pose = poses[i]
    for (let j = 0; j < 4; j++) {
      if (j === 0) qInvMul(tq, 0, s.chest, 0, g, 0)
      else qInvMul(tq, 0, g, (j - 1) * 4, g, j * 4)
      const o = ids[j] * 4
      pose[o] = tq[0]
      pose[o + 1] = tq[1] * x
      pose[o + 2] = tq[2] * x
      pose[o + 3] = tq[3]
    }
  }
}

/** Make neighbors differ by less than half a circle. */
function unwrap(v: Float32Array) {
  for (let i = 1; i < v.length; i++) {
    while (v[i] - v[i - 1] > N / 2) v[i] -= N
    while (v[i] - v[i - 1] < -N / 2) v[i] += N
  }
}
function soften(v: Float32Array) {
  const src = Float32Array.from(v)
  const at = (i: number) => src[clamp(i, 0, src.length - 1)]
  for (let i = 0; i < v.length; i++) v[i] = at(i) * 0.3 + (at(i - 1) + at(i + 1)) * 0.23 + (at(i - 2) + at(i + 2)) * 0.12
}

/** Read where a hand holds and points from a finished pose. */
export function gripOf(side: Side, pose: Pose, align: number): Grip {
  rig.setPose(pose)
  rig.solve()
  const s = side === 'left' ? 'handL' : 'handR'
  const at = new Vector3()
  const socket = rig.shape.sockets.find((o) => o.name === s)
  if (!socket) throw new Error(`No socket "${s}"`)
  rig.point(socket.bone, socket.at, at)
  const q = rig.rotation(socket.bone).multiply(socket.turn)
  return { at, blade: new Vector3(0, 1, 0).applyQuaternion(q), edge: new Vector3(0, 0, -1).applyQuaternion(q), align }
}

/** Middle of the shoulders and which way they face (degrees, left positive), for a pose without arms. */
export function shouldersOf(pose: Pose): { at: Vector3; facing: number } {
  rig.setPose(pose)
  rig.solve()
  const l = new Vector3().fromArray(rig.p, B.leftUpperArm * 3)
  const r = new Vector3().fromArray(rig.p, B.rightUpperArm * 3)
  const o = B.upperChest * 4
  qRot(tv, 0, rig.q, o, 0, 0, -1)
  return { at: l.add(r).multiplyScalar(0.5), facing: Math.atan2(-tv[0], -tv[2]) / DEG }
}
