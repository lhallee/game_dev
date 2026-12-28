import { defineComponent, type Entity, type Game, type GameModule, Order, Transform } from '@gf/core'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import * as THREE from 'three/webgpu'
import { canopy, overhead } from './canopy.ts'
import { ColorDirector, type ColorScript } from './color-script.ts'
import { Environment } from './environment.ts'
import { GroundField } from './ground-field.ts'
import { litterLess, sendLess } from './lean.ts'
import { fitShadowBias, shadowSplits, softSunShadow, updateSoftShadows } from './materials/soft-shadow.ts'
import { applyStyleUniforms, styleUniforms, surfaceSun } from './materials/surface.ts'
import { PerfOverlay } from './perf.ts'
import { type DebugView, debugViews, FramePipeline } from './post/pipeline.ts'
import { ScreenFx } from './post/screenfx.ts'
import type { GlowOptions } from './post/volumetric.ts'
import { type Quality, type QualityName, qualityPresets } from './quality.ts'
import { DETAIL_LAYER, type MirrorOptions, PlanarReflection } from './reflection.ts'
import { ShadowCuller } from './shadow-cull.ts'
import { CloudPass, cloudShadow, marchClouds } from './sky/clouds.ts'
import { aerialPerspective, createSkyDome, skyColor } from './sky/dome.ts'
import type { ImageSky } from './sky/image-sky.ts'
import { type Panorama, paintSun } from './sky/panorama.ts'
import { SunShadow } from './sky/sun-shadow.ts'
import { type StyleName, type StyleProfile, styles } from './style.ts'
import { cameraPosition, cos, Fn, output, positionWorld, screenUV, sin, uniform, vec3, vec4 } from './tsl.ts'
import { placeWindow, type ViewWindow } from './window.ts'

declare module '@gf/core' {
  interface ServiceMap {
    render: RenderService
  }
}

/** Gives an entity a visible object. It is added to the world and follows the entity's Transform. */
export const View = defineComponent('View', () => ({
  object: null as unknown as THREE.Object3D,
  /** Turn off when something else positions the object, such as a skeleton or vehicle seat. */
  follow: true,
}))

export interface RenderOptions {
  canvas: HTMLCanvasElement
  quality?: QualityName | Quality
  style?: StyleName | StyleProfile
  fov?: number
  near?: number
  far?: number
  /** Skip the built-in sky, fog, and sun, for menus and special scenes. */
  bare?: boolean
}

/** What the camera sees from. Camera rigs write it; positions are absolute world coordinates. */
export interface ViewPoint {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  /** Vertical field of view in degrees. */
  fov: number
}

/** How far the camera may travel from the render origin before the origin follows it. */
const ORIGIN_RANGE = 1400
const ORIGIN_SNAP = 1024

export class RenderService {
  readonly game: Game
  readonly renderer: THREE.WebGPURenderer
  readonly canvas: HTMLCanvasElement
  readonly scene = new THREE.Scene()
  /**
   * Parent of everything in the world. Children use absolute world positions;
   * this group subtracts the render origin so the GPU only sees small numbers.
   */
  readonly root = new THREE.Group()
  readonly camera: THREE.PerspectiveCamera
  readonly view: ViewPoint = { position: new THREE.Vector3(0, 2, 6), quaternion: new THREE.Quaternion(), fov: 60 }
  readonly environment = new Environment()
  /** Fire, frost, water, and footprints on the ground near the player. */
  readonly ground = new GroundField(this.environment)
  /** What keeps the light of the sky out: the crowns of trees. */
  readonly canopy = canopy
  /** What the ground field and other near-field effects follow. Defaults to the camera; games set it to the player. */
  readonly focus = new THREE.Vector3(NaN, 0, 0)
  /** What the player must be able to see through giants, trunks, and branches: themselves. The camera keeps it up to date. */
  readonly window: ViewWindow = { at: new THREE.Vector3(), size: 0, floor: 0, near: 0 }
  readonly pipeline: FramePipeline
  readonly fx: ScreenFx
  readonly sun = new THREE.DirectionalLight('#ffffff', 1)
  /** Ask from any shader whether the sun reaches a point: `render.sunShadow.at(position, depth)`. */
  readonly sunShadow = new SunShadow(this.environment)
  /** Which things are worth drawing into which of the sun's shadow maps. */
  readonly shadowCull = new ShadowCuller()
  quality: Quality
  style: StyleProfile
  /** Multiplies image-based light from the sky. */
  skyLightGain = 1

