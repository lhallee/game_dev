import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ElementGrid, headlessGround } from '../src/elements/grid.ts'
import { defineReaction, removeReaction } from '../src/elements/table.ts'

const origin = new Vector3()

function grid(probe?: ConstructorParameters<typeof ElementGrid>[1], climate: Partial<ElementGrid['climate']> = {}) {
  const field = headlessGround()
  field._update(0, 0, origin)
  const g = new ElementGrid(field, probe)
  Object.assign(g.climate, { dryness: 0.9, warmth: 0.2, windX: 0, windZ: 0 }, climate)
  return g
}
const run = (g: ElementGrid, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) g.update()
}
const meadow = { height: 0, fuel: 0.7, water: false }

describe('fire', () => {
  it('spreads through dry grass, burns out, and leaves char', () => {
    const g = grid()
    g.add(0, 0, 1.5, { heat: 1 })
    run(g, 6)
    const early = g.sum(0, 0, 40, 'char')
    expect(g.get(3, 0, 'heat') + g.get(3, 0, 'char')).toBeGreaterThan(0.1)
    run(g, 30)
    expect(g.sum(0, 0, 40, 'char')).toBeGreaterThan(early * 2)
    expect(g.get(0, 0, 'heat')).toBeLessThan(0.05)
    expect(g.get(0, 0, 'char')).toBeGreaterThan(0.6)
    expect(g.get(0, 0, 'fuel')).toBeLessThan(0.15)
  })

  it('dies out by itself in damp weather', () => {
    const g = grid(undefined, { dryness: 0.3 })
    g.add(0, 0, 1.5, { heat: 1 })
    run(g, 40)
    expect(g.sum(0, 0, 60, 'heat')).toBeLessThan(0.5)
    expect(g.get(8, 0, 'char')).toBe(0)
  })

  it('will not cross bare rock', () => {
    const g = grid((x) => (x > 4 && x < 8 ? { height: 0, fuel: 0, water: false } : meadow))
    g.add(0, 0, 1.5, { heat: 1 })
    run(g, 25)
    expect(g.sum(20, 0, 8, 'char')).toBe(0)
    expect(g.sum(-6, 0, 4, 'char')).toBeGreaterThan(5)
  })

  it('runs with the wind', () => {
    const g = grid(undefined, { windX: 8 })
    g.add(0, 0, 1.5, { heat: 1 })
    run(g, 8)
    expect(g.sum(8, 0, 5, 'char') + g.sum(8, 0, 5, 'heat')).toBeGreaterThan(3 * (g.sum(-8, 0, 5, 'char') + g.sum(-8, 0, 5, 'heat')) + 1)
  })
})

describe('water, frost, and lightning', () => {
  it('water puts out fire and makes steam', () => {
    const g = grid(undefined, { dryness: 0.4 })
    g.add(0, 0, 2, { heat: 1 }, 0.9)
    run(g, 0.5)
    const hot = g.sum(0, 0, 3, 'heat')
    g.add(0, 0, 3, { wet: 1 }, 0.9)
    run(g, 1.5)
    expect(g.sum(0, 0, 3, 'heat')).toBeLessThan(hot * 0.1)
    expect(g.news.some((n) => n.id === 'fire-boils-water')).toBe(true)
  })

  it('melting frost makes no more water than there was frost', () => {
    const g = grid(undefined, { dryness: 0.3, warmth: -1 })
    g.add(0, 0, 2, { frost: 0.6 }, 0.9)
    const before = g.sum(0, 0, 6, 'frost')
    g.add(0, 0, 2, { heat: 0.7 }, 0.9)
    run(g, 2)
    expect(g.sum(0, 0, 6, 'wet')).toBeLessThanOrEqual(before)
    expect(g.sum(0, 0, 6, 'frost')).toBeLessThan(before)
  })

  it('freezes across a lake, then stops', () => {
    const g = grid(() => ({ height: -1, fuel: 0, water: true, waterLevel: 0 }), { warmth: -0.7 })
    g.add(0, 0, 3, { frost: 1 }, 0.9)
    run(g, 6)
    expect(g.get(7, 0, 'frost')).toBeGreaterThan(0.45)
    run(g, 12)
    const reach = g.sum(0, 0, 40, 'frost')
    expect(g.get(32, 0, 'frost')).toBeLessThan(0.45)
    run(g, 2)
    expect(g.sum(0, 0, 40, 'frost')).toBeLessThan(reach * 1.03)
  })

  it('lightning runs through a puddle and stops at dry ground', () => {
    const g = grid()
    g.add(0, 0, 8, { wet: 1 }, 0.95)
    const reached = g.shock(0, 0, 1)
    expect(reached).toBeGreaterThan(200)
    expect(g.get(6, 0, 'charge')).toBeGreaterThan(0.2)
    expect(g.get(14, 0, 'charge')).toBe(0)
    expect(grid().shock(0, 0, 1)).toBeLessThan(40)
  })

  it('ice does not conduct', () => {
    const g = grid(() => ({ height: 0, fuel: 0, water: true }), { warmth: -1 })
    const open = g.shock(0, 0, 1)
    const frozen = grid(() => ({ height: 0, fuel: 0, water: true }), { warmth: -1 })
    frozen.add(0, 0, 20, { frost: 1 }, 0.95)
    expect(frozen.shock(0, 0, 1)).toBeLessThan(open / 10)
  })

  it('water runs downhill without appearing or vanishing', () => {
    const g = grid((x) => ({ height: -x * 0.3, fuel: 0, water: false }), { warmth: -1 })
    g.add(0, 0, 2, { wet: 1 }, 0.9)
    const before = g.sum(0, 0, 30, 'wet')
    run(g, 3)
    const after = g.sum(0, 0, 30, 'wet')
    expect(g.sum(5, 0, 2, 'wet')).toBeGreaterThan(0.5)
    expect(after).toBeLessThanOrEqual(before + 1e-3)
    expect(after).toBeGreaterThan(before * 0.85)
  })
})

