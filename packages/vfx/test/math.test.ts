import { Rng } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { defineParticles } from '../src/index.ts'
import { hitTime, motionAt, RECORD } from '../src/motion.ts'
import { PaletteTable } from '../src/palette.ts'
import { type EmitFrame, launch, maxLife, ParticleRing } from '../src/particles.ts'
import { packSprites, spriteNames } from '../src/sprites.ts'
import { at, scaled, tracks } from '../src/track.ts'

describe('tracks', () => {
  it('passes constants through and holds the ends', () => {
    expect(at(3, 0.7)).toBe(3)
    const t = [
      [0.2, 1],
      [0.8, 5],
    ] as const
    expect(at(t, 0)).toBe(1)
    expect(at(t, 1)).toBe(5)
    expect(at(t, 0.5)).toBeCloseTo(3)
  })
  it('scales values and keeps timing', () => {
    const t = scaled(
      [
        [0, 1, 'quadIn'],
        [1, 2, 'expoOut'],
      ],
      3,
    )
    expect(at(t, 0)).toBe(3)
    expect(at(t, 1)).toBeCloseTo(6)
    expect(scaled(2, 4)).toBe(8)
  })
  it('starts and ends the shared shapes where their names say', () => {
    for (const name of ['flash', 'shrink', 'pop', 'swell'] as const) expect(at(tracks[name], 1)).toBeCloseTo(0)
    expect(at(tracks.burst, 1)).toBeCloseTo(1)
    // A burst covers most of its distance early.
    expect(at(tracks.burst, 0.2)).toBeGreaterThan(0.7)
    expect(at(tracks.dissolve, 0.3)).toBeLessThan(0.1)
  })
})

const frame = (o: Partial<EmitFrame> = {}): EmitFrame => ({
  position: new Vector3(),
  quaternion: new Quaternion(),
  scale: 1,
  pace: 1,
  floor: 0,
  slot: 0,
  ...o,
})
const context = (seed = 1) => ({ now: 0, origin: new Vector3(), wind: new Vector3(), palettes: new PaletteTable(), rng: new Rng(seed) })

describe('sprites', () => {
  it('packs any four so that a shader can take them apart', () => {
    const list = ['snowflake', 'flake', 'star', 'rune4'] as const
    const packed = packSprites(list)
    // What `pickSprite` does on the GPU, where numbers are 32-bit floats.
    expect(Math.fround(packed)).toBe(packed)
    expect(list.map((_, i) => spriteNames[Math.floor(packed / 64 ** i) % 64])).toEqual(list)
    expect(spriteNames.length).toBeLessThanOrEqual(64)
    expect(() => packSprites(['glow', 'ember', 'spark', 'star', 'puff'])).toThrow(/at most four/)
  })
})

