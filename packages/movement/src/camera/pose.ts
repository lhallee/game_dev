import { hypot, lerp, saturate } from '@gf/core'
import { Quaternion, Vector3 } from 'three'

/** Where a camera is, which way it points, and how wide it sees. */
export interface Pose {
  /** World coordinates. */
  position: Vector3
  quaternion: Quaternion
  /** Vertical field of view in degrees. */
  fov: number
}

export const pose = (fov = 55): Pose => ({ position: new Vector3(), quaternion: new Quaternion(), fov })

export function copyPose(from: Pose, to: Pose): Pose {
  to.position.copy(from.position)
  to.quaternion.copy(from.quaternion)
  to.fov = from.fov
  return to
}

/** Move `to` toward `b` by `t`, starting from `a`. */
export function mixPose(a: Pose, b: Pose, t: number, to: Pose): Pose {
  to.position.lerpVectors(a.position, b.position, t)
  to.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t)
  to.fov = lerp(a.fov, b.fov, t)
  return to
}

/** Point a quaternion along yaw, pitch, and roll in radians. Yaw 0 looks along -Z, and positive pitch looks up. */
export function aim(yaw: number, pitch: number, roll: number, out: Quaternion): Quaternion {
  const cy = Math.cos(yaw / 2)
  const sy = Math.sin(yaw / 2)
  const cp = Math.cos(pitch / 2)
  const sp = Math.sin(pitch / 2)
  const cr = Math.cos(roll / 2)
  const sr = Math.sin(roll / 2)
  // yaw * pitch * roll, about Y, X, and Z.
  const x = cy * sp
  const y = sy * cp
  const z = -sy * sp
  const w = cy * cp
  return out.set(x * cr + y * sr, y * cr - x * sr, z * cr + w * sr, w * cr - z * sr)
}

/** The direction for a yaw and pitch. */
export const direction = (yaw: number, pitch: number, out: Vector3) =>
  out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** Look from one point to another, with an optional roll in radians. */
export function lookFrom(from: Vector3, to: Vector3, roll: number, out: Quaternion): Quaternion {
  const x = to.x - from.x
  const y = to.y - from.y
  const z = to.z - from.z
  const level = hypot(x, z)
  if (level < 1e-6 && Math.abs(y) < 1e-6) return out
  return aim(Math.atan2(-x, -z), Math.atan2(y, level), roll, out)
}

/** Slow at both ends. Camera moves that start or stop abruptly feel mechanical. */
export const easeInOut = (t: number) => {
  const x = saturate(t)
  return x * x * x * (x * (6 * x - 15) + 10)
}

/**
 * Turn the field of view players know from settings menus, which is horizontal
 * on a 4:3 screen, into the vertical angle renderers use. 70 is a natural
 * third-person view and 90 to 110 is wide.
 */
export const verticalFov = (degrees: number) => (2 * Math.atan(Math.tan((degrees * Math.PI) / 360) * 0.75) * 180) / Math.PI
