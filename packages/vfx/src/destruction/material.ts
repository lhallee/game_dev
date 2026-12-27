import { noiseAt } from '@gf/render'
import {
  attribute,
  cross,
  Fn,
  If,
  mix,
  type N,
  normalLocal,
  positionGeometry,
  positionLocal,
  positionPrevious,
  sin,
  smoothstep,
  time,
  uint,
  userData,
  varying,
  vec3,
  vec4,
} from '@gf/render/tsl'
import type * as THREE from 'three/webgpu'
import { POSE_VEC4S, type PoseTable } from './poses.ts'

/** Name of the number in a mesh's `userData` that says where its parts begin in the pose table. -1 leaves the mesh as it was built. */
export const FIRST = 'firstPose'

const turn = (q: N, v: N): N => {
  const t = cross(q.xyz, v).mul(2)
  return v.add(t.mul(q.w)).add(cross(q.xyz, t))
}

/**
 * A copy of a material whose geometry can come apart. Each vertex carries the
 * number of its part in a `piece` attribute, and the pose table says where that
 * part is now. Burned parts turn to charcoal with embers in the cracks, and
 * frozen ones grow rime.
 */
export function breakableMaterial(base: THREE.NodeMaterial, poses: PoseTable): THREE.NodeMaterial {
  // Which nodes and numbers exist depends on the kind of material.
  const from = base as unknown as Record<string, N>
  const m = base.clone() as unknown as Record<string, N>
  m.name = `${base.name || base.type}:breakable`
  const first = userData(FIRST, 'float')
  const slot = attribute('piece', 'uint')
    .add(uint(first.max(0)))
    .mul(POSE_VEC4S)

  m.positionNode = Fn((builder: N) => {
    const p = vec3(from.positionNode ?? positionLocal).toVar()
    // three sets a varying anew after any block that assigned it, so the value has to leave the block in a variable.
    const before = builder.needsPreviousData() ? vec3(positionPrevious).toVar() : null
    If(first.greaterThanEqual(0), () => {
      const i = slot.toVar()
      const place = poses.node.element(i).toVar()
      const q = poses.node.element(i.add(1)).toVar()
      p.assign(turn(q, p.mul(place.w)).add(place.xyz))
      if (builder.hasGeometryAttribute('normal')) normalLocal.assign(turn(q, normalLocal))
      if (before) {
        const was = poses.node.element(i.add(2)).toVar()
        const w = poses.node.element(i.add(3)).toVar()
        before.assign(turn(w, before.mul(was.w)).add(was.xyz))
      }
    })
    if (before) positionPrevious.assign(before)
    return p
  })()

  const look = varying(first.greaterThanEqual(0).select(poses.node.element(slot.add(4)), vec4(0))).setInterpolation('flat', 'either')
  const spot = noiseAt(positionGeometry.xz.add(positionGeometry.yy.mul(vec3(0.73, 0.41, 0).xy)).mul(0.4)).toVar()
  const burnt = smoothstep(0.02, 0.42, look.x.mul(1.5).sub(spot.x.mul(0.5))).toVar()
  const rime = smoothstep(0.1, 0.6, look.y.mul(1.35).sub(spot.y.mul(0.5))).toVar()
  const color = vec4(from.colorNode ?? vec3(from.color ?? 1))
  const soot = color.rgb.mul(0.07).add(vec3(0.007, 0.006, 0.006))
  m.colorNode = vec4(mix(mix(color.rgb, soot, burnt), vec3(0.7, 0.83, 0.95), rime.mul(0.72)), color.a)
  const rough = from.roughnessNode ?? from.roughness ?? 0.9
  m.roughnessNode = mix(mix(rough, 0.96, burnt), 0.34, rime.mul(0.8))
  // Embers live in the seams of the noise and breathe slowly.
  const seam = smoothstep(0.075, 0, spot.z.sub(0.5).abs()).add(smoothstep(0.62, 0.95, spot.w).mul(0.35))
  const breath = sin(time.mul(2.3).add(spot.x.mul(19)))
    .mul(0.3)
    .add(0.7)
  const embers = vec3(1, 0.2, 0.022)
    .mul(seam)
    .mul(breath)
    .mul(look.z.mul(burnt.mul(0.8).add(0.2)))
    .mul(22)
  m.emissiveNode = from.emissiveNode ? vec3(from.emissiveNode).add(embers) : embers
  return m as unknown as THREE.NodeMaterial
}
