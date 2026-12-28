/**
 * Operations on square-celled grids stored row by row. They run on hundreds of
 * thousands of cells inside a worker while someone is playing, so they work on
 * flat arrays and avoid creating objects.
 */

import { hypot } from '@gf/core'
/** Make a mask by asking about every cell. */
export function maskOf(count: number, test: (i: number) => boolean | number): Uint8Array {
  const out = new Uint8Array(count)
  for (let i = 0; i < count; i++) out[i] = test(i) ? 1 : 0
  return out
}
/** On where a mask is off. */
export function inverse(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length)
  for (let i = 0; i < out.length; i++) out[i] = mask[i] ? 0 : 1
  return out
}

/** Exact Euclidean distance, in cells, from each cell to the nearest one where `mask` is nonzero. */
export function distanceTo(mask: Uint8Array, w: number, h: number): Float32Array {
  const FAR = 1e6
  const out = new Float32Array(w * h)
  // How far up or down the nearest one is, then the lowest of the parabolas those distances make along each row
  // (Felzenszwalb and Huttenlocher).
  for (let i = 0; i < out.length; i++) out[i] = mask[i] ? 0 : i < w ? FAR : out[i - w] + 1
  for (let i = out.length - w - 1; i >= 0; i--) if (out[i + w] + 1 < out[i]) out[i] = out[i + w] + 1
  const f = new Float64Array(w)
  const v = new Int32Array(w)
  const z = new Float64Array(w + 1)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) f[x] = out[row + x] * out[row + x]
    let k = 0
    v[0] = 0
    z[0] = -Infinity
    z[1] = Infinity
    for (let q = 1; q < w; q++) {
      const fq = f[q] + q * q
      let s = (fq - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))
      while (s <= z[k]) {
        k--
        s = (fq - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))
      }
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < w; q++) {
      while (z[k + 1] < q) k++
      out[row + q] = Math.min(1e5, Math.sqrt((q - v[k]) * (q - v[k]) + f[v[k]]))
    }
  }
  return out
}

/** Index of the nearest cell where `mask` is nonzero, for every cell. -1 if there is none at all. */
export function nearest(mask: Uint8Array, w: number, h: number): Int32Array {
  // Down the columns first, then along the rows with the same lower envelope as `distanceTo`.
  const rows = new Int32Array(w * h).fill(-1)
  for (let x = 0; x < w; x++) {
    let last = -1
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x]) last = y
      rows[y * w + x] = last
    }
    last = -1
    for (let y = h - 1; y >= 0; y--) {
      const i = y * w + x
      if (mask[i]) last = y
      if (last >= 0 && (rows[i] < 0 || last - y < y - rows[i])) rows[i] = last
    }
  }
  const out = new Int32Array(w * h).fill(-1)
  const v = new Int32Array(w)
  const z = new Float64Array(w + 1)
  const g = new Float64Array(w)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let k = -1
    for (let q = 0; q < w; q++) {
      if (rows[row + q] < 0) continue
      g[q] = (rows[row + q] - y) ** 2
      let s = -Infinity
      while (k >= 0) {
        s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * (q - v[k]))
        if (s > z[k]) break
        k--
        s = -Infinity
      }
      v[++k] = q
      z[k] = s
      z[k + 1] = Infinity
    }
    if (k < 0) continue
    k = 0
    for (let q = 0; q < w; q++) {
      while (z[k + 1] < q) k++
      out[row + q] = rows[row + v[k]] * w + v[k]
    }
  }
  return out
}

