import { clamp, fbm2, Rng, saturate, smoothstep, worley2 } from '@gf/core'
import * as THREE from 'three/webgpu'

/**
 * Particle sprites, drawn by functions instead of loaded from files. Each one
 * is a height: 1 is the hottest or thickest point and 0 is empty. Effects turn
 * height into color through a palette, and dissolve a sprite by raising the
 * height it takes to be visible, which keeps its edges crisp to the end.
 */
type Shape = (x: number, y: number, rng: Rng) => number

const len = Math.hypot
/** Distance to a line segment. */
const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax
  const dy = by - ay
  const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return len(x - ax - dx * t, y - ay - dy * t)
}
const dome = (d: number, r: number) => Math.sqrt(Math.max(0, 1 - (d / r) ** 2))
const line = (d: number, w: number) => saturate(1 - d / w)

/** A cloud of overlapping balls with a lumpy surface. Seeds give different silhouettes. */
const puff =
  (seed: number, lumps: number, rough: number): Shape =>
  (x, y) => {
    const r = new Rng(seed)
    let h = 0
    for (let i = 0; i < lumps; i++) {
      const a = (i / lumps) * Math.PI * 2 + r.range(-0.4, 0.4)
      const d = i === 0 ? 0 : r.range(0.22, 0.42)
      const s = i === 0 ? 0.62 : r.range(0.3, 0.46)
      h = Math.max(h, dome(len(x - Math.cos(a) * d, y - Math.sin(a) * d), s) * (0.75 + 0.25 * s))
    }
    const n = fbm2(x * 2.6 + seed * 7.1, y * 2.6 - seed * 3.3, { octaves: 4 }) * 0.5 + 0.5
    return saturate(h * (1 - rough) + h * n * rough * 1.5 - (1 - h) * 0.04)
  }

/**
 * Smoke: lumps of very different sizes that melt into each other. Space is bent
 * before anything is measured, so the outline curls and frays instead of being
 * a row of balls, which people see as a shape and not as smoke.
 */
const plume = (seed: number, lumps: number, bend: number): Shape => {
  const r = new Rng(seed)
  const balls = Array.from({ length: lumps }, (_, i) => {
    const a = i * 2.39996 + r.range(-0.5, 0.5)
    const s = i === 0 ? 0.5 : 0.42 * r.range(0.35, 1)
    const d = i === 0 ? 0 : (0.62 - s * 0.55) * r.range(0.75, 1.1)
    return [Math.cos(a) * d, Math.sin(a) * d, s]
  })
  const curl = { octaves: 3, gain: 0.45 }
  return (x, y) => {
    const u = x + fbm2(x * 1.15 + seed * 5.1, y * 1.15 - seed, curl) * bend
    const v = y + fbm2(x * 1.15 - seed * 2.3, y * 1.15 + seed * 3.7, curl) * bend
    let mass = 0
    let top = 0
    for (const [bx, by, s] of balls) {
      const k = Math.max(0, 1 - (((u - bx) ** 2 + (v - by) ** 2) / (s * s)) * 0.5) ** 1.6
      mass += k * s
      top = Math.max(top, k * (0.6 + s * 0.7))
    }
    const n = fbm2(u * 1.7 + seed * 7.1, v * 1.7 - seed * 3.3, { octaves: 3 }) * 0.5 + 0.5
    return saturate(Math.min(1, 0.6 * top + 0.65 * mass) * (0.6 + 0.62 * n) - 0.02) * smoothstep(1.02, 0.8, len(x, y))
  }
}

/** Strokes on a small grid: simple, sharp, and not from any real alphabet. */
const rune =
  (seed: number): Shape =>
  (x, y) => {
    const r = new Rng(`rune${seed}`)
    const px = [-0.42, 0, 0.42]
    const py = [-0.68, -0.22, 0.22, 0.68]
    let d = seg(x, y, r.pick(px), -0.68, r.pick(px), 0.68)
    for (let i = 0, n = r.int(2, 4); i < n; i++) d = Math.min(d, seg(x, y, r.pick(px), r.pick(py), r.pick(px), r.pick(py)))
    return line(d, 0.17) ** 0.7
  }

