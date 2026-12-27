import { type N, storage } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { Ranges } from './ranges.ts'

/** For each part: place and scale, turn, the same two one frame ago, and how it looks. */
export const POSE_VEC4S = 5
const FLOATS = POSE_VEC4S * 4

/**
 * Where every moving part is, in one buffer that all shaders share. A vertex
 * finds its part by number, so thousands of parts move in a handful of draw
 * calls and only the ones that changed are sent to the GPU.
 */
export class PoseTable {
  readonly node: N
  readonly slots: Ranges
  private data: Float32Array
  private attr: THREE.StorageBufferAttribute
  /** The frame in which each part last moved. */
  private stamp: Uint32Array
  private frame = 1
  private moved: number[] = []
  private before: number[] = []
  private readonly dirty: number[] = []

  constructor(capacity: number) {
    this.slots = new Ranges(capacity)
    this.data = new Float32Array(capacity * FLOATS)
    this.stamp = new Uint32Array(capacity)
    this.attr = new THREE.StorageBufferAttribute(this.data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    this.node = storage(this.attr as any, 'vec4', capacity * POSE_VEC4S).toReadOnly()
  }

  /** Reserve neighboring slots. They start out where they were built. */
  take(count: number): number {
    let from = this.slots.take(count)
    if (from < 0) {
      this.grow(Math.max(this.slots.size * 2, this.slots.size + count))
      from = this.slots.take(count)
    }
    for (let i = from; i < from + count; i++) {
      this.place(i, 0, 0, 0, 1, 0, 0, 0, 1)
      this.look(i, 0, 0, 0, 0)
    }
    return from
  }

  give(from: number, count: number) {
    for (let i = from; i < from + count; i++) this.hide(i)
    this.slots.give(from, count)
  }

  private grow(capacity: number) {
    const data = new Float32Array(capacity * FLOATS)
    data.set(this.data)
    const stamp = new Uint32Array(capacity)
    stamp.set(this.stamp)
    this.data = data
    this.stamp = stamp
    this.attr = new THREE.StorageBufferAttribute(data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    this.node.value = this.attr
    this.slots.grow(capacity)
    this.dirty.length = 0
  }

  /** Move a part. Motion blur gets the path from where it was last frame. */
  move(i: number, x: number, y: number, z: number, scale: number, qx: number, qy: number, qz: number, qw: number) {
    const o = i * FLOATS
    const { data } = this
    if (this.stamp[i] !== this.frame) {
      this.stamp[i] = this.frame
      data.copyWithin(o + 8, o, o + 8)
      this.moved.push(i)
      this.dirty.push(i)
    }
    data[o] = x
    data[o + 1] = y
    data[o + 2] = z
    data[o + 3] = scale
    data[o + 4] = qx
    data[o + 5] = qy
    data[o + 6] = qz
    data[o + 7] = qw
  }

  /** Put a part somewhere without a path leading there. */
  place(i: number, x: number, y: number, z: number, scale: number, qx: number, qy: number, qz: number, qw: number) {
    this.move(i, x, y, z, scale, qx, qy, qz, qw)
    this.settle(i)
  }
  /** Forget the path that led to where a part is now. */
  settle(i: number) {
    const o = i * FLOATS
    this.data.copyWithin(o + 8, o, o + 8)
    this.dirty.push(i)
  }

  hide(i: number) {
    const o = i * FLOATS
    this.data[o + 3] = this.data[o + 11] = 0
    this.dirty.push(i)
  }

  /** How burned, frozen, glowing, and wet it is, each 0..1. */
  look(i: number, char: number, frost: number, heat: number, wet: number) {
    const o = i * FLOATS + 16
    const { data } = this
    if (data[o] === char && data[o + 1] === frost && data[o + 2] === heat && data[o + 3] === wet) return
    data[o] = char
    data[o + 1] = frost
    data[o + 2] = heat
    data[o + 3] = wet
    this.dirty.push(i)
  }

  begin() {
    this.frame++
  }

  /** Send what changed. */
  end() {
    // Whatever moved last frame and not this one has stopped, so its path ends here.
    for (const i of this.before) {
      if (this.stamp[i] === this.frame) continue
      const o = i * FLOATS
      this.data.copyWithin(o + 8, o, o + 8)
      this.dirty.push(i)
    }
    const { dirty, attr } = this
    const spare = this.before
    this.before = this.moved
    this.moved = spare
    spare.length = 0
    if (!dirty.length) return
    // Frames that aren't drawn don't upload. Rather than collect endless ranges, send it all once.
    if (attr.updateRanges.length > 96) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.slots.end * FLOATS)
    } else {
      dirty.sort((a, b) => a - b)
      let from = dirty[0]
      let to = from
      for (const i of dirty) {
        if (i > to + 24) {
          attr.addUpdateRange(from * FLOATS, (to - from + 1) * FLOATS)
          from = i
        }
        to = i
      }
      attr.addUpdateRange(from * FLOATS, (to - from + 1) * FLOATS)
    }
    attr.needsUpdate = true
    dirty.length = 0
  }
}
