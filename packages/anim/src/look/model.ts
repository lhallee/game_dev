import * as THREE from 'three/webgpu'
import type { FaceData } from '../model/face.ts'
import { applyExpression, type Expression, neutral } from '../model/face.ts'
import type { MeshBuilder } from '../model/mesh.ts'
import type { Rig } from '../rig/skeleton.ts'

/**
 * Feeds our own bone matrices to three's skinning. The rig writes them in
 * character space, so no `Bone` objects exist and nothing walks a scene graph.
 */
export class RigSkeleton extends THREE.Skeleton {
  private readonly next: Float32Array
  constructor(matrices: Float32Array) {
    super(new Array(matrices.length / 16).fill(null) as unknown as THREE.Bone[], [])
    this.next = matrices
    ;(this.boneMatrices as Float32Array).set(matrices)
    this.computeBoneTexture()
  }
  override update() {
    // Copy as late as possible: motion blur reads last frame's matrices from the old array first.
    ;(this.boneMatrices as Float32Array).set(this.next)
    if (this.boneTexture) this.boneTexture.needsUpdate = true
  }
}

const float = (a: number[], size: number) => new THREE.BufferAttribute(new Float32Array(a), size)

/** Turn built shapes into something the GPU can draw. */
export function toGeometry(b: MeshBuilder, face?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', float(b.position, 3))
  g.setAttribute('normal', float(b.normal, 3))
  g.setAttribute('tint', float(b.tint, 3))
  g.setAttribute('extra', float(b.extra, 2))
  if (face) g.setAttribute('face', float(face, 3))
  else {
    g.setAttribute('uv', float(b.uv, 2))
    g.setAttribute('surf', float(b.surf, 4))
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(b.skinIndex), 4))
  g.setAttribute('skinWeight', float(b.skinWeight, 4))
  g.setIndex(new THREE.BufferAttribute(b.count > 65535 ? new Uint32Array(b.index) : new Uint16Array(b.index), 1))
  return g
}

/** One skinned mesh that follows a rig. */
export function skinnedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  skeleton: THREE.Skeleton,
  height: number,
): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.name = 'body'
  mesh.bindMode = THREE.DetachedBindMode
  mesh.bind(skeleton, new THREE.Matrix4())
  mesh.castShadow = true
  mesh.receiveShadow = true
  // Generous enough for any pose, a drawn cloak, and a leap.
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height * 0.5, 0), height * 1.05)
  return mesh
}

/** Copies of the fixed parts are shared; each face moves on its own. */
export function ownFace(shared: FaceData): FaceData {
  return { ...shared, look: shared.look.clone(), mood: shared.mood.clone(), talk: shared.talk.clone(), tone: shared.tone.clone() }
}

export { applyExpression, type Expression, neutral, type Rig }
