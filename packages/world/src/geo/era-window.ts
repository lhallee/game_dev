import { lerp } from '@gf/core'
import { GROUND_KINDS } from '../source.ts'
import { type GroundTile, LEVEL_BASE } from './ground.ts'
import { TILE } from './mercator.ts'

export type ReadGround = (z: number, x: number, y: number) => Promise<GroundTile>

/** Coarse enough to be quick over long distances, fine enough to place a river. */
const ZOOM = 11
const ICE = GROUND_KINDS.indexOf('ice')
const BOGGY = new Set(['marsh', 'reed', 'mud'].map((k) => (GROUND_KINDS as readonly string[]).indexOf(k)))

export interface EraWindow {
  /** What to add to today's heights. */
  delta: Float32Array
  /** Meters to the nearest shore, negative in the water. */
  shore: Float32Array
  /** Surface of the nearest water. */
  level: Float32Array
  /** Share of marsh, 0..1. */
  marsh: Float32Array
}

/** How the era changed the land, and its open water, for a rectangle of map pixels at any zoom. */
export async function eraWindow(ground: ReadGround, z: number, x0: number, y0: number, width: number, height: number): Promise<EraWindow> {
  const k = 2 ** (z - ZOOM)
  const sx = Math.floor(x0 / k) - 1
  const sy = Math.floor(y0 / k) - 1
  const w = Math.ceil(width / k) + 3
  const h = Math.ceil(height / k) + 3
  const blank = (n: number): EraWindow => ({
    delta: new Float32Array(n),
    shore: new Float32Array(n),
    level: new Float32Array(n),
    marsh: new Float32Array(n),
  })
  const from = blank(w * h)
  const jobs: Promise<void>[] = []
  for (let ty = Math.floor(sy / TILE); ty * TILE < sy + h; ty++)
    for (let tx = Math.floor(sx / TILE); tx * TILE < sx + w; tx++)
      jobs.push(
        ground(ZOOM, tx, ty).then((t) => {
          for (let y = Math.max(sy, ty * TILE); y < Math.min(sy + h, (ty + 1) * TILE); y++)
            for (let x = Math.max(sx, tx * TILE); x < Math.min(sx + w, (tx + 1) * TILE); x++) {
              const i = (y - sy) * w + x - sx
              const j = (y - ty * TILE) * TILE + x - tx * TILE
              from.delta[i] = t.kind[j] === ICE ? 0 : t.delta[j] / 10
              from.shore[i] = t.shore[j] / 4
              from.level[i] = t.level[j] / 10 + LEVEL_BASE
              from.marsh[i] = BOGGY.has(t.kind[j]) ? 1 : 0
            }
        }),
      )
  await Promise.all(jobs)
  const out = blank(width * height)
  for (let y = 0, i = 0; y < height; y++)
    for (let x = 0; x < width; x++, i++) {
      const fx = (x0 + x + 0.5) / k - 0.5 - sx
      const fy = (y0 + y + 0.5) / k - 0.5 - sy
      const j = Math.floor(fy) * w + Math.floor(fx)
      const [u, v] = [fx % 1, fy % 1]
      const mix = (a: Float32Array) => lerp(lerp(a[j], a[j + 1], u), lerp(a[j + w], a[j + w + 1], u), v)
      out.delta[i] = mix(from.delta)
      out.shore[i] = mix(from.shore)
      out.marsh[i] = mix(from.marsh)
      out.level[i] = from.level[Math.round(fy) * w + Math.round(fx)]
    }
  return out
}
