import { hash01 } from '@gf/core'
import type { Vector3 } from 'three'
import type { Magic } from './service.ts'

/** A standing tree, as far as spells are concerned. */
export interface Tree {
  /** Where it meets the ground. */
  position: Vector3
  /** Meters. */
  height: number
  /** Trunk radius in meters. */
  girth: number
}

/**
 * Trees that spells can cut, burn, throw down, and bring back. `PlantField`
 * from `@gf/world` fits as it is:
 *
 *   const plants = new PlantField(game, { biome: 'temperate deciduous' })
 *   game.service('magic').trees = plants
 */
export interface Grove {
  near(x: number, z: number, radius: number): Tree[]
  /** Tip a tree over. `push` is how fast it starts to turn, in radians per second. */
  fell(tree: Tree, toward: { x: number; z: number }, push?: number): void
  /** Scorch everything that grows within a circle, 0..1. */
  burn(x: number, z: number, radius: number, amount: number): void
  /** Bring back what was lost within a circle. */
  regrow(x: number, z: number, radius: number): void
}

/** Trees falling at once. A cut through a whole forest takes the nearest. */
const MOST = 26

/** Fell every tree that a flat disc passes through. They go over one after another, outward from `from`. */
export function cutTrees(magic: Magic, at: Vector3, normal: Vector3, extent: number, from: Vector3): number {
  const grove = magic.trees
  if (!grove || Math.abs(normal.y) < 0.15) return 0
  let n = 0
  for (const t of grove.near(at.x, at.z, extent)) {
    const { x, y, z } = t.position
    const height = at.y - (normal.x * (x - at.x) + normal.z * (z - at.z)) / normal.y - y
    // A blade that dips into the ground on its low side takes trees off at the root.
    if (height < -5 || height > t.height * 0.9) continue
    if (++n > MOST) break
    const far = Math.hypot(x - from.x, z - from.z)
    // Downhill along the cut, and never two quite the same way.
    const turn = (hash01(Math.round(x * 8), Math.round(z * 8)) - 0.5) * 1.6
    const slope = Math.atan2(normal.z, normal.x)
    const steep = Math.hypot(normal.x, normal.z) > 0.04
    const way = steep ? slope + turn : Math.atan2(z - from.z, x - from.x) + turn
    magic.timeline.after(far / 130, () => grove.fell(t, { x: Math.cos(way), z: Math.sin(way) }, 0.1 + hash01(n, 3) * 0.12))
  }
  return n
}

/** Tear down trees around a point. Stout ones need more `force`: about 12 for a sapling and 60 for an old oak. */
export function toppleTrees(
  magic: Magic,
  at: Vector3,
  radius: number,
  force: number,
  toward: { x: number; z: number } | null,
  most = 4,
): number {
  const grove = magic.trees
  if (!grove) return 0
  let n = 0
  for (const t of grove.near(at.x, at.z, radius)) {
    if (force < 9 + t.girth * 90 || n >= most) continue
    n++
    const dx = t.position.x - at.x
    const dz = t.position.z - at.z
    grove.fell(t, toward ?? { x: dx || 0.01, z: dz }, 0.35 + force * 0.008)
  }
  return n
}

/** Sets trees alight where the ground around them burns. */
export class TreeFire {
  private readonly magic: Magic
  private wait = 0
  /** How badly each block has burned already, so that nothing burns twice. */
  private readonly burnt = new Map<string, number>()

  constructor(magic: Magic) {
    this.magic = magic
  }

  update(dt: number) {
    const { trees, elements } = this.magic
    if (!trees) return
    this.wait -= dt
    if (this.wait > 0) return
    this.wait = 0.4
    for (const b of elements.lively) {
      // A block's heat is the sum over its 256 cells.
      const amount = Math.min(1, b.heat / 26)
      const key = `${b.x},${b.z}`
      if (amount < 0.12 || amount <= (this.burnt.get(key) ?? 0) + 0.15) continue
      this.burnt.set(key, amount)
      trees.burn(b.x, b.z, 6.5, amount)
    }
    if (this.burnt.size > 600) this.burnt.clear()
  }

  clear() {
    this.burnt.clear()
  }
}
