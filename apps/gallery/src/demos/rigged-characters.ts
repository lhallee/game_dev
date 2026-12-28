import { CAST } from '@gf/anim/cast'
import { makePose } from '@gf/anim/clip/posing'
import { characterAsset, makePerson } from '@gf/anim/look/person'
import { applyExpression, EXPRESSIONS, neutral } from '@gf/anim/model/face'
import { Cloth } from '@gf/anim/rig/cloth'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

const query = new URLSearchParams(location.search)
const who = query.get('who')
const face = query.get('face') ?? ''

export default demo({
  title: 'Rigged characters',
  about: 'A cast made entirely from data: bodies, faces, hair, and layered clothes, all skinned to one skeleton.',
  techniques: ['rigged-characters', 'rim-lighting', 'subsurface-scattering'],
  setup({ render, look }) {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2),
      new SurfaceMaterial({ color: '#8f9a86', roughness: 0.95 }),
    )
    ground.receiveShadow = true
    render.add(ground)
    const names = who ? who.split(',') : Object.keys(CAST)
    const faces = face.split(',')
    let top = 0
    names.forEach((n, i) => {
      const asset = characterAsset(CAST[n as keyof typeof CAST])
      const p = makePerson(asset)
      p.rig.setPose(makePose({}))
      p.rig.solve()
      p.rig.write()
      top = Math.max(top, asset.shape.height)
      const e = EXPRESSIONS[(faces[i % faces.length] || 'neutral') as keyof typeof EXPRESSIONS]
      applyExpression(p.face, { ...neutral(), ...e })
      const cloth = new Cloth(asset.model.sheets, asset.colliders)
      const at = new THREE.Vector3((i - (names.length - 1) / 2) * (who ? 0.5 : 0.95), who ? 0 : 0, 0)
      if (who) at.y = 1.6 - asset.shape.height + asset.model.body.headHeight * 0.5
      cloth.rest(p.rig, at, new THREE.Quaternion())
      p.rig.object.position.copy(at)
      render.add(p.rig.object)
    })
    const e = render.environment
    e.setTimeOfDay(10)
    e.sunDirection.set(-0.62, 0.52, -0.6).normalize()
    e.rebuildSky()
    if (who) look([Number(query.get('x') ?? -0.35), 1.63, -1.9], [0, 1.57, 0], Number(query.get('fov') ?? 14))
    else look([-1.5, 1.7, -9.5], [0, 0.95, 0], 28)
  },
})
