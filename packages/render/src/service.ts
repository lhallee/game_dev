import { defineComponent, type Entity, type Game, type GameModule, Order, Transform } from '@gf/core'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import * as THREE from 'three/webgpu'
import { Environment } from './environment.ts'
import { GroundField } from './ground-field.ts'
import { applyStyleUniforms, styleUniforms } from './materials/surface.ts'
import { FramePipeline } from './post/pipeline.ts'
import { ScreenFx } from './post/screenfx.ts'
import { type Quality, type QualityName, qualityPresets } from './quality.ts'
import { aerialPerspective, createSkyDome } from './sky/dome.ts'
import { type StyleName, type StyleProfile, styles } from './style.ts'
import { cameraPosition, Fn, output, positionWorld, vec4 } from './tsl.ts'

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
  /** What the ground field and other near-field effects follow. Defaults to the camera; games set it to the player. */
  readonly focus = new THREE.Vector3(NaN, 0, 0)
  readonly pipeline: FramePipeline
  readonly fx: ScreenFx
  readonly sun = new THREE.DirectionalLight('#ffffff', 1)
  quality: Quality
  style: StyleProfile
  /** Multiplies image-based light from the sky. */
  skyLightGain = 1

  private csm: CSMShadowNode | null = null
  private readonly dome: THREE.Mesh | null
  private readonly envScene = new THREE.Scene()
  private readonly pmrem: THREE.PMREMGenerator
  private envTarget: THREE.RenderTarget | null = null
  private envVersion = -1
  private envAge = 0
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
    this.scene.add(this.root)
    this.root.name = 'world'
    this.pmrem = new THREE.PMREMGenerator(renderer as any)

    this.dome = o.bare ? null : createSkyDome(this.environment)
    if (this.dome) {
      this.scene.add(this.dome)
      const envDome = createSkyDome(this.environment, { clouds: true })
      this.envScene.add(envDome)
      this.scene.fogNode = Fn(() => vec4(aerialPerspective(this.environment, output.rgb, positionWorld, cameraPosition), output.a))() as any
      this.scene.add(this.sun, this.sun.target)
      this.setupShadows()
    }
    applyStyleUniforms(this.style)
    this.pipeline = new FramePipeline(renderer, this.scene, this.camera, this.quality)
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
    renderer.toneMapping = THREE.NoToneMapping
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

  setQuality(q: QualityName | Quality) {
    this.quality = typeof q === 'object' ? q : qualityPresets[q]
    if (this.dome) this.setupShadows()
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
    this.csm?.updateFrustums()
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
      this.csm?.updateFrustums()
    }
    cam.updateMatrixWorld()
    this.root.updateMatrixWorld(true)

    const env = this.environment
    env.altitude = Math.max(0, this.view.position.y)
    env.update(dt, o)
    const f = Number.isNaN(this.focus.x) ? this.view.position : this.focus
    this.ground._update(f.x, f.z, o)
    this.pipeline.grade.exposure.value = env.exposure * this.style.grade.exposure
    if (!this.dome) return
    this.dome.position.copy(cam.position)
    this.dome.scale.setScalar(cam.far * 0.5)
    this.sun.color.copy(env.keyColor)
    this.sun.intensity = env.keyIntensity
    this.sun.position.copy(cam.position).addScaledVector(env.keyDirection, 300)
    this.sun.target.position.copy(cam.position)
    const k = env.u.keyColor.value as THREE.Color
    styleUniforms.keyLuminance.value = Math.max(1e-3, k.r * 0.2126 + k.g * 0.7152 + k.b * 0.0722)

    this.envAge += this.game.time.realDt
    if (this.envVersion !== env.skyVersion && (this.envVersion < 0 || this.envAge > 1.5)) {
      this.envVersion = env.skyVersion
      this.envAge = 0
      this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 10, {
        size: 128,
        renderTarget: this.envTarget ?? undefined,
      } as any) as any
      this.scene.environment = this.envTarget!.texture
    }
    this.scene.environmentIntensity = this.skyLightGain
  }

  /** @internal */
  _draw() {
    this.pipeline.render(this.game.time.realElapsed)
  }

  private setupShadows() {
    const s = this.quality.shadows
    const sun = this.sun
    this.csm?.dispose()
    sun.castShadow = true
    sun.shadow.mapSize.set(s.mapSize, s.mapSize)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 1600
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.06
    sun.shadow.radius = 2.2
    this.csm = new CSMShadowNode(sun, { cascades: s.cascades, maxFar: s.distance, mode: 'practical', lightMargin: 400 })
    this.csm.fade = true
    ;(sun.shadow as any).shadowNode = this.csm
  }

  dispose() {
    this.csm?.dispose()
    this.pipeline.pipeline.dispose()
    this.renderer.dispose()
  }
}

const tmp = new THREE.Vector3()

export function renderModule(options: RenderOptions): GameModule {
  let service: RenderService
  return {
    name: 'render',
    async init(game) {
      service = await RenderService.create(game, options)
      game.provide('render', service)
      const attach = (_e: Entity, v: { object: THREE.Object3D }) => {
        if (v.object) service.root.add(v.object)
      }
      game.world.onAdd(View, attach)
      game.world.onRemove(View, (_e, v) => v.object?.removeFromParent())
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
    dispose: () => service?.dispose(),
  }
}
