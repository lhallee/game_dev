import { DEG, lerp, mod, saturate } from '@gf/core'
import type { Environment } from '@gf/render'
import { Matrix3, Vector3 } from 'three'
import type { GeoFrame } from '../types.ts'
import { type GameDate, toJulianDay } from './calendar.ts'

/** Where something is in the sky, in degrees. Azimuth is a compass bearing: 90 is east. */
export interface SkyPlace {
  altitude: number
  azimuth: number
}

export interface SkyView {
  sun: SkyPlace
  moon: SkyPlace & {
    /** 0 is new, 0.5 is a half moon, 1 is full. */
    phase: number
    waxing: boolean
    /** Kilometers from the center of the Earth. */
    distance: number
  }
  /** `civil` still has light to read by, `nautical` has a visible horizon, and `night` is fully dark. */
  twilight: 'day' | 'civil' | 'nautical' | 'astronomical' | 'night'
}

export interface SunTimes {
  /** Local solar hours. Null when the sun stays up or down all day. */
  rise: number | null
  set: number | null
  /** When the sun is still 6° below the horizon, and when it gets there again. */
  dawn: number | null
  dusk: number | null
  /** When the sun stands highest. */
  noon: number
  /** Hours of sun. */
  dayLength: number
}

/**
 * The sky at a place and time: right to a few hundredths of a degree in recent
 * centuries and about a tenth in the Bronze Age. Based on Meeus, "Astronomical
 * Algorithms", chapters 12, 21, 25, and 47.
 */
export function skyView(lat: number, lon: number, date: GameDate): SkyView {
  const ut = universalDay(date, lon)
  const T = centuries(ut)
  const sidereal = siderealAngle(ut, lon)
  const s = sunPosition(T)
  const m = moonPosition(T)
  const sun = horizontal(s.ra, s.dec, lat, sidereal)
  const moon = horizontal(m.ra, m.dec, lat, sidereal)
  // The moon is close enough that standing on the surface instead of the center of the Earth moves it by up to a degree.
  moon.altitude -= (Math.asin(6378.14 / m.distance) * Math.cos(moon.altitude * DEG)) / DEG
  const behind = mod(m.longitude - s.longitude, 360)
  const apart = Math.acos(Math.cos(m.latitude * DEG) * Math.cos(behind * DEG)) / DEG
  const h = sun.altitude
  sun.altitude += refraction(sun.altitude)
  moon.altitude += refraction(moon.altitude)
  return {
    sun,
    moon: { ...moon, phase: apart / 180, waxing: behind < 180, distance: m.distance },
    twilight: h > -0.833 ? 'day' : h > -6 ? 'civil' : h > -12 ? 'nautical' : h > -18 ? 'astronomical' : 'night',
  }
}

/** Sunrise, sunset, and twilight for a day, in local solar hours. */
export function sunTimes(lat: number, lon: number, date: GameDate): SunTimes {
  const noonUt = universalDay({ ...date, hour: 12 }, lon)
  const { ra, dec } = sunPosition(centuries(noonUt))
  // The sun runs ahead of or behind the clock by up to 16 minutes through the year.
  const lag = mod(siderealAngle(noonUt, lon) - ra + 180, 360) - 180
  const noon = 12 - lag / 15
  // The sun's upper edge shows, lifted by refraction, while its center is still 0.833° below the horizon.
  const half = (below: number) => {
    const c = (Math.sin(-below * DEG) - Math.sin(lat * DEG) * Math.sin(dec * DEG)) / (Math.cos(lat * DEG) * Math.cos(dec * DEG))
    return c > 1 ? 0 : c < -1 ? null : Math.acos(c) / DEG / 15
  }
  const day = half(0.833)
  const light = half(6)
  return {
    rise: day ? noon - day : null,
    set: day ? noon + day : null,
    dawn: light ? noon - light : null,
    dusk: light ? noon + light : null,
    noon,
    dayLength: day === null ? 24 : day * 2,
  }
}

/** World direction of a place in the sky. `northYaw` comes from the frame's `northAt`. */
export function skyDirection(p: SkyPlace, northYaw = 0, out = new Vector3()): Vector3 {
  const yaw = northYaw - p.azimuth * DEG
  const flat = Math.cos(p.altitude * DEG)
  return out.set(-Math.sin(yaw) * flat, Math.sin(p.altitude * DEG), -Math.cos(yaw) * flat)
}

/**
 * Turns a direction in the world into star space, where stars never move:
 * +X points at the center of the galaxy and +Y at its north pole. Star
 * directions from `brightStars` are in the same space.
 */
