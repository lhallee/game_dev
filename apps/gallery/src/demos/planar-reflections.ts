import { hash01, hypot, lerp, smoothstep } from '@gf/core'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { color, land, pine, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'
import { pool } from './lib/water.ts'

/** A round tower with a cone roof and lit windows. */
function tower(stone: THREE.Material, scale = 1): THREE.Group {
  const g = new THREE.Group()
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, x = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = m.receiveShadow = true
    g.add(m)
    return m
  }
  const roof = new SurfaceMaterial({ color: '#34506b', roughness: 0.7, traits: { rim: 0.6 } })
  const lamp = new THREE.MeshBasicNodeMaterial()
  const glow = color('#ffb35c').mul(7)
  lamp.colorNode = glow
  ;(lamp as any).emissiveNode = glow
  add(new THREE.CylinderGeometry(2.2, 2.9, 15, 28).translate(0, 7.5, 0), stone, 0)
  add(new THREE.CylinderGeometry(3, 2.3, 1.2, 28), stone, 15.4)
  add(new THREE.CylinderGeometry(2.5, 2.5, 3, 28), stone, 17.4)
  add(new THREE.ConeGeometry(3.6, 7.5, 28), roof, 22.6)
  add(new THREE.CylinderGeometry(1.5, 1.8, 8.5, 20).translate(0, 4.2, 0), stone, 0, 3.6, 0.8)
  add(new THREE.ConeGeometry(2.4, 4.6, 20), roof, 10.7, 3.6, 0.8)
  for (const [a, y] of [
    [1.35, 4],
    [1.75, 8.2],
    [1.3, 12.2],
    [1.05, 17.6],
    [1.57, 17.6],
    [2.1, 17.6],
  ]) {
    const w = add(new THREE.CapsuleGeometry(0.21, 0.62, 6, 12), lamp, y)
    const r = y > 16 ? 2.45 : lerp(2.86, 2.22, y / 15)
    w.position.x = Math.cos(a) * r
    w.position.z = Math.sin(a) * r
    w.castShadow = false
  }
  const w = add(new THREE.CapsuleGeometry(0.17, 0.46, 6, 12), lamp, 6.4, 3.6 + 0.35, 0.8 + 1.5)
  w.castShadow = false
  g.scale.setScalar(scale)
  return g
}

export default demo({
  title: 'Planar reflections',
  about: 'Still water draws the world a second time from below, so it mirrors even what is off screen. Ripples bend the image.',
  techniques: ['planar-reflections'],
  setup({ render, look }) {
    const isle = (x: number, z: number) => 4.6 * Math.exp(-(((x - 3) / 11) ** 2) - ((z + 42) / 8) ** 2)
    const shore = (x: number, z: number) => {
      const d = hypot(x * 0.8, z + 40)
      return smoothstep(62, 210, d) * (26 + rolling(x, z, 120, 2) * 16) + smoothstep(190, 1100, d) * (150 + rolling(x, z, 520, 6) * 260)
    }
    const near = (x: number, z: number) => 1.5 * Math.exp(-(((x + 9) / 6) ** 2) - ((z - 3) / 5) ** 2)
    const height = (x: number, z: number) => -1.6 + isle(x, z) + shore(x, z) + near(x, z) + rolling(x, z, 9, 1) * 0.12
    render.add(land({ size: 3600, segments: 240, height, grass: '#47603a', dry: '#8b7d4c', rock: '#6f6a70' }))
    const stone = stoneMaterial('#b7a996')
    const wet = stoneMaterial('#6f6a66', '#5d6f3b')
    render.add(place(tower(stone), 3, height(3, -42) - 0.4, -42, 0.92, 0.12))
    for (const [x, z, h] of [
      [-3.4, -40.5, 7.4],
      [-5.6, -43, 9.5],
      [10.4, -43.5, 8.6],
      [12, -41.4, 6.2],
      [-1.4, -46, 10],
      [8.5, -46.5, 11],
    ])
      render.add(place(pine(h, x * 7 + z), x, height(x, z) - 0.2, z))
    for (let i = 0; i < 120; i++) {
      const a = lerp(-2.95, -0.2, hash01(i, 1))
      const r = lerp(72, 190, hash01(i, 2) ** 1.5)
      const x = (Math.cos(a) * r) / 0.8
      const z = Math.sin(a) * r - 40
      if (height(x, z) > 0.6) render.add(place(pine(lerp(8, 16, hash01(i, 3)), i, '#1f3a33', '#4d7550'), x, height(x, z) - 0.3, z))
    }
    for (let i = 0; i < 26; i++) {
      const a = hash01(i, 8) * 6.28
      const x = 3 + Math.cos(a) * lerp(12, 15, hash01(i, 9))
      const z = -42 + Math.sin(a) * lerp(8, 10, hash01(i, 10))
      render.add(place(rock(lerp(0.4, 1.4, hash01(i, 11) ** 2), i, wet), x, -0.15, z))
    }
    for (const [x, z, s] of [
      [-6.6, -0.5, 0.9],
      [-5.2, 0.6, 0.45],
      [-8.2, -2.4, 1.3],
      [-3.9, -1.9, 0.3],
    ])
      render.add(place(rock(s, x * 5 + z, wet), x, 0.05, z))
    render.add(place(traveler('#a8382e'), -7.9, 0.93, -2.2, 1, -0.35))
    pool(render, { size: 3600, y: 0, tint: '#0e2c33', ripple: 0.9, height: 0.016, mirror: 'always' })

    const env = render.environment
    env.sunDirection.set(-0.62, 0.075, -0.78).normalize()
    Object.assign(env.clouds, { cover: 0.4, cirrus: 1 })
    Object.assign(env.fog, { density: 0.0011, height: 26, shafts: 1.4 })
    env.exposureBias = 0.25
    env.rebuildSky()
    look([-4.4, 2.15, 7.4], [-1.6, 5.2, -42], 47)
  },
})
