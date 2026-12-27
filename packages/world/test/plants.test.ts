import { speciesOf } from '@gf/procgen/flora/grow'
import { describe, expect, it } from 'vitest'
import { type Biome, biomeNames, biomeOf, defineBiome } from '../src/plants/biomes.ts'
import { clearOfFeatures, isTall, type PlantSpot, plantArea, plantRequest, type TileRules, tileFrom } from '../src/plants/placement.ts'

type Place = Partial<TileRules>

const plant = (x: number, z: number, size: number, biome: Biome, p: Place = {}, rules: Parameters<typeof plantArea>[3] = {}, step = 2) =>
  plantArea(tileFrom(...plantRequest(x, z, size, step), { height: () => 10, ...p }), { x, z, size }, biome, rules)

const trees = { layers: isTall }
const key = (s: PlantSpot) =>
  `${s.id} ${s.species} ${s.shape} ${s.x.toFixed(3)} ${s.z.toFixed(3)} ${s.scale.toFixed(4)} ${s.yaw.toFixed(4)}`
const deciduous = biomeOf('temperate deciduous')

describe('placement', () => {
  it('grows the same plants every time, and different ones for another seed', () => {
    const a = plant(0, 0, 128, deciduous, {}, { seed: 4 })
    const b = plant(0, 0, 128, deciduous, {}, { seed: 4 })
    const c = plant(0, 0, 128, deciduous, {}, { seed: 5 })
    expect(a.length).toBeGreaterThan(1000)
    expect(b.map(key)).toEqual(a.map(key))
    expect(c.map(key)).not.toEqual(a.map(key))
  })

  it('gives the same trees whether land loads as one square or four', () => {
    const hills: Place = {
      height: (x, z) => 20 + Math.sin(x / 40) * 6 + Math.cos(z / 33) * 5,
      trees: (x, z) => 0.6 + 0.4 * Math.sin(x / 60 + z / 45),
      moisture: (x) => 0.5 + 0.4 * Math.sin(x / 80),
    }
    const whole = plant(-256, 512, 128, deciduous, hills, trees)
    const parts = [0, 64].flatMap((dz) => [0, 64].flatMap((dx) => plant(-256 + dx, 512 + dz, 64, deciduous, hills, trees)))
    expect(whole.length).toBeGreaterThan(100)
    expect(parts.map(key).sort()).toEqual(whole.map(key).sort())
  })

  it('works far from the origin', () => {
    const far = plant(5_120_000, -7_680_000, 128, deciduous, {}, trees)
    expect(far.length).toBeGreaterThan(150)
    expect(new Set(far.map((s) => s.id)).size).toBe(far.length)
  })

  it('keeps plants of a layer apart by the room each needs', () => {
    for (const name of ['temperate deciduous', 'boreal', 'tropical', 'savanna']) {
      const biome = biomeOf(name)
      for (const layer of biome.layers.filter(isTall)) {
        const spots = plant(0, 0, 96, biome, {}, { layers: (l) => l === layer })
        const room = spots.map((s) => speciesOf(s.species).room * s.scale)
        // The least slack between any two. A million separate assertions would take ten seconds.
        let tightest = Infinity
        for (let i = 0; i < spots.length; i++)
          for (let j = i + 1; j < spots.length; j++) {
            const slack = Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) - (room[i] + room[j]) / 2
            if (slack < tightest) tightest = slack
          }
        expect(tightest).toBeGreaterThanOrEqual(-1e-6)
      }
    }
  })

  it('stands still when trunks are given, so undergrowth stays off them', () => {
    const avoid = [{ x: 20, z: 20, radius: 3 }]
    const near = plant(0, 0, 32, deciduous, {}, { avoid, layers: (l) => !isTall(l) }, 0.5).filter((s) => Math.hypot(s.x - 20, s.z - 20) < 3)
    expect(near).toEqual([])
  })

  it('keeps out of water, off roads, and away from cliffs', () => {
    const place: Place = {
      height: (x) => (x < 30 ? 10 : 10 + (x - 30) * 2.5),
      water: (_x, z) => (z > 90 ? 11 : null),
      kind: (x) => (x > 10 && x < 16 ? 'road' : 'forest'),
    }
    const spots = plant(0, 0, 128, deciduous, place)
    expect(spots.length).toBeGreaterThan(50)
    for (const s of spots) {
      expect(s.x > 11.2 && s.x < 14.8, `${s.species} on the road`).toBe(false)
      if (s.x > 33) expect(speciesOf(s.species).height[1] > 3, `${s.species} on a cliff`).toBe(false)
      if (s.z > 92 && s.x < 30) expect(['reeds', 'cattail']).toContain(s.species)
    }
  })

  it('grows woods where the land has tree cover and meadow where it does not', () => {
    const count = (cover: number) => {
      const all = plant(0, 0, 128, deciduous, { trees: () => cover, kind: () => (cover > 0.5 ? 'forest' : 'meadow') })
      return {
        trees: all.filter((s) => speciesOf(s.species).height[1] > 8).length,
        daisies: all.filter((s) => s.species === 'daisy').length,
      }
    }
    expect(count(0).trees).toBe(0)
    expect(count(0).daisies).toBeGreaterThan(20)
    expect(count(1).trees).toBeGreaterThan(120)
    expect(count(1).daisies).toBeLessThan(count(0).daisies)
  })

  it('stands low plants square to the slope and trees upright', () => {
    const spots = plant(0, 0, 128, deciduous, { height: (x) => x * 0.5 })
    const tree = spots.filter((s) => s.species === 'oak')
    const fern = spots.filter((s) => s.species === 'fern')
    expect(tree.length && fern.length).toBeTruthy()
    for (const s of tree) expect(Math.abs(s.tiltX)).toBeLessThan(0.1)
    for (const s of fern) expect(s.tiltX).toBeLessThan(-0.2)
    for (const s of spots) expect(Math.abs(s.y - s.x * 0.5)).toBeLessThan(0.2)
  })

  it('leaves room for villages, roads, and rivers', () => {
    const blocked = clearOfFeatures([
      { id: 'a', kind: 'settlement', name: 'A', points: [{ x: 40, z: 40 }], size: 20, data: {} },
      {
        id: 'b',
        kind: 'road',
        name: 'B',
        points: [
          { x: 0, z: 100 },
          { x: 128, z: 100 },
        ],
        size: 4,
        data: {},
      },
      { id: 'c', kind: 'landmark', name: 'C', points: [{ x: 90, z: 20 }], size: 30, data: {} },
    ])
    const spots = plant(0, 0, 128, deciduous, {}, { ...trees, keepOut: blocked })
    expect(spots.some((s) => Math.hypot(s.x - 40, s.z - 40) < 17)).toBe(false)
    expect(spots.some((s) => Math.abs(s.z - 100) < 2.6)).toBe(false)
    expect(spots.some((s) => Math.hypot(s.x - 90, s.z - 20) < 15)).toBe(true)
  })
})

