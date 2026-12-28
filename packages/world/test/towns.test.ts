import { at, Game, MemoryStorage, Player, simplex2, Transform } from '@gf/core'
import { destructionModule, physicsModule } from '@gf/physics'
import { buildings, props } from '@gf/procgen'
import { Quaternion, Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { landModule } from '../src/module.ts'
import { clearOfFeatures } from '../src/plants/placement.ts'
import { GROUND_KINDS, type LandFeature, type LandSource, type LandTile } from '../src/source.ts'
import { type Hearth, Hearths } from '../src/towns/hearths.ts'
import {
  planTown,
  TownBuilding,
  type TownGround,
  type TownPlan,
  type TownSite,
  townCustoms,
  townsModule,
  withTowns,
} from '../src/towns/index.ts'
import { crossing, fromSegment, outside, rect, rectOf, segmentToRect, touching } from '../src/towns/shapes.ts'
import { modelKey, sketch, sketchProp } from '../src/towns/sketch.ts'
import { shapeOf } from './terrain-lands.ts'

/** Rolling ground with a lake to the east. */
const lakeland: TownGround = {
  heightAt: (x, z) => 40 + 7 * simplex2(x / 260, z / 260, 5) + 1.6 * simplex2(x / 70, z / 70, 6) - Math.max(0, x - 40) * 0.05,
  waterAt: (x, z) => (lakeland.heightAt(x, z) < 34 ? 34 : null),
  kindAt: () => 'meadow',
}
const site = (o: Partial<TownSite> = {}): TownSite => ({ id: 'elmford', x: 0, z: 0, radius: 100, style: 'cottage', people: 140, ...o })

const places: Record<string, TownSite> = {
  village: site(),
  town: site({ id: 'highmarket', kind: 'town', radius: 150, people: 900 }),
  longhouses: site({ id: 'long-pond', style: 'bark-longhouse', people: 190, radius: 70 }),
  halls: site({ id: 'stony-bay', style: 'longhall', people: 150 }),
  castle: site({ id: 'greyhold', kind: 'castle', radius: 60, people: 110 }),
  story: site({
    id: 'crossways',
    style: 'plank-house',
    fixed: [
      { id: 'heron-inn', x: 18, z: -14 },
      { id: 'old-forge', x: -30, z: 24 },
      { id: 'far-mill', x: -80, z: -92 },
      { id: 'maren-house', x: 4, z: 40, yaw: 1.1 },
    ],
  }),
}
const plans: Record<string, TownPlan> = {}
beforeAll(() => {
  for (const [name, s] of Object.entries(places)) plans[name] = planTown(s, lakeland)
}, 60_000)
const footprint = (l: TownPlan['lots'][number]) => rectOf(l.x, l.z, l.yaw, l.box)

describe('planning a town', () => {
  it('always lays out the same town', () => {
    for (const name of ['village', 'longhouses']) expect(planTown(places[name], lakeland)).toEqual(plans[name])
    expect(planTown(site({ seed: 9 }), lakeland).lots).not.toEqual(plans.village.lots)
  })

  it('stays on the ground it was given', () => {
    for (const [name, p] of Object.entries(plans)) {
      const off = (q: { x: number; y: number; z: number }) => Math.abs(q.y - lakeland.heightAt(q.x, q.z))
      // Houses may be dug into a slope, but not buried.
      for (const l of p.lots) expect(off(l), `${name}: ${l.id}`).toBeLessThan(2.8)
      for (const s of p.streets) for (const q of s.points) expect(off(q), `${name}: a street of rank ${s.rank}`).toBeLessThan(1.8)
      if (p.square) expect(off(p.square), `${name}: the square`).toBeLessThan(1.6)
    }
  })

  it('makes room for about as many people as live there, from a few models', () => {
    for (const [name, least] of [
      ['village', 20],
      ['town', 60],
      ['longhouses', 6],
      ['halls', 8],
    ] as const) {
      const { lots } = plans[name]
      expect(lots.filter((l) => l.role === 'home').length, name).toBeGreaterThanOrEqual(least)
      expect(new Set(lots.map((l) => modelKey(l.model))).size, name).toBeLessThanOrEqual(22)
    }
  })

  it('never lets houses overlap each other, a street, or the square', () => {
    for (const [name, p] of Object.entries(plans)) {
      const boxes = p.lots.map(footprint)
      const square = p.square && rect(p.square.x, p.square.z, p.square.yaw, p.square.width, p.square.depth)
      p.lots.forEach((l, i) => {
        for (let j = 0; j < i; j++) expect(touching(boxes[i], boxes[j]), `${name}: ${l.id} and ${p.lots[j].id}`).toBe(false)
        for (const s of p.streets)
          for (let k = 0; k < s.points.length - (s.closed ? 0 : 1); k++)
            expect(
              segmentToRect(s.points[k], s.points[(k + 1) % s.points.length], boxes[i]) >= s.width / 2 || l.fixed,
              `${name}: ${l.id} in a street`,
            ).toBe(true)
        if (square && l.role !== 'stall')
          expect(touching(boxes[i], square) && p.square!.round < p.square!.width * 0.4, `${name}: ${l.id} on the square`).toBe(false)
      })
    }
  })

  it('leads a clear path from every door to a street or the square', () => {
    for (const [name, p] of Object.entries(plans)) {
      const square = p.square && rect(p.square.x, p.square.z, p.square.yaw, p.square.width, p.square.depth)
      const boxes = p.lots.map(footprint)
      for (const l of p.lots) {
        if (l.role === 'tower') continue
        const reached =
          (square && outside(square, l.way.x, l.way.z) < 0.5) ||
          p.streets.some((s) =>
            s.points.some(
              (_, k) =>
                k + (s.closed ? 0 : 1) < s.points.length &&
                fromSegment(s.points[k], s.points[(k + 1) % s.points.length], l.way.x, l.way.z) < s.width / 2 + 0.1,
            ),
          )
        expect(reached, `${name}: ${l.id} (${l.role})`).toBe(true)
        // Stepping out of the door is allowed to brush its own house.
        for (const [i, b] of boxes.entries())
          if (p.lots[i] !== l)
            expect(segmentToRect(l.door, l.way, b), `${name}: the path of ${l.id} and ${p.lots[i].id}`).toBeGreaterThan(0)
      }
    }
  })

  it('keeps a story building exactly where it was put, and lets it face the street', () => {
    const { lots, streets } = plans.story
    for (const f of places.story.fixed!) {
      const l = lots.find((q) => q.id === f.id)!
      expect([l.x, l.z, l.fixed]).toEqual([f.x, f.z, true])
    }
    expect(lots.find((l) => l.id === 'maren-house')!.yaw).toBe(1.1)
    expect(lots.find((l) => l.id === 'heron-inn')!.model.style).toBe('inn')
    expect(lots.find((l) => l.id === 'old-forge')!.role).toBe('forge')
    // The mill is out in the fields, so a lane leads to it.
    const mill = lots.find((l) => l.id === 'far-mill')!
    expect(streets.some((s) => Math.hypot(s.points[0].x - mill.door.x, s.points[0].z - mill.door.z) < 1)).toBe(true)
  })

  it('puts nothing in the water', () => {
    for (const [name, p] of Object.entries(plans)) {
      for (const l of p.lots) for (const c of [l, l.door, l.way]) expect(lakeland.waterAt(c.x, c.z), `${name}: ${l.id}`).toBeNull()
      for (const s of p.streets) for (const q of s.points) expect(lakeland.waterAt(q.x, q.z), name).toBeNull()
      for (const q of p.props) expect(lakeland.waterAt(q.x, q.z), `${name}: ${q.prop}`).toBeNull()
    }
  })

  it('follows a road that passes through, even one that comes in pieces', () => {
    const corner = { x: 0, z: -8 }
    const roads = [
      { width: 5, points: [corner, { x: -300, z: 40 }] },
      { width: 5, points: [corner, { x: 25, z: -160 }, { x: 30, z: -400 }] },
    ]
    const steps = roads.flatMap(({ points }) => points.slice(1).map((q, i) => [points[i], q] as const))
    const { streets, fields } = planTown(site({ roads }), { ...lakeland, waterAt: () => null })
    const main = streets.find((s) => s.rank === 0)!
    for (const p of main.points) expect(Math.min(...steps.map(([a, b]) => fromSegment(a, b, p.x, p.z)))).toBeLessThan(9)
    // All the way across, not just as far as the piece that starts in the middle.
    expect(Math.min(...main.points.map((p) => p.x))).toBeLessThan(-80)
    expect(Math.min(...main.points.map((p) => p.z))).toBeLessThan(-80)
    // Nobody plows a road under.
    for (const f of fields)
      for (const [a, b] of steps) expect(segmentToRect(a, b, rect(f.x, f.z, f.yaw, f.width, f.depth))).toBeGreaterThan(2.5)
  })

  it('has a home for everyone, however crowded', () => {
    const { household = 5.2 } = townCustoms.of('paper-house')
    const { lots } = planTown(site({ style: 'paper-house', kind: 'town', people: 1500, radius: 260 }), lakeland)
    expect(lots.filter((l) => l.role === 'home').length * household).toBeGreaterThan(1350)
  })

  it('ends a lane where the last house stands', () => {
    for (const name of ['village', 'town', 'story'])
      for (const s of plans[name].streets) {
        const end = s.points[s.points.length - 1]
        const goes =
          s.rank === 0 ||
          plans[name].lots.some(
            (l) => Math.min(Math.hypot(l.way.x - end.x, l.way.z - end.z), Math.hypot(l.door.x - end.x, l.door.z - end.z)) < 16,
          ) ||
          plans[name].streets.some((o) => o !== s && o.points.some((q) => Math.hypot(q.x - end.x, q.z - end.z) < o.width / 2 + 3))
        expect(goes, `${name}: a lane that ends at ${end.x.toFixed()}, ${end.z.toFixed()}`).toBe(true)
      }
  })

  it('gives each people their own things', () => {
    const has = (p: TownPlan, prop: string) => p.props.some((q) => q.prop === prop)
    const roles = (p: TownPlan) => new Set(p.lots.map((l) => l.role))
    expect(roles(plans.village)).toContain('chapel')
    expect(plans.longhouses.walls[0]?.kind).toBe('timber')
    expect(plans.longhouses.walls[0].gates.length).toBeGreaterThan(0)
    for (const p of ['palisade', 'drying-rack', 'canoe']) expect(has(plans.longhouses, p), p).toBe(true)
    for (const p of ['well', 'cart', 'anvil', 'notice-board', 'rail-fence']) expect(has(plans.longhouses, p), p).toBe(false)
    expect(roles(plans.longhouses)).not.toContain('chapel')
    expect(roles(plans.castle)).toContain('keep')
    // Nobody has described this one, so it gets homes and nothing else.
    const plain = planTown(site({ style: 'round-tower', people: 40 }), lakeland)
    expect([...roles(plain)]).toEqual(['home'])
    expect(plain.props).toEqual([])
  })

  it('only names things that exist', () => {
    for (const style of townCustoms.styles) {
      const c = townCustoms.of(style)
      const listed = [
        ...(c.yard ?? []),
        ...Object.values(c.work ?? {}).flat(),
        ...(c.square ?? []),
        ...(c.street ?? []),
        ...(c.ends ?? []),
        ...(c.shore ?? []),
        ...(c.fields?.stacks ? [c.fields.stacks] : []),
      ]
      for (const p of listed)
        expect(!p.variant || props.describe(p.prop).variants?.includes(p.variant), `${style}: ${p.prop} ${p.variant}`).toBe(true)
      for (const f of [...(c.fences ?? []), ...(c.fields?.fence ? [c.fields.fence] : [])]) props.describe(f)
      for (const r of [
        style,
        ...Object.values(c.roles ?? {}).map((v) => (typeof v === 'string' ? v : v.style)),
        ...(c.homes ?? []).map((h) => h.style),
      ])
        buildings.describe(r)
      for (const p of c.publics ?? []) expect(c.roles?.[p.role], `${style} has no building for the role "${p.role}"`).toBeDefined()
    }
  })
})

describe('sketching a building', () => {
  it('finds the same walls as the finished model', () => {
    for (const style of ['cottage', 'bark-lodge']) {
      const m = { style, seed: 5, doors: 'open', wear: 0.42 } as const
      const [full, quick] = [buildings.make({ ...m }), sketch(m)]
      const list = (cs: typeof full.colliders) =>
        cs
          .map((c) =>
            JSON.stringify([c.shape, c.position, c.quaternion].flat(), (_, v) => (typeof v === 'number' ? Math.round(v * 1e3) : v)),
          )
          .sort()
      expect(list(quick.colliders)).toEqual(list(full.colliders))
      expect(quick.box[2] - quick.box[0]).toBeCloseTo(full.width, 0)
      expect(quick.anchors.filter((a) => a.kind === 'door').map((a) => a.at)).toEqual(full.doors.map((a) => a.at))
    }
    const [full, quick] = [props.make('well', { seed: 1 }), sketchProp({ prop: 'well', seed: 1 })]
    expect(quick.colliders.length).toBe(full.colliders.length)
  })
})

describe('shapes', () => {
  it('measures turned rectangles', () => {
    const r = rect(10, 0, Math.PI / 4, 4, 2)
    expect(outside(r, 10, 0)).toBeCloseTo(-1)
    expect(outside(r, 10 + 2 * Math.SQRT1_2, -2 * Math.SQRT1_2)).toBeCloseTo(0)
    expect(segmentToRect({ x: 0, z: 0 }, { x: 20, z: 0 }, r)).toBe(0)
    expect(segmentToRect({ x: 0, z: 8 }, { x: 20, z: 8 }, rect(10, 0, 0, 4, 2))).toBeCloseTo(7)
    expect(touching(rect(0, 0, 0, 2, 2), rect(2.2, 0, 0, 2, 2))).toBe(false)
    expect(touching(rect(0, 0, 0, 2, 2), rect(2.2, 0, Math.PI / 4, 2, 2))).toBe(true)
    expect(crossing({ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 1, z: -1 }, { x: 1, z: 1 })).toBeCloseTo(0.25)
  })
})

/** The same lake, as wooded land that can be walked on. */
const bare = shapeOf(lakeland.heightAt, (x, z) => lakeland.waterAt(x, z) ?? -1e6)
const lake: LandSource = {
  ...bare,
  tile: async (...where) => {
    const t = await bare.tile(...where)
    t.trees.fill(200)
    return t
  },
}
/** Samples along one side of a tile. */
const N = 65

describe('hearths', () => {
  it('burn only for someone indoors, since light goes through walls', () => {
    const lit: string[] = []
    const show = (id: string) => ({ light: () => {}, kill: () => void lit.splice(lit.indexOf(id), 1), id: lit.push(id) })
    const hearths = new Hearths({ play: show, spawn: () => show('lamp') })
    const house: Hearth = {
      id: 'home',
      position: new Vector3(10, 0, 10),
      quaternion: new Quaternion(),
      anchors: [{ kind: 'flame', at: [2, 0.4, 0], power: 0.5 }],
      walls: [-3, -2, 3, 2],
    }
    for (const [z, seen] of [
      [10, ['campfire']],
      [4, []],
      [8, ['campfire']],
    ] as const) {
      hearths.update(new Vector3(10, 1.6, z), 0, [house], { smoke: 1, fires: 1, lamps: 1 })
      expect(lit, `from z = ${z}`).toEqual(seen)
    }
  })
})

describe('a town on the land', () => {
  const source = withTowns(lake, { sites: [places.village] })

  it('levels the ground under houses, clears it, and evens out the streets', async () => {
    const plan = (await source.towns.town('elmford'))!
    for (const l of plan.lots.slice(0, 12)) {
      const r = footprint(l)
      const t = await source.tile(Math.floor(r.x / 32) * 32, Math.floor(r.z / 32) * 32, 32, 64)
      for (let k = 0; k < N * N; k++) {
        const [x, z] = [t.x + (k % N) / 2, t.z + Math.floor(k / N) / 2]
        if (outside(r, x, z) >= 0) continue
        expect(Math.abs(t.heights[k] - l.y), `under ${l.id}`).toBeLessThan(0.12)
        expect(t.trees[k], `under ${l.id}`).toBe(0)
      }
    }
    const main = plan.streets.find((s) => s.rank === 0)!
    const p = main.points[main.points.length >> 1]
    const t = await source.tile(Math.floor(p.x / 32) * 32, Math.floor(p.z / 32) * 32, 32, 64)
    const k = Math.round((p.z - t.z) * 2) * N + Math.round((p.x - t.x) * 2)
    expect(['road', 'cobble']).toContain(GROUND_KINDS[t.kinds[k]])
    expect(t.trees[k]).toBe(0)
    const steep = main.points
      .slice(1)
      .map((p, i) => Math.abs(p.y - main.points[i].y) / Math.hypot(p.x - main.points[i].x, p.z - main.points[i].z))
    expect(Math.max(...steep)).toBeLessThan(0.2)
  })

  it('leaves no ditch between a house and its street', async () => {
    const plan = (await source.towns.town('elmford'))!
    const tiles = new Map<string, Promise<LandTile>>()
    const height = async (x: number, z: number) => {
      const [i, j] = [Math.floor(x / 32), Math.floor(z / 32)]
      const key = `${i},${j}`
      if (!tiles.has(key)) tiles.set(key, source.tile(i * 32, j * 32, 32, 64))
      const t = (await tiles.get(key))!
      return t.heights[Math.round((z - t.z) * 2) * N + Math.round((x - t.x) * 2)]
    }
    for (const { id, role, y, door, way } of plan.lots) {
      const [dx, dz] = [way.x - door.x, way.z - door.z]
      const steps = Math.ceil(Math.hypot(dx, dz) * 2)
      if (role === 'stall' || steps > 28) continue
      const lower = Math.min(y, await height(way.x, way.z))
      for (let k = 0; k < steps; k++)
        expect(await height(door.x + (dx * k) / steps, door.z + (dz * k) / steps), `in front of ${id}`).toBeGreaterThan(lower - 0.3)
    }
  })

  it('gives neighboring tiles, and coarser ones, the same edges', async () => {
    const at = new Map<string, number>()
    let shared = 0
    for (const size of [32, 64, 128])
      for (let j = -1; j < 1; j++)
        for (let i = -1; i < 1; i++) {
          const t = await source.tile(i * size, j * size, size, 64)
          for (let k = 0; k < N * N; k++) {
            const key = `${t.x + (k % N) * (size / 64)},${t.z + Math.floor(k / N) * (size / 64)}`
            const was = at.get(key)
            if (was !== undefined) {
              shared++
              expect(t.heights[k]).toBe(was)
            }
            at.set(key, t.heights[k])
          }
        }
    expect(shared).toBeGreaterThan(3000)
  })

  it('leaves distant land alone', async () => {
    const [far, raw] = [await source.tile(-1024, -1024, 2048, 64), await lake.tile(-1024, -1024, 2048, 64)]
    expect(far).toEqual(raw)
    const away = await source.tile(5120, 5120, 32, 64)
    expect(away).toEqual(await lake.tile(5120, 5120, 32, 64))
  })

  it('lists streets and buildings, and lets plants grow in between', async () => {
    const plan = (await source.towns.town('elmford'))!
    const list = await source.features(-150, -150, 150, 150)
    expect(list.find((f) => f.id === 'elmford')?.data.planned).toBe(true)
    const inn = list.find((f) => f.kind === 'building' && f.name === 'inn')!
    const lot = plan.lots.find((l) => l.role === 'inn')!
    expect(inn).toMatchObject({ id: lot.id, data: { town: 'elmford', style: 'inn', width: lot.width, depth: lot.depth, yaw: lot.yaw } })
    expect(await source.towns.lot(lot.id)).toBe(lot)
    const taken = clearOfFeatures(list)
    for (const l of plan.lots) for (const c of [footprint(l), l.way]) expect(taken(c.x, c.z, 0.3), l.id).toBe(true)
    let free = 0
    for (let i = 0; i < 400; i++)
      if (!taken(Math.cos(i * 2.4) * 80 * Math.sqrt(i / 400), Math.sin(i * 2.4) * 80 * Math.sqrt(i / 400), 0.5)) free++
    expect(free).toBeGreaterThan(80)
  })

  it('builds the settlements that the land knows about, and lets a game take one over', async () => {
    const known: LandFeature[] = [
      {
        id: 'era/Ashby',
        kind: 'settlement',
        name: 'Ashby',
        points: [{ x: -900, z: 0 }],
        size: 60,
        data: { kind: 'village', style: 'plank-house', population: 60 },
      },
      {
        id: 'era/Ashby/walls',
        kind: 'wall',
        name: '',
        points: [
          ...Array.from({ length: 13 }, (_, i) => ({
            x: -900 + 66 * Math.cos((i / 12) * Math.PI * 2),
            z: 66 * Math.sin((i / 12) * Math.PI * 2),
          })),
        ],
        size: 2,
        data: { material: 'timber' },
      },
      {
        id: 'place/Nowhere',
        kind: 'settlement',
        name: 'Nowhere',
        points: [{ x: -900, z: 900 }],
        size: 80,
        data: { kind: 'town', size: 300 },
      },
    ]
    const land: LandSource = {
      ...lake,
      features: async (a, b, c, d) =>
        known.filter((f) => f.points.some((p) => p.x > a - f.size && p.x < c + f.size && p.z > b - f.size && p.z < d + f.size)),
    }
    const wild = withTowns(land)
    const [ashby] = await wild.towns.near(-950, -50, -850, 50)
    expect(ashby.site).toMatchObject({ id: 'era/Ashby', style: 'plank-house', people: 60 })
    expect(ashby.walls[0].kind).toBe('timber')
    // Nobody has said how they build in Nowhere, so the land keeps it as it was.
    expect(await wild.towns.near(-950, 850, -850, 950)).toEqual([])
    expect((await wild.features(-950, 850, -850, 950))[0].data.planned).toBeUndefined()
    const told = withTowns(land, { sites: [{ id: 'home', x: -890, z: 10, fixed: [{ id: 'inn', x: -880, z: 20 }] }] })
    const [home] = await told.towns.near(-950, -50, -850, 50)
    expect(home.site).toMatchObject({ id: 'home', name: 'Ashby', style: 'plank-house', radius: 60, people: 60 })
    expect((await told.features(-950, -50, -850, 50)).filter((f) => f.kind === 'settlement').map((f) => f.id)).toEqual(['home'])
    expect(await told.towns.lot('inn')).toMatchObject({ x: -880, z: 20, role: 'inn' })
    // Neither place is anywhere near here, so nothing is built.
    expect(await told.towns.near(2000, 2000, 2100, 2100)).toEqual([])
  })
})

describe('a town around the player', () => {
  const play = async (storage = new MemoryStorage()) => {
    const game = new Game({ id: 'towns-test', storage })
    const source = withTowns(lake, { sites: [places.village] })
    await game.use(physicsModule(), destructionModule(), landModule({ source }), townsModule())
    const plan = (await source.towns.town('elmford'))!
    return { game, plan, towns: game.service('towns'), land: game.service('land'), physics: game.service('physics') }
  }

  it('can be walked through from door to door, and its walls are solid', async () => {
    const { game, plan, towns, land, physics } = await play()
    const inn = plan.lots.find((l) => l.role === 'inn')!
    const spot = (await towns.standAt(inn.id))!
    await land.load(spot.position.x, spot.position.z, 60)
    const player = game.world.spawn(at(...spot.position.toArray(), spot.yaw), Player())
    await towns.settled()
    expect(towns.progress).toBe(1)
    // Someone as tall and wide as a person, a step above the ground.
    const fits = (x: number, z: number) => physics.capsuleFits(new Vector3(x, land.heightAt(x, z) + 1.25, z), 0.55, 0.3)
    const near = (p: { x: number; z: number }) => Math.hypot(p.x - spot.position.x, p.z - spot.position.z) < 34
    let steps = 0
    const walk = (a: { x: number; z: number }, b: { x: number; z: number }, what: string) => {
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)
      for (let i = 0; i <= n; i++) {
        const p = { x: a.x + ((b.x - a.x) * i) / Math.max(1, n), z: a.z + ((b.z - a.z) * i) / Math.max(1, n) }
        if (!near(p)) continue
        steps++
        expect(fits(p.x, p.z), `${what} is blocked at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`).toBe(true)
      }
    }
    for (const s of plan.streets) for (let i = 1; i < s.points.length; i++) walk(s.points[i - 1], s.points[i], `a street of rank ${s.rank}`)
    for (const l of plan.lots) walk(l.door, l.way, `the path of ${l.id}`)
    expect(steps).toBeGreaterThan(200)
    // Walking on into the house, there's a wall, and it says which one it is.
    const hit = physics.raycast(
      new Vector3(spot.position.x, inn.y + 1.6, spot.position.z),
      new Vector3(Math.sin(inn.yaw), 0, Math.cos(inn.yaw)),
      20,
    )!
    expect(hit.distance).toBeLessThan(18)
    expect(game.world.need(hit.entity!, TownBuilding)).toMatchObject({ lot: inn.id, role: 'inn' })
    // Far from everyone, nothing is kept.
    game.world.need(player, Transform).position.set(4000, 60, 4000)
    await towns.settled()
    expect(towns.stats.buildings).toBe(0)
    await game.dispose?.()
  })

  it('breaks where a spell hits, and stays broken', async () => {
    const { game, plan, towns, land } = await play()
    const home = plan.lots.find((l) => l.role === 'home')!
    const here = (await towns.standAt(home.id))!.position
    await land.load(here.x, here.z, 30)
    const player = game.world.spawn(at(here.x, here.y, here.z), Player())
    await towns.settled()
    const d = game.service('destruction')
    expect(d.structures.size).toBe(0)
    game.events.emit('world:impact', { at: new Vector3(home.x, home.y + 1.5, home.z), radius: 2.5, power: 45, element: 'physical' })
    game.advance(0.5)
    const hurt = d.find(`town:${home.id}`)!
    expect(hurt.active).toBe(true)
    expect(hurt.standing).toBeLessThan(1)
    // Go away and come back.
    const standing = hurt.standing
    const { position } = game.world.need(player, Transform)
    position.set(4000, 60, 4000)
    await towns.settled()
    game.advance(0.05)
    expect(d.structures.size).toBe(0)
    position.copy(here)
    await towns.settled()
    expect(d.find(`town:${home.id}`)!.standing).toBeCloseTo(standing, 1)
  })
})
