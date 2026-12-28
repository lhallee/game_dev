import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { ssgi } from 'three/addons/tsl/display/SSGINode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import { inkless } from '../materials/surface.ts'
import type { Quality } from '../quality.ts'
import { planarShare } from '../reflection.ts'
import type { SunShadow } from '../sky/sun-shadow.ts'
import type { GradeProfile, StyleProfile } from '../style.ts'
import {
  abs,
  acesFilmicToneMapping,
  agxToneMapping,
  atan,
  clamp,
  convertToTexture,
  dot,
  EnvironmentBRDF,
  emissive,
  Fn,
  float,
  fract,
  If,
  Loop,
  length,
  luminance,
  max,
  min,
  mix,
  mrt,
  type N,
  normalView,
  output,
  pass,
  positionViewDirection,
  pow,
  roughness,
  rtt,
  sample,
  saturate,
  screenSize,
  screenUV,
  sin,
  smoothstep,
  specularColorBlended,
  specularF90,
  sRGBTransferOETF,
  step,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
} from '../tsl.ts'
import { MotionBlur } from './motion-blur.ts'
import { ScreenReflections } from './reflections.ts'
import { lum, packNormal, sameDepth, unpackNormal, ViewUniforms } from './view.ts'
import { VolumetricLight } from './volumetric.ts'

/** Intermediate images that can fill the screen for debugging. Open a page with `?view=ao`. */
export const debugViews = [
  'normal',
  'roughness',
  'depth',
  'ao',
  'bounce',
  'velocity',
  'emissive',
  'bloom',
  'volumetric',
  'reflection',
] as const
export type DebugView = (typeof debugViews)[number]

/** Momentary effects drawn over the finished frame. Drive them through `ScreenFx`. */
export interface ScreenUniforms {
  flashColor: N
  flash: N
  /** 0..1 blend to stark two-tone, for the frames where a huge hit lands. */
  impact: N
  impactInvert: N
  radialBlur: N
  radialCenter: N
  chroma: N
  desaturate: N
  fade: N
  fadeColor: N
  letterbox: N
  speedLines: N
  vignetteExtra: N
  vignetteColor: N
}

const overlay = new THREE.BlendMode(THREE.CustomBlending)
overlay.blendSrc = THREE.OneFactor
overlay.blendDst = THREE.OneMinusSrcAlphaFactor

/** How far below zero the emissive image goes where ink lines stay away. Small, so reading between two pixels doesn't darken a glow. */
const NO_INK = 0.01

/**
 * How much of its brightness the sky puts into bloom. A bright sky fills half
 * the picture, and all that light would hide whatever stands in front of it.
 */
const SKY_GLOW = 0.2
/** The most one pixel puts into bloom. The sun's disk is several times brighter. */
const MAX_GLOW = 24

/** What the environment contributes to the frame. Menus and other bare scenes leave it out. */
export interface SkyInputs {
  environment: Environment
  sun: SunShadow
  /** Image-based light from the sky, which screen-space reflections replace where they hit something. */
  reflection: () => THREE.Texture | null
  reflectionGain: N
}

/**
 * Turns the scene into the final image. In order: ambient occlusion, bounced
 * light, reflections, light in the air, stages from other modules, ink lines,
 * temporal antialiasing, motion blur, bloom, screen effects, grading, and tone
 * mapping.
 *
 * Quality decides which stages exist; grading and effects are live uniforms, so
 * changing them never recompiles anything. Stages from other modules plug in
 * through `addStage`.
 */
export class FramePipeline {
  readonly pipeline: THREE.RenderPipeline
  readonly screen: ScreenUniforms
  readonly grade: Record<
    | 'exposure'
    | 'darkness'
    | 'contrast'
    | 'saturation'
    | 'vibrance'
    | 'temperature'
    | 'shadows'
    | 'highlights'
    | 'splitTone'
    | 'bloomStrength'
    | 'bloomRadius'
    | 'bloomThreshold'
    | 'vignette'
    | 'grain'
    | 'outlineWidth'
    | 'outlineColor'
    | 'outlineOpacity'
    | 'aoStrength'
    | 'bounce'
    | 'sharpness',
    N
  >
  /** The scene camera, for fullscreen shaders. */
  readonly view: ViewUniforms
  readonly motionBlur: MotionBlur
  /** Light in the air and reflections. Null in bare scenes. */
  readonly volumetrics: VolumetricLight | null
  readonly reflections: ScreenReflections | null
  private pass: any = null
  private passKey = ''
  private stages: { name: string; order: number; build: StageBuilder }[] = []
  private readonly toneMap = uniform(0, 'int')
  private quality: Quality
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly sky: SkyInputs | null
  private readonly time = uniform(0)
  private stale = true
  private debug: DebugView | null = null
  private frame = 0
  private owned: { dispose(): void }[] = []

