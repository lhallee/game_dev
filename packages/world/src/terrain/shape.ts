import { hash01, hypot, saturate, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandTile } from '../source.ts'
import { applyEdits, type LandEdit } from './edits.ts'
import { CELLS, MAP, parentHeights, TEXELS, VERTS } from './grid.ts'

/** Turns raw land into everything needed to draw, collide with, and ask about one tile. */
export interface ShapeJob {
  /** Land covering the tile plus one extra sample on every side, so slopes match across tile edges. */
  tile: LandTile
  /** The parent tile's vertex heights, and which quarter of it this tile fills. Null at the top level. */
  parent: { heights: Float32Array; water: Float32Array | null; qx: number; qz: number } | null
  /** From `packPalette`. */
  palette: Float32Array
  edits: LandEdit[]
}

export interface ShapedTile {
  /** Height and parent height for each vertex. */
  verts: Float32Array
  heights: Float32Array
  /** Height of the water's surface per vertex. Passes under the ground where it's dry. Null if there is no water at all. */
  water: Float32Array | null
  /** The one height that all of the water here shares, as at sea. NaN if there's no water or it slopes. */
  waterLevel: number
  /**
   * What the water mesh needs when the surface isn't level, four per vertex:
   * height, the parent tile's height, and flow along x and z in m/s.
   */
  waterVerts: Float32Array | null
  /**
   * Three pictures of `TEXELS` squared, one after another, as they go to the GPU:
   *   slope x, slope z, tree cover, and height above the nearest water (see `SHORE`)
   *   ground color, and how much of the forest is conifer
   *   index into `GROUND_KINDS`, then three unused
   */
  pixels: Uint8Array
  /** Per vertex, for gameplay questions. */
  cover: Uint8Array
  minHeight: number
  maxHeight: number
  /** Deepest water in the tile, in meters. */
  maxDepth: number
}

/** Height above water is stored as 128 at the waterline and changes by this much per meter. */
export const SHORE = 15.8

const NEEDLES = GROUND_KINDS.indexOf('needles')
const TUNDRA = GROUND_KINDS.indexOf('tundra')
const SAND = GROUND_KINDS.indexOf('sand')
const PEBBLES = GROUND_KINDS.indexOf('pebbles')
const ROCK = GROUND_KINDS.indexOf('rock')

