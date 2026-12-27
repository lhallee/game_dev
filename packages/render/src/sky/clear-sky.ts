import type { Environment } from '../environment.ts'
import { abs, acos, asin, clamp, dot, float, mix, type N, normalize, saturate, smoothstep, sqrt, vec2, vec3 } from '../tsl.ts'
import { SKY_H, SKY_W } from './atmosphere.ts'

const HALF_PI = Math.PI / 2

/** Sample a sky table along `dir` for a light source at `lightDir`. */
function sampleSky(tex: N, dir: N, lightDir: N, fullCircle: N | number = 0): N {
  const flat = normalize(dir.xz.add(1e-5))
  const flatSun = normalize(lightDir.xz.add(1e-5))
  const angle = acos(clamp(dot(flat, flatSun), -0.99999, 0.99999)).div(Math.PI)
  // The built-in sky is the same on both sides of the sun, so its table covers one side. A picture's covers both.
  const side = flatSun.x.mul(flat.y).sub(flatSun.y.mul(flat.x)).sign()
  const phi = mix(angle, angle.mul(side).mul(0.5).add(0.5), fullCircle)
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

/** Light arriving from the sky in a direction, without sun, moon, stars, or the shapes of clouds. */
export const skyLight = (env: Environment, dir: N): N => {
  const u = env.u
  const day = sampleSky(env.skyNode, dir, u.sunDir, u.fullCircle).mul(u.sunGlow)
  const moon = sampleSky(env.moonNode, dir, u.moonDir)
    .mul(u.moonGain)
    .mul(vec3(0.8, 1, 1.35))
  const glow = mix(vec3(0.0055, 0.008, 0.014), vec3(0.0016, 0.0028, 0.0068), smoothstep(-0.05, 0.7, dir.y)).mul(u.nightGlow)
  const clear = day.add(moon).add(glow).mul(u.skyTint)
  // Under a closed cloud layer the light is gray, and brightest overhead.
  const gray = u.ambient.mul(mix(float(0.24), float(0.38), saturate(dir.y)))
  return mix(clear, gray, u.overcast.mul(0.94))
}