  constructor(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    quality: Quality,
    sky: SkyInputs | null = null,
  ) {
    this.scene = scene
    this.camera = camera
    this.quality = quality
    this.sky = sky
    this.view = new ViewUniforms(camera)
    this.motionBlur = new MotionBlur(this.view)
    this.volumetrics = sky ? new VolumetricLight(sky.environment, this.view) : null
    this.reflections = sky ? new ScreenReflections(sky.environment, this.view) : null
    this.pipeline = new THREE.RenderPipeline(renderer)
    this.pipeline.outputColorTransform = false
    this.screen = {
      flashColor: uniform(new THREE.Color(1, 1, 1)),
      flash: uniform(0),
      impact: uniform(0),
      impactInvert: uniform(0),
      radialBlur: uniform(0),
      radialCenter: uniform(new THREE.Vector2(0.5, 0.5)),
      chroma: uniform(0),
      desaturate: uniform(0),
      fade: uniform(0),
      fadeColor: uniform(new THREE.Color(0, 0, 0)),
      letterbox: uniform(0),
      speedLines: uniform(0),
      vignetteExtra: uniform(0),
      vignetteColor: uniform(new THREE.Color(0, 0, 0)),
    }
    this.grade = {
      exposure: uniform(1),
      darkness: uniform(0),
      contrast: uniform(1),
      saturation: uniform(1),
      vibrance: uniform(0),
      temperature: uniform(0),
      shadows: uniform(new THREE.Color('#3a4a78')),
      highlights: uniform(new THREE.Color('#ffe9c4')),
      splitTone: uniform(0.15),
      bloomStrength: uniform(0.6),
      bloomRadius: uniform(0.5),
      bloomThreshold: uniform(1),
      vignette: uniform(0.2),
      grain: uniform(0.02),
      outlineWidth: uniform(0),
      outlineColor: uniform(new THREE.Color('#1c1f33')),
      outlineOpacity: uniform(0),
      aoStrength: uniform(1),
      /** How much light bounces between surfaces, at the quality level that has it. */
      bounce: uniform(1),
      sharpness: uniform(0.9),
    }
  }

  /** The scene pass and its outputs, for stages that need depth, normals, or motion. */
  get scenePass(): any {
    if (this.stale) this.build()
    return this.pass
  }

  /** Fill the screen with one intermediate image, or null for the finished frame. */
  set debugView(v: DebugView | null) {
    if (v === this.debug) return
    this.debug = v
    this.stale = true
  }
  get debugView(): DebugView | null {
    return this.debug
  }

  /** Insert a stage into the HDR image before bloom. Lower order runs first. Returns a function that removes it. */
  addStage(name: string, order: number, build: StageBuilder): () => void {
    this.stages.push({ name, order, build })
    this.stages.sort((a, b) => a.order - b.order)
    this.stale = true
    return () => {
      this.stages = this.stages.filter((s) => s.name !== name)
      this.stale = true
    }
  }

  setQuality(q: Quality) {
    this.quality = q
    this.stale = true
  }

  /** Build now instead of on the next frame. Loading screens use this. */
  prepare() {
    if (this.stale) this.build()
  }

  /** Compile the materials of everything in the scene ahead of time. */
  async compile() {
    this.prepare()
    await this.pass.compileAsync(this.pipeline.renderer)
  }

  setStyle(s: StyleProfile) {
    this.setGrade(s.grade)
    const g = this.grade
    g.outlineWidth.value = s.outline.width
    g.outlineColor.value.set(s.outline.color)
    g.outlineOpacity.value = s.outline.opacity
  }