describe('particle motion', () => {
  const stone = defineParticles({
    id: 'test-stone',
    kind: 'rock',
    life: 3,
    size: 0.1,
    speed: [4, 7],
    gravity: 1,
    drag: 0.4,
    ground: 'bounce',
    shape: { kind: 'point' },
    aim: 'up',
    cone: 40,
    palette: 'stone',
  })
  const out = new Vector3()

  it('matches falling under gravity with drag, stepped in small steps', () => {
    const ring = new ParticleRing(4)
    launch(ring, 0, { ...stone, ground: 'pass' }, 1, frame({ position: new Vector3(0, 5, 0) }), context())
    const d = ring.data
    const p = new Vector3(d[0], d[1], d[2])
    const v = new Vector3(d[4], d[5], d[6])
    const dt = 1 / 20000
    for (let t = 0; t < 1; t += dt) {
      v.x -= v.x * 0.4 * dt
      v.y -= (v.y * 0.4 + 9.8) * dt
      v.z -= v.z * 0.4 * dt
      p.addScaledVector(v, dt)
    }
    motionAt(d, 0, 1, 0, 1, out)
    expect(out.distanceTo(p)).toBeLessThan(0.01)
  })

  it('finds the moment it lands, and never sinks after that', () => {
    const ring = new ParticleRing(64)
    launch(ring, 0, stone, 64, frame({ position: new Vector3(3, 1.5, -2) }), context(9))
    for (let i = 0; i < 64; i++) {
      const o = i * RECORD
      const t = ring.data[o + 25]
      expect(t).toBeGreaterThan(0)
      expect(t).toBeLessThan(3)
      motionAt(ring.data, o, t, 0.42, 1, out)
      expect(out.y).toBeCloseTo(0.03, 1)
      for (const later of [0.05, 0.3, 1]) expect(motionAt(ring.data, o, t + later, 0.42, 1, out).y).toBeGreaterThan(-0.001)
    }
  })

  it('reports no landing when it never comes down in time', () => {
    expect(hitTime(1, 5, 0, 0.1, 0, 2)).toBeGreaterThan(1000)
  })

  it('repeats exactly for the same seed', () => {
    const [a, b, c] = [1, 1, 2].map((seed) => {
      const ring = new ParticleRing(32)
      launch(ring, 0, stone, 32, frame(), context(seed))
      return ring.data
    })
    expect(a).toEqual(b)
    expect(a).not.toEqual(c)
  })

  it('makes large effects bigger, slower, and longer-lived', () => {
    const [small, large] = [1, 8].map((scale) => {
      const ring = new ParticleRing(8)
      const pace = scale ** 0.32
      launch(ring, 0, { ...stone, ground: 'pass' }, 8, frame({ scale, pace }), context(5))
      return ring.data
    })
    // Stones grow, but less than the effect does: a huge blast throws more of them.
    expect(large[16]).toBeGreaterThan(small[16] * 3)
    expect(large[16]).toBeLessThan(small[16] * 6)
    expect(large[7]).toBeGreaterThan(small[7] * 1.8)
    expect(maxLife(stone)).toBe(3)
  })
})

describe('particle ring', () => {
  const launchAt = (ring: ParticleRing, now: number, life: number) => {
    const o = ring.push()
    ring.data[o + 3] = now
    ring.data[o + 7] = life
    return o
  }
  it('retires finished particles and drops the oldest when full', () => {
    const ring = new ParticleRing(4)
    for (let i = 0; i < 6; i++) launchAt(ring, i, 1)
    expect(ring.live).toBe(4)
    ring.expire(5.5)
    expect(ring.live).toBe(1)
    ring.expire(7)
    expect(ring.live).toBe(0)
  })
  it('uploads only what changed, in two parts across the seam', () => {
    const ring = new ParticleRing(8)
    for (let i = 0; i < 5; i++) launchAt(ring, 0, 1)
    expect(ring.changes()).toEqual([[0, 5]])
    expect(ring.changes()).toEqual([])
    for (let i = 0; i < 5; i++) launchAt(ring, 0, 1)
    expect(ring.changes()).toEqual([
      [5, 3],
      [0, 2],
    ])
  })
  it('moves with the render origin, except for particles that ride an effect', () => {
    const ring = new ParticleRing(4)
    const [a, b] = [launchAt(ring, 0, 1), launchAt(ring, 0, 1)]
    ring.data[a] = 10
    ring.data[b] = 1
    ring.data[b + 23] = 3
    ring.changes()
    ring.shift(4096, 0, 0)
    expect(ring.data[a]).toBe(10 - 4096)
    expect(ring.data[b]).toBe(1)
    expect(ring.changes()).toEqual([[0, 2]])
  })
  it('keeps every age when the clock starts over', () => {
    const ring = new ParticleRing(4)
    launchAt(ring, 599, 4)
    ring.rebase(600)
    ring.expire(2)
    expect(ring.live).toBe(1)
    ring.expire(3.1)
    expect(ring.live).toBe(0)
  })
})
