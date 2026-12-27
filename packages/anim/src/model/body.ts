import { clamp, lerp, smoothstep } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, BONE_COUNT, bone, type HumanBone, PARENT, type Side, sideSign } from '../bones.ts'
import type { Skin } from './mesh.ts'

/** The numbers that shape a body. Everything else about its size follows from these. */
export interface BodyDef {
  /** Years. Children have larger heads and shorter legs; the old stoop and thin out. */
  age?: number
  /** Meters, to the crown of the head. Defaults from age and figure. */
  height?: number
  /** Height measured in heads. Lower is cuter, higher is more heroic. Defaults from age. */
  heads?: number
  /** Silhouette: 0 is broad-shouldered, 1 is narrow-waisted, 0.5 is in between. */
  figure?: number
  /** -1 is gaunt, 0 is average, 1 is very heavy. */
  weight?: number
  /** 0 is soft, 1 is powerful. */
  muscle?: number
  /** Leg length as a multiple of normal. */
  legs?: number
  /** Arm length as a multiple of normal. Long arms look uncanny; use them for monsters. */
  arms?: number
}

/** Angle of the arms below horizontal in the bind pose. Halfway down, shoulders deform well in both directions. */
const BIND_ARM = 0.78

const byAge = (age: number, keys: [number, number][]) => {
  if (age <= keys[0][0]) return keys[0][1]
  for (let i = 1; i < keys.length; i++)
    if (age <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], (age - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))
  return keys[keys.length - 1][1]
}

interface TorsoRow {
  y: number
  w: number
  f: number
  b: number
  z: number
  n: number
}

/**
 * A body as measurements: where every joint is, and how thick it is
 * everywhere. Skin and clothes are both built by asking it for points on or
 * above the surface, so clothes always fit.
 */
export class Body {
  readonly height: number
  readonly headHeight: number
  readonly age: number
  readonly figure: number
  readonly weight: number
  readonly muscle: number
  /** Size relative to a 1.7 m adult. */
  readonly k: number
  /** Joint positions in the bind pose, feet at y = 0. */
  readonly joints: Vector3[]
  /** Offset of each bone from its parent in the zero pose. */
  readonly offsets: Vector3[]
  /** World rotation of each bone in the bind pose. */
  readonly bind: Quaternion[]
  /** Forward curl of an aged spine, 0..1. */
  readonly stoop: number
  private readonly rows: TorsoRow[]
  private readonly girth: number

