import { hashString } from '@gf/core'
import { Color } from 'three'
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
  /**
   * What stands between the ground below it and the sky: how high it begins and
   * how far it spreads, in meters, how much it hides, 0..1, and whether light
   * comes through green, 1, gold, -1, or as it was, 0. Null for low plants.
   */
  crown: { from: number; reach: number; hides: number; green: number } | null
  use: PlantUse
}

export function plantBody(sp: Species, season: PlantSeason, { height, girth, clear, center, radius }: Built): PlantBody {
  const solid = sp.solid && girth > 0
  const leaves = SHADY.has(sp.form.kind) ? shareOfLeaves(sp, season) : 0
  return {
    species: sp,
    season,
    height,
    girth,
    radius,
    // Under a high crown, only the bare trunk is in the way.
    collider: solid ? { radius: girth * 1.15, height: clear > 2 ? clear : height } : null,
    crown:
      height > 3 && SHADY.has(sp.form.kind)
        ? {
            from: clear,
            reach: Math.sqrt(Math.max(1, (radius / 1.07) ** 2 - center[1] ** 2)),
            hides: BRANCHES + (1 - BRANCHES) * leaves,
            green: leaves * greenOf(sp, season),
          }
        : null,
    use: sp.use,
  }
}

const SHADY = new Set<Species['form']['kind']>(['tree', 'conifer', 'fronds', 'stems'])
/** Bare branches keep out this share of what they would with leaves. */
const BRANCHES = 0.22
function shareOfLeaves(sp: Species, season: PlantSeason): number {
  const look = seasonLook(sp, season)
  return look ? (look.leaves ?? 1) : 0
}
/** From the color of the leaves: 1 where green rules, -1 where red does. */
function greenOf(sp: Species, season: PlantSeason): number {
  const look = seasonLook(sp, season)
  if (!look) return 0
  const { r, g } = tmpColor.set(look.base)
  return Math.max(-1, Math.min(1, ((g - r) / Math.max(g, r, 1e-3)) * 2.2))
}
const tmpColor = new Color()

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
