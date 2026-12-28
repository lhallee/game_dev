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
  /** The last batch of changes each part was in. */
  private listed: Uint32Array
  private batch = 1
  // Lists with room for everyone, and how much of each is in use. Lists that empty and fill again make garbage.
  private moved: Int32Array
  private movedCount = 0
  private before: Int32Array
  private beforeCount = 0
  private dirty: Int32Array
  private dirtyCount = 0

  constructor(capacity: number) {
    this.slots = new Ranges(capacity)
    this.data = new Float32Array(capacity * FLOATS)
    this.stamp = new Uint32Array(capacity)
    this.listed = new Uint32Array(capacity)
    this.moved = new Int32Array(capacity)
    this.before = new Int32Array(capacity)
    this.dirty = new Int32Array(capacity)
    this.attr = new THREE.StorageBufferAttribute(this.data, 4)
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
    const wider = <T extends Uint32Array | Int32Array>(old: T): T => {
      const next = new (old.constructor as new (n: number) => T)(capacity)
      next.set(old)
      return next
    }
    this.data = data
    this.stamp = wider(this.stamp)
    this.listed = wider(this.listed)
    this.moved = wider(this.moved)
    this.before = wider(this.before)
    this.dirty = wider(this.dirty)
    this.attr = new THREE.StorageBufferAttribute(data, 4)
    this.node.value = this.attr
    this.slots.grow(capacity)
    // The new buffer goes to the card whole.
    this.dirtyCount = 0
    this.batch++
  }

  /** Remember to send this part. */
  private note(i: number) {
    if (this.listed[i] === this.batch) return
    this.listed[i] = this.batch
    this.dirty[this.dirtyCount++] = i
  }

  /** The numbers of a part that is about to move. */
  private step(i: number): number {
    const o = i * FLOATS
    if (this.stamp[i] !== this.frame) {
      this.stamp[i] = this.frame
      this.data.copyWithin(o + 8, o, o + 8)
      this.moved[this.movedCount++] = i
    }
    this.note(i)
    return o
  }

  /** Move a part. Motion blur gets the path from where it was last frame. */
  move(i: number, at: THREE.Vector3, scale: number, turn: THREE.Quaternion) {
    const o = this.step(i)
    const { data } = this
    data[o] = at.x
    data[o + 1] = at.y
    data[o + 2] = at.z
    data[o + 3] = scale
    data[o + 4] = turn.x
    data[o + 5] = turn.y
    data[o + 6] = turn.z
    data[o + 7] = turn.w
  }
  /** The same from eight numbers in a row: position, scale, turn. */
  moveTo(i: number, p: ArrayLike<number>, from: number) {
    const o = this.step(i)
    for (let k = 0; k < 8; k++) this.data[o + k] = p[from + k]
  }

  /** Put a part somewhere without a path leading there. */
  place(i: number, x: number, y: number, z: number, scale: number, qx: number, qy: number, qz: number, qw: number) {
    const o = this.step(i)
    const { data } = this
    data[o] = x
    data[o + 1] = y
    data[o + 2] = z
    data[o + 3] = scale
    data[o + 4] = qx
    data[o + 5] = qy
    data[o + 6] = qz
    data[o + 7] = qw
    this.settle(i)
  }
  /** Forget the path that led to where a part is now. */
  settle(i: number) {
    const o = i * FLOATS
    this.data.copyWithin(o + 8, o, o + 8)
    this.note(i)
  }

  hide(i: number) {
    const o = i * FLOATS
    this.data[o + 3] = this.data[o + 11] = 0
    this.note(i)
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
    this.note(i)
  }

  begin() {
    this.frame++
  }

  /** Send what changed. */
  end() {
    // Whatever moved last frame and not this one has stopped, so its path ends here.
    for (let k = 0; k < this.beforeCount; k++) {
      const i = this.before[k]
      if (this.stamp[i] !== this.frame) this.settle(i)
    }
    const spare = this.before
    this.before = this.moved
    this.beforeCount = this.movedCount
    this.moved = spare
    this.movedCount = 0
    const { attr, dirtyCount } = this
    if (dirtyCount === 0) return
    this.dirtyCount = 0
    this.batch++
    // Frames that aren't drawn don't upload. Rather than collect endless ranges, send it all once.
    if (attr.updateRanges.length > 96) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, this.slots.end * FLOATS)
    } else {
      const dirty = this.dirty.subarray(0, dirtyCount).sort()
      let from = dirty[0]
      let to = from
      for (let k = 1; k < dirtyCount; k++) {
        const i = dirty[k]
        if (i > to + 24) {
          attr.addUpdateRange(from * FLOATS, (to - from + 1) * FLOATS)
          from = i
        }
        to = i
      }
      attr.addUpdateRange(from * FLOATS, (to - from + 1) * FLOATS)
    }
    attr.needsUpdate = true
  }
}
