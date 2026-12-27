import { type Box3, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { makeModel } from '../src/geo/model.ts'
import { greeble, greebleStyles } from '../src/greeble/index.ts'
import { inspect } from './check.ts'

const wall = makeModel(
  (b) => {
    b.use({ surface: 'stone', bevel: 0.02 })
    b.piece('stone', () => b.box([6, 5, 1], { from: 'base' }), { anchored: true })
    b.piece('stone', () => b.box([3, 2, 1], { from: 'base', at: [0, 5, 0] }))
  },
  { seed: 1 },
)
wall.geometry.computeBoundingBox()
const room = (wall.geometry.boundingBox as Box3).clone().expandByScalar(0.05)

describe('greeble', () => {
  it.each(greebleStyles())('%s covers a wall', (style) => {
    const g = greeble(wall, { style, seed: 4 })
    expect(g.count).toBeGreaterThan(20)
    const at = new Vector3()
    for (const p of g.parts) {
      expect(inspect(p.model).broken, p.name).toBe(0)
      expect(p.pieces.length, p.name).toBe(p.matrices.length)
      for (const m of p.matrices) expect(room.containsPoint(at.setFromMatrixPosition(m)), `${p.name} sits on the wall`).toBe(true)
      // Detail follows the part of the wall it's on when that breaks away.
      expect(p.pieces.every((i) => i === 0 || i === 1)).toBe(true)
    }
    // Few models, many copies.
    expect(g.parts.length).toBeLessThan(g.count)
  })

  it('repeats for the same seed and thickens with density', () => {
    const print = (o: { seed: number; density?: number }) =>
      greeble(wall, { style: 'pipes', ...o }).parts.map((p) =>
        [p.name, ...p.matrices.flatMap((m) => m.elements.map((v) => v.toFixed(4)))].join(),
      )
    expect(print({ seed: 2 })).toEqual(print({ seed: 2 }))
    expect(print({ seed: 2 })).not.toEqual(print({ seed: 3 }))
    const count = (density: number) => greeble(wall, { style: 'panels', seed: 2, density }).count
    expect(count(0.2)).toBeLessThan(count(0.9))
  })

  it('leaves out faces that the caller rules out', () => {
    const g = greeble(wall, { style: 'panels', seed: 2, edges: false, where: (n) => n[2] < -0.9 })
    const at = new Vector3()
    for (const p of g.parts) for (const m of p.matrices) expect(at.setFromMatrixPosition(m).z).toBeLessThan(-0.4)
  })
})
