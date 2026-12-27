import { hashInt } from './rng.ts'

const F2 = 0.5 * (Math.sqrt(3) - 1)
const G2 = (3 - Math.sqrt(3)) / 6
const F3 = 1 / 3
const G3 = 1 / 6

/** Simplex noise in 2D, roughly in [-1, 1]. */
export function simplex2(x: number, y: number, seed = 0): number {
  const s = (x + y) * F2
  const i = Math.floor(x + s)
  const j = Math.floor(y + s)
  const t = (i + j) * G2
  const x0 = x - (i - t)
  const y0 = y - (j - t)
  const i1 = x0 > y0 ? 1 : 0
  const j1 = 1 - i1
  const x1 = x0 - i1 + G2
  const y1 = y0 - j1 + G2
  const x2 = x0 - 1 + 2 * G2
  const y2 = y0 - 1 + 2 * G2
  return 70 * (corner2(i, j, x0, y0, seed) + corner2(i + i1, j + j1, x1, y1, seed) + corner2(i + 1, j + 1, x2, y2, seed))
}

function corner2(i: number, j: number, x: number, y: number, seed: number): number {
  const t = 0.5 - x * x - y * y
  if (t <= 0) return 0
  const h = hashInt(i, j, 0, seed)
  // Eight gradient directions, unit length on the diagonals and axes.
  const g = h & 7
  const d = 0.7071067811865476
  const gx = g === 0 ? 1 : g === 1 ? -1 : g === 2 || g === 3 ? 0 : g === 4 || g === 6 ? d : -d
  const gy = g === 2 ? 1 : g === 3 ? -1 : g === 0 || g === 1 ? 0 : g === 4 || g === 5 ? d : -d
  const t2 = t * t
  return t2 * t2 * (gx * x + gy * y) * 1.42
}

/** Simplex noise in 3D, roughly in [-1, 1]. */
export function simplex3(x: number, y: number, z: number, seed = 0): number {
  const s = (x + y + z) * F3
  const i = Math.floor(x + s)
  const j = Math.floor(y + s)
  const k = Math.floor(z + s)
  const t = (i + j + k) * G3
  const x0 = x - (i - t)
  const y0 = y - (j - t)
  const z0 = z - (k - t)
  let i1 = 0
  let j1 = 0
  let k1 = 0
  let i2 = 0
  let j2 = 0
  let k2 = 0
  if (x0 >= y0) {
    if (y0 >= z0) [i1, i2, j2] = [1, 1, 1]
    else if (x0 >= z0) [i1, i2, k2] = [1, 1, 1]
    else [k1, i2, k2] = [1, 1, 1]
  } else if (y0 < z0) [k1, j2, k2] = [1, 1, 1]
  else if (x0 < z0) [j1, j2, k2] = [1, 1, 1]
  else [j1, i2, j2] = [1, 1, 1]
  return (
    32 *
    (corner3(i, j, k, x0, y0, z0, seed) +
      corner3(i + i1, j + j1, k + k1, x0 - i1 + G3, y0 - j1 + G3, z0 - k1 + G3, seed) +
      corner3(i + i2, j + j2, k + k2, x0 - i2 + 2 * G3, y0 - j2 + 2 * G3, z0 - k2 + 2 * G3, seed) +
      corner3(i + 1, j + 1, k + 1, x0 - 1 + 3 * G3, y0 - 1 + 3 * G3, z0 - 1 + 3 * G3, seed))
  )
}

function corner3(i: number, j: number, k: number, x: number, y: number, z: number, seed: number): number {
  const t = 0.6 - x * x - y * y - z * z
  if (t <= 0) return 0
  const h = hashInt(i, j, k, seed) % 12
  const u = h < 8 ? x : y
  const v = h < 4 ? y : h === 8 || h === 9 ? x : z
  const g = (h & 1 ? -u : u) + (h & 2 ? -v : v)
  const t2 = t * t
  return t2 * t2 * g
}

export interface FbmOptions {
  octaves?: number
  /** Frequency multiplier per octave. */
  lacunarity?: number
  /** Amplitude multiplier per octave. */
  gain?: number
  seed?: number
}

/** Layered noise in [-1, 1]. */
export function fbm2(x: number, y: number, o: FbmOptions = {}): number {
  const { octaves = 5, lacunarity = 2, gain = 0.5, seed = 0 } = o
  let sum = 0
  let amp = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex2(x, y, seed + i * 101)
    norm += amp
    amp *= gain
    x = x * lacunarity + 17.3
    y = y * lacunarity - 9.1
  }
  return sum / norm
}

export function fbm3(x: number, y: number, z: number, o: FbmOptions = {}): number {
  const { octaves = 5, lacunarity = 2, gain = 0.5, seed = 0 } = o
  let sum = 0
  let amp = 1
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * simplex3(x, y, z, seed + i * 101)
    norm += amp
    amp *= gain
    x = x * lacunarity + 17.3
    y = y * lacunarity - 9.1
    z = z * lacunarity + 4.7
  }
  return sum / norm
}

/** Sharp-crested noise in [0, 1]. Reads as ridgelines and eroded rock. */
export function ridged2(x: number, y: number, o: FbmOptions = {}): number {
  const { octaves = 5, lacunarity = 2, gain = 0.5, seed = 0 } = o
  let sum = 0
  let amp = 1
  let norm = 0
  let prev = 1
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(simplex2(x, y, seed + i * 101))
    const r = n * n * prev
    sum += amp * r
    norm += amp
    prev = r
    amp *= gain
    x = x * lacunarity + 17.3
    y = y * lacunarity - 9.1
  }
  return sum / norm
}

export interface Cellular {
  /** Distance to the nearest feature point. */
  f1: number
  /** Distance to the second nearest. `f2 - f1` is zero on cell borders. */
  f2: number
  /** Stable random value for the nearest cell, in [0, 1). */
  id: number
}

/** Worley (cellular) noise. */
export function worley2(x: number, y: number, seed = 0, out: Cellular = { f1: 0, f2: 0, id: 0 }): Cellular {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  let f1 = 9
  let f2 = 9
  let id = 0
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const h = hashInt(ix + i, iy + j, 0, seed)
      const dx = ix + i + (h & 0xffff) / 65536 - x
      const dy = iy + j + (h >>> 16) / 65536 - y
      const d = dx * dx + dy * dy
      if (d < f1) {
        f2 = f1
        f1 = d
        id = h
      } else if (d < f2) f2 = d
    }
  }
  out.f1 = Math.sqrt(f1)
  out.f2 = Math.sqrt(f2)
  out.id = hashInt(id, 7, 3) / 4294967296
  return out
}
