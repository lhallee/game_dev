import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

export default demo({
  title: 'Art styles',
  about: 'The same scene and materials under each style profile. Add &style=cel or &style=realistic to compare.',
  techniques: ['pbr-textures', 'rim-lighting', 'hdri-sky', 'soft-shadows', 'color-grading'],
  setup({ render, look }) {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2),
      new SurfaceMaterial({ color: '#7f9a5a', roughness: 0.95, traits: { rim: 0 } }),
    )
    ground.receiveShadow = true
    render.add(ground)
    const rows = [
      { color: '#d9d3c7', metalness: 0 },
      { color: '#c8553d', metalness: 0 },
      { color: '#e6b04a', metalness: 1 },
    ]
    rows.forEach((r, j) => {
      for (let i = 0; i < 5; i++) {
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 64, 48),
          new SurfaceMaterial({ ...r, roughness: 0.08 + i * 0.22, traits: { rim: 1 } }),
        )
        m.position.set((i - 2) * 1.3, 0.5, -j * 1.5)
        m.castShadow = m.receiveShadow = true
        render.add(m)
      }
    })
    render.environment.setTimeOfDay(16.2)
    render.environment.rebuildSky()
    look([1.6, 1.9, 5.4], [0, 0.55, -1.2], 42)
  },
})
