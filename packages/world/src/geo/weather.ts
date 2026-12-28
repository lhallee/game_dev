import { clamp, DEG, hash01, hypot, lerp, saturate, smoothstep } from '@gf/core'
import type { Environment } from '@gf/render'
import { type GameDate, toJulianDay } from './calendar.ts'
import { type Climate, type ClimateAnomaly, type ClimateDay, NO_ANOMALY } from './climate.ts'

export type WeatherKind = 'clear' | 'fair' | 'overcast' | 'fog' | 'drizzle' | 'rain' | 'storm' | 'sleet' | 'snow' | 'blizzard'

export interface WeatherState {
  kind: WeatherKind
  /** Air temperature in degrees Celsius, at the simulator's elevation. */
  temperature: number
  /** Cloud cover, 0..1. */
  cloud: number
  /** Rain and snow falling, in millimeters of water per hour. 2 is steady, 10 is heavy. */
  rain: number
  snowfall: number
  /** Meters per second, and the compass bearing in degrees that the wind blows toward. */
  wind: { speed: number; toward: number; gust: number }
  /** 0 is clear air, 1 hides a house across the street. */
  fog: number
  /** Chance and strength of lightning, 0..1. */
  thunder: number
  /** How wet surfaces are, 0..1. Lingers after rain. */
  wetness: number
  /** Meters of snow lying on level ground. */
  snowDepth: number
}

export interface WeatherOptions {
  climate: Climate
  lat: number
  lon: number
  elevation?: number
  anomaly?: ClimateAnomaly
  /** Worlds with the same seed have the same weather, hour by hour. */
  seed?: number
}

/** Quarter days in ten weeks. */
const RUN = 280

/**
 * Weather for a place, true to its climate and season. It's a function of time,
 * not a running simulation: any hour of any year can be asked for directly and
 * always gives the same answer. Saves don't need to store it.
 */
export class Weather {
  readonly lat: number
  readonly lon: number
  readonly elevation: number
  private readonly climate: Climate
  private readonly anomaly: ClimateAnomaly
  private readonly seed: number
  private readonly days = new Map<number, ClimateDay>()
  private readonly packs = new Map<number, Float32Array>()

  constructor(o: WeatherOptions) {
    this.climate = o.climate
    this.lat = o.lat
    this.lon = o.lon
    this.elevation = o.elevation ?? 0
    this.anomaly = o.anomaly ?? NO_ANOMALY
    this.seed = o.seed ?? 1
  }

  at(when: GameDate | number): WeatherState {
    const jd = typeof when === 'number' ? when : toJulianDay(when)
    const now = this.air(jd)
    const hour = (jd + 0.5 - Math.floor(jd + 0.5)) * 24
    const { day, temperature, wet, front } = now
    const falling = now.water
    // Around freezing, both fall at once.
    const white = smoothstep(2.2, -0.4, temperature)
    const rain = falling * (1 - white)
    const snowfall = falling * white

    const speed = this.windSpeed(jd, day, front)
    const base = Math.atan2(day.wind.east, day.wind.north) / DEG
    const steady = saturate(hypot(day.wind.east, day.wind.north) / Math.max(0.5, day.wind.speed))
    const toward = (base + (this.noise(jd / 1.6, 5) * 2 - 1) * lerp(150, 25, steady) + front * 35 + 720) % 360

    // Fog forms on still nights over damp ground, and burns off by late morning.
    const still = smoothstep(4.5, 1.2, speed)
    const night = Math.max(smoothstep(20, 26, hour < 12 ? hour + 24 : hour), smoothstep(10.5, 5.5, hour)) * (hour < 12 || hour > 20 ? 1 : 0)
    const damp = smoothstep(0.2, 0.55, day.wetDays) * smoothstep(0.35, 0.75, this.noise(jd / 1.1, 9))
    const fog = saturate(still * night * damp * 1.5 + smoothstep(0.5, 4, falling) * 0.22 + smoothstep(0.6, 4, snowfall) * 0.5)

    const afternoon = smoothstep(11, 16, hour) * smoothstep(23, 18, hour)
    const thunder = saturate(smoothstep(14, 23, temperature) * (0.35 + 0.65 * afternoon) * smoothstep(0.8, 4, rain))
    const cloud = saturate(Math.max(now.cloud, smoothstep(0, 0.6, falling) * 0.97))
    const gust = saturate(0.25 + 0.35 * smoothstep(3, 12, speed) + 0.4 * Math.max(thunder, wet ? front : 0))

    let kind: WeatherKind = cloud > 0.8 ? 'overcast' : cloud > 0.25 ? 'fair' : 'clear'
    if (fog > 0.45 && falling < 0.15) kind = 'fog'
    if (falling > 0.08) {
      if (white > 0.75) kind = speed > 10 && snowfall > 0.8 ? 'blizzard' : 'snow'
      else if (white > 0.25) kind = 'sleet'
      else kind = thunder > 0.35 ? 'storm' : falling < 0.5 ? 'drizzle' : 'rain'
    }
    return {
      kind,
      temperature,
      cloud,
      rain,
      snowfall,
      wind: { speed, toward, gust },
      fog,
      thunder,
      wetness: this.wetness(jd),
      snowDepth: this.snowDepth(jd),
    }
  }

