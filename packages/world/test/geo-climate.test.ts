import { beforeAll, describe, expect, it } from 'vitest'
import { Climate, koppenClass } from '../src/geo/climate.ts'
import { snowLook, Weather, type WeatherState } from '../src/geo/weather.ts'

let climate: Climate
beforeAll(async () => {
  climate = await Climate.load()
})

describe('climate', () => {
  it('knows places of every kind', () => {
    // January and July means in degrees and yearly rain in millimeters, from published station averages.
    const known: [string, number, number, number, number, number, number, RegExp][] = [
      ['Boston', 42.36, -71.06, 6, -1.5, 23, 1110, /Df[ab]/],
      ['Tokyo', 35.68, 139.76, 25, 5.4, 25.7, 1530, /Cfa/],
      ['London', 51.5, -0.1, 15, 5.2, 18.7, 615, /Cfb/],
      ['Cairo', 30.05, 31.25, 25, 14, 28.5, 25, /BWh/],
      ['Singapore', 1.35, 103.82, 15, 26.5, 28, 2200, /Af/],
      ['Moscow', 55.75, 37.62, 150, -6.5, 19.2, 700, /Df[ab]/],
    ]
    for (const [name, lat, lon, elevation, january, july, rain, koppen] of known) {
      const y = climate.year(lat, lon, elevation)
      expect(Math.abs(y.temperature[0] - january), `${name} in January is ${y.temperature[0].toFixed(1)}`).toBeLessThan(2.6)
      expect(Math.abs(y.temperature[6] - july), `${name} in July is ${y.temperature[6].toFixed(1)}`).toBeLessThan(2.6)
      expect(y.annualRain, name).toBeGreaterThan(rain * 0.7 - 20)
      expect(y.annualRain, name).toBeLessThan(rain * 1.4 + 20)
      expect(y.koppen, name).toMatch(koppen)
    }
  })
  it('gets colder with height until trees give up', () => {
    const at = (e: number) => climate.year(46, 7.7, e)
    expect(at(500).annualMean - at(2500).annualMean).toBeGreaterThan(9)
    expect(at(500).annualMean - at(2500).annualMean).toBeLessThan(13)
    expect(at(600).biome).toMatch(/forest/)
    expect(at(2700).biome).toBe('alpine')
    expect(at(4000).biome).toBe('ice')
    const [low, high] = [climate.snow(46, 7.7, 0.12).depth(500), climate.snow(46, 7.7, 0.12).depth(2200)]
    expect(high).toBeGreaterThan(low + 0.5)
  })
  it('follows an era', () => {
    const now = climate.year(47, 11, 1000)
    const then = climate.year(47, 11, 1000, { winter: -2, summer: -1, rain: 1.2 })
    expect(then.coldest).toBeCloseTo(now.coldest - 2, 0)
    expect(then.warmest).toBeCloseTo(now.warmest - 1, 0)
    expect(then.annualRain / now.annualRain).toBeCloseTo(1.2, 1)
  })
  it('has no seam at the date line or the poles', () => {
    expect(climate.day(65, 179.999, 0, 0.5).mean).toBeCloseTo(climate.day(65, -179.999, 0, 0.5).mean, 1)
    expect(Number.isFinite(climate.day(90, 0, 0, 0.5).mean)).toBe(true)
    expect(Number.isFinite(climate.day(-90, 0, 2800, 0.5).mean)).toBe(true)
  })
  it('sorts climates the way Köppen did', () => {
    const flat = (v: number) => new Array(12).fill(v)
    const wave = (mean: number, swing: number) => Array.from({ length: 12 }, (_, m) => mean - swing * Math.cos((m / 12) * 2 * Math.PI))
    expect(koppenClass(flat(27), flat(200), 0)).toBe('Af')
    expect(koppenClass(flat(26), [5, 5, 10, 80, 200, 300, 350, 350, 250, 90, 10, 5], 10)).toBe('Aw')
    expect(koppenClass(wave(20, 9), flat(3), 25)).toBe('BWh')
    expect(koppenClass(wave(16, 8), [90, 80, 60, 40, 20, 5, 2, 5, 20, 60, 90, 95], 40)).toBe('Csa')
    expect(koppenClass(wave(-9, 14), flat(20), 70)).toBe('ET')
    expect(koppenClass(wave(-30, 14), flat(5), -80)).toBe('EF')
  })
})

