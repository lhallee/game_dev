import { clamp, simplex2, smoothstep } from '@gf/core'
import type { CleanElevation } from './clean.ts'
import type { Position } from './era.ts'
import { geoDistance } from './geodesy.ts'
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

/** Meanders repeat about every eleven widths, on small creeks and great rivers alike. */
const MEANDER = 11
const METERS_PER_DEGREE = 111_200

/**
 * The course of a river of which only some points are known. It passes through
 * each of them and winds from one to the next. Stretches too short to wind stay
 * straight. `at` tells how far along the known points each new one lies: 2.5 is
 * halfway between the third and the fourth.
 */
export function winding(path: Position[], width: number): { points: Position[]; at: number[] } {
  const wave = MEANDER * width
  const bend = Math.cos((path[0][0] * Math.PI) / 180)
  const flat = path.map(([lat, lon]) => ({ x: lon * bend * METERS_PER_DEGREE, y: lat * METERS_PER_DEGREE }))
  const lengths = path.slice(1).map((p, k) => geoDistance({ lat: path[k][0], lon: path[k][1] }, { lat: p[0], lon: p[1] }))
  const ways = lengths.map((l, k) => ({ x: (flat[k + 1].x - flat[k].x) / l, y: (flat[k + 1].y - flat[k].y) / l }))
  /** Where the river heads as it passes a known point. */
  const heading = (k: number) => {
    const [a, b] = [ways[Math.max(0, k - 1)], ways[Math.min(ways.length - 1, k)]]
    const l = Math.hypot(a.x + b.x, a.y + b.y) || 1
    return { x: (a.x + b.x) / l, y: (a.y + b.y) / l }
  }
  const points: Position[] = []
  const at: number[] = []
  let passed = 0
  lengths.forEach((length, k) => {
    const [a, b] = [flat[k], flat[k + 1]]
    const [p, q] = [heading(k), heading(k + 1)]
    const steps = length < 1.5 * wave ? 1 : Math.ceil((length / wave) * 18)
    for (let j = 0; j < steps; j++) {
      const t = j / steps
      const d = t * length
      // A smooth curve through the known points, with bends of two sizes laid over it.
      const [t2, t3] = [t * t, t * t * t]
      const curve = (from: number, to: number, out: number, into: number) =>
        from * (2 * t3 - 3 * t2 + 1) + to * (3 * t2 - 2 * t3) + (out * (t3 - 2 * t2 + t) + into * (t3 - t2)) * length
      const free = (reach: number) => smoothstep(0, reach, d) * smoothstep(0, reach, length - d)
      const run = (passed + d) / wave
      const small =
        Math.sin(2 * Math.PI * (run + 0.25 * simplex2(run / 3, path[0][0], 71))) * (0.8 + 0.5 * simplex2(run / 4, path[0][1], 72))
      const large = simplex2(run / 4, path[0][0] + path[0][1], 73) * 4.5
      const off = steps === 1 ? 0 : width * (small * free(wave * 0.6) + large * free(wave * 1.4))
      const x = curve(a.x, b.x, p.x, q.x) - ways[k].y * off
      const y = curve(a.y, b.y, p.y, q.y) + ways[k].x * off
      points.push(j === 0 ? path[k] : [y / METERS_PER_DEGREE, x / bend / METERS_PER_DEGREE])
      at.push(k + t)
    }
    passed += length
  })
  points.push(path[path.length - 1])
  at.push(path.length - 1)
  return { points, at }
}
