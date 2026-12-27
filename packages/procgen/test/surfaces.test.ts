import { describe, expect, it } from 'vitest'
import { GROUND_KINDS } from '../../world/src/source.ts'
import { defineSurface, hasSurface, surfaceNames, surfaceSize } from '../src/surfaces/define.ts'
import { surfaceFit } from '../src/surfaces/layout.ts'
import '../src/surfaces/recipes/index.ts'

describe('surface library', () => {
  it('covers every kind of ground', () => {
    expect(GROUND_KINDS.filter((k) => !hasSurface(k))).toEqual([])
    expect(surfaceNames().length).toBeGreaterThanOrEqual(35)
  })

  // Geometry reads sizes from a table, so that it can be built without loading shaders.
  it('has the same sizes in the layout table and the recipes', () => {
    const wrong = surfaceNames().filter((n) => surfaceFit(n).size !== surfaceSize(n))
    expect(wrong).toEqual([])
  })

  it('lets a game add its own', () => {
    defineSurface({ name: 'test-mossy-wall', from: 'cut-stone', moss: 0.5 })
    expect(surfaceSize('test-mossy-wall')).toBe(surfaceSize('cut-stone'))
    expect(surfaceFit('test-mossy-wall').layout).toBe('aligned')
    expect(() => defineSurface({ name: 'test-odd', from: 'cut-stone', size: 3 })).toThrow(/power of two/)
  })
})