export const spriteShapes = {
  /** A soft ball of light. */
  glow: (x, y) => saturate(1 - len(x, y)) ** 1.7,
  /** A solid, slightly soft dot. */
  ember: (x, y) => dome(len(x, y), 0.72) ** 0.7,
  /** A long, thin, tapered streak. Made for stretching along motion. */
  spark: (x, y) => saturate(1 - Math.abs(x) / (0.34 * (1 - Math.abs(y) ** 1.6) + 1e-3)) * (1 - Math.abs(y) ** 2),
  /** Four long points and four short ones. */
  star: (x, y) => {
    const a = saturate(1 - Math.abs(x) * 9 * (0.15 + Math.abs(y))) * (1 - Math.abs(y))
    const b = saturate(1 - Math.abs(y) * 9 * (0.15 + Math.abs(x))) * (1 - Math.abs(x))
    const u = (x + y) * Math.SQRT1_2
    const v = (x - y) * Math.SQRT1_2
    const c = saturate(1 - Math.abs(u) * 14 * (0.12 + Math.abs(v))) * saturate(1 - Math.abs(v) * 2)
    const d = saturate(1 - Math.abs(v) * 14 * (0.12 + Math.abs(u))) * saturate(1 - Math.abs(u) * 2)
    return saturate(Math.max(a, b, c * 0.7, d * 0.7) + saturate(1 - len(x, y) * 3.4) * 0.8)
  },
  smoke: plume(3, 7, 0.2),
  smoke2: plume(11, 8, 0.24),
  puff: puff(5, 8, 0.25),
  /** A soft bank of fog, wispy at the ends and without lumps. */
  bank: (x, y) => {
    const warp = fbm2(x * 1.1 + 3, y * 1.6 + 8, { octaves: 3 })
    const d = len(x + warp * 0.25, y * 1.05 + warp * 0.3)
    const n = fbm2(x * 1.7 + warp + 20, y * 3.4 - 6, { octaves: 4 }) * 0.5 + 0.5
    return saturate(saturate(1 - d * 1.08) ** 1.4 * (0.45 + 0.9 * n))
  },
  dust: (x, y) => {
    const d = len(x, y)
    const n = fbm2(x * 2.2 + 9, y * 2.2 - 4, { octaves: 5 }) * 0.5 + 0.5
    return saturate(saturate(1 - d * 1.02) * 1.3 * (0.8 + 0.28 * n))
  },
  /** A lick of flame: round base, whipping tip. */
  flame: (x, y) => {
    const t = (y + 0.95) / 1.9
    if (t < 0 || t > 1) return 0
    const bend = Math.sin(t * 4.2 + 0.6) * 0.16 * t
    const w = 0.52 * Math.sin(Math.min(1, t * 1.9 + 0.12) * Math.PI * 0.5) * (1 - t) ** 0.72 + 0.004
    const d = Math.abs(x - bend) / w
    return saturate(1 - d) ** 0.75 * (1 - t * 0.55)
  },
  snowflake: (x, y) => {
    const d = len(x, y)
    if (d > 0.98) return 0
    let a = Math.atan2(y, x)
    const step = Math.PI / 3
    a = Math.abs(((a % step) + step * 1.5) % step) - step / 2
    const px = Math.cos(a) * d
    const py = Math.abs(Math.sin(a) * d)
    let v = line(seg(px, py, 0, 0, 0.92, 0), 0.055)
    for (const [at, l] of [
      [0.34, 0.2],
      [0.56, 0.26],
      [0.76, 0.14],
    ])
      v = Math.max(v, line(seg(px, py, at, 0, at + l * 0.55, l), 0.05))
    return v ** 0.6
  },
  /** A soft flake for heavy snowfall. */
  flake: (x, y) => saturate(1.15 - len(x, y) * (1.15 + 0.18 * Math.cos(Math.atan2(y, x) * 6))) ** 0.8,
  leaf: (x, y) => {
    const t = (y + 0.9) / 1.8
    if (t < 0 || t > 1) return 0
    const w = 0.46 * Math.sin(Math.PI * t ** 0.8) * (1 - t * 0.2)
    const d = Math.abs(x) / (w + 1e-3)
    if (d > 1) return 0
    const rib = Math.min(Math.abs(x) * 9, Math.abs(((t * 9 - Math.abs(x) * 4) % 1) - 0.5) * 3 + 0.25)
    return 0.55 + 0.45 * saturate(1 - d) ** 0.5 - 0.22 * (1 - saturate(rib))
  },
  petal: (x, y) => {
    const t = (y + 0.9) / 1.8
    if (t < 0 || t > 1) return 0
    const w = 0.56 * Math.sin(Math.PI * t ** 1.35) ** 0.8
    const notch = saturate((t - 0.86) * 7 - Math.abs(x) * 5)
    const d = Math.abs(x) / (w + 1e-3)
    return d > 1 ? 0 : saturate((0.5 + 0.5 * dome(d, 1)) * (1 - notch * 1.6) - (1 - t) * 0.12)
  },
  feather: (x, y) => {
    const t = (y + 0.95) / 1.9
    if (t < 0 || t > 1) return 0
    const cx = Math.sin(t * 1.7 - 0.4) * 0.14
    const w = 0.34 * Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.1)) ** 0.6 * smoothstep(0.06, 0.24, t)
    const d = Math.abs(x - cx)
    const barb = 0.5 + 0.5 * Math.sin((t * 34 - d * 26) * 1.0)
    const vane = d < w ? 0.55 + 0.35 * (1 - d / w) - 0.2 * barb * smoothstep(0.3, 1, d / w) : 0
    return Math.max(vane, line(d, 0.035) * smoothstep(0, 0.05, t))
  },
  /** An angular splinter with one bright facet. */
  shard: (x, y) => {
    const t = (y + 0.95) / 1.9
    if (t < 0 || t > 1) return 0
    const l = -0.3 * Math.min(t * 3.2, (1 - t) * 1.25)
    const r = 0.36 * Math.min(t * 1.8, (1 - t) * 2.1)
    if (x < l || x > r) return 0
    const crease = (r + l) * 0.5 + 0.06 * Math.sin(t * 5)
    return x < crease ? 0.95 - 0.25 * t : 0.5 + 0.15 * t
  },
  droplet: (x, y) => {
    const t = (y + 0.9) / 1.8
    if (t < 0 || t > 1) return 0
    const w = 0.4 * Math.sqrt(Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.02))) * (1 - t) ** 0.55 * 1.3
    const d = Math.abs(x) / (w + 1e-3)
    return d > 1 ? 0 : 0.35 + 0.65 * Math.max(dome(d, 1) * 0.6, saturate(1 - len(x + 0.12, y + 0.35) * 4))
  },
  /** A thrown splash of ink, with drops flung from the rim. */
  ink: (x, y) => {
    const a = Math.atan2(y, x)
    const d = len(x, y)
    const spikes = fbm2(Math.cos(a) * 2.3 + 5, Math.sin(a) * 2.3 + 2, { octaves: 4 }) * 0.5 + 0.5
    let v = saturate((0.32 + spikes ** 2.2 * 0.85 - d) * 7)
    const r = new Rng(9)
    for (let i = 0; i < 16; i++) {
      const b = r.range(0, Math.PI * 2)
      const q = r.range(0.45, 0.92)
      v = Math.max(v, saturate((r.range(0.02, 0.075) - len(x - Math.cos(b) * q, y - Math.sin(b) * q)) * 40))
    }
    return v
  },
  /** Where a raindrop lands: a few thin jets with a bead on each. */
  crown: (x, y) => {
    let h = 0
    for (const [a, l] of [
      [-0.95, 0.75],
      [-0.45, 1.15],
      [0.05, 1.45],
      [0.55, 1.1],
      [1, 0.7],
    ]) {
      const tx = Math.sin(a) * l * 0.62
      const ty = -0.85 + Math.cos(a) * l
      h = Math.max(h, line(seg(x, y, Math.sin(a) * 0.12, -0.85, tx * 0.8, ty * 0.8 - 0.17), 0.06) * 0.7, dome(len(x - tx, y - ty), 0.09))
    }
    return h
  },
  ring: (x, y) => line(Math.abs(len(x, y) - 0.78), 0.14) ** 0.8,
  bubble: (x, y) => {
    const d = len(x, y)
    return d > 0.9 ? 0 : Math.max(smoothstep(0.55, 0.88, d) * 0.7, saturate(1 - len(x + 0.32, y - 0.36) * 5))
  },
  /** Upright plus sign, for healing. */
  plus: (x, y) =>
    Math.max(Math.abs(x) < 0.2 && Math.abs(y) < 0.66 ? 1 : 0, Math.abs(y) < 0.2 && Math.abs(x) < 0.66 ? 1 : 0) *
    (0.7 + 0.3 * saturate(1 - len(x, y))),
  /** Ragged cinder that glows from its cracks. */
  cinder: (x, y) => {
    const d = len(x, y)
    const a = Math.atan2(y, x)
    const rim = 0.72 + 0.16 * Math.sin(a * 5 + 1) + 0.09 * Math.sin(a * 11)
    if (d > rim) return 0
    return 0.35 + 0.65 * saturate(1 - worley2(x * 2.4 + 3, y * 2.4).f1 * 1.6)
  },
  rune1: rune(1),
  rune2: rune(2),
  rune3: rune(5),
  rune4: rune(8),
} satisfies Record<string, Shape>

