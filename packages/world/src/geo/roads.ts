import { clamp } from '@gf/core'
import { easiestWay, rounded } from '../survey/way.ts'
import type { CleanElevation } from './clean.ts'
import type { Position } from './era.ts'
import { eraWindow, type ReadGround } from './era-window.ts'
import { mercU, mercV, pixelSize, TILE } from './mercator.ts'

/** Cells across the area searched for a way. */
const MOST = 380

/**
 * The way a road most likely took between two known points. People and animals
 * avoid climbing, avoid soft ground, and cross water where it's narrow, so this
 * finds the easiest walk. Returns map positions (see `mercU`), about one per
 * 20 to 60 meters.
 */
export async function findWay(
  elevation: CleanElevation,
  ground: ReadGround,
  from: Position,
  to: Position,
): Promise<{ u: number; v: number }[]> {
  const a = { u: mercU(from[1]), v: mercV(from[0]) }
  const b = { u: mercU(to[1]), v: mercV(to[0]) }
  const span = Math.max(Math.abs(a.u - b.u), Math.abs(a.v - b.v), 1e-6)
  // Leave room on every side for a detour.
  const z = clamp(Math.floor(Math.log2(MOST / 1.7 / span / TILE)), 7, 13)
  const world = TILE * 2 ** z
  const px = pixelSize(z, from[0])
  const room = Math.ceil(span * world * 0.35) + 6
  const x0 = Math.floor(Math.min(a.u, b.u) * world) - room
  const y0 = Math.floor(Math.min(a.v, b.v) * world) - room
  const w = Math.ceil(Math.max(a.u, b.u) * world) + room - x0
  const h = Math.ceil(Math.max(a.v, b.v) * world) + room - y0
  const [height, era] = await Promise.all([elevation.window(z, x0, y0, w, h), eraWindow(ground, z, x0, y0, w, h)])
  for (let i = 0; i < height.length; i++) height[i] += era.delta[i]

  const cellOf = (p: { u: number; v: number }) => Math.floor(p.v * world - y0) * w + Math.floor(p.u * world - x0)
  const goal = cellOf(b)
  const start = cellOf(a)
  const hard = Float32Array.from(era.shore, (wet) => (wet < 0 ? (wet > -45 ? 9 : 45) : wet < 25 ? 1.5 : 1))
  const cells = await easiestWay({ w, h, cell: px, height, hard }, start, goal)
  if (!cells || cells.length < 2) return [a, b]
  const way = cells.map((i) => ({ u: (x0 + (i % w) + 0.5) / world, v: (y0 + Math.floor(i / w) + 0.5) / world }))
  way[0] = a
  way[way.length - 1] = b
  return rounded(way, ['u', 'v'])
}
