import { clamp, DEG, type EaseName, ease } from '@gf/core'
import { Vector3 } from 'three'
import type { HitSpec } from './types.ts'

/**
 * The shape of an attack, as geometry. Hit detection, weapon trails, and
 * animation are all made from the same description, so what the player sees is
 * what connects.
 *
 * Angles are in degrees, measured from straight ahead. Distances are in meters
 * from the middle of the attacker's body.
 */
interface VolumeBase {
  /** Which part of the active window this covers, in frames from its start. Default: all of it. */
  frames?: [from: number, to: number]
  /** Overrides for this part of the move, so one move can hit twice in different ways. */
  hit?: Partial<HitSpec>
  /** Height of the shoulder or hand the swing turns around, above the feet. */
  height: number
  /** Moves the pivot ahead of the body. */
  forward: number
  /** What does the hitting, for trails and animation. */
  hand: Limb
  /** Multiplies damage in the outer third of the reach. Above 1, keeping your distance pays. */
  tip?: number
}

export type Limb = 'right' | 'left' | 'both' | 'right-foot' | 'left-foot'

/** A blade sweeping through an arc. */
export interface ArcVolume extends VolumeBase {
  kind: 'arc'
  /**
   * Tilt of the swing's plane. At 0 the cut is level and positive angles are to
   * the attacker's left. At 90 it is an overhead chop and positive angles are up.
   */
  tilt: number
  from: number
  to: number
  /** Distance to the tip of the blade. */
  reach: number
  /** Where the blade starts. Things closer than this are still hit unless it is above their radius. */
  inner: number
  /** Half the thickness of the volume. */
  thickness: number
  ease: EaseName
}

/** A point driven straight out: a spear, a fist, a kick. */
export interface ThrustVolume extends VolumeBase {
  kind: 'thrust'
  /** Aim to the side and up, in degrees. */
  side: number
  pitch: number
  reach: number
  thickness: number
  ease: EaseName
}

/** Everything within a circle at once: slams, stomps, and shockwaves. */
export interface BurstVolume extends VolumeBase {
  kind: 'burst'
  radius: number
  /** 1 fades damage to nothing at the rim, 0 hits everyone equally. */
  falloff: number
  /** Force on the surroundings, in m/s. See `Impact.power`. */
  power: number
}

/** Something that leaves the attacker's hands. */
export interface ShotVolume extends VolumeBase {
  kind: 'shot'
  projectile: string
  count: number
  /** Degrees between the outermost shots. */
  spread: number
  pitch: number
  /** Multiplies the projectile's speed. */
  speed: number
}

export type Volume = ArcVolume | ThrustVolume | BurstVolume | ShotVolume

const base = { height: 1.15, forward: 0, hand: 'right' } as const

/** A cut. Its ends are pulled in where they would dig into the ground, so a chop stops exactly at the floor. */
export function arc(o: Partial<Omit<ArcVolume, 'kind'>> = {}): ArcVolume {
  const v: ArcVolume = {
    kind: 'arc',
    ...base,
    tilt: 0,
    from: -85,
    to: 85,
    reach: 2.2,
    inner: 0.2,
    thickness: 0.16,
    ease: 'sineInOut',
    ...o,
  }
  v.from = aboveGround(v, v.from)
  v.to = aboveGround(v, v.to)
  return v
}

function aboveGround(v: ArcVolume, angle: number): number {
  const slope = Math.sin(v.tilt * DEG) * v.reach
  const limit = v.height - 0.04
  if (-Math.sin(angle * DEG) * slope <= limit) return angle
  // The nearest angle, on the side it was swinging through, where the tip just touches.
  const touch = (Math.asin(limit / Math.abs(slope)) / DEG) * Math.sign(angle)
  return Math.abs(angle) > 90 ? 180 * Math.sign(angle) - touch : touch
}

export const thrust = (o: Partial<Omit<ThrustVolume, 'kind'>> = {}): ThrustVolume => ({
  kind: 'thrust',
  ...base,
  side: 0,
  pitch: 0,
  reach: 2.4,
  thickness: 0.18,
  ease: 'quadOut',
  ...o,
})

export const burst = (o: Partial<Omit<BurstVolume, 'kind'>> = {}): BurstVolume => ({
  kind: 'burst',
  ...base,
  height: 0.1,
  hand: 'both',
  radius: 2.5,
  falloff: 0.5,
  power: 6,
  ...o,
})