/** Average over a (2r + 1) square, three times, which comes close to a Gaussian. Edges repeat. */
export function blur(src: Float32Array, w: number, h: number, r: number, times = 3): Float32Array {
  let a = src
  if (r < 1) return src.slice()
  const k = 1 / (2 * r + 1)
  for (let t = 0; t < times; t++) {
    const b = new Float32Array(a.length)
    for (let y = 0; y < h; y++) {
      const row = y * w
      let sum = a[row] * r
      for (let x = 0; x < r; x++) sum += a[row + Math.min(x, w - 1)]
      for (let x = 0; x < w; x++) {
        sum += a[row + Math.min(w - 1, x + r)]
        b[row + x] = sum * k
        sum -= a[row + Math.max(0, x - r)]
      }
    }
    const c = new Float32Array(a.length)
    for (let x = 0; x < w; x++) {
      let sum = b[x] * r
      for (let y = 0; y < r; y++) sum += b[Math.min(y, h - 1) * w + x]
      for (let y = 0; y < h; y++) {
        sum += b[Math.min(h - 1, y + r) * w + x]
        c[y * w + x] = sum * k
        sum -= b[Math.max(0, y - r) * w + x]
      }
    }
    a = c
  }
  return a
}

/** Average only the cells inside a mask. Cells outside get the average of the nearby inside ones, or NaN if there are none. */
export function maskedBlur(src: Float32Array, mask: Uint8Array, w: number, h: number, r: number, times = 2): Float32Array {
  const value = new Float32Array(src.length)
  const weight = new Float32Array(src.length)
  for (let i = 0; i < src.length; i++) {
    if (!mask[i]) continue
    value[i] = src[i]
    weight[i] = 1
  }
  const a = blur(value, w, h, r, times)
  const b = blur(weight, w, h, r, times)
  for (let i = 0; i < a.length; i++) a[i] = b[i] > 1e-5 ? a[i] / b[i] : NaN
  return a
}

export interface Components {
  /** Label per cell, starting at 1. Zero where the mask is off. */
  labels: Int32Array
  /** Cells per label. Index 0 is unused. */
  sizes: number[]
  /** Whether the component reaches the edge of the grid, so its real size is unknown. */
  open: boolean[]
}

/** Group touching cells of a mask. Diagonal neighbors count when `diagonal` is set. */
export function components(mask: Uint8Array, w: number, h: number, diagonal = false): Components {
  const labels = new Int32Array(w * h)
  const sizes = [0]
  const open = [false]
  const stack = new Int32Array(w * h)
  for (let start = 0; start < labels.length; start++) {
    if (!mask[start] || labels[start]) continue
    const id = sizes.length
    let top = 0
    let size = 0
    let edge = false
    stack[top++] = start
    labels[start] = id
    while (top > 0) {
      const i = stack[--top]
      size++
      const x = i % w
      const y = (i - x) / w
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true
      else if (!diagonal) {
        // The common case, spelled out because it runs millions of times.
        if (mask[i - 1] && !labels[i - 1]) {
          labels[i - 1] = id
          stack[top++] = i - 1
        }
        if (mask[i + 1] && !labels[i + 1]) {
          labels[i + 1] = id
          stack[top++] = i + 1
        }
        if (mask[i - w] && !labels[i - w]) {
          labels[i - w] = id
          stack[top++] = i - w
        }
        if (mask[i + w] && !labels[i + w]) {
          labels[i + w] = id
          stack[top++] = i + w
        }
        continue
      }
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!diagonal && dx !== 0 && dy !== 0)) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (mask[j] && !labels[j]) {
            labels[j] = id
            stack[top++] = j
          }
        }
    }
    sizes.push(size)
    open.push(edge)
  }
  return { labels, sizes, open }
}

/** Smallest value within `r` cells in x and y. */
export function erode(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const a = new Float32Array(src.length)
  const b = new Float32Array(src.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = Infinity
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.min(m, src[y * w + k])
      a[y * w + x] = m
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = Infinity
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) m = Math.min(m, a[k * w + x])
      b[y * w + x] = m
    }
  return b
}

/** Read a grid between its cells with straight-line blending. `x` and `y` count cells from the center of the first. */
export function bilinear(g: Float32Array | Int8Array | Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x
  const cy = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y
  const x0 = cx | 0
  const y0 = cy | 0
  const fx = cx - x0
  const fy = cy - y0
  const i = y0 * w + x0
  return (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + w] * (1 - fx) + g[i + w + 1] * fx) * fy
}

