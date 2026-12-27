import { DEG } from '@gf/core'
import type { GeoFrame, LatLon } from '../types.ts'

/** The shape of the Earth: equatorial radius in meters and flattening. */
export interface Ellipsoid {
  a: number
  f: number
}
export const WGS84: Ellipsoid = { a: 6378137, f: 1 / 298.257223563 }

/**
 * Bending of light in the lower air makes the horizon slightly farther than
 * geometry says. Curvature code uses a planet this much larger to match.
 */
const REFRACTION = 1 / (1 - 0.13)

/** Everything needed to rebuild a frame. Plain data, so it can be saved or sent to a worker. */
export type FrameSpec = { kind: 'place'; lat: number; lon: number } | { kind: 'route'; points: LatLon[] }

export interface EarthFrame extends GeoFrame {
  readonly spec: FrameSpec
  /** The place at world position (0, 0). */
  readonly origin: LatLon
  /** Radius to use for the horizon's drop, in meters. Includes the bending of light. */
  readonly planetRadius: number
}

type Vec3 = [number, number, number]

/**
 * A frame centered on one place. World (0, 0) is the place, -Z is true north
 * there. Lengths are true to 0.1% within 400 km and to 0.01% within 125 km.
 */
export const placeFrame = (at: LatLon): EarthFrame => makeFrame({ kind: 'place', lat: at.lat, lon: at.lon })

/**
 * A frame that follows a journey: a coast, a river, a road across a continent.
 * World (0, 0) is the first point. Lengths are true to 0.1% within 285 km of
 * the straight line that best fits the route, however long the route is.
 */
export const routeFrame = (points: LatLon[]): EarthFrame => makeFrame({ kind: 'route', points })

/** @param ellipsoid Only tests that check against published national grids need another one. */
export function makeFrame(spec: FrameSpec, ellipsoid: Ellipsoid = WGS84): EarthFrame {
  if (spec.kind === 'place') {
    const sphere = new ConformalSphere(spec.lat, spec.lon, ellipsoid)
    const up = sphere.vector(spec.lat, spec.lon)
    const { east, north } = compassAt(up)
    return new Frame(spec, sphere, new SphereMap('stereographic', [up, east, north]), spec)
  }
  if (spec.points.length < 2) throw new Error('A route needs at least two points. Use placeFrame for a single place.')
  const path = densify(spec.points)
  const middle = path[path.length >> 1]
  const sphere = new ConformalSphere(middle.lat, middle.lon, ellipsoid)
  const pole = bestPlaneNormal(path.map((p) => sphere.vector(p.lat, p.lon)))
  // The point on the axis nearest the middle of the route, where north is exactly -Z.
  const v = sphere.vector(middle.lat, middle.lon)
  const d = dot(v, pole)
  const up = normalize([v[0] - pole[0] * d, v[1] - pole[1] * d, v[2] - pole[2] * d])
  return new Frame(spec, sphere, new SphereMap('mercator', [up, cross(pole, up), pole]), spec.points[0])
}

/**
 * Move a position and heading from one frame to another. Use it when a journey
 * leaves the area a frame covers well: build a frame at the destination and
 * convert the player.
 */
export function reframe(from: GeoFrame, to: GeoFrame, x: number, z: number, yaw = 0): { x: number; z: number; yaw: number } {
  const g = from.toGeo(x, z)
  const p = to.toWorld(g.lat, g.lon)
  return { ...p, yaw: yaw - from.northAt(x, z) + to.northAt(p.x, p.z) }
}

/**
 * A sphere that stands in for the ellipsoid without distorting angles (Gauss's
 * conformal sphere). It touches at one latitude, and lengths stay within a
 * hundred-thousandth across ten degrees of latitude either side.
 */
export class ConformalSphere {
  readonly radius: number
  private readonly e: number
  private readonly alpha: number
  private readonly k: number
  private readonly a: number
  private readonly lon0: number

  constructor(lat0: number, lon0: number, el: Ellipsoid) {
    this.lon0 = lon0
    const e2 = el.f * (2 - el.f)
    const s = Math.sin(lat0 * DEG)
    const c = Math.cos(lat0 * DEG)
    this.a = el.a
    this.e = Math.sqrt(e2)
    this.radius = (el.a * Math.sqrt(1 - e2)) / (1 - e2 * s * s)
    this.alpha = Math.sqrt(1 + (e2 * c ** 4) / (1 - e2))
    this.k = Math.atanh(s / this.alpha) - this.alpha * this.isometric(s)
  }

  private isometric(sinLat: number) {
    return Math.atanh(sinLat) - this.e * Math.atanh(this.e * sinLat)
  }

