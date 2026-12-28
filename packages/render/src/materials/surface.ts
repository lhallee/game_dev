import * as THREE from 'three/webgpu'
import { overhead } from '../canopy.ts'
import { type PlanarReflection, planarShare } from '../reflection.ts'
import type { SunShadow } from '../sky/sun-shadow.ts'
import type { StyleProfile } from '../style.ts'
import {
  alphaT,
  clamp,
  diffuseColor,
  dot,
  exp,
  F_Schlick,
  float,
  length,
  luminance,
  max,
  metalness,
  mix,
  type N,
  normalView,
  normalWorld,
  positionView,
  positionViewDirection,
  positionWorld,
  pow,
  property,
  roughness,
  saturate,
  smoothstep,
  specularColor,
  sqrt,
  TBNViewMatrix,
  uniform,
  vec3,
} from '../tsl.ts'

/** Style dials as shader inputs, shared by every surface so a style can change while the game runs. */
export const styleUniforms = {
  cel: uniform(0.55),
  rampSoftness: uniform(0.35),
  shadowTint: uniform(new THREE.Color('#5a6fae')),
  shadowTintAmount: uniform(0.35),
  specularCel: uniform(0.5),
  rimStrength: uniform(0.55),
  rimPower: uniform(3.2),
  rimColor: uniform(new THREE.Color('#fff3dc')),
  /** Strength of the key light, to tell shadow from unlit. Set by the render service. */
  keyLuminance: uniform(4),
}

export function applyStyleUniforms(s: StyleProfile) {
  const u = styleUniforms
  u.cel.value = s.cel
  u.rampSoftness.value = s.rampSoftness
  u.shadowTint.value.set(s.shadowTint)
  // Keep the tint's hue and drop its darkness; the shadow supplies that.
  const c = u.shadowTint.value as THREE.Color
  c.multiplyScalar(1 / Math.max(1e-3, c.r * 0.3 + c.g * 0.5 + c.b * 0.2))
  u.shadowTintAmount.value = s.shadowTintAmount
  u.specularCel.value = s.specularCel
  u.rimStrength.value = s.rim.strength
  u.rimPower.value = s.rim.power
  u.rimColor.value.set(s.rim.color)
}

/** 1 on surfaces that ink lines must leave alone. See `SurfaceTraits.ink`. */
export const inkless: N = property('float', 'Inkless')

/** The key light without its shadow, and all of the sky's light together, for light that travels through things. The render service sets them. */
export const surfaceSun: { shadow: SunShadow | null; color: N; direction: N; sky: N } = {
  shadow: null,
  color: uniform(new THREE.Color(0, 0, 0)),
  direction: uniform(new THREE.Vector3(0, 1, 0)),
  sky: uniform(new THREE.Color(0, 0, 0)),
}

const lampSizes = new WeakMap<THREE.Light, N>()

/**
 * Radius of a lamp's source in meters. Set its `value` for lamps larger than a
 * candle. Smooth things mirror the source, so a strong light that is small shows
 * up in water and wet stone as a spark, brighter than the lamp itself.
 */
export function lampSize(light: THREE.Light): { value: number } {
  let size = lampSizes.get(light)
  if (!size) lampSizes.set(light, (size = uniform(0.06)))
  return size
}

/** Combed fibers: hair, fur, silk, a horse's tail. They shine in a ring across the strands instead of a spot. */
export interface Strands {
  /** Direction the fibers run, in view space. Leave it out if the texture's V axis runs along them. */
  along?: N
  /** Slides the ring along the strand, about -0.3..0.3. Give it noise that changes from lock to lock, so the ring breaks up. */
  shift?: N
  /** Color of the second, wider ring. Defaults to a brighter version of the surface color. */
  tint?: N
  /** Sharpness of the ring. 40 is dry hair, 200 is wet or polished. */
  gloss?: number
  strength?: number
}

