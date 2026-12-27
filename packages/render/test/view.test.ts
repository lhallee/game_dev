import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { fitShadowBias, shadowSplits } from '../src/materials/soft-shadow.ts'
import { ViewUniforms } from '../src/post/view.ts'
import { buildCloudNoise } from '../src/sky/cloud-noise.ts'
import { mixGrades, styles } from '../src/style.ts'

const camera = (x: number, z: number, turn = 0) => {
  const c = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000)
  c.position.set(x, 1.6, z)
  c.rotation.y = turn
  c.updateMatrixWorld()
  return c
}
/** Where a point in the world lands on the screen. */
const project = (clip: { value: THREE.Matrix4 }, p: THREE.Vector3) => p.clone().applyMatrix4(clip.value)

describe('ViewUniforms', () => {
  it('sees no motion on the first frame', () => {
    const v = new ViewUniforms(camera(0, 0))
    v.begin()
    const p = new THREE.Vector3(1, 1, -8)
    expect(project(v.lastClip, p).distanceTo(project(v.clip, p))).toBeLessThan(1e-6)
  })

  it('sees no motion when only the render origin moves', () => {
    const cam = camera(500, 40)
    const v = new ViewUniforms(cam)
    v.begin()
    // The origin jumps by 512 m, so everything, camera included, gets smaller coordinates.
    const shift = new THREE.Vector3(512, 0, 0)
    cam.position.sub(shift)
    cam.updateMatrixWorld()
    v.begin(shift)
    const p = new THREE.Vector3(503, 1, 20).sub(shift)
    expect(project(v.lastClip, p).distanceTo(project(v.clip, p))).toBeLessThan(1e-3)
  })

  it('sees motion when the camera turns', () => {
    const cam = camera(0, 0)
    const v = new ViewUniforms(cam)
    v.begin()
    cam.rotation.y = 0.05
    cam.updateMatrixWorld()
    v.begin()
    const p = new THREE.Vector3(0, 1.6, -8)
    expect(project(v.lastClip, p).x).toBeCloseTo(0, 6)
    expect(project(v.clip, p).x).toBeGreaterThan(0.03)
  })
})

describe('shadow cascades', () => {
  it('cover the whole distance, with the finest one close to the viewer', () => {
    for (const n of [2, 3, 4]) {
      const ends: number[] = []
      shadowSplits(n, 0.1, 260, ends)
      expect(ends).toHaveLength(n)
      expect(ends.at(-1)).toBe(1)
      for (let i = 1; i < n; i++) expect(ends[i]).toBeGreaterThan(ends[i - 1])
      expect(ends[0]).toBeLessThan(0.2)
    }
  })

  it('shift lookups by about one pixel of the shadow map, whatever its size', () => {
    const light = new THREE.DirectionalLight()
    const c = light.shadow.camera
    for (const [width, pixels] of [
      [20, 2048],
      [200, 1024],
    ]) {
      Object.assign(c, { left: -width / 2, right: width / 2, near: 1, far: 1001 })
      light.shadow.mapSize.set(pixels, pixels)
      fitShadowBias(light.shadow)
      const texel = width / pixels
      expect(light.shadow.normalBias / texel).toBeCloseTo(1.6, 5)
      expect((-light.shadow.bias * 1000) / texel).toBeCloseTo(0.8, 5)
    }
  })
})

describe('cloud noise', () => {
  const n = 24
  const data = buildCloudNoise(n)
  const at = (x: number, y: number, z: number, c: number) => data[((((z + n) % n) * n + ((y + n) % n)) * n + ((x + n) % n)) * 2 + c]

  it('repeats without a seam in every direction', () => {
    const jump = (a: number, b: number, axis: 0 | 1 | 2) => {
      let sum = 0
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const p = [a, i, j]
          const q = [b, i, j]
          const turn = (v: number[]) => [v[(3 - axis) % 3], v[(4 - axis) % 3], v[(5 - axis) % 3]] as const
          sum += Math.abs(at(...turn(p), 0) - at(...turn(q), 0))
        }
      return sum / (n * n)
    }
    for (const axis of [0, 1, 2] as const) expect(jump(n - 1, 0, axis)).toBeLessThan(jump(n / 2, n / 2 + 1, axis) * 1.6 + 2)
  })

  it('fills most of the range, so clouds get deep folds and full billows', () => {
    const first = data.filter((_, i) => i % 2 === 0)
    expect(Math.min(...first)).toBeLessThan(40)
    expect(Math.max(...first)).toBeGreaterThan(200)
  })

  it('is the same every time', () => {
    expect(buildCloudNoise(8)).toEqual(buildCloudNoise(8))
  })
})

describe('mixGrades', () => {
  const [a, b] = [styles.painterly.grade, styles.realistic.grade]
  it('starts at one grade and ends at the other', () => {
    expect(mixGrades(a, b, 0)).toEqual(a)
    expect(mixGrades(a, b, 1)).toEqual(b)
  })
  it('passes through the middle', () => {
    const m = mixGrades({ ...a, shadows: '#000000', contrast: 1 }, { ...a, shadows: '#ffffff', contrast: 2 }, 0.5)
    expect(m.contrast).toBeCloseTo(1.5)
    // Halfway in light, which is brighter than halfway in screen values.
    expect(m.shadows).toBe('#bcbcbc')
  })
})