export const shot = (projectile: string, o: Partial<Omit<ShotVolume, 'kind' | 'projectile'>> = {}): ShotVolume => ({
  kind: 'shot',
  ...base,
  height: 1.4,
  forward: 0.5,
  projectile,
  count: 1,
  spread: 0,
  pitch: 0,
  speed: 1,
  ...o,
})

/** The classic cuts, named by where the blade travels as the attacker sees it. */
export const cuts = {
  acrossLeft: { tilt: 0, from: -95, to: 85 },
  acrossRight: { tilt: 0, from: 95, to: -85 },
  downLeft: { tilt: -38, from: -120, to: 80 },
  downRight: { tilt: 38, from: 120, to: -80 },
  upLeft: { tilt: 38, from: -80, to: 110 },
  upRight: { tilt: -38, from: 80, to: -110 },
  overhead: { tilt: 90, from: 130, to: -60 },
  rising: { tilt: 90, from: -60, to: 110 },
  spinLeft: { tilt: 0, from: -170, to: 190 },
  spinRight: { tilt: 0, from: 170, to: -190 },
} as const satisfies Record<string, Partial<ArcVolume>>

/** A weapon at one moment, as a line from its base to its tip. */
export interface Blade {
  base: Vector3
  tip: Vector3
}

const fwd = new Vector3()
const side = new Vector3()
const dir = new Vector3()

function basis(yaw: number) {
  fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw))
  side.set(-Math.cos(yaw), 0, Math.sin(yaw))
}

/**
 * Where the weapon is at `u` (0..1) through the swing, for an attacker standing
 * at `at` and facing `yaw`. Trails and hand IK should use this too.
 */
export function bladeAt(v: ArcVolume | ThrustVolume, u: number, at: Vector3, yaw: number, out: Blade): Blade {
  basis(yaw)
  const k = ease(v.ease, u)
  let inner: number
  let outer: number
  if (v.kind === 'arc') {
    const a = (v.from + (v.to - v.from) * k) * DEG
    const t = v.tilt * DEG
    const s = Math.sin(a)
    dir
      .copy(fwd)
      .multiplyScalar(Math.cos(a))
      .addScaledVector(side, Math.cos(t) * s)
    dir.y += Math.sin(t) * s
    inner = v.inner
    outer = v.reach
  } else {
    const a = v.side * DEG
    const p = v.pitch * DEG
    dir
      .copy(fwd)
      .multiplyScalar(Math.cos(a) * Math.cos(p))
      .addScaledVector(side, Math.sin(a) * Math.cos(p))
    dir.y += Math.sin(p)
    inner = 0.1
    outer = 0.1 + (v.reach - 0.1) * k
  }
  out.base.set(at.x, at.y + v.height, at.z).addScaledVector(fwd, v.forward)
  out.tip.copy(out.base).addScaledVector(dir, outer)
  out.base.addScaledVector(dir, inner)
  return out
}

/** A body as hit detection sees it: an upright capsule standing on `at`. */
export interface HitBody {
  at: Vector3
  radius: number
  height: number
}

/** Where an attacker stood at one end of a step. */
export interface Stance {
  at: Vector3
  yaw: number
}

export interface Contact {
  /** On the surface of the body that was hit. */
  at: Vector3
  /** Which way the weapon was moving there. */
  travel: Vector3
  /** How far through the swing, 0..1. */
  u: number
  /** How far along the weapon, from 0 at the hand to 1 at the tip. */
  along: number
}

/** No gap between two tested blade positions is wider than this, so nothing slips through. */
const MAX_GAP = 0.16

const a: Blade = { base: new Vector3(), tip: new Vector3() }
const b: Blade = { base: new Vector3(), tip: new Vector3() }
const stand = new Vector3()

/**
 * Sweep a swing from `u0` to `u1` while the attacker moves from one stance to
 * another, and report the first contact with a body. The step is divided until
 * the tip moves only a few centimeters at a time, so the answer doesn't depend
 * on how fast the swing is or how long the step was.
 */
