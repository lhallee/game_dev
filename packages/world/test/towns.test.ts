import { simplex2 } from '@gf/core'
import { buildings, props } from '@gf/procgen'
import { beforeAll, describe, expect, it } from 'vitest'
import { crossing, fromSegment, outside, rect, rectOf, segmentToRect, touching } from '../src/towns/shapes.ts'
import { modelKey, sketch, sketchProp } from '../src/towns/sketch.ts'
import { planTown, type TownGround, type TownPlan, type TownSite, townCustoms } from '../src/towns/index.ts'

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

  it('makes room for about as many people as live there, from a few models', () => {
    for (const [name, least] of [['village', 20], ['town', 60], ['longhouses', 6], ['halls', 8]] as const) {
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
            expect(segmentToRect(s.points[k], s.points[(k + 1) % s.points.length], boxes[i]) >= s.width / 2 || l.fixed, `${name}: ${l.id} in a street`).toBe(true)
        if (square && l.role !== 'stall') expect(touching(boxes[i], square) && p.square!.round < p.square!.width * 0.4, `${name}: ${l.id} on the square`).toBe(false)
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
          p.streets.some((s) => s.points.some((_, k) => k + (s.closed ? 0 : 1) < s.points.length && fromSegment(s.points[k], s.points[(k + 1) % s.points.length], l.way.x, l.way.z) < s.width / 2 + 0.1))
        expect(reached, `${name}: ${l.id} (${l.role})`).toBe(true)
        // Stepping out of the door is allowed to brush its own house.
        boxes.forEach((b, i) => p.lots[i] !== l && expect(segmentToRect(l.door, l.way, b), `${name}: the path of ${l.id} and ${p.lots[i].id}`).toBeGreaterThan(0))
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

  it('follows a road that passes through', () => {
    const road = { width: 5, points: [{ x: -300, z: 40 }, { x: 0, z: -8 }, { x: 25, z: -160 }, { x: 30, z: -400 }] }
    const { streets } = planTown(site({ roads: [road] }), lakeland)
    const main = streets.find((s) => s.rank === 0)!
    const off = main.points.map((p) => Math.min(...road.points.slice(1).map((b, i) => fromSegment(road.points[i], b, p.x, p.z))))
    expect(Math.max(...off)).toBeLessThan(9)
    expect(main.points.length).toBeGreaterThan(20)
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
      const listed = [...(c.yard ?? []), ...Object.values(c.work ?? {}).flat(), ...(c.square ?? []), ...(c.street ?? []), ...(c.ends ?? []), ...(c.shore ?? []), ...(c.fields?.stacks ? [c.fields.stacks] : [])]
      for (const p of listed) expect(!p.variant || props.describe(p.prop).variants?.includes(p.variant), `${style}: ${p.prop} ${p.variant}`).toBe(true)
      for (const f of [...(c.fences ?? []), ...(c.fields?.fence ? [c.fields.fence] : [])]) props.describe(f)
      for (const r of [style, ...Object.values(c.roles ?? {}).map((v) => (typeof v === 'string' ? v : v.style)), ...(c.homes ?? []).map((h) => h.style)]) buildings.describe(r)
      for (const p of c.publics ?? []) expect(c.roles?.[p.role], `${style} has no building for the role "${p.role}"`).toBeDefined()
    }
  })
})

describe('sketching a building', () => {
  it('finds the same walls as the finished model', () => {
    for (const style of ['cottage', 'bark-lodge']) {
      const m = { style, seed: 5, doors: 'open', wear: 0.42 } as const
      const [full, quick] = [buildings.make({ ...m }), sketch(m)]
      const list = (cs: typeof full.colliders) => cs.map((c) => JSON.stringify([c.shape, c.position, c.quaternion].flat(), (_, v) => (typeof v === 'number' ? Math.round(v * 1e3) : v))).sort()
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