  constructor(d: BodyDef = {}) {
    const age = d.age ?? 24
    const fig = d.figure ?? 0.5
    const adult = smoothstep(9, 18, age)
    this.age = age
    this.figure = fig
    this.weight = d.weight ?? 0
    this.muscle = (d.muscle ?? 0.35) * lerp(0.3, 1, adult)
    this.height =
      d.height ??
      byAge(age, [
        [2, 0.86],
        [6, 1.15],
        [10, 1.38],
        [14, lerp(1.62, 1.58, fig)],
        [18, lerp(1.78, 1.64, fig)],
        [60, lerp(1.77, 1.62, fig)],
        [85, lerp(1.7, 1.55, fig)],
      ])
    const heads =
      d.heads ??
      byAge(age, [
        [2, 3.9],
        [6, 4.7],
        [10, 5.4],
        [14, 6],
        [18, lerp(6.7, 6.25, fig)],
      ])
    const H = this.height
    const hh = H / heads
    this.headHeight = hh
    this.k = H / 1.7
    this.stoop = smoothstep(58, 88, age)
    const k = this.k
    // Limb thickness grows slower than height in children, so they stay soft rather than spindly.
    this.girth = k * lerp(1.16, 1, adult) * (1 + this.weight * (this.weight > 0 ? 0.3 : 0.17))

    const legRatio = lerp(0.445, lerp(0.512, 0.52, fig), smoothstep(3, 16, age)) * (d.legs ?? 1)
    const hipJoint = H * legRatio
    const ankle = 0.046 * H
    const knee = ankle + (hipJoint - ankle) * 0.49
    const neckLen = lerp(0.2, 0.3, adult) * hh
    const neck = H - hh - neckLen
    const hips = hipJoint + 0.024 * H
    const torso = neck - hips
    const hipW = lerp(0.082, 0.09, fig) * lerp(0.94, 1, adult) * k
    const shoulderW = lerp(0.182, 0.15, fig) * lerp(0.84, 1, adult) * k * (1 + this.muscle * 0.07 + Math.max(0, this.weight) * 0.08)
    const armScale = d.arms ?? 1
    const upperArm = 0.156 * H * armScale
    const lowerArm = 0.139 * H * armScale
    const hand = lerp(0.098, 0.104, 1 - fig) * H

    const off: Partial<Record<HumanBone, [number, number, number]>> = {
      hips: [0, hips, 0],
      spine: [0, torso * 0.2, -0.004 * k],
      chest: [0, torso * 0.24, 0.002 * k],
      upperChest: [0, torso * 0.26, 0.01 * k],
      neck: [0, torso * 0.3, 0.006 * k],
      head: [0, neckLen + hh * 0.13, -0.022 * k],
      jaw: [0, hh * 0.02, -hh * 0.06],
    }
    for (const s of ['left', 'right'] as const) {
      const x = sideSign(s)
      const f = hand / 0.176
      Object.assign(off, {
        [`${s}Eye`]: [x * hh * 0.155, hh * 0.3, -hh * 0.26],
        [`${s}Shoulder`]: [x * 0.03 * k, torso * 0.3 - 0.036 * H * 0.55, -0.006 * k],
        [`${s}UpperArm`]: [x * (shoulderW - 0.03 * k), -0.006 * k, 0.008 * k],
        [`${s}LowerArm`]: [x * upperArm, 0, 0],
        [`${s}Hand`]: [x * lowerArm, 0, 0],
        [`${s}UpperLeg`]: [x * hipW, hipJoint - hips, 0],
        [`${s}LowerLeg`]: [-x * 0.004 * k, knee - hipJoint, -0.004 * k],
        [`${s}Foot`]: [0, ankle - knee, 0.012 * k],
        [`${s}Toes`]: [x * 0.006 * k, 0.018 * k - ankle, -0.115 * k],
        [`${s}ThumbMetacarpal`]: [x * 0.02 * f, -0.006 * f, -0.0165 * f],
        [`${s}ThumbProximal`]: [x * 0.0345 * f, -0.007 * f, -0.0165 * f],
        [`${s}ThumbDistal`]: [x * 0.0285 * f, -0.002 * f, -0.011 * f],
      })
      const fingers: [string, number, number, number][] = [
        ['Index', 0.088, -0.0235, 0.071],
        ['Middle', 0.0925, -0.0077, 0.079],
        ['Ring', 0.0885, 0.0082, 0.073],
        ['Little', 0.08, 0.0232, 0.057],
      ]
      for (const [name, along, across, len] of fingers) {
        Object.assign(off, {
          [`${s}${name}Proximal`]: [x * along * f, 0, across * f],
          [`${s}${name}Intermediate`]: [x * len * 0.45 * f, 0, across * 0.06 * f],
          [`${s}${name}Distal`]: [x * len * 0.3 * f, 0, across * 0.03 * f],
        })
      }
    }
    this.offsets = Array.from({ length: BONE_COUNT }, (_, i) => new Vector3(...(off[Object.keys(B)[i] as HumanBone] ?? [0, 0, 0])))

    this.bind = Array.from({ length: BONE_COUNT }, () => new Quaternion())
    const z = new Vector3(0, 0, 1)
    const local = new Map<number, Quaternion>([
      [B.leftUpperArm, new Quaternion().setFromAxisAngle(z, BIND_ARM)],
      [B.rightUpperArm, new Quaternion().setFromAxisAngle(z, -BIND_ARM)],
    ])
    this.joints = []
    for (let i = 0; i < BONE_COUNT; i++) {
      const p = PARENT[i]
      const parentRot = p < 0 ? new Quaternion() : this.bind[p]
      this.joints.push(this.offsets[i].clone().applyQuaternion(parentRot))
      if (p >= 0) this.joints[i].add(this.joints[p])
      this.bind[i].copy(parentRot)
      const l = local.get(i)
      if (l) this.bind[i].multiply(l)
    }

    // --- torso, from the crotch to the base of the neck ---
    const g = this.girth
    const heavy = Math.max(0, this.weight)
    const mus = this.muscle
    const child = 1 - adult
    const m = (a: number, b: number) => lerp(a, b, fig)
    const row = (y: number, w: number, f: number, b: number, zc: number, n = 2.2): TorsoRow => ({
      y,
      w: w * g,
      f: f * g,
      b: b * g,
      z: zc * k,
      n,
    })
    const shoulderY = this.joints[B.leftUpperArm].y
    const at = (t: number) => lerp(hips, neck, t)
    const belly = heavy * 0.055 + child * 0.012
    const waist = m(0.127, 0.104) + child * 0.014
    this.rows = [
      row(hipJoint - 0.062 * k, m(0.118, 0.124), m(0.062, 0.06), m(0.076, 0.082), 0.004, 2.3),
      row(hipJoint - 0.02 * k, m(0.146, 0.156), m(0.076, 0.074), m(0.096, 0.108), 0.004, 2.3),
      row(hipJoint + 0.035 * k, m(0.15, 0.158), m(0.082, 0.08) + belly * 0.4, m(0.096, 0.106), 0.002),
      row(at(0.14), m(0.142, 0.139), m(0.086, 0.081) + belly * 0.8, m(0.084, 0.086), 0, 2.2),
      row(at(0.32), waist + heavy * 0.02, m(0.085, 0.072) + belly, m(0.074, 0.066), -0.002, 2.15),
      row(at(0.48), m(0.142, 0.114) + mus * 0.006, m(0.097, 0.083) + belly * 0.7, m(0.082, 0.074), 0, 2.2),
      row(at(0.64), m(0.158, 0.128) + mus * 0.012, m(0.106, 0.09) + mus * 0.006 + belly * 0.3, m(0.094, 0.084), 0.004, 2.3),
      row(at(0.78), m(0.166, 0.134) + mus * 0.014, m(0.1, 0.082) + mus * 0.008, m(0.098, 0.086), 0.008, 2.3),
      row(shoulderY - 0.012 * k, m(0.18, 0.146) + mus * 0.012, m(0.078, 0.062), m(0.088, 0.074), 0.012, 2.1),
      row(shoulderY + 0.02 * k, m(0.16, 0.128) + mus * 0.012, m(0.062, 0.05), m(0.076, 0.064), 0.014, 2),
      row(shoulderY + 0.04 * k, m(0.108, 0.082) + mus * 0.014, m(0.055, 0.046), m(0.067, 0.056), 0.013, 2),
      row(shoulderY + 0.056 * k, m(0.07, 0.054) + mus * 0.01, m(0.055, 0.046), m(0.06, 0.05), 0.009, 2),
      row(shoulderY + 0.07 * k, m(0.057, 0.0455) + mus * 0.006, m(0.057, 0.0475), m(0.057, 0.0475), 0.006, 2),
    ]
  }

