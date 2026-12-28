import * as THREE from 'three/webgpu'
import { PlantLook } from './look.ts'

/** Rows of four numbers in a look: `leafA`, `leafB`, and `wood` by column, then `motion`. */
export const LOOK_ROWS = 13
const SIZE = LOOK_ROWS * 4
const ROOM = 1024

/**
 * Every look in use, in one buffer. A vertex carries the number of its look,
 * so plants of all kinds can share a material and go out as one mesh.
 */
export class LookTable {
  readonly buffer = new THREE.StorageBufferAttribute(new Float32Array(ROOM * SIZE), 4)
  private readonly numbers = new Map<PlantLook, number>()
  private readonly motion = new Float32Array(4)

  constructor() {
    // Number 0 is for geometry that never said.
    this.add(new PlantLook())
  }

  /** The number of a look, the same one every time. */
  add(look: PlantLook): number {
    const known = this.numbers.get(look)
    if (known !== undefined) return known
    const n = this.numbers.size
    if (n >= ROOM) throw new Error(`More than ${ROOM} plant looks. Share them between species, or raise ROOM in look-table.ts.`)
    this.numbers.set(look, n)
    return n
  }

  /** Pass on whatever a game has changed about its looks. */
  sync() {
    for (const [look, n] of this.numbers) {
      const at = n * SIZE
      look.motion.toArray(this.motion)
      const a = this.put(at, look.leafA.elements)
      const b = this.put(at + 16, look.leafB.elements)
      const c = this.put(at + 32, look.wood.elements)
      if (!(this.put(at + 48, this.motion) || a || b || c)) continue
      this.buffer.addUpdateRange(at, SIZE)
      this.buffer.needsUpdate = true
    }
  }

  private put(at: number, values: ArrayLike<number>): boolean {
    const all = this.buffer.array
    let changed = false
    for (let i = 0; i < values.length; i++) {
      const v = Math.fround(values[i])
      if (all[at + i] === v) continue
      all[at + i] = v
      changed = true
    }
    return changed
  }
}
