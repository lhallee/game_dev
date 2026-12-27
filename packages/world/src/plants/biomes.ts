import type { BuiltInPlant } from '@gf/procgen/flora/library'
import type { PlantSeason } from '@gf/procgen/flora/species'
import type { GroundKind } from '../types.ts'

/** A species and where in a biome it likes to be. */
export interface BiomePlant {
  species: BuiltInPlant | (string & {})
  /** Share of its layer, relative to the others. */
  share: number
  /** Range of moisture it wants, 0 dry to 1 wet. */
  moisture?: [number, number]
  /** Range of height above sea level, in meters. */
  altitude?: [number, number]
  /** Steepest ground it holds on to, as rise over run. */
  slope?: number
  /** 1 only at the edge of woods, -1 only deep inside, 0 anywhere. */
  edge?: number
  /** How strongly it gathers in patches, 0..1, and how wide those are in meters. */
  patchy?: number
  patch?: number
  /** Size range, against a grown plant. */
  scale?: [number, number]
  /** Meters above the water, lowest and highest. Negative stands in water. */
  shore?: [number, number]
  /** Different shapes grown for it. More costs memory; fewer repeats more. */
  shapes?: number
}

/**
 * Plants of about the same size, spaced against each other. Bigger layers come
 * first, and smaller ones keep off their trunks.
 */
export interface BiomeLayer {
  name: string
  /** Meters between places where one could grow. */
  spacing: number
  /** Share of those places used where conditions are best, 0..1. */
  density: number
  /**
   * How it follows tree cover: 'cover' grows in proportion to it, 'shade' under
   * trees, 'open' away from them, 'edge' where woods end, 'any' ignores it.
   */
  light: 'cover' | 'shade' | 'open' | 'edge' | 'any'
  plants: BiomePlant[]
  /** Grow only on these kinds of ground. */
  on?: GroundKind[]
  /** Planted by people, in straight lines. */
  rows?: boolean
}

/** How grass looks in a biome. */
export interface BiomeGrass {
  /** Share of open ground covered, 0..1. */
  amount: number
  /** Blade height against the default. */
  tall: number
  /** 0 lush, 1 straw. */
  dry: number
  flowers: number
  /** What's left of it under closed woods, 0..1. */
  shade?: number
}

/** What grows somewhere. Plain data: copy one and change it to invent a place. */
export interface Biome {
  name: string
  layers: BiomeLayer[]
  grass: BiomeGrass
  /** Natural openings in the woods: the share of ground they take and their width in meters. */
  clearings?: { share: number; size: number }
  /** Overrides the season for this biome, for places without a winter. */
  season?: PlantSeason
}

const registry = new Map<string, Biome>()

/**
 * Add a biome, or replace one.
 *
 *   defineBiome({ ...biomeOf('boreal'), name: 'haunted pines', clearings: { share: 0.3, size: 30 } })
 */
export function defineBiome(b: Biome): Biome {
  registry.set(b.name, b)
  return b
}
export function biomeOf(name: BuiltInBiome | (string & {})): Biome {
  const b = registry.get(name)
  if (!b) throw new Error(`No biome named "${name}". Known: ${[...registry.keys()].join(', ')}`)
  return b
}
export const biomeNames = (): string[] => [...registry.keys()]

export type BuiltInBiome =
  | 'temperate deciduous'
  | 'mixed'
  | 'boreal'
  | 'alpine'
  | 'coastal dune'
  | 'salt marsh'
  | 'wetland'
  | 'prairie'
  | 'savanna'
  | 'desert'
  | 'tropical'
  | 'mediterranean'
  | 'farmland'

// --- pieces that several biomes share ---

const deadwood: BiomeLayer = {
  name: 'deadwood',
  spacing: 15,
  density: 0.4,
  light: 'shade',
  plants: [
    { species: 'fallen log', share: 3, slope: 0.5 },
    { species: 'stump', share: 2 },
  ],
}

const woodlandFloor: BiomeLayer = {
  name: 'floor',
  spacing: 1.7,
  density: 0.62,
  light: 'shade',
  plants: [
    { species: 'fern', share: 6, moisture: [0.3, 1], patchy: 0.85, patch: 15, scale: [0.6, 1.25] },
    { species: 'leaf litter', share: 4, scale: [0.8, 1.3] },
    { species: 'broad leaves', share: 1.5, moisture: [0.45, 1], patchy: 0.8, patch: 9 },
    { species: 'ivy', share: 1, patchy: 0.9, patch: 11 },
    { species: 'red mushroom', share: 0.35, patchy: 0.8, patch: 7 },
    { species: 'brown mushroom', share: 0.5, patchy: 0.8, patch: 6 },
  ],
}

