import { clamp, lerp, smoothstep } from '@gf/core'
import { unzlibSync } from 'fflate'
import { loadData } from './data.ts'

/** How a past climate differed from the present one. Degrees Celsius and a rainfall multiplier. */
export interface ClimateAnomaly {
  winter: number
  summer: number
  rain: number
}
export const NO_ANOMALY: ClimateAnomaly = { winter: 0, summer: 0, rain: 1 }

/** Averages for one place at one time of year. */
export interface ClimateDay {
  /** Degrees Celsius. */
  mean: number
  low: number
  high: number
  /** Rain and melted snow, in millimeters per day. */
  rain: number
  /** Share of days with any rain or snow, 0..1. */
  wetDays: number
  /** Share of the sky that is cloudy, 0..1. */
  cloud: number
  /** Meters per second at 10 m. `east` and `north` say where the wind usually blows toward. */
  wind: { speed: number; east: number; north: number }
  /** How much temperature strays from the average from one day to the next, in degrees. */
  spread: number
}

export interface ClimateYear {
  /** Monthly averages, January first. */
  temperature: number[]
  rain: number[]
  annualMean: number
  coldest: number
  warmest: number
  /** Millimeters per year. */
  annualRain: number
  /** Days with a mean above 5 °C, and the average temperature over them. */
  growingDays: number
  growingMean: number
  /** Rain over what warmth could evaporate. Below 0.2 is desert, above 1 is humid. */
  wetness: number
  koppen: string
  biome: ClimateBiome
}

/** Plant communities by climate. `biomeMap` finds the plant table that suits each. */
export type ClimateBiome =
  | 'ice'
  | 'tundra'
  | 'alpine'
  | 'boreal'
  | 'mixed-forest'
  | 'broadleaf-forest'
  | 'oceanic-forest'
  | 'temperate-rainforest'
  | 'subtropical-forest'
  | 'mediterranean'
  | 'steppe'
  | 'semi-desert'
  | 'desert'
  | 'savanna'
  | 'dry-forest'
  | 'rainforest'

type FieldName = 'temperature' | 'dayRange' | 'rain' | 'dryDays' | 'cloud' | 'windSpeed' | 'windEast' | 'windNorth'

/** Degrees lost per kilometer climbed. Less in winter and in deep cold, when still air pools in the valleys. */
const lapse = (seaLevelMean: number) => 5.9 - 0.9 * smoothstep(12, -2, seaLevelMean) - 1.6 * smoothstep(-6, -25, seaLevelMean)

/**
 * The climate of every place on Earth, from the ERA5 reanalysis averaged over
 * 1990 to 2019, corrected for local elevation and for the era's anomaly.
 */
export class Climate {
  private readonly lon: number
  private readonly lat: number
  private readonly step: number
  private readonly fields = new Map<FieldName, { scales: number[]; data: Int8Array[] }>()
  private readonly elevation: Int16Array
  private readonly elevationScale: number

  private static shared: Promise<Climate> | null = null
  /** Load the climate data. Later calls return the same one. */
  static load(): Promise<Climate> {
    Climate.shared ??= loadData(new URL('../../data/climate.bin', import.meta.url)).then((b) => new Climate(b))
    return Climate.shared
  }

