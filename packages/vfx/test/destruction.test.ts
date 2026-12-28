import { Rng } from '@gf/core'
import { boxSolid, fracture, housePlan, measure, type StructurePlan } from '@gf/physics'
import { Environment } from '@gf/render'
import { BoxGeometry, type BufferGeometry, Quaternion, Vector3 } from 'three'
import { Mesh, Scene } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { assignPieces, Block, capChunk, type Inside, modelChannels, PartedMesh } from '../src/destruction/cut.ts'
import { buildPlanGeometry, plainMaterial, Wardrobe } from '../src/destruction/dress.ts'
import { breakableMaterial, FIRST } from '../src/destruction/material.ts'
import { PoseTable } from '../src/destruction/poses.ts'
import { Ranges } from '../src/destruction/ranges.ts'
import { Shards } from '../src/destruction/shards.ts'
import { shaderWriter } from './stage.ts'

const look: Inside = { slot: 3, across: 4, grain: 1, rough: 0, tint: [255, 255, 255], shift: [0, 0], vary: 0.5 }
const home = { position: new Vector3(), quaternion: new Quaternion() }

/** Surface area, and volume by the divergence theorem, of a run of triangles. */
function sizeOf(p: ArrayLike<number>, corners: number): { area: number; volume: number } {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  let area = 0
  let volume = 0
  for (let i = 0; i < corners; i += 3) {
    a.fromArray(p, i * 3)
    b.fromArray(p, i * 3 + 3)
    c.fromArray(p, i * 3 + 6)
    volume += a.dot(new Vector3().crossVectors(b, c)) / 6
    area += new Vector3().crossVectors(b.sub(a), c.sub(a)).length() / 2
  }
  return { area, volume }
}

function crate(size: [number, number, number]): BufferGeometry {
  const g = new BoxGeometry(...size, 3, 3, 3)
  return assignPieces(g, [new Vector3()], () => 0)
}

describe('ranges', () => {
  it('hands out runs that never overlap, and joins them up again', () => {
    const r = new Ranges(1000)
    const rng = new Rng(5)
    const held: [number, number][] = []
    const owner = new Int32Array(1000).fill(-1)
    for (let step = 0; step < 3000; step++) {
      if (held.length && rng.float() < 0.48) {
        const [[from, count]] = held.splice(Math.floor(rng.float() * held.length), 1)
        owner.fill(-1, from, from + count)
        r.give(from, count)
      } else {
        const count = 1 + Math.floor(rng.float() * 30)
        const from = r.take(count)
        if (from < 0) continue
        for (let i = from; i < from + count; i++) expect(owner[i]).toBe(-1)
        owner.fill(step, from, from + count)
        held.push([from, count])
      }
      expect(r.used).toBe(held.reduce((n, [, c]) => n + c, 0))
    }
    for (const [from, count] of held) r.give(from, count)
    expect(r.used).toBe(0)
    expect(r.take(1000)).toBe(0)
  })

  it('grows, and says where the free end begins', () => {
    const r = new Ranges(10)
    expect(r.take(10)).toBe(0)
    expect(r.take(1)).toBe(-1)
    r.grow(20)
    expect(r.used).toBe(10)
    expect(r.take(5)).toBe(10)
    expect(r.end).toBe(15)
    r.give(10, 5)
    expect(r.end).toBe(10)
  })
})

