import { CAST } from '@gf/anim/cast'
import { makePose } from '@gf/anim/clip/posing'
import { characterAsset, makePerson } from '@gf/anim/look/person'
import { Cloth } from '@gf/anim/rig/cloth'
import type { RenderService } from '@gf/render'
import * as THREE from 'three/webgpu'

/** A person standing still, to give a landscape its scale. `yaw` is the way they face, in radians. */
export function placeHiker(render: RenderService, who: keyof typeof CAST, x: number, y: number, z: number, yaw: number) {
  const asset = characterAsset(CAST[who])
  const p = makePerson(asset)
  p.rig.setPose(makePose({}))
  p.rig.solve()
  p.rig.write()
  const at = new THREE.Vector3(x, y, z)
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
  new Cloth(asset.model.sheets, asset.colliders).rest(p.rig, at, turn)
  p.rig.object.position.copy(at)
  p.rig.object.quaternion.copy(turn)
  render.add(p.rig.object)
  return p
}
