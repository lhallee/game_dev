import { procgenModule } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

const params = new URLSearchParams(location.search)

export default demo({
  title: 'Surface library',
  about: 'Every baked surface as a lit panel. Add &only=grass,rock to pick some, or &from=0&count=12 to page through them.',
  techniques: ['pbr-textures', 'procedural-noise'],
  shotAt: 0.1,
  async setup({ game, render, look }) {
    await game.use(procgenModule({ resolution: Number(params.get('res')) || undefined }))
    const surfaces = game.service('surfaces')
    const only = params.get('only')?.split(',')
    const from = Number(params.get('from') ?? 0)
    const names = only ?? surfaces.names().slice(from, from + Number(params.get('count') ?? 15))
    const columns = Math.min(names.length, Math.max(1, Math.round(Math.sqrt(names.length * 1.75))))
    const rows = Math.ceil(names.length / columns)
    const gap = 1.06
    const wide = Number(params.get('meters')) || 0
    names.forEach((name, i) => {
      const maps = surfaces.get(name)
      const meters = wide || maps.size
      const g = new THREE.PlaneGeometry(1, 1)
      const uv = g.attributes.uv
      for (let j = 0; j < uv.count; j++) uv.setXY(j, uv.getX(j) * meters, uv.getY(j) * meters)
      const m = new THREE.Mesh(g, surfaces.apply(new SurfaceMaterial({ traits: { rim: 0 } }), name))
      m.position.set(((i % columns) - (columns - 1) / 2) * gap, 10 + ((rows - 1) / 2 - Math.floor(i / columns)) * gap, 0)
      render.add(m)
    })
    render.environment.sunDirection.set(-0.55, 0.62, 0.62).normalize()
    render.environment.clouds.cover = 0
    render.environment.rebuildSky()
    const fov = 30
    const need = Math.max(rows * gap, (columns * gap) / (16 / 9))
    look([0, 10, (need / 2 / Math.tan((fov * Math.PI) / 360)) * 1.02], [0, 10, 0], fov)
  },
})
