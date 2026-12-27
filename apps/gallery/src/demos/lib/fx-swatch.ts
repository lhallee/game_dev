import { attribute, positionGeometry, uv } from '@gf/render/tsl'
import type { VfxService } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { fxMaterial } from '../../../../../packages/vfx/src/nodes.ts'
import type { DemoContext } from '../../demo.ts'

export default function swatch({ render }: DemoContext, vfx: VfxService) {
  const { shade } = vfx.gpu!
  const names = vfx.palettes.names()
  names.forEach((n, i) => {
    const g = new THREE.PlaneGeometry(14, 0.36)
    g.translate(0, 11.7 - i * 0.41, 4)
    const m = fxMaterial(shade, {
      name: 'swatch',
      position: positionGeometry,
      color: shade.glow(attribute('row', 'float'), uv().x.mul(20).floor().div(19)),
      alpha: uv().x.mul(0).add(1),
      air: false,
    })
    g.setAttribute('row', new THREE.BufferAttribute(new Float32Array(4).fill(i), 1))
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    render.scene.add(mesh)
  })
}
