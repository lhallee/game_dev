import { Vector2, Vector3, Vector4 } from 'three'
import { describe, expect, it } from 'vitest'
import type { Environment } from '../src/environment.ts'
import { blastWind, windAtCpu } from '../src/wind.ts'

const sky = (speed = 0, gusts = 0) =>
  ({
    u: { wind: { value: new Vector4(1, 0, speed, gusts) }, windOffset: { value: new Vector2() }, time: { value: 10 } },
  }) as unknown as Environment
const at = (env: Environment, x: number, z: number) => windAtCpu(env, x, z, new Vector3())

describe('wind', () => {
  it('blows the way it is set, harder in gusts, and never backward', () => {
    const env = sky(6, 0.5)
    const speeds: number[] = []
    for (let i = 0; i < 200; i++) speeds.push(at(env, i * 7.3, i * -3.1).x)
    expect(Math.min(...speeds)).toBeGreaterThan(0)
    expect(Math.max(...speeds)).toBeGreaterThan(Math.min(...speeds) * 1.5)
    const mean = speeds.reduce((a, b) => a + b) / speeds.length
    expect(mean).toBeGreaterThan(4)
    expect(mean).toBeLessThan(9)
  })
})

describe('blast waves', () => {
  it('travel outward in a ring, push away, and fall back', () => {
    const env = sky()
    blastWind(env, { at: new Vector3(100, 0, -50), power: 20 })
    env.u.time.value += 0.6
    // The front has come about 20 m. Just behind it, air rushes outward on every side.
    for (const [x, z] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0.6, -0.8],
    ]) {
      const w = at(env, 100 + x * 18, -50 + z * 18)
      expect(w.x * x + w.z * z).toBeGreaterThan(5)
      expect(Math.abs(w.x * z - w.z * x)).toBeLessThan(1e-6)
      expect(at(env, 100 + x * 24, -50 + z * 24).length()).toBe(0)
      // Further back, it returns.
      const back = at(env, 100 + x * 9.5, -50 + z * 9.5)
      expect(back.x * x + back.z * z).toBeLessThan(0)
    }
  })
  it('weaken with distance and end', () => {
    const env = sky()
    blastWind(env, { at: new Vector3(), power: 20 })
    let last = Infinity
    for (let i = 1; i < 6; i++) {
      env.u.time.value = 10 + i * 0.5
      const w = at(env, i * 0.5 * 34 - 2.5, 0).x
      expect(w).toBeGreaterThan(0)
      expect(w).toBeLessThan(last)
      last = w
    }
    env.u.time.value = 20
    expect(at(env, 5, 0).length()).toBe(0)
  })
  it('ignore small knocks, and the strongest four win', () => {
    const env = sky()
    blastWind(env, { at: new Vector3(), power: 2 })
    env.u.time.value += 0.2
    expect(at(env, 3, 0).length()).toBe(0)
    env.u.time.value = 10
    for (const [i, power] of [30, 5, 30, 30, 30, 4].entries()) blastWind(env, { at: new Vector3(i * 1000, 0, 0), power })
    env.u.time.value += 0.3
    const near = [0, 1, 2, 3, 4, 5].map((i) => at(env, i * 1000 + 7, 0).length() > 0.5)
    expect(near).toEqual([true, false, true, true, true, false])
  })
})
