import { smoothstep } from '@gf/core'
import { describe, expect, it, vi } from 'vitest'
import { DRY, GROUND_KINDS, type LandTile } from '../src/source.ts'
import { heightIn, readLand, sampleAt } from '../src/survey/ground.ts'
import {
  type BridgeKind,
  bearingBetween,
  directionOf,
  findWayAcross,
  type SiteKind,
  surveyLand,
  withClearings,
  withRoads,
} from '../src/survey/index.ts'
import { withTowns } from '../src/towns/index.ts'
import { hills, shapeOf } from './terrain-lands.ts'

/** A plain by the sea, which lies to the south, with two hills to the north and a low pass between them. */
const [EAST, WEST] = [
  { x: 700, z: -600 },
  { x: 0, z: -600 },
]
const coast = shapeOf(
  (x, z) =>
    5 -
    19 * smoothstep(800, 1000, z) +
    90 * smoothstep(420, 40, Math.hypot(x - EAST.x, z - EAST.z)) +
    70 * smoothstep(420, 40, Math.hypot(x - WEST.x, z - WEST.z)),
  () => 0,
)
const survey = await surveyLand(coast, { x: 0, z: 0, reach: 1500 })
const away = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

describe('finding ground', () => {
  it('knows a hilltop, the better one first', async () => {
    const [first, second, ...rest] = await survey.find('summit')
    // The tops are level for about 50 m in every direction.
    expect(away(first, EAST)).toBeLessThan(40)
    expect(away(second, WEST)).toBeLessThan(40)
    expect(rest).toEqual([])
    expect(first.score).toBeGreaterThan(second.score)
    expect(first.y).toBeCloseTo(95, 0)
    expect(first.about).toMatch(/^A hilltop \d+ m across, \d+ m above the land around it, 9\d m above the sea/)
  })

  it('finds level ground above a drop', async () => {
    // A terrace halfway up a long slope to the north, which is a bluff but no hilltop.
    const terrace = shapeOf((_x, z) => 60 - 70 * smoothstep(-300, 60, z) + (z < -340 ? (-340 - z) * 0.3 : 0))
    const s = await surveyLand(terrace, { x: 0, z: -200, reach: 700 })
    const [bluff] = await s.find('bluff')
    expect(bluff.z).toBeGreaterThan(-400)
    expect(bluff.z).toBeLessThan(-230)
    expect(bluff.about).toContain('above the land below it')
    expect(await s.find('summit')).toEqual([])
  })

  it('finds the pass between two hills', async () => {
    const [pass] = await survey.find('pass')
    expect(away(pass, { x: 350, z: -600 })).toBeLessThan(60)
  })

  it('puts a harbor at the edge of deep water, on dry ground', async () => {
    const sites = await survey.find('harbor', { count: 3 })
    expect(sites).toHaveLength(3)
    for (const s of sites) {
      expect(s.z).toBeGreaterThan(690)
      expect(s.z).toBeLessThan(850)
      expect(s.water).toBeLessThan(140)
    }
  })

  it('answers with places that really are level and dry', async () => {
    for (const kind of ['village', 'meadow', 'waterside'] as SiteKind[]) {
      const sites = await survey.find(kind, { count: 4 })
      expect(sites.length, kind).toBeGreaterThan(0)
      for (const s of sites) {
        const land = await readLand(coast, s.x, s.z, s.radius, 4)
        let [good, all] = [0, 0]
        for (let a = 0; a < 6.28; a += 0.4)
          for (const share of [0.3, 0.6, 0.9]) {
            const [x, z] = [s.x + Math.cos(a) * s.radius * share, s.z + Math.sin(a) * s.radius * share]
            all++
            if (heightIn(land, x, z) > 0.2 && Math.abs(heightIn(land, x + 4, z) - heightIn(land, x, z)) < 1.2) good++
          }
        expect(good / all, `${kind} at ${s.x}, ${s.z}`).toBeGreaterThan(0.55)
      }
    }
  })

  it('puts villages in the valley, not on the heights above it', async () => {
    // A plateau 700 m up that is flatter than the valley floor.
    const land = shapeOf(
      (x, z) => 700 * smoothstep(100, 700, x) + 4 + 3 * Math.sin(z / 40) * smoothstep(0, -200, x),
      (x) => (x < -900 ? 3 : DRY),
    )
    const s = await surveyLand(land, { x: 0, z: 0, reach: 1400 })
    for (const v of await s.find('village')) expect(v.y).toBeLessThan(60)
  })

  it('stays within the distance asked for, and keeps answers apart', async () => {
    const near = { x: -400, z: 300 }
    const sites = await survey.find('meadow', { near, beyond: 300, within: 700, count: 6, apart: 200 })
    expect(sites.length).toBeGreaterThan(3)
    for (const [i, s] of sites.entries()) {
      expect(away(s, near)).toBeGreaterThan(285)
      expect(away(s, near)).toBeLessThan(715)
      for (const o of sites.slice(i + 1)) expect(away(s, o)).toBeGreaterThanOrEqual(200)
    }
  })

  it('says nothing where there is nothing', async () => {
    const plain = await surveyLand(
      shapeOf(() => 20),
      { x: 0, z: 0, reach: 600 },
    )
    expect(await plain.find('summit')).toEqual([])
    expect(await plain.find('harbor')).toEqual([])
    expect(await plain.find('pass')).toEqual([])
    expect((await plain.find('village')).length).toBeGreaterThan(0)
  })

  it('leaves out hills that nobody can walk to', async () => {
    // A hill on an island, and one on the mainland that isn't as good.
    const [isle, main] = [
      { x: 500, z: 0 },
      { x: -500, z: 0 },
    ]
    const land = shapeOf(
      (x, z) =>
        -12 * smoothstep(0, 60, x) +
        3 +
        80 * smoothstep(330, 30, Math.hypot(x - isle.x, z - isle.z)) +
        45 * smoothstep(330, 30, Math.hypot(x - main.x, z - main.z)),
      () => 0,
    )
    const s = await surveyLand(land, { x: 0, z: 0, reach: 1000 })
    const near = { x: -120, z: 420 }
    expect(away((await s.find('summit', { near }))[0], isle)).toBeLessThan(25)
    const reachable = await s.find('summit', { near, walkable: true })
    expect(reachable).toHaveLength(1)
    expect(away(reachable[0], main)).toBeLessThan(25)
  })

  it('names directions the way a compass does', () => {
    expect(directionOf(bearingBetween({ x: 0, z: 0 }, { x: 0, z: -10 }))).toBe('north')
    expect(directionOf(bearingBetween({ x: 0, z: 0 }, { x: 10, z: 0 }))).toBe('east')
    expect(directionOf(bearingBetween({ x: 0, z: 0 }, { x: -10, z: 10 }))).toBe('southwest')
    expect(directionOf(359)).toBe('north')
  })
})

