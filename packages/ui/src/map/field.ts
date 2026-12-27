import type { Pt } from '../theme/ornament.ts'

/** A square grid of numbers with bilinear lookup. `at(0, 0)` is the first sample. */
export class Grid {
  readonly n: number
  readonly v: Float32Array
  constructor(n: number, v = new Float32Array(n * n)) {
    this.n = n
    this.v = v
  }
  at(x: number, y: number): number {
    const { n, v } = this
    const cx = x < 0 ? 0 : x > n - 1.001 ? n - 1.001 : x
    const cy = y < 0 ? 0 : y > n - 1.001 ? n - 1.001 : y
    const i = cx | 0
    const j = cy | 0
    const u = cx - i
    const w = cy - j
    const k = j * n + i
    return (v[k] * (1 - u) + v[k + 1] * u) * (1 - w) + (v[k + n] * (1 - u) + v[k + n + 1] * u) * w
  }
  /** The same field with `by` times as many samples per side. */
  finer(by: number): Grid {
    const out = new Grid((this.n - 1) * by + 1)
    for (let j = 0; j < out.n; j++) for (let i = 0; i < out.n; i++) out.v[j * out.n + i] = this.at(i / by, j / by)
    return out
  }
}

/**
 * Lines where the field crosses `level`, as connected runs of points in grid
 * units. Marching squares, with the pieces joined end to end so they can be
 * drawn as one stroke.
 */
export function contours(g: Grid, level: number): Pt[][] {
  const { n, v } = g
  // Each crossing sits on a grid edge. Horizontal edges get even ids, vertical ones odd.
  const next = new Map<number, number[]>()
  const spot = new Map<number, Pt>()
  const link = (a: number, b: number) => {
    const p = next.get(a)
    if (p) p.push(b)
    else next.set(a, [b])
    const q = next.get(b)
    if (q) q.push(a)
    else next.set(b, [a])
  }
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const k = j * n + i
      const a = v[k] - level
      const b = v[k + 1] - level
      const c = v[k + n + 1] - level
      const d = v[k + n] - level
      const kind = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0)
      if (kind === 0 || kind === 15) continue
      const top = k * 2
      const left = k * 2 + 1
      const bottom = (k + n) * 2
      const right = (k + 1) * 2 + 1
      if (a > 0 !== b > 0 && !spot.has(top)) spot.set(top, [i + a / (a - b), j])
      if (a > 0 !== d > 0 && !spot.has(left)) spot.set(left, [i, j + a / (a - d)])
      if (d > 0 !== c > 0 && !spot.has(bottom)) spot.set(bottom, [i + d / (d - c), j + 1])
      if (b > 0 !== c > 0 && !spot.has(right)) spot.set(right, [i + 1, j + b / (b - c)])
      if (kind === 1 || kind === 14) link(top, left)
      else if (kind === 2 || kind === 13) link(top, right)
      else if (kind === 4 || kind === 11) link(right, bottom)
      else if (kind === 8 || kind === 7) link(left, bottom)
      else if (kind === 3 || kind === 12) link(left, right)
      else if (kind === 6 || kind === 9) link(top, bottom)
      else if (kind === 5) {
        link(top, right)
        link(left, bottom)
      } else {
        link(top, left)
        link(right, bottom)
      }
    }
  const out: Pt[][] = []
  const seen = new Set<number>()
  const walk = (from: number) => {
    const line: Pt[] = []
    let at: number | undefined = from
    while (at !== undefined && !seen.has(at)) {
      seen.add(at)
      line.push(spot.get(at) as Pt)
      at = next.get(at)?.find((x) => !seen.has(x))
    }
    return line
  }
  // Open lines first, from their ends, then the loops that are left.
  for (const [k, to] of next) if (to.length === 1 && !seen.has(k)) out.push(walk(k))
  for (const k of next.keys()) {
    if (seen.has(k)) continue
    const loop = walk(k)
    if (loop.length > 2) loop.push(loop[0])
    out.push(loop)
  }
  return out.filter((l) => l.length > 1)
}

/** Cut corners twice, which turns grid steps into curves. */
export function soften(line: Pt[], times = 2): Pt[] {
  let p = line
  for (let t = 0; t < times; t++) {
    if (p.length < 3) return p
    const closed = p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]
    const q: Pt[] = closed ? [] : [p[0]]
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i]
      const [bx, by] = p[i + 1]
      q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75])
    }
    q.push(closed ? q[0] : p[p.length - 1])
    p = q
  }
  return p
}

/** Distance to where the field changes sign, in grid steps. Negative where the field is positive. */
export function shoreDistance(g: Grid): Grid {
  const { n, v } = g
  const d = new Float32Array(n * n).fill(1e6)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const a = v[k]
      const near = (m: number) => {
        const b = v[m]
        if (a > 0 !== b > 0) {
          const t = Math.abs(a) / (Math.abs(a) + Math.abs(b) || 1)
          if (t < d[k]) d[k] = t
        }
      }
      if (i > 0) near(k - 1)
      if (i < n - 1) near(k + 1)
      if (j > 0) near(k - n)
      if (j < n - 1) near(k + n)
    }
  // Two sweeps with a wide neighborhood come within a few percent of the true distance.
  const steps: [number, number, number][] = [
    [-1, 0, 1],
    [0, -1, 1],
    [-1, -1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-2, -1, 2.236],
    [2, -1, 2.236],
    [-1, -2, 2.236],
    [1, -2, 2.236],
  ]
  const pull = (i: number, j: number, s: 1 | -1) => {
    const k = j * n + i
    for (const [dx, dy, w] of steps) {
      const x = i + dx * s
      const y = j + dy * s
      if (x < 0 || y < 0 || x >= n || y >= n) continue
      const c = d[y * n + x] + w
      if (c < d[k]) d[k] = c
    }
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pull(i, j, 1)
  for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) pull(i, j, -1)
  for (let k = 0; k < d.length; k++) if (v[k] > 0) d[k] = -d[k]
  return new Grid(n, d)
}
