import { hash01 } from '@gf/core'
import * as THREE from 'three/webgpu'

/**
 * Writing for rune circles. Four alphabets of sixteen signs, drawn from strokes
 * and stored as distances, so they stay sharp at any size.
 *
 * `runic`: straight cuts, as if carved. `arcane`: circles, crescents, and
 * crosses. `seal`: square-cornered stamps. `stars`: small constellations.
 */
export type GlyphSet = 'runic' | 'arcane' | 'seal' | 'stars'
export const glyphSets: readonly GlyphSet[] = ['runic', 'arcane', 'seal', 'stars']
export const GLYPHS_PER_SET = 16
export const GLYPH_SIZE = 64
/** Distance covered by the full 0..1 range of the texture, in glyph heights. */
export const GLYPH_RANGE = 0.5

type Stroke = readonly (readonly [number, number])[]

const line = (...p: number[]): Stroke => {
  const out: [number, number][] = []
  for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]])
  return out
}
const arc = (x: number, y: number, r: number, from = 0, to = 360): Stroke => {
  const n = Math.max(4, Math.ceil(Math.abs(to - from) / 18))
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180
    return [x + Math.cos(a) * r, y + Math.sin(a) * r] as const
  })
}
const dot = (x: number, y: number): Stroke => line(x, y, x + 0.001, y)

// Coordinates run 0..1, with y up.
const runic: Stroke[][] = [
  [line(0.3, 0.05, 0.3, 0.95, 0.75, 0.7), line(0.3, 0.68, 0.72, 0.45)],
  [line(0.28, 0.05, 0.28, 0.95, 0.72, 0.6, 0.72, 0.05)],
  [line(0.35, 0.05, 0.35, 0.95), line(0.35, 0.75, 0.75, 0.52, 0.35, 0.3)],
  [line(0.3, 0.05, 0.3, 0.95, 0.72, 0.68), line(0.3, 0.66, 0.72, 0.4)],
  [line(0.28, 0.05, 0.28, 0.95, 0.7, 0.72, 0.28, 0.5, 0.72, 0.05)],
  [line(0.7, 0.92, 0.3, 0.5, 0.7, 0.08)],
  [line(0.22, 0.08, 0.78, 0.92), line(0.22, 0.92, 0.78, 0.08)],
  [line(0.25, 0.05, 0.25, 0.95), line(0.75, 0.05, 0.75, 0.95), line(0.25, 0.68, 0.75, 0.36)],
  [line(0.5, 0.05, 0.5, 0.95), line(0.25, 0.66, 0.75, 0.4)],
  [line(0.6, 0.95, 0.3, 0.72, 0.6, 0.5), line(0.42, 0.52, 0.7, 0.28, 0.42, 0.05)],
  [line(0.5, 0.05, 0.5, 0.95), line(0.5, 0.95, 0.76, 0.72), line(0.5, 0.05, 0.24, 0.28)],
  [line(0.5, 0.05, 0.5, 0.95), line(0.2, 0.95, 0.5, 0.58, 0.8, 0.95)],
  [line(0.68, 0.95, 0.34, 0.7, 0.68, 0.38, 0.34, 0.05)],
  [line(0.5, 0.05, 0.5, 0.95), line(0.22, 0.68, 0.5, 0.95, 0.78, 0.68)],
  [line(0.2, 0.05, 0.2, 0.92, 0.5, 0.62, 0.8, 0.92, 0.8, 0.05)],
  [line(0.5, 0.95, 0.78, 0.68, 0.5, 0.4, 0.22, 0.68, 0.5, 0.95), line(0.5, 0.4, 0.24, 0.08), line(0.5, 0.4, 0.76, 0.08)],
]

const arcane: Stroke[][] = [
  [arc(0.5, 0.5, 0.34), dot(0.5, 0.5)],
  [arc(0.44, 0.5, 0.38, 55, 305), arc(0.62, 0.5, 0.32, 100, 260)],
  [arc(0.5, 0.64, 0.22), line(0.5, 0.42, 0.5, 0.05), line(0.3, 0.23, 0.7, 0.23)],
  [arc(0.5, 0.56, 0.19), line(0.5, 0.37, 0.5, 0.05), line(0.32, 0.2, 0.68, 0.2), arc(0.5, 0.94, 0.19, 180, 360)],
  [arc(0.42, 0.4, 0.25), line(0.6, 0.58, 0.88, 0.88), line(0.64, 0.9, 0.88, 0.88, 0.88, 0.64)],
  [arc(0.36, 0.72, 0.2, -60, 170), line(0.46, 0.55, 0.2, 0.3, 0.84, 0.3), line(0.66, 0.62, 0.66, 0.06)],
  [line(0.5, 0.95, 0.18, 0.42, 0.82, 0.42, 0.5, 0.95), line(0.5, 0.42, 0.5, 0.04), line(0.32, 0.2, 0.68, 0.2)],
  [arc(0.5, 0.5, 0.36), line(0.14, 0.5, 0.86, 0.5)],
  [line(0.5, 0.9, 0.12, 0.16, 0.88, 0.16, 0.5, 0.9), line(0.28, 0.48, 0.72, 0.48)],
  [line(0.5, 0.1, 0.12, 0.84, 0.88, 0.84, 0.5, 0.1)],
  [arc(0.5, 0.36, 0.26), line(0.5, 0.62, 0.5, 0.96), line(0.34, 0.8, 0.66, 0.8), dot(0.5, 0.36)],
  [arc(0.3, 0.5, 0.17), arc(0.7, 0.5, 0.17), line(0.5, 0.08, 0.5, 0.92)],
  [arc(0.5, 0.5, 0.36, 20, 340), arc(0.5, 0.5, 0.17, 200, 520)],
  [line(0.5, 0.96, 0.5, 0.04), arc(0.5, 0.66, 0.26, 180, 360), arc(0.5, 0.34, 0.26, 0, 180)],
  [arc(0.5, 0.5, 0.4, 210, 330), arc(0.5, 0.06, 0.52, 35, 145), arc(0.5, 0.42, 0.12)],
  [line(0.5, 0.95, 0.5, 0.05), line(0.1, 0.5, 0.9, 0.5), line(0.24, 0.76, 0.76, 0.24), line(0.24, 0.24, 0.76, 0.76)],
]