  constructor(bytes: Uint8Array) {
    const raw = unzlibSync(bytes)
    const length = new DataView(raw.buffer, raw.byteOffset).getUint32(0, true)
    const head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + length)))
    this.lon = head.lon
    this.lat = head.lat
    this.step = head.step
    this.elevationScale = head.elevationScale
    const n = this.lon * this.lat
    let at = 4 + length
    // Rows were stored as differences from the cell to the west.
    const undo = <T extends Int8Array | Int16Array>(a: T): T => {
      for (let j = 0; j < this.lat; j++) for (let i = 1, k = j * this.lon + 1; i < this.lon; i++, k++) a[k] += a[k - 1]
      return a
    }
    for (const f of head.fields as { name: FieldName; scales: number[] }[]) {
      const data = f.scales.map(() => {
        const a = undo(new Int8Array(raw.slice(at, at + n).buffer))
        at += n
        return a
      })
      this.fields.set(f.name, { scales: f.scales, data })
    }
    this.elevation = undo(new Int16Array(raw.slice(at, at + n * 2).buffer))
  }

  /** Average conditions at a place. `t` runs 0..1 through the year from January 1; see `yearFraction`. */
  day(lat: number, lon: number, elevation: number, t: number, anomaly: ClimateAnomaly = NO_ANOMALY): ClimateDay {
    const c = this.corners(lat, lon)
    return this.dayAt(c, lat, elevation, t, anomaly)
  }

  /** Height of the ground averaged over tens of kilometers: the height the climate data itself speaks for. */
  groundAt(lat: number, lon: number): number {
    const c = this.corners(lat, lon)
    return c.weight.reduce((sum, w, k) => sum + w * this.elevation[c.index[k]] * this.elevationScale, 0)
  }

  private dayAt(c: Corners, lat: number, elevation: number, t: number, anomaly: ClimateAnomaly): ClimateDay {
    // Bring each data point down to sea level before blending, so a mountain cell doesn't chill the plain beside it.
    let sea = 0
    let ground = 0
    for (let k = 0; k < 4; k++) {
      const model = this.elevation[c.index[k]] * this.elevationScale
      const own = this.value('temperature', c.index[k], t)
      sea += c.weight[k] * (own + (lapse(own) * model) / 1000)
      ground += c.weight[k] * model
    }
    const season = Math.cos((t - 0.04) * 2 * Math.PI) * (lat >= 0 ? 1 : -1)
    const shift = lerp(anomaly.summer, anomaly.winter, 0.5 + 0.5 * season)
    const mean = sea - (lapse(sea) * elevation) / 1000 + shift
    const range = Math.max(1.5, this.blend('dayRange', c, t))
    // Mountains wring out rain, up to a point.
    const climb = clamp(1 + (0.28 * (elevation - ground)) / 1000, 0.55, 1.5)
    const u = this.blend('windEast', c, t)
    const v = this.blend('windNorth', c, t)
    const wetDays = clamp(1 - this.blend('dryDays', c, t), 0.004, 0.95)
    return {
      mean,
      low: mean - range * 0.52,
      high: mean + range * 0.48,
      // The yearly curves are smooth, so after a monsoon they leave a little rain behind in the dry months.
      rain: Math.max(0.005, this.blend('rain', c, t)) * smoothstep(0, 0.12, wetDays) * climb * anomaly.rain,
      wetDays,
      cloud: clamp(this.blend('cloud', c, t), 0.02, 0.98),
      wind: { speed: Math.max(0.6, this.blend('windSpeed', c, t)), east: u, north: v },
      spread: lerp(1.2, 3 + 2.2 * clamp(0.5 + 0.5 * season, 0, 1), smoothstep(12, 45, Math.abs(lat))),
    }
  }

  /** What a whole year is like, and what grows there. */
  year(lat: number, lon: number, elevation: number, anomaly: ClimateAnomaly = NO_ANOMALY): ClimateYear {
    const c = this.corners(lat, lon)
    const temperature: number[] = []
    const rain: number[] = []
    let growingDays = 0
    let growingSum = 0
    let demand = 0
    for (let m = 0; m < 12; m++) {
      const d = this.dayAt(c, lat, elevation, (m + 0.5) / 12, anomaly)
      temperature.push(d.mean)
      rain.push(d.rain * 30.4)
      // Thornthwaite-style evaporation demand, simplified to a curve in temperature.
      demand += d.mean > 0 ? 30.4 * (0.13 * d.mean + 0.0045 * d.mean * d.mean) : 0
    }
    for (let k = 0; k < 73; k++) {
      const x = ((k + 0.5) / 73) * 12 - 0.5
      const i = Math.floor(x)
      const t = lerp(temperature[(i + 12) % 12], temperature[(i + 1) % 12], x - i)
      if (t > 5) {
        growingDays += 5
        growingSum += t * 5
      }
    }
    const annualRain = rain.reduce((a, b) => a + b, 0)
    const y = {
      temperature,
      rain,
      annualMean: temperature.reduce((a, b) => a + b, 0) / 12,
      coldest: Math.min(...temperature),
      warmest: Math.max(...temperature),
      annualRain,
      growingDays,
      growingMean: growingDays ? growingSum / growingDays : 0,
      wetness: annualRain / Math.max(80, demand),
    }
    const koppen = koppenClass(temperature, rain, lat)
    return { ...y, koppen, biome: biomeOf(koppen, y, elevation, lat) }
  }

  /**
   * Average snow on the ground at one time of year for a ladder of elevations.
   * Runs a snowpack through two years: cold days add snow, warm days melt it.
   */
  snow(lat: number, lon: number, t: number, anomaly: ClimateAnomaly = NO_ANOMALY): SnowProfile {
    const c = this.corners(lat, lon)
    const summer = lat >= 0 ? 0.47 : 0.97
    const steps = 73
    const depth: number[] = []
    const least: number[] = []
    for (let e = 0; e < SNOW_BANDS; e++) {
      const elevation = SNOW_BASE + e * SNOW_STEP
      let water = 0
      let low = Infinity
      let now = 0
      const target = Math.floor(t * steps) % steps
      for (let k = 0; k < steps * 2; k++) {
        const d = this.dayAt(c, lat, elevation, ((k % steps) + 0.5) / steps, anomaly)
        const days = 365 / steps
        const cold = normalCdf((1.3 - d.mean) / d.spread)
        const above = d.spread * normalPdf(d.mean / d.spread) + d.mean * normalCdf(d.mean / d.spread)
        // A high sun melts snow about three times as fast as a low one. Thin snow is patchy, so less of it melts at once.
        const melt = 3.1 + 2 * Math.cos((k / steps - summer) * 2 * Math.PI)
        for (let i = 0; i < 5; i++)
          water = Math.min(4000, Math.max(0, water + ((d.rain * cold - (melt * above * water) / (water + 8)) * days) / 5))
        if (k >= steps) low = Math.min(low, water)
        if (k >= steps && k % steps === target) now = water
      }
      depth.push((now * 4) / 1000)
      least.push((low * 4) / 1000)
    }
    return new SnowProfile(depth, least)
  }

  private value(name: FieldName, cell: number, t: number): number {
    const f = this.fields.get(name) as { scales: number[]; data: Int8Array[] }
    let v = f.data[0][cell] * f.scales[0]
    for (let h = 1, i = 1; i < f.scales.length; h++, i += 2) {
      const a = 2 * Math.PI * h * t
      v += f.data[i][cell] * f.scales[i] * Math.cos(a) + f.data[i + 1][cell] * f.scales[i + 1] * Math.sin(a)
    }
    return v
  }

  private blend(name: FieldName, c: Corners, t: number): number {
    let v = 0
    for (let k = 0; k < 4; k++) if (c.weight[k] > 0) v += c.weight[k] * this.value(name, c.index[k], t)
    return v
  }

  /**
   * The four data points around a place. Points over the sea count for less,
   * since people stand on land and the sea hides how hot and cold land gets.
   */
  private corners(lat: number, lon: number): Corners {
    const x = (((lon % 360) + 360) % 360) / this.step
    const y = clamp((lat + 90) / this.step, 0, this.lat - 1.0001)
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const at = (i: number, j: number) => j * this.lon + (i % this.lon)
    const index = [at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1)]
    const range = this.fields.get('dayRange') as { scales: number[]; data: Int8Array[] }
    // The sea barely warms by day, which gives it away.
    const weight = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy].map(
      (w, k) => w * (0.08 + smoothstep(1.5, 6, range.data[0][index[k]] * range.scales[0])),
    )
    const total = weight.reduce((a, b) => a + b, 0)
    return { index, weight: weight.map((w) => w / total) }
  }
}