  setGrade(p: GradeProfile) {
    const g = this.grade
    g.contrast.value = p.contrast
    g.saturation.value = p.saturation
    g.vibrance.value = p.vibrance
    g.temperature.value = p.temperature
    g.shadows.value.set(p.shadows)
    g.highlights.value.set(p.highlights)
    g.splitTone.value = p.splitTone
    g.bloomStrength.value = p.bloom.strength
    g.bloomRadius.value = p.bloom.radius
    g.bloomThreshold.value = p.bloom.threshold
    g.vignette.value = p.vignette
    g.grain.value = p.grain
    this.toneMap.value = TONE_MAPS.indexOf(p.toneMap)
  }

  /** `shift` is how far the render origin moved since the last frame, if it did. */
  render(realTime: number, shift?: THREE.Vector3) {
    if (this.stale) this.build()
    this.time.value = realTime % 1000
    this.view.begin(shift)
    const temporal = this.quality.aa === 'traa'
    this.volumetrics?._update(this.frame, temporal, this.view.position.value)
    this.reflections?._update(this.frame, temporal)
    this.frame++
    this.pipeline.render()
  }

  dispose() {
    this.releasePasses()
    this.pass?.dispose()
    this.pipeline.dispose()
  }

  private releasePasses() {
    for (const o of this.owned) o.dispose()
    this.owned = []
    this.volumetrics?.dispose()
    this.reflections?.dispose()
    this.motionBlur.dispose()
  }

  /** The scene pass outlives rebuilds of the stages after it, because replacing it recompiles every material. */
  private buildScenePass(q: Quality): any {
    const moving = q.aa === 'traa' || q.motionBlur || q.reflections
    const key = `${moving}|${q.reflections}`
    if (this.pass && key === this.passKey) {
      this.pass.setResolutionScale(q.renderScale)
      return this.pass
    }
    this.pass?.dispose()
    this.passKey = key
    const p = pass(this.scene, this.camera, { samples: 0 }) as any
    p.setResolutionScale(q.renderScale)
    // How much of its surroundings a surface mirrors from this angle. Unlit materials leave these at zero.
    const mirror = q.reflections
      ? lum(
          EnvironmentBRDF({
            dotNV: saturate(dot(normalView, positionViewDirection)),
            specularColor: specularColorBlended,
            specularF90,
            roughness,
          } as any),
        ).mul(planarShare.oneMinus())
      : float(0)
    const over = (rgb: N): N => vec4(rgb.mul(output.a), output.a)
    const outputs: Record<string, N> = {
      output,
      normal: over(vec3(packNormal(normalView), roughness)),
      // Just below zero marks what ink lines leave alone.
      emissive: vec4(emissive.sub(inkless.mul(NO_INK)), output.a),
    }
    if (moving) outputs.velocity = over(vec3(velocity, mirror))
    const targets = mrt(outputs)
    // Blend the extra outputs by alpha too. Effects write zero alpha to leave the normals and motion behind them alone.
    for (const name of ['normal', 'emissive', 'velocity']) targets.setBlendMode(name, overlay)
    // Solid things blend here too. Starting from an alpha of 1, the sky's mark would cancel itself out.
    targets.setClearColor('emissive', 0x000000, 0)
    p.setMRT(targets)
    this.pass = p
    return p
  }