const meadowHerbs: BiomeLayer = {
  name: 'herbs',
  spacing: 1.9,
  density: 0.5,
  light: 'open',
  plants: [
    { species: 'tall grass', share: 5, patchy: 0.7, patch: 13, scale: [0.6, 1.1] },
    { species: 'daisy', share: 2.2, patchy: 0.9, patch: 12 },
    { species: 'queen anne lace', share: 1, patchy: 0.8, patch: 10 },
    { species: 'aster', share: 1.2, patchy: 0.9, patch: 11 },
    { species: 'goldenrod', share: 1.2, patchy: 0.9, patch: 12 },
    { species: 'clover', share: 1.4, patchy: 0.9, patch: 8 },
    { species: 'buttercup', share: 1.2, patchy: 0.9, patch: 9 },
  ],
}

const reedBeds: BiomeLayer = {
  name: 'reeds',
  spacing: 1.15,
  density: 0.85,
  light: 'any',
  plants: [
    { species: 'reeds', share: 3, shore: [-0.7, 0.2], patchy: 0.9, patch: 22, slope: 0.4 },
    { species: 'cattail', share: 2.4, shore: [-0.5, 0.15], patchy: 0.9, patch: 15, slope: 0.4 },
  ],
}

// --- the biomes ---

defineBiome({
  name: 'temperate deciduous',
  clearings: { share: 0.16, size: 70 },
  grass: { amount: 0.95, tall: 1, dry: 0.12, flowers: 0.45, shade: 0.3 },
  layers: [
    {
      name: 'canopy',
      spacing: 6.2,
      density: 0.95,
      light: 'cover',
      plants: [
        { species: 'oak', share: 4, moisture: [0.1, 0.8], patchy: 0.5, patch: 90 },
        { species: 'maple', share: 3.4, moisture: [0.3, 0.9], patchy: 0.55, patch: 80 },
        { species: 'beech', share: 2.6, moisture: [0.3, 0.8], edge: -0.6, patchy: 0.7, patch: 110 },
        { species: 'chestnut', share: 2.4, moisture: [0.1, 0.7], patchy: 0.5, patch: 100 },
        { species: 'elm', share: 1.2, moisture: [0.45, 1], patchy: 0.4, patch: 60 },
        { species: 'linden', share: 1, moisture: [0.3, 0.8] },
        { species: 'birch', share: 1.6, edge: 0.7, patchy: 0.85, patch: 45 },
        { species: 'dead tree', share: 0.18, shapes: 2 },
      ],
    },
    {
      name: 'understory',
      spacing: 5.4,
      density: 0.4,
      light: 'edge',
      plants: [
        { species: 'bush', share: 4, edge: 0.6, scale: [0.6, 1.3] },
        { species: 'holly', share: 1.2, edge: -0.2, scale: [0.6, 1.1] },
        { species: 'rhododendron', share: 1.4, moisture: [0.4, 1], patchy: 0.9, patch: 40 },
        { species: 'maple', share: 1, scale: [0.18, 0.4] },
        { species: 'beech', share: 0.8, edge: -0.4, scale: [0.15, 0.35] },
      ],
    },
    deadwood,
    reedBeds,
    woodlandFloor,
    meadowHerbs,
  ],
})

defineBiome({
  name: 'mixed',
  clearings: { share: 0.14, size: 60 },
  grass: { amount: 0.9, tall: 0.95, dry: 0.16, flowers: 0.35, shade: 0.25 },
  layers: [
    {
      name: 'canopy',
      spacing: 5.8,
      density: 0.95,
      light: 'cover',
      plants: [
        { species: 'white pine', share: 2.2, moisture: [0, 0.7], patchy: 0.75, patch: 90 },
        { species: 'hemlock', share: 2.4, moisture: [0.4, 1], edge: -0.6, patchy: 0.8, patch: 80 },
        { species: 'maple', share: 2.6, patchy: 0.7, patch: 90 },
        { species: 'oak', share: 1.8, moisture: [0, 0.6], patchy: 0.7, patch: 100 },
        { species: 'beech', share: 1.6, edge: -0.5, patchy: 0.7, patch: 80 },
        { species: 'birch', share: 2, edge: 0.6, patchy: 0.8, patch: 45 },
        { species: 'spruce', share: 1.2, moisture: [0.4, 1], patchy: 0.7, patch: 60 },
        { species: 'dead tree', share: 0.16, shapes: 2 },
      ],
    },
    {
      name: 'understory',
      spacing: 5.2,
      density: 0.38,
      light: 'edge',
      plants: [
        { species: 'bush', share: 3, edge: 0.6, scale: [0.5, 1.2] },
        { species: 'spruce', share: 1.4, scale: [0.12, 0.34] },
        { species: 'hemlock', share: 1.2, edge: -0.4, scale: [0.12, 0.3] },
        { species: 'rhododendron', share: 1.2, moisture: [0.4, 1], patchy: 0.9, patch: 36 },
        { species: 'juniper', share: 0.8, edge: 0.5 },
      ],
    },
    deadwood,
    reedBeds,
    woodlandFloor,
    meadowHerbs,
  ],
})

