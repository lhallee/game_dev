import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import { cloudShadow, henyey } from '../sky/clouds.ts'
import { opticalDepth } from '../sky/dome.ts'
import type { SunShadow } from '../sky/sun-shadow.ts'
import {
  atan,
  dot,
  exp,
  Fn,
  float,
  If,
  interleavedGradientNoise,
  Loop,
  max,
  min,
  type N,
  normalize,
  pow,
  rtt,
  screenCoordinate,
  screenSize,
  screenUV,
  smoothstep,
  sqrt,
  tan,
  uniform,
  uniformArray,
  vec2,
  vec4,
} from '../tsl.ts'
import { sameDepth, type ViewUniforms } from './view.ts'

/** Lights that can fill the air at once. The nearest and brightest win. */
export const MAX_GLOWS = 8
/** Sky pixels march this far. */
const HORIZON = 9000

export interface GlowOptions {
  /** How thick the air around the light is. 0.02 is smoky, 0.1 is a beam you could lean on. */
  strength?: number
  /** Meters at which the glow has faded out. Defaults to the light's own distance, or 12. */
  radius?: number
}

interface Glow {
  light: THREE.PointLight | THREE.SpotLight
  strength: number
  radius: number
}

/** Average light in the air along a ray past a point light, in closed form. */
export const airlight = (toLight: N, dir: N, dist: N): N => {
  const b = dot(toLight, dir)
  const h = sqrt(max(dot(toLight, toLight).sub(b.mul(b)), 1e-3))
  return atan(dist.sub(b).div(h))
    .add(atan(b.div(h)))
    .div(h)
}

/**
 * Light you can see in the air: sun shafts through trees, windows, and gaps in
 * the clouds, and halos around lamps and spells.
 *
 * A half-size pass finds how much of each view ray the sun reaches. The full-size
 * pass turns that into light using the exact amount of fog in front of each
 * pixel, so edges stay sharp even though the march is coarse.
 */
export class VolumetricLight {
  private readonly env: Environment
  private readonly view: ViewUniforms
  private readonly glows: Glow[] = []
  private readonly spots = uniformArray(Array.from({ length: MAX_GLOWS }, () => new THREE.Vector4()))
  private readonly colors = uniformArray(Array.from({ length: MAX_GLOWS }, () => new THREE.Vector4()))
  private readonly cones = uniformArray(Array.from({ length: MAX_GLOWS }, () => new THREE.Vector4()))
  private readonly count = uniform(0, 'int')
  private readonly frame = uniform(0)
  private passes: any[] = []

  constructor(env: Environment, view: ViewUniforms) {
    this.env = env
    this.view = view
  }

  /** Make a point or spot light glow in the air around it. Returns a function that stops it. */
  addGlow(light: THREE.PointLight | THREE.SpotLight, o: GlowOptions = {}): () => void {
    const g: Glow = { light, strength: o.strength ?? 0.03, radius: o.radius ?? (light.distance > 0 ? light.distance : 12) }
    this.glows.push(g)
    return () => {
      const i = this.glows.indexOf(g)
      if (i >= 0) this.glows.splice(i, 1)
    }
  }

  /** @internal */
  _update(frame: number, temporal: boolean, camera: THREE.Vector3) {
    this.frame.value = temporal ? frame % 32 : 0
    const seen = this.glows.filter((g) => g.light.intensity > 0 && isShown(g.light))
    if (seen.length > MAX_GLOWS) {
      const score = (g: Glow) => g.light.intensity / (1 + at.setFromMatrixPosition(g.light.matrixWorld).distanceToSquared(camera))
      seen.sort((a, b) => score(b) - score(a))
    }
    const n = Math.min(seen.length, MAX_GLOWS)
    this.count.value = n
    for (let i = 0; i < n; i++) {
      const { light, strength, radius } = seen[i]
      at.setFromMatrixPosition(light.matrixWorld)
      ;(this.spots.array[i] as THREE.Vector4).set(at.x, at.y, at.z, radius)
      const k = light.intensity * strength * (1 / (4 * Math.PI))
      const spot = light as THREE.SpotLight
      const isSpot = spot.isSpotLight === true
      ;(this.colors.array[i] as THREE.Vector4).set(
        light.color.r * k,
        light.color.g * k,
        light.color.b * k,
        isSpot ? Math.cos(spot.angle) : -2,
      )
      if (isSpot) {
        to.setFromMatrixPosition(spot.target.matrixWorld).sub(at).normalize()
        ;(this.cones.array[i] as THREE.Vector4).set(to.x, to.y, to.z, Math.cos(spot.angle * (1 - spot.penumbra)) + 1e-4)
      }
    }
  }

