import { clamp, smoothstep, tune } from '@gf/core'
import type { Quaternion, Vector3 } from 'three'
import type { Loudness } from '../synth/types.ts'

/**
 * How sounds behave in space. Plain math with no audio nodes, so it can be
 * tested and reused. Positions are absolute world coordinates in double
 * precision. Everything is worked out relative to the listener each frame, so
 * moving the render origin changes nothing.
 */

export interface Carry {
  /** Meters within which it plays at full level. */
  near: number
  /** Meters at which it is gone. */
  far: number
  /** How fast it fades: 1 halves the level with each doubling of distance. */
  falloff: number
}

/** How far each class of sound carries. */
export const carry: Record<Loudness, Carry> = {
  whisper: tune('audio.carry.whisper', { near: 1.5, far: 18, falloff: 1.1 }),
  soft: tune('audio.carry.soft', { near: 2.5, far: 40, falloff: 1.05 }),
  normal: tune('audio.carry.normal', { near: 5, far: 95, falloff: 1 }),
  loud: tune('audio.carry.loud', { near: 12, far: 320, falloff: 0.95 }),
  huge: tune('audio.carry.huge', { near: 45, far: 5000, falloff: 0.8 }),
  ui: { near: 1e9, far: 2e9, falloff: 0 },
}

export const space = tune('audio.space', {
  /** Where the ears are: 0 at the camera, 1 at the player. */
  playerBias: 0.4,
  /** Decibels lost behind a wall, and how low the muffled sound is cut, in Hz. */
  wallLoss: 9,
  wallCutoff: 700,
  /** Sounds behind you are slightly duller. */
  behind: 0.55,
  /** Strength of pitch change from motion. 1 is real. */
  doppler: 0.6,
  /** Loud sounds farther than this arrive late, at the speed of sound. In meters. */
  lateBeyond: 60,
})

export const SPEED_OF_SOUND = 343

/** Loudness multiplier at a distance. */
export function distanceGain(c: Carry, meters: number): number {
  if (meters <= c.near) return 1
  if (meters >= c.far) return 0
  return (c.near / meters) ** c.falloff * (1 - smoothstep(c.far * 0.6, c.far, meters))
}

/** Air soaks up high frequencies. Returns the highest frequency that survives the trip, in Hz. */
export const airCutoff = (meters: number) => 20000 / (1 + meters / 75) ** 0.87

export interface Placement {
  gain: number
  /** Low-pass frequency in Hz. */
  cutoff: number
  /** Direction for the panner, in the listener's own frame: +X right, +Y up, -Z ahead. */
  x: number
  y: number
  z: number
  distance: number
  /** Share sent to the room's echo. Distant sounds are mostly echo. */
  wet: number
}

/** The listener: where it hears from, and which way it faces. */
export interface Ears {
  position: Vector3
  quaternion: Quaternion
  /** Distances are measured from here, between the camera and the player. */
  center: Vector3
}

export const placement = (): Placement => ({ gain: 0, cutoff: 20000, x: 0, y: 0, z: -1, distance: 0, wet: 0 })

/** Work out how a sound at `at` reaches the listener. `blocked` is 0 in the open and 1 behind a wall. */
export function place(ears: Ears, at: Vector3, c: Carry, blocked: number, out: Placement): Placement {
  // Rotate the offset into the listener's frame with the inverse quaternion.
  const dx = at.x - ears.position.x
  const dy = at.y - ears.position.y
  const dz = at.z - ears.position.z
  const q = ears.quaternion
  const { x: qx, y: qy, z: qz, w } = q
  const tx = 2 * (qz * dy - qy * dz)
  const ty = 2 * (qx * dz - qz * dx)
  const tz = 2 * (qy * dx - qx * dy)
  const x = dx + w * tx + (qz * ty - qy * tz)
  const y = dy + w * ty + (qx * tz - qz * tx)
  const z = dz + w * tz + (qy * tx - qx * ty)
  const r = Math.hypot(x, y, z)
  const d = Math.hypot(at.x - ears.center.x, at.y - ears.center.y, at.z - ears.center.z)

  // Something in your lap has no direction. Blend toward straight ahead up close.
  const sure = smoothstep(0.3, 3, r)
  const k = r > 1e-6 ? sure / r : 0
  out.x = x * k
  out.y = y * k
  out.z = z * k - (1 - sure)

  const rear = clamp(out.z, 0, 1)
  const wall = 10 ** ((-space.wallLoss * blocked) / 20)
  out.distance = d
  out.gain = distanceGain(c, d) * wall * (1 - 0.12 * rear)
  out.cutoff = Math.max(180, airCutoff(d) * (space.wallCutoff / 20000) ** blocked * space.behind ** rear)
  out.wet = clamp(0.25 + 0.75 * (d / (d + c.near * 2.5)) + 0.25 * blocked, 0, 1)
  return out
}

/** Pitch multiplier for a source whose distance changes by `speed` m/s. Positive is moving away. */
export const dopplerPitch = (speed: number) => clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND + speed * space.doppler), 0.6, 1.6)

/** Seconds before a distant sound arrives. */
export const travelTime = (l: Loudness, meters: number) =>
  (l === 'huge' || l === 'loud') && meters > space.lateBeyond ? Math.min(14, meters / SPEED_OF_SOUND) : 0