interface Corners {
  index: number[]
  weight: number[]
}

const SNOW_BASE = -400
const SNOW_STEP = 200
const SNOW_BANDS = 34

/** Average snow by elevation, at one place and time of year. */
export class SnowProfile {
  readonly depths: number[]
  readonly summerDepths: number[]
  constructor(depths: number[], summerDepths: number[]) {
    this.depths = depths
    this.summerDepths = summerDepths
  }
  /** Meters of settled snow. */
  depth(elevation: number) {
    return this.read(this.depths, elevation)
  }
  /** Meters left at the end of summer. Above zero, snow lasts all year and becomes ice. */
  lasting(elevation: number) {
    return this.read(this.summerDepths, elevation)
  }
  /** Share of open ground that is white, 0..1. */
  cover(elevation: number) {
    return 1 - Math.exp(-this.depth(elevation) / 0.05)
  }
  private read(a: number[], elevation: number) {
    const x = clamp((elevation - SNOW_BASE) / SNOW_STEP, 0, a.length - 1.001)
    const i = Math.floor(x)
    return lerp(a[i], a[i + 1], x - i)
  }
}

const normalPdf = (x: number) => Math.exp(-0.5 * x * x) * 0.3989422804
/** Share of a bell curve below `x`. Accurate to four decimals. */
function normalCdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const p = normalPdf(x) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x >= 0 ? 1 - p : p
}