defineBiome({
  name: 'boreal',
  clearings: { share: 0.12, size: 80 },
  grass: { amount: 0.6, tall: 0.75, dry: 0.3, flowers: 0.2, shade: 0.12 },
  layers: [
    {
      name: 'canopy',
      spacing: 4.6,
      density: 0.97,
      light: 'cover',
      plants: [
        { species: 'spruce', share: 5, patchy: 0.5, patch: 110 },
        { species: 'fir', share: 3.2, moisture: [0.3, 1], patchy: 0.6, patch: 80 },
        { species: 'white pine', share: 1.4, moisture: [0, 0.55], patchy: 0.8, patch: 90 },
        { species: 'aspen', share: 1.4, edge: 0.6, patchy: 0.92, patch: 55 },
        { species: 'birch', share: 1.1, edge: 0.6, patchy: 0.85, patch: 40 },
        { species: 'dead tree', share: 0.24, shapes: 2 },
      ],
    },
    {
      name: 'understory',
      spacing: 4.6,
      density: 0.36,
      light: 'edge',
      plants: [
        { species: 'spruce', share: 2.4, scale: [0.1, 0.36] },
        { species: 'fir', share: 1.6, scale: [0.1, 0.34] },
        { species: 'juniper', share: 1.4, edge: 0.6 },
        { species: 'bush', share: 0.8, edge: 0.6, scale: [0.4, 0.8] },
      ],
    },
    deadwood,
    reedBeds,
    {
      name: 'floor',
      spacing: 1.6,
      density: 0.6,
      light: 'any',
      plants: [
        { species: 'blueberry', share: 5, patchy: 0.75, patch: 14 },
        { species: 'fern', share: 2.4, moisture: [0.45, 1], patchy: 0.9, patch: 14, scale: [0.6, 1.1] },
        { species: 'heather', share: 2, edge: 0.6, patchy: 0.85, patch: 18 },
        { species: 'red mushroom', share: 0.35, edge: -0.4, patchy: 0.8, patch: 8 },
        { species: 'brown mushroom', share: 0.4, edge: -0.4, patchy: 0.8, patch: 7 },
      ],
    },
  ],
})

defineBiome({
  name: 'alpine',
  clearings: { share: 0.4, size: 90 },
  grass: { amount: 0.75, tall: 0.5, dry: 0.28, flowers: 0.9, shade: 0.4 },
  layers: [
    {
      name: 'canopy',
      spacing: 5,
      density: 0.8,
      light: 'cover',
      plants: [
        { species: 'fir', share: 4, slope: 1.1, scale: [0.45, 0.95] },
        { species: 'spruce', share: 4, slope: 1.1, scale: [0.4, 0.95], patchy: 0.5, patch: 60 },
        { species: 'cedar', share: 1, slope: 1.2, scale: [0.5, 0.9] },
        { species: 'dead tree', share: 0.4, scale: [0.4, 0.8], shapes: 2 },
      ],
    },
    {
      name: 'krummholz',
      spacing: 3.6,
      density: 0.42,
      light: 'edge',
      plants: [
        { species: 'juniper', share: 4, slope: 1.2 },
        { species: 'spruce', share: 1.4, scale: [0.08, 0.2], slope: 1.2 },
        { species: 'rhododendron', share: 1.4, scale: [0.4, 0.7], patchy: 0.9, patch: 26 },
      ],
    },
    {
      name: 'herbs',
      spacing: 1.7,
      density: 0.5,
      light: 'open',
      plants: [
        { species: 'heather', share: 2.4, patchy: 0.8, patch: 14, slope: 1.1 },
        { species: 'lupine', share: 1.8, patchy: 0.92, patch: 16 },
        { species: 'bluebell', share: 1.4, patchy: 0.9, patch: 9 },
        { species: 'buttercup', share: 1.6, patchy: 0.9, patch: 11 },
        { species: 'aster', share: 1.2, patchy: 0.9, patch: 10 },
      ],
    },
  ],
})

