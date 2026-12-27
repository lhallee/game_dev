import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import { styleUniforms } from '../materials/surface.ts'
import { noiseAt } from '../noise-texture.ts'
import {
  Break,
  dot,
  exp,
  Fn,
  float,
  If,
  interleavedGradientNoise,
  Loop,
  max,
  min,
  mix,
  type N,
  normalize,
  pow,
  rtt,
  saturate,
  screenCoordinate,
  screenUV,
  smoothstep,
  sqrt,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
} from '../tsl.ts'
import { skyLight } from './clear-sky.ts'
import { cloudVolume } from './cloud-noise.ts'

/**
 * Cumulus clouds as solid, sunlit shapes: flat bases, piled tops, crisp edges.
 *
 * A weather map says where clouds stand and how tall they grow. A noise volume
 * carves billows into them. The sky pass marches through that shape; cloud
 * shadows on the ground and shafts of light between clouds read the same
 * weather map, so all three always agree.
 */

/** Curvature that brings distant clouds down to the horizon. Tighter than Earth's, so the sky feels deeper. */
const SKY_RADIUS = 1_900_000
/** Clouds beyond this have faded into haze. */
const CLOUD_FAR = 60_000

/**
 * Where clouds stand, before clamping. Below 0 is open sky, and more negative
 * is farther from any cloud. 1 is the core of a tall one. `xz` is in world meters.
 */
function cloudField(env: Environment, xz: N, level: N | number): N {
  const { cloudTile, cloudCover, windOffset } = env.u
  const p = xz.sub(windOffset.mul(4)).div(cloudTile)
  const lod = typeof level === 'number' ? float(level) : level
  const broad = noiseAt(p, lod).x
  const mid = noiseAt(p.mul(2).add(0.37), lod).y
  // The noise spans about 0.3 to 0.7. Map cover so 0 is empty and 1 is solid.
  const edge = mix(float(0.74), float(0.2), cloudCover)
  return broad.mul(0.62).add(mid.mul(0.38)).sub(edge).div(0.2)
}

/** Where clouds stand: 0 is open sky, 1 is the core of a tall cloud. */
export const cloudMap = (env: Environment, xz: N, level: N | number = 0): N => saturate(cloudField(env, xz, level))

/** Position in shader world space to stable world meters for cloud lookups. */
const toWorld = (env: Environment, p: N): N => p.xz.add(env.u.originNoise.xz)

/**
 * How much sunlight reaches a point past the clouds, 0..1. Cheap enough for
 * every material. The key light includes it, so ordinary surfaces get drifting
 * cloud shadows for free.
 */
export const cloudShadow = (env: Environment, pos: N): N => {
  const { keyDir, cloudHeight, cloudTile, cloudShade } = env.u
  const up = max(keyDir.y, 0.12)
  const toCloud = keyDir.xz.div(up).mul(cloudHeight.add(cloudTile.mul(0.02)).sub(pos.y))
  const c = cloudMap(env, toWorld(env, pos).add(toCloud), 1)
  return smoothstep(0.0, 0.5, c).mul(cloudShade).oneMinus()
}

/** Phase function: how strongly light keeps going in its direction, for asymmetry `g`. */
export const henyey = (cosine: N, g: number): N => float((1 - g * g) / (4 * Math.PI)).div(pow(cosine.mul(-2 * g).add(1 + g * g), 1.5))

/** Height of the cloud layer as a share of the pattern's repeat. */
const TALL = 0.13