export type SpriteName = keyof typeof spriteShapes
export const spriteNames = Object.keys(spriteShapes) as SpriteName[]
export const spriteIndex = (name: SpriteName) => spriteNames.indexOf(name)

/** Light goes around smoke as if it were one round mass. Following every wisp makes it look like fur. */
const airy = new Set<SpriteName>(['smoke', 'smoke2', 'bank', 'dust'])

/** Averages a square picture over `r` texels each way, twice, which is close to a Gaussian blur. */
function blur(from: Float32Array, size: number, r: number): Float32Array {
  let a = from.slice()
  let b = new Float32Array(a.length)
  // Each round reads rows and writes columns, so four rounds blur both ways twice.
  for (let round = 0; round < 4; round++) {
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        let sum = 0
        for (let k = -r; k <= r; k++) sum += i + k < 0 || i + k >= size ? 0 : a[j * size + i + k]
        b[i * size + j] = sum / (r * 2 + 1)
      }
    ;[a, b] = [b, a]
  }
  return a
}

/** Up to four sprites as one number, for `pickSprite` to choose from in a shader. */
export function packSprites(list: SpriteName | readonly SpriteName[]): number {
  const names = typeof list === 'string' ? [list] : list
  if (names.length > 4)
    throw new Error(`A particle can use at most four sprites, not ${names.length}: ${names.join(', ')}. Leave some out.`)
  return names.reduce((sum, name, i) => sum + spriteIndex(name) * 64 ** i, 0)
}

