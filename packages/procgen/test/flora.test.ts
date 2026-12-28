import type { BufferGeometry } from 'three'
import { describe, expect, it } from 'vitest'
import { defineFoliage, foliageCell } from '../src/flora/atlas.ts'
import { BARKS } from '../src/flora/bark.ts'
import { LOD_BUDGET } from '../src/flora/build.ts'
import { DEPTH_WAYS, depthAt } from '../src/flora/depth.ts'
import { buildPlant, type GrowOptions, speciesOf } from '../src/flora/grow.ts'
import { defineSpecies, type PlantSeason, speciesNames } from '../src/flora/species.ts'
import { floraWork, workFlora } from '../src/flora/work.ts'

const SEASONS: PlantSeason[] = ['spring', 'summer', 'autumn', 'winter']
const parts = (b: ReturnType<typeof buildPlant>, level: number): BufferGeometry[] => {
  const l = b.lods[level]
  return [...(l.wood ? [l.wood] : []), ...l.leaves.map((p) => p.geometry)]
}
const triangles = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3
const grow = (name: string, o?: GrowOptions) => buildPlant(speciesOf(name), o)

/** Every number in a plant's geometry, for exact comparison. */
const fingerprint = (b: ReturnType<typeof buildPlant>) =>
  b.lods.map((_, i) =>
    parts(b, i).map((g) =>
      Object.keys(g.attributes).map((k) =>
        Array.from(g.getAttribute(k).array).reduce((h, v) => (Math.imul(h, 31) + Math.round(v * 4096)) | 0, 7),
      ),
    ),
  )

