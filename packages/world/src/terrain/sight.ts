import { hypot } from '@gf/core'
import { Box3, type Camera, Frustum, Matrix4, Vector3 } from 'three'
import type { LandNode } from './quadtree.ts'

/** Twice the planet's radius, stretched because air bends light along the curve. */
const BEND = 2 * 6_371_000 * 1.17

/** Tells which tiles are in the picture: inside the camera's view, and not hidden by the curve of the planet. */
export class Sight {
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly box = new Box3()
  private readonly eye = new Vector3()
  private readonly origin = new Vector3()

  /** `eye` is where the camera is in the world. The camera's own matrices are relative to `origin`. */
  aim(camera: Camera, eye: Vector3, origin: Vector3) {
    this.eye.copy(eye)
    this.origin.copy(origin)
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
  }

  /** With `mirror`, asks about the tile's reflection in water of that height. */
  sees(n: LandNode, mirror?: number): boolean {
    const { eye, origin: o, box } = this
    // The planet curves away, so far tiles sit lower than their data says.
    const dx = Math.max(Math.abs(n.x + n.size / 2 - eye.x) - n.size / 2, 0)
    const dz = Math.max(Math.abs(n.z + n.size / 2 - eye.z) - n.size / 2, 0)
    const near = hypot(dx, dz)
    const distant = near + n.size * 1.42
    // Below the horizon of an observer at this height, looking over the sea.
    const horizon = Math.sqrt(BEND * Math.max(2, eye.y))
    if (near > horizon && n.maxY + 20 < (near - horizon) ** 2 / BEND) return false
    box.min.set(n.x - o.x, n.minY - distant ** 2 / BEND - o.y - 2, n.z - o.z)
    box.max.set(n.x + n.size - o.x, n.maxY - near ** 2 / BEND - o.y + 25, n.z + n.size - o.z)
    if (mirror !== undefined) {
      const [low, high] = [box.min.y, box.max.y]
      box.min.y = 2 * (mirror - o.y) - high
      box.max.y = 2 * (mirror - o.y) - low
    }
    return this.frustum.intersectsBox(box)
  }
}
