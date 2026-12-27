import { clamp, hash01, lerp } from '@gf/core'
import * as THREE from 'three/webgpu'

/** Texels per side of the repeating noise volume that gives clouds their shape. */
export const CLOUD_NOISE = 64

let cached: THREE.Data3DTexture | null = null

/**
 * A small repeating 3D noise volume, built once on first use.
 *
 *   R  billows: rounded bumps, large to small, like cauliflower
 *   G  finer billows, for edges
 */
export function cloudVolume(): THREE.Data3DTexture {
  if (cached) return cached
  const t = new THREE.Data3DTexture(buildCloudNoise(CLOUD_NOISE), CLOUD_NOISE, CLOUD_NOISE, CLOUD_NOISE)
  t.format = THREE.RGFormat
  t.type = THREE.UnsignedByteType
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.unpackAlignment = 1
  t.colorSpace = THREE.NoColorSpace
  t.needsUpdate = true
  cached = t
  return t
}

/** Two channels per texel, 0..255. High values are inside a billow. Repeats in every direction. */
export function buildCloudNoise(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(n * n * n * 2))
  const octaves = [3, 6, 12, 24].map((cells, o) => worleyVolume(n, cells, 31 + o))
  for (let i = 0; i < n * n * n; i++) {
    const [a, b, c, d] = [octaves[0][i], octaves[1][i], octaves[2][i], octaves[3][i]]
    // Stretch to the full range; averaged cells bunch up around the middle.
    out[i * 2] = clamp((a * 0.58 + b * 0.3 + c * 0.12 - 0.34) * 1.62, 0, 1) * 255
    out[i * 2 + 1] = clamp((b * 0.45 + c * 0.35 + d * 0.2 - 0.34) * 1.62, 0, 1) * 255
  }
  return out
}

/** 1 at feature points falling to 0 between them, on a wrapping grid. */
function worleyVolume(n: number, cells: number, seed: number): Float32Array {
  const px = new Float32Array(cells ** 3)
  const py = new Float32Array(cells ** 3)
  const pz = new Float32Array(cells ** 3)
  for (let i = 0; i < cells ** 3; i++) {
    px[i] = lerp(0.1, 0.9, hash01(i, 1, seed))
    py[i] = lerp(0.1, 0.9, hash01(i, 2, seed))
    pz[i] = lerp(0.1, 0.9, hash01(i, 3, seed))
  }
  const out = new Float32Array(n * n * n)
  const wrap = (i: number) => (i + cells) % cells
  let k = 0
  for (let z = 0; z < n; z++) {
    const gz = ((z + 0.5) / n) * cells
    const cz = Math.floor(gz)
    for (let y = 0; y < n; y++) {
      const gy = ((y + 0.5) / n) * cells
      const cy = Math.floor(gy)
      for (let x = 0; x < n; x++) {
        const gx = ((x + 0.5) / n) * cells
        const cx = Math.floor(gx)
        let best = 4
        for (let dz = -1; dz <= 1; dz++) {
          const wz = wrap(cz + dz) * cells * cells
          for (let dy = -1; dy <= 1; dy++) {
            const wy = wz + wrap(cy + dy) * cells
            for (let dx = -1; dx <= 1; dx++) {
              const i = wy + wrap(cx + dx)
              const ex = cx + dx + px[i] - gx
              const ey = cy + dy + py[i] - gy
              const ez = cz + dz + pz[i] - gz
              const d = ex * ex + ey * ey + ez * ez
              if (d < best) best = d
            }
          }
        }
        out[k++] = Math.max(0, 1 - best * 1.15)
      }
    }
  }
  return out
}
