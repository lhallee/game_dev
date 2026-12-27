import { beforeAll, describe, expect, it, vi } from 'vitest'
import { type EarthOptions, type EarthSource, earthSource } from '../src/geo/earth.ts'
import { EarthCore, type EarthSpec } from '../src/geo/earth-core.ts'
import { winding } from '../src/geo/edits.ts'
import { defineEra, type EraDef, PRESENT } from '../src/geo/era.ts'
import { placeFrame } from '../src/geo/geodesy.ts'
import { groundShares, paintMap } from '../src/geo/map.ts'
import { mercToGeo, mercU, mercV } from '../src/geo/mercator.ts'
import { LandPack, type PackEntry, packHeights, unpackHeights, writePack } from '../src/geo/pack.ts'
import { DRY, GROUND_KINDS, type LandTile } from '../src/source.ts'
import { at, groundAt, ISLAND, islandCover, islandFetch, LAKE, LANDFILL, pair, TOWN } from './geo-island.ts'

// Working out a map tile takes about a second, and several times that on a busy machine.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 })

const frame = placeFrame(ISLAND)
const open = (o: Partial<EarthOptions> = {}) => earthSource({ frame, fetch: islandFetch, cover: islandCover, ...o })
const world = (e: number, n: number) => {
  const g = at(e, n)
  return frame.toWorld(g.lat, g.lon)
}
/** A square around a place given in kilometers from the middle of the island. */
const around = (s: Pick<EarthSource, 'tile'>, e: number, n: number, size: number, cells: number) => {
  const w = world(e, n)
  return s.tile(Math.round(w.x - size / 2), Math.round(w.z - size / 2), size, cells)
}
const trueHeight = (x: number, z: number) => {
  const g = frame.toGeo(x, z)
  return groundAt(g.lat, g.lon)
}
const kind = (t: LandTile, i: number) => GROUND_KINDS[t.kinds[i]]
const middle = (t: LandTile) => ((t.cells + 1) ** 2 - 1) / 2
const wet = (t: LandTile, i: number) => t.water[i] !== DRY

/** Points on an old river, in kilometers. */
const RIVER = [
  [-1.5, -3.4],
  [-3, -5],
  [-4.6, -7.4],
]

/** An era for the island, with a little of everything that a pack can say. */
const era: EraDef = {
  id: 'island-1500',
  name: 'The island in 1500',
  years: [1400, 1600],
  year: 1500,
  area: [{ at: pair(0, 0), km: 40 }],
  summary: 'Made up for tests.',
  calendar: { reckoning: 'julian', confidence: 'invented' },
  seaLevel: { meters: 0, confidence: 'invented' },
  cultures: [{ id: 'islanders', name: 'Islanders', languages: [], clothing: '', architecture: '', livelihood: '', confidence: 'invented' }],
  settlements: [
    {
      name: 'Lakeside',
      at: pair(1.2, 2.9),
      kind: 'village',
      population: 200,
      culture: 'islanders',
      style: 'cottage',
      confidence: 'invented',
    },
    {
      name: 'Westhaven',
      at: pair(-5.6, 1.4),
      kind: 'village',
      population: 300,
      culture: 'islanders',
      style: 'cottage',
      confidence: 'invented',
    },
  ],
  roads: [{ name: 'Hill road', through: [pair(1.2, 2.9), pair(-5.6, 1.4)], surface: 'dirt', width: 4, confidence: 'invented' }],
  edits: [
    { change: 'channel', path: RIVER.map(([e, n]) => pair(e, n)), width: 60, confidence: 'invented' },
    { change: 'land', ring: [pair(-0.4, 9), pair(0.4, 9), pair(0.4, 9.8), pair(-0.4, 9.8)], height: 3, confidence: 'invented' },
    { change: 'smooth', ring: [pair(-1.4, -0.4), pair(1.4, -0.4), pair(1.4, 1.6), pair(-1.4, 1.6)], confidence: 'invented' },
  ],
  sources: [],
}

// Every source works out its own map tiles, which is most of what these tests cost, so they share a few.
const now = open({ detail: 0 })
const lively = open({ seed: 5 })

