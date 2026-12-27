import type { Vector3 } from 'three'
import type { Environment } from './environment.ts'
import { noiseAt, noiseAtCpu } from './noise-texture.ts'
import { type N, positionWorld, vec3 } from './tsl.ts'

/** Meters covered by one repeat of the gust pattern. Broad gusts carry smaller ripples. */
const GUST = 256
const RIPPLE = 32

/**
 * Wind at a point, for anything that sways. Returns a node: xy is velocity
 * along world X and Z in m/s, z is gust strength 0..1.
 *
 * Grass, trees, cloth, smoke, and snow all read this same field, so a gust
 * visibly travels across the whole scene instead of each thing wobbling alone.
 * `pos` is a position in shader world space; use the plant's root rather than
 * the vertex, so a plant bends as one.
 */
export function windAt(env: Environment, pos: N = positionWorld): N {
  const { wind, windOffset, originNoise } = env.u
  const p = pos.xz.add(originNoise.xz).sub(windOffset)
  const broad = noiseAt(p.div(GUST), 0).x
  const ripple = noiseAt(p.div(RIPPLE), 0).y
  const gust = broad.mul(1.7).sub(0.35).clamp(0, 1).mul(0.72).add(ripple.mul(0.28))
  const strength = gust.mul(2).sub(0.75).mul(wind.w).add(1).max(0.05)
  // The direction wanders a little, or everything leans like a comb.
  const turn = ripple.sub(0.5).mul(1.1).mul(wind.w)
  const dir = wind.xy.add(wind.yx.mul(turn.negate()).mul(vec3(1, -1, 0).xy))
  return vec3(dir.mul(wind.z).mul(strength), gust)
}

/** The same wind on the CPU, for hair, cloth, projectiles, and sound. `x` and `z` are world coordinates. */
export function windAtCpu(env: Environment, x: number, z: number, out: Vector3): Vector3 {
  const w = env.u.wind.value
  const o = env.u.windOffset.value
  const px = x - o.x
  const pz = z - o.y
  const broad = noiseAtCpu(px / GUST, pz / GUST, 0)
  const ripple = noiseAtCpu(px / RIPPLE, pz / RIPPLE, 1)
  const gust = Math.max(0, Math.min(1, broad * 1.7 - 0.35)) * 0.72 + ripple * 0.28
  const strength = Math.max(0.05, (gust * 2 - 0.75) * w.w + 1) * w.z
  const turn = (ripple - 0.5) * 1.1 * w.w
  return out.set((w.x - w.y * turn) * strength, 0, (w.y + w.x * turn) * strength)
}
