import { noiseAt } from '@gf/render'
import {
  cameraPosition,
  dot,
  type N,
  normalize,
  normalWorld,
  positionGeometry,
  positionWorld,
  pow,
  smoothstep,
  userData,
  vec3,
} from '@gf/render/tsl'
import { Matrix4, type Object3D, Vector3, Vector4 } from 'three'
import * as THREE from 'three/webgpu'
import { even, fxMaterial, type Shade } from './nodes.ts'
import type { PaletteTable } from './palette.ts'
import { type Track, at as valueAt } from './track.ts'

const LIMIT = 48

type Materials = THREE.Material | THREE.Material[]
const listed = (m: Materials) => (Array.isArray(m) ? m : [m])

export interface GhostOptions {
  seconds?: number
  palette?: string
  glow?: number
  seed?: number
}

interface Ghost {
  mesh: THREE.Mesh
  /** Pose when it was taken, in world coordinates. */
  matrix: Matrix4
  look: Vector4
  age: number
  seconds: number
  glow: number
}

/** Frozen copies of a character or prop, made of light. They fade on their own. */
export class Ghosts {
  readonly material: THREE.NodeMaterial
  private readonly scene: THREE.Scene
  private readonly palettes: PaletteTable
  private readonly live: Ghost[] = []
  private readonly spare: Ghost[] = []

  constructor(scene: THREE.Scene, shade: Shade, palettes: PaletteTable) {
    this.scene = scene
    this.palettes = palettes
    const look = userData('ghost', 'vec4') as N
    const view = normalize(cameraPosition.sub(positionWorld))
    const rim = pow(dot(normalWorld, view).abs().oneMinus().max(0), 1.5)
    const n = even(noiseAt(positionGeometry.xy.mul(0.55).add(positionGeometry.z.mul(0.3)).add(look.w)).x)
    const gone = look.z
    const keep = smoothstep(gone.mul(1.12).sub(0.12), gone.mul(1.12), n)
    const value = rim.mul(0.9).add(0.1).mul(keep)
    this.material = fxMaterial(shade, {
      name: 'ghost',
      position: null,
      color: shade.glow(look.x, value.mul(0.92).oneMinus().clamp(0.05, 0.85)).mul(value).mul(look.y),
      alpha: value.mul(0.5).mul(gone.oneMinus()).mul(look.y.clamp(0, 1)),
      side: THREE.FrontSide,
      air: false,
    })
  }

  get count() {
    return this.live.length
  }

  /** Copy every visible, solid mesh under `source` as it is right now. */
  leave(source: Object3D, o: GhostOptions, origin: Vector3) {
    source.updateWorldMatrix(true, true)
    source.traverseVisible((x) => {
      const m = x as THREE.SkinnedMesh
      if (!m.isMesh || !m.geometry || listed(m.material).every((x) => x.transparent)) return
      if (this.live.length >= LIMIT) this.retire(0)
      const g = this.take(m)
      g.matrix.copy(m.matrixWorld)
      g.matrix.elements[12] += origin.x
      g.matrix.elements[13] += origin.y
      g.matrix.elements[14] += origin.z
      g.look.set(this.palettes.row(o.palette ?? 'arcane'), 0, 0, o.seed ?? 0)
      g.age = 0
      g.seconds = o.seconds ?? 0.4
      g.glow = o.glow ?? 1
      this.live.push(g)
    })
  }

  update(dt: number, origin: Vector3) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const g = this.live[i]
      g.age += dt
      const t = g.age / g.seconds
      if (t >= 1) {
        this.retire(i)
        continue
      }
      // Bright for an instant, then eaten away.
      g.look.y = g.glow * (1 - t) ** 0.6
      g.look.z = t * t
      const e = g.mesh.matrix.copy(g.matrix).elements
      e[12] -= origin.x
      e[13] -= origin.y
      e[14] -= origin.z
      g.mesh.matrixWorldNeedsUpdate = true
    }
  }

  private retire(i: number) {
    const [g] = this.live.splice(i, 1)
    g.mesh.visible = false
    if (this.spare.length < LIMIT) this.spare.push(g)
    else this.drop(g)
  }

  private take(m: THREE.SkinnedMesh): Ghost {
    const i = this.spare.findIndex((g) => g.mesh.geometry === m.geometry)
    const g = i >= 0 ? this.spare.splice(i, 1)[0] : this.make(m)
    if (m.isSkinnedMesh) {
      const copy = g.mesh as THREE.SkinnedMesh
      // Bone matrices are in world space when bound this way, so undo the mesh's own placement.
      copy.bindMatrix.copy(m.bindMatrix)
      copy.bindMatrixInverse.copy(m.matrixWorld).invert()
      m.skeleton.update()
      // Once a character has been drawn, its matrices are padded to fill a texture, and the copy's may not be yet.
      const pose = (m.skeleton.boneMatrices as Float32Array).subarray(0, m.skeleton.bones.length * 16)
      ;(copy.skeleton.boneMatrices as Float32Array).set(pose)
      if (copy.skeleton.boneTexture) copy.skeleton.boneTexture.needsUpdate = true
    }
    g.mesh.visible = true
    return g
  }

  private make(m: THREE.SkinnedMesh): Ghost {
    let mesh: THREE.Mesh
    if (m.isSkinnedMesh) {
      // Bone matrices of its own, which nothing animates.
      const skeleton = new THREE.Skeleton(m.skeleton.bones.slice(), m.skeleton.boneInverses)
      skeleton.update = () => {}
      const s = new THREE.SkinnedMesh(m.geometry, this.material)
      s.bindMode = THREE.DetachedBindMode
      s.bind(skeleton, m.bindMatrix)
      mesh = s
    } else mesh = new THREE.Mesh(m.geometry, this.material)
    mesh.name = 'vfx:ghost'
    mesh.matrixAutoUpdate = false
    mesh.frustumCulled = false
    mesh.renderOrder = 38
    const look = new Vector4()
    mesh.userData.ghost = look
    this.scene.add(mesh)
    return { mesh, matrix: new Matrix4(), look, age: 0, seconds: 1, glow: 1 }
  }

  private drop(g: Ghost) {
    g.mesh.removeFromParent()
  }

  dispose() {
    for (const g of [...this.live, ...this.spare]) this.drop(g)
    this.live.length = this.spare.length = 0
    this.material.dispose()
  }
}

