import { Rng } from '@gf/core'
import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { shadowSplits } from '../src/materials/soft-shadow.ts'
import { ShadowCuller } from '../src/shadow-cull.ts'

const MAX = 160
const MAPS = 3

/** The parts of three's cascades that the culler reads. */
function cascades(camera: THREE.PerspectiveCamera, sunward: THREE.Vector3) {
  const breaks: number[] = []
  shadowSplits(MAPS, camera.near, MAX, breaks)
  const light = new THREE.DirectionalLight()
  light.position.copy(sunward).multiplyScalar(300)
  const lights = breaks.map((b) => {
    const wide = b * MAX * 2.4
    const cam = new THREE.OrthographicCamera(-wide / 2, wide / 2, wide / 2, -wide / 2, 1, 1600)
    return { shadow: { camera: cam, mapSize: new THREE.Vector2(1536, 1536) } }
  })
  return { light, lights, breaks, maxFar: MAX } as never
}

function scene(rng: Rng, looks: 'anywhere' | 'level' = 'anywhere') {
  const camera = new THREE.PerspectiveCamera(rng.range(35, 80), 16 / 9, 0.1, 10_000)
  camera.position.set(rng.range(-50, 50), rng.range(1, 30), rng.range(-50, 50))
  camera.rotation.set(looks === 'level' ? 0 : rng.range(-1.2, 0.5), rng.range(0, 6.28), 0, 'YXZ')
  camera.updateMatrixWorld()
  const [height, turn] = [rng.range(0.15, 1.4), rng.range(0, 6.28)]
  const sunward = new THREE.Vector3(Math.cos(height) * Math.cos(turn), Math.sin(height), Math.cos(height) * Math.sin(turn))
  const culler = new ShadowCuller()
  culler._update(cascades(camera, sunward), camera)
  return { camera, sunward, culler }
}

describe('what goes into the shadow maps of the sun', () => {
  it('keeps everything whose shadow falls where a map is used', () => {
    const rng = new Rng('shadows')
    const [p, c, v] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    let kept = 0
    for (let n = 0; n < 60; n++) {
      const { camera, sunward, culler } = scene(rng)
      const tanY = Math.tan((camera.fov * Math.PI) / 360)
      for (let i = 0; i < MAPS; i++) {
        const [near, far] = [i ? culler.ends[i - 1] * 0.97 : 0.1, culler.ends[i]]
        for (let k = 0; k < 200; k++) {
          // Something the camera sees, and a thing somewhere between it and the sun.
          const depth = rng.range(near, far)
          p.set(rng.range(-1, 1) * tanY * camera.aspect * depth, rng.range(-1, 1) * tanY * depth, -depth).applyMatrix4(camera.matrixWorld)
          const radius = rng.range(1, 8)
          c.copy(p).addScaledVector(sunward, rng.range(0, 300))
          v.set(rng.gauss(), rng.gauss(), rng.gauss())
          v.addScaledVector(sunward, -v.dot(sunward)).setLength(rng.range(0, radius * 0.999))
          c.add(v)
          culler._setFloor(i, p.y)
          expect(culler.reaches(i, c.x, c.y, c.z, radius), `${n} ${i} ${k}`).toBe(true)
          kept++
        }
      }
    }
    expect(kept).toBe(60 * MAPS * 200)
  })

  it('leaves out what is close to the camera from the maps for far away', () => {
    const rng = new Rng('near')
    let [first, others, all] = [0, 0, 0]
    for (let n = 0; n < 400; n++) {
      const { camera, culler } = scene(rng, 'level')
      const ground = camera.position.y - 2
      for (let i = 0; i < MAPS; i++) culler._setFloor(i, ground)
      // People standing within a few steps, on all sides.
      const [a, d] = [rng.range(0, 6.28), rng.range(1, 5)]
      const at = [camera.position.x + Math.cos(a) * d, ground + 1, camera.position.z + Math.sin(a) * d] as const
      all++
      if (culler.reaches(0, ...at, 1)) first++
      others += Number(culler.reaches(1, ...at, 1)) + Number(culler.reaches(2, ...at, 1))
    }
    expect(first / all).toBeGreaterThan(0.4)
    // Only long shadows that lead away from the camera get that far.
    expect(others / all).toBeLessThan(0.25)
  })

  it('stops shadows at the ground, and skips what is smaller than a pixel', () => {
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 10_000)
    camera.position.set(0, 2, 0)
    camera.updateMatrixWorld()
    const culler = new ShadowCuller()
    // The sun is behind the camera, 45 degrees up, so shadows lead away from it.
    culler._update(cascades(camera, new THREE.Vector3(0, 1, 1).normalize()), camera)
    const reaches = (slice: number, radius = 1) => culler.reaches(slice, 0, 1, -3, radius)
    expect(reaches(1)).toBe(true)
    culler._setFloor(1, 0)
    expect(reaches(1)).toBe(false)
    expect(culler.reaches(2, 0, 2, -100, 1)).toBe(true)
    expect(culler.reaches(2, 0, 2, -100, 0.05)).toBe(false)
  })
})
