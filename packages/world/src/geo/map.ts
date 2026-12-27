import { clamp, lerp, saturate, smoothstep } from '@gf/core'
import { DRY, GROUND_KINDS, type LandTile } from '../source.ts'
import type { GroundKind } from '../types.ts'

type Rgb = readonly [red: number, green: number, blue: number]

/** Colors of a printed map for each kind of ground. */
export const MAP_COLORS: Record<GroundKind, Rgb> = {
  grass: [161, 183, 112],
  meadow: [183, 198, 122],
  forest: [92, 131, 78],
  needles: [66, 108, 84],
  moss: [137, 153, 100],
  dirt: [181, 156, 122],
  mud: [140, 122, 100],
  sand: [233, 219, 175],
  pebbles: [190, 185, 174],
  rock: [150, 145, 142],
  scree: [172, 167, 160],
  snow: [243, 246, 250],
  ice: [205, 228, 240],
  marsh: [142, 166, 134],
  reed: [165, 172, 112],
  crops: [220, 203, 130],
  road: [116, 90, 74],
  // Towns. Warmer than any stone, so that a city never looks like bare rock.
  cobble: [196, 146, 132],
  tundra: [164, 162, 128],
  desert: [222, 199, 158],
  ash: [98, 95, 97],
}
const COLORS = GROUND_KINDS.map((k) => MAP_COLORS[k])
const WOODS: Rgb = [62, 98, 58]
const SHALLOW: Rgb = [137, 183, 193]
const DEEP: Rgb = [48, 92, 134]
/** Shadows turn blue and lit slopes turn warm, as on hand-painted maps. */
const SHADE: Rgb = [58, 66, 104]
const LIGHT: Rgb = [255, 244, 214]

export interface MapOptions {
  /** How much to exaggerate heights. By default gentle land and small scales get more. */
  relief?: number
  /** Meters between contour lines. 0 draws none. */
  contours?: number
}

export interface MapImage {
  width: number
  height: number
  /** Red, green, blue, and alpha, ready for `new ImageData(data, width, height)`. */
  data: Uint8ClampedArray<ArrayBuffer>
}

/**
 * Paint a square of land as a shaded relief map, one pixel for each sample,
 * north up. For planning a region, for the player's map, and for loading screens.
 */
export function paintMap(t: LandTile, o: MapOptions = {}): MapImage {
  const n = t.cells + 1
  const step = t.size / t.cells
  const data = new Uint8ClampedArray(n * n * 4)
  // Slopes flatten out when samples are far apart, so make up for it.
  const relief = o.relief ?? 1.1 * Math.max(1, (step / 12) ** 0.42)
  const { heights: h, water } = t
  const wet = (i: number) => water[i] > DRY / 2 && water[i] > h[i]
  const rgb = [0, 0, 0]
  const mix = (to: Rgb, k: number) => {
    for (let c = 0; c < 3; c++) rgb[c] = lerp(rgb[c], to[c], k)
  }
  for (let y = 0, i = 0; y < n; y++)
    for (let x = 0; x < n; x++, i++) {
      const [w, e] = [i - (x > 0 ? 1 : 0), i + (x < n - 1 ? 1 : 0)]
      const [u, d] = [i - (y > 0 ? n : 0), i + (y < n - 1 ? n : 0)]
      if (wet(i)) {
        const depth = water[i] - h[i]
        for (let c = 0; c < 3; c++) rgb[c] = lerp(SHALLOW[c], DEEP[c], 1 - Math.exp(-depth / 9))
        // A fine dark line along the shore.
        if (!wet(w) || !wet(e) || !wet(u) || !wet(d)) mix(DEEP, 0.75)
      } else {
        const color = COLORS[t.kinds[i]]
        for (let c = 0; c < 3; c++) rgb[c] = color[c]
        mix(WOODS, (t.trees[i] / 255) * 0.45)
        const gx = ((h[e] - h[w]) / ((e - w) * step || 1)) * relief
        const gy = ((h[d] - h[u]) / (((d - u) / n) * step || 1)) * relief
        const long = Math.hypot(gx, gy, 1)
        // Sun in the northwest, with some sky from the west and north so no valley goes black.
        const sun = (0.5 * gx + 0.5 * gy + Math.SQRT1_2) / long
        const sky = (Math.max(gx, gy) * 0.6 + 0.8) / long
        const lit = 0.72 * sun + 0.28 * sky - 0.733
        if (lit < 0) mix(SHADE, saturate(-lit * 1.05) * 0.86)
        else mix(LIGHT, saturate(lit * 1.5) * 0.55)
        if (o.contours) {
          const line = (v: number) => Math.floor(v / (o.contours as number))
          if (line(h[i]) !== line(h[e]) || line(h[i]) !== line(h[d]))
            mix([92, 70, 48], 0.35 * smoothstep(1.2, 0.4, Math.hypot(gx, gy) / relief))
        }
      }
      for (let c = 0; c < 3; c++) data[i * 4 + c] = clamp(rgb[c], 0, 255)
      data[i * 4 + 3] = 255
    }
  return { width: n, height: n, data }
}

/** Share of a square that each kind of ground covers, largest first. Water counts as `water`. */
export function groundShares(t: LandTile): { kind: GroundKind | 'water'; share: number }[] {
  const count = new Map<GroundKind | 'water', number>()
  for (let i = 0; i < t.kinds.length; i++) {
    const k = t.water[i] > DRY / 2 && t.water[i] > t.heights[i] ? 'water' : GROUND_KINDS[t.kinds[i]]
    count.set(k, (count.get(k) ?? 0) + 1)
  }
  return [...count].map(([kind, c]) => ({ kind, share: c / t.kinds.length })).sort((a, b) => b.share - a.share)
}
