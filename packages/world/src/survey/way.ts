/** Ground as something to cross on foot: a grid, row by row from -Z to +Z. */
import { hypot } from '@gf/core'
export interface WayGrid {
  w: number
  h: number
  /** Meters between cells. */
  cell: number
  height: ArrayLike<number>
  /** How much harder each cell is to cross than open, dry ground, which is 1. */
  hard: ArrayLike<number>
}

const DIAGONAL = Math.SQRT2
const KNIGHT = 2.236
/** The sixteen directions a walker can take from a cell, and how far each goes. */
const STEPS = [
  [-1, 0, 1],
  [1, 0, 1],
  [0, -1, 1],
  [0, 1, 1],
  [-1, -1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [1, 1, DIAGONAL],
  [-2, -1, KNIGHT],
  [2, -1, KNIGHT],
  [-2, 1, KNIGHT],
  [2, 1, KNIGHT],
  [-1, -2, KNIGHT],
  [1, -2, KNIGHT],
  [-1, 2, KNIGHT],
  [1, 2, KNIGHT],
] as const

/**
 * The easiest way between two cells, as cells from start to goal. People and
 * animals would rather go around than climb, avoid soft ground, and cross water
 * where it's narrow. Null if there's no way at all.
 *
 * A large grid takes about 100 ms. `breathe` is awaited every few milliseconds,
 * so that a frame can be drawn in between.
 */
export async function easiestWay(g: WayGrid, start: number, goal: number, breathe?: () => Promise<void>): Promise<number[] | null> {
  const { w, h, cell, height, hard } = g
  const cost = new Float64Array(w * h).fill(Number.POSITIVE_INFINITY)
  const back = new Int32Array(w * h).fill(-1)
  const done = new Uint8Array(w * h)
  const heap = new Heap()
  cost[start] = 0
  heap.push(start, 0)
  const [gx, gy] = [goal % w, Math.floor(goal / w)]
  let since = breathe ? performance.now() : 0
  for (let n = 1; heap.size > 0; n++) {
    if (breathe && n % 1024 === 0 && performance.now() - since > 4) {
      await breathe()
      since = performance.now()
    }
    const i = heap.pop()
    if (i === goal) break
    if (done[i]) continue
    done[i] = 1
    const [x, y] = [i % w, Math.floor(i / w)]
    for (const [dx, dy, length] of STEPS) {
      const [nx, ny] = [x + dx, y + dy]
      if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue
      const j = ny * w + nx
      const grade = Math.abs(height[j] - height[i]) / (length * cell)
      const across = Math.abs(height[j + dy * w - dx || j] - height[j]) / cell
      const next = cost[i] + length * hard[j] * (1 + (grade / 0.07) ** 2 + 0.4 * Math.min(4, (across / 0.25) ** 2))
      if (next < cost[j]) {
        cost[j] = next
        back[j] = i
        heap.push(j, next + hypot(gx - nx, gy - ny))
      }
    }
  }
  if (start !== goal && back[goal] < 0) return null
  const cells = [goal]
  while (back[cells[cells.length - 1]] >= 0) cells.push(back[cells[cells.length - 1]])
  return cells.reverse()
}

/** Round off the zigzag of a grid. The first and last point stay, and so do those that `keep` names. */
export function rounded<K extends string>(
  line: readonly Record<K, number>[],
  axes: readonly K[],
  rounds = 5,
  keep?: ReadonlySet<number>,
): Record<K, number>[] {
  let out = line as Record<K, number>[]
  for (let r = 0; r < rounds; r++)
    out = out.map((p, i) => {
      if (i === 0 || i === out.length - 1 || keep?.has(i)) return p
      return Object.fromEntries(axes.map((k) => [k, (out[i - 1][k] + 2 * p[k] + out[i + 1][k]) / 4])) as Record<K, number>
    })
  return out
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