describe('the land from a survey', () => {
  let hills: LandTile
  beforeAll(async () => {
    hills = await around(now, -1, 1.5, 4096, 128)
  })

  it('stands where it was measured', () => {
    const off: number[] = []
    for (let j = 0, i = 0; j <= hills.cells; j++)
      for (let c = 0; c <= hills.cells; c++, i++)
        if (!wet(hills, i))
          off.push(
            Math.abs(hills.heights[i] - trueHeight(hills.x + (c * hills.size) / hills.cells, hills.z + (j * hills.size) / hills.cells)),
          )
    off.sort((a, b) => a - b)
    // Streams cut a little into the ground, so not every sample can match.
    expect(off[Math.floor(off.length * 0.5)]).toBeLessThan(0.3)
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(2.5)
  })

  it('has level lakes, a sea at zero, and ground below all water', async () => {
    const lake = await around(now, LAKE.e, LAKE.n, 1536, 96)
    const levels = Array.from(lake.water).filter((v) => v !== DRY)
    expect(lake.water[middle(lake)]).toBeCloseTo(LAKE.level, 0)
    const still = levels.filter((v) => Math.abs(v - LAKE.level) < 0.6)
    expect(still.length).toBeGreaterThan(400)
    expect(Math.max(...still) - Math.min(...still)).toBeLessThan(0.25)
    const coast = await around(now, -7.2, 0, 2048, 96)
    let sea = 0
    for (const t of [lake, coast])
      for (let i = 0; i < t.water.length; i++) {
        if (!wet(t, i)) continue
        expect(t.heights[i]).toBeLessThan(t.water[i])
        if (t === coast && Math.abs(t.water[i]) < 1e-6) sea++
      }
    expect(sea).toBeGreaterThan(1000)
    // Beaches slope into the water: nothing dry lies below the sea.
    for (let i = 0; i < coast.heights.length; i++) if (!wet(coast, i)) expect(coast.heights[i]).toBeGreaterThan(-0.1)
  })

  it('names what covers the ground', async () => {
    const town = await around(now, TOWN.e, TOWN.n, 512, 32)
    expect(kind(town, middle(town))).toBe('cobble')
    const shares = groundShares(hills)
    expect(shares.some((s) => s.kind === 'forest' || s.kind === 'needles')).toBe(true)
    expect(shares.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(1, 6)
    // Roofs were measured 11 m up, but people walk on the streets.
    let worst = 0
    for (let i = 0; i < town.heights.length; i++)
      worst = Math.max(worst, Math.abs(town.heights[i] - trueHeight(town.x + (i % 33) * 16, town.z + Math.floor(i / 33) * 16)))
    expect(worst).toBeLessThan(4)
  })

  it('works from elevation alone', async () => {
    const bare = open({ cover: undefined, detail: 0 })
    const lake = await around(bare, LAKE.e, LAKE.n, 1024, 32)
    expect(lake.water[middle(lake)]).toBeCloseTo(LAKE.level, 0)
    const sea = await around(bare, -10, 0, 512, 16)
    expect(sea.water[middle(sea)]).toBeCloseTo(0, 6)
    const woods = await around(bare, -3, -1.5, 1024, 32)
    expect(Math.max(...woods.trees)).toBeGreaterThan(150)
  })
})

describe('squares of land', () => {
  it('meet without a seam at any size', async () => {
    for (const [size, cells] of [
      [64, 32],
      [512, 128],
      [4096, 64],
    ]) {
      // Across the west coast, the busiest ground there is.
      const w = world(-7, 0.4)
      const [x, z] = [Math.floor(w.x / size) * size, Math.floor(w.z / size) * size]
      const [left, right, below] = await Promise.all([
        lively.tile(x, z, size, cells),
        lively.tile(x + size, z, size, cells),
        lively.tile(x, z + size, size, cells),
      ])
      const n = cells + 1
      for (const key of ['heights', 'water', 'kinds', 'trees', 'moisture'] as const)
        for (let k = 0; k < n; k++) {
          expect(right[key][k * n], `${key} at ${size} m`).toBe(left[key][k * n + cells])
          expect(below[key][k], `${key} at ${size} m`).toBe(left[key][cells * n + k])
        }
    }
  })

  it('are the same whenever and in whatever order they are asked for', async () => {
    const twin = open({ seed: 5 })
    const spots = [
      [-7, 0.4],
      [-6.2, 0.9],
    ]
    const first = await Promise.all(spots.map(([e, n]) => around(lively, e, n, 1024, 48)))
    const second: LandTile[] = []
    for (const [e, n] of [...spots].reverse()) second.unshift(await around(twin, e, n, 1024, 48))
    expect(second).toEqual(first)
    // Invented detail is there, but stays small next to what was measured.
    const plain = await around(now, spots[1][0], spots[1][1], 1024, 48)
    expect(plain.heights).not.toEqual(first[1].heights)
    expect(Math.max(...plain.heights.map((h, i) => Math.abs(h - first[1].heights[i])))).toBeLessThan(6)
  })

  it('stop when nobody wants them any more', async () => {
    const stop = new AbortController()
    const job = lively.tile(20000, 0, 256, 16, stop.signal)
    stop.abort(new Error('walked away'))
    await expect(job).rejects.toThrow('walked away')
  })

  it('say what is wrong when the survey cannot be reached', async () => {
    await expect(open({ fetch: async () => null }).tile(0, 0, 256, 8)).rejects.toThrow(/No elevation tile at .* reachable/)
  })
})

describe('other years', () => {
  const past = open({ era: { year: 1700, packs: [] }, detail: 0 })

  it('take back land that was won from the water', async () => {
    const harbor = (s: EarthSource) => around(s, (LANDFILL.west + LANDFILL.east) / 2 + 0.2, 0, 256, 8)
    const [then, today] = await Promise.all([harbor(past), harbor(now)])
    expect(wet(today, middle(today))).toBe(false)
    expect(then.water[middle(then)] - then.heights[middle(then)]).toBeGreaterThan(0.2)
  })

  it('let nature have what people use today', async () => {
    // Nobody farmed the middle of the Pacific in 1700, as far as the general rules know.
    const field = await around(past, TOWN.e - 1.4, 0.3, 1024, 32)
    const kinds = new Set(groundShares(field).map((s) => s.kind))
    expect(kinds.has('crops')).toBe(false)
    expect(kinds.has('cobble')).toBe(false)
    expect(field.trees.reduce((a, b) => a + b, 0) / field.trees.length).toBeGreaterThan(80)
  })
})

describe('an era pack', () => {
  const spec: EarthSpec = {
    frame: frame.spec,
    era: { year: 1500, packs: [defineEra(era)] },
    date: null,
    packs: [],
    seed: 3,
    detail: 0,
  }
  let live: EarthCore
  beforeAll(async () => {
    live = await EarthCore.create(spec, { fetch: islandFetch, cover: islandCover })
  })

  it('puts its settlements and roads on the map', async () => {
    const features = await live.features(-8000, -8000, 8000, 8000)
    const named = (name: string) => features.find((f) => f.name === name)
    expect(named('Lakeside')).toMatchObject({
      kind: 'settlement',
      id: 'island-1500/Lakeside',
      data: { population: 200, culture: 'islanders', confidence: 'invented' },
    })
    const road = named('Hill road')
    expect(road?.kind).toBe('road')
    const points = road?.points ?? []
    const [from, to] = [world(1.2, 2.9), world(-5.6, 1.4)]
    expect(Math.hypot(points[0].x - from.x, points[0].z - from.z)).toBeLessThan(1)
    expect(Math.hypot(points[points.length - 1].x - to.x, points[points.length - 1].z - to.z)).toBeLessThan(1)
    // It goes around the steep parts, yet doesn't wander.
    const length = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0)
    const direct = Math.hypot(from.x - to.x, from.z - to.z)
    expect(length).toBeGreaterThan(direct)
    expect(length).toBeLessThan(direct * 1.6)
    // And it's really there.
    const p = points[points.length >> 1]
    const t = await live.tile(Math.round(p.x) - 16, Math.round(p.z) - 16, 32, 32)
    expect(Array.from(t.kinds, (k) => GROUND_KINDS[k]).filter((k) => k === 'dirt').length).toBeGreaterThan(40)
    // Today's town isn't on the map.
    expect(features.some((f) => f.data.source === 'Natural Earth' && f.kind === 'settlement')).toBe(false)
  })

  it('digs, fills, and smooths', async () => {
    // The river it describes winds from point to point, and runs downhill to the sea.
    const river = RIVER.map(([e, n]) => pair(e, n))
    const { points } = winding(river, 60)
    const levels: number[] = []
    for (const share of [0, 0.22, 0.45, 0.8]) {
      const [lat, lon] = points[Math.round(share * (points.length - 1))]
      const w = frame.toWorld(lat, lon)
      const t = await live.tile(Math.round(w.x) - 64, Math.round(w.z) - 64, 128, 16)
      expect(wet(t, middle(t)), `water at ${lat}, ${lon}`).toBe(true)
      levels.push(t.water[middle(t)])
    }
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeLessThanOrEqual(levels[i - 1] + 0.05)
    const fill = await around(live, 0, 9.4, 128, 16)
    expect(fill.heights[middle(fill)]).toBeCloseTo(3, 0)
    expect(wet(fill, middle(fill))).toBe(false)
    // Smoothing stretches the ground from rim to rim, so no point inside is higher than the rim.
    const top = await around(live, 0, 0.6, 128, 16)
    expect(top.heights[middle(top)]).toBeLessThan(trueHeight(top.x + 64, top.z + 64) - 5)
  })

  it('survives being baked and read back', async () => {
    const spot = world(-6.4, 1.4)
    const [x, z] = [Math.round(spot.x), Math.round(spot.z)]
    // Bake what one square needs.
    const entries: PackEntry[] = []
    const zoom = 12
    const [a, b] = [frame.toGeo(x - 1200, z - 1200), frame.toGeo(x + 1200, z + 1200)]
    for (let ty = Math.floor(mercV(a.lat) * 2 ** zoom); ty <= Math.floor(mercV(b.lat) * 2 ** zoom); ty++)
      for (let tx = Math.floor(mercU(a.lon) * 2 ** zoom); tx <= Math.floor(mercU(b.lon) * 2 ** zoom); tx++) {
        entries.push({ type: 'ground', tile: await live.ground(zoom, tx, ty) })
        entries.push({ type: 'heights', z: zoom, x: tx, y: ty, heights: await live.elevation.get(zoom, tx, ty) })
      }
    for (const s of live.streamBlocksIn(x - 1200, z - 1200, x + 1200, z + 1200))
      entries.push({ type: 'streams', block: await live.streamBlock(s.z, s.x, s.y) })
    const files = writePack(entries)
    const info = {
      format: 1,
      name: 'test',
      year: 1500,
      eras: ['island-1500'],
      zooms: [zoom],
      heights: [zoom],
      files: [...files.keys()],
      roads: [],
      credits: [],
    }
    // A pack with heights in it needs no survey at all.
    const asked: string[] = []
    const offline = await EarthCore.create(
      { ...spec, packs: ['land/island'] },
      {
        fetch: async (url) => {
          asked.push(url)
          if (url === 'land/island/index.json') return new TextEncoder().encode(JSON.stringify(info))
          return files.get(url.replace(/^land\/island\/|\.bin$/g, '')) ?? null
        },
      },
    )
    const [before, after] = await Promise.all([live, offline].map((c) => c.tile(x - 512, z - 512, 1024, 64)))
    let differ = 0
    for (let i = 0; i < before.heights.length; i++)
      if (wet(before, i) !== wet(after, i) || Math.abs(before.heights[i] - after.heights[i]) > 0.35) differ++
    expect(differ / before.heights.length).toBeLessThan(0.01)
    expect(asked.every((u) => u.startsWith('land/island/'))).toBe(true)
    const size = [...files.values()].reduce((sum, f) => sum + f.length, 0)
    expect(size / entries.length).toBeLessThan(60_000)
  })

  it('has streams that keep to the valleys and run downhill to the sea', async () => {
    const w = world(-3, -3)
    const [address] = live.streamBlocksIn(w.x, w.z, w.x + 1, w.z + 1)
    const b = await live.streamBlock(address.z, address.x, address.y)
    expect(b.starts.length).toBeGreaterThan(5)
    let reached = 0
    let longest = 0
    for (let l = 0; l + 1 < b.starts.length; l++) {
      if (b.starts[l + 1] - b.starts[l] > b.starts[longest + 1] - b.starts[longest]) longest = l
      for (let i = b.starts[l] + 1; i < b.starts[l + 1]; i++) {
        expect(b.level[i]).toBeLessThanOrEqual(b.level[i - 1] + 1e-3)
        expect(b.width[i]).toBeGreaterThan(0.3)
        if (b.level[i] < 1) reached++
      }
    }
    expect(reached).toBeGreaterThan(0)
    // Beside the longest one the ground is higher, taking both sides together.
    const n = (256 * 2 ** b.z) / 512
    const spot = (i: number) => {
      const g = mercToGeo((b.x + b.at[i * 2]) / n, (b.y + b.at[i * 2 + 1]) / n)
      return frame.toWorld(g.lat, g.lon)
    }
    let inside = 0
    let count = 0
    for (let i = b.starts[longest] + 4; i < b.starts[longest + 1] - 4; i += 3) {
      const [p, q, r] = [spot(i - 4), spot(i), spot(i + 4)]
      const l = Math.hypot(r.x - p.x, r.z - p.z)
      const [ax, az] = [(-(r.z - p.z) / l) * 150, ((r.x - p.x) / l) * 150]
      count++
      if (trueHeight(q.x + ax, q.z + az) + trueHeight(q.x - ax, q.z - az) > 2 * trueHeight(q.x, q.z)) inside++
    }
    expect(count).toBeGreaterThan(30)
    expect(inside / count).toBeGreaterThan(0.75)
  })
})

