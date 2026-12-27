import { clamp } from '@gf/core'
import type { CleanElevation } from './clean.ts'
import type { Position } from './era.ts'
import { mercU, mercV, pixelSize, TILE } from './mercator.ts'
import { bilinear } from './raster.ts'

// What an era's edits need to know about the survey. Each is worked out once, from its own fixed grid, so every
// tile it touches gets the same answer.

/** Cells across the longer side of a healed area. */
const MOST = 160

/**
 * The ground as it would lie if nothing had been dug or piled up inside a ring:
 * stretched from rim to rim like a sheet. Returns the height at a map position.
 */
export async function healed(elevation: CleanElevation, ring: Position[]): Promise<(u: number, v: number) => number> {
  const corners = ring.map(([lat, lon]) => ({ u: mercU(lon), v: mercV(lat) }))
  const [left, right] = [Math.min(...corners.map((c) => c.u)), Math.max(...corners.map((c) => c.u))]
  const [top, bottom] = [Math.min(...corners.map((c) => c.v)), Math.max(...corners.map((c) => c.v))]
  const z = clamp(Math.floor(Math.log2(MOST / Math.max(right - left, bottom - top) / TILE)), 5, 13)
  const world = TILE * 2 ** z
  const x0 = Math.floor(left * world) - 3
  const y0 = Math.floor(top * world) - 3
  const w = Math.ceil(right * world) + 3 - x0
  const h = Math.ceil(bottom * world) + 3 - y0
  const land = Float64Array.from(await elevation.window(z, x0, y0, w, h))

  const inside: number[] = []
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const [px, py] = [x0 + x + 0.5, y0 + y + 0.5]
      let odd = false
      for (let a = 0, b = corners.length - 1; a < corners.length; b = a++) {
        const [p, q] = [corners[a], corners[b]]
        if (p.v * world > py !== q.v * world > py && px < (p.u + ((py / world - p.v) * (q.u - p.u)) / (q.v - p.v)) * world) odd = !odd
      }
      if (odd) inside.push(y * w + x)
    }
  // Start from the average of the rim, then let every cell settle to the average of its neighbors.
  let sum = 0
  let count = 0
  const within = new Set(inside)
  for (const i of inside)
    for (const j of [i - 1, i + 1, i - w, i + w])
      if (!within.has(j)) {
        sum += land[j]
        count++
      }
  for (const i of inside) land[i] = sum / Math.max(1, count)
  // Overshooting by the right amount makes this settle in about as many rounds as the area is wide.
  const over = 2 / (1 + Math.sin(Math.PI / Math.max(4, Math.min(w, h))))
  for (let round = 0; round < Math.max(w, h) * 4; round++) {
    let most = 0
    for (const i of inside) {
      const by = (land[i - 1] + land[i + 1] + land[i - w] + land[i + w]) / 4 - land[i]
      land[i] += by * over
      most = Math.max(most, Math.abs(by))
    }
    if (most < 0.001) break
  }
  const out = Float32Array.from(land)
  return (u, v) => bilinear(out, w, h, u * world - x0 - 0.5, v * world - y0 - 0.5)
}

/** How far a river's surface lies below the land beside it, in meters. */
const BANKS = 1.5

/**
 * Water levels at the corners of a river's path. It runs a little below the
 * land on either side, always downhill, and never below today's sea.
 */
export async function riverLevels(elevation: CleanElevation, path: Position[]): Promise<number[]> {
  const Z = 10
  const world = TILE * 2 ** Z
  const reach = 4
  const levels = await Promise.all(
    path.map(async ([lat, lon]) => {
      const side = reach * 2 + 1
      const h = await elevation.window(Z, Math.floor(mercU(lon) * world) - reach, Math.floor(mercV(lat) * world) - reach, side, side)
      // Roofs and embankments stand out of a plain, so the lower readings say more about it.
      return Math.max(0, h.sort()[Math.floor(h.length * 0.35)] - BANKS)
    }),
  )
  const lengths = path
    .slice(1)
    .map((p, i) => Math.hypot(mercU(p[1]) - mercU(path[i][1]), mercV(p[0]) - mercV(path[i][0])) * world * pixelSize(Z, p[0]))
  // The end that lies lower is downstream.
  const down = levels[levels.length - 1] <= levels[0]
  if (!down) {
    levels.reverse()
    lengths.reverse()
  }
  for (let i = 1; i < levels.length; i++) levels[i] = Math.min(levels[i], levels[i - 1])
  // Nothing falls off a step: spread each drop over the stretch before it, at most 1 m per kilometer.
  for (let i = levels.length - 2; i >= 0; i--) levels[i] = Math.min(levels[i], levels[i + 1] + Math.max(0.5, lengths[i] * 0.001))
  return down ? levels : levels.reverse()
}
