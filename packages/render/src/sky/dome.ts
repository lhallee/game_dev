import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import {
  abs,
  acos,
  asin,
  clamp,
  dot,
  exp,
  Fn,
  float,
  floor,
  fract,
  length,
  max,
  mix,
  mx_noise_float,
  type N,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  sqrt,
  vec2,
  vec3,
} from '../tsl.ts'
import { SKY_H, SKY_W } from './atmosphere.ts'

const HALF_PI = Math.PI / 2

/** Sample a sky table along `dir` for a light source at `lightDir`. */
function sampleSky(tex: N, dir: N, lightDir: N): N {
  const flat = normalize(dir.xz.add(1e-5))
  const flatSun = normalize(lightDir.xz.add(1e-5))
  const phi = acos(clamp(dot(flat, flatSun), -0.99999, 0.99999)).div(Math.PI)
  const el = asin(clamp(dir.y, -1, 1))
  const v = sqrt(abs(el).div(HALF_PI)).mul(el.sign()).mul(0.5).add(0.5)
  const uv = vec2(
    phi
      .mul(SKY_W - 1)
      .add(0.5)
      .div(SKY_W),
    v
      .mul(SKY_H - 1)
      .add(0.5)
      .div(SKY_H),
  )
  return tex.sample(uv).rgb
}

/** Clear-sky light arriving from a direction: the sky itself, without sun, moon, stars, or clouds. */
export const skyLight = (env: Environment, dir: N): N => {
  const u = env.u
  const day = sampleSky(env.skyNode, dir, u.sunDir).mul(u.sunGlow)
  const moon = sampleSky(env.moonNode, dir, u.moonDir)
    .mul(u.moonGain)
    .mul(vec3(0.8, 1, 1.35))
  const glow = mix(vec3(0.0055, 0.008, 0.014), vec3(0.0016, 0.0028, 0.0068), smoothstep(-0.05, 0.7, dir.y)).mul(u.nightGlow)
  return day.add(moon).add(glow).mul(u.skyTint)
}

const hash3 = (p: N): N =>
  fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))).mul(43758.5453))

/** Procedural stars. Games set in a real place and time replace these with the true night sky. */
const stars = (dir: N): N => {
  const p = dir.mul(170)
  const cell = floor(p)
  const h = hash3(cell)
  const d = length(fract(p).sub(0.5).sub(h.sub(0.5).mul(0.6)))
  const bright = pow(h.x, 28).mul(7).add(pow(h.y, 60).mul(30))
  const tint = mix(vec3(0.72, 0.83, 1), vec3(1, 0.86, 0.7), h.z)
  return tint.mul(bright).mul(smoothstep(0.32, 0, d))
}

/** Layered cloud density at a position on the cloud plane, in units of cloud scale. */
const cloudShape = (p: N, t: N, cover: N): N => {
  const base = mx_noise_float(vec3(p.mul(0.9), t.mul(0.35)))
    .mul(0.62)
    .add(mx_noise_float(vec3(p.mul(2.1).add(7.3), t.mul(0.6))).mul(0.3))
    .add(mx_noise_float(vec3(p.mul(4.7).add(3.1), t)).mul(0.17))
    .add(mx_noise_float(vec3(p.mul(10.3), t.mul(1.6))).mul(0.085))
    .add(mx_noise_float(vec3(p.mul(22), t.mul(2.2))).mul(0.04))
  const edge = mix(float(0.52), float(-0.62), cover)
  return smoothstep(edge, edge.add(0.42), base)
}

/** Clouds over a sky color. Light is approximated by comparing density toward the sun. */
const addClouds = (env: Environment, dir: N, sky: N): N => {
  const u = env.u
  const up = max(dir.y, 0.012)
  // Bend the layer down toward the horizon so distant clouds crowd together the way a curved sky does.
  const reach = u.cloudHeight.div(up.add(0.055))
  const p = dir.xz.mul(reach).add(u.windOffset.mul(6)).div(u.cloudScale)
  const t = u.time.mul(0.012)
  const d = cloudShape(p, t, u.cloudCover).toVar()
  const toSun = normalize(u.keyDir.xz.add(1e-4))
    .mul(max(float(0.1), u.keyDir.y.oneMinus()))
    .mul(0.13)
  const shade = cloudShape(p.add(toSun), t, u.cloudCover)
    .mul(0.65)
    .add(cloudShape(p.add(toSun.mul(2.4)), t, u.cloudCover).mul(0.35))
  const lit = exp(shade.mul(u.cloudDensity).mul(-2.1))
  const facing = max(dot(dir, u.keyDir), 0)
  const silver = pow(facing, 14).mul(d.oneMinus()).mul(1.8)
  const color = u.keyColor.mul(lit.mul(0.36).add(silver.mul(0.3))).add(u.ambient.mul(0.31).mul(mix(float(0.72), float(1), lit)))
  const thickness = smoothstep(0, 0.55, d)
  // Fade into haze at the horizon.
  const fade = smoothstep(0.0, 0.13, dir.y)
  const hazed = mix(sky, color, smoothstep(0.02, 0.3, dir.y).mul(0.75).add(0.25))
  return mix(sky, hazed, thickness.mul(fade).mul(u.cloudDensity.min(1)).mul(0.96))
}