  /** The color script now playing, if any. */
  colors: ColorDirector | null = null

  private csm: CSMShadowNode | null = null
  private readonly bare: boolean
  private dome: THREE.Mesh | null = null
  private clouds: CloudPass | null = null
  private readonly sunLight = uniform(new THREE.Color())
  private readonly envScene = new THREE.Scene()
  private readonly pmrem: THREE.PMREMGenerator
  private envTarget: THREE.RenderTarget | null = null
  private envLook = ''
  private envAge = 0
  private readonly envGain = uniform(1)
  private frame = 0
  private readonly mirrors: PlanarReflection[] = []
  private readonly bufferSize = new THREE.Vector2()
  private readonly lastOrigin = new THREE.Vector3()
  private readonly shift = new THREE.Vector3()
  private width = 0
  private height = 0

  private constructor(game: Game, renderer: THREE.WebGPURenderer, o: RenderOptions) {
    this.game = game
    this.renderer = renderer
    this.canvas = o.canvas
    this.quality = typeof o.quality === 'object' ? o.quality : qualityPresets[o.quality ?? 'high']
    this.style = typeof o.style === 'object' ? o.style : styles[o.style ?? 'painterly']
    this.camera = new THREE.PerspectiveCamera(o.fov ?? 60, 1, o.near ?? 0.1, o.far ?? 120_000)
    this.view.fov = o.fov ?? 60
    // The renderer would set these on the first draw, but shadow cascades and reflections need them before that.
    this.camera.coordinateSystem = renderer.coordinateSystem
    ;(this.camera as any)._reversedDepth = renderer.reversedDepthBuffer
    this.camera.updateProjectionMatrix()
    this.camera.layers.enable(DETAIL_LAYER)
    this.scene.add(this.root)
    this.root.name = 'world'
    this.pmrem = new THREE.PMREMGenerator(renderer as any)

    this.bare = o.bare ?? false
    if (!this.bare) {
      this.setupSky()
      // Clouds dim the sun for every material, because the light itself carries their shadow. So do woods, where shadow maps end.
      ;(this.sun as any).colorNode = this.sunLight.mul(cloudShadow(this.environment, positionWorld)).mul(overhead.w)
      this.scene.fogNode = Fn(() => vec4(aerialPerspective(this.environment, output.rgb, positionWorld, cameraPosition), output.a))() as any
      this.scene.add(this.sun, this.sun.target)
      surfaceSun.shadow = this.sunShadow
      this.setupShadows()
      this.shadowCull._install(renderer)
    }
    applyStyleUniforms(this.style)
    const sky = {
      environment: this.environment,
      sun: this.sunShadow,
      reflection: () => this.envTarget?.texture ?? null,
      reflectionGain: this.envGain,
    }
    this.pipeline = new FramePipeline(renderer, this.scene, this.camera, this.quality, this.bare ? null : sky)
    this.pipeline.setStyle(this.style)
    this.fx = new ScreenFx(game, this.pipeline, this.camera)
    this.resize()
  }

  static async create(game: Game, o: RenderOptions): Promise<RenderService> {
    const renderer = new THREE.WebGPURenderer({
      canvas: o.canvas,
      antialias: false,
      powerPreference: 'high-performance',
      // Spreads depth precision evenly from arm's length to the horizon.
      reversedDepthBuffer: true,
    })
    await renderer.init()
    sendLess(renderer)
    litterLess(renderer)
    renderer.toneMapping = THREE.NoToneMapping
    // Three would count frames by the display. The game draws when it wants to, and a frame that isn't counted looks like a sudden jump to everything that remembers the last one.
    renderer.frameAutoUpdate = false
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    return new RenderService(game, renderer, o)
  }