  private build() {
    const q = this.quality
    const g = this.grade
    const s = this.screen
    const { view, sky } = this
    this.stale = false
    this.releasePasses()
    const half = (node: N, name: string, format: THREE.PixelFormat = THREE.RGBAFormat): any => {
      const t = rtt(node, null, null, { resolutionScale: 0.5, depthBuffer: false, type: THREE.HalfFloatType, format } as any) as any
      t.name = name
      this.owned.push(t)
      return t
    }
    const full = (node: N): any => {
      const t = convertToTexture(node) as any
      if (t.isRTTNode) this.owned.push(t)
      return t
    }

    /** Average the grain out of a half-resolution image without blurring across edges, then read it at full size. */
    const calm = (raw: N, name: string, channels: 1 | 3): N => {
      const only = channels === 1
      const image = half(
        Fn(() => {
          const px = vec2(1).div(screenSize)
          const z = view.linear(depthTex.sample(screenUV).r).toVar()
          const sum = vec3(0).toVar()
          const total = float(0).toVar()
          // The grain repeats every 5 pixels, so average that many each way.
          for (let y = -2; y <= 2; y++)
            for (let x = -2; x <= 2; x++) {
              const at = screenUV.add(px.mul(vec2(x, y)))
              const w = sameDepth(z, view.linear(depthTex.sample(at).r), 0.03)
              sum.addAssign(raw.sample(at).rgb.mul(w))
              total.addAssign(w)
            }
          const mean = sum.div(total)
          return only ? vec4(mean.x, z, 0, 1) : vec4(mean, z)
        })(),
        name,
        only ? THREE.RGFormat : THREE.RGBAFormat,
      )
      return Fn(() => {
        const z = view.linear(depthTex.sample(screenUV).r).toVar()
        const px = vec2(1).div(screenSize)
        const sum = vec3(0).toVar()
        const total = float(0).toVar()
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const near = image.sample(screenUV.add(px.mul(vec2(x, y))))
          const w = sameDepth(z, only ? near.y : near.w, 0.03)
          sum.addAssign(near.rgb.mul(w))
          total.addAssign(w)
        }
        const mean = sum.div(total)
        return only ? mean.x : mean
      })()
    }

    const scenePass = this.buildScenePass(q)
    const moving = this.passKey.startsWith('true')
    const colorTex = scenePass.getTextureNode('output')
    const depthTex = scenePass.getTextureNode('depth')
    const normalTex = scenePass.getTextureNode('normal')
    const emissiveTex = scenePass.getTextureNode('emissive')
    const velocityTex = moving ? scenePass.getTextureNode('velocity') : null
    const normalAt = sample((uv: N) => unpackNormal(normalTex.sample(uv).xy))
    const ctx: StageContext = {
      scenePass,
      colorTex,
      depthTex,
      normalTex,
      normalAt,
      emissiveTex,
      velocityTex,
      viewZ: scenePass.getViewZNode('depth'),
      view,
      camera: this.camera,
      scene: this.scene,
      quality: q,
    }
    const views: Partial<Record<DebugView, N>> = {
      normal: normalAt.sample(screenUV).mul(0.5).add(0.5),
      roughness: vec3(normalTex.sample(screenUV).z),
      depth: vec3(view.linear(depthTex.sample(screenUV).r).log2().mul(0.07).add(0.12)),
      emissive: emissiveTex.sample(screenUV).rgb.mul(g.exposure),
    }

    let hdr: N = colorTex
    if (q.ambientOcclusion) {
      const aoPass = ao(depthTex, normalAt as any, this.camera) as any
      this.owned.push(aoPass)
      aoPass.resolutionScale = 0.5
      aoPass.radius.value = 1.1
      aoPass.distanceExponent.value = 1
      aoPass.thickness.value = 1.2
      aoPass.samples.value = q.renderScale >= 1 && q.reflections ? 16 : 12
      const occ = calm(aoPass.getTextureNode(), 'Occlusion', 1).toVar()
      views.ao = vec3(occ)
      hdr = Fn(() => {
        const c = vec4(colorTex).toVar()
        // Leave bright, directly lit pixels alone; occlusion belongs to ambient light.
        const lit = smoothstep(0.12, 1.1, luminance(c.rgb).mul(g.exposure))
        const amount = pow(mix(float(1), occ, g.aoStrength.mul(lit.mul(0.72).oneMinus())), 1.35)
        // Light bounces between nearby surfaces and picks up their color, so tint occlusion instead of graying it.
        const own = saturate(c.rgb.div(max(lum(c.rgb), 1e-4)).mul(0.5))
        const bounced = amount.div(amount.oneMinus().mul(own).mul(0.75).oneMinus())
        return vec4(c.rgb.mul(bounced), c.a)
      })()
    }

