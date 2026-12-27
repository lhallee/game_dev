import { hash01, lerp } from '@gf/core'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { land, meadow, oak, place, rolling, stoneMaterial, traveler } from './lib/props.ts'

function windmill(): { group: THREE.Group; sails: THREE.Group } {
  const group = new THREE.Group()
  const plaster = stoneMaterial('#e6dcc8')
  const wood = new SurfaceMaterial({ color: '#5b3f2e', roughness: 0.85, traits: { rim: 0.5 } })
  const sheet = (c: string) => new SurfaceMaterial({ color: c, roughness: 0.95, side: THREE.DoubleSide, traits: { rim: 0.3 } })
  const stripes = [sheet('#a5342c'), sheet('#f0e4cb'), sheet('#a5342c')]
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    parent.add(o)
    return o
  }
  add(group, new THREE.CylinderGeometry(2, 3.2, 10, 8).translate(0, 5, 0), plaster, 0, 0, 0)
  add(group, new THREE.CylinderGeometry(3.45, 3.45, 0.22, 8), wood, 0, 3.4, 0)
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    add(group, new THREE.BoxGeometry(0.09, 0.9, 0.09), wood, Math.cos(a) * 3.3, 3.9, Math.sin(a) * 3.3)
  }
  add(group, new THREE.TorusGeometry(3.3, 0.05, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8), wood, 0, 4.35, 0)
  add(group, new THREE.SphereGeometry(2.25, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.95, 1), wood, 0, 9.95, 0)
  add(group, new THREE.BoxGeometry(1.1, 2.1, 0.3), wood, 0, 1.05, 3)
  for (const [y, z] of [
    [5.6, 2.62],
    [8, 2.28],
  ])
    add(group, new THREE.BoxGeometry(0.6, 0.85, 0.2), wood, 0, y, z)
  const sails = new THREE.Group()
  sails.position.set(0, 10.3, 3.1)
  add(group, new THREE.CylinderGeometry(0.22, 0.22, 2.6, 12).rotateX(Math.PI / 2), wood, 0, 10.3, 2)
  add(sails, new THREE.SphereGeometry(0.42, 16, 12), wood, 0, 0, 0)
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group()
    arm.rotation.z = (i * Math.PI) / 2
    add(arm, new THREE.BoxGeometry(0.17, 8.4, 0.17), wood, 0, 4.2, 0)
    for (const [k, m] of stripes.entries()) add(arm, new THREE.PlaneGeometry(0.5, 6.4), m, 0.36 + k * 0.5, 4.9, 0.05)
    for (let k = 0; k < 3; k++) add(arm, new THREE.BoxGeometry(1.75, 0.07, 0.07), wood, 0.8, 1.7 + k * 3.2, 0.09)
    add(arm, new THREE.BoxGeometry(0.07, 6.5, 0.07), wood, 1.66, 4.9, 0.02)
    sails.add(arm)
  }
  group.add(sails)
  return { group, sails }
}

export default demo({
  title: 'Per-object motion blur',
  about: 'The sails smear along their own arc while the mill and hills stay sharp, even while the view turns.',
  techniques: ['motion-blur'],
  setup({ game, render, look }) {
    const height = (x: number, z: number) =>
      rolling(x, z, 130, 4) * 9 * Math.min(1, 0.2 + Math.hypot(x, z) / 160) + Math.exp(-(((x - 5) / 14) ** 2) - ((z + 21) / 12) ** 2) * 3.4
    render.add(land({ size: 5000, segments: 200, height, grass: '#6c8f3e', dry: '#c0a24e' }))
    const { group, sails } = windmill()
    group.position.set(5.2, height(5.2, -21) - 0.4, -21)
    group.rotation.y = -0.42
    render.add(group)
    render.add(
      meadow({
        count: 9000,
        x: [-16, 16],
        z: [-26, 2.5],
        height,
        where: (x, z) => (Math.hypot(x - 5.2, z + 21) < 4.2 ? 0 : 0.9),
        size: 0.55,
        dark: '#3e5a24',
        light: '#c9b054',
      }),
    )
    for (let i = 0; i < 24; i++) {
      const a = hash01(i, 1) * 2.6 - 2.85
      const r = lerp(70, 420, hash01(i, 2))
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      render.add(place(oak(lerp(7, 12, hash01(i, 3)), i, '#3b5a2c', '#b4b04a'), x, height(x, z) - 0.4, z))
    }
    render.add(place(traveler(), -2.7, height(-2.7, -9.5), -9.5, 1, -0.55))
    // Seeds torn loose by the wind.
    const seeds = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.03, 0),
      new SurfaceMaterial({ color: '#fff3d2', roughness: 0.9 }),
      160,
    )
    seeds.frustumCulled = false
    render.add(seeds)
    const o = new THREE.Object3D()
    let t = 0
    game.system('update', 0, 'demo:spin', (dt) => {
      t += dt
      sails.rotation.z = 0.35 - t * 12
      for (let i = 0; i < 160; i++) {
        const s = lerp(5, 11, hash01(i, 4))
        const x = ((hash01(i, 5) * 40 + t * s) % 40) - 20
        const z = lerp(-20, 0, hash01(i, 6))
        o.position.set(x, height(x, z) + lerp(0.3, 5.5, hash01(i, 7)) + Math.sin(t * 2 + i) * 0.3, z)
        o.updateMatrix()
        seeds.setMatrixAt(i, o.matrix)
      }
      seeds.instanceMatrix.needsUpdate = true
    })
    render.pipeline.motionBlur.shutter.value = 0.9
    const env = render.environment
    env.sunDirection.set(-0.75, 0.34, 0.35).normalize()
    env.clouds.cover = 0.42
    env.wind.speed = 9
    env.rebuildSky()
    look([-2.6, height(0, 3) + 1.4, 3], [2.0, 7.4, -21], 56)
  },
})