describe('species', () => {
  it('covers every kind of plant, with at least two trees for each climate', () => {
    const names = speciesNames()
    for (const n of [
      ...['oak', 'maple', 'beech', 'chestnut', 'elm', 'birch', 'aspen', 'white pine', 'spruce', 'fir', 'hemlock', 'cedar'],
      ...['willow', 'cypress', 'dead tree', 'burnt tree', 'palm', 'bamboo', 'cherry', 'kapok', 'fig', 'acacia', 'baobab', 'saguaro'],
      ...['bush', 'fern', 'reeds', 'cattail', 'poppy', 'red mushroom', 'ivy', 'fallen log', 'stump', 'leaf litter', 'wheat', 'maize'],
    ])
      expect(names).toContain(n)
    expect(() => speciesOf('triffid')).toThrow(/triffid/)
  })

  it('stays within its triangle budget at every level, in every season', () => {
    for (const name of speciesNames())
      for (const season of SEASONS) {
        const b = grow(name, { season, seed: 2 })
        expect(b.lods.length, name).toBeGreaterThan(0)
        b.lods.forEach((l, i) => {
          const n = parts(b, i).reduce((s, g) => s + triangles(g), 0)
          expect(n, `${name} in ${season}, level ${i}`).toBeLessThanOrEqual(LOD_BUDGET[i])
          expect(n, `${name} in ${season}, level ${i} is empty`).toBeGreaterThan(0)
          expect(l.triangles, `${name} level ${i} count`).toBe(n)
        })
      }
  }, 60_000)

  it('gets cheaper with distance', () => {
    for (const name of ['oak', 'spruce', 'willow', 'palm', 'fern', 'cypress']) {
      const n = grow(name).lods.map((l) => l.triangles)
      for (let i = 1; i < n.length; i++) expect(n[i], `${name} level ${i}`).toBeLessThan(n[i - 1])
    }
  })

  it('makes clean geometry: finite numbers, unit normals, valid indices', () => {
    for (const name of speciesNames()) {
      const b = grow(name, { season: 'autumn', snow: 0.5 })
      for (let i = 0; i < b.lods.length; i++)
        for (const g of parts(b, i)) {
          for (const k of Object.keys(g.attributes))
            for (const v of g.getAttribute(k).array) if (!Number.isFinite(v)) throw new Error(`${name}: bad number in ${k}`)
          const n = g.getAttribute('normal')
          for (let k = 0; k < n.count; k++) {
            const l = Math.hypot(n.getX(k), n.getY(k), n.getZ(k))
            if (Math.abs(l - 1) > 0.02) throw new Error(`${name}: normal of length ${l}`)
          }
          const count = g.getAttribute('position').count
          if (g.index) for (const v of g.index.array) if (v >= count) throw new Error(`${name}: index out of range`)
        }
      expect(b.radius, name).toBeGreaterThan(0)
      expect(b.height, name).toBeGreaterThan(0)
    }
  }, 60_000)

  it('grows the same plant from the same seed', () => {
    for (const name of ['oak', 'spruce', 'cypress', 'palm', 'fern', 'poppy', 'fallen log']) {
      expect(fingerprint(grow(name, { seed: 9 })), name).toEqual(fingerprint(grow(name, { seed: 9 })))
      expect(fingerprint(grow(name, { seed: 9 })), name).not.toEqual(fingerprint(grow(name, { seed: 10 })))
    }
  })

  it('keeps the same skeleton all year and drops only what falls', () => {
    const summer = grow('oak', { season: 'summer', seed: 5 })
    const winter = grow('oak', { season: 'winter', seed: 5 })
    expect(winter.height).toBeCloseTo(summer.height, 5)
    expect(winter.girth).toBeCloseTo(summer.girth, 5)
    // Conifers keep their needles.
    const pine = SEASONS.map((season) => grow('spruce', { season, seed: 5 }).look)
    for (const look of pine) expect(look).not.toBeNull()
  })

  it('is sized as its species says, and smaller when young', () => {
    for (const name of ['oak', 'birch', 'spruce', 'palm', 'saguaro']) {
      const sp = speciesOf(name)
      for (let seed = 1; seed < 6; seed++) {
        const b = grow(name, { seed })
        expect(b.height, name).toBeGreaterThan(sp.height[0] * 0.8)
        expect(b.height, name).toBeLessThan(sp.height[1] * 1.25)
      }
      expect(grow(name, { age: 0.2 }).height, name).toBeLessThan(grow(name).height * 0.75)
    }
  })

  it('has solid trunks that match the wood you see', () => {
    for (const name of ['oak', 'spruce', 'birch', 'palm']) {
      const b = grow(name)
      const wood = b.lods[0].wood?.getAttribute('position')
      if (!wood) throw new Error(`${name} has no trunk`)
      // Low branches cross chest height too, so look for a ring about as wide as the collider.
      let ring = 0
      for (let i = 0; i < wood.count; i++) {
        const r = Math.hypot(wood.getX(i), wood.getZ(i)) / b.girth
        if (wood.getY(i) > 0.6 && wood.getY(i) < 2 && r > 0.65 && r < 1.5) ring++
      }
      expect(ring, name).toBeGreaterThan(5)
    }
  })

  it('takes new species as data', () => {
    const base = speciesOf('birch')
    defineSpecies({ ...base, name: 'silver birch', height: [6, 7] })
    const b = grow('silver birch')
    expect(b.height).toBeLessThan(9)
    expect(speciesNames()).toContain('silver birch')
  })
})

