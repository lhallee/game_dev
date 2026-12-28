import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import { noiseAt } from '../noise-texture.ts'
import {
  abs,
  acos,
  asin,
  atan,
  clamp,
  cos,
  dot,
  exp,
  Fn,
  float,
  floor,
  fract,
  If,
  length,
  luminance,
  max,
  mix,
  mrt,
  type N,
  normalize,
  output,
  positionLocal,
  pow,
  saturate,
  screenUV,
  sin,
  smoothstep,
  sqrt,
  vec2,
  vec3,
  vec4,
} from '../tsl.ts'
import { skyLight } from './clear-sky.ts'
import { cirrus, flatClouds } from './clouds.ts'

const hash3 = (p: N): N =>
  fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))).mul(43758.5453))

/** One layer of stars. `size` is how many cells span the sky; more cells make smaller, denser stars. */
const starLayer = (env: Environment, dir: N, size: number, rarity: N | number, gain: number): N => {
  const p = dir.mul(size)
  const cell = floor(p)
  const h = hash3(cell)
  const at = fract(p).sub(0.5).sub(h.sub(0.5).mul(0.62))
  const d = length(at)
  const bright = pow(h.x, rarity).mul(gain)
  const tint = mix(vec3(0.66, 0.8, 1.1), vec3(1.1, 0.86, 0.66), h.z.mul(h.z))
  const twinkle = sin(env.u.time.mul(h.y.mul(3).add(1.5)).add(h.z.mul(40)))
    .mul(0.18)
    .add(0.9)
  return tint
    .mul(bright)
    .mul(smoothstep(0.24, 0.02, d))
    .mul(twinkle)
}

/**
 * The night sky: stars gathered along the glowing band of the galaxy.
 * `env.starFrame` turns it, so a game with a real date can point it correctly.
 */
const nightSky = (env: Environment, worldDir: N): N => {
  const dir = env.u.starFrame.mul(worldDir)
  const around = atan(dir.z, dir.x).div(Math.PI * 2)
  const across = asin(clamp(dir.y, -1, 1))
  // Whole repeats around the circle, and a fixed level, so the wrap leaves no seam.
  const cloud = noiseAt(vec2(around.mul(5), across.mul(0.9)), 0)
  const wisp = noiseAt(vec2(around.mul(13).add(0.3), across.mul(2.2)), 0)
  const lane = noiseAt(vec2(around.mul(9).add(0.6), across.mul(3.4).add(cloud.x.mul(0.35))), 0)
  const bend = across.add(cloud.y.sub(0.5).mul(0.22))
  const core = pow(dir.x.mul(0.5).add(0.5), 3)
  const band = exp(
    bend
      .mul(bend)
      .mul(-1)
      .div(mix(float(0.02), float(0.055), core)),
  )
  const wide = exp(across.mul(across).mul(-7))
  const dust = smoothstep(0.42, 0.62, lane.x.mul(0.65).add(wisp.y.mul(0.35))).mul(exp(bend.mul(bend).mul(-70)))
  const glow = band.mul(wisp.x.mul(1.1).add(0.18)).mul(cloud.x.mul(1.3).sub(0.1).max(0.05)).mul(dust.mul(0.78).oneMinus())
  const color = mix(vec3(0.42, 0.6, 1.05), vec3(1.02, 0.78, 0.72), saturate(core.mul(band).mul(1.25)))
  const milky = color.mul(glow).mul(core.mul(1.7).add(0.75))
  const crowd = saturate(band.mul(dust.oneMinus()).add(wide.mul(0.3)))
  const s = starLayer(env, dir, 310, mix(float(30), float(9), crowd), 2.2)
    .add(starLayer(env, dir, 150, mix(float(46), float(26), crowd), 9))
    .add(starLayer(env, dir, 58, 60, 30))
  return milky
    .mul(0.62)
    .add(s.mul(0.9))
    .add(vec3(0.05, 0.075, 0.13).mul(wide))
}

/** Sun, moon, and their glow. */
const disks = (env: Environment, dir: N): N => {
  const u = env.u
  const above = smoothstep(-0.02, 0.005, dir.y)
  const s = max(dot(dir, u.sunDir), 0)
  const day = u.nightGlow.oneMinus()
  const sun = u.keyColor.mul(smoothstep(0.99983, 0.99994, s).mul(26).add(pow(s, 1400).mul(1.3)).add(pow(s, 140).mul(0.13))).mul(day)

  const m = dot(dir, u.moonDir)
  // Position on the moon's face, -1..1.
  const side = normalize(vec3(u.moonDir.z, 0, u.moonDir.x.negate()).add(1e-4))
  const up = normalize(vec3(0, 1, 0).sub(u.moonDir.mul(u.moonDir.y)))
  const face = vec2(dot(dir, side), dot(dir, up)).div(MOON_SIZE)
  const r = length(face)
  const front = smoothstep(0, 0.5, m)
  const disk = smoothstep(1, 0.955, r).mul(front)
  const z = sqrt(max(float(1).sub(r.mul(r)), 0))
  const seas = noiseAt(face.mul(0.13).add(0.4), 0)
  const face3 = mix(vec3(0.62, 0.68, 0.8), vec3(1.02, 1, 0.95), smoothstep(0.38, 0.6, seas.x.mul(0.7).add(seas.y.mul(0.3))))
  // Light the ball from an angle set by its phase.
  const phase = u.moonPhase.mul(Math.PI)
  const lit = smoothstep(-0.06, 0.22, face.x.mul(sin(phase)).sub(z.mul(cos(phase))))
  const mm = max(m, 0)
  const halo = pow(mm, 5200).mul(0.5).add(pow(mm, 420).mul(0.075)).add(pow(mm, 34).mul(0.012))
  // Ice crystals in the high air bend moonlight into a faint ring.
  const offRing = acos(clamp(m, -1, 1))
    .sub(0.384)
    .div(0.016)
  const ring = exp(offRing.mul(offRing).negate()).mul(0.006).mul(u.cirrus)
  const moon = face3
    .mul(disk.mul(lit.mul(0.98).add(0.012)))
    .add(vec3(0.62, 0.78, 1.1).mul(halo.add(ring)).mul(u.moonPhase.mul(0.7).add(0.3)))
  return sun.add(moon.mul(u.starGain).mul(u.moonGlow)).mul(above)
}