  /**
   * Unit vector on the sphere. Longitudes stretch by a hair, so a full turn
   * doesn't quite close: they're measured from the middle of the map, which
   * puts the gap on the far side of the planet.
   */
  vector(lat: number, lon: number): Vec3 {
    const sinB = Math.tanh(this.alpha * this.isometric(Math.sin(lat * DEG)) + this.k)
    const cosB = Math.sqrt(1 - sinB * sinB)
    const l = this.alpha * wrapLon(lon - this.lon0) * DEG
    return [cosB * Math.cos(l), cosB * Math.sin(l), sinB]
  }

  geo(v: Vec3): LatLon {
    const psi = (Math.atanh(Math.max(-1 + 1e-16, Math.min(1 - 1e-16, v[2]))) - this.k) / this.alpha
    let s = Math.tanh(psi)
    // Converges by a factor of 150 per round.
    for (let i = 0; i < 8; i++) {
      const next = Math.tanh(psi + this.e * Math.atanh(this.e * s))
      if (next === s) break
      s = next
    }
    return { lat: Math.asin(s) / DEG, lon: wrapLon(this.lon0 + Math.atan2(v[1], v[0]) / (this.alpha * DEG)) }
  }

  /** Length on the sphere per true length. */
  scale(lat: number): number {
    const s = Math.sin(lat * DEG)
    const c = Math.cos(lat * DEG)
    const n = this.a / Math.sqrt(1 - this.e * this.e * s * s)
    const sinB = Math.tanh(this.alpha * this.isometric(s) + this.k)
    return (this.alpha * this.radius * Math.sqrt(1 - sinB * sinB)) / (n * c)
  }
}

/**
 * A flat map of the sphere. `basis` is the center of the map, the direction of
 * the map's first axis, and of its second. Outputs are in sphere radii.
 */
class SphereMap {
  private readonly kind: 'stereographic' | 'mercator'
  private readonly b: [Vec3, Vec3, Vec3]
  constructor(kind: 'stereographic' | 'mercator', basis: [Vec3, Vec3, Vec3]) {
    this.kind = kind
    this.b = basis
  }
  get up(): Vec3 {
    return this.b[0]
  }

  forward(v: Vec3): [number, number] {
    const [p, q, r] = this.turn(v)
    if (this.kind === 'mercator') return [Math.atan2(q, p), Math.atanh(r)]
    return [(2 * q) / (1 + p), (2 * r) / (1 + p)]
  }

  inverse(s: number, t: number): Vec3 {
    let p: number
    let q: number
    let r: number
    if (this.kind === 'mercator') {
      r = Math.tanh(t)
      const c = 1 / Math.cosh(t)
      p = Math.cos(s) * c
      q = Math.sin(s) * c
    } else {
      const u = s / 2
      const w = t / 2
      const m = u * u + w * w
      p = (1 - m) / (1 + m)
      q = (2 * u) / (1 + m)
      r = (2 * w) / (1 + m)
    }
    const [a, b, c] = this.b
    return [a[0] * p + b[0] * q + c[0] * r, a[1] * p + b[1] * q + c[1] * r, a[2] * p + b[2] * q + c[2] * r]
  }

  /** Map length per sphere length. The same in every direction, because the map keeps angles. */
  scale(v: Vec3): number {
    const [p, , r] = this.turn(v)
    return this.kind === 'mercator' ? 1 / Math.sqrt(1 - r * r) : 2 / (1 + p)
  }

  /** Which way a direction on the sphere points on the map. */
  direction(v: Vec3, along: Vec3): [number, number] {
    const [p, q, r] = this.turn(v)
    const [dp, dq, dr] = this.turn(along)
    if (this.kind === 'mercator') {
      const c = Math.sqrt(p * p + q * q)
      return [(p * dq - q * dp) / c, dr / c]
    }
    const m = 1 + p
    return [dq / m - (q * dp) / (m * m), dr / m - (r * dp) / (m * m)]
  }

  private turn(v: Vec3): Vec3 {
    return [dot(v, this.b[0]), dot(v, this.b[1]), dot(v, this.b[2])]
  }
}

class Frame implements EarthFrame {
  readonly spec: FrameSpec
  readonly origin: LatLon
  readonly planetRadius: number
  private readonly sphere: ConformalSphere
  private readonly map: SphereMap
  private readonly cos: number
  private readonly sin: number
  private readonly x0: number = 0
  private readonly z0: number = 0

  constructor(spec: FrameSpec, sphere: ConformalSphere, map: SphereMap, origin: LatLon) {
    this.spec = spec
    this.sphere = sphere
    this.map = map
    this.origin = { lat: origin.lat, lon: origin.lon }
    this.planetRadius = sphere.radius * REFRACTION
    // Turn the map so north is up at its center.
    const [s, t] = map.direction(map.up, compassAt(map.up).north)
    const len = Math.hypot(s, t)
    this.cos = t / len
    this.sin = s / len
    const o = this.toWorld(origin.lat, origin.lon)
    this.x0 = o.x
    this.z0 = o.z
  }