describe('biomes', () => {
  it('has all the built-in ones, each made of known species', () => {
    for (const name of [
      'temperate deciduous',
      'mixed',
      'boreal',
      'alpine',
      'coastal dune',
      'salt marsh',
      'wetland',
      'prairie',
      'savanna',
      'desert',
      'tropical',
      'mediterranean',
      'farmland',
    ])
      expect(biomeNames()).toContain(name)
    for (const name of biomeNames())
      for (const l of biomeOf(name).layers) {
        expect(l.plants.length, `${name} ${l.name}`).toBeGreaterThan(0)
        for (const p of l.plants) expect(() => speciesOf(p.species), `${name}: ${p.species}`).not.toThrow()
      }
  })

  it('puts species where they belong', () => {
    const kinds = (name: string, p: Place) => {
      const n: Record<string, number> = {}
      for (const s of plant(0, 0, 256, biomeOf(name), p, {}, 2)) n[s.species] = (n[s.species] ?? 0) + 1
      return n
    }
    // Cypress stand in shallow water. Willows keep to the bank.
    const swamp = kinds('wetland', { height: (x) => (x < 128 ? 9.5 : 11.5), water: () => 10, moisture: () => 1 })
    expect(swamp.cypress).toBeGreaterThan(40)
    const wet = plant(0, 0, 128, biomeOf('wetland'), { height: () => 9.5, water: () => 10 })
    expect(wet.some((s) => s.species === 'cypress')).toBe(true)
    expect(wet.some((s) => s.species === 'willow' || s.species === 'maple')).toBe(false)

    const dry = kinds('desert', { kind: () => 'desert', trees: () => 0, moisture: () => 0.1 })
    expect(dry.saguaro).toBeGreaterThan(20)
    expect(dry.palm ?? 0).toBe(0)
    expect(kinds('desert', { kind: () => 'desert', trees: () => 0, moisture: () => 1 }).palm).toBeGreaterThan(5)

    const farm = kinds('farmland', { kind: (x) => (x < 64 ? 'crops' : 'meadow'), trees: () => 0 })
    expect((farm.wheat ?? 0) + (farm['green wheat'] ?? 0) + (farm.maize ?? 0) + (farm.cabbage ?? 0)).toBeGreaterThan(1000)
  })

  it('opens clearings of about the promised share', () => {
    const open: Biome = { ...deciduous, name: 'test clearings', clearings: { share: 0.4, size: 40 } }
    const shut: Biome = { ...deciduous, name: 'test woods', clearings: undefined }
    const n = (b: Biome) => plant(0, 0, 512, b, {}, trees).filter((s) => s.id.includes('/canopy/')).length
    const kept = n(open) / n(shut)
    expect(kept).toBeGreaterThan(0.45)
    expect(kept).toBeLessThan(0.75)
  })

  it('lets a game add its own', () => {
    defineBiome({
      ...deciduous,
      name: 'test orchard',
      layers: [{ name: 'rows', spacing: 8, density: 1, light: 'any', rows: true, plants: [{ species: 'cherry', share: 1 }] }],
    })
    const spots = plant(0, 0, 64, biomeOf('test orchard'))
    expect(spots.length).toBe(64)
    for (const s of spots) expect(Math.abs(((s.x / 8) % 1) - 0.5)).toBeLessThan(0.11)
    expect(() => biomeOf('nowhere')).toThrow(/No biome named/)
  })
})