/** Köppen and Geiger's classes, from monthly temperature and rainfall. */
export function koppenClass(t: number[], p: number[], lat: number): string {
  const max = Math.max(...t)
  const min = Math.min(...t)
  if (max < 10) return max < 0 ? 'EF' : 'ET'
  const year = p.reduce((a, b) => a + b, 0)
  const mean = t.reduce((a, b) => a + b, 0) / 12
  const north = lat >= 0
  const summer = [3, 4, 5, 6, 7, 8].map((m) => (north ? m : (m + 6) % 12))
  const winter = [0, 1, 2, 9, 10, 11].map((m) => (north ? m : (m + 6) % 12))
  const sum = (months: number[]) => months.reduce((a, m) => a + p[m], 0)
  const share = sum(summer) / Math.max(1, year)
  const dry = 20 * mean + (share >= 0.7 ? 280 : share <= 0.3 ? 0 : 140)
  if (year < dry) return `B${year < dry / 2 ? 'W' : 'S'}${mean >= 18 ? 'h' : 'k'}`
  if (min >= 18) {
    const driest = Math.min(...p)
    return driest >= 60 ? 'Af' : driest >= 100 - year / 25 ? 'Am' : 'Aw'
  }
  const low = (months: number[]) => Math.min(...months.map((m) => p[m]))
  const high = (months: number[]) => Math.max(...months.map((m) => p[m]))
  const s = low(summer) < 40 && low(summer) < high(winter) / 3 ? 's' : low(winter) < high(summer) / 10 ? 'w' : 'f'
  const warm = t.filter((x) => x >= 10).length
  const heat = max >= 22 ? 'a' : warm >= 4 ? 'b' : min < -38 ? 'd' : 'c'
  return `${min > -1.5 ? 'C' : 'D'}${s}${heat}`
}

function biomeOf(k: string, y: Omit<ClimateYear, 'koppen' | 'biome'>, elevation: number, lat: number): ClimateBiome {
  const low = Math.abs(lat)
  if (k === 'EF') return 'ice'
  // Trees give up where the growing season is too short or too cool, on mountains and near the poles alike.
  if (k === 'ET' || y.growingDays < 95 || y.growingMean < 6.4) return elevation > 500 && low < 66 ? 'alpine' : 'tundra'
  if (low < 26 && y.annualMean < 11) return 'alpine'
  if (k[0] === 'B') return k[1] === 'W' ? (y.annualRain < 120 ? 'desert' : 'semi-desert') : y.coldest > 15 ? 'savanna' : 'steppe'
  if (k[0] === 'A') return k === 'Aw' ? (y.annualRain > 950 ? 'dry-forest' : 'savanna') : 'rainforest'
  if (k[1] === 's' && k[2] !== 'c' && y.wetness < 1.6) return 'mediterranean'
  if (k[2] === 'c' || k[2] === 'd') return 'boreal'
  if (y.wetness < 0.7 && y.annualMean < 18) return 'steppe'
  if (y.annualRain > 1700 && y.warmest < 19) return 'temperate-rainforest'
  if (y.coldest > 4.8 && y.warmest > 21) return 'subtropical-forest'
  // Mild winters and cool summers near an ocean, against real cold and real heat inland.
  if (y.warmest - y.coldest < 19) return 'oceanic-forest'
  return y.coldest < -4.5 ? 'mixed-forest' : 'broadleaf-forest'
}
