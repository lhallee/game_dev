import { instanceIndex, type N, storage } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'

/** Floats at the start of every instance, in the order `Batch.put` writes them. */
export const FRAME_VEC4S = 5

export interface BatchOptions {
  name: string
  /** Most instances drawn at once. Extra ones are dropped, lowest priority last. */
  capacity: number
  /** Four-number slots per instance beyond the shared frame. */
  extra: number
  /** Make the mesh. `v(k)` reads the instance's k-th slot in the vertex shader. */
  build(v: (k: number) => N): { geometry: THREE.BufferGeometry; material: THREE.Material }
  /** Draw order among effects. Low is behind. */
  order: number
  castShadow?: boolean
  receiveShadow?: boolean
  /** Draw from far to near, for blended shapes that overlap. */
  sorted?: boolean
}

/**
 * One kind of effect, drawn all at once. Every ring in the game is one draw
 * call with one material, compiled at load, so casting never stutters.
 *
 * Effects write their instances from scratch each frame: `begin`, any number
 * of `put`, then `end`. Nothing has to be freed, so nothing can leak.
 *
 * Slots: 0 position + life, 1 rotation, 2 scale + palette row,
 * 3 glow, alpha, erosion, seed, 4 cover + age, then `extra` slots of its own.
 */
export class Batch {
  readonly mesh: THREE.Mesh
  readonly data: Float32Array
  readonly stride: number
  readonly capacity: number
  count = 0
  /** Instances that didn't fit this frame. */
  dropped = 0
  private readonly attr: THREE.StorageInstancedBufferAttribute
  private readonly sorting: { keys: Float32Array; order: Uint32Array; spare: Float32Array } | null

  constructor(o: BatchOptions) {
    const vec4s = FRAME_VEC4S + o.extra
    this.stride = vec4s * 4
    this.capacity = o.capacity
    this.data = new Float32Array(o.capacity * this.stride)
    this.sorting = o.sorted
      ? { keys: new Float32Array(o.capacity), order: new Uint32Array(o.capacity), spare: new Float32Array(this.data.length) }
      : null
    this.attr = new THREE.StorageInstancedBufferAttribute(this.data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    const buf = storage(this.attr as any, 'vec4', o.capacity * vec4s).toReadOnly()
    const { geometry, material } = o.build((k) => buf.element(instanceIndex.mul(vec4s).add(k)))
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.name = `vfx:${o.name}`
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = o.order
    this.mesh.castShadow = o.castShadow ?? false
    this.mesh.receiveShadow = o.receiveShadow ?? false
    this.mesh.matrixAutoUpdate = false
    ;(this.mesh as any).count = 0
  }

  begin() {
    this.count = 0
    this.dropped = 0
  }

  /** Reserve an instance and return where its numbers start, or -1 when full. */
  next(): number {
    if (this.count >= this.capacity) {
      this.dropped++
      return -1
    }
    return this.count++ * this.stride
  }

  /**
   * Upload. Hidden when empty, except while `keep` holds it visible for shader
   * warm-up. `eye` is the camera in the same space as the instances, for sorting.
   */
  end(keep = false, eye?: { x: number; y: number; z: number }) {
    ;(this.mesh as any).count = this.count
    this.mesh.visible = keep || this.count > 0
    if (this.count === 0) return
    if (eye && this.sorting && this.count > 1) this.sort(eye, this.sorting)
    this.attr.clearUpdateRanges()
    this.attr.addUpdateRange(0, this.count * this.stride)
    this.attr.needsUpdate = true
  }

  private sort(eye: { x: number; y: number; z: number }, { keys, order, spare }: NonNullable<Batch['sorting']>) {
    const { data, stride, count } = this
    for (let n = 0; n < count; n++) {
      const i = n * stride
      keys[n] = (data[i] - eye.x) ** 2 + (data[i + 1] - eye.y) ** 2 + (data[i + 2] - eye.z) ** 2
      order[n] = n
    }
    // A shell sort makes no garbage and is quick for a few hundred.
    for (let gap = count >> 1; gap > 0; gap >>= 1) {
      for (let a = gap; a < count; a++) {
        const k = order[a]
        let b = a
        for (; b >= gap && keys[order[b - gap]] < keys[k]; b -= gap) order[b] = order[b - gap]
        order[b] = k
      }
    }
    for (let n = 0; n < count; n++)
      for (let j = 0, from = order[n] * stride, to = n * stride; j < stride; j++) spare[to + j] = data[from + j]
    data.set(spare.subarray(0, count * stride))
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
