import { hypot, simplex2, smoothstep } from '@gf/core'
import { GROUND_KINDS, type LandSource, type LandTile } from '../source.ts'

/** Open ground in a wood: a camp, a yard, a hilltop to fight on. */
export interface ClearingSite {
  x: number
  z: number
  /** Meters from its middle to the first trees, more or less. */
  radius: number
}

/** Meters from the middle of a clearing to its edge, on the way to a point. It wanders, because nobody clears land with a compass. */
export const edgeOf = (c: ClearingSite, x: number, z: number): number =>
  c.radius * (1 + 0.2 * simplex2(x / c.radius + c.x, z / c.radius + c.z))

/** Ground that only looks the way it does because of the trees above it. */
const WOODED = new Set((['forest', 'needles'] as const).map((k) => GROUND_KINDS.indexOf(k)))
const GRASS = GROUND_KINDS.indexOf('grass')
/** Meters over which cover thins out at the edge. */
const FRINGE = 5

/**
 * Open up the woods. Gives back the same land without trees in some places, and
 * with grass there instead of a forest floor.
 *
 *   const source = withClearings(noiseSource({ seed: 4 }), [{ x: 120, z: -40, radius: 30 }])
 *
 * Roads and towns go on top: `withTowns(withRoads(withClearings(land, clearings), roads), towns)`.
 */
export function withClearings<S extends LandSource>(source: S, sites: readonly ClearingSite[]): S {
  if (!sites.length) return source
  return {
    ...source,
    frame: source.frame,
    planetRadius: source.planetRadius,
    async tile(x, z, size, cells, signal) {
      const tile = await source.tile(x, z, size, cells, signal)
      const near = sites.filter((c) => {
        const r = c.radius * 1.2
        // Between two samples of coarser land it can't be seen.
        return r > size / cells && c.x + r > x && c.x - r < x + size && c.z + r > z && c.z - r < z + size
      })
      return near.length ? open(tile, near) : tile
    },
    features: (minX, minZ, maxX, maxZ) => source.features(minX, minZ, maxX, maxZ),
    dispose: () => source.dispose?.(),
  }
}

function open(tile: LandTile, sites: readonly ClearingSite[]): LandTile {
  const out: LandTile = { ...tile, kinds: tile.kinds.slice(), trees: tile.trees.slice() }
  const side = tile.cells + 1
  const cell = tile.size / tile.cells
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const [x, z] = [tile.x + i * cell, tile.z + j * cell]
      const k = j * side + i
      for (const c of sites) {
        const d = hypot(x - c.x, z - c.z)
        if (d > c.radius * 1.2) continue
        const edge = edgeOf(c, x, z)
        out.trees[k] *= smoothstep(edge - FRINGE, edge, d)
        if (d < edge - FRINGE / 2 && WOODED.has(out.kinds[k])) out.kinds[k] = GRASS
      }
    }
  return out
}
