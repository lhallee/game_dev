import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import {
  Break,
  dot,
  exp,
  Fn,
  float,
  fract,
  If,
  interleavedGradientNoise,
  Loop,
  max,
  min,
  mix,
  type N,
  normalize,
  pmremTexture,
  pow,
  reflect,
  rtt,
  saturate,
  screenCoordinate,
  screenSize,
  screenUV,
  smoothstep,
  sqrt,
  uniform,
  vec2,
  vec3,
  vec4,
} from '../tsl.ts'
import { lum, sameDepth, unpackNormal, type ViewUniforms } from './view.ts'

/** Surfaces rougher than this keep plain sky reflections. */
const ROUGHEST = 0.6

/**
 * Screen-space reflections: wet ground, ice, and polished stone mirror whatever
 * is on screen. Each ray follows the depth buffer until it dips behind a
 * surface. Where it finds nothing, the material's own sky reflection stays.
 */
export class ScreenReflections {
  readonly strength = uniform(1)
  /** Longest reflected ray in meters. */
  readonly range = uniform(60)
  private readonly view: ViewUniforms
  private readonly env: Environment
  private readonly frame = uniform(0)
  private passes: any[] = []

  constructor(env: Environment, view: ViewUniforms) {
    this.env = env
    this.view = view
  }

  _update(frame: number, temporal: boolean) {
    this.frame.value = temporal ? frame % 32 : 0
  }