/** Light leaving a cloud toward the viewer. `tau` is how much cloud lies between this spot and the sun, `h` its height in the layer, and `core` how thick the cloud stands here. */
function cloudLight(env: Environment, tau: N, h: N, core: N, crease: N, cosine: N): N {
  const u = env.u
  // Light that bounced inside the cloud arrives softer, and from every side.
  const direct = exp(tau.negate())
  const soft = exp(tau.mul(-0.3))
  // Painted skies step from light to shade; real ones slide.
  const cel = styleUniforms.cel.mul(0.6)
  const body = mix(direct, smoothstep(0.12, 0.62, direct).mul(0.8).add(direct.mul(0.2)), cel)
  const glow = henyey(cosine, 0.8).mul(0.75).add(henyey(cosine, 0.45).mul(0.35))
  const fold = mix(float(0.42), float(1.18), crease)
  // Tops stand in the open. Lower down, neighboring clouds take some of the light.
  const sun = body
    .mul(glow.mul(2.6).add(mix(float(0.17), float(0.34), h)))
    .mul(fold)
    .add(soft.mul(glow.mul(0.4).add(0.065)))
  const top = smoothstep(0.0, 0.9, h)
  // Undersides see the bright land below as well as the sky, so they are pale, not black.
  const shade = mix(vec3(0.25, 0.275, 0.325), vec3(0.4, 0.42, 0.46), top)
  // Where the cloud stands tall, less light makes it down to the base.
  const depth = saturate(core).mul(h.oneMinus())
  const gloom = mix(float(1.12), mix(float(0.7), float(0.42), u.overcast), depth)
  return u.keyColor.mul(sun).add(
    u.ambient
      .mul(shade)
      .add(u.keyColor.mul(0.02))
      .mul(gloom)
      .mul(mix(float(0.78), float(1.05), crease)),
  )
}

/**
 * March a view ray through the cloud layer. Returns light in rgb and
 * transmittance in a. `origin` is in shader world space with true altitude in y.
 */
