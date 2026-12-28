import type { Collider } from '@gf/procgen'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { sectionOf, sketchProp } from './sketch.ts'
import type { Lot, TownProp } from './types.ts'

/** Where a prop stands once the ground under it is known. */
export interface Pose {
  position: Vector3
  /** How it's turned, without the slant of a fence. */
  quaternion: Quaternion
  matrix: Matrix4
  /** How much a section was stretched along its own X axis. */
  stretch: number
}

const UP = new Vector3(0, 1, 0)
const [q, v, w] = [new Quaternion(), new Vector3(), new Vector3()]

/**
 * Stand a prop on the ground: fences follow the slope with their posts
 * upright, low things such as carts and boats lie along it, and tall ones
 * stand straight. Null while the ground there isn't loaded.
 */
export function poseOf(p: TownProp, heightAt: (x: number, z: number) => number): Pose | null {
  const [sin, cos] = [Math.sin(p.yaw), Math.cos(p.yaw)]
  const quaternion = new Quaternion().setFromAxisAngle(UP, p.yaw)
  if (p.y !== undefined) {
    const position = new Vector3(p.x, p.y, p.z)
    return { position, quaternion, matrix: new Matrix4().compose(position, quaternion, w.set(1, 1, 1)), stretch: 1 }
  }
  if (p.length) {
    const half = p.length / 2
    const [a, b] = [heightAt(p.x - cos * half, p.z + sin * half), heightAt(p.x + cos * half, p.z - sin * half)]
    const position = new Vector3(p.x, (a + b) / 2, p.z)
    if (Number.isNaN(position.y)) return null
    const slope = (b - a) / p.length
    const stretch = p.length / sectionOf(p.prop)
    const matrix = new Matrix4().set(cos * stretch, 0, sin, p.x, slope * stretch, 1, 0, position.y, -sin * stretch, 0, cos, p.z, 0, 0, 0, 1)
    return { position, quaternion: quaternion.multiply(q.setFromAxisAngle(v.set(0, 0, 1), Math.atan(slope))), matrix, stretch }
  }
  const { box, height } = sketchProp(p)
  const [hw, hd] = [(box[2] - box[0]) / 2, (box[3] - box[1]) / 2]
  const at = (lx: number, lz: number) => heightAt(p.x + lx * cos + lz * sin, p.z - lx * sin + lz * cos)
  const [left, right, front, back, middle] = [at(-hw, 0), at(hw, 0), at(0, -hd), at(0, hd), at(0, 0)]
  const position = new Vector3(p.x, middle, p.z)
  if (Number.isNaN(left + right + front + back + middle)) return null
  if (height < Math.max(hw, hd) * 2.8) {
    // Its own axes, laid on the slope.
    v.set(-(right - left) / (2 * Math.max(hw, 0.1)), 1, -(back - front) / (2 * Math.max(hd, 0.1))).normalize()
    quaternion.multiply(q.setFromUnitVectors(UP, v))
    position.y = (left + right + front + back) / 4
  } else position.y = Math.max(middle - 0.3, Math.min(left, right, front, back))
  return { position, quaternion, matrix: new Matrix4().compose(position, quaternion, w.set(1, 1, 1)), stretch: 1 }
}

/** Where a building stands. */
export const lotMatrix = (l: Lot, out = new Matrix4()) => out.compose(v.set(l.x, l.y, l.z), q.setFromAxisAngle(UP, l.yaw), w.set(1, 1, 1))

/** From a model's own axes to the world, for something that stands at `at`. */
export function placeCollider(c: Collider, at: { position: Vector3; quaternion: Quaternion; stretch?: number }) {
  const stretch = at.stretch ?? 1
  const position = new Vector3(c.position[0] * stretch, c.position[1], c.position[2]).applyQuaternion(at.quaternion).add(at.position)
  const quaternion = at.quaternion.clone().multiply(q.fromArray(c.quaternion))
  // Only fences stretch, and theirs are boxes that lie along the run.
  const shape =
    stretch !== 1 && c.shape.kind === 'box'
      ? { ...c.shape, half: [c.shape.half[0] * stretch, c.shape.half[1], c.shape.half[2]] as [number, number, number] }
      : c.shape
  return { shape, position, quaternion, surface: c.surface }
}
