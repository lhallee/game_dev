import type { Entity, Game } from '@gf/core'
import type { Model, SurfaceLibrary } from '@gf/procgen'
import { type RenderService, View } from '@gf/render'
import * as THREE from 'three/webgpu'

/** Many copies of one model in one part of a town. They change detail together. */
export class Crowd {
  readonly group = new THREE.Group()
  private readonly model: Model
  private readonly surfaces: SurfaceLibrary
  private readonly finest: number
  private readonly levels: (THREE.InstancedMesh | null)[] = []
  private matrices: THREE.Matrix4[] = []
  private shown = -1

  /** `finest` is the closest level it will ever need: 0 for things that have no other version nearby. */
  constructor(surfaces: SurfaceLibrary, model: Model, finest: number) {
    this.surfaces = surfaces
    this.model = model
    this.finest = Math.min(finest, model.lods.length)
    this.group.name = finest ? 'town houses' : 'town walls'
  }

  /** Change who's in it. Matrices are relative to the group. */
  fill(matrices: THREE.Matrix4[]) {
    this.matrices = matrices
    this.clear()
    if (this.shown >= 0) this.show(this.shown)
  }

  /** Switch detail for a distance in meters. */
  look(distance: number) {
    let level = 0
    // The generator's own distances leave room for much larger screens.
    for (const l of this.model.lods) if (distance > l.distance * 0.7) level++
    level = Math.max(this.finest, level)
    if (level !== this.shown) this.show(level)
  }

  private show(level: number) {
    for (const m of this.levels) if (m) m.visible = false
    this.shown = level
    if (!this.matrices.length) return
    let mesh = this.levels[level]
    if (!mesh) {
      const { geometry, surfaces } = level ? this.model.lods[level - 1] : this.model
      mesh = new THREE.InstancedMesh(this.surfaces.prepare(geometry, surfaces), this.surfaces.modelMaterial, this.matrices.length)
      for (const [i, m] of this.matrices.entries()) mesh.setMatrixAt(i, m)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      this.levels[level] = mesh
      this.group.add(mesh)
    }
    mesh.visible = true
  }

  private clear() {
    for (const m of this.levels)
      if (m) {
        m.removeFromParent()
        m.dispose()
      }
    this.levels.length = 0
  }

  dispose() {
    this.clear()
    this.group.removeFromParent()
  }
}

/** The part of a town service that needs a screen. */
export class TownView {
  readonly render: RenderService
  readonly surfaces: SurfaceLibrary

  private readonly game: Game
  private readonly compiled = new Map<string, Promise<void>>()

  constructor(game: Game, render: RenderService, surfaces: SurfaceLibrary) {
    this.game = game
    this.render = render
    this.surfaces = surfaces
  }

  get eye() {
    return this.render.view.position
  }
  /** 0 by day, 1 on a dark night. */
  get dark() {
    return THREE.MathUtils.smoothstep(-this.render.environment.sunDirection.y, -0.1, 0.02)
  }
  /** How far to draw, for weaker hardware. */
  get reach() {
    return { low: 0.6, medium: 0.8, high: 1, ultra: 1.3 }[this.render.quality.name as string] ?? 1
  }

  /** Compile what a model is painted with, which would otherwise hold up the frame it first appears in. */
  async compile(model: Model) {
    const names = new Set([model, ...model.lods].flatMap((l) => l.surfaces))
    const fresh = [...names].filter((n) => !this.compiled.has(n))
    if (fresh.length) {
      const job = this.surfaces.load(fresh)
      for (const n of fresh) this.compiled.set(n, job)
    }
    await Promise.all([...names].map((n) => this.compiled.get(n)))
  }

  /** Give a building a mesh of its own, which can come apart later. */
  attach(e: Entity, model: Model) {
    const object = this.surfaces.mesh(model)
    object.name = 'town house nearby'
    this.game.world.add(e, View({ object }))
  }

  crowd(model: Model, finest: number, x: number, y: number, z: number): Crowd {
    const c = new Crowd(this.surfaces, model, finest)
    c.group.position.set(x, y, z)
    this.render.add(c.group)
    return c
  }

  /** Small things that are only worth drawing from nearby. */
  yard(sets: { model: Model; matrices: THREE.Matrix4[] }[], x: number, y: number, z: number): THREE.Object3D {
    const o = this.surfaces.copies(sets, { distance: 28 })
    o.name = 'town yards'
    o.position.set(x, y, z)
    this.render.add(o)
    return o
  }

  drop(o: THREE.Object3D) {
    o.traverse((m) => (m as THREE.InstancedMesh).isInstancedMesh && (m as THREE.InstancedMesh).dispose())
    o.removeFromParent()
  }
}
