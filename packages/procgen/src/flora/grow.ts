import { hashString } from '@gf/core'
import { type BuildOptions, type Built, buildConifer, buildFronds, buildStems, buildTree } from './build.ts'
import { bakeDepth } from './depth.ts'
import type { LeafLook } from './look.ts'
import { buildCactus, buildLog, buildMushrooms, buildPatch, buildStump } from './small.ts'
import './library.ts'
import { type PlantSeason, type PlantUse, type Species, seasonLook } from './species.ts'

export { speciesOf } from './species.ts'

export interface GrowOptions {
  seed?: number
  /** 0 is a sapling, 1 is grown. */
  age?: number
  season?: PlantSeason
  /** Snow resting on it, 0..1, on top of the weather's. */
  snow?: number
  /** Ivy climbing the trunk, 0..1. */
  ivy?: number
}

/** What a grown plant is to the rules of a game: how big, how solid, what it's good for. */
export interface PlantBody {
  species: Species
  season: PlantSeason
  height: number
  /** Trunk radius at chest height. 0 for plants you can walk through. */
  girth: number
  radius: number
  /** An upright capsule from the ground, or null if it doesn't block. */
  collider: { radius: number; height: number } | null
  use: PlantUse
}

export function plantBody(sp: Species, season: PlantSeason, { height, girth, clear, radius }: Built): PlantBody {
  const solid = sp.solid && girth > 0
  return {
    species: sp,
    season,
    height,
    girth,
    radius,
    // Under a high crown, only the bare trunk is in the way.
    collider: solid ? { radius: girth * 1.15, height: clear > 2 ? clear : height } : null,
    use: sp.use,
  }
}

/** Pure geometry for a species, without materials or a GPU. */
export function buildPlant(sp: Species, o: GrowOptions = {}): Built & { look: LeafLook | null } {
  const built = shape(sp, o)
  bakeDepth(built)
  return built
}

function shape(sp: Species, o: GrowOptions): Built & { look: LeafLook | null } {
  const { seed = 1, age = 1, season = 'summer', snow = 0, ivy = 0 } = o
  const look = seasonLook(sp, season)
  const b: BuildOptions = {
    seed: hashString(`${sp.name}:${seed}`),
    age,
    foliage: look ? (look.foliage ?? sp.leaf.foliage) : null,
    leaves: look ? (look.leaves ?? 1) : 0,
    snow,
    ivy,
  }
  const f = sp.form
  switch (f.kind) {
    case 'tree':
      return { ...buildTree(sp, f, b), look }
    case 'conifer':
      return { ...buildConifer(sp, f, b), look }
    case 'fronds':
      return { ...buildFronds(sp, f, b), look }
    case 'stems':
      return { ...buildStems(sp, f, b), look }
    case 'patch':
      return { ...buildPatch(sp, f, b), look }
    case 'cactus':
      return { ...buildCactus(sp, f, b), look }
    case 'mushrooms':
      return { ...buildMushrooms(sp, f, b), look }
    case 'log':
      return { ...buildLog(sp, f, b), look }
    case 'stump':
      return { ...buildStump(sp, b), look }
  }
}
