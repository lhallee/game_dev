import { hash01 } from '@gf/core'
import { InstanceList, Scatter, SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

export default demo({
  title: 'GPU instancing',
  about: 'Culling and level of detail for every instance run in one compute pass.',
  techniques: ['gpu-instancing'],
  setup({ render, look, game }) {
    const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 64).rotateX(-Math.PI / 2), new SurfaceMaterial({ color: '#7f9a5a', roughness: 0.95, traits: { rim: 0 } }))
    ground.receiveShadow = true
    render.add(ground)
    const scatter = new Scatter(render, { capacity: 200_000, cpu: new URLSearchParams(location.search).has('cpu') })
    const lod = (color: string, seg: number, until: number) => ({
      parts: [{ geometry: new THREE.ConeGeometry(0.5, 2, seg).translate(0, 1, 0), material: new SurfaceMaterial({ color, roughness: 0.8 }) }],
      until,
    })
    const cone = scatter.model({ name: 'cone', lods: [lod('#4a8f4a', 24, 30), lod('#b04040', 8, 90), lod('#4050c0', 4, 700)], center: [0, 1, 0], radius: 1.3 })
    const size = 64
    for (let cz = -7; cz < 7; cz++)
      for (let cx = -7; cx < 7; cx++) {
        const list = new InstanceList(1024)
        for (let i = 0; i < 700; i++) {
          const h = (k: number) => hash01(cx, cz, i, k)
          list.push(cone, { x: h(1) * size, y: 0, z: h(2) * size, yaw: h(3) * 6.28, scale: 0.5 + h(4), seed: h(5), tiltX: (h(6) - 0.5) * 0.5 })
        }
        scatter.addChunk({ x: cx * size, y: 0, z: cz * size }, list)
      }
    render.environment.setTimeOfDay(16.2)
    render.environment.rebuildSky()
    look([6, 9, 22], [0, 2, -10], 50)
    ;(window as any).scatter = scatter
    void game
  },
})
