import { clamp, hypot, lerp, smoothstep } from '@gf/core'

/** Changes made to the land after it was generated. Plain data, so they can be saved and sent to workers. */
export type LandEdit =
  /** A dent or a mound. `depth` is meters down at the center; negative raises. A crater gets a rim. */
  | { kind: 'crater'; x: number; z: number; radius: number; depth: number; rim: number }
  /** Level ground for a building or a yard, blended into its surroundings over `ease` meters. */
  | { kind: 'pad'; x: number; z: number; radius: number; height: number; ease: number; ground?: number }
  /** A track along a line. Evens out the ground across it and paints it. */
  | { kind: 'road'; points: Float64Array; heights: Float32Array; width: number; ground: number }

/** Bounds as minX, minZ, maxX, maxZ. */
export function editBounds(e: LandEdit): [number, number, number, number] {
  if (e.kind === 'road') {
    let [minX, minZ, maxX, maxZ] = [1e12, 1e12, -1e12, -1e12]
    for (let i = 0; i < e.points.length; i += 2) {
      minX = Math.min(minX, e.points[i])
      maxX = Math.max(maxX, e.points[i])
      minZ = Math.min(minZ, e.points[i + 1])
      maxZ = Math.max(maxZ, e.points[i + 1])
    }
    const m = e.width * 1.6 + 1
    return [minX - m, minZ - m, maxX + m, maxZ + m]
  }
  const r = e.kind === 'pad' ? e.radius + e.ease : e.radius * 1.6
  return [e.x - r, e.z - r, e.x + r, e.z + r]
}

/** @internal Apply edits in order to a grid of heights and ground kinds. */
export function applyEdits(edits: LandEdit[], x0: number, z0: number, step: number, n: number, heights: Float32Array, kinds: Uint8Array) {
  for (const e of edits) {
    const [minX, minZ, maxX, maxZ] = editBounds(e)
    const i0 = clamp(Math.floor((minX - x0) / step), 0, n - 1)
    const i1 = clamp(Math.ceil((maxX - x0) / step), 0, n - 1)
    const j0 = clamp(Math.floor((minZ - z0) / step), 0, n - 1)
    const j1 = clamp(Math.ceil((maxZ - z0) / step), 0, n - 1)
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * n + i
        const x = x0 + i * step
        const z = z0 + j * step
        if (e.kind === 'road') {
          const near = alongRoad(e, x, z)
          if (near.distance > e.width * 1.6) continue
          const half = e.width / 2
          heights[k] = lerp(near.height, heights[k], smoothstep(half * 0.9, e.width * 1.6, near.distance))
          if (near.distance < half) kinds[k] = e.ground
          continue
        }
        const d = hypot(x - e.x, z - e.z)
        if (e.kind === 'pad') {
          heights[k] = lerp(e.height, heights[k], smoothstep(e.radius, e.radius + e.ease, d))
          if (e.ground !== undefined && d < e.radius) kinds[k] = e.ground
        } else {
          const t = d / e.radius
          if (t < 1) heights[k] -= e.depth * (1 - t * t) ** 1.35
          // Thrown-up earth piles in a ring just outside.
          if (e.rim > 0 && t > 0.7 && t < 1.6) heights[k] += e.depth * e.rim * smoothstep(0.7, 1.02, t) * (1 - smoothstep(1.02, 1.6, t))
        }
      }
  }
}

const near = { distance: 0, height: 0 }
function alongRoad(e: Extract<LandEdit, { kind: 'road' }>, x: number, z: number) {
  const p = e.points
  let best = 1e18
  for (let k = 0; k < p.length / 2 - 1; k++) {
    const x0 = p[k * 2]
    const z0 = p[k * 2 + 1]
    const dx = p[k * 2 + 2] - x0
    const dz = p[k * 2 + 3] - z0
    const t = clamp(((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1), 0, 1)
    const d = (x0 + dx * t - x) ** 2 + (z0 + dz * t - z) ** 2
    if (d < best) {
      best = d
      near.height = lerp(e.heights[k], e.heights[k + 1], t)
    }
  }
  near.distance = Math.sqrt(best)
  return near
}
