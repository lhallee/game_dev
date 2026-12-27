import { DEG } from '@gf/core'
import { Matrix3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { applySky, moonPosition, skyDirection, skyView, starMatrix, sunPosition, sunTimes } from '../src/geo/astronomy.ts'
import {
  addHours,
  formatDate,
  formatYear,
  fromJulianDay,
  type GameDate,
  toCalendar,
  toJulianDay,
  yearFraction,
} from '../src/geo/calendar.ts'
import { placeFrame, routeFrame } from '../src/geo/geodesy.ts'
import { brightStars } from '../src/geo/stars.ts'

const BOSTON = { lat: 42.3601, lon: -71.0589 }
const century = (jd: number) => (jd - 2451545) / 36525
/** A time in Greenwich, written in the local solar time that dates use. */
const greenwich = (year: number, month: number, day: number, hour: number, lon: number, calendar: GameDate['calendar'] = 'gregorian') =>
  addHours({ year, month, day, hour, calendar }, lon / 15)

describe('dates', () => {
  it('count days the way astronomers do', () => {
    expect(toJulianDay({ year: 2000, month: 1, day: 1, hour: 12 })).toBe(2451545)
    // Meeus, chapter 7.
    expect(toJulianDay({ year: 1957, month: 10, day: 4, hour: 19.44 })).toBeCloseTo(2436116.31, 6)
    expect(toJulianDay({ year: 333, month: 1, day: 27, hour: 12, calendar: 'julian' })).toBe(1842713)
    expect(toJulianDay({ year: -4712, month: 1, day: 1, hour: 12, calendar: 'julian' })).toBe(0)
  })
  it('change calendars without losing a day', () => {
    // October 4, 1582 was followed by October 15.
    const last = toJulianDay({ year: 1582, month: 10, day: 4, hour: 0, calendar: 'julian' })
    expect(toJulianDay({ year: 1582, month: 10, day: 15, hour: 0 }) - last).toBe(1)
    expect(toCalendar({ year: 1666, month: 12, day: 15, hour: 8, calendar: 'julian' }, 'gregorian')).toMatchObject({
      year: 1666,
      month: 12,
      day: 25,
    })
  })
  it('come back unchanged from any century', () => {
    for (const calendar of ['julian', 'gregorian'] as const)
      for (const year of [-1249, -44, 0, 1, 950, 1666, 1900, 2024])
        for (const [month, day] of [
          [1, 1],
          [2, 28],
          [3, 1],
          [12, 31],
        ]) {
          const d = { year, month, day, hour: 6.5, calendar }
          const back = fromJulianDay(toJulianDay(d), calendar)
          expect(back).toMatchObject({ year, month, day, calendar })
          expect(back.hour).toBeCloseTo(6.5, 4)
        }
  })
  it('read naturally', () => {
    expect(formatYear(-1249)).toBe('1250 BC')
    expect(formatYear(0)).toBe('1 BC')
    expect(formatDate({ year: 1700, month: 6, day: 3, hour: 0 })).toBe('3 June 1700')
    // Midwinter stays midwinter, whichever calendar names it.
    expect(yearFraction({ year: 1666, month: 12, day: 11, hour: 0, calendar: 'julian' })).toBeCloseTo(354 / 365, 3)
  })
})

describe('the sun and moon', () => {
  it('stand where Meeus computes them', () => {
    // Example 25.a: October 13, 1992, 0h.
    const s = sunPosition(century(2448908.5))
    expect(s.ra).toBeCloseTo(198.38083, 3)
    expect(s.dec).toBeCloseTo(-7.78507, 3)
    // Example 47.a: April 12, 1992, 0h.
    const m = moonPosition(century(2448724.5))
    expect(Math.abs(m.ra - 134.68847)).toBeLessThan(0.02)
    expect(Math.abs(m.dec - 13.768368)).toBeLessThan(0.02)
    expect(Math.abs(m.distance - 368409.7)).toBeLessThan(40)
  })
  it('meet in eclipses that people recorded', () => {
    // Place, date, and hour of totality in Greenwich time. The last is the eclipse in the Assyrian lists that anchors ancient chronology.
    const eclipses: [string, number, number, GameDate][] = [
      ['Reims 1999', 49.26, 4.03, greenwich(1999, 8, 11, 10.42, 4.03)],
      ['London 1715', 51.5, -0.1, greenwich(1715, 5, 3, 9.24, -0.1)],
      ['Nineveh 763 BC', 36.36, 43.15, greenwich(-762, 6, 15, 8, 43.15, 'julian')],
    ]
    for (const [name, lat, lon, around] of eclipses) {
      let closest = 180
      for (let minutes = -100; minutes <= 100; minutes += 2) {
        const v = skyView(lat, lon, addHours(around, minutes / 60))
        closest = Math.min(closest, skyDirection(v.sun).angleTo(skyDirection(v.moon)) / DEG)
      }
      expect(closest, name).toBeLessThan(name.includes('BC') ? 0.12 : 0.05)
    }
  })
  it('give the right length of day', () => {
    const winter = sunTimes(BOSTON.lat, BOSTON.lon, { year: 1666, month: 12, day: 21, hour: 12 })
    expect(winter.dayLength).toBeCloseTo(9.07, 1)
    expect(winter.rise).toBeGreaterThan(7)
    expect(winter.dawn).toBeLessThan(winter.rise as number)
    expect(sunTimes(78, 15, { year: 2000, month: 6, day: 21, hour: 12 })).toMatchObject({ rise: null, set: null, dayLength: 24 })
    expect(sunTimes(78, 15, { year: 2000, month: 12, day: 21, hour: 12 })).toMatchObject({ rise: null, dayLength: 0 })
    // Tehran at the solstice of 762 BC still had a longest day in late June.
    const days = Array.from(
      { length: 12 },
      (_, m) => sunTimes(35, 51, { year: -761, month: m + 1, day: 28, hour: 12, calendar: 'julian' }).dayLength,
    )
    expect(days.indexOf(Math.max(...days))).toBe(5)
  })
  it('call the light by its name', () => {
    const at = (hour: number) => skyView(BOSTON.lat, BOSTON.lon, { year: 1700, month: 3, day: 20, hour }).twilight
    expect([at(12), at(18.3), at(18.8), at(19.3), at(23)]).toEqual(['day', 'civil', 'nautical', 'astronomical', 'night'])
  })
  it('wax before full and wane after', () => {
    // Full moon on January 21, 2000 at 04:40.
    const before = skyView(0, 0, { year: 2000, month: 1, day: 14, hour: 13 }).moon
    const full = skyView(0, 0, { year: 2000, month: 1, day: 21, hour: 4.7 }).moon
    const after = skyView(0, 0, { year: 2000, month: 1, day: 28, hour: 8 }).moon
    expect(full.phase).toBeGreaterThan(0.98)
    expect(before.waxing).toBe(true)
    expect(after.waxing).toBe(false)
    expect(before.phase).toBeCloseTo(0.5, 1)
  })
})

describe('stars', () => {
  const stars = brightStars()
  const named = (name: string) => stars.find((s) => s.name === name) as (typeof stars)[number]
  const altitude = (name: string, lat: number, date: GameDate, lon = 0) => {
    const world = named(name)
      .direction.clone()
      .applyMatrix3(starMatrix(lat, lon, date).clone().transpose())
    return Math.asin(world.y) / DEG
  }
  it('include the ones everybody knows', () => {
    expect(stars).toHaveLength(512)
    expect(stars[0].name).toBe('Sirius')
    expect(named('Vega').magnitude).toBeCloseTo(0.03, 1)
    expect(named('Betelgeuse').temperature).toBeLessThan(4200)
    expect(named('Rigel').temperature).toBeGreaterThan(9000)
    for (const s of stars) expect(s.direction.length()).toBeCloseTo(1, 6)
  })
  it('turn around the pole of their century', () => {
    const night = (year: number): GameDate => ({ year, month: 1, day: 5, hour: 22, calendar: 'gregorian' })
    // Polaris is within a degree of the pole now. In 1250 BC it circled 17 degrees away, and Kochab was the closest bright star.
    expect(Math.abs(altitude('Polaris', 40, night(2000)) - 40)).toBeLessThan(0.8)
    const swing = (name: string, year: number) => {
      const all = Array.from({ length: 24 }, (_, h) => altitude(name, 45, { ...night(year), hour: h }))
      return (Math.max(...all) - Math.min(...all)) / 2
    }
    expect(swing('Polaris', -1249)).toBeGreaterThan(15)
    expect(swing('Kochab', -1249)).toBeLessThan(8)
  })
  it('put Sirius in the south on winter evenings', () => {
    const date = { year: 2000, month: 2, day: 10, hour: 21.3 }
    const world = named('Sirius')
      .direction.clone()
      .applyMatrix3(starMatrix(40, 0, date).clone().transpose())
    expect(Math.asin(world.y) / DEG).toBeCloseTo(90 - 40 - 16.7, 0)
    // South is +Z.
    expect(world.z).toBeGreaterThan(0.8)
    expect(Math.abs(world.x)).toBeLessThan(0.12)
  })
})

describe('applySky', () => {
  it('turns the sky with the frame, so shadows fall true wherever a journey leads', () => {
    const env = () =>
      ({ sunDirection: new Vector3(), moonDirection: new Vector3(), starFrame: new Matrix3(), moonPhase: 0, altitude: 0 }) as any
    const date = { year: 1700, month: 10, day: 1, hour: 15 }
    const south = { lat: 35, lon: 138.7 }
    const plain = placeFrame(south)
    const turned = routeFrame([{ lat: 45, lon: 142 }, south])
    const [a, b] = [env(), env()]
    applySky(a, plain, date, { x: 0, y: 3000, z: 0 })
    const at = turned.toWorld(south.lat, south.lon)
    applySky(b, turned, date, { ...at, y: 0 })
    expect(a.altitude).toBe(3000)
    // Point both suns at the ground a kilometer away and compare on the map.
    const target = (frame: typeof plain, from: { x: number; z: number }, d: Vector3) =>
      frame.toGeo(from.x + (d.x / Math.hypot(d.x, d.z)) * 1000, from.z + (d.z / Math.hypot(d.x, d.z)) * 1000)
    const p = target(plain, { x: 0, z: 0 }, a.sunDirection)
    const q = target(turned, at, b.sunDirection)
    expect(p.lat).toBeCloseTo(q.lat, 4)
    expect(p.lon).toBeCloseTo(q.lon, 4)
    expect(p.lon).toBeLessThan(south.lon)
    expect(a.sunDirection.y).toBeCloseTo(b.sunDirection.y, 6)
  })
})