describe('light through leaves', () => {
  /** Share of the light from one way that reaches each leaf, on the side it comes from and on the far side. */
  const reach = (name: string, way: number, level = 0) => {
    const [dx, dy, dz] = DEPTH_WAYS[way]
    const found: [along: number, share: number][] = []
    for (const part of buildPlant(speciesOf(name), { seed: 3 }).lods[level].leaves) {
      if (part.look === 'bark') continue
      const p = part.geometry.getAttribute('position').array
      const bits = part.geometry.getAttribute('gfBits').array
      for (let i = 0; i * 3 < p.length; i++) {
        found.push([p[i * 3] * dx + p[i * 3 + 1] * dy + p[i * 3 + 2] * dz, depthAt(bits[i * 4 + 3], way)])
      }
    }
    found.sort((a, b) => b[0] - a[0])
    const mean = (l: typeof found) => l.reduce((sum, f) => sum + f[1], 0) / l.length
    const part = Math.ceil(found.length / 6)
    return { lit: mean(found.slice(0, part)), far: mean(found.slice(-part)), least: Math.min(...found.map((f) => f[1])) }
  }

  it.each(['oak', 'birch', 'spruce', 'willow'])('keeps the far side dark: %s', (name) => {
    // Sideways only. Seen from above, a crown is widest near its bottom, so its sides are open to the sky too.
    for (let way = 0; way < 4; way++) {
      const { lit, far } = reach(name, way)
      // The outer sixth of an oak is two meters deep, so even its lit side is partly shaded.
      expect(lit).toBeGreaterThan(0.25)
      expect(far).toBeLessThan(lit * 0.4)
    }
  })

  it('looks the same at every level of detail', () => {
    for (const name of ['oak', 'spruce']) {
      const near = reach(name, 0)
      const coarse = reach(name, 0, 1)
      expect(Math.abs(near.lit - coarse.lit)).toBeLessThan(0.15)
      expect(Math.abs(near.far - coarse.far)).toBeLessThan(0.1)
    }
  })

  it('hardly dims plants too small to shade themselves', () => {
    for (const name of ['daisy', 'clover']) expect(reach(name, 0).least).toBeGreaterThan(0.8)
  })
})

describe('flora work', () => {
  // What a worker receives and sends back, without starting one.
  const elsewhere = floraWork(async (job) => {
    const { result, transfer } = workFlora(structuredClone(job))
    return structuredClone(result, { transfer })
  })

  it('grows exactly the same plants in a worker', async () => {
    for (const [name, how] of [
      ['oak', { seed: 3, season: 'autumn', ivy: 0.6 }],
      ['spruce', { seed: 4, snow: 0.7 }],
      ['fern', { seed: 5 }],
      ['stump', {}],
    ] as [string, GrowOptions][]) {
      const here = grow(name, how)
      const there = await elsewhere.plant(speciesOf(name), how)
      expect(fingerprint(there as typeof here)).toEqual(fingerprint(here))
      const rest = ({ height, girth, clear, radius, center, lods }: typeof there) => ({
        size: [height, girth, clear, radius, ...center],
        levels: lods.map((l) => [l.triangles, l.leaves.map((p) => [p.page, p.look])]),
      })
      expect(rest(there)).toEqual(rest(here))
    }
  })

  it('grows species that only the game knows, with paintings that only the game has', async () => {
    defineFoliage('test leaf', () => {})
    const { form, ...rest } = speciesOf('fern')
    const sp = defineSpecies({ ...rest, name: 'test fern', form, leaf: { ...rest.leaf, foliage: 'test leaf' } })
    const there = await elsewhere.plant(sp, { seed: 2 })
    expect(there.lods[0].leaves[0].page).toBe(foliageCell('test leaf').page)
  })

  it('paints bark that repeats without a seam', async () => {
    const bytes = await elsewhere.bark()
    const size = Math.sqrt(bytes.length / 4 / BARKS.length)
    // Tone jumps no more across the border than it does anywhere else.
    const jump = (layer: number, x: number, y: number, dx: number, dy: number) => {
      const at = (i: number, j: number) => bytes[(layer * size * size + (j % size) * size + (i % size)) * 4]
      return Math.abs(at(x, y) - at(x + dx, y + dy))
    }
    BARKS.forEach((name, layer) => {
      let border = 0
      let inside = 0
      for (let i = 0; i < size; i++) {
        border += jump(layer, size - 1, i, 1, 0) + jump(layer, i, size - 1, 0, 1)
        for (let k = 1; k < 8; k++) inside += jump(layer, k * 30, i, 1, 0) + jump(layer, i, k * 30, 0, 1)
      }
      expect(border, name).toBeLessThan((inside / 7) * 2.5 + size * 2)
    })
  })
})
