import { luminance, mix, type N, saturate, vec3 } from './tsl.ts'

/**
 * Sunlight that comes through foliage from behind, for `SurfaceTraits.translucency`.
 * Leaves filter light and never add any, so it keeps the color of the leaf,
 * a little warmer and paler, and can't outshine the same leaf lit from the front.
 *
 * `facing` is how squarely the surface faces the sun, -1..1, and `reaches` is
 * the share of sunlight that gets there past everything in the way, 0..1. Give
 * `wrap` the material's own.
 */
export function lightThroughLeaves(color: N, facing: N, reaches: N, wrap: number): N {
  // A leaf sends light on or back, not both.
  const behind = saturate(facing.add(wrap).div(0.9)).oneMinus()
  return mix(color, vec3(luminance(color)), 0.25)
    .mul(vec3(1.2, 1.05, 0.86))
    .mul(reaches)
    .mul(behind)
}
