import { Rng } from '@gf/core'
import { describe, expect, it } from 'vitest'
import {
  ConformalSphere,
  type EarthFrame,
  geoBearing,
  geoDestination,
  geoDistance,
  makeFrame,
  placeFrame,
  reframe,
  routeFrame,
} from '../src/geo/geodesy.ts'

const BESSEL = { a: 6377397.155, f: 1 / 299.1528128 }
/** A coast that bulges and bends, 2,000 km long. */
const COAST = [
  { lat: 42.3601, lon: -71.0589 },
  { lat: 40.7128, lon: -74.006 },
  { lat: 36.85, lon: -75.98 },
  { lat: 35.25, lon: -75.53 },
  { lat: 32.08, lon: -81.09 },
  { lat: 25.7617, lon: -80.1918 },
]

describe('distances', () => {
  it('match GeographicLib to a millimeter', () => {
    const cases = [
      [42.3601, -71.0589, 40.7128, -74.006, 306490.49080317805, 234.33780825366608],
      [42.3601, -71.0589, 25.7617, -80.1918, 2022022.923388007, 207.31330001293725],
      [48.8566, 2.3522, 35.6895, 139.6917, 9735661.095604705, 33.3949007735937],
      [-0.1807, -78.4678, -33.8688, 151.2093, 13619732.939719193, 228.51954414024675],
      [62.105, 7.094, 62.107, 7.113, 1016.8364790346545, 77.32932120292479],
    ]
    for (const [lat1, lon1, lat2, lon2, d, b] of cases) {
      const p = { lat: lat1, lon: lon1 }
      const q = { lat: lat2, lon: lon2 }
      expect(geoDistance(p, q)).toBeCloseTo(d, 3)
      expect(geoBearing(p, q)).toBeCloseTo(b, 7)
      const back = geoDestination(p, b, d)
      expect(back.lat).toBeCloseTo(lat2, 8)
      expect(back.lon).toBeCloseTo(lon2, 8)
    }
  })
  it('give a sensible answer for opposite sides of the Earth', () => {
    expect(geoDistance({ lat: 0, lon: 0 }, { lat: 0.1, lon: 179.95 }) / 1000).toBeCloseTo(20004, -2)
  })
})

describe('place frames', () => {
  it('reproduce the Dutch national grid, which uses the same construction', () => {
    // EPSG:28992 worked example: 53 N, 6 E is at 196105.283, 557057.739 with k0 0.9999079.
    const f = makeFrame({ kind: 'place', lat: 52.15616055555555, lon: 5.38763888888889 }, BESSEL)
    const p = f.toWorld(53, 6)
    expect(p.x * 0.9999079 + 155000).toBeCloseTo(196105.283, 2)
    expect(-p.z * 0.9999079 + 463000).toBeCloseTo(557057.739, 2)
  })
  it('match PROJ on WGS84', () => {
    const f = placeFrame({ lat: 62.105, lon: 7.094 })
    const a = f.toWorld(62.4722, 6.1549)
    expect(a.x).toBeCloseTo(-48442.96186, 3)
    expect(a.z).toBeCloseTo(-41276.14675, 3)
    const b = f.toWorld(60.3913, 5.3221)
    expect(b.x).toBeCloseTo(-97713.75441, 3)
    expect(b.z).toBeCloseTo(189652.36694, 3)
  })
  it('put the place at zero with north straight ahead', () => {
    const f = placeFrame({ lat: 35.3606, lon: 138.7274 })
    expect(Math.hypot(f.toWorld(35.3606, 138.7274).x, f.toWorld(35.3606, 138.7274).z)).toBeLessThan(1e-6)
    expect(f.northAt(0, 0)).toBeCloseTo(0, 12)
    expect(f.toWorld(35.37, 138.7274).z).toBeLessThan(-1000)
    expect(f.toWorld(35.3606, 138.74).x).toBeGreaterThan(1000)
  })
  it('keep lengths true within 0.1% out to 400 km', () => {
    const at = { lat: 44, lon: 3 }
    const f = placeFrame(at)
    for (const bearing of [0, 77, 154, 231, 308]) {
      const g = geoDestination(at, bearing, 400_000)
      const p = f.toWorld(g.lat, g.lon)
      expect(Math.abs(f.scaleAt(p.x, p.z) - 1)).toBeLessThan(0.00102)
      expect(Math.hypot(p.x, p.z) / 400_000).toBeCloseTo(1, 3)
    }
  })
  it('work across the date line and near the poles', () => {
    const f = placeFrame({ lat: -16.5, lon: 179.9 })
    const p = f.toWorld(-16.5, -179.9)
    expect(p.x).toBeCloseTo(geoDistance({ lat: -16.5, lon: 179.9 }, { lat: -16.5, lon: -179.9 }), 0)
    const north = placeFrame({ lat: 89.5, lon: 20 })
    const g = north.toGeo(30_000, -90_000)
    const q = north.toWorld(g.lat, g.lon)
    expect(Math.hypot(q.x - 30_000, q.z + 90_000)).toBeLessThan(1e-3)
  })
})