  /** The parts that everything else depends on: which air mass is overhead, and what falls from it. */
  private air(jd: number) {
    const day = this.average(jd)
    const hour = (jd + 0.5 - Math.floor(jd + 0.5)) * 24
    // Lows and highs pass every few days, faster in the middle latitudes.
    const period = lerp(5.5, 3.2, smoothstep(15, 45, Math.abs(this.lat)))
    const s = this.pressure(jd, period)
    const front = saturate((s - this.pressure(jd - 0.35, period)) * 6)
    // A day counts as wet if it rains at any time, so a given hour is wet far less often.
    // Heat makes rain fall in short, hard bursts, mostly in the afternoon.
    const heat = smoothstep(14, 24, day.mean)
    const share = clamp(day.wetDays ** 1.5 * lerp(0.5, 0.36, heat), 0.002, 0.7)
    const threshold = quantile(1 - share)
    const over = s + heat * 0.09 * (Math.cos(((hour - 16) / 24) * 2 * Math.PI) - 0.15) - threshold
    const pulse = 0.35 + 1.3 * this.noise(jd * 7, 21) ** lerp(1, 2, heat) * lerp(1, 1.5, heat)
    // Measured from the noise, so that a month's rain adds up to the climate's.
    const excess = lerp(1.36 - 0.6 * share, Math.min(2.2, 1 + 0.03 / share), heat) * (0.85 + 0.6 * share)
    const strength = lerp(0.35, 2.1, saturate(over / Math.max(0.03, 1 - threshold))) / excess
    const water = over > 0 ? (day.rain / Math.max(0.6, 24 * share)) * pulse * strength : 0
    // The sky clouds over well before the rain and clears after it.
    const cloudLine = quantile(1 - day.cloud)
    const cloud = saturate(smoothstep(cloudLine - 0.24, cloudLine + 0.2, s) * 0.9 + (this.noise(jd * 3, 33) - 0.5) * 0.35)
    const swing = Math.cos(((hour - 15) / 24) * 2 * Math.PI) * (day.high - day.low) * 0.5 * lerp(1.15, 0.45, cloud)
    const drift = (this.noise(jd / 4.3, 13) + this.noise(jd / 1.7, 17) - 1) * 2.4 * day.spread
    // Clouds keep winter nights warm and summer days cool.
    const temperature = day.mean + swing + drift - front * 2
    return { day, temperature, water, wet: over > 0, front, cloud }
  }

  private windSpeed(jd: number, day: ClimateDay, front: number) {
    const n = this.noise(jd / 0.9, 3) * 0.65 + this.noise(jd * 4, 4) * 0.35
    return day.wind.speed * (0.35 + 1.5 * n ** 1.6 + 0.9 * front)
  }

  private wetness(jd: number): number {
    let w = 0
    for (let k = 0; k < 9; k++) {
      const a = this.air(jd - k / 24)
      const falling = a.water * (1 - smoothstep(2.2, -0.4, a.temperature))
      w = Math.max(w, smoothstep(0, 1.2, falling) * Math.exp(-k / (a.temperature > 15 ? 2.2 : 4.5)))
    }
    return w
  }

  /** Meters of snow. Runs that each follow the snowpack for twenty weeks fade into one another, so any day can be asked for directly. */
  private snowDepth(jd: number): number {
    const q = jd * 4
    const run = Math.floor(q / RUN)
    const into = q - run * RUN
    const at = (melted: Float32Array, i: number) => lerp(melted[Math.floor(i)], melted[Math.floor(i) + 1], i % 1)
    const water = lerp(at(this.snowRun(run - 1), into + RUN), at(this.snowRun(run), into), into / RUN)
    return water < 0.4 ? 0 : (water * 4) / 1000
  }