/** How a surface answers light, beyond color and roughness. */
export interface SurfaceTraits {
  /** Bright edge facing away from the viewer. 1 for characters, 0 for ground. */
  rim?: number
  /** Light passing through from behind, as a color: leaves, cloth, ears. */
  translucency?: N
  /** The sky's light passing through from above, as a color: leaves seen from below, an awning. */
  skylight?: N
  /**
   * Light that enters, wanders, and comes out nearby, as a color: skin, wax,
   * snow, jade. It softens shadow edges, and thin parts glow against the sun.
   */
  scatter?: N
  /** How far that light travels inside, in meters. Skin 0.008, wax 0.03, jade 0.05, snow 0.15. */
  scatterDepth?: number
  strands?: Strands
  /** Overrides the style's cel amount for this surface, 0..1. */
  cel?: number
  /** Lets light wrap past the terminator, 0..1. Softens foliage and fur. */
  wrap?: number
  /** Where no lamp and no sun can reach, 0..1: under a lock of hair, in a seam. Shadow maps are too coarse to see such gaps. */
  covered?: N
  /** A planar mirror for still water, ice, and polished floors. Make one with `render.addMirror(mesh)`. */
  mirror?: PlanarReflection
  /** False keeps ink lines off it, in styles that draw them. For grass and other fine things, where lines are only noise. */
  ink?: boolean
}

// three's types don't cover the lighting model's internals, so describe the parts we build on.
const PhysicalModel = THREE.PhysicalLightingModel as unknown as new (
  ...flags: boolean[]
) => {
  start(builder: any): void
  direct(data: DirectLight, builder: any): void
  indirectDiffuse(builder: any): void
  indirectSpecular(builder: any): void
  finish(builder: any): void
}
interface DirectLight {
  lightDirection: N
  lightColor: N
  reflectedLight: any
  lightNode?: {
    light?: THREE.Light & { isDirectionalLight?: boolean; isPointLight?: boolean; isSpotLight?: boolean }
    /** From the surface to the light, in view space. */
    getLightVector(builder: any): N
  }
}

class SurfaceLightingModel extends PhysicalModel {
  traits: SurfaceTraits
  lit: N = null
  private readonly brushed: boolean
  constructor(flags: boolean[], traits: SurfaceTraits) {
    super(...flags)
    this.brushed = flags[3]
    this.traits = traits
  }

  override start(builder: any) {
    this.lit = float(0).toVar('surfaceLit')
    if (this.traits.ink === false) inkless.assign(1)
    super.start(builder)
  }