  /** Adds light in the air to the image. `steps` 0 skips the sun and keeps only the lamps. */
  build(hdr: N, depthTex: N, sun: SunShadow, steps: number): N {
    this.dispose()
    const { env, view } = this
    const u = env.u
    const fogHere = (y: N) => exp(max(y.sub(u.fogBase), u.fogHeight.mul(-2)).div(u.fogHeight).negate()).mul(u.fogDensity)
    let reach: N = null

    if (steps > 0) {
      const march = Fn(() => {
        const uv = screenUV
        const depth = depthTex.sample(uv).r
        const rayV = view.viewRay(uv).toVar()
        const ray = normalize(view.world.mul(vec4(rayV, 0)).xyz).toVar()
        const forward = rayV.z.negate()
        const linear = view.linear(depth).toVar()
        const dist = min(linear.div(forward), HORIZON).toVar()
        const jitter = interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238))).toVar()
        const near = min(dist, sun.reach.div(forward)).toVar()
        const sum = float(0).toVar()
        const weight = float(1e-6).toVar()
        const last = float(0).toVar()
        const from = view.position
        // Close up, where trees and windows cut the light: short steps through the shadow maps.
        Loop({ start: 0, end: steps, type: 'int', condition: '<' }, ({ i }: any) => {
          const t = near.mul(pow(float(i).add(jitter).div(steps), 1.5)).toVar()
          const p = from.add(ray.mul(t)).toVar()
          const w = fogHere(p.y)
            .add(u.dust)
            .mul(t.sub(last).max(0))
            .mul(exp(t.mul(-0.006)))
          sum.addAssign(sun.at(p, t.mul(forward)).mul(w))
          weight.addAssign(w)
          last.assign(t)
        })
        // Far away only clouds matter, so stride toward the horizon.
        const far = Math.max(4, Math.round(steps * 0.4))
        If(dist.greaterThan(near.add(1)), () => {
          Loop({ start: 0, end: far, type: 'int', condition: '<' }, ({ i }: any) => {
            const k = float(i).add(jitter).div(far)
            const t = near.mul(pow(dist.div(max(near, 1)), k)).toVar()
            const p = from.add(ray.mul(t))
            const w = fogHere(p.y)
              .mul(t.sub(last).max(0))
              .mul(exp(t.mul(-0.00025)))
            sum.addAssign(cloudShadow(env, p).mul(w))
            weight.addAssign(w)
            last.assign(t)
          })
        })
        return vec4(sum.div(weight), linear, 0, 1)
      })()
      const raw = rtt(march, null, null, {
        resolutionScale: 0.5,
        depthBuffer: false,
        type: THREE.HalfFloatType,
        format: THREE.RGFormat,
      } as any) as any
      raw.name = 'Light shafts'
      // The noise pattern averages out over any 3 by 3 block, so this small blur removes it exactly.
      const smooth = Fn(() => {
        const px = vec2(2).div(screenSize.mul(2))
        const mid = raw.sample(screenUV).toVar()
        const sum = float(0).toVar()
        const total = float(0).toVar()
        for (let y = -1; y <= 1; y++)
          for (let x = -1; x <= 1; x++) {
            const s = raw.sample(screenUV.add(px.mul(vec2(x, y))))
            const w = sameDepth(mid.y, s.y, 0.12)
            sum.addAssign(s.x.mul(w))
            total.addAssign(w)
          }
        return vec4(sum.div(total), mid.y, 0, 1)
      })()
      const soft = rtt(smooth, null, null, {
        resolutionScale: 0.5,
        depthBuffer: false,
        type: THREE.HalfFloatType,
        format: THREE.RGFormat,
      } as any) as any
      soft.name = 'Light shafts, smoothed'
      this.passes = [raw, soft]
      reach = Fn(([linear]: [N]) => {
        const px = vec2(1).div(screenSize)
        const sum = float(0).toVar()
        const total = float(0).toVar()
        for (const [x, y] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ]) {
          const s = soft.sample(screenUV.add(px.mul(vec2(x, y))))
          const w = sameDepth(linear, s.y, 0.12)
          sum.addAssign(s.x.mul(w))
          total.addAssign(w)
        }
        return sum.div(total)
      })
    }

    return Fn(() => {
      const c = vec4(hdr).toVar()
      const uv = screenUV
      const depth = depthTex.sample(uv).r
      const linear = view.linear(depth).toVar()
      const rayV = view.viewRay(uv)
      const ray = normalize(view.world.mul(vec4(rayV, 0)).xyz).toVar()
      const dist = min(linear.div(rayV.z.negate()), HORIZON).toVar()
      const from = view.position
      if (reach) {
        const lit = reach(linear)
        const cosine = dot(ray, u.keyDir)
        const phase = henyey(cosine, 0.76).mul(0.4).add(henyey(cosine, 0.25).mul(0.75))
        const fog = opticalDepth(from.y, from.y.add(ray.y.mul(dist)), dist, u.fogHeight, u.fogBase).mul(u.fogDensity)
        const dust = min(dist, 80).mul(u.dust)
        // The fog's own color already holds an average amount of sun, so shafts brighten and gaps darken around that.
        const inFog = exp(fog.negate()).oneMinus().mul(lit.sub(0.4))
        const inDust = exp(dust.negate()).oneMinus().mul(lit)
        const shaft = u.keyColor.mul(phase).mul(inFog.add(inDust)).mul(u.shafts)
        c.rgb.assign(max(c.rgb.add(shaft), c.rgb.mul(0.3)))
      }
      Loop({ start: 0, end: this.count, type: 'int', condition: '<' }, ({ i }: any) => {
        const spot = this.spots.element(i)
        const color = this.colors.element(i)
        const toLight = spot.xyz.sub(from).toVar()
        const b = dot(toLight, ray).toVar()
        const h = sqrt(max(dot(toLight, toLight).sub(b.mul(b)), 1e-3)).toVar()
        If(h.lessThan(spot.w).and(b.greaterThan(spot.w.negate())), () => {
          const edge = smoothstep(spot.w, spot.w.mul(0.15), h)
          If(color.w.lessThan(-1), () => {
            c.rgb.addAssign(color.rgb.mul(airlight(toLight, ray, dist)).mul(edge))
          }).Else(() => {
            // Sample the beam at even angles around the light, which puts samples where the light is strongest.
            const cone = this.cones.element(i)
            const a0 = atan(max(b.negate(), spot.w.negate()).div(h)).toVar()
            const a1 = atan(min(dist.sub(b), spot.w).div(h))
            const stride = max(a1.sub(a0), 0).div(12).toVar()
            const jitter = interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238)))
            const sum = float(0).toVar()
            Loop({ start: 0, end: 12, type: 'int', condition: '<', name: 'k' }, ({ k }: any) => {
              const s = h.mul(tan(a0.add(stride.mul(float(k).add(jitter)))))
              const away = ray.mul(b.add(s)).sub(toLight)
              const facing = dot(normalize(away), cone.xyz)
              const fade = max(float(1).sub(dot(away, away).div(spot.w.mul(spot.w))), 0)
              sum.addAssign(smoothstep(color.w, cone.w, facing).mul(fade))
            })
            c.rgb.addAssign(color.rgb.mul(sum).mul(stride).div(h).mul(3))
          })
        })
      })
      return c
    })()
  }

  /** The share of each ray the sun reaches, for the debug view. */
  get texture(): N {
    return this.passes[1] ?? null
  }

  dispose() {
    for (const p of this.passes) p.dispose()
    this.passes = []
  }
}

const at = new THREE.Vector3()
const to = new THREE.Vector3()

function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false
  return true
}