    if (q.globalIllumination && moving) {
      // Light that bounces between surfaces on screen: a sunlit floor warms the wall beside it.
      const lit = full(vec4(vec4(hdr).rgb.mul(g.exposure), 1))
      const gi = ssgi(lit, depthTex, normalAt as any, this.camera) as any
      this.owned.push(gi)
      gi.resolutionScale = 0.5
      gi.sliceCount.value = 2
      gi.stepCount.value = 8
      gi.radius.value = 9
      gi.thickness.value = 0.6
      gi.giIntensity.value = 3
      const bounce = calm(gi.getGINode(), 'Bounced light', 3)
      views.bounce = bounce
      const before = hdr
      hdr = Fn(() => {
        const c = vec4(before).toVar()
        // There is no buffer of surface colors, so take the hue from the lit pixel.
        const own = saturate(c.rgb.div(max(lum(c.rgb), 1e-4)).mul(0.45))
        // The sky receives none. Its pixels hold whatever the image was cleared to.
        const solid = step(1e-7, depthTex.sample(screenUV).r)
        return vec4(c.rgb.add(bounce.div(g.exposure).mul(own).mul(g.bounce).mul(solid)), c.a)
      })()
    }

    if (q.reflections && velocityTex && sky && this.reflections) {
      const lit = full(hdr)
      const steps = q.globalIllumination ? 44 : 28
      hdr = this.reflections.build(lit, lit, depthTex, normalTex, velocityTex, sky.reflection(), sky.reflectionGain, steps)
      views.reflection = this.reflections.texture?.sample(screenUV).rgb.mul(g.exposure)
    }

    if (this.volumetrics && sky) {
      const steps = q.volumetrics ? Math.round(q.cloudSteps * 0.55) : 0
      hdr = this.volumetrics.build(hdr, depthTex, sky.sun, steps)
      if (this.volumetrics.texture) views.volumetric = vec3(this.volumetrics.texture.sample(screenUV).x)
    }

    for (const st of this.stages) hdr = st.build(hdr, ctx) ?? hdr

    // Shader functions build lazily. Capture the input, or `hdr` would refer to this stage's own output.
    const beforeInk = hdr
    hdr = Fn(() => {
      const c = vec4(beforeInk).toVar()
      If(g.outlineOpacity.greaterThan(0.001), () => {
        const px = g.outlineWidth.mul(screenSize.y.div(1080)).div(screenSize)
        const zAt = (o: N) => view.linear(depthTex.sample(screenUV.add(o)).r)
        const z = zAt(vec2(0, 0)).toVar()
        const o1 = vec2(px.x, px.y)
        const o2 = vec2(px.x.negate(), px.y)
        const dz = abs(zAt(o1).sub(zAt(o1.negate()))).add(abs(zAt(o2).sub(zAt(o2.negate()))))
        const n1 = normalAt.sample(screenUV.add(o1)).sub(normalAt.sample(screenUV.sub(o1)))
        const n2 = normalAt.sample(screenUV.add(o2)).sub(normalAt.sample(screenUV.sub(o2)))
        const dn = dot(n1, n1).add(dot(n2, n2))
        const plain = (o: N) => step(emissiveTex.sample(screenUV.add(o)).r, NO_INK / -4)
        const free = plain(vec2(0, 0)).max(plain(o1)).max(plain(o1.negate())).max(plain(o2)).max(plain(o2.negate()))
        const edge = max(smoothstep(0.02, 0.08, dz.div(max(z, 1e-5))), smoothstep(0.35, 0.9, dn)).mul(free.oneMinus())
        // Distant lines clutter the picture, so let them fade.
        const near = smoothstep(900, 60, z)
        c.rgb.assign(mix(c.rgb, g.outlineColor.mul(luminance(c.rgb).mul(0.4).add(0.02)), edge.mul(near).mul(g.outlineOpacity)))
      })
      return c
    })()

    if (q.aa === 'traa' && velocityTex) {
      const smooth = traa(full(hdr), depthTex, velocityTex, this.camera) as any
      this.owned.push(smooth)
      hdr = smooth
    }
    if (q.motionBlur && velocityTex) hdr = this.motionBlur.build(full(hdr), depthTex, velocityTex)
    if (velocityTex) {
      const own = this.motionBlur.motion(screenUV, depthTex, velocityTex)
      views.velocity = vec3(own.mul(14), 0).add(0.5)
    }
    const hdrTex = full(hdr)

