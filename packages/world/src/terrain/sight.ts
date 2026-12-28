import { type Camera, Frustum, Matrix4, Vector3 } from 'three'
import type { LandNode } from './quadtree.ts'

/** Twice the planet's radius, stretched because air bends light along the curve. */
const BEND = 2 * 6_371_000 * 1.17

/** Tells which tiles are in the picture: inside the camera's view, and not hidden by the curve of the planet. */
export class Sight {
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  /** The frustum's planes, as x, y, z, and offset. Asking about hundreds of tiles leaves no garbage this way. */
  private readonly planes = new Float64Array(24)
  private readonly eye = new Vector3()
  private readonly origin = new Vector3()
  private mirror = 0

  /**
   * `eye` is where the camera is in the world. The camera's own matrices are
   * relative to `origin`. `mirror` is the height of water that reflects.
   */
  aim(camera: Camera, eye: Vector3, origin: Vector3, mirror = 0) {
    this.eye.copy(eye)
    this.origin.copy(origin)
    this.mirror = mirror
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
    this.frustum.planes.forEach((p, i) => {
      p.normal.toArray(this.planes, i * 4)
      this.planes[i * 4 + 3] = p.constant
    })
  }

  /** With `mirrored`, asks about the tile's reflection in the water. */
  sees(n: LandNode, mirrored = false): boolean {
    const { eye, origin: o, planes } = this
    // The planet curves away, so far tiles sit lower than their data says.
    const dx = Math.max(Math.abs(n.x + n.size / 2 - eye.x) - n.size / 2, 0)
    const dz = Math.max(Math.abs(n.z + n.size / 2 - eye.z) - n.size / 2, 0)
    const near = Math.sqrt(dx * dx + dz * dz)
    const distant = near + n.size * 1.42
    // Below the horizon of an observer at this height, looking over the sea.
    const horizon = Math.sqrt(BEND * Math.max(2, eye.y))
    if (near > horizon && n.maxY + 20 < ((near - horizon) * (near - horizon)) / BEND) return false
    let low = n.minY - (distant * distant) / BEND - o.y - 2
    let high = n.maxY - (near * near) / BEND - o.y + 25
    if (mirrored) {
      const sum = 2 * (this.mirror - o.y)
      const top = sum - low
      low = sum - high
      high = top
    }
    const x = n.x - o.x
    const z = n.z - o.z
    // Out of the picture if even the corner that is farthest along a plane is behind it.
    for (let i = 0; i < 24; i += 4) {
      const a = planes[i]
      const b = planes[i + 1]
      const c = planes[i + 2]
      if (a * (a > 0 ? x + n.size : x) + b * (b > 0 ? high : low) + c * (c > 0 ? z + n.size : z) + planes[i + 3] < 0) return false
    }
    return true
  }
}