describe('land packs', () => {
  it('explain what is wrong with them', async () => {
    const text = (s: string) => async () => new TextEncoder().encode(s)
    await expect(LandPack.open('land/x', async () => null)).rejects.toThrow(/pnpm world bake/)
    await expect(LandPack.open('land/x', text('<!doctype html>'))).rejects.toThrow(/isn't a land pack/)
    await expect(LandPack.open('land/x', text('{"format":9}'))).rejects.toThrow(/Bake it again/)
    const spec: EarthSpec = { frame: frame.spec, era: PRESENT, date: null, packs: ['land/x'], seed: 1, detail: 1 }
    const info = { format: 1, name: 'x', year: 1500, eras: [], zooms: [12], heights: [], files: [], roads: [], credits: [] }
    await expect(EarthCore.create(spec, { fetch: text(JSON.stringify(info)) })).rejects.toThrow(/baked for the year 1500/)
  })

  it('keep heights to a quarter of a meter', () => {
    const h = Float32Array.from({ length: 65536 }, (_, i) => 900 * Math.sin(i / 7000) + (i % 256) * 3.1 - 411)
    const back = unpackHeights(packHeights(h))
    for (let i = 0; i < h.length; i += 97) expect(Math.abs(back[i] - h[i])).toBeLessThanOrEqual(0.126)
  })
})

describe('paintMap', () => {
  it('draws water blue and land in its colors', () => {
    const cells = 8
    const n = cells + 1
    const t: LandTile = {
      x: 0,
      z: 0,
      size: 800,
      cells,
      heights: Float32Array.from({ length: n * n }, (_, i) => (i % n < 4 ? -5 : 10)),
      water: Float32Array.from({ length: n * n }, (_, i) => (i % n < 4 ? 0 : DRY)),
      kinds: new Uint8Array(n * n).fill(GROUND_KINDS.indexOf('sand')),
      trees: new Uint8Array(n * n),
      moisture: new Uint8Array(n * n),
    }
    const m = paintMap(t)
    expect([m.width, m.height, m.data.length]).toEqual([n, n, n * n * 4])
    const pixel = (x: number, y: number) => Array.from(m.data.slice((y * n + x) * 4, (y * n + x) * 4 + 4))
    const [sea, land] = [pixel(1, 4), pixel(7, 4)]
    expect(sea[2]).toBeGreaterThan(sea[0] + 20)
    expect(land[0]).toBeGreaterThan(land[2] + 20)
    expect(sea[3]).toBe(255)
    expect(groundShares(t)[0]).toEqual({ kind: 'sand', share: 5 / 9 })
  })
})
