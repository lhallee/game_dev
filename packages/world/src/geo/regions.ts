import { pixelSize } from './mercator.ts'

/**
 * What a map of the world can't say about itself: how good the survey is in
 * each country, where land lies below the sea without being wet, and which
 * waters people made. Boxes are south, west, north, east in degrees.
 */
type Box = readonly [south: number, west: number, north: number, east: number]
const inBox = (b: Box, lat: number, lon: number) => lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3]

/** Resolution of the elevation survey in meters, and whether it shows bare ground instead of roofs and treetops. */
const SURVEYS: [box: Box, meters: number, bare: boolean][] = [
  [[24.4, -125, 49.1, -66.8], 10, true], // United States
  [[18.8, -160.5, 22.4, -154.7], 10, true], // Hawaii
  [[57.8, 4.4, 71.3, 31.2], 10, true], // Norway
  [[46.35, 9.5, 49.1, 17.2], 10, true], // Austria
  [[-47.4, 166.3, -34.3, 178.7], 8, true], // New Zealand
  [[49.8, -6.5, 55.9, 1.9], 10, true], // England and Wales
  [[60, -180, 84, 180], 12, false], // Arctic
  [[41.6, -141.1, 60, -52.5], 22, false], // Canada
  [[14.5, -117.2, 32.8, -86.7], 22, false], // Mexico
]
const surveyAt = (lat: number, lon: number) => SURVEYS.find((s) => inBox(s[0], lat, lon)) ?? [null, 30, false]

/** The finest zoom that still shows new information. Beyond it, tiles only repeat the same survey. */
export function finestZoom(lat: number, lon: number): number {
  const meters = surveyAt(lat, lon)[1] as number
  return Math.max(8, Math.min(15, Math.floor(Math.log2(pixelSize(0, lat) / (0.62 * meters)))))
}

/** Smallest distance the survey can tell apart, in meters. */
export const surveyMeters = (lat: number, lon: number) => surveyAt(lat, lon)[1] as number

/** Whether roofs and treetops were removed from the heights. */
export const isBareGround = (lat: number, lon: number) => surveyAt(lat, lon)[2] as boolean

/** Places lower than the sea but cut off from it. `level` is the lake that fills the bottom, or null if it's dry. */
const BASINS: { name: string; box: Box; level: number | null; since?: number }[] = [
  { name: 'Caspian Sea', box: [36.3, 46.2, 47.6, 55.2], level: -28 },
  // It has dropped more than twenty meters since the survey, which this follows.
  { name: 'Dead Sea', box: [31, 35.28, 31.82, 35.62], level: -413 },
  { name: 'Sea of Galilee', box: [32.69, 35.5, 32.91, 35.66], level: -212 },
  { name: 'Jordan Valley', box: [31.8, 35.35, 32.72, 35.68], level: null },
  { name: 'Lake Moeris', box: [29.2, 30.3, 29.65, 31.1], level: -44 },
  { name: 'Qattara Depression', box: [28.9, 25.6, 30.6, 29.3], level: null },
  { name: 'Salton Sea', box: [33.05, -116.2, 33.56, -115.5], level: -71, since: 1905 },
  { name: 'Imperial Valley', box: [32.4, -116.4, 33.9, -115], level: null },
  { name: 'Death Valley', box: [35.6, -117.2, 36.9, -116.4], level: null },
  { name: 'Turpan Depression', box: [42.2, 88.3, 43.3, 90.3], level: null },
  { name: 'Danakil Depression', box: [12.8, 39.8, 14.9, 41.2], level: null },
  { name: 'Lake Assal', box: [11.55, 42.3, 11.75, 42.5], level: -155 },
  { name: 'Lake Eyre', box: [-29.7, 136.2, -27.3, 138.4], level: null },
  { name: 'Laguna del Carbon', box: [-49.9, -68.8, -49.2, -68], level: null },
  { name: 'Karagiye', box: [43.1, 51.3, 43.8, 52.2], level: null },
]
export const basinAt = (lat: number, lon: number, year: number) =>
  BASINS.find((b) => inBox(b.box, lat, lon) && !(b.since && year < b.since && b.level !== null)) ??
  BASINS.find((b) => inBox(b.box, lat, lon) && b.level === null) ??
  (BASINS.some((b) => inBox(b.box, lat, lon)) ? { name: '', box: [0, 0, 0, 0] as Box, level: null } : null)

/** Regions with almost no natural lakes. What looks like one is a reservoir, filled around the given year. */
const MADE_LAKES: [box: Box, year: number][] = [
  [[33.2, -103, 39.5, -77.6], 1920], // Southern Plains to the Piedmont
  [[31.2, -100, 33.2, -81.5], 1930], // Gulf states inland
  [[36, -9.6, 43.2, -0.5], 1930], // Iberia
  [[36.6, 126, 38.6, 129.6], 1940], // Korea
  [[9, 73.5, 25, 85.5], 1890], // Deccan. Many village tanks are far older.
  [[-34, 16, -22.5, 31.5], 1925], // South Africa
  [[-37, 144, -24, 151.5], 1930], // Inland eastern Australia
  [[-16, -46, -3, -36], 1935], // Northeast Brazil
]
/** The year before which inland still water in this area shouldn't exist, or null where lakes are natural. */
export const lakesMadeAt = (lat: number, lon: number): number | null => MADE_LAKES.find((m) => inBox(m[0], lat, lon))?.[1] ?? null

