import { hash01, hashInt, lerp } from '@gf/core'
import * as THREE from 'three/webgpu'
import { type N, texture } from './tsl.ts'

/**
 * One small repeating noise texture that the whole engine shares. Reading it
 * costs a fraction of computing noise in a shader, and the same data is
 * available to CPU code, so grass on the GPU and hair on the CPU feel the same gust.
 *
 *   R  broad, soft noise     G  a second, unrelated one
 *   B  cells (dark centers)  A  fine white noise
 */
export const NOISE_SIZE = 256

const data = build()

export const noiseTexture = /* @__PURE__ */ (() => {
  const t = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.colorSpace = THREE.NoColorSpace
  t.needsUpdate = true
  return t
})()

/** Read the shared noise in a shader. `uv` 0..1 covers one repeat. Pass `level` in vertex shaders. */
export const noiseAt = (uv: N, level?: N): N => (level === undefined ? texture(noiseTexture, uv) : texture(noiseTexture, uv).level(level))

/** Read one channel of the same noise on the CPU, 0..1. */
export function noiseAtCpu(u: number, v: number, channel: 0 | 1 | 2 | 3): number {
  const n = NOISE_SIZE
  // Match the half-texel offset of GPU filtering.
  const x = (u - Math.floor(u)) * n - 0.5
  const y = (v - Math.floor(v)) * n - 0.5
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const at = (i: number, j: number) => data[(((j + n) % n) * n + ((i + n) % n)) * 4 + channel] / 255
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), x - x0), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), x - x0), y - y0)
}

function build(): Uint8Array<ArrayBuffer> {
  const n = NOISE_SIZE
  const out = new Uint8Array(new ArrayBuffer(n * n * 4))
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  // Gradient noise on a wrapping lattice of `cells` per side.
  const perlin = (x: number, y: number, cells: number, seed: number) => {
    const gx = (x / n) * cells
    const gy = (y / n) * cells
    const x0 = Math.floor(gx)
    const y0 = Math.floor(gy)
    const fx = gx - x0
    const fy = gy - y0
    const g = (i: number, j: number) => {
      const a = hash01(((i % cells) + cells) % cells, ((j % cells) + cells) % cells, seed) * Math.PI * 2
      return Math.cos(a) * (gx - i) + Math.sin(a) * (gy - j)
    }
    const u = fade(fx)
    const v = fade(fy)
    return lerp(lerp(g(x0, y0), g(x0 + 1, y0), u), lerp(g(x0, y0 + 1), g(x0 + 1, y0 + 1), u), v)
  }
  const fbm = (x: number, y: number, cells: number, seed: number) => {
    let sum = 0
    let amp = 0.5
    for (let o = 0; o < 5; o++, amp *= 0.5) sum += perlin(x, y, cells << o, seed + o) * amp
    return Math.max(0, Math.min(1, sum * 1.05 + 0.5))
  }
  const cells = 16
  const points = Array.from({ length: cells * cells }, (_, i) => [hash01(i, 1, 77), hash01(i, 2, 77)])
  const worley = (x: number, y: number) => {
    const gx = (x / n) * cells
    const gy = (y / n) * cells
    const cx = Math.floor(gx)
    const cy = Math.floor(gy)
    let best = 9
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const p = points[((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells)]
        best = Math.min(best, (cx + i + p[0] - gx) ** 2 + (cy + j + p[1] - gy) ** 2)
      }
    return Math.min(1, Math.sqrt(best))
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4
      out[i] = fbm(x, y, 4, 11) * 255
      out[i + 1] = fbm(x, y, 4, 47) * 255
      out[i + 2] = worley(x, y) * 255
      out[i + 3] = hashInt(x, y, 5) & 255
    }
  return out
}
