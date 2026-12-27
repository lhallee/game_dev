import { defineComponent, type Entity, Transform, type World } from '@gf/core'
import { Vector3 } from 'three'

/**
 * A box in the world that changes the camera while the player is inside it:
 * pull back on a bridge, drop low in a tomb, look out over a vista. Leave a
 * value null to keep the camera's own.
 */
export interface CameraZoneData {
  half: Vector3
  /** The highest wins where zones overlap. */
  priority: number
  /** How long the change takes. */
  seconds: number
  /** Multiplies the usual distance. */
  distance: number
  /** Degrees added to the field of view. */
  fov: number
  /** Meters added to the height looked from. */
  height: number
  /** 1 keeps the shoulder view, 0 centers the character. */
  shoulder: number
  /** Degrees the camera drifts toward while the player isn't turning it. */
  pitch: number | null
  yaw: number | null
  /** A fixed viewpoint in world coordinates, looking at the player. Security-camera and side-view rooms. */
  from: Vector3 | null
}

export const CameraZone = defineComponent<CameraZoneData>('CameraZone', () => ({
  half: new Vector3(5, 5, 5),
  priority: 0,
  seconds: 1.2,
  distance: 1,
  fov: 0,
  height: 0,
  shoulder: 1,
  pitch: null,
  yaw: null,
  from: null,
}))

const local = new Vector3()

/** The zone that applies at a point, if any. */
export function zoneAt(world: World, p: Vector3): { entity: Entity; zone: CameraZoneData } | null {
  let best: { entity: Entity; zone: CameraZoneData } | null = null
  world.each([CameraZone, Transform], (entity, zone, t) => {
    if (best && best.zone.priority >= zone.priority) return
    local.copy(p).sub(t.position)
    if (Math.abs(local.y) > zone.half.y + Math.max(zone.half.x, zone.half.z)) return
    local.applyQuaternion(t.quaternion.clone().invert())
    if (Math.abs(local.x) <= zone.half.x && Math.abs(local.y) <= zone.half.y && Math.abs(local.z) <= zone.half.z) best = { entity, zone }
  })
  return best
}