  /**
   * `normalTex` holds packed normals in xy and roughness in z, and `dataTex.z` is
   * how strongly each pixel reflects. `sky` and `skyGain` are the image-based light to replace.
   */
  build(hdr: N, colorTex: N, depthTex: N, normalTex: N, dataTex: N, sky: THREE.Texture | null, skyGain: N, steps: number): N {
    this.dispose()
    const { view } = this
    const trace = Fn(() => {
      const uv = screenUV
      const out = vec4(0).toVar()
      const depth = depthTex.sample(uv).r.toVar()
      const n4 = normalTex.sample(uv).toVar()
      const amount = dataTex.sample(uv).z
      If(amount.greaterThan(0.015).and(n4.z.lessThan(ROUGHEST)).and(depth.greaterThan(1e-7)), () => {
        const P = view.viewAt(uv, depth).toVar()
        const V = normalize(P)
        const rough = n4.z
        const noise = interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238))).toVar()
        const noise2 = fract(noise.mul(7.13).add(0.37))
        // Tilt the mirror a little for rough surfaces; the blur pass finishes the job.
        const a = noise.mul(6.2832)
        const tilt = vec3(a.cos(), a.sin(), 0).mul(rough.mul(rough).mul(0.55).mul(sqrt(noise2)))
        const nv = normalize(unpackNormal(n4.xy).add(tilt)).toVar()
        const R = reflect(V, nv).toVar()
        // Start a little off the surface so a ray never hits its own origin.
        const from = P.add(nv.mul(P.z.negate().mul(0.0015).add(0.004))).toVar()
        const room = from.z.add(view.near.mul(1.05)).negate()
        const len = R.z.greaterThan(0).select(min(this.range, room.div(max(R.z, 1e-4))), this.range)
        const c0 = view.projection.mul(vec4(from, 1)).toVar()
        const c1 = view.projection.mul(vec4(from.add(R.mul(len)), 1)).toVar()
        const k0 = c0.w.reciprocal().toVar()
        const k1 = c1.w.reciprocal().toVar()
        const toUv = (p: N) => p.mul(vec2(0.5, -0.5)).add(0.5)
        const s0 = toUv(c0.xy.mul(k0)).toVar()
        const ds = toUv(c1.xy.mul(k1)).sub(s0).toVar()
        // Stop where the ray leaves the screen.
        const wall = ds
          .greaterThan(0)
          .select(vec2(1), vec2(0))
          .sub(s0)
          .div(
            ds
              .abs()
              .max(1e-6)
              .mul(ds.greaterThan(0).select(vec2(1), vec2(-1))),
          )
        const end = min(min(wall.x, wall.y), 1).toVar()
        const lastT = float(0).toVar()
        const lastZ = c0.w.toVar()
        const hit = float(-1).toVar()
        const zAt = (t: N) => mix(k0, k1, t).reciprocal()
        Loop({ start: 0, end: steps, type: 'int', condition: '<' }, ({ i }: any) => {
          const t = end.mul(pow(float(i).add(noise.mul(0.9)).add(0.1).div(steps), 1.6)).toVar()
          const z = zAt(t).toVar()
          const scene = view.linear(depthTex.sample(s0.add(ds.mul(t))).r).toVar()
          const under = z.sub(scene).toVar()
          // Assume things are about as thick as the last step was deep.
          const thick = max(z.sub(lastZ).abs().mul(1.6), scene.mul(0.012).add(0.12))
          If(under.greaterThan(0).and(under.lessThan(thick)), () => {
            hit.assign(t)
            Break()
          })
          lastT.assign(t)
          lastZ.assign(z)
        })
        If(hit.greaterThan(0), () => {
          // Home in on the exact crossing.
          const lo = lastT.toVar()
          const hi = hit.toVar()
          for (let k = 0; k < 5; k++) {
            const m = lo.add(hi).mul(0.5).toVar()
            If(zAt(m).greaterThan(view.linear(depthTex.sample(s0.add(ds.mul(m))).r)), () => {
              hi.assign(m)
            }).Else(() => {
              lo.assign(m)
            })
          }
          const at = s0.add(ds.mul(hi)).toVar()
          const edge = smoothstep(0, 0.09, at.x)
            .mul(smoothstep(1, 0.91, at.x))
            .mul(smoothstep(0, 0.05, at.y))
            .mul(smoothstep(1, 0.93, at.y))
          // Rays that come back at the camera would show the hidden side of things.
          const away = smoothstep(0.75, 0.25, R.z)
          const front = smoothstep(0.12, -0.05, dot(unpackNormal(normalTex.sample(at).xy), R))
          const sure = edge
            .mul(away)
            .mul(front)
            .mul(smoothstep(ROUGHEST, ROUGHEST * 0.6, rough))
          out.assign(vec4(min(colorTex.sample(at).rgb, vec3(18)).mul(sure), sure))
        })
      })
      return out
    })()
    const raw = rtt(trace, null, null, { resolutionScale: 0.5, depthBuffer: false, type: THREE.HalfFloatType }) as any
    raw.name = 'Reflections'
    const smooth = Fn(() => {
      const uv = screenUV
      const px = vec2(1).div(screenSize)
      const rough = normalTex.sample(uv).z
      const z = view.linear(depthTex.sample(uv).r).toVar()
      const n = unpackNormal(normalTex.sample(uv).xy).toVar()
      const wide = rough.mul(11).add(0.9).toVar()
      const spin = interleavedGradientNoise(screenCoordinate.xy).mul(6.2832)
      const sum = raw.sample(uv).toVar()
      const total = float(1).toVar()
      for (let i = 0; i < 10; i++) {
        const r = Math.sqrt((i + 0.6) / 10)
        const a = spin.add(i * 2.399963)
        const at = uv.add(vec2(a.cos(), a.sin()).mul(r).mul(wide).mul(px))
        const w = sameDepth(z, view.linear(depthTex.sample(at).r), 0.05).mul(
          pow(saturate(dot(n, unpackNormal(normalTex.sample(at).xy))), 12),
        )
        sum.addAssign(raw.sample(at).mul(w))
        total.addAssign(w)
      }
      return sum.div(total)
    })()
    const soft = rtt(smooth, null, null, { resolutionScale: 0.5, depthBuffer: false, type: THREE.HalfFloatType }) as any
    soft.name = 'Reflections, smoothed'
    this.passes = [raw, soft]

    return Fn(() => {
      const c = vec4(hdr).toVar()
      const uv = screenUV
      const amount = dataTex.sample(uv).z.mul(this.strength).toVar()
      const depth = depthTex.sample(uv).r.toVar()
      If(amount.greaterThan(0.015).and(depth.greaterThan(1e-7)), () => {
        const seen = soft.sample(uv)
        const n4 = normalTex.sample(uv)
        const ray = view.viewRay(uv)
        const R = view.world.mul(vec4(reflect(ray, unpackNormal(n4.xy)), 0)).xyz
        const old = sky ? pmremTexture(sky as any, normalize(R), n4.z).rgb.mul(skyGain) : vec3(0)
        // Metal colors what it reflects. Its own color on screen says how.
        const metal = smoothstep(0.35, 0.6, amount)
        const tint = mix(vec3(1), c.rgb.div(max(lum(c.rgb), 1e-3)), metal.mul(0.65))
        const fog = exp(view.linear(depth).mul(this.env.u.fogDensity).negate())
        const change = seen.rgb.sub(old.mul(seen.a)).mul(amount).mul(tint).mul(fog)
        c.rgb.assign(max(c.rgb.add(change), c.rgb.mul(0.12)))
      })
      return c
    })()
  }

  get texture(): N {
    return this.passes[1] ?? null
  }

  dispose() {
    for (const p of this.passes) p.dispose()
    this.passes = []
  }
}