export function starMatrix(lat: number, lon: number, date: GameDate, northYaw = 0, out = new Matrix3()): Matrix3 {
  const ut = universalDay(date, lon)
  const t = siderealAngle(ut, lon) * DEG
  const p = lat * DEG
  const [cp, sp, ct, st] = [Math.cos(p), Math.sin(p), Math.cos(t), Math.sin(t)]
  const [cy, sy] = [Math.cos(northYaw), Math.sin(northYaw)]
  // Rows are east, north, and up at this place, written in the equator's coordinates of the date.
  const east = [-st, ct, 0]
  const north = [-sp * ct, -sp * st, cp]
  const up = [cp * ct, cp * st, sp]
  // World X is part east and part north when the frame is turned; the same for Z.
  const x = east.map((e, i) => e * cy - north[i] * sy)
  const z = east.map((e, i) => -e * sy - north[i] * cy)
  local.set(x[0], up[0], z[0], x[1], up[1], z[1], x[2], up[2], z[2])
  return out.multiplyMatrices(EQUATOR_TO_STARS, precession(centuries(ut)).transpose()).multiply(local)
}
const local = new Matrix3()

/** From the equator and equinox of 2000 to galactic directions, with the galaxy's north pole along +Y. */
export const EQUATOR_TO_STARS = new Matrix3().set(
  -0.0548755604,
  -0.8734370902,
  -0.4838350155,
  -0.867666149,
  -0.1980763734,
  0.4559837762,
  -0.4941094279,
  0.44482963,
  -0.7469822445,
)

/**
 * Point the environment's sun, moon, and stars for a real place, date, and
 * hour. Call it whenever the clock moves; `position` is in world coordinates.
 */
export function applySky(env: Environment, frame: GeoFrame, date: GameDate, position: { x: number; y?: number; z: number }): SkyView {
  const { lat, lon } = frame.toGeo(position.x, position.z)
  const north = frame.northAt(position.x, position.z)
  const view = skyView(lat, lon, date)
  skyDirection(view.sun, north, env.sunDirection)
  skyDirection(view.moon, north, env.moonDirection)
  env.moonPhase = view.moon.phase
  env.altitude = Math.max(0, position.y ?? 0)
  starMatrix(lat, lon, date, north, env.starFrame)
  return view
}

// --- the numbers underneath ---

/** Days in universal time. Solar time runs four minutes later for each degree west. */
const universalDay = (d: GameDate, lon: number) => toJulianDay(d) - lon / 360

/** Centuries since 2000 on the even time scale that planets keep, which the slowing Earth drifts away from. */
const centuries = (ut: number) => (ut + deltaT(ut) / 86400 - 2451545) / 36525

/** Seconds that even time runs ahead of the Earth's rotation, by century from 1000 BC (Morrison and Stephenson, 2004), then by half century. */
const SLOWING = [
  25400, 23700, 22000, 20400, 18800, 17190, 15530, 14080, 12790, 11640, 10580, 9600, 8640, 7680, 6700, 5710, 4740, 3810, 2960, 2200, 1570,
  1090, 740, 490, 320, 200, 120, 9,
]
const SLOWING_LATE = [9, 13, 14, 7, -3, 29, 64, 93]

/** @internal */
export function deltaT(jd: number): number {
  const year = 2000 + (jd - 2451545) / 365.25
  if (year < -1000 || year >= 2050) return (year < 0 ? -20 : -110) + 32 * ((year - 1820) / 100) ** 2
  const late = year >= 1700
  const table = late ? SLOWING_LATE : SLOWING
  const x = late ? (year - 1700) / 50 : (year + 1000) / 100
  const i = Math.min(Math.floor(x), table.length - 2)
  return lerp(table[i], table[i + 1], x - i)
}

/** Which way the turning sky faces: the right ascension overhead, in degrees. */
function siderealAngle(ut: number, lon: number) {
  const T = (ut - 2451545) / 36525
  return mod(280.46061837 + 360.98564736629 * (ut - 2451545) + 0.000387933 * T * T + lon, 360)
}

/** Tilt of the Earth's axis in degrees. Good for ten thousand years either way (Laskar). */
function tilt(T: number) {
  const u = T / 100
  const c = [2.45, 5.79, 27.87, 7.12, -39.05, -249.67, -51.38, 1999.25, -1.55, -4680.93, 84381.448]
  return c.reduce((a, b) => a * u + b, 0) / 3600
}