export function shapeTile(job: ShapeJob): ShapedTile {
  const { tile, parent, palette, edits } = job
  const n = tile.cells + 1
  if (n !== TEXELS + 2) throw new Error(`Terrain tiles need ${TEXELS + 1} cells including the border, got ${tile.cells}`)
  const step = tile.size / tile.cells
  // The source tile is kept for later edits, so change a copy.
  const h = edits.length > 0 ? tile.heights.slice() : tile.heights
  const coarse = step > 6
  const kindOf = edits.length > 0 || coarse ? tile.kinds.slice() : tile.kinds
  if (edits.length > 0) applyEdits(edits, tile.x, tile.z, step, n, h, kindOf)
  if (coarse) steepenBeaches(h, kindOf, n, step)

  const shore = nearestWater(tile.water, h, n)
  const layer = TEXELS * TEXELS * 4
  const pixels = new Uint8Array(layer * 3)
  const maps = pixels.subarray(0, layer)
  const tint = pixels.subarray(layer, layer * 2)
  const kinds = pixels.subarray(layer * 2)
  const inv = 1 / (2 * step)
  for (let j = 0, t = 0; j < TEXELS; j++)
    for (let i = 0; i < TEXELS; i++, t++) {
      const k = (j + 1) * n + i + 1
      const sx = (h[k + 1] - h[k - 1]) * inv
      const sz = (h[k + n] - h[k - n]) * inv
      const len = 1 / Math.sqrt(sx * sx + sz * sz + 1)
      // Dithering turns the steps of 8-bit slopes into noise that filtering then removes.
      const d = hash01(i, j, 9) - 0.5
      maps[t * 4] = 127.5 - sx * len * 127 + d + 0.5
      maps[t * 4 + 1] = 127.5 - sz * len * 127 + d + 0.5
      maps[t * 4 + 2] = tile.trees[k]
      maps[t * 4 + 3] = Math.min(255, Math.max(0, 128.5 + (h[k] - shore[k]) * SHORE))
      kinds[t * 4] = kindOf[k]

      // Average the neighborhood, so ground types melt into each other from a distance.
      let r = 0
      let g = 0
      let b = 0
      let conifer = 0
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const kind = kindOf[k + dj * n + di]
          const w = (di ? 1 : 2) * (dj ? 1 : 2)
          r += palette[kind * 3] * w
          g += palette[kind * 3 + 1] * w
          b += palette[kind * 3 + 2] * w
          if (kind === NEEDLES || kind === TUNDRA) conifer += w
        }
      // Hollows collect soil and water and grow greener; exposed ridges bleach.
      const bend = saturate(0.5 + ((h[k + 1] + h[k - 1] + h[k + n] + h[k - n]) / 4 - h[k]) / (step * 0.55))
      const wet = tile.moisture[k] / 255
      const shade = 1.09 - bend * 0.17 - (wet - 0.5) * 0.1
      tint[t * 4] = (r / 16) * shade * (1.05 - wet * 0.1)
      tint[t * 4 + 1] = (g / 16) * shade
      tint[t * 4 + 2] = (b / 16) * shade * (0.97 + wet * 0.06)
      tint[t * 4 + 3] = conifer * 15.9
    }

  const heights = new Float32Array(VERTS * VERTS)
  const cover = new Uint8Array(VERTS * VERTS * 3)
  let level: Float32Array | null = null
  let minHeight = 1e9
  let maxHeight = -1e9
  let maxDepth = 0
  for (let j = 0, v = 0; j < VERTS; j++)
    for (let i = 0; i < VERTS; i++, v++) {
      const k = (j * 2 + 1) * n + i * 2 + 1
      const y = h[k]
      heights[v] = y
      if (y < minHeight) minHeight = y
      if (y > maxHeight) maxHeight = y
      cover[v * 3] = kindOf[k]
      cover[v * 3 + 1] = tile.trees[k]
      cover[v * 3 + 2] = tile.moisture[k]
      if (tile.water[k] > DRY / 2) {
        level ??= new Float32Array(VERTS * VERTS).fill(DRY)
        level[v] = tile.water[k]
        maxDepth = Math.max(maxDepth, tile.water[k] - y)
      }
    }

  const up = parent ? parentHeights(parent.heights, parent.qx, parent.qz) : heights
  const verts = new Float32Array(VERTS * VERTS * 2)
  for (let v = 0; v < VERTS * VERTS; v++) {
    verts[v * 2] = heights[v]
    verts[v * 2 + 1] = up[v]
  }
  return {
    verts,
    heights,
    ...(level ? shapeWater(level, heights, parent, step * 2) : { water: null, waterLevel: Number.NaN, waterVerts: null }),
    pixels,
    cover,
    minHeight,
    maxHeight,
    maxDepth,
  }
}

/** From afar, one sample of beach at the foot of a cliff would smear its color up the whole face. */
function steepenBeaches(h: Float32Array, kinds: Uint8Array, n: number, step: number) {
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i
      if (kinds[k] !== SAND && kinds[k] !== PEBBLES) continue
      if (Math.max(h[k - 1], h[k + 1], h[k - n], h[k + n]) - h[k] > step * 0.7) kinds[k] = ROCK
    }
}

/**
 * The level of the closest water to every sample, found by sweeping the grid
 * down and back up. Low ground without any counts from the sea. Dry land may
 * lie lower than water behind a bank or a dike. It counts from a little below
 * itself, or it would look drowned.
 */
function nearestWater(water: Float32Array, h: Float32Array, n: number): Float32Array {
  const level = water.slice()
  const reach = new Uint8Array(level.length)
  let any = false
  for (let k = 0; k < level.length && !any; k++) any = level[k] > DRY / 2
  if (any) {
    const take = (k: number, from: number) => {
      if (level[k] < DRY / 2 && level[from] > DRY / 2 && reach[from] < 40) {
        level[k] = level[from]
        reach[k] = reach[from] + 1
      }
    }
    for (let k = 0; k < level.length; k++) {
      if (k % n > 0) take(k, k - 1)
      if (k >= n) take(k, k - n)
    }
    for (let k = level.length - 1; k >= 0; k--) {
      if (k % n < n - 1) take(k, k + 1)
      if (k < level.length - n) take(k, k + n)
    }
  }
  for (let k = 0; k < level.length; k++) {
    if (level[k] < DRY / 2) level[k] = h[k] < 8 ? Math.min(0, h[k] - 1) : -1e4
    // The first few samples are the bank itself, where waves run up and down.
    else if (reach[k] > 2) level[k] = Math.min(level[k], h[k] - Math.min(1, (reach[k] - 2) * 0.25))
  }
  return level
}