/**
 * Read a grid smoothly: the surface passes through every sample and its slope
 * never jumps (Catmull-Rom). This is what keeps hills round when the ground is
 * drawn ten times finer than it was surveyed.
 */
export function bicubic(g: Float32Array, w: number, h: number, x: number, y: number): number {
  const cx = x < 1 ? 1 : x > w - 2.001 ? w - 2.001 : x
  const cy = y < 1 ? 1 : y > h - 2.001 ? h - 2.001 : y
  const x0 = cx | 0
  const y0 = cy | 0
  const t = cx - x0
  const u = cy - y0
  const a0 = t * (-0.5 + t * (1 - 0.5 * t))
  const a1 = 1 + t * t * (-2.5 + 1.5 * t)
  const a2 = t * (0.5 + t * (2 - 1.5 * t))
  const a3 = t * t * (-0.5 + 0.5 * t)
  const b0 = u * (-0.5 + u * (1 - 0.5 * u))
  const b1 = 1 + u * u * (-2.5 + 1.5 * u)
  const b2 = u * (0.5 + u * (2 - 1.5 * u))
  const b3 = u * u * (-0.5 + 0.5 * u)
  let i = (y0 - 1) * w + x0
  let sum = b0 * (g[i - 1] * a0 + g[i] * a1 + g[i + 1] * a2 + g[i + 2] * a3)
  i += w
  sum += b1 * (g[i - 1] * a0 + g[i] * a1 + g[i + 1] * a2 + g[i + 2] * a3)
  i += w
  sum += b2 * (g[i - 1] * a0 + g[i] * a1 + g[i + 1] * a2 + g[i + 2] * a3)
  i += w
  return sum + b3 * (g[i - 1] * a0 + g[i] * a1 + g[i + 1] * a2 + g[i + 2] * a3)
}

/**
 * Fill hollows that are shorter than `length` cells in every direction, up to
 * the lowest rim. Valleys survive because they're long in at least one.
 */
export function fillPits(a: Float32Array, w: number, h: number, length: number): Float32Array {
  const out = new Float32Array(w * h).fill(Infinity)
  const most = Math.max(w, h)
  const line = new Float32Array(most)
  /** Highest value in the window that ends at each cell. */
  const high = new Float32Array(most)
  const queue = new Int32Array(most)
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ]) {
    // Diagonal steps are longer.
    const n = Math.max(1, Math.round(length / hypot(dx, dy)))
    const step = dy * w + dx
    const run = (start: number, count: number) => {
      if (count <= n) return
      for (let i = 0; i < count; i++) line[i] = a[start + i * step]
      // Both passes keep a queue of the cells that can still win, so their cost doesn't depend on the window.
      let head = 0
      let tail = 0
      for (let i = 0; i < count; i++) {
        while (tail > head && line[queue[tail - 1]] <= line[i]) tail--
        queue[tail++] = i
        if (queue[head] < i - n) head++
        high[i] = i >= n ? line[queue[head]] : Infinity
      }
      head = tail = 0
      for (let i = count - 1; i >= 0; i--) {
        while (tail > head && high[queue[tail - 1]] >= high[i]) tail--
        queue[tail++] = i
        if (queue[head] > i + n) head++
        const o = start + i * step
        if (high[queue[head]] < out[o]) out[o] = high[queue[head]]
      }
    }
    if (dy === 0) for (let y = 0; y < h; y++) run(y * w, w)
    else if (dx === 0) for (let x = 0; x < w; x++) run(x, h)
    else {
      const top = dy > 0 ? 0 : h - 1
      for (let x = 0; x < w; x++) run(top * w + x, Math.min(w - x, h))
      for (let y = 1; y < h; y++) run((dy > 0 ? y : h - 1 - y) * w, Math.min(w, h - y))
    }
  }
  for (let i = 0; i < out.length; i++) if (out[i] === Infinity) out[i] = a[i]
  return out
}