export function marchClouds(env: Environment, origin: N, dir: N, steps: number, jitter: N): N {
  const u = env.u
  const volume = texture3D(cloudVolume())
  const thickness = u.cloudTile.mul(TALL)
  const drift = vec3(u.windOffset.x.mul(4), u.time.mul(-1.4), u.windOffset.y.mul(4))

  // Signed shape: above 0 is inside. Billow noise repeats every quarter tile, and finer billows every sixteenth.
  const shapeAt = Fn(([p, h, detail]: [N, N, N]) => {
    const c = cloudField(env, p.xz, 0)
    // The footprint shrinks with height, which makes domes. It also tucks in at the very bottom.
    const need = pow(h, 1.15)
      .mul(0.9)
      .add(smoothstep(0.07, 0.0, h).mul(0.3))
    const q = p.sub(drift)
    const billow = volume
      .sample(q.div(u.cloudTile.mul(0.25)))
      .level(0)
      .x.toVar()
    // Billows shrink where a cloud thins out. At full size they would leave odd scraps hanging in open sky.
    const s = min(c, 1.15)
      .sub(need)
      .add(billow.sub(0.58).mul(mix(float(0.3), float(0.7), smoothstep(0, 0.45, c))))
      .toVar()
    If(detail.mul(s).greaterThan(-0.14), () => {
      const fine = volume
        .sample(q.div(u.cloudTile.mul(0.0625)).add(0.31))
        .level(0)
        .y.sub(0.55)
        .toVar()
      s.addAssign(fine.mul(0.2))
      billow.addAssign(fine.mul(0.5))
    })
    return vec3(s, billow, c)
  })

  return Fn(() => {
    const rd = dir.toVar()
    const ro = origin.toVar()
    // Height above ground along the ray is y0 + dy t + t² / 2R. Solve for the layer's floor and ceiling.
    const reach = (h: N) => {
      const dh = max(h.sub(ro.y), 1)
      return dh.mul(2).div(rd.y.add(sqrt(max(rd.y.mul(rd.y).add(dh.mul(2 / SKY_RADIUS)), 1e-6))))
    }
    const t = reach(u.cloudHeight).toVar()
    const t1 = reach(u.cloudHeight.add(thickness)).toVar()
    const light = vec3(0).toVar()
    const T = float(1).toVar()
    const seen = float(0).toVar()

    If(rd.y.greaterThan(-0.02).and(t.lessThan(CLOUD_FAR)), () => {
      const cosine = dot(rd, u.keyDir).toVar()
      // Shortest useful step. Far clouds cover fewer pixels, so they can be coarser.
      const fine = thickness.mul(0.05).add(t.mul(0.004)).toVar()
      t.addAssign(fine.mul(jitter))
      Loop(steps, () => {
        If(t.greaterThan(t1).or(T.lessThan(0.015)), () => {
          Break()
        })
        const y = ro.y.add(rd.y.mul(t)).add(t.mul(t).div(2 * SKY_RADIUS))
        const h = saturate(y.sub(u.cloudHeight).div(thickness)).toVar()
        const p = vec3(ro.x.add(rd.x.mul(t)).add(u.originNoise.x), y, ro.z.add(rd.z.mul(t)).add(u.originNoise.z)).toVar()
        const s = shapeAt(p, h, float(1)).toVar()
        If(s.x.greaterThan(0), () => {
          // Walk toward the light and add up what is in the way.
          const tau = s.x.mul(0.25).toVar()
          for (const [far, weight] of [
            [0.03, 0.9],
            [0.09, 1.8],
            [0.25, 3.4],
          ]) {
            const q = p.add(u.keyDir.mul(thickness.mul(far)))
            tau.addAssign(saturate(shapeAt(q, saturate(h.add(u.keyDir.y.mul(far))), float(far < 0.2 ? 1 : 0)).x.mul(2.6)).mul(weight))
          }
          const lit = cloudLight(env, tau.mul(u.cloudDensity), h, s.z, smoothstep(0.4, 0.95, s.y), cosine)
          const a = exp(s.x.mul(5.5).min(1).mul(fine).div(thickness).mul(u.cloudDensity).mul(-85)).oneMinus()
          light.addAssign(lit.mul(a).mul(T))
          seen.addAssign(t.mul(a).mul(T))
          T.mulAssign(a.oneMinus())
          t.addAssign(fine)
        }).Else(() => {
          // The shape value says roughly how far the nearest cloud is, so cross open sky in long strides.
          t.addAssign(max(s.x.mul(u.cloudTile).mul(-0.034), fine.mul(0.55)))
        })
      })
      // Haze between here and the cloud. Far clouds take on the color of the sky around them.
      const cover = T.oneMinus()
      const dist = seen.div(max(cover, 1e-3))
      const clear = exp(dist.div(-30_000)).mul(smoothstep(-0.02, 0.04, rd.y))
      const air = skyLight(env, normalize(vec3(rd.x, max(rd.y, 0.02), rd.z)))
      light.assign(light.mul(clear).add(air.mul(cover).mul(clear.oneMinus())))
    })
    return vec4(light, T)
  })()
}

/**
 * A cheap, flat version of the same clouds, for reflections, image-based
 * light, and low quality.
 */
export function flatClouds(env: Environment, origin: N, dir: N): N {
  const u = env.u
  return Fn(() => {
    const thickness = u.cloudTile.mul(TALL)
    const dh = max(u.cloudHeight.add(thickness.mul(0.22)).sub(origin.y), 1)
    const t = dh.mul(2).div(dir.y.add(sqrt(max(dir.y.mul(dir.y).add(dh.mul(2 / SKY_RADIUS)), 1e-6))))
    const xz = origin.xz.add(u.originNoise.xz).add(dir.xz.mul(t))
    const lod = saturate(t.div(CLOUD_FAR)).mul(3)
    const field = cloudField(env, xz, lod).toVar()
    // Billows, large and small. Cells are dark at their centers, so turn them over.
    const p = xz.sub(u.windOffset.mul(4)).div(u.cloudTile)
    const billow = noiseAt(p.mul(4), lod)
      .z.mul(0.65)
      .add(noiseAt(p.mul(16).add(0.4), lod.add(1)).z.mul(0.35))
      .oneMinus()
      .toVar()
    // They fade where the cloud thins out, or every cell in the open sky would show as a dot.
    const c = min(field, 1.15)
      .add(billow.sub(0.58).mul(mix(float(0.3), float(0.9), smoothstep(0, 0.45, field))))
      .toVar()
    const ahead = cloudMap(env, xz.add(u.keyDir.xz.mul(thickness.mul(0.4))), lod.add(1))
    const body = saturate(c)
    const tau = ahead.mul(2.2).add(body.mul(2.2)).mul(u.cloudDensity)
    const color = cloudLight(env, tau, body.mul(0.9).oneMinus(), body, smoothstep(0.4, 0.95, billow), dot(dir, u.keyDir))
    const a = smoothstep(0.02, 0.3, c).mul(smoothstep(-0.02, 0.06, dir.y))
    const clear = exp(t.div(-30_000))
    const air = skyLight(env, normalize(vec3(dir.x, max(dir.y, 0.02), dir.z)))
    return vec4(mix(air, color, clear).mul(a), a.oneMinus())
  })()
}