  toWorld(lat: number, lon: number): { x: number; z: number } {
    const [s, t] = this.map.forward(this.sphere.vector(lat, lon))
    const r = this.sphere.radius
    return { x: r * (s * this.cos - t * this.sin) - this.x0, z: -r * (s * this.sin + t * this.cos) - this.z0 }
  }

  toGeo(x: number, z: number): LatLon {
    return this.sphere.geo(this.unproject(x, z))
  }

  northAt(x: number, z: number): number {
    const v = this.unproject(x, z)
    const [s, t] = this.map.direction(v, compassAt(v).north)
    return Math.atan2(-(s * this.cos - t * this.sin), s * this.sin + t * this.cos)
  }

  scaleAt(x: number, z: number): number {
    const v = this.unproject(x, z)
    return this.map.scale(v) * this.sphere.scale(this.sphere.geo(v).lat)
  }

  private unproject(x: number, z: number): Vec3 {
    const r = this.sphere.radius
    const east = (x + this.x0) / r
    const north = -(z + this.z0) / r
    return this.map.inverse(east * this.cos + north * this.sin, north * this.cos - east * this.sin)
  }
}

// --- distances on the ellipsoid ---

/** Shortest distance over the ground in meters, good to a millimeter. */
export function geoDistance(a: LatLon, b: LatLon): number {
  return geodesic(a, b).distance
}

/** Compass direction in degrees (0 north, 90 east) to set out in, to reach `b` from `a` by the shortest path. */
export function geoBearing(a: LatLon, b: LatLon): number {
  return geodesic(a, b).bearing
}

// Vincenty's inverse method on WGS84.
function geodesic(p: LatLon, q: LatLon): { distance: number; bearing: number } {
  const { a, f } = WGS84
  const b = a * (1 - f)
  const L = wrapLon(q.lon - p.lon) * DEG
  if (Math.abs(p.lat - q.lat) < 1e-12 && Math.abs(L) < 1e-14) return { distance: 0, bearing: 0 }
  const U1 = Math.atan((1 - f) * Math.tan(p.lat * DEG))
  const U2 = Math.atan((1 - f) * Math.tan(q.lat * DEG))
  const [s1, c1, s2, c2] = [Math.sin(U1), Math.cos(U1), Math.sin(U2), Math.cos(U2)]
  let lambda = L
  for (let i = 0; i < 100; i++) {
    const sl = Math.sin(lambda)
    const cl = Math.cos(lambda)
    const sinSigma = Math.hypot(c2 * sl, c1 * s2 - s1 * c2 * cl)
    const cosSigma = s1 * s2 + c1 * c2 * cl
    const sigma = Math.atan2(sinSigma, cosSigma)
    const sinAlpha = sinSigma === 0 ? 0 : (c1 * c2 * sl) / sinSigma
    const cos2Alpha = 1 - sinAlpha * sinAlpha
    const cos2m = cos2Alpha === 0 ? 0 : cosSigma - (2 * s1 * s2) / cos2Alpha
    const C = (f / 16) * cos2Alpha * (4 + f * (4 - 3 * cos2Alpha))
    const next = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2m + C * cosSigma * (-1 + 2 * cos2m * cos2m)))
    if (Math.abs(next) > Math.PI) break
    if (Math.abs(next - lambda) < 1e-13) {
      const u2 = (cos2Alpha * (a * a - b * b)) / (b * b)
      const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
      const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
      const dSigma =
        B *
        sinSigma *
        (cos2m + (B / 4) * (cosSigma * (-1 + 2 * cos2m ** 2) - (B / 6) * cos2m * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2m ** 2)))
      return {
        distance: b * A * (sigma - dSigma),
        bearing: (Math.atan2(c2 * Math.sin(next), c1 * s2 - s1 * c2 * Math.cos(next)) / DEG + 360) % 360,
      }
    }
    lambda = next
  }
  // Nearly opposite sides of the Earth: the method doesn't settle, and a sphere is close enough.
  const h = Math.sin(((q.lat - p.lat) * DEG) / 2) ** 2 + Math.cos(p.lat * DEG) * Math.cos(q.lat * DEG) * Math.sin(L / 2) ** 2
  const y = Math.sin(L) * Math.cos(q.lat * DEG)
  const x = Math.cos(p.lat * DEG) * Math.sin(q.lat * DEG) - Math.sin(p.lat * DEG) * Math.cos(q.lat * DEG) * Math.cos(L)
  return { distance: 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h))), bearing: (Math.atan2(y, x) / DEG + 360) % 360 }
}

