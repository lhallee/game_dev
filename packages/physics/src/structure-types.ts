import type { Shape } from './service.ts'

/** What a piece is made of. Decides its weight, strength, sound, and dust. */
export type StructureMaterial = 'stone' | 'brick' | 'wood' | 'thatch' | 'plaster' | 'tile' | 'metal' | 'glass' | 'ice' | 'earth' | 'cloth'

/**
 * One part of something that can come apart: a stone, a beam, a roof panel.
 * Coordinates are relative to the structure's base.
 */
export interface StructurePiece {
  /** Convex collision shape. */
  shape: Shape
  position: [number, number, number]
  quaternion: [number, number, number, number]
  /** Cubic meters. */
  volume: number
  material: StructureMaterial
  /** Rests on the ground and holds up everything bonded above it. */
  anchored?: boolean
}

/**
 * A breakable object: a building, a wall, a statue, a cart. Its mesh is drawn
 * whole. A per-vertex `piece` attribute says which piece each vertex belongs
 * to, so any piece can move on its own without a separate draw call.
 */
export interface StructurePlan {
  pieces: StructurePiece[]
  /** Which pieces hold on to each other, and the contact area in square meters. Larger areas are stronger. */
  bonds: StructureBond[]
}

export interface StructureBond {
  a: number
  b: number
  area: number
  /** Middle of the contact, and its direction from `a` to `b`. Worked out from the shapes if left out. */
  at?: [number, number, number]
  normal?: [number, number, number]
}