  override direct(from: DirectLight, builder: any) {
    const { covered } = this.traits
    const data = covered ? { ...from, lightColor: from.lightColor.mul(covered.oneMinus()) } : from
    const { lightDirection: L, lightColor, reflectedLight } = data
    const s = styleUniforms
    const { rim = 0.25, translucency, scatter, strands, wrap = 0 } = this.traits
    const cel = this.traits.cel === undefined ? s.cel : float(this.traits.cel)
    const V = positionViewDirection
    const NdL = dot(normalView, L)

    // Blend between physical falloff and a painted ramp.
    const soft = s.rampSoftness
    const falloff = (x: N) => mix(clamp(x, 0, 1), smoothstep(soft.mul(-0.12), soft.mul(0.88).add(0.02), x).mul(0.86), cel)
    const amount = falloff(wrap > 0 ? NdL.add(wrap).div(1 + wrap) : NdL).toVar()
    const share = saturate(luminance(lightColor).div(max(s.keyLuminance, 1e-3))).toVar()
    this.lit.assign(max(this.lit, amount.mul(share)))

    // Light under the surface reaches past the shadow edge, and the colors that travel farthest reach farthest.
    let light = lightColor.mul(amount)
    if (scatter) {
      const reach = scatter.mul(0.55)
      const each = vec3(
        falloff(NdL.add(reach.x).div(reach.x.add(1))),
        falloff(NdL.add(reach.y).div(reach.y.add(1))),
        falloff(NdL.add(reach.z).div(reach.z.add(1))),
      )
      light = lightColor.mul(each)
      if (data.lightNode?.light?.isDirectionalLight) {
        const edge = max(share, 1e-3)
        light = light.mul(
          pow(vec3(edge), vec3(1).div(scatter.mul(1.4).add(1)))
            .div(edge)
            .min(4),
        )
      }
    }
    if (translucency) {
      // Looking straight at the sun through cloth is bright, but never brighter than all of the light coming through.
      const through = saturate(NdL.negate())
        .mul(0.65)
        .add(pow(saturate(dot(V, L.negate())), 5).mul(0.9))
        .min(1)
      reflectedLight.directDiffuse.addAssign(
        lightColor
          .mul(translucency)
          .mul(through)
          .mul(1 / Math.PI),
      )
    }

    // The base class multiplies by N.L itself, so hand it light scaled to our ramp for diffuse.
    const H = L.add(V).normalize()
    const F = F_Schlick({ f0: specularColor, f90: float(1), dotVH: clamp(dot(V, H), 0, 1) })
    reflectedLight.directDiffuse.addAssign(
      light
        .mul(diffuseColor.rgb)
        .mul(metalness.oneMinus())
        .mul(1 / Math.PI)
        .mul(F.oneMinus()),
    )

    // Let the physical model produce its highlights, clearcoat, sheen, and anisotropy.
    const before = reflectedLight.directDiffuse.toVar()
    const specBefore = reflectedLight.directSpecular.toVar()
    const own = roughness.toVar()
    const ball = this.ballOf(data, builder)
    if (ball) roughness.assign(sqrt(max(own, 0.045).pow2().add(ball).min(1)))
    super.direct(data, builder)
    const blunt = max(roughness, 0.045).toVar()
    if (ball) roughness.assign(own)
    reflectedLight.directDiffuse.assign(before)
    let spec = reflectedLight.directSpecular.sub(specBefore).toVar()
    const graphic = s.specularCel.mul(cel)
    if (strands) spec = this.ring(strands, H, amount, lightColor, graphic)
    else {
      // A graphic highlight keeps the energy but gives it an edge, at a fixed share of the brightest it could be.
      // Brushed surfaces spread the same light over a streak, so their brightest is dimmer.
      const across = blunt.pow2()
      const wide = this.brushed ? max(alphaT, across) : across
      const peak = float(1 / (4 * Math.PI)).div(across.mul(wide))
      const level = luminance(spec).div(
        max(
          luminance(lightColor)
            .mul(peak)
            .mul(max(luminance(specularColor), 0.02)),
          1e-5,
        ),
      )
      // On rough ground the highlight is as wide as the ground itself, so its edge would be a line across the scene.
      const crisp = smoothstep(0.85, 0.5, blunt)
      spec = mix(spec, spec.mul(smoothstep(0.05, 0.16, level).mul(1.25)), graphic.mul(crisp))
    }
    reflectedLight.directSpecular.assign(specBefore.add(spec))

    if (rim > 0) {
      const fres = pow(clamp(dot(normalView, V), 0, 1).oneMinus(), s.rimPower)
      const behind = saturate(dot(V, L).negate().mul(0.6).add(0.55))
      const side = smoothstep(-0.35, 0.45, NdL)
      reflectedLight.directSpecular.addAssign(
        lightColor
          .mul(s.rimColor)
          .mul(fres)
          .mul(behind)
          .mul(side)
          .mul(s.rimStrength)
          .mul(rim * 0.42),
      )
    }
  }

  /** How much a lamp's size widens its highlight, seen from here. Nothing for the sun, which is too far to matter. */
  private ballOf(data: DirectLight, builder: any): N | null {
    const light = data.lightNode?.light
    if (!data.lightNode || !(light?.isPointLight || light?.isSpotLight)) return null
    return (lampSize(light) as N).div(max(length(data.lightNode.getLightVector(builder)), 1e-3).mul(2))
  }

  /**
   * Two rings around combed fibers: a sharp one the color of the light, and a
   * wider one, farther from the root, that has passed through the strand.
   */
  private ring(f: Strands, H: N, amount: N, lightColor: N, graphic: N): N {
    const along = f.along ?? TBNViewMatrix[1]
    const shift = f.shift ?? float(0)
    const gloss = f.gloss ?? 90
    const lobe = (offset: number, sharp: number, from: number) => {
      const t = along.add(normalView.mul(shift.add(offset))).normalize()
      const d = dot(t, H)
      const v = pow(sqrt(max(float(1).sub(d.mul(d)), 0)), sharp).mul(smoothstep(-1, 0, d))
      return mix(v, smoothstep(from, from + 0.12, v), graphic)
    }
    const facing = amount
      .mul(0.8)
      .add(0.2)
      .mul(smoothstep(0, 0.3, dot(normalView, positionViewDirection)))
    const tint = f.tint ?? diffuseColor.rgb.mul(1.6).add(0.03)
    const first = lobe(0.06, gloss, 0.45).mul(0.16)
    const second = tint.mul(lobe(-0.12, gloss * 0.22, 0.5)).mul(0.24)
    return lightColor
      .mul(second.add(first))
      .mul(facing)
      .mul(f.strength ?? 1)
  }

