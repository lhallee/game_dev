import { aerialPerspective, type Environment, packNormal } from '@gf/render'
import {
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  cross,
  dot,
  Fn,
  float,
  floor,
  max,
  mrt,
  type N,
  normalize,
  normalView,
  positionPrevious,
  positionView,
  screenUV,
  smoothstep,
  texture,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
  velocity,
  viewportDepthTexture,
  viewportTexture,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { LUT_WIDTH, type PaletteTable } from './palette.ts'
import type { RuneInputs } from './shapes/rune.ts'

/** Rotate a vector by a quaternion. */
export const rotateBy = (v: N, q: N): N => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2))

/** Noise values bunch around the middle. Spread them over 0..1, so a rising threshold eats a pattern at a steady rate. */
export const even = (noise: N, low = 0.3, high = 0.7): N =>
  noise
    .sub(low)
    .div(high - low)
    .clamp(0, 1)

/** A value computed per vertex that stays constant across each triangle. */
export const flat = (n: N): N => varying(n).setInterpolation('flat')

/**
 * What every effect shader needs from the scene: colors that hold up at noon
 * and at midnight, distance to whatever is behind, and the air in between.
 */
export class Shade {
  readonly env: Environment
  /** Game time for effects. Stops during hit stop. Wraps, so use it only for scrolling patterns. */
  readonly time: N = uniform(0)
  /** One over the camera's exposure. Glow is authored as it should look on screen, whatever the light level. */
  readonly display: N = uniform(1)
  readonly runes: RuneInputs
  private readonly lut: THREE.Texture
  private readonly rows: number
  /** One node for every material: each separate one would copy the whole depth buffer again. */
  private readonly depthNode: N
  /** The image drawn so far, for bending what's behind something. Copied only in frames that use it. */
  readonly screenCopy: N
  /** The effects' own lights, so smoke glows beside fire. Position relative to the origin, then 1 / reach². */
  readonly lampAt: THREE.Vector4[]
  /** Color times brightness one meter away, then the distance squared below which it stops getting brighter. */
  readonly lampColor: THREE.Vector4[]
  /** Both of the above in one buffer: a vertex shader may read only 12. */
  private readonly lamps: N

  constructor(env: Environment, palettes: PaletteTable, runes: RuneInputs, lamps = 4) {
    this.lampAt = Array.from({ length: lamps }, () => new THREE.Vector4())
    this.lampColor = Array.from({ length: lamps }, () => new THREE.Vector4(0, 0, 0, 1))
    this.lamps = uniformArray([...this.lampAt, ...this.lampColor], 'vec4')
    this.env = env
    this.runes = runes
    this.lut = palettes.texture
    this.rows = palettes.rows
    const copy = new THREE.DepthTexture(1, 1)
    copy.type = THREE.FloatType
    this.depthNode = (viewportDepthTexture as N)(screenUV, null, copy)
    const image = new THREE.FramebufferTexture(1, 1)
    image.type = THREE.HalfFloatType
    image.minFilter = image.magFilter = THREE.LinearFilter
    this.screenCopy = (viewportTexture as N)(screenUV, null, image)
  }

  /** Look up a glow color. `heat` runs from 0 (white-hot core) to 1 (dark rim). */
  glow(row: N, heat: N): N {
    const u = clamp(heat, 0, 1)
      .mul((LUT_WIDTH - 1) / LUT_WIDTH)
      .add(0.5 / LUT_WIDTH)
    return texture(this.lut, vec2(u, float(row).add(0.5).div(this.rows)))
      .level(0)
      .rgb.mul(this.display)
  }

  /** The same color as a surface tint, for things lit by the sun instead of glowing. */
  tint(row: N, heat: N): N {
    const c = this.glow(row, heat).div(this.display)
    return c.div(max(max(c.x, max(c.y, c.z)), 1)).min(0.9)
  }

  /** Meters from the camera, along its view axis, to the solid surface behind this pixel. */
  behind(): N {
    const d = this.depthNode.x
    // Depth is reversed: 1 is near, 0 is far.
    return cameraNear.mul(cameraFar).div(d.mul(cameraFar.sub(cameraNear)).add(cameraNear))
  }

  /** 0 where a surface cuts through this pixel, rising to 1 over `meters`. Hides hard intersections. */
  soft(meters: N): N {
    return clamp(
      this.behind()
        .add(positionView.z)
        .div(max(float(meters), 0.001)),
      0,
      1,
    )
  }

  /** Haze between the camera and a point. Computed per vertex; apply with `throughAir`. */
  air(pos: N): { through: N; added: N } {
    const added = varying(aerialPerspective(this.env, vec3(0), pos, cameraPosition))
    const through = varying(
      aerialPerspective(this.env, vec3(1), pos, cameraPosition).sub(aerialPerspective(this.env, vec3(0), pos, cameraPosition)),
    )
    return { through, added }
  }

  /** Light arriving at a vertex from the effects' own lights: how much, and mostly from where. */
  private lampLight(pos: N): { sum: N; from: N } {
    let sum: N = vec3(0)
    let from: N = vec3(0)
    for (let i = 0; i < this.lampAt.length; i++) {
      const p = this.lamps.element(i)
      const c = this.lamps.element(this.lampAt.length + i)
      const to = p.xyz.sub(pos)
      const d2 = dot(to, to)
      const x = d2.mul(p.w)
      const e = c.xyz.mul(x.mul(x).oneMinus().max(0).pow(2).div(d2.max(c.w)))
      sum = sum.add(e)
      from = from.add(to.div(d2.max(1e-4).sqrt()).mul(dot(e, vec3(1))))
    }
    const total = dot(sum, vec3(1))
    // Leaves room at the top, so smoke beside a blast keeps its shape.
    return { sum: varying(sum.div(total.div(this.display.mul(2.4)).add(1))), from: varying(from.div(total.max(1e-5))) }
  }

