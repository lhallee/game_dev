import { beforeAll, describe, expect, it } from 'vitest'
import { fuji1700, geiranger950, nileDelta1250bc } from '../eras/index.ts'
import {
  anomalyAt,
  calendarAt,
  defineEra,
  type EraDef,
  eraFor,
  farmlandAt,
  landfillDone,
  PRESENT,
  packAt,
  seaLevelAt,
  settlementRadius,
} from '../src/geo/era.ts'
import { formatLatLon, Gazetteer, parseLatLon } from '../src/geo/gazetteer.ts'
import { geoBearing, geoDistance } from '../src/geo/geodesy.ts'

const FUJI = { lat: 35.3606, lon: 138.7274 }

describe('finding places', () => {
  let g: Gazetteer
  beforeAll(async () => {
    g = await Gazetteer.load()
  })
  const near = (p: { lat: number; lon: number }, lat: number, lon: number, km = 6) =>
    expect(geoDistance(p, { lat, lon }) / 1000).toBeLessThan(km)

  it('works by name, in any spelling', () => {
    near(g.find('Kyoto'), 35.01, 135.75)
    near(g.find('  kyōto '), 35.01, 135.75)
    near(g.find('Mount Fuji'), 35.36, 138.73)
    near(g.find('Mt. Fuji'), 35.36, 138.73)
    near(g.find('Geirangerfjord'), 62.1, 7.1, 10)
    near(g.find('Edo'), 35.69, 139.75, 12)
    near(g.find('Constantinople'), 41.01, 28.97, 12)
  })
  it('prefers the famous one, and lets a region decide', () => {
    near(g.find('Paris'), 48.86, 2.35)
    near(g.find('Portland, Maine'), 43.66, -70.26, 10)
    near(g.find('Portland, Oregon'), 45.52, -122.68, 10)
  })
  it('understands offsets and midpoints', () => {
    const kyoto = g.find('Kyoto')
    const north = g.find('12 km north of Kyoto')
    expect(geoDistance(kyoto, north)).toBeCloseTo(12000, 1)
    expect(geoBearing(kyoto, north)).toBeCloseTo(0, 5)
    expect(geoDistance(kyoto, g.find('5 miles south-west of Kyoto'))).toBeCloseTo(8046.72, 1)
    const middle = g.find('between Boston and Providence')
    expect(geoDistance(middle, g.find('Boston'))).toBeCloseTo(geoDistance(middle, g.find('Providence')), 0)
  })
  it('reads coordinates the way people write them', () => {
    expect(parseLatLon('35.36, 138.73')).toEqual({ lat: 35.36, lon: 138.73 })
    expect(parseLatLon('-33.9 18.4')).toEqual({ lat: -33.9, lon: 18.4 })
    const dms = parseLatLon('42°21′36″N 71°3′32″W') as { lat: number; lon: number }
    expect(dms.lat).toBeCloseTo(42.36, 4)
    expect(dms.lon).toBeCloseTo(-71.0589, 4)
    expect(parseLatLon('Kyoto')).toBeNull()
    expect(formatLatLon({ lat: -33.9, lon: 18.4 }, 1)).toBe('33.9°S 18.4°E')
  })
  it('knows which country an island or a mountain is in, and what people call countries', () => {
    expect(g.find('Lofoten, Norway')).toBe(g.find('Lofoten'))
    expect(g.find('Mount Fuji, Japan')).toBe(g.find('Mount Fuji'))
    expect(() => g.find('Lofoten, Sweden')).toThrow(/Did you mean Lofoten/)
    expect(g.find('Edinburgh, Scotland').name).toBe('Edinburgh')
    expect(g.find('Boston, USA')).toBe(g.find('Boston'))
    expect(g.find('Edo, Japan').name).toBe('Tokyo')
  })
  it('helps with typos', () => {
    expect(() => g.find('Kyotoo')).toThrow(/Did you mean .*Kyoto/)
    expect(() => g.find('Boston, Lincolnshire')).toThrow('Did you mean Boston (Massachusetts, United States of America)')
    expect(() => g.find('zzzzqqqq')).toThrow(/coordinates/)
  })
})

