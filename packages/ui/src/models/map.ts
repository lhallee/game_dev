import { type Signal, signal } from '@preact/signals'

export interface MapMarker {
  id: string
  /** World coordinates, in meters. +X is east and -Z is north. */
  x: number
  z: number
  icon: string
  name: string
  text?: string
  kind: 'place' | 'quest' | 'waypoint' | 'shop' | 'danger' | 'camp' | 'note'
  /** Places the player has only heard of are drawn faintly. */
  known?: boolean
  /** Can fast travel here. */
  travel?: boolean
  /** Larger places keep their names when zoomed out. 0 village, 1 town, 2 city, 3 region. */
  rank?: number
}

/** A square of land for the cartographer: `(cells + 1)²` samples, rows from north to south. */
export interface MapPatch {
  cells: number
  /** Meters above sea level. */
  heights: ArrayLike<number>
  /** Greater than 0 where there is water. */
  water: ArrayLike<number>
  /** Tree cover, 0..1. */
  trees: ArrayLike<number>
}

/** Where the map gets its terrain. Usually a few lines around `land.sampleAt` or a `LandSource`. */
export type MapTerrain = (x: number, z: number, size: number, cells: number) => MapPatch | Promise<MapPatch>

export interface MapLine {
  id: string
  kind: 'road' | 'trail' | 'river' | 'border' | 'route'
  points: { x: number; z: number }[]
}

export interface MapModel {
  terrain: Signal<MapTerrain | null>
  markers: Signal<MapMarker[]>
  lines: Signal<MapLine[]>
  player: Signal<{ x: number; z: number /** Degrees clockwise from north. */; heading: number } | null>
  /** The journey: where it has been and where it leads. `done` is how many points are behind the player. */
  route: Signal<{ points: { x: number; z: number }[]; done: number } | null>
  /** Has the player been here? Null shows everything. */
  explored: Signal<((x: number, z: number) => boolean) | null>
  /** Bump when `explored` would answer differently. */
  exploredVersion: Signal<number>
  bounds: Signal<{ x: number; z: number; w: number; h: number }>
  region: Signal<string>
  /** Latitude and longitude for the readout, for maps of real places. */
  toGeo: Signal<((x: number, z: number) => { lat: number; lon: number }) | null>
  actions: {
    setWaypoint(at: { x: number; z: number } | null): void
    travel(marker: string): void
  }
}

export const createMapModel = (): MapModel => ({
  terrain: signal(null),
  markers: signal([]),
  lines: signal([]),
  player: signal(null),
  route: signal(null),
  explored: signal(null),
  exploredVersion: signal(0),
  bounds: signal({ x: -2000, z: -2000, w: 4000, h: 4000 }),
  region: signal(''),
  toGeo: signal(null),
  actions: {
    setWaypoint: () => console.warn('Nothing is connected to map.setWaypoint yet'),
    travel: () => console.warn('Nothing is connected to map.travel yet'),
  },
})
