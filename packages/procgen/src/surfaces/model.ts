import { type Environment, ORIGIN_TILE, type SurfaceMapStack, SurfaceMaterial, type SurfaceTraits, windAt } from '@gf/render'
import {
  attribute,
  max,
  modelWorldMatrix,
  type N,
  positionLocal,
  saturate,
  sin,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { Model } from '../geo/model.ts'
import type { SurfaceLibrary } from './library.ts'
import { applyMaps } from './mapping.ts'

/** Brightness of things that shine, shared by every model. */
export const lightUniforms = {
  /** Windows and lanterns. Multiplied by how dark it is outside. */
  lamp: uniform(7),
  /** 1 keeps lamps lit by day. */
  lampByDay: uniform(0),
  /** Magic, embers, and runes. */
  glow: uniform(16),
}

/** Radians per meter of the ripple in cloth: whole waves in ORIGIN_TILE, so flags don't twitch when the render origin moves. */
export const CLOTH_WAVE = (2 * Math.PI * 1956) / ORIGIN_TILE

export interface ModelMaterialOptions {
  /**
   * Move each breakable piece on its own. Takes the vertex's `piece` number and
   * its position and normal in model space, and returns the moved pair.
   */
  move?: (piece: N, position: N, normal: N) => { position: N; normal: N }
  traits?: SurfaceTraits
}

/** The one material that draws every generated model, whatever it's made of. */
export function createModelMaterial(stack: SurfaceMapStack, env: Environment, o: ModelMaterialOptions = {}): SurfaceMaterial {
  const m = new SurfaceMaterial({ traits: { rim: 0.22, ...o.traits } })
  m.name = 'model'
  const layer = varying(attribute('slot', 'uint')).setInterpolation('flat', 'either')
  applyMaps(m, { stack, layer }, { shade: true, wear: 1, snow: true, wet: true, env })

  let position: N = positionLocal
  if (o.move) {
    const moved = o.move(attribute('piece', 'uint'), positionLocal, attribute('normal', 'vec3'))
    position = moved.position
    m.normalNode = null
  }
  // Cloth: lean with the wind, plus a ripple that runs down from where it hangs.
  const sway = attribute('tint', 'vec4').w.mul(0.5)
  const world = modelWorldMatrix.mul(vec4(position, 1)).xyz
  const wind = windAt(env, world)
  const push = vec3(wind.x, 0, wind.y).mul(0.11)
  const across = world.x.add(world.z).add(env.u.originTile.x).add(env.u.originTile.z).mul(CLOTH_WAVE)
  const ripple = sin(env.u.time.mul(5.5).sub(world.y.mul(5)).add(across)).mul(wind.z.mul(0.35).add(0.12))
  const drift = push
    .mul(ripple.add(1))
    .mul(sway)
    .mul(max(sway.mul(2), 0.3))
  m.positionNode = position.add(modelWorldMatrix.transpose().mul(vec4(drift, 0)).xyz)

  const light = attribute('shade', 'vec4').w
  const night = max(smoothstep(0.16, -0.04, env.u.sunDir.y), lightUniforms.lampByDay)
  // Squared, so low settings give a soft light and high ones a strong one.
  const lit = light.mul(2)
  const lamp = light.lessThan(0.5).select(lit.mul(lit), 0).mul(night).mul(lightUniforms.lamp)
  const hot = saturate(lit.sub(1))
  const glow = hot.mul(hot).mul(lightUniforms.glow)
  const tint = attribute('tint', 'vec4').rgb
  // Glowing things keep some of their own texture; lamps are evenly bright.
  const body = m.colorNode as N
  m.emissiveNode = tint.mul(tint).mul(lamp).add(body.rgb.mul(glow))
  return m
}

/** Points the model's surfaces at layers of the shared stack. Cheap to call again. */
export function assignSlots(lib: SurfaceLibrary, geometry: THREE.BufferGeometry, surfaces: string[]) {
  if (geometry.userData.library === lib) return
  const layers = lib.palette.layers(surfaces)
  const local = geometry.getAttribute('layer').array
  const slot = new Uint32Array(local.length)
  for (let i = 0; i < slot.length; i++) slot[i] = layers[local[i]]
  geometry.setAttribute('slot', new THREE.BufferAttribute(slot, 1))
  geometry.userData.library = lib
}

export interface MeshOptions {
  material?: SurfaceMaterial
  /** Switch to simpler versions far away. Default true. */
  lods?: boolean
  castShadow?: boolean
  receiveShadow?: boolean
}

export function meshModel(lib: SurfaceLibrary, model: Model, o: MeshOptions = {}): THREE.Mesh | THREE.LOD {
  const material = o.material ?? lib.modelMaterial
  const make = (geometry: THREE.BufferGeometry, surfaces: string[]) => {
    assignSlots(lib, geometry, surfaces)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = o.castShadow ?? true
    mesh.receiveShadow = o.receiveShadow ?? true
    return mesh
  }
  const near = make(model.geometry, model.surfaces)
  if (!model.lods.length || o.lods === false) return near
  const lod = new THREE.LOD()
  lod.addLevel(near, 0)
  for (const l of model.lods) lod.addLevel(make(l.geometry, l.surfaces), l.distance, 0.05)
  return lod
}

/** Copies of a few models, such as greebles or scattered props. */
export interface CopySet {
  model: Model
  matrices: THREE.Matrix4[]
}

/**
 * Draw many copies of each model with instancing. The group switches to
 * simpler shapes, and then to nothing, as a whole.
 */
export function copyModels(lib: SurfaceLibrary, sets: CopySet[], o: MeshOptions & { distance?: number } = {}): THREE.LOD {
  const material = o.material ?? lib.modelMaterial
  const lod = new THREE.LOD()
  const level = (k: number) => {
    const group = new THREE.Group()
    for (const { model, matrices } of sets) {
      if (matrices.length === 0) continue
      const g = k ? (model.lods[k - 1] ?? model) : model
      assignSlots(lib, g.geometry, g.surfaces)
      const mesh = new THREE.InstancedMesh(g.geometry, material, matrices.length)
      for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i])
      mesh.castShadow = o.castShadow ?? true
      mesh.receiveShadow = o.receiveShadow ?? true
      mesh.computeBoundingSphere()
      group.add(mesh)
    }
    return group
  }
  lod.addLevel(level(0), 0)
  if (o.lods === false) return lod
  const near = o.distance ?? 22
  if (sets.some((s) => s.model.lods.length)) lod.addLevel(level(1), near, 0.05)
  lod.addLevel(new THREE.Group(), near * 5, 0.05)
  return lod
}
