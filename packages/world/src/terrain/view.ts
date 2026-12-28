import type { Game } from '@gf/core'
import { noiseAtCpu, type RenderService, SHADOW_LAYER, type SurfaceMapStack } from '@gf/render'
import type * as THREE from 'three/webgpu'
import { GROUND_KINDS } from '../source.ts'
import { WaterView, type WaterViewOptions } from '../water/view.ts'
import { FROSTY, type Water } from '../water/water.ts'
import { TileAtlas } from './atlas.ts'
import { FarLight } from './far-light-map.ts'
import { gridGeometry } from './grid.ts'
import { type GroundStack, groundStack } from './ground-stack.ts'
import { type LandUniforms, landMaterial, landShadowMaterial, landUniforms, setLandColors } from './material.ts'
import { type GroundPalette, palettes, type Season } from './palette.ts'
import { landPool } from './pool.ts'
import { Prints } from './prints.ts'
import { LATER, type LandNode, NOW, SOON, soonest, type TreeView } from './quadtree.ts'
import { Sight } from './sight.ts'
import type { LandStore } from './store.ts'
import { FADE, type GridArrays, TileMesh } from './tile-mesh.ts'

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

/** Milliseconds per frame for handing tiles to the GPU while playing, and while a loading screen waits for them. */
const UPLOAD = 2
const UPLOAD_LOADING = 8
/** Seconds without a single new tile after which a loading screen stops waiting. */
const PATIENCE = 30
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
  /** What casts shadows, listed for each of the sun's shadow maps. */
  private readonly casters: TileMesh[] = []
  private readonly shadowed: THREE.Material
  private readonly grid: GridArrays
  private readonly chosen: LandNode[] = []
  private readonly pending = new Set<LandNode>()
  private readonly sight = new Sight()
  private readonly sharpness: number
  /** Loading screens that are waiting. */
  private waiting = 0
  /** Tiles a loading screen waits for, how many of them aren't on the GPU yet, and how many more would sharpen the picture. */
  private needed = 0
  private missing = 0
  private blurred = 0
  /** When a tile last arrived, in milliseconds. */
  private news = 0
  /** How many of the ground's tiles the main camera sees. The rest are only for mirrors. */
  private front = 0
  /** Height of water that reflects this frame, or null. */
  private mirror: number | null = null
  /** What the tile tree needs to know. Kept, because it's asked every frame. */
  private readonly look: TreeView = {
    x: 0,
    y: 0,
    z: 0,
    detail: 4,
    far: 0,
    sees: (n) => {
      n.front = this.sight.sees(n)
      return n.front || (this.mirror !== null && n.maxY > this.mirror && this.sight.sees(n, true))
    },
    ready: (n) => n.slot >= 0,
    want: (n, need) => {
      if (need === NOW) this.needed++
      if (n.slot < 0) {
        if (need === NOW) this.missing++
        else if (need === SOON) this.blurred++
      }
      this.store.want(n, need < LATER)
    },
  }

  constructor(game: Game, store: LandStore, water: Water, stack: GroundStack, pattern: Uint8Array<ArrayBuffer>, o: LandViewOptions) {
    this.game = game
    this.store = store
    this.stack = stack
    this.render = game.service('render')
    this.far = o.viewDistance ?? 90_000
    this.sharpness = o.detail ?? 1
    // What's in view takes about 400. The more there is beyond that, the less a turn of the camera has to load.
    const { name } = this.render.quality
    this.atlas = new TileAtlas(this.render.renderer, name === 'low' ? 500 : name === 'medium' ? 600 : 720)
    store.capacity = this.atlas.slots - 40
    this.uniforms = landUniforms()
    this.setPalette(o.palette ?? 'summer')
    store.onReady = (n) => {
      this.pending.add(n)
      this.news = performance.now()
    }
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
      this.atlas.slots,
    )
    this.ground.mesh.receiveShadow = true
    this.grid = grid
    this.shadowed = landShadowMaterial(this.render, this.atlas, this.uniforms)
    // Mirrors look up from under the water, so they see peaks that are above the top of the screen.
    this.ground.mesh.onBeforeRender = (_r, _s, camera) => {
      this.ground.geometry.instanceCount = camera === this.render.camera ? this.front : this.ground.count
    }
    this.render.scene.add(this.ground.mesh)

    water._senses = {
      exposure: (x, z) => this.light.exposureAt(x, z),
      frost: (x, z) => this.render.ground.read(x, z)?.frost ?? 0,
      frosty: (minX, minZ, maxX, maxZ) => this.render.ground.any('frost', minX, minZ, maxX, maxZ, FROSTY),
      noise: noiseAtCpu,
    }
    this.water = new WaterView(game, water, this.atlas, this.uniforms, this.light, grid, pattern, o.water ?? {}, (x, z) =>
      store.heightAt(x, z),
    )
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

  /**
   * Resolves when the view is complete: full detail close to the camera, and
   * nothing in the picture more than one level short. The rest fades in soon
   * after. With `everything`, waits for that as well.
   */
  async settled(everything = false): Promise<void> {
    const { store } = this
    // The camera may have been placed since the last frame.
    this.render._prepare(0)
    this.news = performance.now()
    this.waiting++
    for (let round = 0; ; round++) {
      this.choose()
      this.upload()
      store.update()
      const left = this.missing + (everything ? this.blurred : 0)
      // The first round finds the water, and the second knows what it reflects.
      if (left === 0 && round > 0) break
      if (performance.now() - this.news > PATIENCE * 1000) {
        console.warn(
          `Land: no new tiles for ${PATIENCE} seconds, and ${left} are still missing. Check the network, or give the source a map pack. Showing what there is.`,
        )
        break
      }
      await new Promise((r) => setTimeout(r, 4))
    }
    this.waiting--
    for (const n of this.chosen) n.shown = FADE
    await this.light.settled(this.chosen, store.loaded)
  }

  private choose() {
    const { view, camera, quality } = this.render
    const p = view.position
    // Aim for triangles of about eight pixels, whatever the window size and zoom.
    const pixels = Math.min(1440, this.render.canvas.clientHeight || 1080) * quality.renderScale
    const zoom = 1 / Math.tan((view.fov * Math.PI) / 360)
    const target = quality.name === 'low' ? 14 : quality.name === 'medium' ? 10 : 7.5
    const detail = Math.min(6, Math.max(3.05, ((pixels / 2) * zoom * this.sharpness) / (32 * target)))
    this.uniforms.detail.value = detail
    this.uniforms.crisp.value = (pixels * zoom) / 58

    this.needed = this.missing = this.blurred = 0
    const { store, sight, water, look } = this
    // Reflections show peaks that are above the top of the screen.
    this.mirror = water.mirrors ? water.mirrorLevel : null
    sight.aim(camera, p, this.game.origin, this.mirror ?? 0)
    look.x = p.x
    look.y = p.y
    look.z = p.z
    look.detail = detail
    look.far = this.far
    store.tree.select(look, this.chosen)
    water.aim(this.chosen)
    this.progress = this.needed > 0 ? 1 - this.missing / this.needed : 0
  }

  private upload() {
    if (this.pending.size === 0) return
    const until = performance.now() + (this.waiting > 0 ? UPLOAD_LOADING : UPLOAD)
    const list = [...this.pending].sort(soonest)
    for (const n of list) {
      if (!this.atlas.ready) break
      // No room means that something else has to be forgotten first.
      if (!this.atlas.store(n)) continue
      this.pending.delete(n)
      this.news = performance.now()
      if (this.news > until) break
    }
    this.atlas.flush()
  }

  private draw(dt: number) {
    const { drawn, chosen, ground } = this
    const o = this.game.origin
    let count = 0
    for (const n of chosen) {
      if (n.shown < FADE) n.shown = Math.min(FADE, n.shown + dt)
      if (n.front) drawn[count++] = n
    }
    drawn.length = count
    this.shade(o)
    // These are ordered from near to far, so hidden ground is skipped before it's shaded.
    ground.begin()
    for (const n of drawn) {
      const d = n.data
      // Nobody can see the bottom of deep water.
      if (d && d.waterLevel - d.maxHeight > MURK) continue
      ground.add(n, o)
    }
    this.front = ground.count
    for (const n of chosen) if (n.seen && !n.front) ground.add(n, o)
    ground.end()
  }

  /** List the tiles whose shadow can fall where each shadow map is used. */
  private shade(o: THREE.Vector3) {
    const { chosen, casters } = this
    const { shadowCull, quality } = this.render
    // The quality may have changed since the last frame, and the number of maps with it.
    while (casters.length < shadowCull.count) {
      const c = new TileMesh(this.grid, this.shadowed, 300)
      c.mesh.name = 'land shadows'
      c.mesh.castShadow = true
      c.mesh.layers.set(SHADOW_LAYER + casters.length)
      casters.push(c)
      this.render.scene.add(c.mesh)
    }
    // Shadows of whatever is farther away come from `FarLight`.
    const far = quality.shadows.distance * 1.15
    const { ball } = shadowCull
    for (let i = 0; i < casters.length; i++) {
      const caster = casters[i]
      const end = shadowCull.ends[i] ?? 0
      let floor = Number.POSITIVE_INFINITY
      for (const n of chosen) if (n.away < end * 1.3 + 10) floor = Math.min(floor, n.minY)
      shadowCull._setFloor(i, Number.isFinite(floor) ? floor - o.y - 1 : Number.NEGATIVE_INFINITY)
      caster.begin()
      if (end > 0)
        for (const n of chosen) {
          if (n.away > far) continue
          const half = n.size / 2
          const tall = (n.maxY - n.minY) / 2
          ball[0] = n.x + half - o.x
          ball[1] = n.minY + tall - o.y
          ball[2] = n.z + half - o.z
          ball[3] = Math.sqrt(half * half * 2 + tall * tall)
          if (shadowCull._reaches(i)) caster.add(n, o)
        }
      caster.end()
    }
  }

  dispose() {
    this.ground.dispose()
    for (const c of this.casters) c.dispose()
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
