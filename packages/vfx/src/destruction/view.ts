import { type Entity, type Game, type GameModule, Order } from '@gf/core'
import { Breakable, blueprint, type DestructionService, type Structure, type StructurePlan } from '@gf/physics'
import { type RenderService, View } from '@gf/render'
import { Matrix4, Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { ChunkPool } from './chunks.ts'
import { assignPieces, Block, type Channel, channelsOf, modelChannels, PartedMesh } from './cut.ts'
import { buildPlanGeometry, type DressOptions, plainMaterial, Wardrobe } from './dress.ts'
import { Dust } from './dust.ts'
import { Lines } from './lines.ts'
import { breakableMaterial, FIRST } from './material.ts'
import { PoseTable } from './poses.ts'
import { Shards, type ShardsOptions } from './shards.ts'
import { Skin, type Source, type Workshop } from './skin.ts'

declare module '@gf/core' {
  interface ServiceMap {
    destructionView: DestructionView
  }
}

const SLOTS: Record<string, number> = { low: 3000, medium: 6000, high: 12000, ultra: 20000 }
/** Frames for which everything is drawn once, so that no shader has to be made when something breaks. */
const WARM = 3

export interface DestructionViewOptions {
  /** Make a mesh for structures that come without one. Default true. */
  build?: boolean
  /** Dust, splinters, flames, and sounds. Default true. */
  dust?: boolean
}

/**
 * Draws breakable things. An intact building is an ordinary mesh. Once it's
 * damaged, its pieces move inside that same mesh, and whatever breaks further
 * joins a few shared meshes that hold every chunk in the world.
 *
 * Structures are picked up from `structure:add`: the entity's `View` is used if
 * it has one, and otherwise a mesh is made from the plan.
 */
export class DestructionView implements Workshop {
  readonly game: Game
  readonly render: RenderService
  readonly destruction: DestructionService
  readonly poses: PoseTable
  readonly wardrobe: Wardrobe
  readonly anchor = new Vector3()
  readonly pool: ChunkPool
  readonly block = new Block(modelChannels)
  readonly skins = new Map<Structure, Skin>()
  private readonly held = new Set<Shards>()
  readonly dust: Dust | null
  budget = 0
  /** Milliseconds a frame may spend cutting meshes. Whatever is left waits, still whole, for the next frame. */
  readonly patience: number
  /** The material that draws generated models, able to come apart. */
  readonly material: THREE.NodeMaterial
  private readonly base: THREE.NodeMaterial
  private readonly options: DestructionViewOptions
  private readonly fresh = new Set<Structure>()
  private readonly materials = new WeakMap<THREE.Material, THREE.NodeMaterial>()
  private readonly geometries = new WeakMap<StructurePlan, THREE.BufferGeometry>()
  private readonly parted = new WeakMap<THREE.BufferGeometry, Map<number, PartedMesh>>()
  private readonly pools = new Map<string, { pool: ChunkPool; block: Block }>()
  private warm = WARM
  private readonly warmer: THREE.Mesh
  private time = 0

  constructor(game: Game, render: RenderService, destruction: DestructionService, o: DestructionViewOptions = {}) {
    this.game = game
    this.render = render
    this.destruction = destruction
    this.options = o
    const surfaces = game.maybe('surfaces')
    this.poses = new PoseTable(SLOTS[render.quality.name] ?? SLOTS.high)
    this.patience = render.quality.name === 'low' ? 1.6 : 3
    this.wardrobe = new Wardrobe(surfaces)
    this.base = surfaces ? surfaces.modelMaterial : plainMaterial()
    this.material = this.breakable(this.base)
    this.pool = this.makePool(modelChannels, this.material)
    // Models have a corner list and one more attribute than chunks do, which makes them a different shader.
    this.warmer = new THREE.Mesh(this.geometryFor(speck), this.material)
    this.warmer.userData[FIRST] = -1
    this.warmer.position.y = -9000
    this.warmer.frustumCulled = false
    this.warmer.castShadow = this.warmer.receiveShadow = true
    render.add(this.warmer)
    this.dust = o.dust === false ? null : new Dust(game, destruction)
  }

  // --- setting up ---

  /** A version of a material that can come apart. The same one every time. */
  breakable(base: THREE.Material): THREE.NodeMaterial {
    let m = this.materials.get(base)
    if (!m) {
      if (!(base as THREE.NodeMaterial).isNodeMaterial)
        throw new Error(`Breakable things need a node material, such as SurfaceMaterial. "${base.name || base.type}" isn't one.`)
      m = breakableMaterial(base as THREE.NodeMaterial, this.poses)
      this.materials.set(base, m)
      this.materials.set(m, m)
    }
    return m
  }

  /** The mesh of a plan that comes without one. */
  geometryFor(plan: StructurePlan, o: DressOptions = {}): THREE.BufferGeometry {
    let g = this.geometries.get(plan)
    if (!g) this.geometries.set(plan, (g = buildPlanGeometry(plan, this.wardrobe.surfaces, o)))
    return g
  }

  /**
   * Cut something into cells to move by hand. Add its `object` to the world,
   * and call `release` when you're done with it.
   *
   *   const boulder = view.shards(plan, { count: 24, again: 5, at: [0.5, 1, 0] })
   *   render.add(boulder.object)
   *   boulder.spread(0.8)
   */
  shards(plan: StructurePlan, o: ShardsOptions): Shards {
    const s = new Shards(plan, o, { poses: this.poses, wardrobe: this.wardrobe, material: this.material, surfaces: this.wardrobe.surfaces })
    this.held.add(s)
    return s
  }
  release(s: Shards) {
    if (this.held.delete(s)) s.dispose()
  }

  /**
   * Draw a structure with these meshes. Their vertices need a `piece` number
   * each, as generated models have; without one, triangles go to the nearest
   * piece. The object must already be where the structure is.
   */
  attach(s: Structure, object: THREE.Object3D, owned = false): Skin {
    this.skins.get(s)?.release(this)
    const meshes: THREE.Mesh[] = []
    const sources: Source[] = []
    for (const p of s.plan.pieces) this.wardrobe.ready(p.material)
    const nested: THREE.Object3D[] = [object]
    const visit = (o: THREE.Object3D, to: Matrix4, detail: boolean) => {
      const here = o === object ? to : to.clone().multiply(mat.compose(o.position, o.quaternion, o.scale))
      if (o !== object) nested.push(o)
      const mesh = o as THREE.Mesh
      if (
        mesh.isMesh &&
        !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh &&
        !(mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh
      ) {
        this.adopt(s, mesh, here)
        meshes.push(mesh)
        if (detail) sources.push(...this.sourcesOf(s, mesh))
      }
      const { levels } = o as THREE.LOD
      for (const c of o.children) visit(c, here, detail && (!levels || levels[0]?.object === c))
    }
    visit(object, new Matrix4().makeScale(object.scale.x, object.scale.y, object.scale.z), true)
    // Every vertex is now where the structure has it, so nothing in between may move it again.
    for (const o of nested) {
      if (o !== object) {
        o.position.set(0, 0, 0)
        o.quaternion.identity()
      }
      o.scale.set(1, 1, 1)
      o.updateMatrix()
    }
    const skin = new Skin(s, meshes, sources, owned)
    this.skins.set(s, skin)
    this.fresh.delete(s)
    return skin
  }

  /** Get a mesh ready: vertices where the structure has them, a piece number each, and a material that can use it. */
  private adopt(s: Structure, mesh: THREE.Mesh, to: Matrix4) {
    let g = mesh.geometry
    if (!to.equals(IDENTITY)) g = g.clone().applyMatrix4(to)
    if (!g.getAttribute('piece')) {
      const { homes, sizes } = blueprint(s.plan)
      if (g === mesh.geometry) g = g.clone()
      g = assignPieces(g, homes, (i, p) => p.distanceTo(homes[i]) - sizes[i].radius)
    }
    mesh.geometry = g
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.breakable(m)) : this.breakable(mesh.material)
  }

  private sourcesOf(s: Structure, mesh: THREE.Mesh): Source[] {
    const g = mesh.geometry
    const parts = s.plan.pieces.length
    let made = this.parted.get(g)
    if (!made) this.parted.set(g, (made = new Map()))
    const get = (key: number, from?: number, count?: number) => {
      let p = made.get(key)
      if (!p) made.set(key, (p = new PartedMesh(g, parts, from, count)))
      return p
    }
    if (!Array.isArray(mesh.material)) return [{ mesh: get(-1), ...this.poolFor(g, mesh.material as THREE.NodeMaterial) }]
    const { material } = mesh
    return g.groups.map((p, i) => ({
      mesh: get(i, p.start, p.count),
      ...this.poolFor(g, material[p.materialIndex ?? 0] as THREE.NodeMaterial),
    }))
  }

  /** Where chunks with this material go. */
  private poolFor(g: THREE.BufferGeometry, material: THREE.NodeMaterial): { pool: ChunkPool; block: Block } {
    if (material === this.material && modelChannels.every((c) => c.name === 'piece' || g.getAttribute(c.name)))
      return { pool: this.pool, block: this.block }
    const channels = channelsOf(g)
    const key = `${material.uuid}|${channels.map((c) => `${c.name}${c.size}`).join()}`
    let p = this.pools.get(key)
    if (!p) {
      p = { pool: this.makePool(channels, material), block: new Block(channels) }
      this.pools.set(key, p)
      this.warm = WARM
    }
    return p
  }

  private makePool(channels: Channel[], material: THREE.Material): ChunkPool {
    return new ChunkPool(channels, material, this.anchor, (m) => this.render.add(m))
  }

  /** @internal */
  added(s: Structure, entity: Entity | null) {
    const object = entity === null ? null : (this.game.world.get(entity, View)?.object ?? null)
    if (!object) {
      // Its look may still be on the way.
      this.fresh.add(s)
      return
    }
    if (s.entity !== null) {
      this.attach(s, object)
      return
    }
    // A barrel that just broke. Its entity is about to go and take its object along, so keep a copy.
    const copy = object.clone(true)
    copy.position.copy(s.position)
    copy.quaternion.copy(s.quaternion)
    this.render.add(copy)
    this.attach(s, copy, true)
  }

  /** @internal */
  removed(s: Structure) {
    this.fresh.delete(s)
    const skin = this.skins.get(s)
    if (!skin) return
    skin.release(this)
    if (skin.owned) for (const m of skin.meshes) root(m, this.render.root).removeFromParent()
    this.skins.delete(s)
  }

  private dressFresh() {
    for (const s of this.fresh) {
      const object = s.entity === null ? null : (this.game.world.get(s.entity, View)?.object ?? null)
      if (object) {
        this.attach(s, object)
        continue
      }
      this.fresh.delete(s)
      if (this.options.build === false) continue
      const mesh = new THREE.Mesh(this.geometryFor(s.plan), this.base)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.position.copy(s.position)
      mesh.quaternion.copy(s.quaternion)
      this.render.add(mesh)
      this.attach(s, mesh, true)
    }
  }

  // --- each frame ---

  /** @internal */
  update(dt: number) {
    this.time = (this.time + dt) % 600
    if (this.fresh.size) this.dressFresh()
    this.budget = this.patience
    this.poses.begin()
    const { alpha } = this.game.time
    for (const skin of this.skins.values()) {
      if (skin.structure.active && skin.idle === false) this.approach(skin.structure)
      skin.update(this, dt, alpha, this.time)
    }
    for (const s of this.held) s.write()
    this.poses.end()
    const warming = this.warm > 0
    if (warming && --this.warm === 0) this.warmer.removeFromParent()
    this.pool.tidy(warming)
    for (const { pool } of this.pools.values()) pool.tidy(warming)
    this.dust?.update(dt, this.game.time.alpha)
  }

  /** Keep the point that chunks are placed from near the action. */
  private approach(s: Structure) {
    const far = this.anchor.distanceTo(s.position)
    if (far < 1200) return
    const pools = [this.pool, ...[...this.pools.values()].map((p) => p.pool)]
    const busy = pools.some((p) => p.vertices > 0)
    if (busy && far < 6000) return
    this.anchor.copy(s.position)
    for (const p of pools) p.place()
    if (busy) for (const skin of this.skins.values()) skin.moved()
  }

  /** Draw calls and vertices in use, for budgets and debugging. */
  stats() {
    const pools = [this.pool, ...[...this.pools.values()].map((p) => p.pool)]
    return {
      structures: this.skins.size,
      pages: pools.reduce((n, p) => n + p.pages.filter((q) => q.room.used > 0).length, 0),
      vertices: pools.reduce((n, p) => n + p.vertices, 0),
      slots: this.poses.slots.used,
    }
  }

  dispose() {
    for (const s of [...this.skins.keys()]) this.removed(s)
    for (const s of [...this.held]) this.release(s)
    this.dust?.clear()
    this.pool.dispose()
    for (const { pool } of this.pools.values()) pool.dispose()
    this.warmer.removeFromParent()
  }
}

const IDENTITY = new Matrix4()
const mat = new Matrix4()

/** The outermost object above a mesh that isn't the world itself. */
function root(o: THREE.Object3D, world: THREE.Object3D): THREE.Object3D {
  let r = o
  while (r.parent && r.parent !== world) r = r.parent
  return r
}

const speck: StructurePlan = {
  pieces: [
    {
      shape: { kind: 'box', half: [0.1, 0.1, 0.1] },
      position: [0, 0, 0],
      quaternion: new Quaternion().toArray() as [number, number, number, number],
      volume: 0.008,
      material: 'stone',
    },
  ],
  bonds: [],
}

/** Draws what `destructionModule` breaks, and ropes and chains. Install after the render, physics, destruction, and mechanics modules, and after procgen and vfx if you use them. */
export function destructionViewModule(o: DestructionViewOptions = {}): GameModule {
  let view: DestructionView
  return {
    name: 'destructionView',
    needs: ['render', 'physics', 'destruction'],
    init(game) {
      const destruction = game.service('destruction')
      view = new DestructionView(game, game.service('render'), destruction, o)
      game.provide('destructionView', view)
      for (const s of destruction.structures) view.added(s, s.entity)
      game.events.on('structure:add', ({ structure, entity }) => view.added(structure, entity))
      game.events.on('structure:remove', ({ structure }) => view.removed(structure))
      // Props hide their insides until they break. Bake those now.
      game.world.onAdd(Breakable, (_e, b) => {
        if (b.plan) for (const p of b.plan.pieces) view.wardrobe.ready(p.material)
        else view.wardrobe.ready(b.material)
      })
      game.system('update', Order.update.vfx - 20, 'destruction:view', (dt) => view.update(dt))
      const mechanics = game.maybe('mechanics')
      if (!mechanics) return
      const { render } = view
      mechanics.weather = render.environment.wind
      const lines = new Lines(render, mechanics)
      game.events.on('rope:add', ({ rope }) => lines.add(rope))
      game.events.on('rope:remove', ({ rope }) => lines.remove(rope))
      game.system('update', Order.update.vfx - 19, 'ropes:view', () => lines.update(game.time.alpha))
    },
    dispose: () => view?.dispose(),
  }
}