defineBiome({
  name: 'coastal dune',
  grass: { amount: 0.42, tall: 0.95, dry: 0.55, flowers: 0.12, shade: 0.5 },
  layers: [
    {
      name: 'canopy',
      spacing: 6.5,
      density: 0.6,
      light: 'cover',
      plants: [
        { species: 'stone pine', share: 2.6, scale: [0.3, 0.6], shore: [1.5, 60] },
        { species: 'cedar', share: 2, scale: [0.35, 0.7], shore: [1.2, 60] },
        { species: 'dead tree', share: 0.4, scale: [0.4, 0.7], shapes: 2 },
      ],
    },
    {
      name: 'shrubs',
      spacing: 4.4,
      density: 0.3,
      light: 'any',
      plants: [
        { species: 'juniper', share: 2.6, shore: [1, 60] },
        { species: 'bush', share: 1.4, scale: [0.4, 0.8], shore: [1.4, 60], patchy: 0.7, patch: 25 },
        { species: 'driftwood', share: 0.8, shore: [0.15, 1.1], slope: 0.25 },
      ],
    },
    {
      name: 'dune grass',
      spacing: 1.05,
      density: 0.82,
      light: 'open',
      plants: [{ species: 'dune grass', share: 1, patchy: 0.8, patch: 19, shore: [0.7, 80], slope: 1.2 }],
    },
  ],
})

defineBiome({
  name: 'salt marsh',
  grass: { amount: 0.9, tall: 1.5, dry: 0.38, flowers: 0.08, shade: 0.6 },
  layers: [
    {
      name: 'canopy',
      spacing: 7.5,
      density: 0.5,
      light: 'cover',
      plants: [
        { species: 'cedar', share: 2.4, scale: [0.5, 0.9], shore: [0.5, 40] },
        { species: 'dead tree', share: 1, scale: [0.5, 0.9], shapes: 2 },
      ],
    },
    {
      name: 'marsh grass',
      spacing: 0.95,
      density: 0.9,
      light: 'open',
      plants: [
        { species: 'salt grass', share: 5, shore: [-0.35, 1.2], patchy: 0.4, patch: 20 },
        { species: 'reeds', share: 2, shore: [-0.5, 0.35], patchy: 0.95, patch: 34 },
        { species: 'cattail', share: 1, shore: [-0.4, 0.3], patchy: 0.95, patch: 18 },
      ],
    },
  ],
})

defineBiome({
  name: 'wetland',
  clearings: { share: 0.22, size: 50 },
  grass: { amount: 0.85, tall: 1.25, dry: 0.12, flowers: 0.25, shade: 0.45 },
  layers: [
    {
      name: 'canopy',
      spacing: 6.8,
      density: 0.85,
      light: 'cover',
      plants: [
        { species: 'cypress', share: 5, shore: [-1.1, 1.2], patchy: 0.4, patch: 70 },
        { species: 'willow', share: 2.2, shore: [0.05, 3], edge: 0.5 },
        { species: 'maple', share: 1.6, shore: [0.3, 60], moisture: [0.4, 1] },
        { species: 'elm', share: 0.8, shore: [0.3, 60] },
        { species: 'dead tree', share: 0.7, shore: [-1, 60], shapes: 3 },
      ],
    },
    {
      name: 'reeds',
      spacing: 1.1,
      density: 0.85,
      light: 'open',
      plants: [
        { species: 'reeds', share: 3, shore: [-0.7, 0.4], patchy: 0.85, patch: 24 },
        { species: 'cattail', share: 3, shore: [-0.6, 0.35], patchy: 0.85, patch: 17 },
        { species: 'broad leaves', share: 1.4, shore: [0, 1], patchy: 0.8, patch: 10 },
      ],
    },
    deadwood,
    {
      name: 'floor',
      spacing: 1.8,
      density: 0.55,
      light: 'any',
      plants: [
        { species: 'fern', share: 4, shore: [0.12, 60], patchy: 0.7, patch: 13 },
        { species: 'broad leaves', share: 2, shore: [0.05, 60], patchy: 0.7, patch: 9 },
        { species: 'tall grass', share: 2, shore: [0.05, 60], patchy: 0.6, patch: 12 },
      ],
    },
  ],
})

