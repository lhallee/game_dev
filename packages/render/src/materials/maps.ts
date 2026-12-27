import type * as THREE from 'three/webgpu'

/**
 * The textures that make up one physical material. `@gf/procgen` bakes these
 * from noise, and `pnpm assets` imports downloaded ones into the same shape.
 */
export interface SurfaceMaps {
  name: string
  /** Meters covered by one repeat. Must divide ORIGIN_TILE (a power of two up to 4096) if used with world-space mapping. */
  size: number
  /** sRGB color. Alpha is opacity, for leaves and fences. */
  albedo: THREE.Texture
  /** Tangent-space normals, +Y up. */
  normal: THREE.Texture
  /** R ambient occlusion, G roughness, B metalness, A height 0..1. */
  orm: THREE.Texture
  /** Depth of the height map in meters, from lowest to highest point. */
  relief: number
}

/** Many materials stacked as texture arrays, so terrain can blend dozens in one draw. All share one resolution. */
export interface SurfaceMapStack {
  names: string[]
  /** Repeat size in meters, per layer. */
  sizes: number[]
  reliefs: number[]
  albedo: THREE.DataArrayTexture | THREE.Texture
  normal: THREE.DataArrayTexture | THREE.Texture
  orm: THREE.DataArrayTexture | THREE.Texture
}
