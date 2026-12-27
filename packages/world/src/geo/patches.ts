import { lerp } from '@gf/core'
import type { ElevationTiles } from './elevation.ts'
import { mercToGeo, TILE } from './mercator.ts'
import { blur, components, distanceTo, maskedBlur } from './raster.ts'

const APRON = 96
const P = TILE + 2 * APRON
/** Patches are looked for at this zoom, where their blocky outline shows best, and applied to all finer ones. */
export const PATCH_ZOOM = 12
const COARSEST = 10

export interface Patches {
  z: number
  /** Map pixel of the window's northwest corner. */
  x0: number
  y0: number
  /** 1 where the survey had a hole. */
  mask: Float32Array
  /** What belongs there. */
  fill: Float32Array
}

/**
 * Europe's survey left holes over narrow arms of the sea, and a survey ten
 * times coarser shows through them: Scottish lochs turn into mesas a hundred
 * meters high. The holes give themselves away: far smoother than real land, and
 * cut out along the coarse survey's grid in straight, sudden steps.
 */
export async function findPatches(tiles: ElevationTiles, z: number, tx: number, ty: number): Promise<Patches | null> {
  const { lat, lon } = mercToGeo((tx + 0.5) / 2 ** z, (ty + 0.5) / 2 ** z)
  if (z < COARSEST || lat < 33 || lat > 72 || lon < -32 || lon > 46) return null
  const [x0, y0] = [tx * TILE - APRON, ty * TILE - APRON]
  const h = await tiles.window(z, x0, y0, P, P)
  const step = new Uint8Array(P * P)
  // The coarse survey's cells are 7.5 seconds of arc wide.
  const run = Math.max(2, Math.floor(5.4 * 2 ** (z - 12)))
  let steps = 0
  for (const [along, across] of [
    [1, P],
    [P, 1],
  ]) {
    for (let r = 2; r < P - 2; r++) {
      let length = 0
      let sign = 0
      for (let c = 0; c <= P; c++) {
        const i = r * across + c * along
        const jump = c < P ? h[i] - h[i - across] : 0
        const calm = c < P && Math.max(Math.abs(h[i - across] - h[i - 2 * across]), Math.abs(h[i + across] - h[i])) < 0.3 * Math.abs(jump)
        const s = Math.abs(jump) > 9 && calm ? Math.sign(jump) : 0
        if (s !== 0 && s === sign) length++
        else {
          if (length >= run)
            for (let k = 1; k <= length; k++) {
              step[i - k * along] = step[i - k * along - across] = 1
              steps++
            }
          length = s === 0 ? 0 : 1
          sign = s
        }
      }
    }
  }
  if (steps < 12) return null
  const smooth = new Uint8Array(P * P)
  for (let y = 1; y < P - 1; y++)
    for (let x = 1; x < P - 1; x++) {
      const i = y * P + x
      const bend = Math.abs(h[i - 1] + h[i + 1] + h[i - P] + h[i + P] - 4 * h[i])
      if (bend < 0.16 && h[i] > 8 && !step[i]) smooth[i] = 1
    }
  // Cut the thin bridges where a patch happens to meet real land at the same height.
  const solid = Uint8Array.from(
    distanceTo(
      Uint8Array.from(smooth, (v) => 1 - v),
      P,
      P,
    ),
    (d) => (d > 1.5 ? 1 : 0),
  )
  const { labels, sizes } = components(solid, P, P)
  const contact = new Uint32Array(sizes.length)
  for (let y = 4; y < P - 4; y++)
    for (let x = 4; x < P - 4; x++) {
      const i = y * P + x
      if (!step[i]) continue
      const near = new Set([i - 3, i + 3, i - 3 * P, i + 3 * P].map((j) => labels[j]))
      for (const l of near) if (l) contact[l]++
    }
  const hole = Uint8Array.from(labels, (l) => (l && sizes[l] > 30 && contact[l] > 1.1 * Math.sqrt(sizes[l]) ? 1 : 0))
  if (!hole.some((v) => v)) return null
  const reach = distanceTo(hole, P, P)
  const mask = new Float32Array(P * P)
  for (let i = 0; i < mask.length; i++) mask[i] = reach[i] < 3.6 ? 1 : 0
  // Near its rim the coarse survey bends too much to pass for smooth. Take everything from the hole up to its step.
  for (let i = 0; i < mask.length; i++) {
    if (!step[i] || mask[i] || i < 9 * P || i >= P * (P - 9) || i % P < 9 || i % P >= P - 9) continue
    for (const d of [-1, 1, -P, P]) {
      let k = 1
      while (k < 9 && !mask[i + d * k] && !step[i + d * k]) k++
      if (k > 1 && k < 9 && reach[i + d * k] < 3.6) for (let q = 0; q < k; q++) mask[i + d * q] = 1
    }
  }

  // Next to the sea it is an arm of the sea. Elsewhere, stretch the land across it.
  const holes = components(Uint8Array.from(mask), P, P)
  const rims: number[][] = holes.sizes.map(() => [])
  for (let y = 2; y < P - 2; y++)
    for (let x = 2; x < P - 2; x++) {
      const i = y * P + x
      if (mask[i]) continue
      for (const j of [i - 2, i + 2, i - 2 * P, i + 2 * P])
        if (holes.labels[j]) {
          rims[holes.labels[j]].push(h[i])
          break
        }
    }
  const outside = Uint8Array.from(mask, (m) => (m ? 0 : 1))
  const [close, wide] = [maskedBlur(h, outside, P, P, 6), maskedBlur(h, outside, P, P, 40)]
  const fill = new Float32Array(P * P)
  const lows = rims.map((r) => r.sort((a, b) => a - b)[Math.floor(r.length * 0.2)] ?? 0)
  // The holes have the coarse survey's blocky outline. A real shore cuts across its corners.
  const sea = Float32Array.from(holes.labels, (l) => (l && lows[l] < 7 ? 1 : 0))
  const round = blur(sea, P, P, Math.max(1, Math.round(5 * 2 ** (z - 12))), 3)
  for (let i = 0; i < fill.length; i++) {
    const l = holes.labels[i]
    if (round[i] > 0.5) {
      mask[i] = 1
      fill[i] = -4
    } else if (l) fill[i] = Number.isNaN(close[i]) ? (Number.isNaN(wide[i]) ? lows[l] : wide[i]) : Math.max(1.5, close[i])
  }
  return { z, x0, y0, mask, fill }
}

/** Repair a window of raw heights at the same zoom as the patches or a finer one. */
export function applyPatches(p: Patches, h: Float32Array, z: number, x0: number, y0: number, w: number) {
  const k = 2 ** (z - p.z)
  for (let i = 0; i < h.length; i++) {
    const fx = (x0 + (i % w) + 0.5) / k - 0.5 - p.x0
    const fy = (y0 + Math.floor(i / w) + 0.5) / k - 0.5 - p.y0
    const [x, y] = [Math.floor(fx), Math.floor(fy)]
    if (x < 0 || y < 0 || x > P - 2 || y > P - 2) continue
    const j = y * P + x
    if (p.mask[j] + p.mask[j + 1] + p.mask[j + P] + p.mask[j + P + 1] === 0) continue
    const [u, v] = [fx - x, fy - y]
    const m = lerp(lerp(p.mask[j], p.mask[j + 1], u), lerp(p.mask[j + P], p.mask[j + P + 1], u), v)
    if (m < 0.5) continue
    let best = j
    if (!p.mask[best]) best = [j + 1, j + P, j + P + 1].find((q) => p.mask[q]) as number
    h[i] = p.fill[best]
  }
}
