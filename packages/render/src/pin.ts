import { Matrix4, type Mesh, type Quaternion, Vector3 } from 'three'

/** A spot on a body that moves with it, such as where an arrow went in. */
export interface Pin {
  /** Where the spot is now, and which way whatever went in there points. World coordinates. */
  follow(at: Vector3, direction: Vector3): void
}

/** A skinned body as the pin sees it. */
export interface Skinned {
  meshes: readonly Mesh[]
  /** How many bones it has. Whatever follows a higher number is loose, such as a cape, and stops nothing. */
  bones: number
  /** What carries a vertex of a bone from the mesh as it was made to where it is now, in the body's own space. */
  matrix(bone: number, out: Matrix4): Matrix4
  /** Where that space is in the world. */
  frame: { position: Vector3; quaternion: Quaternion; scale: Vector3 }
}

/** How close to the skin something has to pass to go in right there, in meters. */
const NEAR = 0.05
/** Points of each mesh to look at. Plenty to find the skin to within a few centimeters. */
const ENOUGH = 6000

/**
 * Find where something flying along `direction` through `from` enters a body in
 * the pose it has now. It goes by the drawn shape, so it's right for someone
 * leaning, crouching, or holding an arm in the way. What would just miss goes
 * in at the nearest place.
 */
export function pinOn(body: Skinned, from: Vector3, direction: Vector3): Pin {
  const { bones, frame } = body
  const now = new Matrix4()
  const m = new Float32Array(bones * 16)
  for (let b = 0; b < bones; b++) body.matrix(b, now).toArray(m, b * 16)
  const toBody = new Matrix4().compose(frame.position, frame.quaternion, frame.scale).invert()
  const o = from.clone().applyMatrix4(toBody)
  const d = direction.clone().transformDirection(toBody)
  const spot = new Vector3()
  let bone = 0
  let first = Number.POSITIVE_INFINITY
  let nearest = Number.POSITIVE_INFINITY
  for (const mesh of body.meshes) {
    const { position, skinIndex } = mesh.geometry.attributes
    const [p, s] = [position.array, skinIndex.array]
    const step = Math.max(1, Math.floor(position.count / ENOUGH))
    for (let i = 0; i < position.count; i += step) {
      // The first bone has the most say.
      const b = s[i * 4]
      if (b >= bones) continue
      const k = b * 16
      const [px, py, pz] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]
      const x = m[k] * px + m[k + 4] * py + m[k + 8] * pz + m[k + 12]
      const y = m[k + 1] * px + m[k + 5] * py + m[k + 9] * pz + m[k + 13]
      const z = m[k + 2] * px + m[k + 6] * py + m[k + 10] * pz + m[k + 14]
      const along = (x - o.x) * d.x + (y - o.y) * d.y + (z - o.z) * d.z
      const off = (x - o.x - d.x * along) ** 2 + (y - o.y - d.y * along) ** 2 + (z - o.z - d.z * along) ** 2
      if (off < NEAR * NEAR) {
        if (along >= first) continue
        first = along
        spot.copy(o).addScaledVector(d, along)
        bone = b
      } else if (first === Number.POSITIVE_INFINITY && off < nearest) {
        nearest = off
        spot.set(x, y, z)
        bone = b
      }
    }
  }
  const toBone = new Matrix4().fromArray(m, bone * 16).invert()
  spot.applyMatrix4(toBone)
  d.transformDirection(toBone)
  return {
    follow(at, way) {
      body.matrix(bone, now)
      at.copy(spot).applyMatrix4(now).multiply(frame.scale).applyQuaternion(frame.quaternion).add(frame.position)
      way.copy(d).transformDirection(now).applyQuaternion(frame.quaternion)
    },
  }
}