function seal(i: number): Stroke[] {
  // Square strokes on a grid, mirrored so they read as deliberate.
  const s: Stroke[] = [line(0.12, 0.92, 0.88, 0.92), line(0.12, 0.08, 0.88, 0.08)]
  const h = (k: number) => hash01(i, k, 911)
  if (h(1) < 0.55) s.push(line(0.12, 0.92, 0.12, 0.08), line(0.88, 0.92, 0.88, 0.08))
  else s.push(line(0.5, 0.92, 0.5, 0.08))
  const y1 = h(2) < 0.5 ? 0.64 : 0.7
  const y2 = h(3) < 0.5 ? 0.36 : 0.3
  if (h(4) < 0.7) s.push(line(0.3, y1, 0.7, y1))
  if (h(5) < 0.7) s.push(line(0.3, y2, 0.7, y2))
  if (h(6) < 0.5) s.push(line(0.3, y1, 0.3, y2), line(0.7, y1, 0.7, y2))
  else if (h(7) < 0.6) s.push(line(0.32, 0.92, 0.32, y1), line(0.68, 0.92, 0.68, y1))
  if (h(8) < 0.45) s.push(line(0.12, 0.5, 0.3, 0.5), line(0.7, 0.5, 0.88, 0.5))
  if (h(9) < 0.5) s.push(dot(0.5, 0.5))
  return s
}

function stars(i: number): Stroke[] {
  const h = (k: number) => hash01(i, k, 577)
  const n = 3 + Math.floor(h(0) * 3)
  const p: [number, number][] = []
  for (let k = 0; k < n; k++) p.push([0.14 + 0.72 * h(k * 2 + 1), 0.08 + (0.84 * (k + 0.15 + 0.7 * h(k * 2 + 2))) / n])
  return [p, ...p.map(([x, y]) => arc(x, y, 0.055, 0, 360)), ...p.map(([x, y]) => dot(x, y))]
}

/** Signs as distance to the nearest stroke: 1 on the stroke, 0 at `GLYPH_RANGE` away. One layer per sign. */
export function bakeGlyphs(): THREE.DataArrayTexture {
  const all: Stroke[][] = [
    ...runic,
    ...arcane,
    ...Array.from({ length: GLYPHS_PER_SET }, (_, i) => seal(i)),
    ...Array.from({ length: GLYPHS_PER_SET }, (_, i) => stars(i)),
  ]
  const n = GLYPH_SIZE
  const px = new Uint8Array(n * n * all.length)
  // Leave a margin so a stroke's glow isn't cut off at the cell's edge.
  const inset = 0.14
  all.forEach((strokes, layer) => {
    const segs: number[] = []
    for (const s of strokes)
      for (let i = 1; i < s.length; i++)
        segs.push(...[s[i - 1], s[i]].flatMap(([x, y]) => [inset + x * (1 - inset * 2), inset + y * (1 - inset * 2)]))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n
        const v = (y + 0.5) / n
        let best = 9
        for (let k = 0; k < segs.length; k += 4) {
          const bx = segs[k + 2] - segs[k]
          const by = segs[k + 3] - segs[k + 1]
          const ax = u - segs[k]
          const ay = v - segs[k + 1]
          const t = Math.max(0, Math.min(1, (ax * bx + ay * by) / (bx * bx + by * by)))
          const dx = ax - bx * t
          const dy = ay - by * t
          best = Math.min(best, dx * dx + dy * dy)
        }
        px[(layer * n + y) * n + x] = Math.round(255 * Math.max(0, 1 - Math.sqrt(best) / GLYPH_RANGE))
      }
    }
  })
  const t = new THREE.DataArrayTexture(px, n, n, all.length)
  t.format = THREE.RedFormat
  t.type = THREE.UnsignedByteType
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.unpackAlignment = 1
  t.needsUpdate = true
  return t
}