/** Where you end up after `distance` meters in a compass direction. */
export function geoDestination(from: LatLon, bearing: number, distance: number): LatLon {
  const { a, f } = WGS84
  const b = a * (1 - f)
  const al1 = bearing * DEG
  const tanU1 = (1 - f) * Math.tan(from.lat * DEG)
  const cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1)
  const sinU1 = tanU1 * cosU1
  const sigma1 = Math.atan2(tanU1, Math.cos(al1))
  const sinAl = cosU1 * Math.sin(al1)
  const cos2Al = 1 - sinAl * sinAl
  const u2 = (cos2Al * (a * a - b * b)) / (b * b)
  const A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)))
  const B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)))
  let sigma = distance / (b * A)
  let cos2m = 0
  for (let i = 0; i < 100; i++) {
    cos2m = Math.cos(2 * sigma1 + sigma)
    const ss = Math.sin(sigma)
    const cs = Math.cos(sigma)
    const d = B * ss * (cos2m + (B / 4) * (cs * (-1 + 2 * cos2m ** 2) - (B / 6) * cos2m * (-3 + 4 * ss ** 2) * (-3 + 4 * cos2m ** 2)))
    const next = distance / (b * A) + d
    if (Math.abs(next - sigma) < 1e-14) break
    sigma = next
  }
  const ss = Math.sin(sigma)
  const cs = Math.cos(sigma)
  const t = sinU1 * ss - cosU1 * cs * Math.cos(al1)
  const lat = Math.atan2(sinU1 * cs + cosU1 * ss * Math.cos(al1), (1 - f) * Math.hypot(sinAl, t))
  const lambda = Math.atan2(ss * Math.sin(al1), cosU1 * cs - sinU1 * ss * Math.cos(al1))
  const C = (f / 16) * cos2Al * (4 + f * (4 - 3 * cos2Al))
  const L = lambda - (1 - C) * f * sinAl * (sigma + C * ss * (cos2m + C * cs * (-1 + 2 * cos2m ** 2)))
  return { lat: lat / DEG, lon: wrapLon(from.lon + L / DEG) }
}

/** Bring a longitude into -180..180. */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180

// --- small vector helpers ---

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(...v)
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** East and north on the sphere at a point. At a pole, any pair will do. */
function compassAt(up: Vec3): { east: Vec3; north: Vec3 } {
  const flat = Math.hypot(up[0], up[1])
  const east: Vec3 = flat < 1e-12 ? [0, 1, 0] : [-up[1] / flat, up[0] / flat, 0]
  return { east, north: cross(up, east) }
}

/** Points every 50 km or so along the legs, so a long leg counts for more than a short one. */
function densify(points: LatLon[]): LatLon[] {
  const out: LatLon[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const d = geoDistance(a, points[i])
    const n = Math.max(1, Math.ceil(d / 50_000))
    const bearing = geoBearing(a, points[i])
    for (let k = 1; k < n; k++) out.push(geoDestination(a, bearing, (d * k) / n))
    out.push(points[i])
  }
  return out
}

/** Pole of the great circle that passes closest to all the points: the direction they spread out least in. */
function bestPlaneNormal(points: Vec3[]): Vec3 {
  const m = [0, 0, 0, 0, 0, 0]
  for (const [x, y, z] of points) {
    m[0] += x * x
    m[1] += x * y
    m[2] += x * z
    m[3] += y * y
    m[4] += y * z
    m[5] += z * z
  }
  // Jacobi rotations. A 3 by 3 matrix settles to full precision in a few sweeps.
  const a = [
    [m[0], m[1], m[2]],
    [m[1], m[3], m[4]],
    [m[2], m[4], m[5]],
  ]
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  for (let sweep = 0; sweep < 24; sweep++) {
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[p][q]) < 1e-300) continue
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1)
      const s = t * c
      for (let k = 0; k < 3; k++) {
        const [kp, kq] = [a[k][p], a[k][q]]
        a[k][p] = c * kp - s * kq
        a[k][q] = s * kp + c * kq
      }
      for (let k = 0; k < 3; k++) {
        const [pk, qk] = [a[p][k], a[q][k]]
        a[p][k] = c * pk - s * qk
        a[q][k] = s * pk + c * qk
      }
      for (let k = 0; k < 3; k++) {
        const [kp, kq] = [v[k][p], v[k][q]]
        v[k][p] = c * kp - s * kq
        v[k][q] = s * kp + c * kq
      }
    }
  }
  const least = [0, 1, 2].reduce((best, i) => (a[i][i] < a[best][best] ? i : best), 0)
  return normalize([v[0][least], v[1][least], v[2][least]])
}
