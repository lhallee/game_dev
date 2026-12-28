import { Quaternion, Vector3 } from 'three'
import { defineComponent } from './ecs.ts'

/**
 * Where an entity is. Units are meters and radians; +Y is up.
 *
 * Positions are absolute world coordinates in double precision, so they stay
 * exact anywhere on Earth. Never copy one into a GPU buffer or a 32-bit array:
 * subtract an anchor first. See docs/ARCHITECTURE.md, "Coordinates".
 */
export interface TransformData {
  /** Simulation position. Change it in fixed-step systems. */
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** Where to draw this frame: smoothed between fixed steps. Read-only for game code. */
  viewPosition: Vector3
  viewQuaternion: Quaternion
  /** Goes up whenever it's moved or turned at once. Cloth and anything else that trails behind can tell a cut from a very fast move. */
  cuts: number
  /** @internal State at the start of the current fixed step. */
  prevPosition: Vector3
  /** @internal */
  prevQuaternion: Quaternion
}

export const Transform = defineComponent<TransformData>('Transform', () => ({
  position: new Vector3(),
  quaternion: new Quaternion(),
  scale: new Vector3(1, 1, 1),
  viewPosition: new Vector3(),
  viewQuaternion: new Quaternion(),
  cuts: 0,
  prevPosition: new Vector3(NaN, 0, 0),
  prevQuaternion: new Quaternion(),
}))

/** Create a Transform at a position, facing `yaw` (0 faces -Z, positive turns left). */
export function at(x: number, y: number, z: number, yaw = 0) {
  const t = Transform()
  t.value.quaternion.setFromAxisAngle(UP, yaw)
  teleport(t.value, x, y, z)
  return t
}

const UP = new Vector3(0, 1, 0)

/** Move without smoothing. Use for spawning, respawning, and fast travel. */
export function teleport(t: TransformData, x: number, y: number, z: number) {
  const { position: p } = t
  // Held in place step after step is not a cut. Over a centimeter or two degrees is.
  if ((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 > 1e-4 || Math.abs(t.quaternion.dot(t.prevQuaternion)) < 0.9998) t.cuts++
  t.position.set(x, y, z)
  t.prevPosition.copy(t.position)
  t.viewPosition.copy(t.position)
  t.prevQuaternion.copy(t.quaternion)
  t.viewQuaternion.copy(t.quaternion)
}

/** Heading of a direction vector: 0 faces -Z, positive turns left (counterclockwise from above). */
export const yawOf = (x: number, z: number) => Math.atan2(-x, -z)
/** The horizontal unit vector for a heading. */
export const yawToDir = (yaw: number, out = new Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw))