/** Land won from the water. Ground in the box lying lower than `below` was water before `year`. */
const DRAINED: { name: string; box: Box; below: number; year: number }[] = [
  { name: 'Wieringermeer', box: [52.76, 4.95, 52.94, 5.12], below: -2, year: 1930 },
  { name: 'Noordoostpolder', box: [52.6, 5.58, 52.85, 5.96], below: -1.6, year: 1942 },
  { name: 'Flevoland', box: [52.24, 5.1, 52.62, 5.87], below: -1.9, year: 1957 },
  { name: 'Haarlemmermeer', box: [52.21, 4.55, 52.39, 4.8], below: -3.4, year: 1852 },
  { name: 'Beemster', box: [52.49, 4.83, 52.61, 5], below: -2.4, year: 1612 },
  { name: 'Schermer', box: [52.55, 4.74, 52.67, 4.88], below: -2.6, year: 1635 },
]
export const drainedAt = (south: number, west: number, north: number, east: number, year: number) =>
  DRAINED.filter((d) => year < d.year && d.box[0] < north && d.box[2] > south && d.box[1] < east && d.box[3] > west)

/** Ship canals wide enough to see from above, with the year they opened. */
export const CANALS: { name: string; year: number; width: number; path: [lat: number, lon: number][] }[] = [
  {
    name: 'Cape Cod Canal',
    year: 1914,
    width: 230,
    path: [
      [41.7415, -70.6195],
      [41.7455, -70.6035],
      [41.7485, -70.5885],
      [41.7605, -70.5715],
      [41.7705, -70.5575],
      [41.7755, -70.5405],
      [41.7772, -70.518],
      [41.7758, -70.499],
    ],
  },
  {
    name: 'Chesapeake and Delaware Canal',
    year: 1829,
    width: 220,
    path: [
      [39.5605, -75.575],
      [39.558, -75.62],
      [39.5435, -75.665],
      [39.5395, -75.71],
      [39.531, -75.75],
      [39.527, -75.79],
      [39.527, -75.815],
    ],
  },
  {
    name: 'Corinth Canal',
    year: 1893,
    width: 90,
    path: [
      [37.95, 22.958],
      [37.9345, 22.984],
      [37.916, 23.0085],
    ],
  },
  {
    name: 'Suez Canal',
    year: 1869,
    width: 440,
    path: [
      [31.27, 32.306],
      [31.2, 32.3048],
      [31.08, 32.3089],
      [30.96, 32.313],
      [30.84, 32.3171],
      [30.81, 32.3183],
      [30.78, 32.3171],
      [30.75, 32.3237],
      [30.72, 32.333],
      [30.69, 32.3417],
      [30.66, 32.3347],
      [30.63, 32.3276],
      [30.6, 32.3141],
      [30.575, 32.305],
    ],
  },
  {
    name: 'Suez Canal, Lake Timsah to the Bitter Lakes',
    year: 1869,
    width: 440,
    path: [
      [30.545, 32.313],
      [30.525, 32.33],
      [30.51, 32.3383],
      [30.48, 32.3446],
      [30.45, 32.3515],
      [30.42, 32.3568],
    ],
  },
  {
    name: 'Suez Canal, Bitter Lakes to Suez',
    year: 1869,
    width: 440,
    path: [
      [30.205, 32.555],
      [30.15, 32.5695],
      [30.09, 32.5714],
      [30.06, 32.5724],
      [30, 32.5829],
      [29.95, 32.585],
    ],
  },
  {
    name: 'New Suez Canal',
    year: 2015,
    width: 440,
    path: [
      [30.81, 32.3183],
      [30.78, 32.3259],
      [30.75, 32.3343],
      [30.72, 32.345],
      [30.69, 32.3528],
      [30.66, 32.3458],
      [30.63, 32.3388],
      [30.6, 32.3319],
      [30.57, 32.3347],
      [30.54, 32.3408],
      [30.51, 32.347],
      [30.48, 32.3534],
      [30.45, 32.357],
      [30.42, 32.3616],
    ],
  },
  {
    name: 'Kiel Canal',
    year: 1895,
    width: 260,
    path: [
      [53.89, 9.145],
      [53.97, 9.24],
      [54.1, 9.32],
      [54.21, 9.42],
      [54.285, 9.65],
      [54.33, 9.8],
      [54.35, 9.97],
      [54.365, 10.13],
    ],
  },
  {
    name: 'Panama Canal, Culebra Cut',
    year: 1914,
    width: 380,
    path: [
      [9.115, -79.72],
      [9.06, -79.67],
      [9.02, -79.62],
      [8.985, -79.58],
      [8.95, -79.565],
    ],
  },
]