    // Bloom from anything very bright, plus everything marked emissive.
    const source = Fn(() => {
      const c = hdrTex.sample(screenUV).rgb.mul(g.exposure).toVar()
      const l = max(luminance(c), 1e-3).toVar()
      // Four reads between pixels smooth the jagged edge of the sky, or its glow would flicker with antialiasing.
      const px = vec2(1).div(screenSize)
      const near = (x: number, y: number) => emissiveTex.sample(screenUV.add(px.mul(vec2(x, y))))
      const marks = near(-0.5, -0.5).add(near(0.5, -0.5)).add(near(-0.5, 0.5)).add(near(0.5, 0.5)).mul(0.25).toVar()
      const sky = saturate(max(marks.a.sub(1), 0).mul(g.exposure).div(l))
      const over = clamp(l.sub(g.bloomThreshold), 0, MAX_GLOW)
        .div(l)
        .mul(sky.mul(1 - SKY_GLOW).oneMinus())
      const e = max(marks.rgb, 0).mul(g.exposure)
      return vec4(min(c.mul(over).add(e.mul(0.6)), vec3(MAX_GLOW)), 1)
    })()
    const bloomPass = bloom(source as any, 1, 0.5, 0) as any
    this.owned.push(bloomPass)
    views.bloom = bloomPass.rgb
    bloomPass.strength = g.bloomStrength
    bloomPass.radius = g.bloomRadius

    const final = Fn(() => {
      const uv = screenUV
      const center = s.radialCenter
      const away = uv.sub(center)
      const r2 = dot(away, away)
      const split = s.chroma.mul(r2.add(0.05)).mul(0.06)
      const tap = (o: N): N =>
        vec3(hdrTex.sample(uv.add(o).add(away.mul(split))).r, hdrTex.sample(uv.add(o)).g, hdrTex.sample(uv.add(o).sub(away.mul(split))).b)
      const c = tap(vec2(0, 0)).toVar()
      if (q.aa === 'traa') {
        // Temporal antialiasing softens detail. Bring it back, staying within the range of the neighbors so nothing rings.
        const px = vec2(1).div(screenSize)
        const [n, e, w2, s2] = [vec2(0, -1), vec2(1, 0), vec2(-1, 0), vec2(0, 1)].map((o) => hdrTex.sample(uv.add(o.mul(px))).rgb.toVar())
        const low = min(min(n, s2), min(min(e, w2), c))
        const high = max(max(n, s2), max(max(e, w2), c))
        c.assign(clamp(c.add(c.sub(n.add(s2).add(e).add(w2).mul(0.25)).mul(g.sharpness)), low, high))
      }
      If(s.radialBlur.greaterThan(0.001), () => {
        const sum = c.toVar()
        Loop({ start: 1, end: 10 }, ({ i }: any) => {
          sum.addAssign(tap(away.mul(float(i).div(-10)).mul(s.radialBlur).mul(0.35)))
        })
        c.assign(sum.div(10))
      })
      c.mulAssign(g.exposure)
      // Eyes lose color in the dark and lean toward blue. Anything lit by fire or magic keeps its color.
      const dim = smoothstep(0.4, 0.02, max(c.r, max(c.g, c.b))).mul(g.darkness)
      c.assign(mix(c, luminance(c).mul(vec3(0.62, 0.95, 1.75)), dim.mul(0.62)))
      c.addAssign(bloomPass.rgb)

      // Grade in linear light, before the tone curve.
      c.mulAssign(vec3(g.temperature.mul(0.12).add(1), 1, g.temperature.mul(-0.12).add(1)))
      const l = luminance(c)
      const tone = l.div(l.add(0.35))
      const split3 = mix(g.shadows.div(max(luminance(g.shadows), 0.02)), g.highlights.div(max(luminance(g.highlights), 0.02)), tone)
      c.assign(mix(c, c.mul(split3), g.splitTone))
      c.assign(pow(max(c, 0).div(0.18), vec3(g.contrast)).mul(0.18))
      const l2 = luminance(c)
      const chroma = max(c.r, max(c.g, c.b))
        .sub(min(c.r, min(c.g, c.b)))
        .div(max(max(c.r, max(c.g, c.b)), 1e-4))
      const sat = g.saturation.add(g.vibrance.mul(chroma.oneMinus())).mul(s.desaturate.oneMinus())
      c.assign(max(mix(vec3(l2), c, sat), 0))

      const mapped = vec3(0).toVar()
      If(this.toneMap.equal(1), () => {
        mapped.assign(agxToneMapping(c, float(1.15)))
      })
        .ElseIf(this.toneMap.equal(2), () => {
          mapped.assign(acesFilmicToneMapping(c, float(1)))
        })
        .Else(() => {
          mapped.assign(softToneMap(c))
        })
      const o = sRGBTransferOETF(clamp(mapped, 0, 1)).toVar()

      // Screen effects, in display space.
      If(s.speedLines.greaterThan(0.001), () => {
        const p = away.mul(vec2(screenSize.x.div(screenSize.y), 1))
        const a = atan(p.y, p.x)
        const cell = a.mul(38).add(this.time.mul(24).floor().mul(7.7))
        const n = fract(sin(cell.floor().mul(12.9898)).mul(43758.5453))
        const thin = smoothstep(0.5, 0.0, abs(fract(cell).sub(0.5)))
        const reach = smoothstep(n.mul(0.35).add(0.3), n.mul(0.3).add(0.75), length(p))
        o.assign(mix(o, vec3(1), step(0.55, n).mul(thin).mul(reach).mul(s.speedLines).mul(0.7)))
      })
      const vig = smoothstep(0.25, 0.95, length(uv.sub(0.5)).mul(1.25))
      o.assign(mix(o, s.vignetteColor, saturate(vig.mul(g.vignette.add(s.vignetteExtra)))))
      If(s.impact.greaterThan(0.001), () => {
        const ink = smoothstep(0.32, 0.4, luminance(o))
        o.assign(mix(o, vec3(mix(ink, ink.oneMinus(), s.impactInvert)), s.impact))
      })
      o.assign(mix(o, s.flashColor, s.flash))
      const noise = fract(sin(dot(uv.mul(screenSize), vec2(12.9898, 78.233)).add(this.time.mul(91.7))).mul(43758.5453)).sub(0.5)
      o.addAssign(noise.mul(g.grain))
      o.assign(mix(o, s.fadeColor, s.fade))
      const bar = s.letterbox.mul(0.12)
      o.mulAssign(step(bar, uv.y).mul(step(uv.y, bar.oneMinus())))
      return vec4(o, 1)
    })()

