import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { defineParticles } from '../src/index.ts'
import { headless, sameStage } from './stage.ts'

describe('weather', () => {
  it('blends from one state to the next, and clears what is left out', async () => {
    const { game, vfx } = await headless()
    vfx.weather.set({ rain: 1 }, 0)
    expect(vfx.weather.now.rain).toBe(1)
    vfx.weather.set({ snow: 0.8 }, 2)
    game.advance(1)
    expect(vfx.weather.now.rain).toBeCloseTo(0.5, 1)
    expect(vfx.weather.now.snow).toBeCloseTo(0.4, 1)
    game.advance(1.1)
    expect(vfx.weather.now).toMatchObject({ rain: 0, snow: 0.8 })
  })
  it('draws more as it gets heavier, and nothing when clear', async () => {
    const { game, vfx, scene } = await sameStage()
    game.advance(0.1)
    const mesh = scene.children.find((c) => c.name === 'vfx:weather') as any
    expect(mesh.visible).toBe(false)
    const count = (rain: number) => {
      vfx.weather.set({ rain }, 0)
      game.advance(1 / 60)
      return mesh.count as number
    }
    const [light, heavy] = [count(0.3), count(1)]
    expect(light).toBeGreaterThan(300)
    expect(heavy).toBeGreaterThan(light * 3)
    expect(count(0)).toBe(0)
  })
  it('follows a climate simulation', async () => {
    const { vfx } = await headless()
    vfx.weather.follow({ rain: 0, snowfall: 6, fog: 0.4, thunder: 0 }, 0)
    expect(vfx.weather.now.snow).toBeGreaterThan(0.9)
    expect(vfx.weather.now.mist).toBe(0.4)
  })
  it('thunders after the flash, by the time sound takes to arrive', async () => {
    const { game, vfx } = await sameStage()
    const heard: number[] = []
    const struck: { at: number; far: number }[] = []
    let t = 0
    game.events.on('sound', (s) => s.name.startsWith('thunder') && heard.push(t))
    vfx.weather.set({ storm: 1 }, 0)
    let seen = 0
    for (; t < 40; t += 0.1) {
      game.advance(0.1)
      for (const fx of vfx.active)
        if (fx.seed !== seen) {
          seen = fx.seed
          struck.push({ at: t, far: Math.hypot(fx.position.x, fx.position.z - 8) })
        }
    }
    expect(struck.length).toBeGreaterThan(4)
    const first = struck.map((s) => s.at + s.far / 343).sort((a, b) => a - b)[0]
    expect(Math.abs(heard[0] - first)).toBeLessThan(0.35)
  })
})

describe('simulated particles', () => {
  const grit = defineParticles({ id: 'test-grit', kind: 'swarm', life: 1, size: 0.05, speed: 2, palette: 'dust' })
  it('runs the simulation only while there is something to simulate', async () => {
    const { game, vfx, computes } = await sameStage()
    game.advance(0.5)
    const idle = computes()
    vfx.spawn({ at: new Vector3(), seconds: 0.5 }).burst(grit, 200)
    game.advance(0.5)
    expect(computes()).toBeGreaterThan(idle + 20)
    game.advance(3)
    const done = computes()
    game.advance(0.5)
    expect(computes()).toBe(done)
  })
})