defineBiome({
  name: 'prairie',
  grass: { amount: 1, tall: 1.6, dry: 0.3, flowers: 0.7, shade: 0.7 },
  layers: [
    {
      name: 'canopy',
      spacing: 9,
      density: 0.6,
      light: 'cover',
      plants: [
        { species: 'oak', share: 3, scale: [0.6, 1], patchy: 0.6, patch: 120 },
        { species: 'elm', share: 1.4, moisture: [0.5, 1], scale: [0.6, 0.95] },
        { species: 'willow', share: 1.4, moisture: [0.7, 1] },
      ],
    },
    reedBeds,
    {
      name: 'herbs',
      spacing: 1.7,
      density: 0.62,
      light: 'open',
      plants: [
        { species: 'tall grass', share: 7, patchy: 0.5, patch: 17, scale: [0.8, 1.35] },
        { species: 'goldenrod', share: 1.6, patchy: 0.92, patch: 16 },
        { species: 'aster', share: 1.2, patchy: 0.92, patch: 13 },
        { species: 'lupine', share: 1.2, patchy: 0.94, patch: 20 },
        { species: 'poppy', share: 0.8, patchy: 0.95, patch: 15 },
        { species: 'queen anne lace', share: 1, patchy: 0.85, patch: 12 },
      ],
    },
    {
      name: 'shrubs',
      spacing: 11,
      density: 0.22,
      light: 'any',
      plants: [{ species: 'bush', share: 1, scale: [0.4, 0.9], patchy: 0.8, patch: 60 }],
    },
  ],
})

defineBiome({
  name: 'savanna',
  season: 'summer',
  grass: { amount: 0.9, tall: 1.3, dry: 0.72, flowers: 0.06, shade: 0.8 },
  layers: [
    {
      name: 'canopy',
      spacing: 11,
      density: 0.75,
      light: 'cover',
      plants: [
        { species: 'acacia', share: 6, scale: [0.7, 1.2], patchy: 0.4, patch: 90 },
        { species: 'baobab', share: 0.7, scale: [0.6, 1] },
        { species: 'fig', share: 0.8, moisture: [0.5, 1] },
        { species: 'dead tree', share: 0.4, shapes: 2 },
      ],
    },
    {
      name: 'shrubs',
      spacing: 6.5,
      density: 0.3,
      light: 'any',
      plants: [{ species: 'bush', share: 1, scale: [0.4, 0.9], patchy: 0.8, patch: 40 }],
    },
    {
      name: 'tussocks',
      spacing: 2,
      density: 0.55,
      light: 'open',
      plants: [{ species: 'tall grass', share: 1, patchy: 0.5, patch: 15, scale: [0.8, 1.5] }],
    },
  ],
})

defineBiome({
  name: 'desert',
  season: 'summer',
  grass: { amount: 0.1, tall: 0.6, dry: 0.95, flowers: 0.15, shade: 1 },
  layers: [
    {
      name: 'cacti',
      spacing: 8.5,
      density: 0.4,
      light: 'any',
      plants: [
        { species: 'saguaro', share: 2.4, scale: [0.5, 1.15], patchy: 0.6, patch: 130, slope: 0.7 },
        { species: 'dead tree', share: 0.3, scale: [0.3, 0.55], shapes: 2 },
        { species: 'palm', share: 1.6, moisture: [0.7, 1] },
      ],
    },
    {
      name: 'scrub',
      spacing: 3.3,
      density: 0.45,
      light: 'any',
      plants: [
        { species: 'sagebrush', share: 6, patchy: 0.6, patch: 32, scale: [0.6, 1.2] },
        { species: 'prickly pear', share: 1.6, patchy: 0.8, patch: 22 },
        { species: 'barrel cactus', share: 1.4, patchy: 0.8, patch: 18 },
      ],
    },
  ],
})

