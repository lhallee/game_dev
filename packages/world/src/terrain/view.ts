import type { Game } from '@gf/core'
import { noiseAtCpu, type RenderService, type SurfaceMapStack } from '@gf/render'
import * as THREE from 'three/webgpu'
import { GROUND_KINDS } from '../source.ts'
import { WaterView, type WaterViewOptions } from '../water/view.ts'
import type { Water } from '../water/water.ts'
import { TileAtlas } from './atlas.ts'
import { FarLight } from './far-light-map.ts'
import { gridGeometry } from './grid.ts'
import { type GroundStack, groundStack } from './ground-stack.ts'
import { type LandUniforms, landMaterial, landShadowMaterial, landUniforms, setLandColors } from './material.ts'
import { type GroundPalette, palettes, type Season } from './palette.ts'
import { landPool } from './pool.ts'
import { Prints } from './prints.ts'
import type { LandNode } from './quadtree.ts'
import type { LandStore } from './store.ts'
import { FADE, TileMesh } from './tile-mesh.ts'

export interface LandViewOptions {
  /** Meters to draw. Mountains stay visible this far away. Default 90 km. */
  viewDistance?: number
  /** Sharpness of distant ground, relative to what the quality level picks. */
  detail?: number
  palette?: Season | GroundPalette
  /** Textures for the ground, one layer per entry of `GROUND_KINDS`. Baked by default. */
  textures?: SurfaceMapStack
  /** Look of the water. */
  water?: WaterViewOptions
}

/** Tiles copied to the GPU per frame while playing, and while a loading screen is up. */
const UPLOADS = 6
/** Meters of water that hide everything below. */
const MURK = 70

/** Draws the land. One call for everything in view, and one for whatever casts shadows nearby. */
export class LandView {
  static async create(game: Game, store: LandStore, water: Water, o: LandViewOptions): Promise<LandView> {
    const { renderer } = game.service('render')
    const [stack, pattern] = await Promise.all([o.textures ? groundStack(renderer, o.textures) : bakeTextures(game), landPool().water()])
    return new LandView(game, store, water, stack, pattern.bytes, o)
  }

  readonly atlas: TileAtlas
  readonly uniforms: LandUniforms
  /** Tiles in the current picture, nearest first. */
  readonly drawn: LandNode[] = []
  progress = 0
  readonly light: FarLight
  readonly water: WaterView
  /** Footprints near the camera. */
  readonly prints: Prints
  private readonly stack: GroundStack
  private readonly render: RenderService
  private readonly store: LandStore
  private readonly game: Game
  private readonly far: number
  private readonly ground: TileMesh
  private readonly caster: TileMesh
  private readonly chosen: LandNode[] = []
  private readonly pending = new Set<LandNode>()
  private readonly frustum = new THREE.Frustum()
  private readonly matrix = new THREE.Matrix4()
  private readonly box = new THREE.Box3()
  private readonly sharpness: number
  private uploads = UPLOADS
  private missing = 0
  /** How many of the ground's tiles the main camera sees. The rest are only for mirrors. */
  private front = 0
  private wanted = 0

