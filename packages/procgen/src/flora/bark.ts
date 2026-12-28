import { clamp, hash01, lerp, smoothstep } from '@gf/core'
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three'
import type { FloraWork } from './work.ts'

/** Bark patterns, in the order their layers are stored. */
export const BARKS = ['ridged', 'plates', 'smooth', 'birch', 'flaky', 'fibrous', 'rings', 'culm', 'waxy'] as const
export type BarkStyle = (typeof BARKS)[number]

const SIZE = 256

/** Smooth noise that repeats every `px` by `py` cells. */
function tiled(x: number, y: number, px: number, py: number, seed: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const u = fx * fx * (3 - 2 * fx)
  const v = fy * fy * (3 - 2 * fy)
  const at = (i: number, j: number) => hash01(((i % px) + px) % px, ((j % py) + py) % py, seed)
  return lerp(lerp(at(x0, y0), at(x0 + 1, y0), u), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), u), v)
}
const fbm = (u: number, v: number, px: number, py: number, seed: number, octaves = 4) => {
  let sum = 0
  let amp = 0.5
  let total = 0
  for (let o = 0; o < octaves; o++, amp *= 0.5) {
    const k = 1 << o
    sum += tiled(u * px * k, v * py * k, px * k, py * k, seed + o) * amp
    total += amp
  }
  return sum / total
}
/** Distance to the nearest and second nearest scattered point, and a random number for the nearest. */
function cells(u: number, v: number, px: number, py: number, seed: number): [number, number, number] {
  const x = u * px
  const y = v * py
  const cx = Math.floor(x)
  const cy = Math.floor(y)
  let a = 9
  let b = 9
  let id = 0
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const wi = (((cx + i) % px) + px) % px
      const wj = (((cy + j) % py) + py) % py
      const d = Math.hypot(cx + i + hash01(wi, wj, seed) - x, cy + j + hash01(wi, wj, seed + 1) - y)
      if (d < a) {
        b = a
        a = d
        id = hash01(wi, wj, seed + 2)
      } else if (d < b) b = d
    }
  return [a, b, id]
}