  get isWebGPU(): boolean {
    return (this.renderer.backend as any).isWebGPUBackend === true
  }

  add(...objects: THREE.Object3D[]) {
    this.root.add(...objects)
  }
  remove(...objects: THREE.Object3D[]) {
    for (const o of objects) o.removeFromParent()
  }

  /** Make a lamp, torch, or spell light glow in the air around it. Returns a function that stops it. */
  addGlow(light: THREE.PointLight | THREE.SpotLight, options?: GlowOptions): () => void {
    return this.pipeline.volumetrics?.addGlow(light, options) ?? (() => {})
  }

  /**
   * Turn a flat object into a mirror. Put the result in its material's
   * `traits.mirror`. When reflections are off or the mirror is far away, the
   * surface falls back to the sky and screen-space reflections.
   */
  addMirror(object: THREE.Object3D, options?: MirrorOptions): PlanarReflection {
    const m = new PlanarReflection(object, this.environment, this.quality.cloudSteps, options)
    this.mirrors.push(m)
    return m
  }
  removeMirror(m: PlanarReflection) {
    const i = this.mirrors.indexOf(m)
    if (i >= 0) this.mirrors.splice(i, 1)
    m.dispose()
  }

  /**
   * Use an HDRI panorama as the sky, the sun, and the light. Pass null to go
   * back to the built-in sky, whose sun and weather can move.
   */
  setSky(image: ImageSky | null) {
    const env = this.environment
    if (env.image === image) return
    env.image = image
    env.rebuildSky()
    if (this.bare) return
    this.setupSky()
    for (const m of this.mirrors) m._setSky(env, this.quality.cloudSteps)
    this.envLook = ''
  }

