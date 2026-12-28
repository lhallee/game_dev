import { Rng } from '@gf/core'
import { describe, expect, it } from 'vitest'
import { Canopy, type CanopySource } from '../src/canopy.ts'

interface Tree {
  x: number
  z: number
}
/** A wood of trees 16 m high, whose crowns begin at 5 m, `apart` meters from each other. Ground at `y`. */
function wood(minX: number, minZ: number, maxX: number, maxZ: number, apart = 7, y = 0) {
  const rng = new Rng(4)
  const trees = new Set<Tree>()
  for (let x = minX; x < maxX; x += apart)
    for (let z = minZ; z < maxZ; z += apart) trees.add({ x: x + rng.range(-1, 1), z: z + rng.range(-1, 1) })
  const source: CanopySource = (x0, z0, x1, z1, add) => {
    for (const t of trees) if (t.x >= x0 && t.x <= x1 && t.z >= z0 && t.z <= z1) add(t.x, t.z, 4, y + 5, y + 16, 1, 1)
  }
  return { trees, source }
}
const go = (c: Canopy, x: number, z: number, y = 2) => c._update(1, { x, y, z }, { x: 0, y: 0, z: 0 }, 160, 0.8)

describe('the canopy', () => {
  it('hides most of the sky in the middle of a wood, and none of it in a field', () => {
    const c = new Canopy()
    c.sources.add(wood(-200, -200, 0, 200).source)
    go(c, 0, 0)
    expect(c.under(-100, 1.7, 0)).toBeGreaterThan(0.6)
    expect(c.under(-100, 1.7, 0)).toBeLessThan(0.95)
    expect(c.under(60, 1.7, 0)).toBe(0)
    // Toward the edge it gets lighter step by step.
    let was = 1
    for (let x = -40; x <= 24; x += 8) {
      const now = c.under(x, 1.7, 0)
      expect(now).toBeLessThanOrEqual(was + 0.05)
      was = now
    }
    expect(was).toBeLessThan(0.05)
  })

  it('ends at the tops of the trees', () => {
    const c = new Canopy()
    c.sources.add(wood(-100, -100, 100, 100, 7, 2500).source)
    go(c, 0, 0, 2510)
    const [floor, among, top] = [2502, 2511, 2516.5].map((y) => c.under(0, y, 0))
    expect(floor).toBeGreaterThan(0.6)
    expect(among).toBeLessThan(floor - 0.1)
    expect(among).toBeGreaterThan(0.1)
    expect(top).toBeLessThan(0.01)
  })

  it('is the same wherever the camera came from', () => {
    const { source } = wood(-300, -300, 1500, 300)
    const [walked, jumped] = [new Canopy(), new Canopy()]
    for (const c of [walked, jumped]) c.sources.add(source)
    for (let x = 0; x <= 1200; x += 13) go(walked, x, x * 0.2 - 100)
    go(jumped, 1196, 1196 * 0.2 - 100)
    go(walked, 1196, 1196 * 0.2 - 100)
    for (const [x, z] of [
      [1196, 140],
      [900, 100],
      [1450, 290],
      [1300, -200],
      [1560, 0],
    ])
      expect(walked.under(x, 2, z), `at ${x}, ${z}`).toBeCloseTo(jumped.under(x, 2, z), 5)
  })

  it('opens where trees fall', () => {
    const c = new Canopy()
    const { trees, source } = wood(-200, -200, 200, 200)
    c.sources.add(source)
    go(c, 0, 0)
    const before = c.under(20, 1.7, 20)
    for (const t of trees) if ((t.x - 20) ** 2 + (t.z - 20) ** 2 < 25 ** 2) trees.delete(t)
    go(c, 0, 0)
    expect(c.under(20, 1.7, 20)).toBe(before)
    c.refresh(-5, -5, 45, 45)
    go(c, 0, 0)
    expect(c.under(20, 1.7, 20)).toBeLessThan(0.15)
    expect(c.under(-60, 1.7, -60)).toBeGreaterThan(0.6)
  })

  it('is sent at once after a jump or when a whole forest has loaded, and otherwise a few times a second', () => {
    const c = new Canopy()
    const sent = () => (c as unknown as { map: { version: number } }).map.version
    c.sources.add(wood(-900, -50, 900, 50).source)
    const frame = (x: number) => c._update(1 / 60, { x, y: 2, z: 0 }, { x: 0, y: 0, z: 0 }, 160, 0.8)
    let was = sent()
    frame(0)
    expect(sent()).toBe(was + 1)
    was = sent()
    for (let i = 0; i < 60; i++) {
      c.refresh(0, 0, 10, 10)
      frame(0)
    }
    expect(sent() - was).toBeGreaterThan(6)
    expect(sent() - was).toBeLessThan(11)
    was = sent()
    for (let i = 0; i < 60; i++) frame(0)
    expect(sent() - was).toBeLessThan(2)
    was = sent()
    for (const x of [300, 5000]) {
      frame(x)
      expect(sent()).toBe(++was)
    }

    // The forest arrives while nothing is drawn, as on a loading screen. Eyes don't start out in daylight.
    c.sources.add(wood(4900, -50, 5100, 50).source)
    c.refresh(4400, -600, 5600, 600)
    frame(5000)
    expect(sent()).toBe(was + 1)
    expect(c.adapted).toBeCloseTo(c.under(5000, 2, 0), 5)
    expect(c.adapted).toBeGreaterThan(0.5)
  })

  it('takes a moment to get used to the dark, and less to the light', () => {
    const c = new Canopy()
    c.sources.add(wood(0, -200, 400, 200).source)
    const seconds = (from: number, to: number) => {
      let [x, t] = [from, 0]
      const frame = () => c._update(1 / 60, { x, y: 2, z: 0 }, { x: 0, y: 0, z: 0 }, 160, 0.8)
      frame()
      // Fly in or out faster than eyes can follow, then wait until they have.
      for (; Math.abs(x - to) > 2; x += Math.sign(to - x) * 4) frame()
      const goal = c.under(to, 2, 0)
      for (; Math.abs(c.adapted - goal) > 0.1; t += 1 / 60) frame()
      return t
    }
    const dark = seconds(-60, 60)
    const light = seconds(60, -60)
    expect(dark).toBeGreaterThan(0.3)
    expect(dark).toBeLessThan(2.5)
    expect(light).toBeLessThan(dark)
  })

  it('knows nothing of places out of its reach', () => {
    const c = new Canopy()
    c.sources.add(wood(-900, -50, 900, 50).source)
    go(c, 0, 0)
    expect(c.under(480, 1.7, 0)).toBeGreaterThan(0.5)
    expect(c.under(700, 1.7, 0)).toBe(0)
    c.clear()
    expect(c.under(0, 1.7, 0)).toBe(0)
  })
})