describe('clearings', () => {
  const [grass, forest] = [GROUND_KINDS.indexOf('grass'), GROUND_KINDS.indexOf('forest')]
  const flat = shapeOf(() => 10)
  /** Woods without end. The tile is always the same one, as from a source that remembers. */
  const kept = new Map<string, LandTile>()
  const woods = {
    ...flat,
    async tile(x: number, z: number, size: number, cells: number) {
      const key = `${x},${z},${size},${cells}`
      if (!kept.has(key)) {
        const t = await flat.tile(x, z, size, cells)
        kept.set(key, { ...t, kinds: t.kinds.fill(forest), trees: t.trees.fill(230) })
      }
      return kept.get(key) as LandTile
    },
  }
  const camp = { x: 64, z: 40, radius: 24 }
  const land = withClearings(woods, [camp])
  const at = (t: LandTile, x: number, z: number) => Math.round((z - t.z) / 2) * (t.cells + 1) + Math.round((x - t.x) / 2)

  it('have no trees, and grass instead of a forest floor', async () => {
    const t = await land.tile(0, 0, 128, 64)
    for (const [dx, dz] of [
      [0, 0],
      [10, 6],
      [-12, 0],
      [0, -13],
    ]) {
      expect(t.trees[at(t, camp.x + dx, camp.z + dz)]).toBe(0)
      expect(t.kinds[at(t, camp.x + dx, camp.z + dz)]).toBe(grass)
    }
    // Past its edge everything is as it was.
    for (const [x, z] of [
      [camp.x + 32, camp.z],
      [camp.x, camp.z + 32],
      [4, 100],
    ]) {
      expect(t.trees[at(t, x, z)]).toBe(230)
      expect(t.kinds[at(t, x, z)]).toBe(forest)
    }
    // Between the two it thins out.
    expect(t.trees.some((v) => v > 20 && v < 200)).toBe(true)
  })

  it('leave what the source remembers alone', async () => {
    await land.tile(0, 0, 128, 64)
    const t = await woods.tile(0, 0, 128, 64)
    expect(t.trees.every((v) => v === 230)).toBe(true)
  })

  it('agree where two tiles meet', async () => {
    const [a, b] = await Promise.all([land.tile(0, 0, 64, 32), land.tile(64, 0, 64, 32)])
    for (let j = 0; j <= 32; j++) {
      expect(a.trees[j * 33 + 32]).toBe(b.trees[j * 33])
      expect(a.kinds[j * 33 + 32]).toBe(b.kinds[j * 33])
    }
  })
})

