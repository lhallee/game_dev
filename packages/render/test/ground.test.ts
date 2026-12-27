import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Environment } from '../src/environment.ts'
import { GroundField } from '../src/ground-field.ts'
import { noiseAtCpu } from '../src/noise-texture.ts'
import { windAtCpu } from '../src/wind.ts'

const field = () => {
  const f = new GroundField(new Environment())
  f._update(0, 0, new Vector3())
  return f
}

describe('ground field', () => {
  it('paints and reads back', () => {
    const f = field()
    f.paint(10, -4, 3, { frost: 1 })
    expect(f.read(10, -4)?.frost).toBeCloseTo(1, 1)
    expect(f.read(10, 2)?.frost).toBe(0)
  })
  it('keeps the world still while following the player', () => {
    const f = field()
    f.paint(40, 40, 2, { char: 1 })
    f._update(20.3, 17.9, new Vector3())
    expect(f.read(40, 40)?.char).toBeCloseTo(1, 1)
  })
  it('forgets what falls out of range instead of repeating it', () => {
    const f = field()
    f.paint(-60, 0, 2, { char: 1 })
    // The cell at +68 shares a texel with the one at -60.
    f._update(30, 0, new Vector3())
    expect(f.read(68, 0)?.char).toBe(0)
    expect(f.read(-60, 0)).toBeNull()
    f._update(-10, 0, new Vector3())
    expect(f.read(-60, 0)?.char).toBe(0)
  })
  it('lays grass away from a blast', () => {
    const f = field()
    f.paint(0, 0, 6, { press: 1, push: 'out' })
    expect(f.read(3, 0)?.pushX).toBeGreaterThan(0.5)
    expect(f.read(-3, 0)?.pushX).toBeLessThan(-0.5)
  })
})

describe('shared noise', () => {
  it('repeats without a seam', () => {
    for (const v of [0.1, 0.63]) {
      expect(Math.abs(noiseAtCpu(0.9999, v, 0) - noiseAtCpu(0.0001, v, 0))).toBeLessThan(0.02)
      expect(noiseAtCpu(0.3, v, 1)).toBeCloseTo(noiseAtCpu(5.3, v, 1), 6)
    }
  })
  it('spreads over most of its range', () => {
    const values = Array.from({ length: 4000 }, (_, i) => noiseAtCpu(i * 0.0137, i * 0.0071, 0))
    expect(Math.min(...values)).toBeLessThan(0.3)
    expect(Math.max(...values)).toBeGreaterThan(0.7)
    const mean = values.reduce((a, b) => a + b) / values.length
    expect(mean).toBeGreaterThan(0.4)
    expect(mean).toBeLessThan(0.6)
  })
})

describe('wind', () => {
  it('blows the way it is told, in gusts', () => {
    const env = new Environment()
    env.wind.direction.set(1, 0)
    env.wind.speed = 8
    for (let i = 0; i < 300; i++) env.update(1 / 30, new Vector3())
    const speeds = Array.from({ length: 200 }, (_, i) => windAtCpu(env, i * 7, i * 3, new Vector3()).x)
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.5)
    const mean = speeds.reduce((a, b) => a + b) / speeds.length
    expect(mean).toBeGreaterThan(5)
    expect(mean).toBeLessThan(12)
  })
})