  get torsoBottom() {
    return this.rows[0].y
  }
  get torsoTop() {
    return this.rows[this.rows.length - 1].y
  }
  /** Height of a point between the hips (0) and the base of the neck (1). */
  torsoY(t: number) {
    return lerp(this.joints[B.hips].y, this.joints[B.neck].y, t)
  }

  private row(y: number): TorsoRow {
    const r = this.rows
    if (y <= r[0].y) return r[0]
    const last = r.length - 1
    if (y >= r[last].y) return r[last]
    let i = 0
    while (r[i + 1].y < y) i++
    const t = (y - r[i].y) / (r[i + 1].y - r[i].y)
    const pick = (k: keyof TorsoRow) => {
      const p0 = r[Math.max(0, i - 1)][k]
      const p1 = r[i][k]
      const p2 = r[i + 1][k]
      const p3 = r[Math.min(last, i + 2)][k]
      const t2 = t * t
      const t3 = t2 * t
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
    }
    return { y, w: pick('w'), f: pick('f'), b: pick('b'), z: pick('z'), n: pick('n') }
  }

  /**
   * A point on the torso, `offset` meters above the skin. `a` is the angle
   * around the body: 0 is the spine, PI/2 is the right side, PI is the front.
   */
  torso(y: number, a: number, offset = 0, out = new Vector3()): Vector3 {
    const r = this.row(y)
    const s = Math.sin(a)
    const c = Math.cos(a)
    const e = 2 / r.n
    const x = Math.sign(s) * Math.abs(s) ** e
    const z = Math.sign(c) * Math.abs(c) ** e
    out.set(x * (r.w + offset), y, r.z + z * ((c < 0 ? r.f : r.b) + offset))
    if (c < 0) {
      const k = this.k
      const grown = smoothstep(11, 17, this.age)
      // Chest: soft and separate on some bodies, flat and square on others.
      const by = this.torsoY(0.655)
      const soft = grown * this.figure ** 1.5
      const dy = (y - by) / (0.056 * k)
      const dx = (Math.abs(out.x) - 0.062 * k) / (0.05 * k)
      const lift = dy > 0 ? Math.exp(-dy * dy * 0.75) : Math.exp(-dy * dy * 1.7)
      out.z -= (0.034 + Math.max(0, this.weight) * 0.02) * k * soft * lift * Math.exp(-dx * dx)
      const pec = grown * (1 - this.figure) * this.muscle
      const px = (Math.abs(out.x) - 0.072 * k) / (0.06 * k)
      const py = (y - this.torsoY(0.74)) / (0.06 * k)
      out.z -= 0.016 * k * pec * Math.exp(-px * px - py * py)
    } else {
      // Seat.
      const k = this.k
      const dy = (y - this.joints[B.leftUpperLeg].y + 0.02 * k) / (0.075 * k)
      const dx = (Math.abs(out.x) - 0.07 * k) / (0.07 * k)
      out.z += lerp(0.012, 0.022, this.figure) * k * Math.exp(-dy * dy - dx * dx)
    }
    return out
  }