/** Height and tone of each bark at a point. `u` runs around the trunk and `v` up it. */
const patterns: Record<BarkStyle, (u: number, v: number) => [number, number]> = {
  /** Deep interlacing furrows: oak, elm, chestnut, ash. */
  ridged(u, v) {
    const w = u + (fbm(u, v, 3, 3, 11) - 0.5) * 0.16
    const a = Math.abs(tiled(w * 9, v * 2.0, 9, 2, 21) * 2 - 1)
    const b = Math.abs(tiled(w * 11 + 0.4, v * 3.0, 11, 3, 31) * 2 - 1)
    const net = Math.min(a, b * 1.15)
    const rough = fbm(u, v, 12, 9, 41)
    const h = smoothstep(0.02, 0.42, net) * 0.78 + rough * 0.22
    return [h, h * 0.72 + rough * 0.28]
  },
  /** Big plates divided by dark cracks: old pines. */
  plates(u, v) {
    const w = u + (fbm(u, v, 4, 4, 5) - 0.5) * 0.13
    const k = v + (fbm(u, v, 4, 4, 9) - 0.5) * 0.12
    const [a, b, id] = cells(w, k, 5, 4, 51)
    const crack = smoothstep(0.02, 0.2, b - a)
    const flakes = Math.floor((fbm(u, v, 7, 10, 61) + id) * 5) / 5 - Math.floor(id * 5) / 5
    const fine = fbm(u, v, 16, 20, 71)
    const h = crack * (0.62 + flakes * 0.3) + fine * 0.12
    return [clamp(h, 0, 1), crack * (0.5 + id * 0.3 + flakes * 0.18) + fine * 0.16]
  },
  /** Skin-smooth with faint bands: beech, cherry, young maple. */
  smooth(u, v) {
    const band = fbm(u, v, 2, 16, 81)
    const blotch = fbm(u, v, 3, 3, 91)
    const scar = smoothstep(0.7, 0.86, tiled(u * 5, v * 26, 5, 26, 95)) * smoothstep(0.52, 0.66, tiled(u * 3, v * 7, 3, 7, 96))
    const h = 0.62 + (band - 0.5) * 0.16 - scar * 0.22
    return [h, 0.52 + (blotch - 0.5) * 0.7 + (band - 0.5) * 0.25 - scar * 0.3]
  },
  /** White, with dark dashes and torn patches. */
  birch(u, v) {
    const dash = smoothstep(0.66, 0.8, tiled(u * 6 + v * 0.0, v * 34, 6, 34, 101)) * smoothstep(0.42, 0.62, tiled(u * 5, v * 9, 5, 9, 102))
    const [a, , id] = cells(u, v, 2, 3, 111)
    const eye = id > 0.45 ? smoothstep(0.34, 0.16, a * (1 + Math.abs(tiled(u * 14, v * 20, 14, 20, 113) - 0.5) * 1.2)) : 0
    const peel = fbm(u, v, 3, 14, 121)
    const dark = Math.max(dash * 0.85, eye)
    return [0.7 + (peel - 0.5) * 0.24 - dark * 0.5, clamp(0.86 + (peel - 0.5) * 0.22 - dark, 0, 1)]
  },
  /** Small lifting scales: spruce, hemlock, old maple. */
  flaky(u, v) {
    const w = u + (fbm(u, v, 5, 5, 131) - 0.5) * 0.1
    const [a, b, id] = cells(w, v, 9, 8, 141)
    const edge = smoothstep(0.0, 0.22, b - a)
    const curl = clamp(1 - a * 1.1, 0, 1)
    const fine = fbm(u, v, 20, 20, 151)
    return [edge * (0.4 + id * 0.35 + curl * 0.2) + fine * 0.15, edge * (0.34 + id * 0.36) + fine * 0.3]
  },
  /** Long stringy strips: cedar, cypress, redwood. */
  fibrous(u, v) {
    const w = u + (fbm(u, v, 3, 2, 161) - 0.5) * 0.09
    const strip = Math.abs(tiled(w * 14, v * 1.0, 14, 1, 171) * 2 - 1)
    const thread = fbm(w, v, 34, 3, 181, 3)
    const h = smoothstep(0.02, 0.5, strip) * 0.62 + thread * 0.38
    return [h, h * 0.65 + thread * 0.35]
  },
  /** Stacked rings left by old fronds: palms. */
  rings(u, v) {
    const k = v * 9 + (fbm(u, v, 5, 3, 191) - 0.5) * 0.7
    const f = k - Math.floor(k)
    const lip = smoothstep(0, 0.72, f) * (1 - smoothstep(0.86, 1, f))
    const thread = fbm(u, v, 30, 6, 201, 3)
    return [lip * 0.72 + thread * 0.28, 0.3 + lip * 0.4 + thread * 0.3]
  },
  /** One smooth joint per repeat: bamboo and cane. */
  culm(u, v) {
    const d = Math.min(v, 1 - v)
    const ridge = smoothstep(0.03, 0.008, Math.abs(d - 0.012))
    const powder = smoothstep(0.1, 0.02, d) * (1 - ridge)
    const thread = fbm(u, v, 40, 3, 211, 3)
    return [0.45 + ridge * 0.5, clamp(0.55 + powder * 0.36 - ridge * 0.35 + (thread - 0.5) * 0.24, 0, 1)]
  },
  /** Plain skin with small bumps: cacti, succulents, gourds. */
  waxy(u, v) {
    const [a, , id] = cells(u, v, 9, 9, 221)
    const bump = smoothstep(0.22, 0.05, a)
    const blotch = fbm(u, v, 4, 4, 231)
    return [0.5 + bump * 0.4, clamp(0.42 + (blotch - 0.5) * 0.5 + bump * 0.4 * id, 0, 1)]
  },
}

/** The pixels of every bark, one layer after another. R tone, G and B the surface normal, A height. */
export function paintBark(): Uint8Array<ArrayBuffer> {
  const n = SIZE
  const data = new Uint8Array(new ArrayBuffer(n * n * 4 * BARKS.length))
  const h = new Float32Array(n * n)
  BARKS.forEach((name, layer) => {
    const f = patterns[name]
    const at = layer * n * n * 4
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const [height, tone] = f((x + 0.5) / n, (y + 0.5) / n)
        h[y * n + x] = height
        data[at + (y * n + x) * 4] = clamp(tone, 0, 1) * 255
        data[at + (y * n + x) * 4 + 3] = clamp(height, 0, 1) * 255
      }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]
        const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]
        const k = 3.4
        const l = Math.hypot(dx * k, dy * k, 1)
        data[at + (y * n + x) * 4 + 1] = ((-dx * k * 0.5) / l + 0.5) * 255
        data[at + (y * n + x) * 4 + 2] = ((-dy * k * 0.5) / l + 0.5) * 255
      }
  })
  return data
}

let cache: DataArrayTexture | null = null

/** All barks as one texture array. Paints them on the spot if they aren't ready, which takes half a second. */
export function barkTexture(): DataArrayTexture {
  cache ??= textureOf(paintBark())
  return cache
}

/** Have the barks painted elsewhere, so that `barkTexture` finds them ready. */
export async function readyBark(work: FloraWork): Promise<void> {
  const bytes = cache ? null : await work.bark()
  if (bytes) cache ??= textureOf(bytes)
}

function textureOf(data: Uint8Array<ArrayBuffer>): DataArrayTexture {
  const t = new DataArrayTexture(data, SIZE, SIZE, BARKS.length)
  t.format = RGBAFormat
  t.type = UnsignedByteType
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.colorSpace = NoColorSpace
  t.needsUpdate = true
  return t
}
