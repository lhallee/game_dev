import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { clipToPlane } from '../src/reflection.ts'

const setup = (reversed: boolean) => {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 5000)
  cam.coordinateSystem = THREE.WebGPUCoordinateSystem
  ;(cam as any)._reversedDepth = reversed
  cam.updateProjectionMatrix()
  // A mirrored camera: 2 m under the water, looking slightly up.
  cam.position.set(0, -2, 0)
  cam.lookAt(0, 0.5, -10)
  cam.updateMatrixWorld()
  const water = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const before = cam.projectionMatrix.clone()
  clipToPlane(cam.projectionMatrix, water.clone().applyMatrix4(cam.matrixWorldInverse), reversed)
  const depth = (p: THREE.Vector3, m = cam.projectionMatrix) => {
    const v = new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(cam.matrixWorldInverse).applyMatrix4(m)
    return { x: v.x / v.w, y: v.y / v.w, z: v.z / v.w }
  }
  return { depth, before }
}

describe('clipToPlane', () => {
  for (const reversed of [true, false]) {
    describe(reversed ? 'reversed depth' : 'standard depth', () => {
      const { depth, before } = setup(reversed)
      const nearSide = (z: number) => (reversed ? z > 1 : z < 0)
      it('keeps what is above the water and cuts what is below', () => {
        for (const [y, z] of [
          [0.01, -6],
          [3, -20],
          [40, -900],
        ]) {
          const d = depth(new THREE.Vector3(0.5, y, z)).z
          expect(d).toBeGreaterThanOrEqual(0)
          expect(d).toBeLessThanOrEqual(1)
        }
        for (const [y, z] of [
          [-0.01, -6],
          [-1, -20],
          [-0.5, -3],
        ])
          expect(nearSide(depth(new THREE.Vector3(0.5, y, z)).z)).toBe(true)
      })
      it('puts the water itself exactly on the near plane', () => {
        expect(depth(new THREE.Vector3(3, 0, -40)).z).toBeCloseTo(reversed ? 1 : 0, 4)
      })
      it('orders nearer things in front of farther ones along a line of sight', () => {
        const along = (t: number) => new THREE.Vector3(0, -2 + t * 0.3, -t)
        const a = depth(along(12)).z
        const b = depth(along(300)).z
        expect(reversed ? a > b : a < b).toBe(true)
      })
      it('does not move anything on screen', () => {
        const p = new THREE.Vector3(1, 3, -30)
        const [a, b] = [depth(p), depth(p, before)]
        expect(a.x).toBeCloseTo(b.x, 6)
        expect(a.y).toBeCloseTo(b.y, 6)
      })
    })
  }
})