  /** Height of the top of the shoulders at a spot seen from above. For straps and bags that rest on them. */
  shoulderTop(x: number, z: number, offset = 0): number {
    let lo = this.joints[B.leftUpperArm].y - 0.05 * this.k
    let hi = this.torsoTop + 0.02 * this.k
    for (let i = 0; i < 14; i++) {
      const y = (lo + hi) / 2
      const r = this.row(y)
      const dz = z - r.z
      const inside = (Math.abs(x) / (r.w + offset)) ** r.n + (Math.abs(dz) / ((dz < 0 ? r.f : r.b) + offset)) ** r.n < 1
      if (inside) lo = y
      else hi = y
    }
    return (lo + hi) / 2 + offset * 0.5
  }

  torsoSkin(y: number, x: number): Skin {
    const j = this.joints
    const chain: [number, number][] = [
      [B.hips, -1],
      [B.spine, j[B.spine].y],
      [B.chest, j[B.chest].y],
      [B.upperChest, j[B.upperChest].y],
      [B.neck, j[B.neck].y + 0.022 * this.k],
    ]
    const out: [number, number][] = []
    let left = 1
    for (let i = chain.length - 1; i > 0; i--) {
      const half = (i === 4 ? 0.018 : 0.045) * this.k
      const w = left * smoothstep(chain[i][1] - half, chain[i][1] + half, y)
      if (w > 1e-3) out.push([chain[i][0], w])
      left -= w
    }
    out.push([B.hips, left])
    // The shoulder carries the outer chest with it, and the hip carries the top of the thigh.
    const side: Side = x < 0 ? 'left' : 'right'
    const s = j[bone(side, 'UpperArm')]
    const ax = Math.abs(x)
    const reach = smoothstep(0.42, 1, ax / Math.abs(s.x)) * smoothstep(s.y - 0.13 * this.k, s.y - 0.02 * this.k, y)
    const hipY = j[B.leftUpperLeg].y
    const thigh = smoothstep(hipY + 0.05 * this.k, hipY - 0.07 * this.k, y) * smoothstep(0.012 * this.k, 0.05 * this.k, ax) * 0.62
    const keep = (1 - reach * 0.72) * (1 - thigh)
    return [
      ...out.map(([b, w]) => [b, w * keep] as const),
      [bone(side, 'Shoulder'), reach * 0.42],
      [bone(side, 'UpperArm'), reach * 0.3],
      [bone(side, 'UpperLeg'), thigh],
    ]
  }