describe('cutting a mesh', () => {
  it('shares out the whole surface among the chunks, and closes each one', () => {
    const size: [number, number, number] = [1.2, 0.8, 0.6]
    const g = crate(size)
    const parts = new PartedMesh(g, 1)
    const whole = boxSolid(size[0] / 2, size[1] / 2, size[2] / 2)
    const cells = fracture(whole, { pattern: 'blocks', count: 14, seed: 3 })
    expect(cells.length).toBeGreaterThan(8)
    let skin = 0
    let inner = 0
    let volume = 0
    for (const { solid } of cells) {
      const m = measure(solid)
      const center = new Vector3(m.x, m.y, m.z)
      const block = new Block(modelChannels)
      parts.cut(0, solid, center, home, block)
      const outside = sizeOf(block.arrays.get('position') as Float32Array, block.count)
      skin += outside.area
      capChunk(solid, center, look, 1, block)
      const all = sizeOf(block.arrays.get('position') as Float32Array, block.count)
      inner += all.area - outside.area
      // The surface closes, so its volume is that of the chunk.
      expect(all.volume).toBeCloseTo(m.volume, 4)
      volume += all.volume
    }
    expect(skin).toBeCloseTo(2 * (1.2 * 0.8 + 0.8 * 0.6 + 1.2 * 0.6), 3)
    expect(volume).toBeCloseTo(1.2 * 0.8 * 0.6, 3)
    expect(inner).toBeGreaterThan(1)
  })

  it('keeps rough breaks closed too', () => {
    const cells = fracture(boxSolid(0.5, 0.5, 0.5), { pattern: 'blocks', count: 8, seed: 9 })
    for (const { solid } of cells) {
      const m = measure(solid)
      const block = new Block(modelChannels)
      capChunk(solid, new Vector3(m.x, m.y, m.z), { ...look, rough: 1 }, 7, block, true)
      // Every edge is walked once each way.
      const p = block.arrays.get('position') as Float32Array
      const key = (i: number) => [0, 1, 2].map((e) => Math.round(p[i * 3 + e] * 1e4)).join()
      const edges = new Map<string, number>()
      for (let i = 0; i < block.count; i += 3)
        for (let k = 0; k < 3; k++) {
          const a = key(i + k)
          const b = key(i + ((k + 1) % 3))
          if (a === b) continue
          edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1)
        }
      expect(edges.size).toBeGreaterThan(60)
      for (const [e, n] of edges) expect(edges.get(e.split('|').reverse().join('|'))).toBe(n)
    }
  })

  it('blends colors and coordinates, and never surface numbers', () => {
    const g = crate([1, 1, 1])
    const n = g.getAttribute('position').count
    const cells = fracture(boxSolid(0.5, 0.5, 0.5), { pattern: 'shards', count: 10, seed: 4 })
    const slots = new Uint32Array(n).fill(11)
    g.setAttribute('slot', new (g.getAttribute('position').constructor as any)(slots, 1))
    const parts = new PartedMesh(g, 1)
    let cut = 0
    for (const { solid } of cells) {
      const block = new Block(modelChannels)
      parts.cut(0, solid, new Vector3(), home, block)
      const s = block.arrays.get('slot') as Uint32Array
      const u = block.arrays.get('uv') as Float32Array
      cut += block.count
      for (let i = 0; i < block.count; i++) {
        expect(s[i]).toBe(11)
        expect(u[i * 2]).toBeGreaterThanOrEqual(-1e-6)
        expect(u[i * 2]).toBeLessThanOrEqual(1 + 1e-6)
      }
    }
    // More corners than it started with, since breaks run through triangles.
    expect(cut).toBeGreaterThan(g.index ? g.index.count : n)
  })
})

describe('building a mesh from a plan', () => {
  it('gives every piece triangles of its own that stay near it', () => {
    const plan = housePlan({ seed: 2 })
    const g = buildPlanGeometry(plan, undefined, { seed: 1 })
    const parts = new PartedMesh(g, plan.pieces.length)
    for (let i = 0; i < plan.pieces.length; i++) expect(parts.triangles(i)).toBeGreaterThan(0)
  })
})