/** High, thin, wind-combed streaks. Drawn behind everything else in the sky. */
export function cirrus(env: Environment, dir: N): N {
  const u = env.u
  return Fn(() => {
    const up = max(dir.y, 0.02)
    const p = dir.xz.div(up.add(0.12)).mul(7000).add(u.originNoise.xz).sub(u.windOffset.mul(9))
    // Comb the pattern along the wind.
    const along = normalize(u.wind.xy.add(1e-4))
    const q = vec2(dot(p, along).mul(0.22), dot(p, vec2(along.y.negate(), along.x)))
    const warp = noiseAt(p.div(32768)).xy.sub(0.5).mul(0.35)
    const streak = noiseAt(q.div(16384).add(warp))
      .x.mul(0.6)
      .add(noiseAt(q.div(vec2(6144, 4096)).add(warp.mul(1.7))).y.mul(0.4))
    const patch = noiseAt(p.div(65536).add(0.21)).y
    const a = smoothstep(0.42, 0.82, streak)
      .mul(smoothstep(0.36, 0.62, patch))
      .mul(u.cirrus)
      .mul(smoothstep(0.03, 0.3, dir.y))
    const cosine = dot(dir, u.keyDir)
    const glow = henyey(cosine, 0.7).mul(1.6).add(0.17)
    return vec4(u.keyColor.mul(glow).add(u.ambient.mul(0.26)), a.mul(0.75))
  })()
}

/**
 * Clouds for the main camera, marched into a smaller image once per frame.
 * The sky dome draws the result, so only pixels that show sky pay for it twice.
 */
export class CloudPass {
  readonly texture: N
  private readonly frame = uniform(0)
  private readonly temporal = uniform(0)
  private readonly target: any

  constructor(env: Environment, camera: THREE.PerspectiveCamera, steps: number, scale: number) {
    const invProj = uniform(camera.projectionMatrixInverse)
    const world = uniform(camera.matrixWorld)
    const node = Fn(() => {
      const ndc = vec4(screenUV.x.mul(2).sub(1), screenUV.y.mul(-2).add(1), 0.5, 1)
      const v = invProj.mul(ndc)
      const dir = world.mul(vec4(normalize(v.xyz.div(v.w)), 0)).xyz
      const origin = world.mul(vec4(0, 0, 0, 1)).xyz
      // Random offsets hide banding, but only temporal antialiasing can average them away again.
      const jitter = mix(float(0.5), interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588238))), this.temporal)
      return marchClouds(env, origin, normalize(dir), steps, jitter)
    })()
    this.target = rtt(node, null, null, { resolutionScale: scale, depthBuffer: false, type: THREE.HalfFloatType })
    this.target.name = 'Clouds'
    this.texture = this.target
  }

  /** Vary the noise per frame when temporal antialiasing is there to average it. */
  update(frame: number, temporal: boolean) {
    this.frame.value = frame % 64
    this.temporal.value = temporal ? 1 : 0
  }

  dispose() {
    this.target.dispose()
  }
}
