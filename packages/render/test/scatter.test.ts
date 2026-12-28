import { Rng } from '@gf/core'
import { type BufferGeometry, ConeGeometry, Float32BufferAttribute, SphereGeometry, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  castsInto,
  chooseLods,
  DEAD,
  InstanceList,
  inFrustum,
  type LodRule,
  lodBlend,
  RangeAllocator,
  sliceSphere,
  survivors,
  unpack,
  WORDS,
} from '../src/scatter-data.ts'
import { impostorCell, impostorDirection } from '../src/scatter-impostor.ts'
import { type GeometryPiece, GeometryPool, POOL_MARK } from '../src/scatter-pool.ts'

describe('instance packing', () => {
  it('survives a round trip', () => {
    const list = new InstanceList(1)
    for (let i = 0; i < 5; i++) list.push(i, { x: i, y: 2, z: -3 })
    list.push(77, {
      x: -12.25,
      y: 830.5,
      z: 40.125,
      yaw: 5.1,
      scale: 1.7,
      seed: 0.62,
      tint: [0.8, 1.2, 1],
      state: 0.5,
      tiltX: -0.4,
      tiltZ: 0.25,
    })
    const f = new Float32Array(list.data.buffer)
    const r = unpack(list.data, f, 5)
    expect(r.model).toBe(77)
    expect([r.x, r.y, r.z]).toEqual([-12.25, 830.5, 40.125])
    expect(r.yaw).toBeCloseTo(5.1, 3)
    expect(r.scale).toBeCloseTo(1.7, 5)
    expect(r.seed).toBeCloseTo(0.62, 4)
    expect(r.tint[0]).toBeCloseTo(0.8, 1)
    expect(r.tint[1]).toBeCloseTo(1.2, 1)
    expect(r.state).toBeCloseTo(0.5, 2)
    expect(r.tiltX).toBeCloseTo(-0.4, 3)
    expect(r.tiltZ).toBeCloseTo(0.25, 3)
    expect(list.data.length).toBeGreaterThanOrEqual(6 * WORDS)
  })
  it('wraps yaw and keeps seeds below one', () => {
    const list = new InstanceList()
    list.push(0, { x: 0, y: 0, z: 0, yaw: -Math.PI / 2, seed: 1 })
    const r = unpack(list.data, new Float32Array(list.data.buffer), 0)
    expect(r.yaw).toBeCloseTo(Math.PI * 1.5, 3)
    expect(r.seed).toBeLessThan(1)
    expect(list.data[5]).not.toBe(DEAD)
  })
})

describe('range allocator', () => {
  it('never overlaps, reuses space, and ends up whole again', () => {
    const a = new RangeAllocator(1000)
    const rng = new Rng(4)
    const held: [number, number][] = []
    for (let step = 0; step < 2000; step++) {
      if (held.length && rng.chance(0.5)) {
        const [s, c] = held.splice(rng.int(0, held.length - 1), 1)[0]
        a.give(s, c)
      } else {
        const c = rng.int(1, 90)
        const s = a.take(c)
        if (s < 0) continue
        for (const [os, oc] of held) expect(s + c <= os || os + oc <= s).toBe(true)
        held.push([s, c])
      }
      expect(a.end).toBe(Math.max(0, ...held.map(([s, c]) => s + c)))
    }
    for (const [s, c] of held) a.give(s, c)
    expect(a.take(1000)).toBe(0)
  })
})

describe('level of detail', () => {
  const rule: LodRule = { ends: [20, 60, 200], fade: 0.2, keep: 0.25 }
  it('picks one level, or two that add up to one while fading', () => {
    expect(chooseLods(rule, 5)).toEqual([0])
    expect(chooseLods(rule, 18)).toEqual([0, 1])
    expect(chooseLods(rule, 40)).toEqual([1])
    expect(chooseLods(rule, 199)).toEqual([2])
    expect(chooseLods(rule, 200)).toEqual([])
    expect(lodBlend(rule, 0, 16)).toBeCloseTo(0, 5)
    expect(lodBlend(rule, 0, 20)).toBeCloseTo(1, 5)
  })
  it('thins with distance and never brings anything back', () => {
    let last = 1
    for (let d = 0; d <= 200; d += 5) {
      const s = survivors(rule, d)
      expect(s).toBeLessThanOrEqual(last)
      last = s
    }
    expect(last).toBeCloseTo(0.25, 5)
    expect(survivors(rule, 10)).toBe(1)
  })
})