describe('ways', () => {
  it('go around a hill instead of over it', async () => {
    const [from, to] = [
      { x: EAST.x - 480, z: EAST.z + 160 },
      { x: EAST.x + 480, z: EAST.z + 160 },
    ]
    const way = (await findWayAcross(coast, [from, to]))!
    expect(way.points[0]).toMatchObject(from)
    expect(way.points.at(-1)).toMatchObject(to)
    expect(Math.max(...way.points.map((p) => p.y))).toBeLessThan(35)
    expect(way.length).toBeLessThan(960 * 1.5)
    expect(way.wet).toBe(0)
  })

  it('stay gentle on uneven ground, and pass through every point', async () => {
    const through = [
      { x: 0, z: 0 },
      { x: 420, z: -130 },
      { x: 800, z: 260 },
    ]
    const way = (await findWayAcross(hills, through))!
    expect(way.steepest).toBeLessThan(0.35)
    for (const p of through) expect(Math.min(...way.points.map((q) => away(p, q)))).toBeLessThan(6)
    for (let i = 1; i < way.points.length; i++) expect(away(way.points[i - 1], way.points[i])).toBeLessThan(8.5)
  })

  it('cross water only when they must, and say how much', async () => {
    const lake = (long: number) =>
      shapeOf(
        (x, z) => 4 - 9 * smoothstep(long + 40, long, Math.abs(z)) * smoothstep(90, 50, Math.abs(x)),
        () => 0,
      )
    const ends = [
      { x: -300, z: 0 },
      { x: 300, z: 0 },
    ]
    const around = (await findWayAcross(lake(120), ends))!
    expect(around.wet).toBe(0)
    expect(around.length).toBeGreaterThan(640)
    const across = (await findWayAcross(lake(4000), ends))!
    expect(across.wet).toBeGreaterThan(80)
  })
})

