import { type FracturePattern, patternOf } from './fracture.ts'
import type { StructureMaterial } from './structure-types.ts'

/** How a building material behaves when something hits it. */
export interface MaterialStrength {
  /** Kilograms per cubic meter. */
  density: number
  /** Energy that pulls one square meter of joint apart, in joules. Sets how hard a blow it takes to knock a piece loose. */
  joint: number
  /** Steady stress a joint carries before it gives, in pascals: pulled apart, slid sideways, and pressed together. */
  tension: number
  shear: number
  compression: number
  /** Speed of a blow that breaks a piece half a meter across, in m/s. Larger pieces break at lower speeds. */
  shatter: number
  /** Pieces it breaks into at that speed. Harder blows make more. */
  pieces: number
  pattern: FracturePattern
  friction: number
  restitution: number
  /** How readily it burns, 0..1. */
  burns: number
  /** How much frost weakens it, 0..1. */
  freezes: number
  /** How much water weakens it, 0..1. */
  soaks: number
}

const m = (
  density: number,
  joint: number,
  [tension, shear, compression]: [number, number, number],
  [shatter, pieces]: [number, number],
  [friction, restitution]: [number, number],
  [burns, freezes, soaks]: [number, number, number],
) => ({
  density,
  joint,
  tension: tension * 1e6,
  shear: shear * 1e6,
  compression: compression * 1e6,
  shatter,
  pieces,
  friction,
  restitution,
  burns,
  freezes,
  soaks,
})

/**
 * Tuned for spectacle at the game's scale rather than copied from an
 * engineering table. Real stone can carry fifty times its own tower. Here it
 * carries about twice, so that losing a third of its base brings it down.
 * Games may change these numbers.
 */
export const materialStrength: Record<StructureMaterial, MaterialStrength> = {
  //            kg/m³   J/m²    tension shear compression MPa   break at m/s, into   friction bounce   burns freezes soaks
  stone: { pattern: patternOf.stone, ...m(2300, 52e3, [0.2, 0.36, 1], [10, 5], [0.72, 0.06], [0, 0.65, 0]) },
  brick: { pattern: patternOf.brick, ...m(1800, 38e3, [0.16, 0.3, 0.8], [8, 5], [0.72, 0.06], [0, 0.6, 0.1]) },
  wood: { pattern: patternOf.wood, ...m(620, 260e3, [1.4, 1.2, 3], [19, 6], [0.6, 0.12], [1, 0.2, 0]) },
  thatch: { pattern: patternOf.thatch, ...m(140, 4e3, [0.03, 0.03, 0.2], [9, 6], [0.95, 0], [1, 0, 0.15]) },
  plaster: { pattern: patternOf.plaster, ...m(1100, 14e3, [0.1, 0.12, 0.5], [6, 11], [0.75, 0.03], [0.1, 0.5, 0.5]) },
  tile: { pattern: patternOf.tile, ...m(1700, 3e3, [0.03, 0.03, 0.6], [6.5, 4], [0.6, 0.1], [0, 0.7, 0]) },
  metal: { pattern: patternOf.metal, ...m(7000, 2.4e6, [12, 9, 30], [70, 3], [0.5, 0.18], [0, 0.35, 0]) },
  glass: { pattern: patternOf.glass, ...m(2500, 1.5e3, [0.1, 0.1, 3], [2.5, 16], [0.4, 0.1], [0, 0.5, 0]) },
  ice: { pattern: patternOf.ice, ...m(910, 11e3, [0.12, 0.18, 0.7], [6, 7], [0.12, 0.08], [0.4, 0, 0]) },
  earth: { pattern: patternOf.earth, ...m(1500, 9e3, [0.04, 0.07, 0.4], [5, 9], [0.9, 0], [0, 0.3, 0.8]) },
  cloth: { pattern: patternOf.cloth, ...m(220, 22e3, [0.4, 0.4, 0.4], [30, 3], [0.8, 0], [0.9, 0.2, 0]) },
}
