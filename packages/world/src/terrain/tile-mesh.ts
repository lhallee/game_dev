import * as THREE from 'three/webgpu'
import type { LandNode } from './quadtree.ts'

/** Seconds for a newly loaded tile to take over from the coarser one. */
export const FADE = 0.5

/** From `gridGeometry`. */
export interface GridArrays {
  position: Float32Array
  index: Uint16Array
}

/** One grid drawn once per tile. */
export class TileMesh {
  readonly geometry = new THREE.InstancedBufferGeometry()
  readonly mesh: THREE.Mesh
  count = 0
  private readonly tiles: THREE.InstancedBufferAttribute
  private readonly blends: THREE.InstancedBufferAttribute
  private readonly most: number
  /** More per-tile values, uploaded along with the rest. */
  protected readonly extra: THREE.InstancedBufferAttribute[] = []

  constructor(grid: GridArrays, material: THREE.Material, most: number) {
    this.most = most
    const g = this.geometry
    g.setAttribute('position', new THREE.BufferAttribute(grid.position, 3))
    g.setIndex(new THREE.BufferAttribute(grid.index, 1))
    this.tiles = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)
    this.blends = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4)
    this.tiles.setUsage(THREE.DynamicDrawUsage)
    this.blends.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('aTile', this.tiles)
    g.setAttribute('aBlend', this.blends)
    g.instanceCount = 0
    this.mesh = new THREE.Mesh(g, material)
    this.mesh.name = 'land'
    this.mesh.frustumCulled = false
    this.mesh.matrixAutoUpdate = false
  }

  begin() {
    this.count = 0
  }
  add(n: LandNode, origin: THREE.Vector3, slot = n.slot, parentSlot = n.parent?.slot ?? -1) {
    if (this.count >= this.most) return
    const k = this.count++ * 4
    const t = this.tiles.array
    t[k] = n.x - origin.x
    t[k + 1] = n.z - origin.z
    t[k + 2] = n.size
    t[k + 3] = slot
    const b = this.blends.array
    // The coarsest tiles have no parent, so they blend with themselves.
    const has = parentSlot >= 0
    b[k] = has ? parentSlot : slot
    b[k + 1] = has ? n.qx : 0
    b[k + 2] = has ? n.qz : 0
    b[k + 3] = has ? shownOf(n) : 1
  }
  end() {
    this.geometry.instanceCount = this.count
    if (this.count === 0) return
    for (const a of [this.tiles, this.blends, ...this.extra]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * a.itemSize)
      a.needsUpdate = true
    }
  }
  dispose() {
    this.mesh.removeFromParent()
    this.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}

/** How far a tile has taken over from its parent, 0..1. */
export function shownOf(n: LandNode): number {
  const t = n.shown / FADE
  return t * t * (3 - 2 * t)
}
