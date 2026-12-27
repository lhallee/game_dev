import * as THREE from 'three/webgpu'
import type { StyleProfile } from '../style.ts'
import {
  BRDF_GGX,
  clamp,
  diffuseColor,
  dot,
  F_Schlick,
  float,
  luminance,
  max,
  metalness,
  mix,
  type N,
  normalView,
  positionViewDirection,
  pow,
  roughness,
  saturate,
  smoothstep,
  specularColor,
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

/** How a surface answers light, beyond color and roughness. */
export interface SurfaceTraits {
  /** Bright edge facing away from the viewer. 1 for characters, 0 for ground. */
  rim?: number
  /** Light passing through from behind, as a color: leaves, cloth, ears. */
  translucency?: N
  /** Light bleeding past the shadow edge, as a color: skin, wax, snow. */
  scatter?: N
  /** Overrides the style's cel amount for this surface, 0..1. */
  cel?: number
  /** Lets light wrap past the terminator, 0..1. Softens foliage and fur. */
  wrap?: number
}

// three's types don't cover the lighting model's internals, so describe the parts we build on.
const PhysicalModel = THREE.PhysicalLightingModel as unknown as new (
  ...flags: boolean[]
) => {
  start(builder: any): void
  direct(data: DirectLight, builder: any): void
  indirectDiffuse(builder: any): void
}
interface DirectLight {
  lightDirection: N
  lightColor: N
  reflectedLight: any
}

class SurfaceLightingModel extends PhysicalModel {
  traits: SurfaceTraits
  lit: N = null
  constructor(flags: boolean[], traits: SurfaceTraits) {
    super(...flags)
    this.traits = traits
  }

  override start(builder: any) {
    this.lit = float(0).toVar('surfaceLit')
    super.start(builder)
  }

  override direct(data: DirectLight, builder: any) {
    const { lightDirection: L, lightColor, reflectedLight } = data
    const s = styleUniforms
    const { rim = 0.25, translucency, scatter, wrap = 0 } = this.traits
    const cel = this.traits.cel === undefined ? s.cel : float(this.traits.cel)
    const V = positionViewDirection
    const NdL = dot(normalView, L)

    // Blend between physical falloff and a painted ramp.
    const wrapped = wrap > 0 ? NdL.add(wrap).div(1 + wrap) : NdL
    const soft = s.rampSoftness
    const ramp = smoothstep(soft.mul(-0.12), soft.mul(0.88).add(0.02), wrapped).mul(0.86)
    const amount = mix(clamp(wrapped, 0, 1), ramp, cel).toVar()
    const share = luminance(lightColor).div(max(s.keyLuminance, 1e-3))
    this.lit.assign(max(this.lit, amount.mul(saturate(share))))

    if (scatter) {
      const band = smoothstep(-0.35, 0.12, NdL)
        .sub(smoothstep(-0.02, 0.55, NdL))
        .max(0)
      reflectedLight.directDiffuse.addAssign(lightColor.mul(scatter).mul(diffuseColor.rgb).mul(band).mul(0.32))
    }
    if (translucency) {
      const through = saturate(NdL.negate())
        .mul(0.65)
        .add(pow(saturate(dot(V, L.negate())), 5).mul(0.9))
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
    const irradiance = lightColor.mul(amount)
    reflectedLight.directDiffuse.addAssign(
      irradiance
        .mul(diffuseColor.rgb)
        .mul(metalness.oneMinus())
        .mul(1 / Math.PI)
        .mul(F.oneMinus()),
    )

    // Let the physical model produce its highlights, clearcoat, sheen, and anisotropy.
    const before = reflectedLight.directDiffuse.toVar()
    const specBefore = reflectedLight.directSpecular.toVar()
    super.direct(data, builder)
    reflectedLight.directDiffuse.assign(before)
    const spec = reflectedLight.directSpecular.sub(specBefore).toVar()
    // A graphic highlight keeps the energy but gives it an edge.
    const peak = BRDF_GGX({ lightDirection: normalView, f0: vec3(1), f90: float(1), roughness }).x
    const level = luminance(spec).div(max(luminance(lightColor).mul(peak), 1e-4))
    const crisp = spec.mul(smoothstep(0.05, 0.16, level).mul(1.25))
    reflectedLight.directSpecular.assign(specBefore.add(mix(spec, crisp, s.specularCel.mul(cel))))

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

  override indirectDiffuse(builder: any) {
    const { reflectedLight } = builder.context
    const before = reflectedLight.indirectDiffuse.toVar()
    super.indirectDiffuse(builder)
    const added = reflectedLight.indirectDiffuse.sub(before)
    const s = styleUniforms
    const tint = mix(vec3(1), s.shadowTint, s.shadowTintAmount.mul(this.lit.oneMinus().clamp(0, 1)))
    reflectedLight.indirectDiffuse.assign(before.add(added.mul(tint)))
  }
}

/**
 * The factory's standard material. PBR inputs, stylized response.
 * Set nodes on it as on any MeshPhysicalNodeMaterial, plus `traits`.
 */
export class SurfaceMaterial extends THREE.MeshPhysicalNodeMaterial {
  traits: SurfaceTraits
  constructor(params: THREE.MeshPhysicalNodeMaterialParameters & { traits?: SurfaceTraits } = {}) {
    const { traits = {}, ...rest } = params
    super(rest)
    this.traits = traits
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
    return `${super.customProgramCacheKey()}|${t.rim}|${t.cel}|${t.wrap}|${t.translucency?.id}|${t.scatter?.id}`
  }
  override copy(source: this): this {
    super.copy(source as any)
    this.traits = source.traits
    return this
  }
}
