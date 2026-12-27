import { clamp } from '@gf/core'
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
  const cost = new Float64Array(w * h).fill(Number.POSITIVE_INFINITY)
  const back = new Int32Array(w * h).fill(-1)
  const done = new Uint8Array(w * h)
  const heap = new Heap()
  cost[start] = 0
  heap.push(start, 0)
  const steps = [
    [-1, 0, 1],
    [1, 0, 1],
    [0, -1, 1],
    [0, 1, 1],
    [-1, -1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, 1, Math.SQRT2],
    [-2, -1, 2.236],
    [2, -1, 2.236],
    [-2, 1, 2.236],
    [2, 1, 2.236],
    [-1, -2, 2.236],
    [1, -2, 2.236],
    [-1, 2, 2.236],
    [1, 2, 2.236],
  ]
  const [gx, gy] = [goal % w, Math.floor(goal / w)]
  while (heap.size > 0) {
    const i = heap.pop()
    if (i === goal) break
    if (done[i]) continue
    done[i] = 1
    const [x, y] = [i % w, Math.floor(i / w)]
    for (const [dx, dy, length] of steps) {
      const [nx, ny] = [x + dx, y + dy]
      if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue
      const j = ny * w + nx
      const grade = Math.abs(height[j] - height[i]) / (length * px)
      const across = Math.abs(height[j + dy * w - dx || j] - height[j]) / px
      const wet = era.shore[j]
      const hard = wet < 0 ? (wet > -45 ? 9 : 45) : wet < 25 ? 1.5 : 1
      const next = cost[i] + length * hard * (1 + (grade / 0.07) ** 2 + 0.4 * Math.min(4, (across / 0.25) ** 2))
      if (next < cost[j]) {
        cost[j] = next
        back[j] = i
        heap.push(j, next + Math.hypot(gx - nx, gy - ny))
      }
    }
  }
  const cells = [goal]
  while (back[cells[cells.length - 1]] >= 0) cells.push(back[cells[cells.length - 1]])
  cells.reverse()
  let way = cells.map((i) => ({ u: (x0 + (i % w) + 0.5) / world, v: (y0 + Math.floor(i / w) + 0.5) / world }))
  way[0] = a
  way[way.length - 1] = b
  if (way.length < 2) way = [a, b]
  // Round off the zigzag of the grid.
  for (let round = 0; round < 5; round++)
    way = way.map((p, i) =>
      i === 0 || i === way.length - 1
        ? p
        : { u: (way[i - 1].u + 2 * p.u + way[i + 1].u) / 4, v: (way[i - 1].v + 2 * p.v + way[i + 1].v) / 4 },
    )
  return way
}

/** Smallest first. */
class Heap {
  private readonly ids: number[] = []
  private readonly keys: number[] = []
  get size() {
    return this.ids.length
  }
  push(id: number, key: number) {
    const { ids, keys } = this
    let i = ids.length
    ids.push(id)
    keys.push(key)
    while (i > 0) {
      const up = (i - 1) >> 1
      if (keys[up] <= key) break
      ids[i] = ids[up]
      keys[i] = keys[up]
      i = up
    }
    ids[i] = id
    keys[i] = key
  }
  pop(): number {
    const { ids, keys } = this
    const top = ids[0]
    const id = ids.pop() as number
    const key = keys.pop() as number
    const n = ids.length
    if (n === 0) return top
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= n) break
      if (c + 1 < n && keys[c + 1] < keys[c]) c++
      if (keys[c] >= key) break
      ids[i] = ids[c]
      keys[i] = keys[c]
      i = c
    }
    ids[i] = id
    keys[i] = key
    return top
  }
}
