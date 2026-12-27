import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { area, areaDistance, checkAttack, grown, inArea, strikesOf, wayOut } from '../src/index.ts'
import '../src/bosses/samples.ts'
import '../src/enemies/samples.ts'
import { bosses } from '../src/bosses/define.ts'
import { enemies } from '../src/enemies/define.ts'

const O = { x: 0, z: 0 }

describe('attack areas', () => {
  it('measures distance to a circle, ring, and line', () => {
    expect(areaDistance(area.circle(3), O, 0, 0, -5)).toBeCloseTo(2)
    expect(areaDistance(area.circle(3), O, 0, 1, 0)).toBeCloseTo(-2)
    expect(areaDistance(area.ring(2, 4), O, 0, 0, 0)).toBeCloseTo(2)
    expect(areaDistance(area.ring(2, 4), O, 0, 3, 0)).toBeCloseTo(-1)
    // Yaw 0 faces -Z, and a line starts at the attacker.
    expect(areaDistance(area.line(10, 2), O, 0, 0, -5)).toBeCloseTo(-1)
    expect(areaDistance(area.line(10, 2), O, 0, 0, 1)).toBeCloseTo(1)
    // Turning left by a quarter points it at -X.
    expect(areaDistance(area.line(10, 2), O, Math.PI / 2, -5, 0)).toBeCloseTo(-1)
  })

  it('measures cones, stars, and safe spots', () => {
    const cone = area.cone(6, 90)
    expect(inArea(cone, O, 0, 0, -4)).toBe(true)
    expect(inArea(cone, O, 0, 3, -3.5)).toBe(true)
    expect(inArea(cone, O, 0, 4, -2)).toBe(false)
    expect(inArea(cone, O, 0, 0, 2)).toBe(false)
    expect(inArea(area.star(8, 1.5, 4), O, 0, 6, 0)).toBe(true)
    expect(inArea(area.star(8, 1.5, 4), O, 0, 4, 4)).toBe(false)
    const except = area.except(20, [{ x: 5, z: -5, radius: 2 }])
    expect(inArea(except, O, 0, 0, 0)).toBe(true)
    expect(inArea(except, O, 0, 5, -5)).toBe(false)
    // Safe spots turn with the attacker: a quarter left takes right-and-ahead to ahead-and-left.
    expect(inArea(except, O, Math.PI / 2, -5, -5)).toBe(false)
  })

  it('finds the shortest way out', () => {
    const out = new Vector3()
    const shapes = [area.circle(4), area.cone(7, 100), area.line(9, 3), area.ring(2, 5), area.star(8, 2, 6)]
    for (const a of shapes)
      for (let i = 0; i < 40; i++) {
        const x = Math.sin(i * 1.7) * 5
        const z = Math.cos(i * 2.3) * 5
        const depth = wayOut(a, O, 0.4, x, z, out)
        if (depth === 0) continue
        const before = areaDistance(a, O, 0.4, x, z)
        const after = areaDistance(a, O, 0.4, x + out.x * 0.2, z + out.z * 0.2)
        expect(after, `${a.kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(before)
      }
  })

  it('grows waves outward', () => {
    expect(grown(area.ring(1, 2), 3)).toEqual(area.ring(4, 5))
    expect(grown(area.circle(1), 0)).toEqual(area.circle(1))
  })
})

describe('sample attacks', () => {
  const all = [...enemies.values()].flatMap((d) => d.attacks.map((a) => ({ who: d.id, a, known: new Set(d.attacks.map((x) => x.id)) })))

  it('ships at least twelve enemies and three bosses', () => {
    expect(bosses.size).toBeGreaterThanOrEqual(3)
    expect(enemies.size - bosses.size).toBeGreaterThanOrEqual(12)
  })

  it('gives every attack a fair warning and valid follow-ups', () => {
    const problems = all.flatMap(({ who, a, known }) => checkAttack(a, (id) => known.has(id)).map((p) => `${who}: ${p}`))
    expect(problems).toEqual([])
  })

  it('warns longer for the blows that hurt most', () => {
    for (const { who, a } of all)
      for (const s of strikesOf(a)) {
        const damage = s.hit.damage ?? 0
        if (damage >= 30) expect(s.windup, `${who} ${a.id} does ${damage}`).toBeGreaterThanOrEqual(0.7)
      }
  })
})