describe('eras', () => {
  const minimal: EraDef = {
    id: 'test-era',
    name: 'Test',
    years: [1500, 1600],
    year: 1550,
    area: [{ at: [10, 20], km: 50 }],
    summary: '',
    calendar: { reckoning: 'julian', confidence: 'low' },
    sources: [{ id: 'book', title: 'A book' }],
  }
  it('apply where and when their pack says', () => {
    expect(eraFor(FUJI, 1700).packs.map((p) => p.id)).toEqual(['fuji-1700'])
    expect(eraFor(FUJI, 1850).packs).toEqual([])
    expect(eraFor({ lat: 0, lon: 0 }, 1700).packs).toEqual([])
    const trip = eraFor(
      [
        { lat: 62.1, lon: 7.2 },
        { lat: 60, lon: 5 },
      ],
      950,
    )
    expect(trip.packs.map((p) => p.id)).toEqual(['geiranger-950'])
    expect(packAt(trip, 62.1, 7.2)?.id).toBe('geiranger-950')
    expect(packAt(trip, 60, 5)).toBeNull()
  })
  it('refuse claims without support', () => {
    expect(() => defineEra({ ...minimal, calendar: { reckoning: 'julian', confidence: 'high' } })).toThrow(/without a source/)
    expect(() => defineEra({ ...minimal, seaLevel: { meters: -1, confidence: 'medium', sources: ['missing'] } })).toThrow(
      /isn't in sources/,
    )
    expect(() =>
      defineEra({
        ...minimal,
        edits: [
          {
            change: 'water',
            ring: [
              [20, 10],
              [20, 11],
              [21, 10],
            ],
            confidence: 'invented',
          },
        ],
      }),
    ).toThrow(/outside the pack's area/)
    expect(() =>
      defineEra({
        ...minimal,
        settlements: [
          { name: 'X', at: [10, 20], kind: 'town', population: 10, culture: 'nobody', style: 'cottage', confidence: 'invented' },
        ],
      }),
    ).toThrow(/isn't in cultures/)
  })
  it('ship with sources behind everything said with confidence', () => {
    for (const p of [fuji1700, geiranger950, nileDelta1250bc]) {
      expect(p.sources.length, p.id).toBeGreaterThan(5)
      expect(p.notes?.length, p.id).toBeGreaterThan(1)
      // Something nobody knows is always admitted.
      expect(
        [...(p.settlements ?? []), ...(p.edits ?? []), ...(p.life ?? [])].some(
          (c) => c.confidence === 'low' || c.confidence === 'invented',
        ),
        p.id,
      ).toBe(true)
      expect(JSON.parse(JSON.stringify(p))).toEqual(p)
    }
  })
  it('fall back on general rules everywhere else', () => {
    const at = (year: number) => eraFor([], year)
    // The little ice age was cooler, most of all in northern winters.
    const ice = anomalyAt(at(1690), 60, 10)
    expect(ice.winter).toBeLessThan(-1)
    expect(ice.winter).toBeLessThan(ice.summer)
    expect(anomalyAt(PRESENT, 60, 10).winter).toBeCloseTo(0.4, 0)
    // The Sahara was green once.
    expect(anomalyAt(at(-6000), 22, 10).rain).toBeGreaterThan(3)
    expect(anomalyAt(at(-6000), 50, 10).rain).toBeCloseTo(1, 5)
    // Land that carried ice still rises. The coast around it sinks, and so does everything in an ice age.
    expect(seaLevelAt(at(1000), 63, 19)).toBeGreaterThan(5)
    expect(seaLevelAt(at(1666), 38, -76)).toBeLessThan(-0.5)
    expect(seaLevelAt(at(-18000), 10, -140)).toBeLessThan(-110)
    expect(seaLevelAt(PRESENT, 63, 19)).toBeCloseTo(0, 1)
    // People cleared Europe long before North America.
    expect(farmlandAt(at(1300), 48, 2)).toBeGreaterThan(0.6)
    expect(farmlandAt(at(1650), 42, -72)).toBeLessThan(0.05)
    expect(farmlandAt(at(1300), 48, 2)).toBeLessThanOrEqual(1)
    expect(landfillDone(1700)).toBe(0)
    expect(landfillDone(2000)).toBe(1)
  })
  it('know which calendar people used', () => {
    const at = (year: number) => eraFor([], year)
    expect(calendarAt(at(1666), 42.4, -71)).toBe('julian')
    expect(calendarAt(at(1666), 48.9, 2.3)).toBe('gregorian')
    expect(calendarAt(at(1760), 51.5, 0)).toBe('gregorian')
    expect(calendarAt(at(1900), 55.8, 37.6)).toBe('julian')
    expect(calendarAt(at(1000), 48.9, 2.3)).toBe('julian')
  })
  it('size settlements by their people', () => {
    expect(settlementRadius({ population: 50000, kind: 'city' })).toBeCloseTo(1030, -1)
    expect(settlementRadius({ population: 10, kind: 'farm' })).toBe(35)
    expect(settlementRadius({ population: 10, kind: 'farm', radius: 80 })).toBe(80)
  })
})