describe('impostor views', () => {
  it('finds its way from a view to its direction and back', () => {
    for (let y = 0; y <= 5; y++)
      for (let x = 0; x <= 5; x++) {
        const d = impostorDirection(x, y)
        expect(d.length()).toBeCloseTo(1, 6)
        expect(d.y).toBeGreaterThanOrEqual(-1e-9)
        const [u, v] = impostorCell(d)
        expect(u).toBeCloseTo(x, 5)
        expect(v).toBeCloseTo(y, 5)
      }
  })
  it('covers every way of looking down or across at a plant', () => {
    let worst = 1
    for (let i = 0; i < 400; i++) {
      const up = (i + 0.5) / 400
      const a = i * 2.39996
      const d = new Vector3(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up))
      const [u, v] = impostorCell(d)
      expect(Math.min(u, v)).toBeGreaterThanOrEqual(0)
      expect(Math.max(u, v)).toBeLessThanOrEqual(5)
      worst = Math.min(worst, impostorDirection(Math.round(u), Math.round(v)).dot(d))
    }
    // Six views a side leave gaps of about 25 degrees at most. The shader blends the three nearest to cross them.
    expect(worst).toBeGreaterThan(Math.cos((26 * Math.PI) / 180))
  })
})

describe('culling', () => {
  // A square 90 degree view down -Z.
  const h = Math.SQRT1_2
  const planes = [h, 0, -h, 0, -h, 0, -h, 0, 0, h, -h, 0, 0, -h, -h, 0]
  it('keeps what touches the view', () => {
    expect(inFrustum(planes, 4, 0, 0, -10, 1)).toBe(true)
    expect(inFrustum(planes, 4, 10.9, 0, -10, 1)).toBe(true)
    expect(inFrustum(planes, 4, 13, 0, -10, 1)).toBe(false)
    expect(inFrustum(planes, 4, 0, 0, 5, 1)).toBe(false)
  })
  it('fits the slice sphere around every corner of the slice', () => {
    for (const [near, far, tx, ty] of [
      [0.1, 20, 1, 0.6],
      [20, 90, 1.2, 0.7],
      [90, 100, 0.4, 0.2],
    ]) {
      const s = sliceSphere(near, far, tx, ty)
      for (const d of [near, far]) {
        const corner = Math.hypot(d - s.at, d * tx, d * ty)
        expect(corner).toBeLessThanOrEqual(s.radius + 1e-6)
      }
    }
  })
  it('keeps casters outside the view whose shadows fall inside it', () => {
    const slice = { x: 0, y: 0, z: 0, w: 10 }
    // A low sun in +X throws long shadows toward -X.
    const light = { x: Math.cos(0.2), y: Math.sin(0.2), z: 0 }
    expect(castsInto(slice, light, 60, 12, 0, 2)).toBe(true)
    expect(castsInto(slice, light, -60, 0, 0, 2)).toBe(false)
    expect(castsInto(slice, light, 0, 0, 40, 2)).toBe(false)
  })
})

describe('pooled geometry', () => {
  /** What a draw call would read, corner by corner. */
  const drawn = ({ page, firstIndex, baseVertex, indexCount }: GeometryPiece, name: string) =>
    Array.from({ length: indexCount }, (_, i) => {
      const a = page.attributes[name]
      const v = page.index.getX(firstIndex + i) + baseVertex
      return Array.from({ length: a.itemSize }, (_, k) => a.getComponent(v, k))
    })
  const wanted = (g: BufferGeometry, name: string) =>
    Array.from({ length: g.index?.count ?? 0 }, (_, i) => {
      const a = g.getAttribute(name)
      return Array.from({ length: a.itemSize }, (_, k) => a.getComponent(g.index?.getX(i) ?? 0, k))
    })
  const shapes = Array.from({ length: 12 }, (_, i) => (i % 2 ? new ConeGeometry(1, 2, 5 + i, 3) : new SphereGeometry(1 + i, 6 + i, 5)))

  it('draws the same triangles from shared buffers, each marked with its number', () => {
    const pool = new GeometryPool(400)
    const pieces = shapes.map((g, i) => pool.add(g, i * 7))
    pieces.forEach((p, i) => {
      for (const name of ['position', 'normal', 'uv']) expect(drawn(p, name)).toEqual(wanted(shapes[i], name))
      expect(new Set(drawn(p, POOL_MARK).flat())).toEqual(new Set([i * 7]))
    })
    // A few pages for all of them, and one more only when something is too big for the usual size.
    expect(new Set(pieces.map((p) => p.page)).size).toBeLessThan(6)
    const big = new SphereGeometry(1, 40, 30)
    expect(drawn(pool.add(big, 3), 'position')).toEqual(wanted(big, 'position'))
  })

  it('stores a shape once for each number, and keeps other sets of attributes apart', () => {
    const pool = new GeometryPool()
    const [a, b] = shapes
    expect(pool.add(a, 1)).toBe(pool.add(a, 1))
    expect(pool.add(a, 2)).not.toBe(pool.add(a, 1))
    expect(pool.find(a, 5)).toBeUndefined()
    expect(pool.add(b, 1).page).toBe(pool.add(a, 1).page)
    const swaying = b.clone().setAttribute('sway', new Float32BufferAttribute(b.getAttribute('position').count, 1))
    expect(pool.add(swaying, 1).page).not.toBe(pool.add(b, 1).page)
    expect(() => pool.add(b.toNonIndexed(), 1)).toThrow(/index/)
  })
})