describe('roads', () => {
  const roads = withRoads(hills, [
    {
      id: 'old-road',
      name: 'The Old Road',
      through: [
        { x: 10, z: 20 },
        { x: 640, z: -210 },
      ],
    },
  ])
  const ROAD = GROUND_KINDS.indexOf('road')
  const edge = (t: LandTile, side: 'east' | 'west' | 'north' | 'south', of: 'heights' | 'kinds' | 'trees') => {
    const n = t.cells + 1
    return Array.from({ length: n }, (_, i) =>
      Number(t[of][side === 'east' ? i * n + n - 1 : side === 'west' ? i * n : side === 'north' ? i : (n - 1) * n + i]),
    )
  }

  it('are painted along the whole way, on even ground', async () => {
    const way = (await roads.roads.way('old-road'))!
    const land = await readLand(roads, 325, -95, 420, 2)
    for (const p of way.points) {
      expect(land.kinds[sampleAt(land, p.x, p.z)]).toBe(ROAD)
      expect(Math.abs(heightIn(land, p.x, p.z) - p.y)).toBeLessThan(0.35)
    }
    // Four meters wide, give or take its ragged edges.
    const area = land.kinds.reduce((n, k) => n + (k === ROAD ? 4 : 0), 0)
    expect(area / way.length).toBeGreaterThan(3.2)
    expect(area / way.length).toBeLessThan(5)
  })

  it('leave the land alone a few meters to the side', async () => {
    const way = (await roads.roads.way('old-road'))!
    const [before, after] = await Promise.all([readLand(hills, 325, -95, 200, 4), readLand(roads, 325, -95, 200, 4)])
    for (let k = 0; k < before.heights.length; k += 7) {
      const at = { x: before.x + (k % before.side) * 4, z: before.z + Math.floor(k / before.side) * 4 }
      if (Math.min(...way.points.map((p) => away(p, at))) < 11) continue
      expect(after.heights[k]).toBe(before.heights[k])
      expect(after.kinds[k]).toBe(before.kinds[k])
    }
  })

  it('agree where two tiles meet, so there is no crack to fall through', async () => {
    const way = (await roads.roads.way('old-road'))!
    let crossed = 0
    for (let x = -64; x < 700; x += 64) {
      const z = Math.floor(way.points.reduce((a, b) => (Math.abs(a.x - x - 64) < Math.abs(b.x - x - 64) ? a : b)).z / 64) * 64
      const [a, b, below] = await Promise.all([roads.tile(x, z, 64, 32), roads.tile(x + 64, z, 64, 32), roads.tile(x, z + 64, 64, 32)])
      for (const of of ['heights', 'kinds', 'trees'] as const) {
        expect(edge(b, 'west', of)).toEqual(edge(a, 'east', of))
        expect(edge(below, 'north', of)).toEqual(edge(a, 'south', of))
      }
      if (edge(a, 'east', 'kinds').includes(ROAD)) crossed++
    }
    expect(crossed).toBeGreaterThan(6)
  })

  it('are listed once each where someone asks for them, so towns grow along them', async () => {
    const found = await roads.features(200, -200, 260, 0)
    expect(found.length).toBeGreaterThan(0)
    expect(found[0]).toMatchObject({ kind: 'road', name: 'The Old Road', size: 4, data: { road: 'old-road' } })
    expect(new Set(found.map((f) => f.id)).size).toBe(found.length)
    expect(await roads.features(-900, 600, -800, 700)).toEqual([])
    const town = withTowns(roads, { sites: [{ id: 'mill', name: 'Mill', x: 330, z: -95, radius: 70, style: 'cottage', people: 60 }] })
    const plan = (await town.towns.town('mill'))!
    const way = (await roads.roads.way('old-road'))!
    const main = plan.streets.reduce((a, b) => (a.points.length > b.points.length ? a : b))
    const nearest = main.points.map((p) => Math.min(...way.points.map((q) => away(p, q))))
    expect(nearest.sort((a, b) => a - b)[Math.floor(nearest.length / 2)]).toBeLessThan(12)
  })

  /** A plain with a stream running north to south, this many meters from bank to bank. */
  const stream = (width: number) =>
    shapeOf(
      (x) => 10 - 1.6 * smoothstep(width / 2 + 3, width / 2 - 3, Math.abs(x - 100)),
      () => 9.2,
    )
  const over = (width: number, bridges?: BridgeKind | false) =>
    withRoads(stream(width), [
      {
        id: 'ford',
        bridges,
        through: [
          { x: 0, z: 0 },
          { x: 200, z: 0 },
        ],
      },
    ])

  it('cross a stream on a bridge, on banks as high as its deck', async () => {
    const land = over(8)
    const [bridge, ...others] = await land.roads.bridges(0, -100, 200, 100)
    expect(others).toEqual([])
    expect(bridge).toMatchObject({ kind: 'cart', road: 'ford' })
    expect(bridge.x).toBeCloseTo(100, 0)
    expect(Math.abs(Math.sin(bridge.yaw))).toBeCloseTo(1, 1)
    expect(bridge.length).toBeGreaterThan(8)
    expect(bridge.length).toBeLessThan(15)
    expect(bridge.y).toBeGreaterThan(9.7)
    const ground = await readLand(land, 100, 0, 30, 1)
    for (const s of [-1, 1]) {
      // The deck ends on solid ground, just above it.
      const end = heightIn(ground, 100 + s * (bridge.length / 2 - 0.3), 0)
      expect(bridge.y - end).toBeGreaterThan(0)
      expect(bridge.y - end).toBeLessThan(0.2)
    }
    // Water still runs below it.
    expect(ground.water[sampleAt(ground, 100, 0)]).toBeCloseTo(9.2, 3)
    expect(heightIn(ground, 100, 0)).toBeCloseTo(8.4, 1)
  })

  it('find every bridge once, wherever someone asks from', async () => {
    const land = over(6)
    const all = (await Promise.all([0, 50, 100, 150].map((x) => land.roads.bridges(x, -50, x + 50, 50)))).flat()
    expect(all).toHaveLength(1)
  })

  it('go down to water that is too wide for a bridge', async () => {
    expect(await over(60).roads.bridges(0, -100, 200, 100)).toEqual([])
  })

  it('let a stream keep its bed where they ford it', async () => {
    const [land, crossing] = [stream(12), over(12, false)]
    expect(await crossing.roads.bridges(0, -100, 200, 100)).toEqual([])
    const [before, after] = [await land.tile(64, -32, 64, 64), await crossing.tile(64, -32, 64, 64)]
    let wet = 0
    for (let k = 0; k < before.heights.length; k++) {
      if (before.water[k] === DRY) continue
      wet++
      expect(after.heights[k]).toBe(before.heights[k])
      expect(after.water[k]).toBe(before.water[k])
    }
    expect(wet).toBeGreaterThan(200)
    expect(after.kinds.includes(ROAD)).toBe(true)
    expect((await crossing.roads.way('ford'))!.wet).toBeGreaterThan(4)
  })

  it('can be added later, and complain about mistakes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const land = withRoads(hills)
    const { version } = land.roads
    land.roads.add({
      id: 'a',
      through: [
        { x: 0, z: 0 },
        { x: 90, z: 0 },
      ],
    })
    expect(land.roads.version).toBe(version + 1)
    expect(() =>
      land.roads.add({
        id: 'a',
        through: [
          { x: 0, z: 0 },
          { x: 90, z: 0 },
        ],
      }),
    ).toThrow('two roads with the id "a"')
    expect(() => land.roads.add({ id: 'b', through: [{ x: 0, z: 0 }] })).toThrow('at least two points')
    warn.mockRestore()
  })
})