/** Carry each water surface a little way into its banks, so the shoreline is where water and ground really meet. */
function spread(level: Float32Array, rounds = 3): Float32Array {
  let from = level
  for (let r = 0; r < rounds; r++) {
    const to = from.slice()
    for (let j = 0, k = 0; j < VERTS; j++)
      for (let i = 0; i < VERTS; i++, k++) {
        if (from[k] > DRY / 2) continue
        let best = DRY
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const a = i + di
            const b = j + dj
            if (a < 0 || b < 0 || a >= VERTS || b >= VERTS) continue
            best = Math.max(best, from[b * VERTS + a])
          }
        to[k] = best
      }
    from = to
  }
  return from
}

type WaterShape = Pick<ShapedTile, 'water' | 'waterLevel' | 'waterVerts'>

/** `level` is the water's height at each vertex, or `DRY`. `s` is the distance between vertices. */
function shapeWater(level: Float32Array, heights: Float32Array, parent: ShapeJob['parent'], s: number): WaterShape {
  let low = Number.POSITIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  for (const y of level)
    if (y > DRY / 2) {
      low = Math.min(low, y)
      high = Math.max(high, y)
    }
  const up = parent?.water ? parentHeights(parent.water, parent.qx, parent.qz) : null
  let flat = high - low < 0.02
  // Dry ground below the water line needs the sheet to dive, and so does a parent whose water has another height.
  for (let k = 0; flat && k < level.length; k++) {
    if (level[k] < DRY / 2 && heights[k] < high) flat = false
    else if (level[k] > heights[k] && up && Math.abs(up[k] - high) > 0.03) flat = false
  }
  if (flat) return { water: new Float32Array(level.length).fill(high), waterLevel: high, waterVerts: null }

  const wide = spread(level)
  const water = new Float32Array(level.length)
  for (let k = 0; k < level.length; k++)
    water[k] = level[k] > DRY / 2 ? level[k] : wide[k] > DRY / 2 ? Math.min(wide[k], heights[k] - 0.15) : heights[k] - 3
  const out = new Float32Array(level.length * 4)
  for (let j = 0, k = 0; j < VERTS; j++)
    for (let i = 0; i < VERTS; i++, k++) {
      out[k * 4] = water[k]
      out[k * 4 + 1] = up ? up[k] : water[k]
      if (wide[k] < DRY / 2) continue
      const l = i > 0 && wide[k - 1] > DRY / 2 ? k - 1 : k
      const r = i < CELLS && wide[k + 1] > DRY / 2 ? k + 1 : k
      const u = j > 0 && wide[k - VERTS] > DRY / 2 ? k - VERTS : k
      const d = j < CELLS && wide[k + VERTS] > DRY / 2 ? k + VERTS : k
      const gx = r > l ? (wide[l] - wide[r]) / ((r - l) * s) : 0
      const gz = d > u ? (wide[u] - wide[d]) / (((d - u) / VERTS) * s) : 0
      const slope = hypot(gx, gz)
      if (slope < 1e-5) continue
      // Manning's formula, roughly: deeper and steeper water runs faster.
      const depth = saturate((wide[k] - heights[k]) / 3) * 0.8 + 0.2
      const speed = Math.min(6, 9 * Math.sqrt(slope) * depth) * smoothstep(0, 0.0012, slope)
      out[k * 4 + 2] = (gx / slope) * speed
      out[k * 4 + 3] = (gz / slope) * speed
    }
  return { water, waterLevel: Number.NaN, waterVerts: out }
}

/** Samples a tile request must cover: the tile and its one-sample border. */
export const borderedRequest = (x: number, z: number, size: number) => {
  const s = size / MAP
  return { x: x - s, z: z - s, size: size + 2 * s, cells: MAP + 2 }
}