function toEquator(longitude: number, latitude: number, e: number) {
  const [l, b, o] = [longitude * DEG, latitude * DEG, e * DEG]
  return {
    ra: mod(Math.atan2(Math.sin(l) * Math.cos(o) - Math.tan(b) * Math.sin(o), Math.cos(l)) / DEG, 360),
    dec: Math.asin(Math.sin(b) * Math.cos(o) + Math.cos(b) * Math.sin(o) * Math.sin(l)) / DEG,
  }
}

/** @internal Apparent position of the sun, in degrees. `T` is centuries since 2000. */
export function sunPosition(T: number) {
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG
  const node = (125.04 - 1934.136 * T) * DEG
  const center =
    (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)
  const longitude = mod(280.46646 + 36000.76983 * T + 0.0003032 * T * T + center - 0.00569 - 0.00478 * Math.sin(node), 360)
  return { longitude, ...toEquator(longitude, 0, tilt(T) + 0.00256 * Math.cos(node)) }
}

/** Main terms of the moon's motion: multiples of D, M, M', and F, then longitude (1e-6 degrees) and distance (meters). */
const MOON = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445],
  [4, 0, 0, 0, 3861, -11650],
  [2, 0, -3, 0, 3665, 14403],
]
/** The same for latitude (1e-6 degrees). */
const MOON_NORTH = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
]

/** @internal Position of the moon seen from the center of the Earth, in degrees and kilometers. */
export function moonPosition(T: number) {
  const mean = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T + (T * T * T) / 538841
  const args = [
    297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + (T * T * T) / 545868,
    357.5291092 + 35999.0502909 * T - 0.0001536 * T * T,
    134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + (T * T * T) / 69699,
    93.272095 + 483202.0175233 * T - 0.0036539 * T * T - (T * T * T) / 3526000,
  ].map((d) => mod(d, 360) * DEG)
  const E = 1 - 0.002516 * T - 0.0000074 * T * T
  let l = 0
  let r = 0
  let b = 0
  for (const t of MOON) {
    const a = t[0] * args[0] + t[1] * args[1] + t[2] * args[2] + t[3] * args[3]
    const k = E ** Math.abs(t[1])
    l += t[4] * k * Math.sin(a)
    r += t[5] * k * Math.cos(a)
  }
  for (const t of MOON_NORTH) b += t[4] * E ** Math.abs(t[1]) * Math.sin(t[0] * args[0] + t[1] * args[1] + t[2] * args[2] + t[3] * args[3])
  // Pulls from Venus and from the flattened Earth.
  l += 3958 * Math.sin((119.75 + 131.849 * T) * DEG) + 1962 * Math.sin(mean * DEG - args[3])
  b += -2235 * Math.sin(mean * DEG)
  const wobble = -0.00478 * Math.sin((125.04 - 1934.136 * T) * DEG)
  const longitude = mod(mean + l / 1e6 + wobble, 360)
  const latitude = b / 1e6
  return { longitude, latitude, distance: 385000.56 + r / 1000, ...toEquator(longitude, latitude, tilt(T)) }
}

/** @internal The slow wobble of the Earth's axis: turns directions of 2000 into directions of the date. */
export function precession(T: number): Matrix3 {
  const s = DEG / 3600
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * s
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * s
  const theta = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * s
  const [ca, sa, cz, sz, ct, st] = [Math.cos(zeta), Math.sin(zeta), Math.cos(z), Math.sin(z), Math.cos(theta), Math.sin(theta)]
  return new Matrix3().set(
    ca * ct * cz - sa * sz,
    -sa * ct * cz - ca * sz,
    -st * cz,
    ca * ct * sz + sa * cz,
    -sa * ct * sz + ca * cz,
    -st * sz,
    ca * st,
    -sa * st,
    ct,
  )
}

function horizontal(ra: number, dec: number, lat: number, sidereal: number): SkyPlace {
  const [h, d, p] = [(sidereal - ra) * DEG, dec * DEG, lat * DEG]
  return {
    altitude: Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h)) / DEG,
    azimuth: mod(180 + Math.atan2(Math.sin(h), Math.cos(h) * Math.sin(p) - Math.tan(d) * Math.cos(p)) / DEG, 360),
  }
}

/** Air bends light over the horizon: everything low looks about half a degree higher. */
function refraction(altitude: number) {
  const h = Math.max(altitude, -1.5)
  const lift = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * DEG) / 60
  return lift * saturate((altitude + 4) / 2.5)
}
