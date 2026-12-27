import { DEG } from '@gf/core'
import type { LatLon } from '../types.ts'

/**
 * Web Mercator, the square tiling that elevation services use. Positions are
 * fractions of the world: u runs 0..1 east from 180 W, v runs 0..1 south from 85 N.
 */
export const TILE = 256

export const mercU = (lon: number) => lon / 360 + 0.5
export function mercV(lat: number) {
  const s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * DEG)
  return 0.5 - Math.atanh(s) / (2 * Math.PI)
}
export const mercToGeo = (u: number, v: number): LatLon => ({
  lat: Math.asin(Math.tanh((0.5 - v) * 2 * Math.PI)) / DEG,
  lon: (u - 0.5) * 360,
})

/** Meters on the ground covered by one pixel at a zoom level and latitude. */
export const pixelSize = (zoom: number, lat: number) => (40075016.686 * Math.cos(lat * DEG)) / (TILE * 2 ** zoom)

/** The coarsest zoom whose pixels are no larger than `spacing` meters. */
export const zoomFor = (spacing: number, lat: number) => Math.ceil(Math.log2(pixelSize(0, lat) / spacing) - 0.05)
