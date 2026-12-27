import { Rng } from '@gf/core'
import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { Batch } from '../src/batch.ts'

const make = (capacity: number, sorted: boolean) =>
  new Batch({
    name: 'test',
    capacity,
    extra: 1,
    order: 0,
    sorted,
    build: () => ({ geometry: new THREE.BufferGeometry(), material: new THREE.NodeMaterial() }),
  })

describe('batches', () => {
  it('draws overlapping smoke from far to near, and keeps each instance whole', () => {
    const batch = make(200, true)
    const rng = new Rng('sort')
    const eye = { x: 3, y: 1, z: -2 }
    batch.begin()
    for (let n = 0; n < 150; n++) {
      const i = batch.next()
      const at = [rng.range(-20, 20), rng.range(0, 5), rng.range(-20, 20)]
      batch.data.set(at, i)
      // A fingerprint in the last slot, to catch instances getting mixed up.
      batch.data[i + batch.stride - 1] = Math.fround(at[0] + at[1] * 2 + at[2] * 3)
    }
    batch.end(false, eye)
    let last = Number.POSITIVE_INFINITY
    for (let n = 0; n < 150; n++) {
      const i = n * batch.stride
      const [x, y, z] = batch.data.subarray(i, i + 3)
      const d = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2
      expect(d).toBeLessThanOrEqual(last + 1e-3)
      expect(batch.data[i + batch.stride - 1]).toBeCloseTo(x + y * 2 + z * 3, 3)
      last = d
    }
    batch.dispose()
  })

  it('drops what does not fit instead of growing', () => {
    const batch = make(4, false)
    batch.begin()
    for (let n = 0; n < 4; n++) expect(batch.next()).toBe(n * batch.stride)
    expect(batch.next()).toBe(-1)
    expect(batch.dropped).toBe(1)
    batch.end()
    expect(batch.mesh.visible).toBe(true)
    batch.begin()
    batch.end()
    expect(batch.mesh.visible).toBe(false)
    batch.dispose()
  })
})
