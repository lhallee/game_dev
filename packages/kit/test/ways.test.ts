import { Order, Player, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { collectContent, defineCampaign, definePlace } from '@gf/story'
import { DRY, GROUND_KINDS, type LandSource, noiseSource, placeFrame, type Roads, type Towns } from '@gf/world'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { withHouses } from '../src/houses.ts'
import { defineGame, type GameDef, headless, type Kit, type RoadDef } from '../src/index.ts'
import { playScenario } from '../src/playtest.ts'
import { withWays } from '../src/ways.ts'

vi.setConfig({ testTimeout: 180_000 })

const town = definePlace({
  id: 'brook',
  name: 'Brook',
  kind: 'settlement',
  at: [0, 0],
  radius: 80,
  look: 'cottage',
  people: 30,
  known: true,
})
const ford = definePlace({ id: 'ford', name: 'The Ford', kind: 'landmark', at: [420, 60], radius: 12 })
const field = definePlace({ id: 'field', name: 'The Field', kind: 'landmark', at: [260, -140], radius: 12 })

const land = noiseSource({ seed: 3, preset: 'plains' })
const def = (roads: readonly RoadDef[]): GameDef =>
  defineGame({
    id: 'kit-ways',
    title: 'Brook',
    world: { land, hour: 9, roads },
    content: collectContent({
      town,
      ford,
      field,
      tale: defineCampaign({
        id: 'tale',
        name: 'A Short Tale',
        begin: { place: town },
        acts: [{ id: 'one', name: 'One', chapters: [{ id: 'first', name: 'First', beats: [{ id: 'wait' }] }] }],
        endings: [],
      }),
    } as never),
    without: ['plants', 'destruction', 'magic', 'rpg'],
  })
const away = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

let kit: Kit | undefined
afterEach(() => {
  kit?.game.dispose()
  kit = undefined
  vi.restoreAllMocks()
})

describe('roads', () => {
  it('pass the places they name, and become the main street of the town they start in', async () => {
    const d = def([{ id: 'east', name: 'The East Road', through: ['brook', 'field', [420, 60]] }])
    const { roads, towns } = withHouses(d, withWays(d, land)) as unknown as { roads: Roads; towns: Towns }
    const way = (await roads.way('east'))!
    for (const p of [town, field, ford]) {
      const [x, z] = p.at as unknown as [number, number]
      expect(Math.min(...way.points.map((q) => away({ x, z }, q)))).toBeLessThan(6)
    }
    const { streets, lots } = (await towns.town('brook'))!
    const closest = (p: { x: number; z: number }) => Math.min(...way.points.map((q) => away(p, q)))
    expect(streets.some((s) => s.points.filter((p) => closest(p) < 8).length >= s.points.length * 0.7)).toBe(true)
    // Nobody builds on it.
    for (const l of lots) expect(closest(l), l.id).toBeGreaterThan(Math.min(l.width, l.depth) / 2)
  })

  it('can use latitudes on real land', async () => {
    const frame = placeFrame({ lat: 40, lon: -74 })
    const at = [frame.toGeo(0, 0), frame.toGeo(300, 90)]
    const d = def([{ through: at }])
    const { roads } = withWays(d, { ...land, frame }) as { roads: Roads }
    const { points } = (await roads.way('road-1'))!
    expect(away(points[0], { x: 0, z: 0 })).toBeLessThan(1)
    expect(away(points.at(-1)!, { x: 300, z: 90 })).toBeLessThan(1)
  })

  it('carry the player over a stream', async () => {
    // A stream runs north to south through a plain, 7 m wide and too deep to wade.
    const bed = (x: number) => 10 - 2.6 * Math.max(0, Math.min(1, (5 - Math.abs(x)) / 3))
    const plain: LandSource = {
      frame: null,
      planetRadius: Number.POSITIVE_INFINITY,
      features: async () => [],
      tile: async (x, z, size, cells) => {
        const n = cells + 1
        const heights = Float32Array.from({ length: n * n }, (_, k) => bed(x + ((k % n) / cells) * size))
        return {
          x,
          z,
          size,
          cells,
          heights,
          water: heights.map((h) => (h < 9.4 ? 9.4 : DRY)),
          kinds: new Uint8Array(n * n).fill(GROUND_KINDS.indexOf('grass')),
          trees: new Uint8Array(n * n),
          moisture: new Uint8Array(n * n).fill(128),
        }
      },
    }
    kit = await headless(
      defineGame({
        id: 'over-the-stream',
        title: 'Over the stream',
        world: {
          land: plain,
          start: [-30, 0],
          facing: 90,
          towns: false,
          roads: [
            {
              through: [
                [-60, 0],
                [60, 0],
              ],
            },
          ],
        },
        without: ['plants', 'destruction', 'magic', 'rpg', 'ai'],
      }),
    )
    const { game } = kit
    const me = game.world.first(Player, Transform) as number
    const at = game.world.need(me, Transform).position
    const { roads } = game.service('land').source as unknown as { roads: Roads }
    const [bridge] = await roads.bridges(-60, -60, 60, 60)
    const [dx, dz] = [Math.sin(bridge.yaw), Math.cos(bridge.yaw)]
    /** This many meters past its middle. */
    const along = (d: number) => ({ x: bridge.x + dx * d, z: bridge.z + dz * d })
    let lowest = Number.POSITIVE_INFINITY
    const under = new Set<string>()
    game.system('fixed', Order.fixed.logic + 900, 'test', () => {
      lowest = Math.min(lowest, at.y)
      if (Math.abs(at.x) < 2) under.add(game.world.need(me, Motor).groundSurface)
    })
    const report = await playScenario(game, {
      name: 'over',
      about: 'Cross the stream by road.',
      run: async (bot) => {
        for (const d of [-14, 0, 14]) expect(await bot.goTo(along(d), { within: 0.8, timeout: 25 })).toBe(true)
      },
    })
    expect(report.findings).toEqual([])
    // Never below the banks, let alone in the water.
    expect(lowest).toBeGreaterThan(9.8)
    expect([...under]).toEqual(['wood'])
  })

  it('are checked before the game starts', async () => {
    const wrong = def([
      { id: 'a', through: ['brook', 'feild'] },
      { id: 'a', through: ['brook', { lat: 1, lon: 2 }] },
      { id: 'b', through: ['brook'] },
    ])
    const error = await headless(wrong).then(
      (k) => {
        kit = k
        return ''
      },
      (e: Error) => e.message,
    )
    expect(error).toContain('The road "a" passes "feild", which isn\'t a place of the story. Did you mean "field"?')
    expect(error).toContain('Two roads are called "a"')
    expect(error).toContain('this land is invented')
    expect(error).toContain('The road "b" needs at least two points')
  })

  it('appear on the map as far as the player has seen them', async () => {
    kit = await headless(def([{ id: 'east', name: 'The East Road', through: ['brook', 'field', 'ford'] }]))
    const { map } = kit.game.service('ui')
    const reach = () => Math.max(0, ...map.lines.value.flatMap((l) => l.points.map((p) => p.x)))
    const settle = async (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.25) {
        kit!.game.advance(0.25)
        await new Promise((r) => setTimeout(r, 5))
      }
    }
    map.lines.value = [
      {
        id: 'mine',
        kind: 'border',
        points: [
          { x: 0, z: 0 },
          { x: -9, z: 0 },
        ],
      },
    ]
    await settle(3)
    expect(map.lines.value.map((l) => l.kind)).toContain('road')
    expect(map.lines.value[0].id).toBe('mine')
    expect(reach()).toBeGreaterThan(100)
    expect(reach()).toBeLessThan(330)
    await kit.travel('ford')
    await settle(1)
    expect(reach()).toBeGreaterThan(400)
  })
})