    let ldr: N = final
    const debug = this.debug && views[this.debug]
    if (debug) ldr = vec4(debug, 1)
    else if (q.aa === 'fxaa') ldr = fxaa(full(final))
    else if (q.aa === 'smaa') {
      ldr = smaa(full(final))
      this.owned.push(ldr)
    }
    this.pipeline.outputNode = ldr
    this.pipeline.needsUpdate = true
  }
}

/** Order matches the tone map switch in the shader. */
const TONE_MAPS: GradeProfile['toneMap'][] = ['soft', 'agx', 'aces']

/** Holds midtones and hue, and rolls bright colors off gently toward white. Suits painted looks. */
const softToneMap = Fn(([c]: [N]) => {
  const x = c.mul(0.92)
  const curve = (v: N) => v.mul(v.mul(1.1).add(0.24)).div(v.mul(v.mul(1.02).add(0.72)).add(0.13))
  const peak = max(x.r, max(x.g, x.b))
  const top = curve(peak)
  const byChannel = vec3(curve(x.r), curve(x.g), curve(x.b))
  const byPeak = x.mul(top.div(max(peak, 1e-4)))
  // Curving each channel alone turns a bright orange into acid yellow, so mostly keep the hue
  // and fade to white by how much brightness was squeezed out, the way film does.
  const white = float(1).sub(float(1).div(max(peak.sub(top), 0).mul(0.3).add(1)))
  return mix(mix(byPeak, byChannel, smoothstep(0.3, 2.5, peak).mul(0.25).add(0.35)), vec3(top), white)
})

export interface StageContext {
  scenePass: any
  colorTex: N
  depthTex: N
  normalTex: N
  /** View-space normal at a uv: `normalAt.sample(uv)`. */
  normalAt: N
  /** Light that things give off. Where the sky shows, alpha is 1 plus its brightness, less whatever effects cover; elsewhere it's 1. */
  emissiveTex: N
  velocityTex: N | null
  viewZ: N
  /** The scene camera's matrices, and helpers to turn depth into positions. */
  view: ViewUniforms
  camera: THREE.PerspectiveCamera
  scene: THREE.Scene
  quality: Quality
}
export type StageBuilder = (hdr: N, ctx: StageContext) => N | undefined