  /** Radii and center offset of the arm. `t` runs 0 at the shoulder, 1 at the elbow, 2 at the wrist. */
  armShape(t: number): { across: number; deep: number; lift: number } {
    const g = this.girth
    const m = this.muscle
    const f = this.figure
    const keys: [number, number, number, number][] = [
      // t, across, deep, lift
      [-0.34, 0.008, 0.012, -0.018],
      [-0.2, lerp(0.032, 0.026, f), lerp(0.036, 0.03, f), -0.012],
      [-0.04, lerp(0.047, 0.0375, f) + m * 0.008, lerp(0.05, 0.041, f) + m * 0.007, -0.002],
      [0.2, lerp(0.05, 0.0395, f) + m * 0.012, lerp(0.05, 0.04, f) + m * 0.01, 0.003],
      [0.5, lerp(0.044, 0.035, f) + m * 0.011, lerp(0.045, 0.036, f) + m * 0.012, 0],
      [0.85, lerp(0.036, 0.0295, f) + m * 0.003, lerp(0.037, 0.03, f) + m * 0.003, 0],
      [1, lerp(0.0365, 0.0295, f), lerp(0.036, 0.0295, f), 0],
      [1.22, lerp(0.0395, 0.0315, f) + m * 0.005, lerp(0.038, 0.031, f) + m * 0.005, 0],
      [1.6, lerp(0.032, 0.0255, f), lerp(0.03, 0.024, f), 0],
      [2, lerp(0.0215, 0.0175, f), lerp(0.0275, 0.0225, f), 0],
    ]
    const r = spline(keys, t)
    return { across: r[0] * g, deep: r[1] * g, lift: r[2] * g }
  }

  /** A point on the right arm (mirrored for the left). `a` runs around it, starting underneath, then front, top, back. */
  arm(side: Side, t: number, a: number, offset = 0, out = new Vector3()): Vector3 {
    const s = this.joints[B.rightUpperArm]
    const e = this.joints[B.rightLowerArm]
    const w = this.joints[B.rightHand]
    if (t <= 1) out.lerpVectors(s, e, t)
    else out.lerpVectors(e, w, t - 1)
    // Inside the shoulder, aim for the chest rather than on past the neck.
    if (t < 0) out.y += t * 0.16 * this.k
    const c = Math.cos(BIND_ARM)
    const n = Math.sin(BIND_ARM)
    const r = this.armShape(t)
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const up = -ca * (r.across + offset) + r.lift
    out.x += n * up
    out.y += c * up
    out.z += -sa * (r.deep + offset)
    out.x *= sideSign(side)
    return out
  }

  armSkin(side: Side, t: number): Skin {
    const elbow = smoothstep(0.86, 1.14, t)
    const wrist = smoothstep(1.86, 2.04, t)
    const shoulder = smoothstep(0.24, -0.2, t) * 0.8
    return [
      [bone(side, 'Shoulder'), shoulder],
      [bone(side, 'UpperArm'), (1 - elbow) * (1 - shoulder)],
      [bone(side, 'LowerArm'), elbow * (1 - wrist)],
      [bone(side, 'Hand'), wrist],
    ]
  }