/**
 * All sprites as one texture array. Red is height, green is fine noise for
 * dissolving, and blue and alpha are the surface direction for lighting smoke.
 */
export function bakeSprites(size = 96): THREE.DataArrayTexture {
  const n = spriteNames.length
  const data = new Uint8Array(new ArrayBuffer(size * size * 4 * n))
  const h = new Float32Array(size * size)
  spriteNames.forEach((name, layer) => {
    const f = spriteShapes[name] as Shape
    const rng = new Rng(name)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = ((i + 0.5) / size) * 2.1 - 1.05
        const y = ((j + 0.5) / size) * 2.1 - 1.05
        const v = saturate(f(x, y, rng))
        h[j * size + i] = Number.isFinite(v) ? v : 0
      }
    const at = (i: number, j: number) => h[clamp(j, 0, size - 1) * size + clamp(i, 0, size - 1)]
    const mass = airy.has(name) ? blur(h, size, Math.round(size * 0.05)) : h
    const slope = (i: number, j: number) => mass[clamp(j, 0, size - 1) * size + clamp(i, 0, size - 1)]
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const o = (layer * size * size + j * size + i) * 4
        // Keep the outermost texel empty, so mipmaps never bleed a hard box edge.
        const border = i === 0 || j === 0 || i === size - 1 || j === size - 1
        data[o] = border ? 0 : at(i, j) * 255
        data[o + 1] = (fbm2(i * 0.11 + layer * 17, j * 0.11, { octaves: 3 }) * 0.5 + 0.5) * 255
        const dx = (slope(i + 2, j) - slope(i - 2, j)) * size * 0.11
        const dy = (slope(i, j + 2) - slope(i, j - 2)) * size * 0.11
        const k = 1 / Math.sqrt(dx * dx + dy * dy + 1)
        data[o + 2] = clamp(-dx * k * 0.5 + 0.5, 0, 1) * 255
        data[o + 3] = clamp(-dy * k * 0.5 + 0.5, 0, 1) * 255
      }
  })
  const t = new THREE.DataArrayTexture(data, size, size, n)
  t.format = THREE.RGBAFormat
  t.type = THREE.UnsignedByteType
  t.colorSpace = THREE.NoColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 2
  t.needsUpdate = true
  return t
}
