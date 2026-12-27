import { DRY, GROUND_KINDS, type LandSource } from '../src/source.ts'

type Field = (x: number, z: number) => number

/** Land from two formulas: the ground, and the water over it. Costs almost nothing, so tests that load many tiles stay quick. */
export const shapeOf = (height: Field, water: Field = () => DRY): LandSource => ({
  frame: null,
  planetRadius: Number.POSITIVE_INFINITY,
  features: async () => [],
  tile: async (x, z, size, cells) => {
    const n = cells + 1
    const at = (f: Field) =>
      Float32Array.from({ length: n * n }, (_, k) => f(x + ((k % n) / cells) * size, z + (Math.floor(k / n) / cells) * size))
    const heights = at(height)
    return {
      x,
      z,
      size,
      cells,
      heights,
      water: at(water).map((w, k) => (w > heights[k] ? w : DRY)),
      kinds: new Uint8Array(n * n).fill(GROUND_KINDS.indexOf('grass')),
      trees: new Uint8Array(n * n),
      moisture: new Uint8Array(n * n).fill(128),
    }
  },
})

/** Uneven, dry ground between about 60 and 140 m, with bumps small enough to test fine detail. */
export const hills = shapeOf(
  (x, z) => 100 + 30 * Math.sin(x / 140) * Math.cos(z / 110) + 6 * Math.sin(x / 23 + z / 31) + 0.6 * Math.sin(x / 3.7) * Math.sin(z / 4.3),
)