defineBiome({
  name: 'tropical',
  season: 'summer',
  clearings: { share: 0.07, size: 45 },
  grass: { amount: 0.8, tall: 1.2, dry: 0.02, flowers: 0.3, shade: 0.3 },
  layers: [
    {
      name: 'emergent',
      spacing: 17,
      density: 0.6,
      light: 'cover',
      plants: [{ species: 'kapok', share: 1, edge: -0.4 }],
    },
    {
      name: 'canopy',
      spacing: 6,
      density: 0.97,
      light: 'cover',
      plants: [
        { species: 'fig', share: 4, patchy: 0.4, patch: 60 },
        { species: 'palm', share: 2.6, edge: 0.5, patchy: 0.7, patch: 40 },
        { species: 'bamboo', share: 1.3, moisture: [0.4, 1], patchy: 0.95, patch: 45 },
      ],
    },
    {
      name: 'understory',
      spacing: 3.3,
      density: 0.6,
      light: 'any',
      plants: [
        { species: 'banana', share: 2.6, edge: 0.4, patchy: 0.6, patch: 22 },
        { species: 'tree fern', share: 2.4, moisture: [0.4, 1], edge: -0.3, patchy: 0.6, patch: 25 },
        { species: 'bush', share: 1.4, scale: [0.6, 1.3] },
      ],
    },
    deadwood,
    {
      name: 'floor',
      spacing: 1.5,
      density: 0.72,
      light: 'any',
      plants: [
        { species: 'broad leaves', share: 4, patchy: 0.4, patch: 9, scale: [1, 2.2] },
        { species: 'fern', share: 3.4, patchy: 0.5, patch: 12, scale: [0.8, 1.6] },
        { species: 'ivy', share: 1.4, patchy: 0.8, patch: 9 },
      ],
    },
  ],
})

defineBiome({
  name: 'mediterranean',
  clearings: { share: 0.3, size: 55 },
  grass: { amount: 0.75, tall: 0.75, dry: 0.6, flowers: 0.45, shade: 0.5 },
  layers: [
    {
      name: 'canopy',
      spacing: 7,
      density: 0.8,
      light: 'cover',
      plants: [
        { species: 'olive', share: 4, slope: 0.8, patchy: 0.5, patch: 70 },
        { species: 'stone pine', share: 2.4, patchy: 0.6, patch: 90 },
        { species: 'column cypress', share: 1.7, edge: 0.6, patchy: 0.8, patch: 35 },
        { species: 'oak', share: 1, moisture: [0.4, 1], scale: [0.5, 0.8] },
      ],
    },
    {
      name: 'maquis',
      spacing: 3.3,
      density: 0.46,
      light: 'edge',
      plants: [
        { species: 'sagebrush', share: 3, slope: 1.1 },
        { species: 'bush', share: 2, scale: [0.4, 0.9], slope: 1 },
        { species: 'juniper', share: 1.6, slope: 1.2 },
        { species: 'heather', share: 1.4, patchy: 0.7, patch: 18 },
      ],
    },
    {
      name: 'herbs',
      spacing: 1.9,
      density: 0.4,
      light: 'open',
      plants: [
        { species: 'tall grass', share: 3, patchy: 0.5, patch: 12, scale: [0.6, 1] },
        { species: 'poppy', share: 1.8, patchy: 0.94, patch: 17 },
        { species: 'daisy', share: 1, patchy: 0.9, patch: 9 },
      ],
    },
  ],
})

defineBiome({
  name: 'farmland',
  grass: { amount: 0.9, tall: 0.7, dry: 0.2, flowers: 0.5, shade: 0.5 },
  layers: [
    {
      name: 'canopy',
      spacing: 9,
      density: 0.7,
      light: 'cover',
      plants: [
        { species: 'oak', share: 3 },
        { species: 'elm', share: 2 },
        { species: 'linden', share: 2 },
        { species: 'willow', share: 1.2, moisture: [0.7, 1] },
      ],
    },
    {
      name: 'hedges',
      spacing: 3.2,
      density: 0.32,
      light: 'edge',
      plants: [
        { species: 'bush', share: 3 },
        { species: 'holly', share: 1 },
      ],
    },
    {
      name: 'crops',
      spacing: 0.95,
      density: 1,
      light: 'any',
      on: ['crops'],
      rows: true,
      plants: [
        { species: 'wheat', share: 4, patchy: 1, patch: 90, scale: [0.9, 1.1] },
        { species: 'green wheat', share: 2, patchy: 1, patch: 90, scale: [0.9, 1.1] },
        { species: 'maize', share: 3, patchy: 1, patch: 90, scale: [0.85, 1.1] },
        { species: 'cabbage', share: 1.4, patchy: 1, patch: 90, scale: [0.9, 1.15] },
      ],
    },
    reedBeds,
    meadowHerbs,
  ],
})