describe('route frames', () => {
  it('match the Swiss grid, an oblique Mercator on the same sphere', () => {
    const s = new ConformalSphere(46.9524055555556, 7.43958333333333, BESSEL)
    expect(s.scale(46.9524055555556)).toBeCloseTo(1, 12)
    // Two points either side of Bern along the grid's own axis give the same map.
    const east = { lat: 46.94, lon: 9 }
    const f = makeFrame({ kind: 'route', points: [{ lat: 46.94, lon: 5.8791666 }, east] }, BESSEL)
    const a = f.toWorld(46.0441, 8.7305)
    const b = f.toWorld(46.2, 6.1)
    // PROJ somerc: distance between the two points on the plane.
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(Math.hypot(99915.0113547 + 103385.2927667, -100138.4717377 + 82749.0928078), -1)
  })
  it('stay true to scale down 2,000 km of coast', () => {
    const f = routeFrame(COAST)
    let worst = 0
    for (let i = 1; i < COAST.length; i++) {
      for (let t = 0; t <= 1; t += 0.05) {
        const d = geoDistance(COAST[i - 1], COAST[i]) * t
        const g = geoDestination(COAST[i - 1], geoBearing(COAST[i - 1], COAST[i]), d)
        const p = f.toWorld(g.lat, g.lon)
        worst = Math.max(worst, Math.abs(f.scaleAt(p.x, p.z) - 1))
      }
    }
    expect(worst).toBeLessThan(0.001)
    expect(Math.abs(f.northAt(0, 0))).toBeLessThan(0.09)
  })
  it('measure short distances correctly anywhere on the route', () => {
    const f = routeFrame(COAST)
    for (const c of COAST) {
      const a = f.toWorld(c.lat, c.lon)
      for (const bearing of [10, 130, 250]) {
        const g = geoDestination(c, bearing, 5000)
        const b = f.toWorld(g.lat, g.lon)
        const mid = f.scaleAt((a.x + b.x) / 2, (a.z + b.z) / 2)
        expect(Math.hypot(b.x - a.x, b.z - a.z) / mid).toBeCloseTo(5000, 1)
        // Directions hold too: heading on the map, corrected by north, is the compass bearing.
        const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z))
        const compass = ((f.northAt(a.x, a.z) - yaw) * 180) / Math.PI
        expect(((compass - bearing + 540) % 360) - 180).toBeCloseTo(0, 1)
      }
    }
  })
})

const frames: [string, EarthFrame][] = [
  ['place', placeFrame({ lat: 56.68, lon: -5.1 })],
  ['route', routeFrame(COAST)],
]
describe.each(frames)('%s frame', (_name, f) => {
  it('inverts to a hundredth of a millimeter', () => {
    const rng = new Rng(4)
    for (let i = 0; i < 400; i++) {
      const x = rng.range(-2_000_000, 2_000_000)
      const z = rng.range(-500_000, 1_500_000)
      const g = f.toGeo(x, z)
      const p = f.toWorld(g.lat, g.lon)
      expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(1e-5)
    }
  })
  it('reports the scale it really has', () => {
    const at = f.toGeo(150_000, 90_000)
    const g = geoDestination(at, 40, 10)
    const p = f.toWorld(g.lat, g.lon)
    expect(Math.hypot(p.x - 150_000, p.z - 90_000) / 10).toBeCloseTo(f.scaleAt(150_000, 90_000), 5)
  })
})

describe('changing frames', () => {
  it('keeps the place and the compass heading', () => {
    const a = placeFrame({ lat: 42.36, lon: -71.06 })
    const b = placeFrame({ lat: 25.76, lon: -80.19 })
    const at = a.toWorld(33, -79)
    const moved = reframe(a, b, at.x, at.z, 0.7)
    const g = b.toGeo(moved.x, moved.z)
    expect(g.lat).toBeCloseTo(33, 9)
    expect(g.lon).toBeCloseTo(-79, 9)
    expect(moved.yaw - b.northAt(moved.x, moved.z)).toBeCloseTo(0.7 - a.northAt(at.x, at.z), 12)
  })
})