export interface SkyFeatures {
  /** Draw the sun and moon disks. Leave out when lighting from the sky, or highlights turn into fireflies. */
  disks?: boolean
  stars?: boolean
  clouds?: boolean
}

/** The full visible sky along a direction. */
export const skyColor = (env: Environment, dir: N, f: SkyFeatures = {}): N =>
  Fn(() => {
    const u = env.u
    const c = skyLight(env, dir).toVar()
    if (f.stars)
      c.addAssign(
        stars(dir)
          .mul(u.starGain)
          .mul(smoothstep(-0.02, 0.25, dir.y))
          .mul(0.05),
      )
    if (f.disks) {
      const s = dot(dir, u.sunDir)
      const above = smoothstep(-0.02, 0.005, dir.y)
      c.addAssign(
        u.keyColor
          .mul(
            smoothstep(0.99985, 0.99994, s)
              .mul(26)
              .add(pow(max(s, 0), 900).mul(0.7)),
          )
          .mul(above)
          .mul(u.nightGlow.oneMinus()),
      )
      const m = dot(dir, u.moonDir)
      const disk = smoothstep(0.99978, 0.9998, m)
      // Offset a second disk to carve out the phase.
      const side = normalize(vec3(u.moonDir.z, 0, u.moonDir.x.negate()).add(1e-4))
      const offset = dot(dir, side).div(sqrt(float(1).sub(0.99979 * 0.99979)))
      const lit = smoothstep(-0.2, 0.2, offset.add(u.moonPhase.mul(2).sub(1)))
      c.addAssign(
        vec3(0.95, 0.97, 1)
          .mul(
            disk
              .mul(lit)
              .mul(0.9)
              .add(pow(max(m, 0), 500).mul(0.05)),
          )
          .mul(u.starGain)
          .mul(above),
      )
    }
    if (f.clouds) return addClouds(env, dir, c)
    return c
  })()

/** A dome that follows the camera and draws the sky behind everything. */
export function createSkyDome(env: Environment, features: SkyFeatures = { disks: true, stars: true, clouds: true }): THREE.Mesh {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false })
  mat.name = 'sky'
  mat.fog = false
  mat.toneMapped = false
  mat.colorNode = skyColor(env, normalize(positionLocal), features)
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), mat)
  mesh.name = 'sky'
  mesh.renderOrder = -1000
  mesh.frustumCulled = false
  mesh.castShadow = mesh.receiveShadow = false
  return mesh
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
  const h0 = camPos.y
  const h1 = worldPos.y
  // Exact optical depth through air that thins exponentially with height.
  const depth = (scale: N, base: N): N => {
    const a = exp(max(h0.sub(base), scale.mul(-2)).div(scale).negate())
    const b = exp(max(h1.sub(base), scale.mul(-2)).div(scale).negate())
    const dh = h1.sub(h0)
    const slanted = a
      .sub(b)
      .mul(scale)
      .div(abs(dh).lessThan(1).select(float(1), dh))
    return dist.mul(abs(dh).lessThan(1).select(a, slanted))
  }
  const ray3 = vec3(5.802e-6, 13.558e-6, 33.1e-6).mul(depth(float(8000), float(0)))
  const mie = depth(float(1200), float(0)).mul(4.4e-6).mul(u.haze)
  const fog = depth(u.fogHeight, u.fogBase).mul(u.fogDensity)
  const T = exp(ray3.add(mie).add(fog).negate())
  const seen = vec3(dir.x, max(dir.y, 0.015), dir.z).normalize()
  const air = skyLight(env, seen)
  const fogLit = u.fogColor.mul(u.ambient.mul(0.3).add(u.keyColor.mul(0.09)))
  const scatter = mix(air, fogLit, u.fogTint.mul(fog.div(fog.add(0.02))).min(1))
  return color.mul(T).add(scatter.mul(T.oneMinus()))
}

/** How far the planet's surface curves away below a horizontal line of sight, in meters. */
export const horizonDrop = (offset: N): N => dot(offset, offset).div(2 * 6371000 * 1.17)