  /**
   * Photograph the current sky in every direction, clouds and sun included.
   * Turn it into a file with `writeHdr`, or into a sky that never changes and
   * costs almost nothing to draw with `new ImageSky(panorama, { brightness: null })`.
   */
  async capturePanorama(width = 2048): Promise<Panorama> {
    const env = this.environment
    env.update(0, this.game.origin)
    const height = width >> 1
    const target = new THREE.RenderTarget(width, height, { type: THREE.HalfFloatType, depthBuffer: false })
    const a = screenUV.x.sub(0.5).mul(Math.PI * 2)
    const el = screenUV.y.sub(0.5).mul(-Math.PI)
    const dir = vec3(cos(a).mul(cos(el)), sin(el), sin(a).mul(cos(el)))
    const clouds = { sample: () => marchClouds(env, env.u.eye, dir, 64, 0.5) }
    const material = new THREE.NodeMaterial()
    material.fragmentNode = vec4(skyColor(env, dir, { disks: true, stars: true, clouds }), 1)
    const quad = new THREE.QuadMesh(material)
    const before = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(target)
    quad.render(this.renderer)
    this.renderer.setRenderTarget(before)
    const raw = (await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height)) as Uint16Array
    target.dispose()
    material.dispose()
    const data = new Float32Array(width * height * 3)
    for (let y = 0; y < height; y++) {
      // WebGL counts rows from the bottom.
      const from = (this.isWebGPU ? y : height - 1 - y) * width * 4
      for (let x = 0; x < width; x++) {
        for (let c = 0; c < 3; c++) data[(y * width + x) * 3 + c] = THREE.DataUtils.fromHalfFloat(raw[from + x * 4 + c])
      }
    }
    const p = { width, height, data }
    if (!env.image && !env.night && env.keyIntensity > 0) {
      const { keyColor: k, keyIntensity: i } = env
      paintSun(p, env.keyDirection.toArray(), [k.r * i, k.g * i, k.b * i])
    }
    return p
  }

  /** Let a color script run the sky, fog, weather, and grading. The scene's current look is what its beats build on. */
  playColorScript<K extends string>(script: ColorScript<K>): ColorDirector<K> {
    this.colors?.reset()
    const d = new ColorDirector<K>(this, script)
    this.colors = d as unknown as ColorDirector
    return d
  }

  /**
   * Compile every shader now, so nothing stutters the first time it appears.
   * Call it behind a loading screen, with the scene already filled: it covers
   * everything in it, even what is hidden or out of view. Pass one of each thing
   * that isn't in the scene yet. Give effects a fixed set of lights to share:
   * switching a light on or off during play makes every material compile again.
   */
  async warm(objects: THREE.Object3D[] = []): Promise<{ materials: number; ms: number }> {
    const t0 = performance.now()
    const guests = new THREE.Group()
    guests.position.copy(this.view.position)
    const homeless = objects.filter((o) => !o.parent)
    if (homeless.length > 0) guests.add(...homeless)
    this.root.add(guests)
    this._prepare(0)
    const materials = new Set<THREE.Material>()
    const culled: THREE.Object3D[] = []
    const flipped: THREE.Object3D[] = []
    // Whatever is hidden or out of view now will show up for the first time during play, so draw it once.
    // Lights are the exception. Shaders are built for the exact set that is on, so those that are off stay off.
    const reveal = (o: THREE.Object3D, off: boolean) => {
      const mesh = o as THREE.Mesh
      const flip = (o as THREE.Light).isLight ? off && o.visible : !o.visible && (!mesh.isMesh || !!mesh.geometry.attributes.position)
      for (const c of o.children) reveal(c, off || !o.visible || o === guests)
      if (flip) {
        o.visible = !o.visible
        flipped.push(o)
      }
      if (!mesh.material) return
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m)
      if (o.frustumCulled) {
        o.frustumCulled = false
        culled.push(o)
      }
    }
    reveal(this.scene, false)
    try {
      await this.pipeline.compile()
      // Shadows and the stages after the scene compile on their first draw.
      this._draw()
    } finally {
      for (const o of culled) o.frustumCulled = true
      for (const o of flipped) o.visible = !o.visible
      guests.removeFromParent()
      for (const o of homeless) o.removeFromParent()
    }
    return { materials: materials.size, ms: performance.now() - t0 }
  }

  setQuality(q: QualityName | Quality) {
    this.quality = typeof q === 'object' ? q : qualityPresets[q]
    if (!this.bare) {
      this.setupSky()
      this.setupShadows()
    }
    this.pipeline.setQuality(this.quality)
    this.resize(true)
  }
  setStyle(s: StyleName | StyleProfile) {
    this.style = typeof s === 'object' ? s : styles[s]
    applyStyleUniforms(this.style)
    this.pipeline.setStyle(this.style)
  }

  /** Project a world position to CSS pixels on the canvas. Returns null behind the camera. */
  toScreen(p: THREE.Vector3): { x: number; y: number } | null {
    const v = tmp.copy(p).sub(this.game.origin).applyMatrix4(this.camera.matrixWorldInverse)
    if (v.z > -this.camera.near) return null
    v.applyMatrix4(this.camera.projectionMatrix)
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - v.y * 0.5) * this.canvas.clientHeight }
  }

  resize(force = false) {
    const w = Math.max(1, this.canvas.clientWidth)
    const h = Math.max(1, this.canvas.clientHeight)
    if (!force && w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, this.quality.maxPixelRatio))
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.fitCascades()
  }

  /** @internal Keep the origin near the camera. Runs before the simulation so every system agrees. */
  _followOrigin() {
    const { x, z } = this.view.position
    const o = this.game.origin
    if (Math.abs(x - o.x) > ORIGIN_RANGE || Math.abs(z - o.z) > ORIGIN_RANGE) {
      this.game.setOrigin(Math.round(x / ORIGIN_SNAP) * ORIGIN_SNAP, 0, Math.round(z / ORIGIN_SNAP) * ORIGIN_SNAP)
    }
  }

  /** @internal */
  _prepare(dt: number) {
    this.resize()
    const o = this.game.origin
    this.root.position.set(-o.x, -o.y, -o.z)
    const cam = this.camera
    cam.position.copy(this.view.position).sub(o)
    cam.quaternion.copy(this.view.quaternion)
    if (Math.abs(cam.fov - this.view.fov) > 1e-3) {
      cam.fov = this.view.fov
      cam.updateProjectionMatrix()
      this.fitCascades()
    }
    cam.updateMatrixWorld()
    this.root.updateMatrixWorld(true)

    const env = this.environment
    this.colors?._update(dt)
    env.altitude = Math.max(0, this.view.position.y)
    this.canopy._update(dt, this.view.position, o, this.quality.shadows.distance, env.keyDirection.y)
    env.shade = this.canopy.adapted
    env.update(dt, o)
    const f = Number.isNaN(this.focus.x) ? this.view.position : this.focus
    this.ground._update(f.x, f.z, o)
    placeWindow(this.window, o)
    this.pipeline.grade.exposure.value = env.exposure * this.style.grade.exposure
    this.pipeline.grade.darkness.value = env.darkness
    env.u.eye.value.copy(cam.position)
    if (!this.dome) return
    this.clouds?.update(this.frame, this.quality.aa === 'traa')
    this.dome.position.copy(cam.position)
    this.dome.scale.setScalar(cam.far * 0.5)
    this.sun.color.copy(env.keyColor)
    this.sun.intensity = env.keyIntensity
    this.sunLight.value.copy(env.keyColor).multiplyScalar(env.keyIntensity)
    this.sun.position.copy(cam.position).addScaledVector(env.keyDirection, 300)
    this.sun.target.position.copy(cam.position)
    const k = env.u.keyColor.value as THREE.Color
    surfaceSun.color.value.copy(k)
    surfaceSun.direction.value.copy(env.keyDirection)
    surfaceSun.sky.value.copy(env.ambient).multiplyScalar(this.skyLightGain)
    styleUniforms.keyLuminance.value = Math.max(1e-3, k.r * 0.2126 + k.g * 0.7152 + k.b * 0.0722)

    // Light from the sky follows the time of day and weather, but redrawing it is costly, so do it only now and then.
    this.envAge += this.game.time.realDt
    const look = env.lookKey()
    if (look !== this.envLook && (this.envLook === '' || env._jumped || this.envAge > 1.5)) {
      this.envLook = look
      env._jumped = false
      this.envAge = 0
      this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 10, {
        size: 128,
        renderTarget: this.envTarget ?? undefined,
      } as any) as any
      this.scene.environment = this.envTarget!.texture
    }
    this.scene.environmentIntensity = this.envGain.value = this.skyLightGain
    this.sunShadow._update(this.csm)
    this.shadowCull._update(
      this.csm,
      cam,
      this.mirrors.some((m) => m.object.visible && (this.quality.reflections || m.options.always)),
    )
    updateSoftShadows(env.sunSoftness * (1 + env.u.overcast.value * 3), this.frame++)
  }

  /** @internal */
  _draw() {
    this.drawMirrors()
    this.shift.subVectors(this.game.origin, this.lastOrigin)
    this.lastOrigin.copy(this.game.origin)
    this.pipeline.render(this.game.time.realElapsed, this.shift)
  }

  private drawMirrors() {
    if (this.mirrors.length === 0) return
    this.renderer.getDrawingBufferSize(this.bufferSize)
    // Reuse last frame's shadow maps. Redrawing them for every mirror would double the cost of shadows.
    const cascades = ((this.csm as any)?.lights ?? []) as { shadow: THREE.LightShadow }[]
    const fresh = cascades.some((l) => l.shadow.map)
    for (const l of cascades) l.shadow.autoUpdate = !fresh
    for (const m of this.mirrors) m._render(this.renderer, this.scene, this.camera, this.dome, this.quality.reflections, this.bufferSize)
    for (const l of cascades) l.shadow.autoUpdate = true
  }

  private setupSky() {
    this.dome?.removeFromParent()
    ;(this.dome?.material as THREE.Material | undefined)?.dispose()
    this.clouds?.dispose()
    const env = this.environment
    const steps = env.image ? 0 : this.quality.cloudSteps
    this.clouds = steps > 0 ? new CloudPass(env, this.camera, steps, steps > 40 ? 0.7 : 0.5) : null
    this.dome = createSkyDome(env, { disks: true, stars: true, haze: true, clouds: this.clouds?.texture ?? true })
    this.scene.add(this.dome)
    // A second copy without sun, moon, or stars lights the scene. Tiny bright spots would turn into sparkling noise.
    for (const old of [...this.envScene.children]) {
      old.removeFromParent()
      ;((old as THREE.Mesh).material as THREE.Material).dispose()
    }
    this.envScene.add(createSkyDome(env, { clouds: true }))
  }

  private setupShadows() {
    const s = this.quality.shadows
    const sun = this.sun
    this.csm?.dispose()
    sun.castShadow = true
    sun.shadow.mapSize.set(s.mapSize, s.mapSize)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 1600
    sun.shadow.radius = 2.2
    ;(sun.shadow as any).filterNode = s.soft ? softSunShadow : null
    this.csm = new CSMShadowNode(sun, {
      cascades: s.cascades,
      maxFar: s.distance,
      mode: 'custom',
      customSplitsCallback: shadowSplits,
      lightMargin: 400,
    } as any)
    this.csm.fade = true
    // Start it now with the main camera. Otherwise it would follow whichever camera happens to draw first.
    ;(this.csm as any)._init({ camera: this.camera, renderer: this.renderer })
    ;(sun.shadow as any).shadowNode = this.csm
    this.fitCascades()
  }

  private fitCascades() {
    const csm = this.csm as any
    if (!csm) return
    csm.updateFrustums()
    for (const l of csm.lights) {
      l.shadow.filterNode = this.quality.shadows.soft ? softSunShadow : null
      fitShadowBias(l.shadow)
    }
  }

  dispose() {
    this.canopy.clear()
    this.csm?.dispose()
    this.clouds?.dispose()
    for (const m of this.mirrors) m.dispose()
    this.pipeline.dispose()
    this.renderer.dispose()
  }
}