  constructor(game: Game, store: LandStore, water: Water, stack: GroundStack, pattern: Uint8Array<ArrayBuffer>, o: LandViewOptions) {
    this.game = game
    this.store = store
    this.stack = stack
    this.render = game.service('render')
    this.far = o.viewDistance ?? 90_000
    this.sharpness = o.detail ?? 1
    const slots = this.render.quality.name === 'low' || this.render.quality.name === 'medium' ? 500 : 720
    this.atlas = new TileAtlas(this.render.renderer, slots)
    store.capacity = this.atlas.slots - 40
    this.uniforms = landUniforms()
    this.setPalette(o.palette ?? 'summer')
    store.onReady = (n) => this.pending.add(n)
    store.onChange = (n) => this.pending.add(n)
    store.onDrop = (n) => {
      this.pending.delete(n)
      this.atlas.release(n)
      this.water.release(n)
    }
    this.light = new FarLight(this.render)
    this.prints = new Prints(game, store)
    const grid = gridGeometry()
    this.ground = new TileMesh(
      grid,
      landMaterial(this.render, this.atlas, this.uniforms, { stack, light: this.light, prints: this.prints }),
      420,
    )
    this.ground.mesh.receiveShadow = true
    this.caster = new TileMesh(grid, landShadowMaterial(this.render, this.atlas, this.uniforms), 120)
    this.caster.mesh.castShadow = true
    // Shadow cameras are the orthographic ones. Everyone else skips the call.
    this.caster.mesh.onBeforeRender = (_r, _s, camera) => {
      this.caster.geometry.instanceCount = (camera as THREE.OrthographicCamera).isOrthographicCamera ? this.caster.count : 0
    }
    // Mirrors look up from under the water, so they see peaks that are above the top of the screen.
    this.ground.mesh.onBeforeRender = (_r, _s, camera) => {
      this.ground.geometry.instanceCount = camera === this.render.camera ? this.front : this.ground.count
    }
    this.render.scene.add(this.ground.mesh, this.caster.mesh)

    water._senses = {
      exposure: (x, z) => this.light.exposureAt(x, z),
      frost: (x, z) => this.render.ground.read(x, z)?.frost ?? 0,
      noise: noiseAtCpu,
    }
    this.water = new WaterView(game, water, this.atlas, this.uniforms, this.light, grid, pattern, o.water ?? {})
  }

  /** Every tile that makes up the land around the camera right now, in view or not. */
  get tiles(): readonly LandNode[] {
    return this.chosen
  }

  setPalette(p: Season | GroundPalette) {
    setLandColors(this.uniforms, typeof p === 'string' ? palettes[p] : p)
  }

  /** Pick tiles for the current camera and hand them to the GPU. */
  update(dt: number) {
    this.choose()
    this.upload()
    this.draw(dt)
    this.prints.update(dt)
    this.water.update(dt, this.drawn)
    this.light.update(dt, this.chosen, this.store.loaded)
  }

  /** Load and upload everything the camera can see, without waiting for frames. */
  async settled(): Promise<void> {
    const { store } = this
    // The camera may have been placed since the last frame.
    this.render._prepare(0)
    this.uploads = 64
    const start = performance.now()
    for (;;) {
      this.choose()
      this.upload()
      store.update()
      if (this.missing === 0) break
      if (performance.now() - start > 60_000) {
        console.warn(`Land: still waiting for ${this.missing} of ${this.wanted} tiles after a minute. Showing what there is.`)
        break
      }
      await new Promise((r) => setTimeout(r, 4))
    }
    this.uploads = UPLOADS
    for (const n of this.chosen) n.shown = FADE
    await this.light.settled(this.chosen, store.loaded)
  }

