import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import * as THREE from 'three/webgpu'
import type { Quality } from '../quality.ts'
import type { GradeProfile, StyleProfile } from '../style.ts'
import {
  abs,
  acesFilmicToneMapping,
  agxToneMapping,
  atan,
  clamp,
  convertToTexture,
  depthToViewZ,
  dot,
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
  packNormalToRGB,
  pass,
  pow,
  sample,
  saturate,
  screenSize,
  screenUV,
  sin,
  smoothstep,
  sRGBTransferOETF,
  step,
  uniform,
  unpackRGBToNormal,
  vec2,
  vec3,
  vec4,
  velocity,
} from '../tsl.ts'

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

/**
 * Turns the scene into the final image: ambient occlusion, ink lines, bloom,
 * screen effects, color grading, tone mapping, and antialiasing.
 *
 * Quality decides which stages exist; grading and effects are live uniforms.
 * Extra stages from other modules plug in through `addStage`.
 */
export class FramePipeline {
  readonly pipeline: THREE.RenderPipeline
  readonly screen: ScreenUniforms
  readonly grade: Record<
    | 'exposure'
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
    | 'aoStrength',
    N
  >
  /** The scene pass and its outputs, for stages that need depth, normals, or motion. */
  scenePass: any = null
  private stages: { name: string; order: number; build: StageBuilder }[] = []
  private toneMap: GradeProfile['toneMap'] = 'soft'
  private quality: Quality
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly time = uniform(0)
  // Fullscreen passes have their own camera, so the scene camera's range has to be passed in.
  private readonly near = uniform(0.1)
  private readonly far = uniform(1000)

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, quality: Quality) {
    this.scene = scene
    this.camera = camera
    this.quality = quality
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
    }
    this.build()
  }

  /** Insert a stage into the HDR image before bloom. Lower order runs first. Returns a function that removes it. */
  addStage(name: string, order: number, build: StageBuilder): () => void {
    this.stages.push({ name, order, build })
    this.stages.sort((a, b) => a.order - b.order)
    this.build()
    return () => {
      this.stages = this.stages.filter((s) => s.name !== name)
      this.build()
    }
  }

  setQuality(q: Quality) {
    this.quality = q
    this.build()
  }

  setStyle(s: StyleProfile) {
    this.setGrade(s.grade)
    const g = this.grade
    g.outlineWidth.value = s.outline.width
    g.outlineColor.value.set(s.outline.color)
    g.outlineOpacity.value = s.outline.opacity
    this.build()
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
    if (p.toneMap !== this.toneMap) {
      this.toneMap = p.toneMap
      this.build()
    }
  }

  render(realTime: number) {
    this.time.value = realTime % 1000
    this.near.value = this.camera.near
    this.far.value = this.camera.far
    this.pipeline.render()
  }

  private build() {
    const q = this.quality
    const g = this.grade
    const s = this.screen
    this.scenePass?.dispose?.()
    const scenePass = pass(this.scene, this.camera, { samples: 0 })
    this.scenePass = scenePass
    scenePass.setResolutionScale(q.renderScale)

    const needsVelocity = q.aa === 'traa' || q.motionBlur
    const outputs: Record<string, N> = { output, normal: packNormalToRGB(normalView), emissive: vec4(emissive, output.a) }
    if (needsVelocity) outputs.velocity = velocity
    scenePass.setMRT(mrt(outputs))
    scenePass.getTexture('normal').type = THREE.UnsignedByteType

    const colorTex = scenePass.getTextureNode('output')
    const depthTex = scenePass.getTextureNode('depth')
    const normalTex = scenePass.getTextureNode('normal')
    const emissiveTex = scenePass.getTextureNode('emissive')
    const velocityTex = needsVelocity ? scenePass.getTextureNode('velocity') : null
    const normalAt = sample((uv: N) => unpackRGBToNormal(normalTex.sample(uv)))
    const viewZ = scenePass.getViewZNode('depth')
    const ctx: StageContext = {
      scenePass,
      colorTex,
      depthTex,
      normalTex,
      normalAt,
      emissiveTex,
      velocityTex,
      viewZ,
      camera: this.camera,
      scene: this.scene,
      quality: q,
    }

    let hdr: N = colorTex
    if (q.ambientOcclusion) {
      const aoPass = ao(depthTex, normalAt as any, this.camera) as any
      aoPass.resolutionScale = 0.5
      aoPass.distanceExponent.value = 1
      aoPass.radius.value = 0.6
      const occ = aoPass.getTextureNode().sample(screenUV).r
      // Leave bright, directly lit pixels alone; occlusion belongs to ambient light.
      const lit = smoothstep(0.15, 1.6, luminance(colorTex.rgb).mul(g.exposure))
      const amount = mix(float(1), occ, g.aoStrength.mul(lit.mul(0.6).oneMinus()))
      // Tint occlusion instead of graying it.
      hdr = vec4(colorTex.rgb.mul(mix(vec3(amount), pow(vec3(amount), vec3(1.0, 0.94, 0.86)), 0.8)), colorTex.a)
    }

    for (const st of this.stages) hdr = st.build(hdr, ctx) ?? hdr

    // Shader functions build lazily. Capture the input, or `hdr` would refer to this stage's own output.
    const beforeInk = hdr
    hdr = Fn(() => {
      const c = vec4(beforeInk).toVar()
      If(g.outlineOpacity.greaterThan(0.001), () => {
        const px = g.outlineWidth.mul(screenSize.y.div(1080)).div(screenSize)
        const zAt = (o: N) =>
          depthToViewZ(depthTex.sample(screenUV.add(o)).r, this.near, this.far, this.camera)
            .negate()
            .div(this.far)
        const z = zAt(vec2(0, 0)).toVar()
        const o1 = vec2(px.x, px.y)
        const o2 = vec2(px.x.negate(), px.y)
        const dz = abs(zAt(o1).sub(zAt(o1.negate()))).add(abs(zAt(o2).sub(zAt(o2.negate()))))
        const n1 = normalAt.sample(screenUV.add(o1)).sub(normalAt.sample(screenUV.sub(o1)))
        const n2 = normalAt.sample(screenUV.add(o2)).sub(normalAt.sample(screenUV.sub(o2)))
        const dn = dot(n1, n1).add(dot(n2, n2))
        const edge = max(smoothstep(0.02, 0.08, dz.div(max(z, 1e-5))), smoothstep(0.35, 0.9, dn))
        // Distant lines clutter the picture, so let them fade.
        const near = smoothstep(0.05, 0.004, z)
        c.rgb.assign(mix(c.rgb, g.outlineColor.mul(luminance(c.rgb).mul(0.4).add(0.02)), edge.mul(near).mul(g.outlineOpacity)))
      })
      return c
    })()

    if (q.aa === 'traa' && velocityTex) {
      hdr = traa(convertToTexture(hdr) as any, depthTex, velocityTex, this.camera)
    }
    const hdrTex = convertToTexture(hdr) as any

    // Bloom from anything very bright, plus everything marked emissive.
    const source = Fn(() => {
      const c = hdrTex.sample(screenUV).rgb.mul(g.exposure)
      const over = max(luminance(c).sub(g.bloomThreshold), 0).div(max(luminance(c), 1e-3))
      const e = emissiveTex.sample(screenUV).rgb.mul(g.exposure)
      return vec4(min(c.mul(over).add(e.mul(0.6)), vec3(24)), 1)
    })()
    const bloomPass = bloom(source as any, 1, 0.5, 0) as any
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
      If(s.radialBlur.greaterThan(0.001), () => {
        const sum = c.toVar()
        Loop({ start: 1, end: 10 }, ({ i }: any) => {
          sum.addAssign(tap(away.mul(float(i).div(-10)).mul(s.radialBlur).mul(0.35)))
        })
        c.assign(sum.div(10))
      })
      c.mulAssign(g.exposure)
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

      const mapped =
        this.toneMap === 'aces'
          ? acesFilmicToneMapping(c, float(1))
          : this.toneMap === 'agx'
            ? agxToneMapping(c, float(1.15))
            : softToneMap(c)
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
    if (q.aa === 'fxaa') ldr = fxaa(convertToTexture(final) as any)
    else if (q.aa === 'smaa') ldr = smaa(convertToTexture(final) as any)
    this.pipeline.outputNode = ldr
    this.pipeline.needsUpdate = true
  }
}

/** Holds midtones and hue, and rolls bright colors off gently toward white. Suits painted looks. */
const softToneMap = Fn(([c]: [N]) => {
  const x = c.mul(0.92)
  const curve = (v: N) => v.mul(v.mul(1.1).add(0.24)).div(v.mul(v.mul(1.02).add(0.72)).add(0.13))
  const peak = max(x.r, max(x.g, x.b))
  const byChannel = vec3(curve(x.r), curve(x.g), curve(x.b))
  const byPeak = x.mul(curve(peak).div(max(peak, 1e-4)))
  return mix(byPeak, byChannel, smoothstep(0.3, 2.5, peak).mul(0.6).add(0.35))
})

export interface StageContext {
  scenePass: any
  colorTex: N
  depthTex: N
  normalTex: N
  /** View-space normal at a uv: `normalAt.sample(uv)`. */
  normalAt: N
  emissiveTex: N
  velocityTex: N | null
  viewZ: N
  camera: THREE.PerspectiveCamera
  scene: THREE.Scene
  quality: Quality
}
export type StageBuilder = (hdr: N, ctx: StageContext) => N | undefined