const tmp = new THREE.Vector3()

export function renderModule(options: RenderOptions): GameModule {
  let service: RenderService
  let overlay: PerfOverlay | null = null
  return {
    name: 'render',
    async init(game) {
      service = await RenderService.create(game, options)
      game.provide('render', service)
      // Any game or page can be inspected from its address: `?view=normal` shows one buffer, `?perf` shows costs.
      const query = new URLSearchParams(globalThis.location?.search ?? '')
      const view = query.get('view')
      if (view && view !== 'final') {
        if (!(debugViews as readonly string[]).includes(view)) console.warn(`No view named "${view}". Try: ${debugViews.join(', ')}`)
        else service.pipeline.debugView = view as DebugView
      }
      if (query.has('perf')) overlay = new PerfOverlay(game, service)
      const attach = (_e: Entity, v: { object: THREE.Object3D }) => {
        if (v.object) service.root.add(v.object)
      }
      game.world.onAdd(View, attach)
      game.world.onRemove(View, (_e, v) => v.object?.removeFromParent())
      game.system('input', Order.input.device - 1000, 'render:frame', () => service.renderer.updateFrame())
      game.system('input', Order.input.device, 'render:origin', () => service._followOrigin())
      game.system('update', Order.update.world + 1, 'render:sync', () => {
        game.world.each([View, Transform], (_e, v, t) => {
          if (!v.follow || !v.object) return
          v.object.position.copy(t.viewPosition)
          v.object.quaternion.copy(t.viewQuaternion)
          v.object.scale.copy(t.scale)
        })
      })
      game.system('render', Order.render.prepare, 'render:prepare', (dt) => service._prepare(dt))
      game.system('render', Order.render.draw, 'render:draw', () => service._draw())
    },
    dispose: () => {
      overlay?.dispose()
      service?.dispose()
    },
  }
}
