/**
 * Pack Natural Earth's names, lakes, and rivers into `places.bin` and `waters.bin`.
 * Needs the 1:10m shapefiles named below in `.cache/naturalearth`, from naturalearthdata.com:
 *   node packages/world/data/bake-places.ts
 */
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'fflate'
import { readShapefile, type ShapeRecord } from '../../../tools/lib/geo-shapefile.ts'
import { LANDMARKS } from './landmarks.ts'

const load = (name: string) => readShapefile(new URL(`../../../.cache/naturalearth/ne_10m_${name}.zip`, import.meta.url).pathname)
const text = (r: ShapeRecord, ...keys: string[]) =>
  keys.map((k) => String(r.fields[k] ?? r.fields[k.toUpperCase()] ?? '')).find(Boolean) ?? ''
const number = (r: ShapeRecord, key: string) => Number(r.fields[key] ?? r.fields[key.toUpperCase()] ?? 0) || 0

interface Row {
  name: string
  also: string[]
  region: string
  lat: number
  lon: number
  /** People for towns, meters for mountains, the year they were filled for reservoirs. */
  size: number
  kind: string
  /** 0 is known worldwide, 12 is local. */
  rank: number
}
const rows: Row[] = []
const add = (r: Row) => {
  if (!r.name) return
  // Map labels write big regions in capitals.
  const tidy = (s: string) =>
    s === s.toUpperCase() && s.length > 3 ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()) : s
  const name = tidy(
    r.name
      .replace(/[\t|\n]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
  const seen = new Set([name])
  rows.push({
    ...r,
    name,
    kind: r.kind.replace('range/mtn', 'mountain range'),
    also: r.also.map((a) => tidy(a.trim())).filter((a) => a && !seen.has(a) && seen.add(a)),
  })
}
const alternatives = (r: ShapeRecord, ...keys: string[]) => keys.flatMap((k) => text(r, k).split(/[|,;]/))

for (const r of load('populated_places')) {
  const people = Math.max(number(r, 'POP_MAX'), 0)
  add({
    name: text(r, 'NAME'),
    also: alternatives(r, 'NAME_EN', 'NAMEASCII', 'NAMEALT', 'MEGANAME'),
    region: [text(r, 'ADM1NAME'), text(r, 'ADM0NAME')].filter(Boolean).join(', '),
    lat: number(r, 'LATITUDE'),
    lon: number(r, 'LONGITUDE'),
    size: people,
    kind: people >= 100_000 ? 'city' : 'town',
    rank: number(r, 'SCALERANK'),
  })
}
for (const r of load('geography_regions_elevation_points')) {
  const kind = text(r, 'featurecla')
  add({
    name: text(r, 'name'),
    also: alternatives(r, 'name_en', 'name_alt', 'label'),
    region: text(r, 'subregion', 'region'),
    lat: r.parts[0][1],
    lon: r.parts[0][0],
    size: number(r, 'elevation'),
    kind: kind === 'mountain' ? 'mountain' : 'landform',
    rank: number(r, 'scalerank'),
  })
}
for (const r of load('geography_regions_points'))
  add({
    name: text(r, 'name'),
    also: alternatives(r, 'name_en', 'name_alt', 'label'),
    region: text(r, 'subregion', 'region'),
    lat: r.parts[0][1],
    lon: r.parts[0][0],
    size: 0,
    kind: text(r, 'featurecla').toLowerCase() || 'landform',
    rank: number(r, 'scalerank'),
  })
const lakes = [...load('lakes'), ...load('lakes_north_america'), ...load('lakes_europe')]
const isReservoir = (r: ShapeRecord) => text(r, 'featurecla') === 'Reservoir'
const polygons: [ShapeRecord[], (r: ShapeRecord) => string][] = [
  [load('geography_marine_polys'), (r) => text(r, 'featurecla').toLowerCase()],
  [load('geography_regions_polys'), (r) => text(r, 'FEATURECLA').toLowerCase()],
  [lakes, (r) => (isReservoir(r) ? 'reservoir' : 'lake')],
]
for (const [records, kind] of polygons)
  for (const r of records) {
    if (!text(r, 'name') || r.parts.length === 0) continue
    const c = middle(r.parts)
    add({
      name: text(r, 'name'),
      also: alternatives(r, 'name_en', 'name_alt', 'namealt', 'label'),
      region: text(r, 'subregion', 'region'),
      lat: c.lat,
      lon: c.lon,
      size: records === lakes && isReservoir(r) ? Math.max(0, number(r, 'year')) : 0,
      kind: kind(r),
      rank: number(r, 'scalerank'),
    })
  }
for (const [name, lat, lon, kind, region, ...also] of LANDMARKS) add({ name, also, region, lat, lon, size: 0, kind, rank: 1 })

const table = rows
  .map((r) => [r.name, r.also.join('|'), r.region, r.kind, r.lat.toFixed(4), r.lon.toFixed(4), r.size || '', r.rank].join('\t'))
  .join('\n')
save('places.bin', new TextEncoder().encode(table))
console.log(`${rows.length} places`)

// --- lakes and rivers ---

/** Degrees per unit. About 50 m. */
const UNIT = 0.0005
const shapes: Record<string, unknown>[] = []
const numbers: number[] = []
const writeLine = (part: number[], tolerance: number) => {
  const p = simplify(part, tolerance)
  numbers.push(p.length / 2)
  let x = 0
  let y = 0
  for (let i = 0; i < p.length; i += 2) {
    const [a, b] = [Math.round(p[i] / UNIT), Math.round(p[i + 1] / UNIT)]
    numbers.push(a - x, b - y)
    x = a
    y = b
  }
}
const known = new Set<string>()
for (const r of lakes) {
  const c = middle(r.parts)
  const id = `${c.lat.toFixed(1)},${c.lon.toFixed(1)},${text(r, 'name')}`
  if (known.has(id)) continue
  known.add(id)
  const made = isReservoir(r)
  const year = number(r, 'year')
  shapes.push({ t: made ? 'r' : 'l', n: text(r, 'name'), y: year > 0 ? year : undefined, p: r.parts.length })
  for (const part of r.parts) writeLine(part, 0.0018)
}
/** Years in which canals opened. The map calls several of them rivers. */
const OPENED: Record<string, number> = {
  'Suez Canal': 1869,
  'Ismailiya Canal': 1863,
  'Caledonian Canal': 1822,
  'Volga–Don Canal': 1952,
  'Panama Canal': 1914,
  'White Sea – Baltic Canal': 1933,
  'Moscow Canal': 1937,
  'Erie Canal': 1825,
  'Welland Canal': 1829,
  'Rapidan Dam Canal of the Rappahannock Navigation': 1849,
}
for (const file of ['rivers_lake_centerlines', 'rivers_north_america', 'rivers_europe'])
  for (const r of load(file)) {
    if (!text(r, 'name') || text(r, 'featurecla').startsWith('Lake')) continue
    const name = text(r, 'name_en', 'name')
    const dug = text(r, 'featurecla') === 'Canal' || name in OPENED
    shapes.push({ t: dug ? 'c' : 'v', n: name, y: dug ? (OPENED[name] ?? 1850) : undefined, k: number(r, 'scalerank'), p: r.parts.length })
    for (const part of r.parts) writeLine(part, 0.007)
  }
const head = new TextEncoder().encode(JSON.stringify({ unit: UNIT, shapes }))
const body = varints(numbers)
const all = new Uint8Array(4 + head.length + body.length)
new DataView(all.buffer).setUint32(0, head.length, true)
all.set(head, 4)
all.set(body, 4 + head.length)
save('waters.bin', all)
console.log(`${shapes.length} lakes and rivers, ${numbers.length / 2} points`)

function save(name: string, bytes: Uint8Array) {
  const packed = deflateSync(bytes, { level: 9 })
  writeFileSync(new URL(name, import.meta.url), packed)
  console.log(`${name}: ${(packed.length / 1024).toFixed(0)} KB`)
}

/** Zigzag then seven bits per byte, so small steps take one byte. */
function varints(values: number[]) {
  const out: number[] = []
  for (const v of values) {
    let n = v >= 0 ? v * 2 : -v * 2 - 1
    while (n > 127) {
      out.push((n & 127) | 128)
      n = Math.floor(n / 128)
    }
    out.push(n)
  }
  return Uint8Array.from(out)
}

function middle(parts: number[][]) {
  const ring = parts.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a))
  const a = area(ring)
  let x = 0
  let y = 0
  for (let i = 0; i + 3 < ring.length; i += 2) {
    const c = ring[i] * ring[i + 3] - ring[i + 2] * ring[i + 1]
    x += (ring[i] + ring[i + 2]) * c
    y += (ring[i + 1] + ring[i + 3]) * c
  }
  return Math.abs(a) < 1e-9 ? { lon: ring[0], lat: ring[1] } : { lon: x / (6 * a), lat: y / (6 * a) }
}

function area(r: number[]) {
  let s = 0
  for (let i = 0; i + 3 < r.length; i += 2) s += r[i] * r[i + 3] - r[i + 2] * r[i + 1]
  return s / 2
}

/** Drop points that lie within `tolerance` degrees of the line through their neighbors (Douglas and Peucker). */
function simplify(p: number[], tolerance: number): number[] {
  const n = p.length / 2
  if (n < 3) return p
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  // A closed ring has no length to measure from, so split it halfway.
  const middle = p[0] === p[2 * n - 2] && p[1] === p[2 * n - 1] ? n >> 1 : 0
  if (middle) keep[middle] = 1
  const stack = middle
    ? [
        [0, middle],
        [middle, n - 1],
      ]
    : [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop() as number[]
    const [ax, ay, dx, dy] = [p[a * 2], p[a * 2 + 1], p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]]
    const l = Math.hypot(dx, dy) || 1e-12
    let worst = tolerance
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((p[i * 2] - ax) * dy - (p[i * 2 + 1] - ay) * dx) / l
      if (d > worst) {
        worst = d
        at = i
      }
    }
    if (at > 0) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1])
  return out
}
