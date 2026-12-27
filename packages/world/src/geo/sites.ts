import { clamp, lerp, saturate, smoothstep } from '@gf/core'
import type { BuiltInBiome } from '../plants/biomes.ts'
import type { GeoFrame, GroundKind } from '../types.ts'
import type { Climate, ClimateAnomaly, ClimateBiome, SnowProfile } from './climate.ts'
import { anomalyAt, type Era } from './era.ts'

/** What grows at one elevation if people leave it alone. */
export interface Site {
  biome: ClimateBiome
  /** Share of the ground under trees, 0..1. */
  trees: number
  /** Share of those trees that are conifers. */
  conifers: number
  /** Snow that outlasts the summer, in meters. */
  lasting: number
  /** Share of open ground under snow on the chosen date. */
  snow: number
  /** Rain against what the air could dry up. */
  wetness: number
  /** Ground between the trees. */
  open: GroundKind
}

const BASE = -500
const STEP = 200
const BANDS = 48

const TREES: Record<ClimateBiome, number> = {
  ice: 0,
  tundra: 0.01,
  alpine: 0.02,
  boreal: 0.9,
  'mixed-forest': 0.95,
  'broadleaf-forest': 0.95,
  'oceanic-forest': 0.88,
  'temperate-rainforest': 0.92,
  'subtropical-forest': 0.92,
  mediterranean: 0.5,
  steppe: 0.05,
  'semi-desert': 0.012,
  desert: 0.001,
  savanna: 0.2,
  'dry-forest': 0.7,
  rainforest: 0.98,
}
const OPEN: Record<ClimateBiome, GroundKind> = {
  ice: 'ice',
  tundra: 'tundra',
  alpine: 'meadow',
  boreal: 'moss',
  'mixed-forest': 'meadow',
  'broadleaf-forest': 'meadow',
  'oceanic-forest': 'grass',
  'temperate-rainforest': 'grass',
  'subtropical-forest': 'meadow',
  mediterranean: 'grass',
  steppe: 'grass',
  'semi-desert': 'desert',
  desert: 'desert',
  savanna: 'grass',
  'dry-forest': 'grass',
  rainforest: 'meadow',
}

/** Climate and natural plant cover around one point, for every elevation. */
export class SiteTable {
  readonly bands: Site[]

  constructor(climate: Climate, lat: number, lon: number, anomaly: ClimateAnomaly, season: number | null) {
    // Average years decide whether trees grow. The date only decides what's white today.
    const yearly = climate.snow(lat, lon, 0.1, anomaly)
    const today: SnowProfile | null = season === null ? null : climate.snow(lat, lon, season, anomaly)
    const last = climate.snow(lat, lon, lat >= 0 ? 0.68 : 0.18, anomaly)
    this.bands = Array.from({ length: BANDS }, (_, i) => {
      const e = BASE + i * STEP
      const y = climate.year(lat, lon, e, anomaly)
      // Trees thin out over the last few hundred meters below their limit instead of stopping at a line.
      const warm = smoothstep(5.8, 8, y.growingMean) * smoothstep(85, 125, y.growingDays)
      const cold = clamp(smoothstep(12.5, 9, y.growingMean) + smoothstep(-6, -14, y.coldest) * 0.8, 0, 1)
      const forest = y.biome === 'tundra' || y.biome === 'alpine' ? TREES[y.biome] + 0.25 * warm : TREES[y.biome] * lerp(0.3, 1, warm)
      const mild =
        y.biome === 'temperate-rainforest'
          ? 0.75
          : y.biome === 'subtropical-forest' || y.biome === 'mediterranean'
            ? 0.4
            : y.biome === 'rainforest'
              ? 0
              : 0.14
      return {
        biome: y.biome,
        trees: forest,
        conifers: Math.max(mild, cold),
        lasting: last.lasting(e),
        snow: today ? today.cover(e) * smoothstep(0.015, 0.12, today.depth(e)) : last.lasting(e) > 0.4 ? 1 : 0,
        wetness: Math.min(3, y.wetness),
        open: OPEN[y.biome],
      }
    })
    this.deepest = yearly.depth(0)
  }
  /** Midwinter snow at sea level, in meters. */
  readonly deepest: number

  at(elevation: number): Site {
    return this.bands[clamp(Math.round((elevation - BASE) / STEP), 0, BANDS - 1)]
  }

  /** Blend a number between bands, so nothing changes at a hard line. */
  value(key: 'trees' | 'conifers' | 'lasting' | 'snow' | 'wetness', elevation: number): number {
    const x = clamp((elevation - BASE) / STEP, 0, BANDS - 1.001)
    const i = Math.floor(x)
    return lerp(this.bands[i][key], this.bands[i + 1][key], x - i)
  }
}

/** How well a slope suits farming, 0..1. */
export const farmable = (slope: number) => 1 - saturate((slope - 0.06) / 0.22)

const PLANTS: Record<ClimateBiome, BuiltInBiome> = {
  ice: 'alpine',
  tundra: 'alpine',
  alpine: 'alpine',
  boreal: 'boreal',
  'mixed-forest': 'mixed',
  'broadleaf-forest': 'temperate deciduous',
  'oceanic-forest': 'temperate deciduous',
  'temperate-rainforest': 'mixed',
  'subtropical-forest': 'mixed',
  mediterranean: 'mediterranean',
  steppe: 'prairie',
  'semi-desert': 'desert',
  desert: 'desert',
  savanna: 'savanna',
  'dry-forest': 'savanna',
  rainforest: 'tropical',
}

/**
 * Names the plant table that suits each part of the world, from its climate in
 * that era. Give it to `plantField` as its `biome`.
 */
export function biomeMap(climate: Climate, frame: GeoFrame, era: Era): (x: number, z: number) => BuiltInBiome {
  const known = new Map<string, BuiltInBiome>()
  const SQUARE = 2000
  return (x, z) => {
    const [i, j] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)]
    const key = `${i},${j}`
    let b = known.get(key)
    if (!b) {
      const { lat, lon } = frame.toGeo((i + 0.5) * SQUARE, (j + 0.5) * SQUARE)
      b = PLANTS[climate.year(lat, lon, climate.groundAt(lat, lon), anomalyAt(era, lat, lon)).biome]
      known.set(key, b)
    }
    return b
  }
}
