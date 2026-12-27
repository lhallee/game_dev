import type { Vector3 } from 'three'
import type { LandService } from './module.ts'

export interface LatLon {
  /** Degrees. North and east are positive. */
  lat: number
  lon: number
}

/**
 * Maps the round Earth onto the game's flat coordinates at true scale:
 * +X is east and -Z is north along the frame's axis, in meters.
 */
export interface GeoFrame {
  toWorld(lat: number, lon: number): { x: number; z: number }
  toGeo(x: number, z: number): LatLon
  /** Yaw of true north at a point. Zero on the axis, small nearby. The compass and the sun use it. */
  northAt(x: number, z: number): number
  /** Meters in the world per true meter at a point. Stays within a tenth of a percent of 1 near the axis. */
  scaleAt(x: number, z: number): number
}

/** What the ground is made of. Drives texturing, footsteps, dust, and what grows. */
export type GroundKind =
  | 'grass'
  | 'meadow'
  | 'forest'
  | 'needles'
  | 'moss'
  | 'dirt'
  | 'mud'
  | 'sand'
  | 'pebbles'
  | 'rock'
  | 'scree'
  | 'snow'
  | 'ice'
  | 'marsh'
  | 'reed'
  | 'crops'
  | 'road'
  | 'cobble'
  | 'tundra'
  | 'desert'
  | 'ash'

export interface GroundSample {
  /** Meters above sea level. */
  height: number
  /** Water surface height, or null where it's dry. */
  water: number | null
  kind: GroundKind
  /** 0..1 */
  treeCover: number
  /** Rise over run. */
  slope: number
}

/**
 * The land the game happens on, wherever it comes from: the real Earth in some
 * year, or noise. Gameplay asks it questions; it never needs to know the source.
 */
export interface Land {
  /** Null for invented worlds. */
  readonly frame: GeoFrame | null
  /** Ground height. NaN where nothing has loaded yet, and rough until the finest data is in, so await `load` before trusting it somewhere new. */
  heightAt(x: number, z: number): number
  normalAt(x: number, z: number, out?: Vector3): Vector3
  waterAt(x: number, z: number): number | null
  sampleAt(x: number, z: number): GroundSample
  /** Load full detail around a point: heights, collision, and everything placed there. */
  load(x: number, z: number, radius: number): Promise<void>
}

declare module '@gf/core' {
  interface ServiceMap {
    land: LandService
  }
}