  /** Millimeters of water held as snow every six hours, starting from the season's average. */
  private snowRun(run: number): Float32Array {
    const known = this.packs.get(run)
    if (known) return known
    const pack = new Float32Array(RUN * 2 + 1)
    const start = run * RUN
    let water = this.climate.snow(this.lat, this.lon, seasonOf(start / 4), this.anomaly).depth(this.elevation) * 250
    pack[0] = water
    for (let i = 1; i < pack.length; i++) {
      const jd = (start + i) / 4
      const a = this.air(jd)
      const melt = a.temperature > 0 ? a.temperature * (0.5 + 0.35 * Math.max(0, this.sunHigh(jd))) * (water / (water + 6)) : 0
      water = Math.max(0, water + a.water * smoothstep(2.2, -0.4, a.temperature) * 6 - melt)
      pack[i] = water
    }
    if (this.packs.size > 40) this.packs.clear()
    this.packs.set(run, pack)
    return pack
  }

  private sunHigh(jd: number) {
    return Math.cos((seasonOf(jd) - 0.47) * 2 * Math.PI) * (this.lat >= 0 ? 1 : -1)
  }

  private average(jd: number): ClimateDay {
    const key = Math.floor(jd)
    let d = this.days.get(key)
    if (!d) {
      if (this.days.size > 800) this.days.clear()
      d = this.climate.day(this.lat, this.lon, this.elevation, seasonOf(key), this.anomaly)
      this.days.set(key, d)
    }
    return d
  }

  /** 0..1 and evenly spread, so "above 0.7" is true three days in ten. */
  private pressure(jd: number, period: number) {
    const x = this.noise(jd / period, 1) * 0.68 + this.noise((jd / period) * 2.7, 2) * 0.32
    return saturate(smoothstep(0.14, 0.86, x) * 0.55 + x * 0.45)
  }

  private noise(x: number, channel: number) {
    const i = Math.floor(x)
    const f = x - i
    const t = f * f * (3 - 2 * f)
    return lerp(hash01(i, channel, 0, this.seed), hash01(i + 1, channel, 0, this.seed), t)
  }
}

const seasonOf = (jd: number) => ((((jd - 2451544.5) / 365.2425) % 1) + 1) % 1

/** Where `pressure` exceeds this value for a share `1 - q` of the time. Measured once from the noise itself. */
let table: Float64Array | null = null
function quantile(q: number): number {
  if (!table) {
    const w = new Weather({ climate: null as unknown as Climate, lat: 45, lon: 0 })
    const values = Float64Array.from({ length: 6000 }, (_, i) =>
      (w as unknown as { pressure(j: number, p: number): number }).pressure(i * 0.77, 3.2),
    ).sort()
    table = Float64Array.from({ length: 101 }, (_, i) => values[Math.min(5999, Math.round((i / 100) * 5999))])
  }
  const x = clamp(q, 0, 1) * 100
  const i = Math.min(99, Math.floor(x))
  return lerp(table[i], table[i + 1], x - i)
}

/** Settings for the sky, fog, and wind that show a state of the weather. */
export function applyWeather(env: Environment, w: WeatherState, northYaw = 0) {
  env.clouds.cover = w.cloud * 0.92
  env.clouds.density = lerp(0.8, 1.6, smoothstep(0.6, 1, w.cloud))
  const falling = w.rain + w.snowfall
  env.clouds.height = lerp(1600, 500, saturate(smoothstep(0, 3, falling) + w.fog * 0.3))
  env.fog.density = 0.00006 + 0.0006 * smoothstep(0, 6, falling) + 0.0045 * smoothstep(0.1, 2.5, w.snowfall) + 0.03 * w.fog ** 2.2
  env.fog.height = lerp(260, w.snowfall > 0.1 ? 600 : 28, smoothstep(0.1, 0.7, w.fog))
  env.fog.tint = saturate(smoothstep(0.2, 0.9, w.fog) * 0.75 + smoothstep(0, 2, w.snowfall) * 0.35)
  const bearing = w.wind.toward * DEG
  // Compass to world: north is -Z when the frame points due north here.
  const yaw = northYaw - bearing
  env.wind.direction.set(-Math.sin(yaw), -Math.cos(yaw))
  env.wind.speed = w.wind.speed
  env.wind.gust = w.wind.gust
  env.setWeather({ wetness: w.wetness, snow: snowLook(w) })
}

/**
 * How snowy it looks, for `Environment.setWeather`. Snow that lies makes the
 * ground white and leaves trees dark. It takes snowfall to whiten every twig.
 */
export const snowLook = (w: Pick<WeatherState, 'snowDepth' | 'snowfall'>): number =>
  smoothstep(0.005, 0.09, w.snowDepth) * (0.6 + 0.4 * smoothstep(0, 1.5, w.snowfall))
