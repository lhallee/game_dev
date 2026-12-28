import type { WorldDef } from '@gf/kit'
import { noiseSource } from '@gf/world'

/**
 * Where and when the game takes place. This land is made up. For a real place
 * in any year, `pnpm new-game my-game --place "Lofoten, Norway" --year 1890`
 * writes this file, and docs/WORLD.md says what else it can hold.
 */
export const world: WorldDef = {
  land: noiseSource({ preset: 'fjords', seed: 1 }),
  hour: 7.5,
  facing: 70,
  plants: 'temperate deciduous',
  weather: 'fair',
  towns: { style: 'cottage' },
  roads: [{ id: 'old-road', name: 'The Old Road', through: ['hollowmere', 'old-road', 'bell-hill'] }],
}

/**
 * Where the story happens, in meters: +x is east and +z is south. Everything
 * else counts from these. `pnpm world sites` finds good spots.
 */
export const spots = {
  // Level ground with a view over the water.
  village: [-3072, 2048],
  // Halfway up, where the woods close in.
  road: [-2690, 1945],
  // A level shoulder above the valley.
  hill: [-2256, 1824],
} as const