export interface DissolveOptions {
  seconds?: number
  /** 0 is whole and 1 is gone. The default burns away; `[[0, 1], [1, 0]]` brings it into being. */
  amount?: Track
  palette?: string
  /** Size of the holes, in meters. */
  grain?: number
  seed?: number
  /** Runs when it finishes. A mesh that ends up gone is hidden. */
  done?: () => void
}

interface Dissolving {
  meshes: { mesh: THREE.Mesh; was: Materials; look: Vector4 }[]
  o: DissolveOptions
  age: number
}

/**
 * Burns meshes away, or brings them into being, with a glowing edge. Works on
 * any mesh by swapping in a copy of its material that cuts holes in itself.
 */
export class Dissolver {
  private readonly shade: Shade
  private readonly palettes: PaletteTable
  private readonly variants = new WeakMap<THREE.Material, THREE.Material>()
  private readonly live: Dissolving[] = []
  /** Meshes hidden here because they burned away, as opposed to those a game keeps hidden. */
  private readonly gone = new WeakSet<THREE.Mesh>()

  constructor(shade: Shade, palettes: PaletteTable) {
    this.shade = shade
    this.palettes = palettes
  }

  run(source: Object3D, o: DissolveOptions) {
    const d: Dissolving = { meshes: [], o, age: 0 }
    source.traverse((x) => {
      const mesh = x as THREE.Mesh
      if (!mesh.isMesh || listed(mesh.material)[0].name.startsWith('vfx:') || !(mesh.visible || this.gone.has(mesh))) return
      // Starting again replaces whatever was still running on this mesh.
      for (const other of this.live) {
        const i = other.meshes.findIndex((m) => m.mesh === mesh)
        if (i >= 0) mesh.material = other.meshes.splice(i, 1)[0].was
      }
      const was: Materials = mesh.material
      const s = mesh.getWorldScale(new Vector3())
      const look = new Vector4(0, this.palettes.row(o.palette ?? 'fire'), ((s.x + s.y + s.z) / 3) * (0.16 / (o.grain ?? 0.35)), o.seed ?? 0)
      mesh.userData.dissolve = look
      mesh.material = Array.isArray(was) ? was.map((m) => this.variant(m)) : this.variant(was)
      mesh.visible = true
      this.gone.delete(mesh)
      d.meshes.push({ mesh, was, look })
    })
    this.live.push(d)
    this.set(d)
  }

  update(dt: number) {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const d = this.live[i]
      d.age += dt
      const left = this.set(d)
      if (d.age < (d.o.seconds ?? 1)) continue
      for (const { mesh, was } of d.meshes) {
        mesh.material = was
        if (left <= 0.98) continue
        mesh.visible = false
        this.gone.add(mesh)
      }
      this.live.splice(i, 1)
      d.o.done?.()
    }
  }

  private set(d: Dissolving): number {
    const amount = valueAt(
      d.o.amount ?? [
        [0, 0],
        [1, 1, 'sineIn'],
      ],
      Math.min(1, d.age / (d.o.seconds ?? 1)),
    )
    for (const m of d.meshes) m.look.x = amount
    return amount
  }

  /** A copy of a material that dissolves by `mesh.userData.dissolve`: amount, palette row, noise scale, seed. */
  private variant(source: THREE.Material): THREE.Material {
    const known = this.variants.get(source)
    if (known) return known
    const m = source.clone() as THREE.MeshStandardNodeMaterial
    const d = userData('dissolve', 'vec4') as N
    const q = positionGeometry.mul(d.z)
    const n = even(
      noiseAt(q.xy.add(d.w))
        .x.mul(0.6)
        .add(noiseAt(q.zy.mul(1.7).add(d.w)).y.mul(0.4)),
    )
    const past = n.sub(d.x.mul(1.12).sub(0.1))
    const keep = past.greaterThan(0)
    const own = source as THREE.MeshStandardNodeMaterial
    m.maskNode = own.maskNode ? (own.maskNode as N).and(keep) : keep
    const edge = smoothstep(0.13, 0, past).mul(smoothstep(0, 0.03, d.x))
    const burn = this.shade.glow(d.y, smoothstep(0, 0.13, past).mul(0.7)).mul(edge)
    // An emissive node replaces the plain color, so carry that over.
    const base: N =
      own.emissiveNode ?? (own.emissive ? vec3(own.emissive.r, own.emissive.g, own.emissive.b).mul(own.emissiveIntensity ?? 1) : vec3(0))
    m.emissiveNode = base.add(burn)
    this.variants.set(source, m)
    return m
  }

  /** Put every mesh back as it was. */
  clear() {
    for (const d of this.live) for (const { mesh, was } of d.meshes) mesh.material = was
    this.live.length = 0
  }
}
