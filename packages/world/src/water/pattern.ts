import { hash01, Rng } from '@gf/core'

/** Texels per side. */
export const PATTERN = 256
const N = PATTERN
const MASK = N - 1

/**
 * Everything fine about water in one repeating texture:
 *
 *   R G  slope of small waves along X and Z
 *   B    foam. Every value is equally common, so keeping what is above
 *        1 - c covers a share c of the surface, starting with the thickest lace
 *   A    sunlight focused on the bottom, where 0.25 is the average
 */
export function waterPattern(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(N * N * 4))
  const chop = waves(60, 2, 32, 1.55, 20)
  for (let k = 0; k < N * N; k++) {
    out[k * 4] = 127.5 + (chop.x[k] / chop.steep) * 127
    out[k * 4 + 1] = 127.5 + (chop.z[k] / chop.steep) * 127
  }
  const lace = foam()
  const light = caustics()
  for (let k = 0; k < N * N; k++) {
    out[k * 4 + 2] = lace[k] * 255
    out[k * 4 + 3] = Math.min(255, light[k] * 63.75)
  }
  return out
}

/** Slopes of many small waves. Each fits the square a whole number of times, so the sum repeats without a seam. */
function waves(count: number, from: number, to: number, falloff: number, seed: number) {
  const rng = new Rng(seed)
  const x = new Float32Array(N * N)
  const z = new Float32Array(N * N)
  const [ci, si] = [new Float32Array(N), new Float32Array(N)]
  const f = (Math.PI * 2) / N
  for (let w = 0; w < count; w++) {
    // Mostly along +X, with some spread.
    const k = from + (to - from) * rng.float() ** 1.7
    const a = (rng.float() - 0.5) * 2.3
    const kx = Math.round(Math.cos(a) * k)
    const kz = Math.round(Math.sin(a) * k)
    const len = Math.hypot(kx, kz)
    if (len < 1) continue
    const amp = 1 / (len ** falloff + 4)
    const phase = rng.float() * Math.PI * 2
    for (let i = 0; i < N; i++) {
      ci[i] = Math.cos(kx * i * f + phase)
      si[i] = Math.sin(kx * i * f + phase)
    }
    for (let j = 0, k0 = 0; j < N; j++) {
      const cz = Math.cos(kz * j * f)
      const sz = Math.sin(kz * j * f)
      for (let i = 0; i < N; i++, k0++) {
        const c = (ci[i] * cz - si[i] * sz) * amp
        x[k0] += c * kx
        z[k0] += c * kz
      }
    }
  }
  let steep = 0
  for (let k = 0; k < N * N; k++) steep = Math.max(steep, Math.abs(x[k]), Math.abs(z[k]))
  return { x, z, steep }
}

/** Bubbles gather in lines between open patches, large and small. */
function foam(): Float32Array {
  const v = new Float32Array(N * N)
  // Pull the pattern around a little, or the cells look like tiles.
  const bend = waves(24, 1, 7, 1.2, 5)
  const layers = [
    { cells: 7, weight: 0.5 },
    { cells: 15, weight: 0.32 },
    { cells: 34, weight: 0.18 },
  ]
  for (let j = 0, k = 0; j < N; j++)
    for (let i = 0; i < N; i++, k++) {
      const px = (i + (bend.x[k] / bend.steep) * 13) / N
      const pz = (j + (bend.z[k] / bend.steep) * 13) / N
      let sum = 0
      for (const { cells, weight } of layers) sum += (1 - Math.min(1, edgeDistance(px * cells, pz * cells, cells) * 1.9)) ** 2 * weight
      v[k] = sum
    }
  // Swap each value for its rank, so a threshold covers an exact share of the surface.
  const order = Uint32Array.from({ length: N * N }, (_, k) => k).sort((a, b) => v[a] - v[b])
  order.forEach((k, rank) => {
    v[k] = rank / (N * N)
  })
  return v
}

/** Distance to the border between the two nearest cells of a wrapping pattern. */
function edgeDistance(x: number, z: number, cells: number): number {
  const [ci, cj] = [Math.floor(x), Math.floor(z)]
  let first = 9
  let second = 9
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const [a, b] = [(((ci + i) % cells) + cells) % cells, (((cj + j) % cells) + cells) % cells]
      const d = Math.hypot(ci + i + 0.15 + hash01(a, b, cells) * 0.7 - x, cj + j + 0.15 + hash01(a, b, cells + 1) * 0.7 - z)
      if (d < first) {
        second = first
        first = d
      } else if (d < second) second = d
    }
  return second - first
}

/** Follow light down through a wavy surface and count where it lands. */
function caustics(): Float32Array {
  const w = waves(26, 2, 9, 1.5, 11)
  const light = new Float32Array(N * N)
  const reach = 21 / w.steep
  const fine = 3
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++)
      for (let b = 0; b < fine; b++)
        for (let a = 0; a < fine; a++) {
          const [u, v] = [a / fine, b / fine]
          const [i1, j1] = [(i + 1) & MASK, (j + 1) & MASK]
          const mix4 = (t: Float32Array) =>
            (t[j * N + i] * (1 - u) + t[j * N + i1] * u) * (1 - v) + (t[j1 * N + i] * (1 - u) + t[j1 * N + i1] * u) * v
          const x = i + u - mix4(w.x) * reach
          const z = j + v - mix4(w.z) * reach
          // Share each ray among the four texels around where it lands.
          const [x0, z0] = [Math.floor(x), Math.floor(z)]
          const [fx, fz] = [x - x0, z - z0]
          const [p, q] = [x0 & MASK, z0 & MASK]
          const [p1, q1] = [(p + 1) & MASK, (q + 1) & MASK]
          light[q * N + p] += (1 - fx) * (1 - fz)
          light[q * N + p1] += fx * (1 - fz)
          light[q1 * N + p] += (1 - fx) * fz
          light[q1 * N + p1] += fx * fz
        }
  for (let k = 0; k < N * N; k++) light[k] /= fine * fine
  return light
}
