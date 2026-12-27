import { hashInt } from '@gf/core'
import {
  blueprint,
  type Cell,
  type FracturePattern,
  fracture,
  materialStrength,
  measure,
  type StructureMaterial,
  type StructurePlan,
} from '@gf/physics'
import type { SurfaceLibrary } from '@gf/procgen'
import { Quaternion, Vector3, type Vector3Tuple } from 'three'
import * as THREE from 'three/webgpu'
import { Block, capChunk, modelChannels, PartedMesh } from './cut.ts'
import { buildPlanGeometry, type Dress, type Wardrobe } from './dress.ts'
import { FIRST } from './material.ts'
import type { PoseTable } from './poses.ts'

export interface ShardsOptions {
  /** About how many cells each piece of the plan breaks into. */
  count: number
  /** How it breaks. Follows the material if left out. */
  pattern?: FracturePattern
  /** Break the larger cells once more, into about this many each. */
  again?: number
  /** Where the blow lands, in the plan's own space. Cells are finest there. */
  at?: Vector3Tuple
  seed?: number
  /** The mesh to cut up, with a `piece` for each vertex. Made from the plan if left out. */
  geometry?: THREE.BufferGeometry
  /** Change how the materials look, inside and out. */
  dress?: Partial<Record<StructureMaterial, Partial<Dress>>>
}

export interface Shard {
  /** Where its middle was before the break. */
  home: Vector3
  /** The middle of the larger chunk that it broke off from. Its own if it's one of the first. */
  from: Vector3
  volume: number
  radius: number
  material: StructureMaterial
}

/**
 * A solid cut into cells that you move yourself: for cutscenes, exploded views,
 * and spells that hold a boulder open in midair. All of it is one draw call.
 * Things that should fall by themselves need a `Breakable` instead.
 */
export class Shards {
  readonly object: THREE.Mesh
  readonly list: Shard[] = []
  readonly middle = new Vector3()
  private readonly turns: Quaternion[] = []
  private readonly pose: Float32Array
  private readonly first: number
  private readonly poses: PoseTable
  private changed = true
  private fresh = true

  constructor(
    plan: StructurePlan,
    o: ShardsOptions,
    share: { poses: PoseTable; wardrobe: Wardrobe; material: THREE.NodeMaterial; surfaces: SurfaceLibrary | undefined },
  ) {
    const seed = o.seed ?? 1
    const { solids } = blueprint(plan)
    const parted = new PartedMesh(o.geometry ?? buildPlanGeometry(plan, share.surfaces, { dress: o.dress, seed }), plan.pieces.length)
    const block = new Block(modelChannels)
    const tint = [255, 255, 255]
    let total = 0
    plan.pieces.forEach((p, i) => {
      const position = new Vector3().fromArray(p.position)
      const quaternion = new Quaternion().fromArray(p.quaternion)
      const into = (v: Vector3) => v.sub(position).applyQuaternion(quaternion.clone().conjugate())
      const pattern = o.pattern ?? materialStrength[p.material].pattern
      const place = (v: Vector3) => v.applyQuaternion(quaternion).add(position)
      parted.tint(i, tint)
      const add = (c: Cell, from: Vector3 | null) => {
        const m = measure(c.solid)
        const center = new Vector3(m.x, m.y, m.z)
        const k = this.list.length
        const start = block.count
        parted.cut(i, c.solid, center, { position, quaternion }, block)
        const id = hashInt(seed, i, k)
        capChunk(c.solid, center, share.wardrobe.inside(p.material, solids[i], tint, id, o.dress?.[p.material]), id, block)
        ;(block.arrays.get('piece') as Uint32Array).fill(k, start, block.count)
        const home = place(center)
        this.list.push({ home, from: from ?? home, volume: m.volume, radius: m.radius, material: p.material })
        this.turns.push(quaternion)
        this.middle.addScaledVector(home, m.volume)
        total += m.volume
      }
      const hit = o.at ? into(new Vector3().fromArray(o.at)) : undefined
      const cells = fracture(solids[i], { pattern, count: o.count, seed: hashInt(seed, i), at: hit })
      const volumes = cells.map((c) => measure(c.solid).volume)
      const fair = volumes.reduce((a, b) => a + b, 0) / cells.length
      cells.forEach((c, k) => {
        if (!o.again || volumes[k] < fair * 1.15) {
          add(c, null)
          return
        }
        const m = measure(c.solid)
        const from = place(new Vector3(m.x, m.y, m.z))
        for (const s of fracture(c.solid, { pattern, count: o.again, seed: hashInt(seed, i, k) })) add(s, from)
      })
    })
    this.middle.divideScalar(total)
    this.pose = new Float32Array(this.list.length * 8)
    this.poses = share.poses
    this.first = share.poses.take(this.list.length)
    this.object = new THREE.Mesh(block.toGeometry(), share.material)
    this.object.name = 'shards'
    this.object.userData[FIRST] = this.first
    this.object.frustumCulled = false
    this.object.castShadow = this.object.receiveShadow = true
    for (let i = 0; i < this.list.length; i++) this.place(i, V0)
  }

  /** Move a shard this far from where it was cut, and turn it about its own middle. */
  place(i: number, offset: Vector3, turn: Quaternion = NONE, scale = 1) {
    q.copy(turn)
      .multiply(this.turns[i])
      .toArray(this.pose, i * 8 + 4)
    v.copy(this.list[i].home)
      .add(offset)
      .toArray(this.pose, i * 8)
    this.pose[i * 8 + 3] = scale
    this.changed = true
  }

  /** An exploded view. 0 is whole, and 1 moves every shard as far again from the middle as it was. Chunks that broke twice open up last. */
  spread(k: number) {
    this.list.forEach((s, i) => {
      v2.subVectors(s.from, this.middle).multiplyScalar(k)
      this.place(i, v2.addScaledVector(v.subVectors(s.home, s.from), Math.max(0, k - 0.35) * 1.1))
    })
  }

  /** @internal */
  write() {
    if (!this.changed) return
    this.changed = false
    const { pose: p, poses, first } = this
    for (let i = 0; i < this.list.length; i++) {
      const o = i * 8
      poses.move(first + i, p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], p[o + 6], p[o + 7])
      if (this.fresh) poses.settle(first + i)
    }
    this.fresh = false
  }

  /** @internal */
  dispose() {
    this.poses.give(this.first, this.list.length)
    this.object.removeFromParent()
    this.object.geometry.dispose()
  }
}

const V0 = new Vector3()
const NONE = new Quaternion()
const v = new Vector3()
const v2 = new Vector3()
const q = new Quaternion()
