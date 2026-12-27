import { describe, expect, it } from 'vitest'
import { hasSurface } from '../src/surfaces/define.ts'
import '../src/surfaces/recipes/index.ts'
import { defineProp, props } from '../src/props/index.ts'
import { rocks } from '../src/rocks.ts'
import { fingerprint, inspect, loosePieces } from './check.ts'

const names = props.names()

describe('props', () => {
  it('has a wide choice', () => {
    expect(names.length).toBeGreaterThanOrEqual(40)
    expect(new Set(names).size).toBe(names.length)
  })

  it.each(names)('%s is sound', (name) => {
    const def = props.describe(name)
    for (const variant of def.variants ?? [undefined]) {
      const m = props.make(name, { seed: 1, variant })
      const f = inspect(m)
      const label = `${name} ${variant ?? ''}`
      expect(f.broken, `${label}: vertices that aren't numbers`).toBe(0)
      expect(f.stretched, `${label}: stretched texture`).toBeLessThan(0.1)
      expect(f.flipped, `${label}: inside out`).toBeLessThan(0.015)
      expect(loosePieces(m), `${label}: pieces that nothing holds`).toBe(0)
      expect(f.triangles[0], `${label}: triangles`).toBeLessThan(60_000)
      for (let i = 1; i < f.triangles.length; i++) expect(f.triangles[i], `${label}: level ${i}`).toBeLessThan(f.triangles[i - 1] * 0.86)
      expect(
        m.surfaces.filter((s) => !hasSurface(s)),
        label,
      ).toEqual([])
      // Lights and flames belong on the thing they light.
      for (const a of m.anchors.filter((a) => a.kind === 'light'))
        for (let k = 0; k < 3; k++) {
          expect(a.at[k], `${label}: light`).toBeGreaterThan(f.min[k] - 0.6)
          expect(a.at[k], `${label}: light`).toBeLessThan(f.max[k] + 0.6)
        }
    }
  })

  it('looks the same for the same seed, and different for another', () => {
    for (const name of ['barrel', 'cart', 'rubble', 'books', 'tent']) {
      const [a, b, c] = [4, 4, 5].map((seed) => fingerprint(props.make(name, { seed })))
      expect(b, name).toBe(a)
      expect(c, name).not.toBe(a)
    }
  })

  it('lets a game add its own', () => {
    defineProp({
      name: 'test-stand',
      about: 'A post with a tray.',
      tags: ['furniture'],
      build(b) {
        b.use({ surface: 'wood' })
        const post = b.piece('wood', () => b.beam([0, 0, 0], [0, 0.9, 0], 0.08, 0.08), { anchored: true })
        b.onto(post, () => b.stud([0, 0.5, -0.04], [0, 0, -1]))
        b.piece('wood', () => b.box([0.4, 0.03, 0.4], { at: [0, 0.915, 0] }))
      },
    })
    const m = props.make('test-stand', { seed: 1 })
    expect(m.plan?.pieces.length).toBe(2)
    expect(loosePieces(m)).toBe(0)
  })
})

describe('rocks', () => {
  it.each(rocks.kinds)('%s is sound', (kind) => {
    const m = rocks.make({ kind, seed: 3 })
    const f = inspect(m)
    expect(f.broken).toBe(0)
    expect(f.flipped).toBeLessThan(0.015)
    expect(fingerprint(rocks.make({ kind, seed: 3 }))).toBe(fingerprint(m))
    expect(fingerprint(rocks.make({ kind, seed: 4 }))).not.toBe(fingerprint(m))
  })
})
