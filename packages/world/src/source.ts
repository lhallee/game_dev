import type { GeoFrame, GroundKind } from './types.ts'

/** Every ground kind, in the order tiles store them. */
export const GROUND_KINDS = [
  'grass',
  'meadow',
  'forest',
  'needles',
  'moss',
  'dirt',
  'mud',
  'sand',
  'pebbles',
  'rock',
  'scree',
  'snow',
  'ice',
  'marsh',
  'reed',
  'crops',
  'road',
  'cobble',
  'tundra',
  'desert',
  'ash',
] as const satisfies readonly GroundKind[]

/** Deep enough to mean "no water here". */
export const DRY = -1e6

/**
 * A square of land. Grids are `cells + 1` samples per side, row by row from -Z
 * to +Z, each row from -X to +X, and include both edges so neighbors share samples.
 */
export interface LandTile {
  /** World coordinates of the -X, -Z corner. */
  x: number
  z: number
  /** Meters per side. */
  size: number
  cells: number
  /** Meters above sea level. */
  heights: Float32Array
  /** Water surface height, or `DRY`. */
  water: Float32Array
  /** Index into `GROUND_KINDS`. */
  kinds: Uint8Array
  /** Tree cover, 0..255. */
  trees: Uint8Array
  /** Wetness and nearness to water, 0..255. */
  moisture: Uint8Array
}

/** A thing placed on the land by its source: a village, a road, a landmark. */
export interface LandFeature {
  id: string
  kind: 'settlement' | 'road' | 'river' | 'landmark' | 'field' | 'wall' | 'building'
  name: string
  /** World coordinates. One point for places, many for roads and rivers. */
  points: { x: number; z: number }[]
  /** Radius of a settlement, width of a road, or diameter of a circle around a building, in meters. */
  size: number
  /** Era-specific details: culture, population, building styles. */
  data: Record<string, unknown>
}

/**
 * Where land comes from. `earthSource` is the real planet in a chosen year and
 * `noiseSource` is an invented place. The terrain renderer, physics, and
 * scatter only ever see this interface.
 */
export interface LandSource {
  readonly frame: GeoFrame | null
  /** Radius of planet curvature for the horizon, in meters. */
  readonly planetRadius: number
  /** Produce a square at a level of detail. The same request always gives the same answer. */
  tile(x: number, z: number, size: number, cells: number, signal?: AbortSignal): Promise<LandTile>
  /** Places and lines that touch a rectangle. */
  features(minX: number, minZ: number, maxX: number, maxZ: number): Promise<LandFeature[]>
  dispose?(): void
}
