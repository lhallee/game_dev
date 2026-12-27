import type { PhysicsService, StaticHandle } from '@gf/physics'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { CELLS } from './grid.ts'
import type { LandNode } from './quadtree.ts'
import type { LandStore } from './store.ts'

interface Live {
  handle: StaticHandle
  version: number
  /** Last pass that needed it. */
  used: number
}

/**
 * Solid ground around the points that need it. Each tile's collider is built
 * from the same heights the renderer draws, on the same triangles.
 */
export class LandColliders {
  private readonly store: LandStore
  private readonly physics: PhysicsService
  private readonly live = new Map<LandNode, Live>()
  private pass = 0

  constructor(store: LandStore, physics: PhysicsService) {
    this.store = store
    this.physics = physics
  }

  get count() {
    return this.live.size
  }

  /** Make sure there is ground around each point, and drop ground nobody is near. */
  update(points: Iterable<{ x: number; z: number; radius: number }>, budget = 6) {
    this.pass++
    for (const p of points)
      for (const n of this.store.hold(p.x, p.z, p.radius)) {
        let use: LandNode | null = n
        if (!n.data) {
          // Stand on the coarser ground until the real thing arrives, rather than fall through the world.
          while (use && !use.data) use = use.parent
          if (!use || use.level > 5) continue
        }
        const have = this.live.get(use)
        if (have && have.version === use.version) have.used = this.pass
        else if (budget-- > 0) this.build(use)
        else if (have) have.used = this.pass
      }
    for (const [n, l] of this.live)
      if (l.used < this.pass - 90 || !n.data || (n.level > 0 && l.used < this.pass)) {
        l.handle.remove()
        this.live.delete(n)
      }
  }

  private build(n: LandNode) {
    if (!n.data) return
    this.live.get(n)?.handle.remove()
    const half = n.size / 2
    const handle = this.physics.addStatic(
      { kind: 'heightfield', cells: CELLS, size: n.size, heights: n.data.heights },
      new Vector3(n.x + half, 0, n.z + half),
      null,
      { layer: Layer.terrain, surface: 'ground' },
    )
    this.live.set(n, { handle, version: n.version, used: this.pass })
  }

  dispose() {
    for (const l of this.live.values()) l.handle.remove()
    this.live.clear()
  }
}
