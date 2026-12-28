import type { BufferGeometry } from 'three'
import type { Built } from './build.ts'

/** Cells along each side of the box the leaves are counted in. */
const N = 16
const CELLS = N ** 3
/** How fast ordinary foliage dims light, per meter. A birch lets a tenth through to its far side, an oak almost nothing. */
export const PER_METER = 0.9

/** The ways light can come from: along +x, -x, +z, -z, and down from above. */
export const DEPTH_WAYS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, 1, 0],
] as const

/** Packed depth of a leaf with nothing around it: six bits for each of `DEPTH_WAYS`, the first lowest. */
export const OPEN = 0x3fffffff

/** Share of the light from one of `DEPTH_WAYS` that reaches a leaf, 0..1, from its packed number. */
export const depthAt = (packed: number, way: number): number => (((packed >>> (way * 6)) & 63) / 63) ** 2

/** Square meters of leaf that each vertex stands for. */
function leafArea(g: BufferGeometry): Float32Array {
  const p = g.getAttribute('position').array
  const card = g.getAttribute('gfCard').array
  const index = g.index!.array
  const area = new Float32Array(p.length / 3)
  for (let i = 0; i < area.length; i++) area[i] = (card[i * 4] ** 2 + card[i * 4 + 1] ** 2) / 2
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3
    const b = index[t + 1] * 3
    const c = index[t + 2] * 3
    const ux = p[b] - p[a]
    const uy = p[b + 1] - p[a + 1]
    const uz = p[b + 2] - p[a + 2]
    const vx = p[c] - p[a]
    const vy = p[c + 1] - p[a + 1]
    const vz = p[c + 2] - p[a + 2]
    // Nothing for cards, whose corners share one point until they are drawn.
    const third = Math.sqrt((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2) / 6
    area[a / 3] += third
    area[b / 3] += third
    area[c / 3] += third
  }
  return area
}

/**
 * Works out how much light still reaches every leaf after crossing the foliage
 * around it, and keeps that in the last number of `gfBits`. The leaf material
 * mixes the five ways for wherever the sun stands. So a crown against the light
 * glows at its rim and stays dark in its middle, whatever its shape, also far
 * off where no shadow map reaches.
 */
export function bakeDepth(built: Built) {
  const levels = built.lods.map((l) => l.leaves.filter((p) => p.look !== 'bark').map((p) => p.geometry))
  // The first level has the most leaves, so it speaks for the others.
  const [full] = levels
  if (!full?.length) return
  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  for (const g of full) {
    const p = g.getAttribute('position').array
    for (let i = 0; i < p.length; i++) {
      const k = i % 3
      if (p[i] < low[k]) low[k] = p[i]
      if (p[i] > high[k]) high[k] = p[i]
    }
  }
  const cell = low.map((v, k) => Math.max(high[k] - v, 0.05) / (N - 3))
  const start = low.map((v, k) => v - cell[k])

  // The eight cells around a point, each with its share.
  const at = new Int32Array(8)
  const share = new Float32Array(8)
  const find = (p: ArrayLike<number>, i: number) => {
    const u = (p[i] - start[0]) / cell[0]
    const v = (p[i + 1] - start[1]) / cell[1]
    const w = (p[i + 2] - start[2]) / cell[2]
    // The coarser levels have a few leaves of their own size, never of their own place, but stay safe.
    const a = Math.min(N - 2, Math.max(0, Math.floor(u)))
    const b = Math.min(N - 2, Math.max(0, Math.floor(v)))
    const c = Math.min(N - 2, Math.max(0, Math.floor(w)))
    for (let n = 0; n < 8; n++) {
      const x = n & 1
      const y = (n >> 1) & 1
      const z = n >> 2
      at[n] = ((c + z) * N + b + y) * N + a + x
      share[n] = (x ? u - a : 1 - u + a) * (y ? v - b : 1 - v + b) * (z ? w - c : 1 - w + c)
    }
  }

  const dense = new Float32Array(CELLS)
  let total = 0
  for (const g of full) {
    const p = g.getAttribute('position').array
    const area = leafArea(g)
    for (let i = 0; i < area.length; i++) {
      total += area[i]
      find(p, i * 3)
      for (let n = 0; n < 8; n++) dense[at[n]] += area[i] * share[n]
    }
  }
  // Painted leaves overlap far more than real ones, so count them against how crowded it is where a leaf typically sits.
  let usual = 0
  for (let i = 0; i < CELLS; i++) usual += (dense[i] * dense[i]) / Math.max(total, 1e-9)
  for (let i = 0; i < CELLS; i++) dense[i] = Math.min(dense[i] / Math.max(usual, 1e-9), 2)

  // Walk in from each side, adding up what the light has crossed.
  const stride = [1, N, N * N]
  const crossed = DEPTH_WAYS.map((way) => {
    const axis = way.findIndex((v) => v !== 0)
    const step = stride[axis] * way[axis]
    const each = (cell[axis] * PER_METER) / 2
    const out = new Float32Array(CELLS)
    for (let n = 0; n < CELLS; n++) {
      const i = step > 0 ? CELLS - 1 - n : n
      const along = Math.floor(i / stride[axis]) % N
      if (step > 0 ? along < N - 1 : along > 0) out[i] = out[i + step] + (dense[i + step] + dense[i]) * each
    }
    return out
  })

  for (const level of levels)
    for (const g of level) {
      const p = g.getAttribute('position').array
      const bits = g.getAttribute('gfBits')
      let packed = OPEN
      for (let i = 0; i < bits.count; i++) {
        const o = i * 3
        // The corners of a card share one place.
        if (i === 0 || p[o] !== p[o - 3] || p[o + 1] !== p[o - 2] || p[o + 2] !== p[o - 1]) {
          find(p, o)
          packed = 0
          for (let way = 0; way < crossed.length; way++) {
            let through = 0
            for (let n = 0; n < 8; n++) through += crossed[way][at[n]] * share[n]
            // Square roots keep the steps small where it's dark.
            packed |= Math.round(Math.exp(-through / 2) * 63) << (way * 6)
          }
        }
        bits.setW(i, packed)
      }
    }
}