describe('weather', () => {
  const start = 2341972.5 // Late December 1699.
  const year = (w: Weather, step = 1) => {
    const states: WeatherState[] = []
    for (let h = 0; h < 365 * 24; h += step) states.push(w.at(start + h / 24))
    return states
  }
  it('gives any hour the same answer, whenever it is asked', () => {
    const make = (seed = 7) => new Weather({ climate, lat: 35.3, lon: 138.7, seed })
    const [a, b] = [make(), make()]
    const late = a.at(start + 200)
    for (let i = 0; i < 50; i++) b.at(start + i * 3.7)
    expect(b.at(start + 200)).toEqual(late)
    expect(make(8).at(start + 200)).not.toEqual(late)
  })
  it('adds up to the climate', () => {
    for (const [lat, lon] of [
      [51.5, -0.1],
      [1.35, 103.8],
    ]) {
      const states = [3, 4, 5].flatMap((seed) => year(new Weather({ climate, lat, lon, seed }), 5))
      const y = climate.year(lat, lon, 0)
      const rain = states.reduce((sum, s) => sum + (s.rain + s.snowfall) * 5, 0) / 3
      const warmth = states.reduce((sum, s) => sum + s.temperature, 0) / states.length
      expect(rain / y.annualRain).toBeGreaterThan(0.75)
      expect(rain / y.annualRain).toBeLessThan(1.25)
      expect(Math.abs(warmth - y.annualMean)).toBeLessThan(1)
    }
  })
  it('lets snow build up and melt without jumps', () => {
    const w = new Weather({ climate, lat: 62.1, lon: 7.1, elevation: 600, seed: 2 })
    let last = w.at(start).snowDepth
    let deepest = 0
    for (let h = 1; h < 365 * 24; h++) {
      const s = w.at(start + h / 24)
      // Ten centimeters of snow in an hour would be a record.
      expect(Math.abs(s.snowDepth - last)).toBeLessThan(0.06)
      last = s.snowDepth
      deepest = Math.max(deepest, last)
    }
    expect(deepest).toBeGreaterThan(0.4)
    expect(w.at(start + 215).snowDepth).toBe(0)
  })
  it('whitens the ground where snow lies, and the trees only while it falls', () => {
    expect(snowLook({ snowDepth: 0, snowfall: 0 })).toBe(0)
    expect(snowLook({ snowDepth: 0.03, snowfall: 0 })).toBeLessThan(0.3)
    expect(snowLook({ snowDepth: 0.5, snowfall: 0 })).toBeCloseTo(0.6)
    expect(snowLook({ snowDepth: 0.16, snowfall: 1.6 })).toBe(1)
  })
  it('snows where it should and nowhere else', () => {
    const kinds = (lat: number, lon: number) => new Set(year(new Weather({ climate, lat, lon, seed: 5 }), 7).map((s) => s.kind))
    const north = kinds(62.1, 7.1)
    expect(north.has('snow')).toBe(true)
    const tropics = kinds(1.35, 103.8)
    expect(tropics.has('snow') || tropics.has('sleet') || tropics.has('blizzard')).toBe(false)
    expect(tropics.has('storm')).toBe(true)
    expect(kinds(25, 30).has('snow')).toBe(false)
  })
  it('keeps every number in range', () => {
    for (const s of year(new Weather({ climate, lat: 45, lon: -100, seed: 1 }), 13)) {
      for (const k of ['cloud', 'fog', 'thunder', 'wetness'] as const) {
        expect(s[k]).toBeGreaterThanOrEqual(0)
        expect(s[k]).toBeLessThanOrEqual(1)
      }
      expect(s.rain).toBeGreaterThanOrEqual(0)
      expect(s.snowDepth).toBeGreaterThanOrEqual(0)
      expect(s.wind.speed).toBeLessThan(45)
    }
  })
})