describe('growth', () => {
  it('heals scorched ground and then burns better than grass', () => {
    const g = grid(undefined, { dryness: 0.3 })
    g.add(0, 0, 3, { char: 0.8 }, 0.9)
    g.add(0, 0, 3, { growth: 0.8, wet: 0.4 }, 0.9)
    run(g, 5)
    expect(g.get(0, 0, 'char')).toBeLessThan(0.1)
    g.add(0, 0, 1, { heat: 1 })
    run(g, 3)
    expect(g.get(0, 0, 'growth')).toBeLessThan(0.7)
    expect(g.news.some((n) => n.id === 'growth-burns')).toBe(true)
  })
})

describe('rules', () => {
  it('meet in ways nobody scripted: soaked meadow stops a wildfire, wind restarts it', () => {
    const g = grid(undefined, { windX: 5 })
    for (let z = -30; z <= 30; z += 2) g.add(10, z, 2.5, { wet: 1 }, 0.9)
    g.add(0, 0, 2, { heat: 1 })
    run(g, 14)
    expect(g.sum(22, 0, 8, 'char')).toBe(0)
    for (let i = 0; i < 12; i++) {
      g.add(6, 0, 3, { heat: 0.9 })
      g.gust(6, 0, 6, 1, 0, 2)
      run(g, 0.25)
    }
    run(g, 6)
    expect(g.sum(20, 0, 9, 'char') + g.sum(20, 0, 9, 'heat')).toBeGreaterThan(1)
  })

  it('come from a table games can extend', () => {
    defineReaction({ id: 'test-salt', needs: { wet: 0.1, metal: 0.5 }, change: { wet: -5, char: 1 } })
    const g = grid(() => ({ height: 0, fuel: 0, water: false, metal: 1 }), { warmth: -1 })
    g.add(0, 0, 2, { wet: 1 })
    run(g, 1)
    removeReaction('test-salt')
    expect(g.get(0, 0, 'char')).toBeGreaterThan(0.1)
    expect(g.get(0, 0, 'wet')).toBeLessThan(0.1)
  })

  it('give the same result every run', () => {
    const play = () => {
      const g = grid(undefined, { windX: 3 })
      g.add(0, 0, 2, { heat: 1 })
      g.add(8, 2, 3, { wet: 0.8 })
      run(g, 10)
      return g.field.data.reduce((a, v, i) => (a + v * ((i % 97) + 1)) % 1e6, 0)
    }
    expect(play()).toBe(play())
  })

  it('stay cheap: a big wildfire takes a millisecond or two a step', () => {
    const g = grid(undefined, { windX: 4 })
    for (let i = -50; i <= 50; i += 4) for (let j = -50; j <= 50; j += 4) g.add(i, j, 2.5, { heat: 0.8 })
    // Time this thread spent running. Wall time would also count waiting for a busy machine's cores.
    // Node before 22.19 only knows it for the whole process.
    const clock = process.threadCpuUsage ?? process.cpuUsage
    const wall = performance.now()
    const t = clock.call(process)
    run(g, 2)
    const used = clock.call(process, t)
    const ms = (used.user + used.system) / 1000 / 120
    if (process.env.MAGIC_TIMES)
      console.log(`wildfire ${ms.toFixed(2)} ms/step on the processor, ${((performance.now() - wall) / 120).toFixed(2)} waited`)
    expect(ms).toBeLessThan(4)
  })
})