describe('shards moved by hand', () => {
  it('add up to the solid, start at home, and give their places back', () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7)
    const plan: StructurePlan = {
      pieces: [
        {
          shape: { kind: 'box', half: [0.5, 0.3, 0.4] },
          position: [2, 1, -1],
          quaternion: [turn.x, turn.y, turn.z, turn.w],
          volume: 0.48,
          material: 'stone',
        },
      ],
      bonds: [],
    }
    const poses = new PoseTable(64)
    const boulder = new Shards(
      plan,
      { count: 12, again: 4, seed: 3, dress: { stone: { rough: 0 } } },
      { poses, wardrobe: new Wardrobe(undefined), material: plainMaterial(), surfaces: undefined },
    )
    expect(boulder.list.length).toBeGreaterThan(16)
    expect(poses.slots.used).toBe(boulder.list.length)
    expect(boulder.list.reduce((v, s) => v + s.volume, 0)).toBeCloseTo(0.48, 6)
    expect(boulder.middle.distanceTo(new Vector3(2, 1, -1))).toBeLessThan(1e-6)
    // Every chunk is closed, so together they enclose what the solid did. Rough breaks would be recessed a little.
    const { array, count } = boulder.object.geometry.getAttribute('position')
    const { volume } = sizeOf(array, count)
    expect(volume).toBeCloseTo(0.48, 3)
    const first = boulder.object.userData[FIRST]
    const placed = () => {
      poses.begin()
      boulder.write()
      poses.end()
      const { array } = poses.node.value as { array: Float32Array }
      return boulder.list.map((_, i) => new Vector3().fromArray(array, (first + i) * 20))
    }
    const away = () => placed().map((p, i) => p.distanceTo(boulder.list[i].home))
    expect(Math.max(...away())).toBeLessThan(1e-5)
    boulder.spread(1)
    expect(away().reduce((a, b) => a + b, 0) / boulder.list.length).toBeGreaterThan(0.1)
    boulder.spread(0)
    expect(Math.max(...away())).toBeLessThan(1e-5)
    boulder.dispose()
    expect(poses.slots.used).toBe(0)
  })
})

describe('the material of things that come apart', () => {
  it('tells motion blur where a part was, and leaves it at that', () => {
    const mesh = new Mesh(buildPlanGeometry(housePlan({ seed: 2 }), undefined), breakableMaterial(plainMaterial(), new PoseTable(8)))
    mesh.userData[FIRST] = 0
    const scene = new Scene()
    scene.add(mesh)
    const { vertex } = shaderWriter(new Environment())(mesh, scene)
    const writes = vertex.match(/varyings\.positionPrevious = .*/g) ?? []
    expect(writes.length).toBeGreaterThan(0)
    // A last word of "position" would be the vertex as built, and every loose part would smear from there.
    expect(writes[writes.length - 1]).not.toBe('varyings.positionPrevious = position;')
  })
})

describe('the pose table', () => {
  const spot = (x: number, y = 0, z = 0) => new Vector3(x, y, z)
  const still = new Quaternion()
  /** Which parts the next upload covers. */
  const sent = (t: PoseTable) => {
    const a = t.node.value as { updateRanges: { start: number; count: number }[]; clearUpdateRanges(): void }
    const out = a.updateRanges.flatMap((r) => Array.from({ length: r.count / 20 }, (_, k) => r.start / 20 + k))
    a.clearUpdateRanges()
    return out
  }

  it('sends what changed once, whenever it changed', () => {
    const t = new PoseTable(100)
    t.take(100)
    // Where they came from is forgotten one frame after they arrived.
    for (let i = 0; i < 2; i++) {
      t.begin()
      t.end()
    }
    sent(t)
    t.begin()
    t.move(70, spot(1), 1, still)
    t.look(70, 1, 0, 0, 0)
    t.move(3, spot(2), 1, still)
    t.end()
    expect(sent(t)).toEqual([3, 70])
    // Hidden after this frame's changes went out, so it belongs to the next.
    t.hide(70)
    t.begin()
    t.end()
    expect(sent(t)).toContain(70)
    t.begin()
    t.end()
    expect(sent(t)).toEqual([])
  })

  it('remembers where a part was one frame ago, and forgets once it stops', () => {
    const t = new PoseTable(4)
    const data = () => (t.node.value as { array: Float32Array }).array
    const i = t.take(1)
    t.begin()
    t.move(i, spot(1), 1, still)
    t.end()
    expect([data()[0], data()[8]]).toEqual([1, 0])
    t.begin()
    t.move(i, spot(2), 1, still)
    t.move(i, spot(3), 1, still)
    t.end()
    expect([data()[0], data()[8]]).toEqual([3, 1])
    t.begin()
    t.end()
    expect([data()[0], data()[8]]).toEqual([3, 3])
  })

  it('grows without losing anyone', () => {
    const t = new PoseTable(2)
    const a = t.take(2)
    t.begin()
    t.move(a + 1, spot(5, 6, 7), 1, still)
    t.end()
    const b = t.take(30)
    expect(b).toBeGreaterThanOrEqual(2)
    const { array } = t.node.value as { array: Float32Array }
    expect(Array.from(array.subarray(20, 23))).toEqual([5, 6, 7])
  })
})
