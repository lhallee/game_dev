import { clamp, lerp } from '@gf/core'
import { DRY, GROUND_KINDS, type LandSource } from '../source.ts'
import type { GroundKind } from '../types.ts'

/** A square of land in memory. Grids run row by row from -Z to +Z. */
export interface LandRaster {
  /** World coordinates of the -X, -Z corner. */
  x: number
  z: number
  /** Meters between samples. */
  cell: number
  /** Samples per side. */
  side: number
  heights: Float32Array
  /** Water surface height, or `DRY`. */
  water: Float32Array
  /** Index into `GROUND_KINDS`. */
  kinds: Uint8Array
  /** Tree cover, 0..255. */
  trees: Uint8Array
}

/** Samples per side of the squares that get asked for. */
const CELLS = 64

/** Read the land within `reach` meters of a point, with a sample every `cell` meters. */
export async function readLand(source: LandSource, x: number, z: number, reach: number, cell: number): Promise<LandRaster> {
  // Squares the land asks for anyway, so that sources which remember them don't work twice.
  const size = CELLS * cell
  const [i0, j0] = [Math.floor((x - reach) / size), Math.floor((z - reach) / size)]
  const n = Math.max(Math.floor((x + reach) / size) - i0, Math.floor((z + reach) / size) - j0) + 1
  const side = n * CELLS + 1
  const out: LandRaster = {
    x: i0 * size,
    z: j0 * size,
    cell,
    side,
    heights: new Float32Array(side * side),
    water: new Float32Array(side * side),
    kinds: new Uint8Array(side * side),
    trees: new Uint8Array(side * side),
  }
  await Promise.all(
    Array.from({ length: n * n }, async (_, k) => {
      const [i, j] = [k % n, Math.floor(k / n)]
      const t = await source.tile((i0 + i) * size, (j0 + j) * size, size, CELLS)
      for (let row = 0; row <= CELLS; row++) {
        const from = row * (CELLS + 1)
        const to = (j * CELLS + row) * side + i * CELLS
        for (const k of ['heights', 'water', 'kinds', 'trees'] as const) out[k].set(t[k].subarray(from, from + CELLS + 1), to)
      }
    }),
  )
  return out
}

/** Whether a raster reaches a point. */
export const holds = (r: Pick<LandRaster, 'x' | 'z' | 'cell' | 'side'>, x: number, z: number) =>
  x >= r.x && z >= r.z && x <= r.x + (r.side - 1) * r.cell && z <= r.z + (r.side - 1) * r.cell

/** The sample closest to a point, or on the edge that is closest to it. */
export const sampleAt = (r: Pick<LandRaster, 'x' | 'z' | 'cell' | 'side'>, x: number, z: number) =>
  clamp(Math.round((z - r.z) / r.cell), 0, r.side - 1) * r.side + clamp(Math.round((x - r.x) / r.cell), 0, r.side - 1)

/** Ground height between samples. Past the edge, the height at the edge. */
export function heightIn(r: Pick<LandRaster, 'x' | 'z' | 'cell' | 'side' | 'heights'>, x: number, z: number): number {
  const [fx, fz] = [clamp((x - r.x) / r.cell, 0, r.side - 1.001), clamp((z - r.z) / r.cell, 0, r.side - 1.001)]
  const [i, j] = [Math.floor(fx), Math.floor(fz)]
  const k = j * r.side + i
  const h = r.heights
  return lerp(lerp(h[k], h[k + 1], fx - i), lerp(h[k + r.side], h[k + r.side + 1], fx - i), fz - j)
}

export const waterIn = (r: LandRaster, x: number, z: number): number | null => {
  const w = r.water[sampleAt(r, x, z)]
  return w > DRY ? w : null
}
export const kindIn = (r: LandRaster, x: number, z: number): GroundKind => GROUND_KINDS[r.kinds[sampleAt(r, x, z)]]
