import { noiseAt, SurfaceMaterial } from '@gf/render'
import { mix, positionLocal, vec2 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { color } from './props.ts'

/** A small rowing boat, 3.5 m long, pointing along X. The waterline is at y = 0. */
export function boat(dark = '#3b2a22', light = '#6b4a34'): THREE.Mesh {
  const n = 28
  const m = 14
  const pos: number[] = []
  const index: number[] = []
  for (const skin of [0, 1])
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= m; j++) {
        const t = (i / n) * 2 - 1
        const a = (j / m) * Math.PI
        const k = Math.max(0.02, 1 - Math.abs(t) ** 2.6) * (skin ? 0.9 : 1)
        const rise = 0.34 * Math.abs(t) ** 3
        pos.push(
          t * 1.75 * (skin ? 0.97 : 1),
          rise + 0.34 - Math.sin(a) ** 0.8 * (0.48 - rise * 0.4) * (skin ? 0.86 : 1),
          Math.cos(a) * 0.52 * k,
        )
        if (i < n && j < m) {
          const v = skin * (n + 1) * (m + 1) + i * (m + 1) + j
          if (skin) index.push(v, v + m + 1, v + 1, v + 1, v + m + 1, v + m + 2)
          else index.push(v, v + 1, v + m + 1, v + 1, v + m + 2, v + m + 1)
        }
      }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  const wood = new SurfaceMaterial({ roughness: 0.7, side: THREE.DoubleSide, traits: { rim: 0.6 } })
  wood.colorNode = mix(color(dark), color(light), noiseAt(positionLocal.xy.mul(vec2(0.6, 4))).x)
  const hull = new THREE.Mesh(g, wood)
  hull.castShadow = hull.receiveShadow = true
  return hull
}