  /**
   * Light a matte surface: sky from above, sun with a soft two-tone edge, and
   * the effects' own lights if you pass the vertex position. `hard` is how
   * firm that edge is: 0 for dust and smoke, which light passes through.
   * Returns radiance.
   */
  lit(albedo: N, normal: N, wrap = 0.35, pos?: N, hard: N | number = 1): N {
    const u = this.env.u
    const nl = normal.dot(u.keyDir)
    const line = float(hard).mul(0.45)
    const sun = smoothstep(-wrap, 0.45, nl)
      .mul(line.oneMinus())
      .add(smoothstep(0.1, 0.24, nl).mul(line))
    const sky = normal.y.mul(0.3).add(0.75)
    const day = albedo.mul(u.ambient.mul(sky).add(u.keyColor.mul(sun))).mul(1 / Math.PI)
    if (!pos) return day
    const lamp = this.lampLight(pos)
    return day.add(albedo.mul(lamp.sum).mul(smoothstep(-0.9, 0.9, normal.dot(lamp.from))))
  }
}

/** One layer of the sprite sheet out of those in `packed` (see `packSprites`), chosen by `roll`, 0..1. */
export function pickSprite(packed: N, count: N, roll: N): N {
  const k = floor(roll.mul(count)).min(count.sub(1))
  const unit = k.lessThan(0.5).select(1, k.lessThan(1.5).select(64, k.lessThan(2.5).select(4096, 262144)))
  return floor(packed.div(unit)).mod(64)
}

export interface FxMaterialOptions {
  name: string
  /** Vertex position in shader world space. */
  position: N
  /** Light added to the image, already multiplied by coverage. */
  color: N
  /** How much of the background it hides: 0 only adds light, 1 is opaque. */
  alpha: N
  side?: THREE.Side
  depthTest?: boolean
  /** Fade into the distance like everything else. On by default. */
  air?: boolean
}

/**
 * Material for anything that glows or drifts. It adds light and hides the
 * background by separate amounts, so one draw can hold both fire and smoke,
 * and it leaves the normals and motion of the scene behind it untouched.
 */
export function fxMaterial(shade: Shade, o: FxMaterialOptions): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial()
  m.name = `vfx:${o.name}`
  m.transparent = true
  m.depthWrite = false
  m.depthTest = o.depthTest ?? true
  m.side = o.side ?? THREE.DoubleSide
  m.forceSinglePass = true
  m.fog = false
  m.lights = false
  m.toneMapped = false
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.blendSrcAlpha = THREE.ZeroFactor
  m.blendDstAlpha = THREE.OneFactor
  m.positionNode = o.position
  const a = clamp(o.alpha, 0, 1)
  let rgb = max(o.color, 0)
  if (o.air !== false) {
    const { through, added } = shade.air(o.position)
    rgb = rgb.mul(through).add(added.mul(a))
  }
  m.outputNode = vec4(rgb, a)
  m.mrtNode = mrt({ normal: vec4(0), emissive: vec4(0, 0, 0, a), velocity: vec4(0) })
  return m
}

export interface SolidMaterialOptions {
  name: string
  position: N
  /** World-space normal, per vertex. */
  normal: N
  /** Radiance leaving the surface. Light it with `shade.lit`. */
  color: N
  /** True where the surface exists. Everything else is cut away, in shadows too. */
  mask?: N
}

/** Material for solid things with their own lighting: drawn with the scene, casting shadows, never blended. */
export function solidMaterial(o: SolidMaterialOptions): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial()
  m.name = `vfx:${o.name}`
  m.lights = false
  m.fog = true
  m.positionNode = still(o.position)
  m.normalNode = viewNormal(o.normal)
  m.colorNode = o.color
  if (o.mask) m.maskNode = o.mask
  return m
}

export interface PuffMaterialOptions extends Omit<FxMaterialOptions, 'side' | 'depthTest'> {
  /** World-space normal, per pixel. */
  normal: N
  /** Where its shadow is solid. */
  shadow: N
}

/**
 * Material for smoke and dust: blended, so its edges can be soft, but it hides
 * its own far side and everything drawn later behind it, as a solid would. Use
 * it in a `sorted` shape.
 */
export function puffMaterial(shade: Shade, o: PuffMaterialOptions): THREE.NodeMaterial {
  const m = fxMaterial(shade, { ...o, position: still(o.position), side: THREE.FrontSide })
  const a = clamp(o.alpha, 0, 1)
  const over = (v: N): N => vec4(v.mul(a), a)
  m.depthWrite = true
  m.maskNode = a.greaterThan(0.04)
  m.maskShadowNode = o.shadow
  m.normalNode = normalize(cameraViewMatrix.mul(vec4(o.normal, 0)).xyz)
  m.mrtNode = mrt({
    normal: over(vec3(packNormal(normalView), 1)),
    emissive: vec4(0, 0, 0, a),
    velocity: over(vec3((velocity as N).xy, 0)),
  })
  return m
}

/** Vertex position for a mesh placed by its shader. Motion vectors then follow the camera instead of the raw geometry. */
export const still = (position: N): N =>
  Fn(() => {
    const p = position.toVar()
    positionPrevious.assign(p)
    return p
  })()

/** World-space vertex normal to the per-pixel view-space one that materials expect. */
export const viewNormal = (n: N): N => varying(cameraViewMatrix.mul(vec4(n, 0)).xyz).normalize()
