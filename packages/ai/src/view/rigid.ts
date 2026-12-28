import type { Model } from '@gf/procgen'
import type { SurfaceLibrary } from '@gf/procgen/surfaces/library'
import { createModelMaterial } from '@gf/procgen/surfaces/model'
import { type Environment, type SurfaceTraits, seeThrough } from '@gf/render'
import { type Pin, pinOn } from '@gf/render/pin'
import { type N, uniform, vec3 } from '@gf/render/tsl'
import { Color, type ColorRepresentation, Vector3 } from 'three'
import * as THREE from 'three/webgpu'

/** One solid part of a machine, a statue, or a suit of armor. */
export interface RigidPart {
  id: string
  /** Moves with this part. */
  parent?: string
  /** Where its own origin sits, measured from its parent's. */
  at?: readonly [number, number, number]
  /** Leave it out for a part that only carries others. */
  model?: Model
}

export interface RigidOptions {
  parts: readonly RigidPart[]
  lib: SurfaceLibrary
  env: Environment
  traits?: SurfaceTraits
  /** Distance from the origin that its parts never leave, in meters. */
  reach: number
}

/**
 * A body made of solid parts that move on their own, drawn in one call. Pose
 * it by turning and moving the entries of `part`.
 */
export class RigidBody extends THREE.Group {
  readonly mesh: THREE.SkinnedMesh
  readonly part: Record<string, THREE.Bone> = {}
  /** Radius of each part's model, in the order they were given. 0 for a part that only carries others. */
  private readonly sizes: number[] = []
  /** Shines all over for a moment when set. For hits and bright spells. */
  readonly flash = uniform(new Color(0, 0, 0))
  private readonly env: Environment

  constructor(o: RigidOptions) {
    super()
    this.env = o.env
    const bones: THREE.Bone[] = []
    const chunks: { geometry: THREE.BufferGeometry; bone: number }[] = []
    for (const p of o.parts) {
      const b = new THREE.Bone()
      b.name = p.id
      if (p.at) b.position.set(...p.at)
      ;(p.parent ? this.part[p.parent] : this).add(b)
      this.part[p.id] = b
      bones.push(b)
      if (p.model) chunks.push({ geometry: o.lib.prepare(p.model.geometry, p.model.surfaces), bone: bones.length - 1 })
      p.model?.geometry.computeBoundingSphere()
      this.sizes.push(p.model?.geometry.boundingSphere?.radius ?? 0)
    }
    const geometry = join(chunks)
    // Parts wander far from where they started, so measuring once would hide them too early.
    geometry.boundingSphere = new THREE.Sphere(new Vector3(), o.reach)
    geometry.boundingBox = new THREE.Box3(new Vector3().setScalar(-o.reach), new Vector3().setScalar(o.reach))
    const material = createModelMaterial(o.lib.palette.stack, o.env, { traits: o.traits })
    material.emissiveNode = (material.emissiveNode as N).add(vec3(this.flash))
    seeThrough(material)
    this.mesh = new THREE.SkinnedMesh(geometry, material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.boundingSphere = geometry.boundingSphere
    // Each part's geometry is already measured from its own origin.
    this.mesh.bind(
      new THREE.Skeleton(
        bones,
        bones.map(() => new THREE.Matrix4()),
      ),
      new THREE.Matrix4(),
    )
    this.add(this.mesh)
  }

  /**
   * Where something flying along `direction` through `from` enters it, as a
   * spot that moves with that part. World coordinates. `whole` is the object
   * that was added to the world, if this is only a part of it.
   */
  pin(from: Vector3, direction: Vector3, whole: THREE.Object3D = this): Pin {
    const { bones } = this.mesh.skeleton
    const matrix = (b: number, out: THREE.Matrix4) => out.copy(whole.matrixWorld).invert().multiply(bones[b].matrixWorld)
    return pinOn({ meshes: [this.mesh], bones: bones.length, matrix, frame: whole }, from, direction)
  }

  /** `strength` is how bright it looks on screen, day or night. At 1 nothing else of the body shows. */
  shine(color: ColorRepresentation, strength: number) {
    this.flash.value.set(color).multiplyScalar(strength / Math.max(0.1, this.env.exposure))
  }

  /**
   * Let it go to pieces, the last part first. `k` runs 0..1, and at 1 nothing
   * is left. Call it after posing. `gone` hears where each larger part was.
   */
  crumble(k: number, gone: (at: Vector3, size: number) => void) {
    const { bones } = this.mesh.skeleton
    const n = bones.length
    for (let i = n - 1; i >= 0; i--) {
      const mine = k * (n + 1) - (n - 1 - i)
      if (mine <= 0) break
      if (mine < 1 || !this.crumbled.has(i)) {
        if (!this.crumbled.has(i) && this.sizes[i] > 0.2) gone(bones[i].getWorldPosition(new Vector3()), this.sizes[i])
        this.crumbled.add(i)
      }
      bones[i].scale.setScalar(Math.max(0.0001, 1 - mine * 2))
    }
  }
  private readonly crumbled = new Set<number>()

  override dispose() {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.mesh.skeleton.dispose()
  }
}

const KEEP = ['position', 'normal', 'uv', 'shade', 'tint', 'slot'] as const

function join(chunks: { geometry: THREE.BufferGeometry; bone: number }[]): THREE.BufferGeometry {
  const total = chunks.reduce((n, c) => n + c.geometry.getAttribute('position').count, 0)
  const indices = chunks.reduce((n, c) => n + (c.geometry.index?.count ?? 0), 0)
  const out = new THREE.BufferGeometry()
  for (const name of KEEP) {
    const first = chunks[0].geometry.getAttribute(name) as THREE.BufferAttribute
    const array = new (first.array.constructor as Float32ArrayConstructor)(total * first.itemSize)
    let at = 0
    for (const { geometry } of chunks) {
      const a = geometry.getAttribute(name) as THREE.BufferAttribute
      array.set(a.array as Float32Array, at)
      at += a.array.length
    }
    out.setAttribute(name, new THREE.BufferAttribute(array, first.itemSize, first.normalized))
  }
  const index = new Uint32Array(indices)
  const skin = new Uint16Array(total * 4)
  const weight = new Float32Array(total * 4)
  let v = 0
  let i = 0
  for (const { geometry, bone } of chunks) {
    const n = geometry.getAttribute('position').count
    const from = (geometry.index as THREE.BufferAttribute).array
    for (let k = 0; k < from.length; k++) index[i++] = from[k] + v
    for (let k = v; k < v + n; k++) {
      skin[k * 4] = bone
      weight[k * 4] = 1
    }
    v += n
  }
  out.setIndex(new THREE.BufferAttribute(index, 1))
  out.setAttribute('skinIndex', new THREE.BufferAttribute(skin, 4))
  out.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4))
  return out
}