/** Angular radius of the moon. Four times the real one, because a true-size moon looks tiny on a screen. */
const MOON_SIZE = 0.0205

export interface SkyFeatures {
  /** Draw the sun and moon disks. Leave out when lighting from the sky, or highlights turn into fireflies. */
  disks?: boolean
  stars?: boolean
  /** `true` draws the flat version. Pass a cloud pass's texture for solid ones. */
  clouds?: boolean | N
  /**
   * Below the horizon, go on with its haze instead of showing the bare planet.
   * For the sky that people see: land ends before the horizon does, all the
   * more from high up, and takes on this color toward its end.
   */
  haze?: boolean
}

/** Sine of the elevation where the sky has the color of the haze in front of distant things. */
const HAZE = 0.015

/** The full visible sky along a direction. */
export const skyColor = (env: Environment, dir: N, f: SkyFeatures = {}): N =>
  Fn(() => {
    const u = env.u
    if (env.image) return env.image.color(dir, f.disks === true).mul(u.skyTint)
    const c = skyLight(env, f.haze ? normalize(vec3(dir.x, max(dir.y, HAZE), dir.z)) : dir).toVar()
    if (f.stars) {
      const fade = u.starGain.mul(smoothstep(-0.03, 0.3, dir.y)).toVar()
      If(fade.greaterThan(0.001), () => {
        c.addAssign(nightSky(env, dir).mul(fade).mul(u.starPower))
      })
    }
    if (f.disks) c.addAssign(disks(env, dir))
    if (f.clouds) {
      const high = cirrus(env, dir)
      c.assign(mix(c, high.rgb, high.a))
      const low = f.clouds === true ? flatClouds(env, u.eye, dir) : f.clouds.sample(screenUV)
      c.assign(c.mul(low.a).add(low.rgb))
    }
    return c
  })()

/** A dome that follows the camera and draws the sky behind everything. */
export function createSkyDome(
  env: Environment,
  features: SkyFeatures = { disks: true, stars: true, clouds: true, haze: true },
): THREE.Mesh {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false })
  mat.name = 'sky'
  mat.fog = false
  mat.toneMapped = false
  mat.colorNode = skyColor(env, normalize(positionLocal), features)
  // The alpha of the emissive image is 1 wherever something stands, and more by the sky's brightness where the sky shows.
  // Effects drawn over it cover that in the same measure, so bloom can tell a bright sky from a bright spell.
  mat.mrtNode = mrt({ emissive: vec4(0, 0, 0, luminance(output.rgb).add(1)) })
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat)
  mesh.name = 'sky'
  mesh.renderOrder = -1000
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = false
  return mesh
}

/**
 * Air along a line that thins with height: the sum over `dist` meters between
 * heights `h0` and `h1`, relative to its density at `base`. Exact for exponential air.
 */
export const opticalDepth = (h0: N, h1: N, dist: N, scale: N, base: N): N => {
  const a = exp(max(h0.sub(base), scale.mul(-2)).div(scale).negate())
  const b = exp(max(h1.sub(base), scale.mul(-2)).div(scale).negate())
  const dh = h1.sub(h0)
  const level = abs(dh).lessThan(1)
  const slanted = a
    .sub(b)
    .mul(scale)
    .div(level.select(float(1), dh))
  return dist.mul(level.select(a, slanted))
}

/**
 * Air between the camera and a surface. Distant things take on the color of
 * the sky behind them, more in the blue than the red: atmospheric perspective.
 */
export const aerialPerspective = (env: Environment, color: N, worldPos: N, camPos: N): N => {
  const u = env.u
  const ray = worldPos.sub(camPos)
  const dist = length(ray)
  const dir = ray.div(max(dist, 1e-3))
  const depth = (scale: N, base: N): N => opticalDepth(camPos.y, worldPos.y, dist, scale, base)
  const ray3 = vec3(5.802e-6, 13.558e-6, 33.1e-6).mul(depth(float(8000), float(0)))
  const mie = depth(float(1200), float(0)).mul(4.4e-6).mul(u.haze)
  const fog = depth(u.fogHeight, u.fogBase).mul(u.fogDensity)
  const T = exp(ray3.add(mie).add(fog).negate())
  const seen = normalize(vec3(dir.x, max(dir.y, HAZE), dir.z))
  const air = skyLight(env, seen)
  const fogLit = u.fogColor.mul(u.ambient.mul(0.3).add(u.keyColor.mul(0.09)))
  const scatter = mix(air, fogLit, u.fogTint.mul(fog.div(fog.add(0.02))).min(1))
  return color.mul(T).add(scatter.mul(T.oneMinus()))
}

/** How far the planet's surface curves away below a horizontal line of sight, in meters. */
export const horizonDrop = (offset: N): N => dot(offset, offset).div(2 * 6371000 * 1.17)
