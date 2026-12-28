import type { EarthCore } from '../../packages/world/src/geo/earth-core.ts'
import { geoDistance, groundShares, MAP_COLORS, mapMarks, paintMap } from '../../packages/world/src/geo/index.ts'
import { encodePng } from '../../packages/world/src/geo/png.ts'
import { DRY, type LandSource, type LandTile } from '../../packages/world/src/source.ts'
import type { MapSheet } from './geo-sheet.ts'

export interface MapView {
  map: MapSheet['maps'][number]
  tile: LandTile
  /** World coordinates of the middle of the map. */
  center: { x: number; z: number }
}

/** Draw a square of any land with names, roads, and rivers. */
export async function drawMap(
  land: Pick<LandSource, 'tile' | 'features'>,
  center: { x: number; z: number },
  size: number,
  pixels: number,
): Promise<MapView> {
  const cells = pixels - 1
  const area = { x: center.x - size / 2, z: center.z - size / 2, size }
  const tile = await land.tile(area.x, area.z, size, cells)
  const { width, height, data } = paintMap(tile)
  const { labels, lines } = mapMarks(await land.features(area.x, area.z, area.x + size, area.z + size), area, cells)
  const rgb = new Uint8Array(width * height * 3)
  for (let i = 0, k = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) rgb[k++] = data[i + c]
  return {
    tile,
    center,
    map: {
      image: encodePng({ width, height, channels: 3, data: rgb }),
      width,
      height,
      metersPerPixel: size / cells,
      labels: labels.slice(0, 60),
      lines: lines.map((l) =>
        l.kind === 'road'
          ? { points: l.points, color: '#7a4a2b', width: 1.8, dashed: l.guess }
          : { points: l.points, color: '#3a3128', width: 2 },
      ),
    },
  }
}

export interface TileStats {
  low: number
  high: number
  mean: number
  /** Share of land steeper than 35 degrees. */
  steep: number
  deepest: number
}

export function statsOf(t: LandTile): TileStats {
  const n = t.cells + 1
  const step = t.size / t.cells
  const s = { low: Infinity, high: -Infinity, mean: 0, steep: 0, deepest: 0 }
  let land = 0
  let sloped = 0
  for (let i = 0; i < t.heights.length; i++) {
    const h = t.heights[i]
    if (t.water[i] > DRY / 2 && t.water[i] > h) {
      s.deepest = Math.max(s.deepest, t.water[i] - h)
      continue
    }
    land++
    s.low = Math.min(s.low, h)
    s.high = Math.max(s.high, h)
    s.mean += h
    const x = i % n
    const y = Math.floor(i / n)
    if (
      x > 0 &&
      y > 0 &&
      x < n - 1 &&
      y < n - 1 &&
      Math.hypot(t.heights[i + 1] - t.heights[i - 1], t.heights[i + n] - t.heights[i - n]) / (2 * step) > 0.7
    )
      sloped++
  }
  if (land === 0) return { ...s, low: 0, high: 0 }
  s.mean /= land
  s.steep = sloped / land
  return s
}

const NAMES: Record<string, string> = {
  water: 'water',
  forest: 'broadleaf woods',
  needles: 'conifer woods',
  crops: 'fields',
  cobble: 'built over',
  scree: 'loose rock',
  ice: 'glacier',
  reed: 'reeds',
  dirt: 'bare earth',
}
/** What each color stands for, with how much of the map it covers. */
export function legendOf(tiles: LandTile[]): MapSheet['legend'] {
  const total = new Map<string, number>()
  for (const t of tiles) for (const s of groundShares(t)) total.set(s.kind, (total.get(s.kind) ?? 0) + s.share / tiles.length)
  return [...total]
    .sort((a, b) => b[1] - a[1])
    .filter(([, share]) => share > 0.004)
    .map(([kind, share]) => ({
      color: `rgb(${(kind === 'water' ? [92, 137, 163] : MAP_COLORS[kind as keyof typeof MAP_COLORS]).join(',')})`,
      text: `${NAMES[kind] ?? kind} ${share < 0.1 ? (share * 100).toFixed(1) : Math.round(share * 100)}%`,
    }))
}

/** Square that holds a whole journey, with some room around it. */
export function boxAround(
  earth: EarthCore,
  places: { lat: number; lon: number }[],
  size: number | null,
): { center: { x: number; z: number }; size: number } {
  const at = places.map((p) => earth.frame.toWorld(p.lat, p.lon))
  const xs = at.map((p) => p.x)
  const zs = at.map((p) => p.z)
  const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs))
  return { center, size: size ?? (places.length === 1 ? 20_000 : Math.max(20_000, span * 1.15)) }
}

export const totalLength = (places: { lat: number; lon: number }[]) =>
  places.slice(1).reduce((sum, p, i) => sum + geoDistance(places[i], p), 0)