  /** Radii and center offset of the leg. `t` runs 0 at the hip joint, 1 at the knee, 2 at the ankle. */
  legShape(t: number): { across: number; deep: number; x: number; z: number } {
    const g = this.girth
    const m = this.muscle
    const f = this.figure
    const keys: [number, number, number, number, number][] = [
      // t, across, deep, x offset, z offset
      [-0.16, lerp(0.05, 0.052, f), lerp(0.062, 0.066, f), -0.02, 0.004],
      [0, lerp(0.066, 0.069, f), lerp(0.082, 0.085, f), -0.008, 0.007],
      [0.17, lerp(0.077, 0.077, f) + m * 0.004, lerp(0.086, 0.086, f) + m * 0.005, -0.002, 0.004],
      [0.5, lerp(0.068, 0.066, f) + m * 0.006, lerp(0.075, 0.071, f) + m * 0.007, 0.001, -0.002],
      [0.85, lerp(0.052, 0.048, f) + m * 0.002, lerp(0.056, 0.05, f), 0, -0.003],
      [1, lerp(0.049, 0.0445, f), lerp(0.053, 0.047, f), 0, -0.004],
      [1.12, lerp(0.046, 0.0415, f), lerp(0.05, 0.044, f), 0, 0.002],
      [1.34, lerp(0.051, 0.0455, f) + m * 0.005, lerp(0.056, 0.05, f) + m * 0.006, 0, 0.011],
      [1.66, lerp(0.039, 0.0345, f), lerp(0.042, 0.037, f), 0, 0.006],
      [1.9, lerp(0.0315, 0.0275, f), lerp(0.036, 0.0315, f), 0, 0.001],
      [2, lerp(0.032, 0.0285, f), lerp(0.038, 0.033, f), 0, 0],
    ]
    const r = spline(keys, t)
    return { across: r[0] * g, deep: r[1] * g, x: r[2] * g, z: r[3] * g }
  }

  /** A point on the right leg (mirrored for the left). `a` runs around it, starting inside, then front, outside, back. */
  leg(side: Side, t: number, a: number, offset = 0, out = new Vector3()): Vector3 {
    const h = this.joints[B.rightUpperLeg]
    const n = this.joints[B.rightLowerLeg]
    const f = this.joints[B.rightFoot]
    if (t <= 1) out.lerpVectors(h, n, t)
    else out.lerpVectors(n, f, t - 1)
    const r = this.legShape(t)
    out.x += r.x - Math.cos(a) * (r.across + offset)
    out.z += r.z - Math.sin(a) * (r.deep + offset)
    out.x *= sideSign(side)
    return out
  }

  legSkin(side: Side, t: number): Skin {
    const knee = smoothstep(0.87, 1.13, t)
    const ankle = smoothstep(1.9, 2.04, t)
    const hip = smoothstep(0.2, -0.14, t) * 0.5
    return [
      [B.hips, hip],
      [bone(side, 'UpperLeg'), (1 - knee) * (1 - hip)],
      [bone(side, 'LowerLeg'), knee * (1 - ankle)],
      [bone(side, 'Foot'), ankle],
    ]
  }

  /** Neck radius at `t`, 0 at its base and 1 under the jaw. */
  neckRadius(t: number) {
    const f = this.figure
    return (
      this.girth * lerp(lerp(0.056, 0.0445, f) + this.muscle * 0.006, lerp(0.05, 0.039, f) + this.muscle * 0.003, smoothstep(0, 0.6, t))
    )
  }
}

/** Smooth curve through rows of [t, ...values], without overshoot past the ends. */
export function spline(keys: readonly (readonly number[])[], t: number): number[] {
  const last = keys.length - 1
  if (t <= keys[0][0]) return keys[0].slice(1)
  if (t >= keys[last][0]) return keys[last].slice(1)
  let i = 0
  while (keys[i + 1][0] < t) i++
  const [k0, k1, k2, k3] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(last, i + 2)]]
  const h = k2[0] - k1[0]
  const u = clamp((t - k1[0]) / h, 0, 1)
  const u2 = u * u
  const u3 = u2 * u
  return k1.slice(1).map((p1, c) => {
    const p2 = k2[c + 1]
    // Tangents scaled to the actual key spacing, so uneven keys don't bulge.
    const m1 = i > 0 ? ((p2 - k0[c + 1]) / (k2[0] - k0[0])) * h : p2 - p1
    const m2 = i < last - 1 ? ((k3[c + 1] - p1) / (k3[0] - k1[0])) * h : p2 - p1
    return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2
  })
}