  /** Sunlight that entered on the far side and comes out here. */
  override finish(builder: any) {
    const { scatter, scatterDepth = 0.03 } = this.traits
    const { shadow, color, direction } = surfaceSun
    if (scatter && shadow) {
      const depth = shadow.thickness(positionWorld.sub(normalWorld.mul(0.004)), positionView.z.negate(), scatterDepth * 1.4)
      const left = exp(depth.div(scatter.mul(scatterDepth).max(1e-4)).negate())
      // Skip the side that faces the sun. Its light is already counted.
      const away = smoothstep(0.25, -0.2, dot(normalWorld, direction))
      builder.context.outgoingLight.addAssign(
        color
          .mul(left)
          .mul(away)
          .mul(diffuseColor.rgb.mul(0.7).add(scatter.mul(0.3)))
          .mul(0.75 / Math.PI),
      )
    }
    super.finish(builder)
  }

  override indirectDiffuse(builder: any) {
    const { reflectedLight } = builder.context
    const before = reflectedLight.indirectDiffuse.toVar()
    super.indirectDiffuse(builder)
    const added = reflectedLight.indirectDiffuse.sub(before)
    const s = styleUniforms
    // Shade is blue because the sky is. Under leaves it isn't.
    const tint = mix(vec3(1), s.shadowTint, s.shadowTintAmount.mul(this.lit.oneMinus().clamp(0, 1)).mul(overhead.y))
    const { skylight } = this.traits
    const through = skylight ? added.mul(tint).add(surfaceSun.sky.mul(skylight).mul(1 / Math.PI)) : added.mul(tint)
    reflectedLight.indirectDiffuse.assign(before.add(through.mul(overhead.rgb)))
  }

  override indirectSpecular(builder: any) {
    const { mirror } = this.traits
    const { radiance } = builder.context
    radiance.mulAssign(overhead.rgb)
    if (mirror) {
      const seen = mirror.sample(normalView, roughness).toVar()
      radiance.assign(mix(radiance, seen.rgb, seen.a))
      planarShare.assign(seen.a)
    }
    super.indirectSpecular(builder)
  }
}

const strandKey = (f?: Strands) => (f ? [f.along?.id, f.shift?.id, f.tint?.id, f.gloss, f.strength].join() : '')

/**
 * The factory's standard material. PBR inputs, stylized response.
 * Set nodes on it as on any MeshPhysicalNodeMaterial, plus `traits`.
 *
 * Leaves and grass that borrow the normals of a crown or the ground need
 * `material.normalNode = normalViewGeometry`. Otherwise three turns the normal
 * around on the back of every double-sided face, and half of them go dark.
 */
export class SurfaceMaterial extends THREE.MeshPhysicalNodeMaterial {
  traits: SurfaceTraits
  constructor(params: THREE.MeshPhysicalNodeMaterialParameters & { traits?: SurfaceTraits } = {}) {
    const { traits = {}, ...rest } = params
    super(rest)
    this.traits = traits
    // Shadow maps normally hold the far side of things. To know how thick something is, they need the side facing the sun.
    if (traits.scatter && this.side === THREE.FrontSide && rest.shadowSide === undefined) this.shadowSide = THREE.FrontSide
  }
  override setupLightingModel(): any {
    const m = this as any
    return new SurfaceLightingModel(
      [
        m.useClearcoat,
        m.useSheen,
        m.useIridescence,
        m.useAnisotropy,
        m.useTransmission,
        m.useDispersion,
        m.useRetroreflection,
        m.useDiffuseRoughness,
      ].map(Boolean),
      this.traits,
    )
  }
  override customProgramCacheKey(): any {
    const t = this.traits
    return `${super.customProgramCacheKey()}|${t.rim}|${t.cel}|${t.wrap}|${t.translucency?.id}|${t.skylight?.id}|${t.covered?.id}|${t.scatter?.id}|${t.scatterDepth}|${t.mirror?.target.texture.id}|${strandKey(t.strands)}|${t.ink}`
  }
  override copy(source: this): this {
    super.copy(source as any)
    this.traits = source.traits
    return this
  }
}