  private choose() {
    const { view, camera, quality } = this.render
    const p = view.position
    const o = this.game.origin
    // Aim for triangles of about eight pixels, whatever the window size and zoom.
    const pixels = Math.min(1440, this.render.canvas.clientHeight || 1080) * quality.renderScale
    const zoom = 1 / Math.tan((view.fov * Math.PI) / 360)
    const target = quality.name === 'low' ? 14 : quality.name === 'medium' ? 10 : 7.5
    const detail = Math.min(6, Math.max(3.05, ((pixels / 2) * zoom * this.sharpness) / (32 * target)))
    this.uniforms.detail.value = detail
    this.uniforms.crisp.value = (pixels * zoom) / 58

    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
      camera.reversedDepth,
    )
    this.missing = 0
    this.wanted = 0
    const { store } = this
    store.tree.select(
      {
        x: p.x,
        y: p.y,
        z: p.z,
        detail,
        far: this.far,
        ready: (n) => n.slot >= 0,
        want: (n, d) => {
          if (this.sees(n, o)) n.seen = store.frame
          // A tile gives way to its quarters all at once, so the ones just out of sight matter too.
          const matters = !n.parent || n.parent.seen === store.frame || d < 60
          if (matters) {
            this.wanted++
            if (n.slot < 0) this.missing++
          }
          // What covers most of the screen comes first, and what's behind the camera comes last.
          store.want(n, (d / n.size) * (matters ? 1 : 5))
        },
      },
      this.chosen,
    )
    this.progress = this.wanted > 0 ? 1 - this.missing / this.wanted : 0
  }

  /** Is a tile in the picture? With `mirror`, asks about its reflection in water of that height. */
  private sees(n: LandNode, o: THREE.Vector3, mirror?: number): boolean {
    const p = this.render.view.position
    // The planet curves away, so far tiles sit lower than their data says.
    const dx = Math.max(Math.abs(n.x + n.size / 2 - p.x) - n.size / 2, 0)
    const dz = Math.max(Math.abs(n.z + n.size / 2 - p.z) - n.size / 2, 0)
    const near = Math.hypot(dx, dz)
    const distant = near + n.size * 1.42
    const R2 = 2 * 6_371_000 * 1.17
    // Below the horizon of an observer at this height, looking over the sea.
    const horizon = Math.sqrt(R2 * Math.max(2, p.y))
    if (near > horizon && n.maxY + 20 < (near - horizon) ** 2 / R2) return false
    this.box.min.set(n.x - o.x, n.minY - distant ** 2 / R2 - o.y - 2, n.z - o.z)
    this.box.max.set(n.x + n.size - o.x, n.maxY - near ** 2 / R2 - o.y + 25, n.z + n.size - o.z)
    if (mirror !== undefined) {
      const [low, high] = [this.box.min.y, this.box.max.y]
      this.box.min.y = 2 * (mirror - o.y) - high
      this.box.max.y = 2 * (mirror - o.y) - low
    }
    return this.frustum.intersectsBox(this.box)
  }

  private upload() {
    if (this.pending.size === 0) return
    let left = this.uploads
    const list = [...this.pending].sort((a, b) => a.priority - b.priority)
    for (const n of list) {
      if (left-- <= 0) break
      if (this.atlas.store(n)) this.pending.delete(n)
    }
  }

  private draw(dt: number) {
    const { drawn, chosen, ground, caster } = this
    const o = this.game.origin
    const p = this.render.view.position
    const shade = this.render.quality.shadows.distance * 1.15
    drawn.length = 0
    caster.begin()
    for (const n of chosen) {
      n.shown = Math.min(FADE, n.shown + dt)
      if (n.distance(p.x, p.y, p.z) < shade) caster.add(n, o)
      if (n.seen === this.store.frame) drawn.push(n)
    }
    // Near to far, so hidden ground is skipped before it's shaded.
    for (const n of drawn) n.priority = n.distance(p.x, p.y, p.z)
    drawn.sort((a, b) => a.priority - b.priority)
    ground.begin()
    for (const n of drawn) {
      const d = n.data
      // Nobody can see the bottom of deep water.
      if (d && d.waterLevel - d.maxHeight > MURK) continue
      ground.add(n, o)
    }
    this.front = ground.count
    const level = this.water.mirrorLevel
    if (level !== null && this.water.mirrors) {
      for (const n of chosen) if (n.seen !== this.store.frame && n.maxY > level && this.sees(n, o, level)) ground.add(n, o)
    }
    ground.end()
    caster.end()
  }

  dispose() {
    this.ground.dispose()
    this.caster.dispose()
    this.water.dispose()
    this.prints.dispose()
    this.light.dispose()
    this.atlas.dispose()
    this.stack.dispose()
  }
}

/** Every ground kind as a layer, and two more for distant ground. */
async function bakeTextures(game: Game): Promise<GroundStack> {
  const [{ SurfaceLibrary }] = await Promise.all([import('@gf/procgen'), import('./far-surfaces.ts')])
  const render = game.service('render')
  const names = [...GROUND_KINDS, 'crag', 'brush']
  const size = render.quality.name === 'low' ? 256 : 512
  // Its own library, so the unpacked textures don't outlive this function. They take a hundred megabytes.
  const surfaces = new SurfaceLibrary(render, { resolution: size })
  await surfaces.load(names)
  const stack = groundStack(render.renderer, surfaces.stack(names, size))
  surfaces.dispose()
  return stack
}