export function sweep(v: ArcVolume | ThrustVolume, u0: number, u1: number, from: Stance, to: Stance, body: HitBody): Contact | null {
  // Skip bodies nowhere near the swing before doing the fine work.
  const near = v.reach + Math.abs(v.forward) + v.thickness + body.radius
  const travel = Math.hypot(to.at.x - from.at.x, to.at.z - from.at.z)
  if (Math.hypot(body.at.x - to.at.x, body.at.z - to.at.z) > near + travel) return null

  const turn = Math.abs(yawGap(from.yaw, to.yaw))
  const swing = v.kind === 'arc' ? Math.abs(v.to - v.from) * DEG * Math.abs(ease(v.ease, u1) - ease(v.ease, u0)) : 0
  const poke = v.kind === 'thrust' ? v.reach * Math.abs(ease(v.ease, u1) - ease(v.ease, u0)) : 0
  const gap = (swing + turn) * v.reach + travel + Math.abs(to.at.y - from.at.y) + poke
  const steps = clamp(Math.ceil(gap / MAX_GAP), 1, 256)

  const limit = v.thickness + body.radius
  for (let i = 0; i <= steps; i++) {
    const k = i / steps
    pose(v, u0 + (u1 - u0) * k, from, to, k, a)
    const hit = capsuleGap(a, body, limit)
    if (!hit) continue
    // The blade's motion at the contact, from two positions close together.
    const e = 0.02
    const u = u0 + (u1 - u0) * k
    pose(v, clamp(u + e, 0, 1), from, to, k, b)
    const travelDir = new Vector3().lerpVectors(b.base, b.tip, hit.s).sub(tmp.lerpVectors(a.base, a.tip, hit.s))
    if (travelDir.lengthSq() < 1e-8) travelDir.subVectors(a.tip, a.base)
    // A thrust is measured against its full reach, not how far out it is so far.
    const along = Math.hypot(hit.at.x - a.base.x, hit.at.y - a.base.y, hit.at.z - a.base.z) / Math.max(0.1, v.reach - 0.1)
    return { at: hit.at, travel: travelDir.normalize(), u, along: Math.min(1, along) }
  }
  return null
}

function pose(v: ArcVolume | ThrustVolume, u: number, from: Stance, to: Stance, k: number, out: Blade) {
  stand.lerpVectors(from.at, to.at, k)
  return bladeAt(v, u, stand, from.yaw + yawGap(from.yaw, to.yaw) * k, out)
}

const yawGap = (x: number, y: number) => {
  let d = (y - x) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

const tmp = new Vector3()
const lo = new Vector3()
const hi = new Vector3()
const onBlade = new Vector3()
const onAxis = new Vector3()
const d1 = new Vector3()
const d2 = new Vector3()
const r = new Vector3()

/** Closest approach between a blade and a body's upright capsule. Null when farther than `limit`. */
function capsuleGap(blade: Blade, body: HitBody, limit: number): { at: Vector3; s: number } | null {
  const rad = Math.min(body.radius, body.height / 2)
  lo.set(body.at.x, body.at.y + rad, body.at.z)
  hi.set(body.at.x, body.at.y + body.height - rad, body.at.z)
  d1.subVectors(blade.tip, blade.base)
  d2.subVectors(hi, lo)
  r.subVectors(blade.base, lo)
  const aa = d1.lengthSq()
  const ee = d2.lengthSq()
  const f = d2.dot(r)
  let s = 0
  let t = 0
  if (aa > 1e-12) {
    const c = d1.dot(r)
    if (ee > 1e-12) {
      const bb = d1.dot(d2)
      const den = aa * ee - bb * bb
      s = den > 1e-12 ? clamp((bb * f - c * ee) / den, 0, 1) : 0
      t = (bb * s + f) / ee
      if (t < 0) {
        t = 0
        s = clamp(-c / aa, 0, 1)
      } else if (t > 1) {
        t = 1
        s = clamp((bb - c) / aa, 0, 1)
      }
    } else s = clamp(-c / aa, 0, 1)
  } else if (ee > 1e-12) t = clamp(f / ee, 0, 1)
  onBlade.copy(blade.base).addScaledVector(d1, s)
  onAxis.copy(lo).addScaledVector(d2, t)
  const gap = onBlade.distanceTo(onAxis)
  if (gap > limit) return null
  // On the body's surface, toward the blade.
  const at = new Vector3().subVectors(onBlade, onAxis)
  at.multiplyScalar(gap > 1e-4 ? Math.min(1, body.radius / gap) : 0).add(onAxis)
  return { at, s }
}

/** Does a flat circle on the ground reach a body? Returns the gap from its center to the body's edge, or null. */
export function burstGap(at: Vector3, radius: number, tall: number, body: HitBody): number | null {
  if (body.at.y > at.y + tall || body.at.y + body.height < at.y - 0.6) return null
  const gap = Math.max(0, Math.hypot(body.at.x - at.x, body.at.z - at.z) - body.radius)
  return gap <= radius ? gap : null
}
