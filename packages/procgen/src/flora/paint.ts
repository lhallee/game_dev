import { Rng } from '@gf/core'
import { ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, UnsignedByteType } from 'three'

/**
 * Paints leaves, needles, petals, and twigs into textures.
 *
 * Nothing here is a color. Each texture stores how light a brush mark is and
 * how deep it sits, and the material turns that into color with a palette. One
 * painting serves every season, and one oak texture serves every oak.
 *
 *   R  tone: light or dark brush mark     G  depth: 0 buried, 1 in front
 *   B  accent: petals, berries, grain     A  coverage
 */
export type Painter = (g: Brush, rng: Rng) => void

export type LeafShape = 'oval' | 'round' | 'birch' | 'heart' | 'lance' | 'oak' | 'maple' | 'chestnut' | 'waxy' | 'petal'

type Seg = [number, number, number, number, number, number]
/** Right half of each leaf from stem (0,0) to tip (0,1), as cubic curves. The left half mirrors it. */
const outlines: Record<LeafShape, { width: number; half: Seg[] }> = {
  oval: { width: 0.56, half: [[0.62, 0.1, 0.62, 0.62, 0, 1]] },
  round: { width: 0.92, half: [[0.72, 0.0, 0.66, 0.78, 0, 1]] },
  birch: {
    width: 0.72,
    half: [
      [0.3, 0.0, 0.62, 0.08, 0.5, 0.32],
      [0.42, 0.55, 0.14, 0.8, 0, 1],
    ],
  },
  heart: {
    width: 0.95,
    half: [
      [0.12, -0.2, 0.6, -0.12, 0.52, 0.3],
      [0.46, 0.62, 0.12, 0.8, 0, 1],
    ],
  },
  lance: { width: 0.24, half: [[0.6, 0.18, 0.5, 0.6, 0, 1]] },
  waxy: { width: 0.44, half: [[0.5, 0.2, 0.62, 0.7, 0, 1]] },
  petal: {
    width: 0.72,
    half: [
      [0.2, 0.2, 0.62, 0.75, 0.24, 0.98],
      [0.12, 1.02, 0.05, 0.92, 0, 0.92],
    ],
  },
  oak: {
    width: 0.74,
    half: [
      [0.04, 0.06, 0.1, 0.1, 0.12, 0.14],
      [0.3, 0.06, 0.42, 0.18, 0.2, 0.3],
      [0.46, 0.24, 0.62, 0.42, 0.24, 0.5],
      [0.5, 0.46, 0.6, 0.66, 0.2, 0.7],
      [0.4, 0.68, 0.4, 0.86, 0.16, 0.86],
      [0.2, 0.98, 0.06, 1, 0, 1],
    ],
  },
  maple: {
    width: 1.05,
    half: [
      [0.02, 0.05, 0.06, 0.08, 0.1, 0.08],
      [0.2, 0.02, 0.36, 0.0, 0.5, 0.02],
      [0.4, 0.1, 0.34, 0.16, 0.3, 0.22],
      [0.46, 0.26, 0.6, 0.36, 0.68, 0.5],
      [0.54, 0.48, 0.4, 0.48, 0.3, 0.52],
      [0.34, 0.6, 0.32, 0.66, 0.3, 0.72],
      [0.22, 0.68, 0.14, 0.64, 0.1, 0.6],
      [0.08, 0.76, 0.04, 0.9, 0, 1],
    ],
  },
  chestnut: {
    width: 0.36,
    half: [
      [0.3, 0.06, 0.44, 0.16, 0.4, 0.22],
      [0.5, 0.3, 0.56, 0.4, 0.44, 0.46],
      [0.54, 0.54, 0.46, 0.66, 0.34, 0.68],
      [0.36, 0.8, 0.1, 0.9, 0, 1],
    ],
  },
}

/** Draws in a square from -1 to 1 with +Y up. */
export class Brush {
  readonly g: OffscreenCanvasRenderingContext2D
  private readonly x: number
  private readonly y: number
  private readonly r: number

  constructor(g: OffscreenCanvasRenderingContext2D, x: number, y: number, size: number) {
    this.g = g
    this.x = x + size / 2
    this.y = y + size / 2
    this.r = size / 2
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.beginPath()
    // A margin keeps neighbors from bleeding into each other in the smaller mip levels.
    const m = size * 0.02
    g.rect(x + m, y + m, size - m * 2, size - m * 2)
    g.clip()
    g.lineCap = 'round'
    g.lineJoin = 'round'
  }
  end() {
    this.g.restore()
  }

  /** Draw relative to a point, turned by `angle` (0 points up, positive turns right). */
  private frame(x: number, y: number, angle: number, sx: number, sy: number) {
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const r = this.r
    this.g.setTransform(c * sx * r, s * sx * r, s * sy * r, -c * sy * r, this.x + x * r, this.y - y * r)
  }

  ink(tone: number, depth: number, accent = 0): string {
    const b = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255)
    return `rgb(${b(tone)},${b(depth)},${b(accent)})`
  }

  /** One leaf from its stem. The half that catches the light is lighter, and a vein divides them. */
  leaf(
    shape: LeafShape,
    x: number,
    y: number,
    angle: number,
    length: number,
    tone: number,
    depth: number,
    o: { width?: number; accent?: number; lit?: number; vein?: boolean } = {},
  ) {
    const { g } = this
    const s = outlines[shape]
    const { width = 1, accent = 0, vein = true } = o
    // Light comes from above, so whichever half faces up is brighter.
    const lit = o.lit ?? (Math.sin(angle) > 0 ? -1 : 1)
    const w = length * s.width * width
    for (const side of [-lit, lit]) {
      this.frame(x, y, angle, (w / 0.62) * side * 0.62, length)
      g.beginPath()
      g.moveTo(0, 0)
      for (const c of s.half) g.bezierCurveTo(c[0], c[1], c[2], c[3], c[4], c[5])
      // Overlap the middle slightly so no gap shows between the halves.
      g.lineTo(-0.03, 0.9)
      g.lineTo(-0.03, 0.05)
      g.closePath()
      g.fillStyle = this.ink(tone + (side === lit ? 0.1 : -0.09), depth, accent)
      g.fill()
    }
    if (vein && length > 0.12) {
      this.frame(x, y, angle, 1, 1)
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(0, length * 0.86)
      g.lineWidth = Math.max(0.006, length * 0.022)
      g.strokeStyle = this.ink(tone + 0.2, depth, accent)
      g.stroke()
    }
  }

  /** A tapering stroke through points, wide at the start. */
  stroke(points: [number, number][], w0: number, w1: number, tone: number, depth: number, accent = 0) {
    const { g } = this
    this.frame(0, 0, 0, 1, 1)
    g.strokeStyle = this.ink(tone, depth, accent)
    for (let i = 1; i < points.length; i++) {
      const t = (i - 0.5) / (points.length - 1)
      g.lineWidth = w0 + (w1 - w0) * t
      g.beginPath()
      g.moveTo(points[i - 1][0], points[i - 1][1])
      g.lineTo(points[i][0], points[i][1])
      g.stroke()
    }
  }

  dot(x: number, y: number, rx: number, ry: number, angle: number, tone: number, depth: number, accent = 0) {
    this.frame(x, y, angle, rx, ry)
    this.g.beginPath()
    this.g.arc(0, 0, 1, 0, Math.PI * 2)
    this.g.fillStyle = this.ink(tone, depth, accent)
    this.g.fill()
  }
}

// --- tree foliage: each fills a square card seen face-on ---

/**
 * A dab of leaves: overlapping sprigs over a dark middle, with single leaves
 * breaking the edge. That ragged edge is what makes a crown read as leaves
 * instead of a green ball.
 */
export const leafCluster =
  (
    shape: LeafShape,
    o: {
      leaves?: number
      size?: [number, number]
      sprigs?: number
      droop?: number
      accent?: number
      width?: number
      berries?: number
    } = {},
  ): Painter =>
  (g, rng) => {
    const { leaves = 96, size = [0.2, 0.31], sprigs = 13, droop = 0.45, accent = 0, width = 1, berries = 0 } = o
    // Soft masses behind, so the middle never shows gaps.
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39996
      const r = 0.36 * Math.sqrt((i + 0.5) / 12)
      g.dot(Math.cos(a) * r, Math.sin(a) * r, rng.range(0.17, 0.26), rng.range(0.14, 0.22), rng.range(0, 3), rng.range(0.1, 0.24), 0.18)
    }
    const heads = Array.from({ length: sprigs }, (_, i) => {
      const a = i * 2.39996 + rng.range(-0.35, 0.35)
      const r = 0.6 * Math.sqrt((sprigs - i - 0.4) / sprigs)
      return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.92, a }
    })
    const each = Math.round(leaves / sprigs)
    heads.forEach((h, i) => {
      const t = (i + 0.5) / sprigs
      const out = Math.atan2(h.x + rng.range(-0.15, 0.15), h.y - droop * 0.5 + rng.range(-0.15, 0.15))
      for (let k = 0; k < each; k++) {
        // Outer leaves of a sprig first, then the ones lying on top.
        const u = k / each
        const turn = (k % 2 ? 1 : -1) * (1 - u) * 1.75 + rng.range(-0.3, 0.3)
        const dir = Math.atan2(Math.sin(out + turn), Math.cos(out + turn) - droop * 0.35)
        const len = rng.range(size[0], size[1]) * (1 - 0.15 * t)
        const x = h.x + Math.sin(out) * 0.1 * (u - 0.5) - Math.sin(dir) * len * 0.12
        const y = h.y + Math.cos(out) * 0.1 * (u - 0.5) - Math.cos(dir) * len * 0.12
        const tone = 0.2 + 0.3 * t + 0.2 * u + rng.range(-0.09, 0.1) + h.y * 0.16
        g.leaf(shape, x, y, dir, len, tone, 0.28 + 0.5 * t + 0.22 * u, { accent, width, vein: len > 0.24 })
      }
      if (berries > 0 && rng.chance(0.75))
        for (let k = 0; k < berries; k++)
          g.dot(h.x + rng.range(-0.09, 0.09), h.y + rng.range(-0.09, 0.09), 0.036, 0.036, 0, rng.range(0.55, 0.85), 0.5 + 0.5 * t, 1)
    })
  }

/** Leaves in pairs along stalks, as on ash, walnut, and acacia. */
export const pinnateCluster =
  (o: { stalks?: number; pairs?: number; leaf?: number; shape?: LeafShape } = {}): Painter =>
  (g, rng) => {
    const { stalks = 15, pairs = 7, leaf = 0.2, shape = 'oval' } = o
    for (let i = 0; i < 5; i++) g.dot(rng.range(-0.3, 0.3), rng.range(-0.25, 0.25), 0.3, 0.24, rng.range(0, 3), 0.16, 0.2)
    for (let i = 0; i < stalks; i++) {
      const t = i / stalks
      const a = i * 2.39996 + rng.range(-0.3, 0.3)
      const from = 0.22 * (1 - t)
      const len = rng.range(0.55, 0.78) * (1 - 0.25 * t)
      const x0 = Math.sin(a) * from
      const y0 = Math.cos(a) * from
      const bend = rng.range(-0.4, 0.4)
      const tone = 0.28 + 0.42 * t + rng.range(-0.08, 0.1)
      for (let k = 1; k <= pairs; k++) {
        const u = k / pairs
        const ang = a + bend * u
        const x = x0 + Math.sin(ang) * len * u
        const y = y0 + Math.cos(ang) * len * u
        const size = leaf * (0.65 + 0.5 * Math.sin(u * Math.PI))
        for (const s of [-1, 1]) g.leaf(shape, x, y, ang + s * 1.05, size, tone + rng.range(-0.05, 0.05), 0.35 + 0.65 * t, { vein: false })
      }
    }
  }

/** Five-petaled blossom packed along the twigs. Petals carry the accent. */
export const blossomCluster =
  (o: { flowers?: number; size?: number; leaves?: number } = {}): Painter =>
  (g, rng) => {
    const { flowers = 46, size = 0.19, leaves = 6 } = o
    for (let i = 0; i < 8; i++) {
      const a = rng.range(0, Math.PI * 2)
      const r = rng.range(0, 0.34)
      g.dot(Math.cos(a) * r, Math.sin(a) * r, rng.range(0.2, 0.32), rng.range(0.18, 0.28), rng.range(0, 3), 0.3, 0.25, 0.9)
    }
    for (let i = 0; i < leaves; i++) {
      const a = rng.range(0, Math.PI * 2)
      g.leaf('oval', Math.sin(a) * 0.4, Math.cos(a) * 0.4, a, 0.32, 0.5, 0.5)
    }
    for (let i = 0; i < flowers; i++) {
      const t = i / flowers
      const a = i * 2.39996
      const r = 0.74 * Math.sqrt(rng.range(0.01, 1)) * (1 - 0.3 * t)
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      const s = size * rng.range(0.8, 1.15)
      const turn = rng.range(0, Math.PI)
      const squash = rng.range(0.6, 1)
      const tone = 0.4 + 0.45 * t + rng.range(-0.08, 0.08)
      for (let p = 0; p < 5; p++) {
        const pa = turn + (p * Math.PI * 2) / 5
        g.leaf('petal', x, y, pa, s * (Math.abs(Math.cos(pa)) * (1 - squash) + squash), tone, 0.35 + 0.65 * t, {
          accent: 1,
          vein: false,
          width: 1.1,
        })
      }
      g.dot(x, y, s * 0.16, s * 0.16, 0, tone - 0.24, 0.4 + 0.6 * t, 0.75)
    }
  }

/** Fine bare branches fanning upward. The accent marks where snow would rest. */
export const twigCluster =
  (o: { density?: number; buds?: boolean; width?: number } = {}): Painter =>
  (g, rng) => {
    const { density = 1, buds = false, width = 1 } = o
    const grow = (x: number, y: number, a: number, len: number, w: number, level: number) => {
      const pts: [number, number][] = [[x, y]]
      let ang = a
      const steps = 5
      for (let i = 1; i <= steps; i++) {
        ang += rng.range(-0.16, 0.16) - Math.sin(ang) * 0.05
        x += (Math.sin(ang) * len) / steps
        y += (Math.cos(ang) * len) / steps
        pts.push([x, y])
        if (level > 0 && i > 1 && rng.chance(0.78 * density)) {
          const s = rng.sign()
          grow(x, y, ang + s * rng.range(0.4, 0.85), len * rng.range(0.42, 0.62), w * 0.6, level - 1)
        }
      }
      const tone = 0.34 + rng.range(-0.1, 0.16)
      g.stroke(pts, w, w * 0.45, tone, 0.8)
      // The upper edge again, thinner, for snow and sunlight.
      g.stroke(
        pts.map(([px, py]) => [px - w * 0.12, py + w * 0.24]),
        w * 0.42,
        w * 0.2,
        tone + 0.22,
        0.9,
        1,
      )
      if (buds && level === 0) g.dot(x, y, 0.014, 0.024, ang, 0.6, 1)
    }
    const stems = Math.max(2, Math.round(3 * density))
    for (let i = 0; i < stems; i++) {
      const a = ((i + 0.5) / stems - 0.5) * 1.7 + rng.range(-0.18, 0.18)
      grow(0, -0.96, a * 0.7, rng.range(1, 1.4), 0.034 * width, 2)
    }
  }

/** One flat branch of fir or spruce seen from above: side shoots along a stem, needles along each. Grows from the bottom edge up. */
export const needleSpray =
  (o: { needles?: number; length?: number; shoots?: number; droop?: number } = {}): Painter =>
  (g, rng) => {
    const { needles = 15, length = 0.1, shoots = 9, droop = 0.22 } = o
    const twig = (x: number, y: number, a: number, len: number, tone: number, depth: number, n: number) => {
      const step = len / n
      let px = x
      let py = y
      let ang = a
      for (let i = 0; i <= n; i++) {
        const u = i / n
        ang += Math.sin(a) * droop * 0.05
        const nl = length * (1 - 0.45 * u) * rng.range(0.82, 1.15)
        for (const s of [-1, 1]) {
          const na = ang + s * (0.82 - 0.35 * u)
          g.stroke(
            [
              [px, py],
              [px + Math.sin(na) * nl, py + Math.cos(na) * nl],
            ],
            0.026,
            0.011,
            tone + rng.range(-0.09, 0.09) + u * 0.22,
            depth,
          )
        }
        if (i === n)
          g.stroke(
            [
              [px, py],
              [px + Math.sin(ang) * nl, py + Math.cos(ang) * nl],
            ],
            0.026,
            0.01,
            tone + 0.24,
            depth,
          )
        px += Math.sin(ang) * step
        py += Math.cos(ang) * step
      }
    }
    for (let i = 0; i < shoots; i++) {
      const u = (i + 0.35) / shoots
      const y = -0.94 + u * 1.66
      const len = 0.86 * (1 - u) ** 0.72 * (u < 0.12 ? 0.75 : 1) * rng.range(0.86, 1.06) + 0.1
      for (const s of [-1, 1])
        twig(
          0,
          y + rng.range(-0.03, 0.03),
          s * rng.range(0.92, 1.12),
          len,
          0.26 + u * 0.2,
          0.45 + 0.3 * u,
          Math.max(4, Math.round(needles * len)),
        )
    }
    twig(0, -0.96, 0, 1.78, 0.42, 1, Math.round(needles * 1.7))
  }

/** A burst of long needles at a shoot tip, for pines. */
export const needleTuft =
  (o: { tufts?: number; length?: number; needles?: number } = {}): Painter =>
  (g, rng) => {
    const { tufts = 9, length = 0.5, needles = 30 } = o
    for (let i = 0; i < 4; i++) g.dot(rng.range(-0.25, 0.25), rng.range(-0.2, 0.2), 0.26, 0.2, rng.range(0, 3), 0.14, 0.2)
    for (let i = 0; i < tufts; i++) {
      const t = i / tufts
      const a = i * 2.39996
      const r = 0.42 * Math.sqrt((i + 0.5) / tufts)
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r * 0.9 - 0.08
      for (let k = 0; k < needles; k++) {
        const na = rng.gauss() * 0.85 + Math.atan2(x, y + 0.5) * 0.7
        const len = length * rng.range(0.7, 1.05)
        const mid = na + rng.range(-0.1, 0.1)
        g.stroke(
          [
            [x, y],
            [x + Math.sin(na) * len * 0.55, y + Math.cos(na) * len * 0.55],
            [x + Math.sin(mid) * len, y + Math.cos(mid) * len],
          ],
          0.02,
          0.008,
          0.22 + 0.4 * t + rng.range(-0.1, 0.14) + Math.cos(na) * 0.08,
          0.35 + 0.65 * t,
        )
      }
    }
  }

/** Flattened, ferny foliage for cedar, juniper, and cypress. */
export const scaleSpray =
  (o: { sprays?: number; size?: number; droop?: number } = {}): Painter =>
  (g, rng) => {
    const { sprays = 17, size = 0.62, droop = 0.35 } = o
    for (let i = 0; i < 4; i++) g.dot(rng.range(-0.25, 0.25), rng.range(-0.25, 0.25), 0.28, 0.24, rng.range(0, 3), 0.13, 0.2)
    for (let i = 0; i < sprays; i++) {
      const t = i / sprays
      const a0 = i * 2.39996 + rng.range(-0.3, 0.3)
      let ang = Math.atan2(Math.sin(a0), Math.cos(a0) - droop)
      let x = Math.sin(ang) * 0.12
      let y = Math.cos(ang) * 0.12
      const len = size * rng.range(0.8, 1.1) * (1 - 0.2 * t)
      const tone = 0.24 + 0.4 * t + rng.range(-0.06, 0.08)
      const n = 9
      for (let k = 0; k < n; k++) {
        const u = k / n
        ang += Math.sin(ang) * 0.05
        const nx = x + (Math.sin(ang) * len) / n
        const ny = y + (Math.cos(ang) * len) / n
        g.stroke(
          [
            [x, y],
            [nx, ny],
          ],
          0.034,
          0.028,
          tone,
          0.35 + 0.65 * t,
        )
        const side = 0.2 * (1 - u) + 0.03
        for (const s of [-1, 1]) {
          const sa = ang + s * 0.7
          g.stroke(
            [
              [nx, ny],
              [nx + Math.sin(sa) * side * 0.6, ny + Math.cos(sa) * side * 0.6],
              [nx + Math.sin(sa - s * 0.2) * side, ny + Math.cos(sa - s * 0.2) * side],
            ],
            0.032,
            0.014,
            tone + 0.08 + rng.range(-0.05, 0.08),
            0.4 + 0.6 * t,
          )
        }
        x = nx
        y = ny
      }
    }
  }

// --- strips: grow from the bottom edge to the top edge ---

/** A palm or fern frond: leaflets on both sides of a stalk. */
export const frond =
  (o: { pairs?: number; length?: number; angle?: number; width?: number; shape?: LeafShape; taper?: 'palm' | 'fern' } = {}): Painter =>
  (g, rng) => {
    const { pairs = 24, length = 0.86, angle = 0.95, width = 0.55, shape = 'lance', taper = 'palm' } = o
    for (let i = 0; i < pairs; i++) {
      const u = i / (pairs - 1)
      const y = -0.92 + u * 1.76
      const env = taper === 'palm' ? Math.sin(Math.min(1, u * 1.15 + 0.12) * Math.PI) ** 0.55 : (1 - u) ** 0.85 * Math.min(1, u * 9 + 0.45)
      const len = length * Math.max(0.12, env) * rng.range(0.92, 1.04)
      for (const s of [-1, 1]) {
        const tone = 0.42 + rng.range(-0.1, 0.1) + (s > 0 ? 0.08 : -0.06)
        g.leaf(shape, 0, y, s * (angle - u * 0.45) + rng.range(-0.04, 0.04), len, tone, 0.75, { width, vein: len > 0.4 })
      }
    }
    g.stroke(
      [
        [0, -1],
        [0, -0.3],
        [0, 0.4],
        [0, 0.95],
      ],
      0.045,
      0.012,
      0.66,
      1,
    )
  }

/** A fern frond: narrow side fronds that each carry their own small leaves. */
export const fernFrond =
  (o: { pairs?: number; length?: number } = {}): Painter =>
  (g, rng) => {
    const { pairs = 17, length = 0.84 } = o
    for (let i = 0; i < pairs; i++) {
      const u = i / (pairs - 1)
      const y = -0.86 + u * 1.7
      const len = length * Math.max(0.09, (1 - u) ** 0.8 * Math.min(1, u * 5 + 0.5)) * rng.range(0.94, 1.03)
      for (const s of [-1, 1]) {
        const a = s * (1.12 - u * 0.5) + rng.range(-0.03, 0.03)
        const dx = Math.sin(a)
        const dy = Math.cos(a)
        const tone = 0.42 + rng.range(-0.08, 0.1) + (s > 0 ? 0.07 : -0.05)
        const n = Math.max(3, Math.round(len * 17))
        for (let k = 0; k < n; k++) {
          const w = (k + 0.4) / n
          const small = 0.115 * (1 - w * 0.72) * Math.min(1, len * 2.2 + 0.35)
          for (const e of [-1, 1])
            g.leaf('oval', dx * len * w, y + dy * len * w, a + e * 1.05, small, tone + w * 0.12 + e * 0.05, 0.75, {
              width: 0.95,
              vein: false,
            })
        }
        g.leaf('lance', dx * len * 0.94, y + dy * len * 0.94, a, 0.07, tone + 0.14, 0.8, { vein: false })
        g.stroke(
          [
            [0, y],
            [dx * len, y + dy * len],
          ],
          0.016,
          0.006,
          tone + 0.14,
          0.85,
        )
      }
    }
    g.stroke(
      [
        [0, -1],
        [0, -0.3],
        [0, 0.4],
        [0, 0.9],
      ],
      0.032,
      0.01,
      0.66,
      1,
    )
  }

/** A mound of broad leaves on stems, like hosta or skunk cabbage. */
export const broadMound =
  (shape: LeafShape = 'heart', o: { leaves?: number; size?: number; width?: number } = {}): Painter =>
  (g, rng) => {
    const { leaves = 19, size = 0.56, width = 1 } = o
    const list = Array.from({ length: leaves }, (_, i) => {
      const a = (((i * 0.618) % 1) - 0.5) * 2.7 + rng.range(-0.1, 0.1)
      return { a, r: rng.range(0.3, 1.02) * (1 - Math.abs(a) * 0.12) }
    }).sort((p, q) => q.r - p.r)
    list.forEach((l, i) => {
      const t = i / leaves
      const x = Math.sin(l.a) * l.r * 0.62
      const y = -0.93 + Math.cos(l.a) * l.r * 0.95
      g.stroke(
        [
          [x * 0.1, -1],
          [x * 0.55, -0.97 + (y + 0.97) * 0.62],
          [x, y],
        ],
        0.034,
        0.022,
        0.34,
        0.35 + 0.4 * t,
      )
      g.leaf(
        shape,
        x,
        y,
        l.a * 1.25 + rng.range(-0.16, 0.16),
        size * rng.range(0.82, 1.08),
        0.3 + 0.32 * t + rng.range(-0.06, 0.1),
        0.42 + 0.58 * t,
        { width },
      )
    })
  }

/** A hanging willow strand. The top edge is where it's attached. */
export const strand =
  (o: { leaves?: number; length?: number; strands?: number; shape?: LeafShape } = {}): Painter =>
  (g, rng) => {
    const { leaves = 26, length = 0.34, strands = 5, shape = 'lance' } = o
    for (let k = 0; k < strands; k++) {
      const x0 = ((k + 0.5) / strands - 0.5) * 1.5
      const t = rng.float()
      const wave = rng.range(0, 6)
      const end = rng.range(0.75, 1)
      const at = (u: number): [number, number] => [x0 + Math.sin(u * 3 + wave) * 0.05, 0.97 - u * 1.92 * end]
      g.stroke([at(0), at(0.25), at(0.5), at(0.75), at(1)], 0.018, 0.008, 0.35, 0.5 + 0.3 * t)
      for (let i = 0; i < leaves; i++) {
        const u = (i + rng.float()) / leaves
        const [x, y] = at(u)
        const s = i % 2 ? 1 : -1
        g.leaf(
          shape,
          x,
          y,
          Math.PI - s * rng.range(0.25, 0.7),
          length * rng.range(0.7, 1) * (1 - u * 0.3),
          0.32 + 0.36 * rng.float() + 0.1 * t,
          0.5 + 0.5 * t,
          { vein: false, width: 1.15 },
        )
      }
    }
  }

// --- small plants: stand on the bottom edge ---

const blade = (g: Brush, x: number, lean: number, h: number, w: number, tone: number, depth: number, accent = 0) => {
  const pts: [number, number][] = []
  for (let i = 0; i <= 7; i++) {
    const u = i / 7
    pts.push([x + lean * u * u, -0.98 + h * (u - 0.12 * Math.abs(lean) * u * u)])
  }
  g.stroke(pts, w, w * 0.12, tone, depth, accent)
  g.stroke(
    pts.slice(2).map(([a, b]) => [a - w * 0.12, b]),
    w * 0.32,
    w * 0.06,
    tone + 0.18,
    depth,
    accent,
  )
}

export const grassTuft =
  (o: { blades?: number; height?: number; width?: number } = {}): Painter =>
  (g, rng) => {
    const { blades = 26, height = 1.7, width = 0.075 } = o
    for (let i = 0; i < blades; i++) {
      const t = i / blades
      blade(
        g,
        rng.range(-0.38, 0.38),
        rng.range(-0.62, 0.62),
        height * rng.range(0.55, 1) * (1 - t * 0.25),
        width * rng.range(0.7, 1.1),
        0.25 + 0.4 * t + rng.range(-0.06, 0.1),
        0.35 + 0.65 * t,
      )
    }
  }

export type BloomKind = 'daisy' | 'poppy' | 'bell' | 'spike' | 'plume' | 'cup' | 'umbel' | 'star' | 'ball'

/** A few flowers on stems with a skirt of leaves. */
export const flowers =
  (kind: BloomKind, o: { stems?: number; size?: number; height?: number; leaves?: number } = {}): Painter =>
  (g, rng) => {
    const { stems = 5, size = 0.2, height = 1.5, leaves = 12 } = o
    for (let i = 0; i < leaves; i++)
      blade(
        g,
        rng.range(-0.3, 0.3),
        rng.range(-0.6, 0.6),
        height * rng.range(0.25, 0.55),
        0.07,
        0.3 + rng.range(0, 0.25),
        0.4 + 0.3 * rng.float(),
      )
    const heads: [number, number, number, number][] = []
    for (let i = 0; i < stems; i++) {
      const lean = ((i + 0.5) / stems - 0.5) * 1.3 + rng.range(-0.1, 0.1)
      const h = height * rng.range(0.72, 1)
      const x0 = rng.range(-0.12, 0.12)
      const pts: [number, number][] = [0, 0.33, 0.66, 1].map((u) => [x0 + lean * u * u, -0.98 + h * u])
      g.stroke(pts, 0.032, 0.02, 0.4, 0.6)
      heads.push([pts[3][0], pts[3][1], lean, i / stems])
      if (rng.chance(0.7)) g.leaf('lance', pts[1][0], pts[1][1], lean + rng.sign() * 0.8, 0.3, 0.45, 0.6)
    }
    for (const [x, y, lean, t] of heads) {
      const d = 0.7 + 0.3 * t
      const s = size * rng.range(0.85, 1.15)
      const tone = 0.62 + rng.range(-0.08, 0.12)
      if (kind === 'daisy' || kind === 'star') {
        const n = kind === 'daisy' ? 13 : 6
        for (let p = 0; p < n; p++) {
          const a = (p / n) * Math.PI * 2 + lean
          g.leaf(kind === 'daisy' ? 'waxy' : 'oval', x, y, a, s * (0.75 + 0.25 * Math.abs(Math.sin(a))), tone + Math.cos(a) * 0.12, d, {
            accent: 1,
            vein: false,
            width: kind === 'daisy' ? 0.62 : 0.95,
          })
        }
        g.dot(x, y, s * 0.27, s * 0.22, 0, 0.42, 1, 0.55)
      } else if (kind === 'poppy' || kind === 'cup') {
        for (const a of [-0.9, 0.9, -0.35, 0.35])
          g.leaf('round', x, y - s * 0.25, a + lean * 0.4, s * 1.15, tone - Math.abs(a) * 0.14, d, {
            accent: 1,
            vein: false,
            width: kind === 'poppy' ? 1.25 : 0.8,
          })
        g.dot(x, y - s * 0.05, s * 0.18, s * 0.12, 0, 0.2, 1, 0.6)
      } else if (kind === 'bell') {
        // Bells hang from short stalks on both sides, the lower ones in the shade of the others, each with a pale lip.
        for (let k = 7; k >= 0; k--) {
          const u = k / 7
          const side = k % 2 ? 1 : -1
          const bx = x - lean * 0.35 * u + side * s * 0.42
          const by = y - u * 0.58
          const hue = tone - u * 0.2 - side * 0.12
          g.stroke(
            [
              [x - lean * 0.35 * u, by + s * 0.12],
              [bx, by],
            ],
            0.014,
            0.01,
            0.4,
            0.6,
          )
          g.leaf('petal', bx, by, Math.PI + side * 0.35, s * 0.72, hue, d * (1 - u * 0.3), { accent: 1, vein: false, width: 0.95 })
          g.dot(bx - Math.sin(side * 0.35) * s * 0.66, by - s * 0.66, s * 0.17, s * 0.06, side * 0.35, hue + 0.3, d, 1)
        }
      } else if (kind === 'spike') {
        // Rings of florets around a stalk, lowest first. The round shape has to be painted in, or it melts into one flat color.
        for (let k = 11; k >= 0; k--) {
          const u = k / 11
          const wide = s * (0.1 + 0.34 * u ** 0.7)
          for (const side of [-1, 1, -0.45, 0.5, 0]) {
            const cx = x - lean * 0.3 * u + side * wide
            const cy = y - u * 0.66 + (1 - Math.abs(side)) * s * 0.06
            g.dot(cx, cy, s * 0.13, s * 0.11, side * 0.6, tone - side * 0.2 - u * 0.24 + rng.range(-0.09, 0.09), d * (1 - 0.35 * u), 1)
          }
        }
      } else if (kind === 'plume') {
        // Sprays that arch out from the stalk and carry tiny blooms along their upper side.
        for (let k = 9; k >= 0; k--) {
          const u = k / 9
          const side = k % 2 ? 1 : -1
          const from: [number, number] = [x - lean * 0.45 * u, y - u * 0.52]
          const reach = s * (0.35 + 1.15 * u) * rng.range(0.8, 1.15)
          for (let i = 0; i <= 9; i++) {
            const v = i / 9
            const cx = from[0] + side * reach * v
            const cy = from[1] + reach * (0.62 * v - 0.72 * v * v)
            const size = s * 0.085 * (1.15 - 0.6 * v)
            g.dot(cx, cy - size * 0.8, size, size * 0.8, 0, tone - 0.34 - u * 0.1, d * 0.75, 1)
            g.dot(
              cx + rng.range(-0.3, 0.3) * size,
              cy + size * 0.5,
              size,
              size * 0.85,
              0,
              tone + 0.14 - side * 0.08 + rng.range(-0.1, 0.1),
              d,
              1,
            )
          }
        }
      } else if (kind === 'umbel') {
        // Lace: small clusters on spokes, with air between them.
        const clusters = 9
        for (let k = 0; k < clusters; k++) {
          const u = (k / (clusters - 1)) * 2 - 1
          const cx = x + u * s * 1.45 + rng.range(-0.06, 0.06) * s
          const cy = y + (1 - u * u) * s * 0.4 + rng.range(-0.12, 0.12) * s
          g.stroke(
            [
              [x, y - s * 0.75],
              [x + (cx - x) * 0.6, y - s * 0.25],
              [cx, cy],
            ],
            0.011,
            0.007,
            0.5,
            0.6,
            d,
          )
          for (let i = 0; i < 8; i++)
            g.dot(
              cx + rng.range(-1, 1) * s * 0.17,
              cy + rng.range(-0.4, 1) * s * 0.13,
              s * 0.075,
              s * 0.06,
              0,
              tone + rng.range(-0.16, 0.16),
              d,
              1,
            )
        }
      } else {
        for (let k = 0; k < 40; k++) {
          const a = rng.range(0, Math.PI * 2)
          const r = s * 0.85 * Math.sqrt(rng.float())
          g.leaf('waxy', x + Math.cos(a) * r * 0.4, y + Math.sin(a) * r * 0.4, Math.PI / 2 - a, s * 0.55, tone - 0.18 + 0.3 * (k / 40), d, {
            accent: 1,
            vein: false,
          })
        }
      }
    }
  }

/** Stalks with a heavy head: wheat, barley, reed plumes. The head carries the accent. */
export const grain =
  (o: { stalks?: number; head?: number; plume?: number; height?: number } = {}): Painter =>
  (g, rng) => {
    const { stalks = 11, head = 0.42, plume = 0.09, height = 1.75 } = o
    for (let i = 0; i < 9; i++)
      blade(g, rng.range(-0.35, 0.35), rng.range(-0.55, 0.55), height * rng.range(0.4, 0.7), 0.05, 0.35 + rng.range(-0.05, 0.15), 0.4)
    for (let i = 0; i < stalks; i++) {
      const t = i / stalks
      const x0 = rng.range(-0.36, 0.36)
      const lean = rng.range(-0.34, 0.34)
      const h = height * rng.range(0.8, 1)
      const at = (u: number): [number, number] => [x0 + lean * u * u, -0.98 + h * (u - 0.1 * u * u * Math.abs(lean))]
      g.stroke([at(0), at(0.35), at(0.7), at(1)], 0.026, 0.014, 0.45 + 0.15 * t, 0.5 + 0.4 * t, 0.35)
      const n = 13
      for (let k = 0; k < n; k++) {
        const u = 1 - (head / height) * (1 - k / n)
        const [x, y] = at(u)
        for (const s of [-1, 1]) {
          g.leaf(
            'waxy',
            x,
            y,
            lean * 0.9 + s * 0.42,
            plume * 1.8 * (0.6 + 0.6 * Math.sin((k / n) * Math.PI)),
            0.5 + 0.2 * t + rng.range(-0.08, 0.12),
            0.6 + 0.4 * t,
            { accent: 1, vein: false, width: 0.8 },
          )
        }
      }
    }
  }

/** Broad leaves from one crown: hosta, dock, cabbage, plantain. */
export const rosette =
  (shape: LeafShape, o: { leaves?: number; length?: number; width?: number; accent?: number } = {}): Painter =>
  (g, rng) => {
    const { leaves = 13, length = 1.15, width = 1, accent = 0 } = o
    for (let i = 0; i < leaves; i++) {
      const t = i / leaves
      const a = (i % 2 ? 1 : -1) * (1 - t) * 1.25 + rng.range(-0.16, 0.16)
      g.leaf(
        shape,
        Math.sin(a) * 0.06,
        -0.95,
        a,
        length * rng.range(0.8, 1.05) * (0.75 + 0.35 * t),
        0.28 + 0.38 * t + rng.range(-0.05, 0.06),
        0.4 + 0.6 * t,
        { width, accent },
      )
    }
  }

/** Reeds, sedge, and rushes: tall blades with a few heads. The accent colors the heads. */
export const reeds =
  (o: { blades?: number; heads?: number; kind?: 'cattail' | 'plume' | 'none'; width?: number } = {}): Painter =>
  (g, rng) => {
    const { blades = 24, heads = 5, kind = 'none', width = 0.05 } = o
    for (let i = 0; i < blades; i++) {
      const t = i / blades
      blade(
        g,
        rng.range(-0.42, 0.42),
        rng.range(-0.5, 0.5),
        1.86 * rng.range(0.6, 1) * (1 - t * 0.2),
        width * rng.range(0.7, 1.15),
        0.24 + 0.4 * t + rng.range(-0.06, 0.1),
        0.35 + 0.65 * t,
      )
    }
    if (kind === 'none') return
    for (let i = 0; i < heads; i++) {
      const x = ((i + 0.5) / heads - 0.5) * 0.8 + rng.range(-0.06, 0.06)
      const lean = rng.range(-0.2, 0.2)
      const h = rng.range(1.5, 1.86)
      const at = (u: number): [number, number] => [x + lean * u * u, -0.98 + h * u]
      g.stroke([at(0), at(0.4), at(0.75), at(1)], 0.026, 0.012, 0.42, 0.8)
      if (kind === 'cattail') g.stroke([at(0.76), at(0.84), at(0.93)], 0.1, 0.092, 0.45, 1, 1)
      else
        for (let k = 0; k < 30; k++) {
          const u = 0.66 + (0.34 * k) / 30
          const [px, py] = at(u)
          for (const s of [-1, 1])
            g.stroke(
              [
                [px, py],
                [px + s * rng.range(0.04, 0.15) * (1.15 - (u - 0.66) * 2.6), py + rng.range(0.03, 0.12)],
              ],
              0.02,
              0.008,
              0.5 + rng.range(-0.12, 0.2),
              1,
              1,
            )
        }
    }
  }

/** Tall maize: a stalk with long arching leaves, a tassel, and ears. */
export const maize = (): Painter => (g, rng) => {
  for (let s = 0; s < 3; s++) {
    const x = (s - 1) * 0.42 + rng.range(-0.05, 0.05)
    const h = rng.range(1.6, 1.8)
    g.stroke(
      [
        [x, -0.98],
        [x + 0.01, -0.98 + h * 0.5],
        [x + 0.02, -0.98 + h],
      ],
      0.05,
      0.025,
      0.44,
      0.6 + s * 0.15,
    )
    for (let k = 0; k < 8; k++) {
      const u = 0.1 + (k / 8) * 0.82
      const side = k % 2 ? 1 : -1
      const y = -0.98 + h * u
      const len = rng.range(0.42, 0.6) * (1.1 - u * 0.35)
      const pts: [number, number][] = [0, 0.25, 0.5, 0.75, 1].map((q) => [x + side * len * q, y + 0.42 * len * (q - q * q * 1.55) * 1.6])
      g.stroke(pts, 0.085, 0.012, 0.36 + rng.range(-0.08, 0.16), 0.65 + s * 0.15)
      g.stroke(
        pts.map(([a, b]) => [a, b + 0.012]),
        0.022,
        0.006,
        0.66,
        0.7 + s * 0.15,
      )
    }
    g.leaf('waxy', x + 0.05, -0.98 + h * 0.42, 0.35, 0.34, 0.62, 0.95, { accent: 0.45, vein: false })
    for (let k = -3; k <= 3; k++)
      g.stroke(
        [
          [x + 0.02, -0.98 + h],
          [x + 0.02 + k * 0.045, -0.98 + h + 0.2 - Math.abs(k) * 0.02],
        ],
        0.018,
        0.01,
        0.6,
        1,
        1,
      )
  }
}

/** Ruffled leaves wrapped in a ball: cabbage and lettuce. */
export const cabbage = (): Painter => (g, rng) => {
  // Loose outer leaves, then a tight round head of leaves wrapped over each other.
  for (let i = 0; i < 12; i++) {
    const t = i / 12
    const a = (i % 2 ? 1 : -1) * (1.5 - t * 0.9) + rng.range(-0.1, 0.1)
    g.leaf(
      'round',
      Math.sin(a) * 0.16,
      -0.62 - t * 0.1,
      a,
      0.74 + rng.range(-0.05, 0.06),
      0.24 + 0.2 * t + rng.range(-0.04, 0.05),
      0.35 + 0.35 * t,
      { width: 0.95 },
    )
  }
  g.dot(0, -0.34, 0.42, 0.4, 0, 0.5, 0.75)
  for (let i = 0; i < 9; i++) {
    const t = i / 9
    const a = (i % 2 ? 1 : -1) * (0.95 - t * 0.85) + rng.range(-0.08, 0.08)
    g.leaf('round', Math.sin(a) * 0.05, -0.74, a, 0.84 - t * 0.12, 0.5 + 0.26 * t + rng.range(-0.03, 0.04), 0.72 + 0.28 * t, {
      width: 0.86,
    })
  }
}

/** Gray-green lace that hangs from old branches. */
export const beard =
  (o: { strands?: number } = {}): Painter =>
  (g, rng) => {
    const { strands = 34 } = o
    for (let i = 0; i < strands; i++) {
      const x = rng.range(-0.62, 0.62)
      const len = rng.range(0.7, 1.9) * (1 - Math.abs(x) * 0.5)
      const w = rng.range(0, 6)
      const pts: [number, number][] = [0, 0.2, 0.4, 0.6, 0.8, 1].map((u) => [
        x * (1 - u * 0.35) + Math.sin(u * 6 + w) * 0.04,
        0.97 - u * len,
      ])
      g.stroke(pts, 0.036, 0.012, 0.4 + rng.range(-0.18, 0.24), 0.4 + 0.6 * (i / strands))
      for (let k = 1; k < 6; k++) g.stroke([pts[k], [pts[k][0] + rng.range(-0.09, 0.09), pts[k][1] - 0.1]], 0.02, 0.008, 0.5, 0.6)
    }
  }

/** Small branching sprays with tiny leaves: sagebrush, heather, gorse. The accent colors the tips, and `fan` is how far the sprays lean to each side, in radians. */
export const scrub =
  (o: { stems?: number; bloom?: number; size?: number; fan?: number } = {}): Painter =>
  (g, rng) => {
    const { stems = 30, bloom = 0, size = 0.105, fan = 1.35 } = o
    const along = Math.round(2.1 / size)
    for (let i = 0; i < 7; i++) g.dot(rng.range(-0.3, 0.3), rng.range(-0.62, -0.3), 0.2, 0.17, rng.range(0, 3), 0.15, 0.2)
    for (let i = 0; i < stems; i++) {
      const t = i / stems
      const a = rng.range(-fan, fan)
      const len = rng.range(0.7, 1.35) * (1 - Math.abs(a) * 0.22) * (1 - t * 0.2)
      const x0 = rng.range(-0.2, 0.2) * (2.35 / (1 + fan))
      const y0 = -0.62 - 0.2 * Math.cos(a)
      for (let k = 0; k < along; k++) {
        const u = 0.25 + (k / along) * 0.75
        const x = x0 + Math.sin(a) * len * u
        const y = y0 + Math.cos(a) * len * u
        const tip = bloom > 0 && u > 1 - bloom ? 1 : 0
        g.leaf(
          'waxy',
          x,
          y,
          a + (k % 2 ? 1 : -1) * 0.85,
          size * (1.2 - u * 0.4),
          0.26 + 0.34 * t + 0.14 * u + rng.range(-0.08, 0.1),
          0.35 + 0.65 * t,
          { accent: tip, vein: false, width: 1.1 },
        )
      }
    }
  }

/** Fallen leaves lying flat, each separate. */
export const litter =
  (shapes: LeafShape[], o: { leaves?: number; size?: [number, number] } = {}): Painter =>
  (g, rng) => {
    const { leaves = 30, size = [0.16, 0.28] } = o
    for (let i = 0; i < leaves; i++) {
      const a = rng.range(0, Math.PI * 2)
      const r = 0.8 * Math.sqrt(rng.float())
      g.leaf(
        rng.pick(shapes),
        Math.cos(a) * r,
        Math.sin(a) * r,
        rng.range(0, Math.PI * 2),
        rng.range(size[0], size[1]),
        rng.range(0.25, 0.8),
        rng.range(0.6, 1),
        { accent: rng.float() },
      )
    }
  }

// --- turning paintings into textures ---

export interface LeafAtlas {
  texture: DataTexture
  /** Cells per side. Cell 0 is the bottom left. */
  grid: number
}

/** Pixels count as solid above this. Foliage materials must use the same value. */
export const LEAF_CUTOFF = 0.42

/** One mip level of a painted page. */
export interface FoliageLevel {
  data: Uint8Array<ArrayBuffer>
  width: number
  height: number
}

/** Paint a square grid of cells into one image. `painters` repeat until the grid is full. */
export function paintAtlas(size: number, grid: number, painters: Painter[], seed: number): FoliageLevel[] {
  const canvas = new OffscreenCanvas(size, size)
  const g = canvas.getContext('2d', { willReadFrequently: true })
  if (!g) throw new Error('Painting foliage needs a 2D canvas')
  const cell = size / grid
  for (let i = 0; i < grid * grid; i++) {
    const b = new Brush(g, (i % grid) * cell, (grid - 1 - Math.floor(i / grid)) * cell, cell)
    painters[i % painters.length](b, new Rng(seed * 101 + i * 7919))
    b.end()
  }
  const image = g.getImageData(0, 0, size, size)
  return foliageLevels(new Uint8Array(image.data.buffer), size, grid)
}

/**
 * Shrinks a leaf texture without thinning it. Ordinary mip levels average leaf
 * edges away, so distant trees go bald. Each level here keeps the same share of
 * solid pixels as the original, cell by cell.
 */
export function foliageLevels(rgba: Uint8Array, size: number, grid: number): FoliageLevel[] {
  // Rows run top down in the canvas and bottom up in texture space.
  const base = new Uint8Array(new ArrayBuffer(size * size * 4))
  for (let y = 0; y < size; y++) base.set(rgba.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4)
  bleed(base, size, grid)
  const levels: FoliageLevel[] = [{ data: base, width: size, height: size }]
  const target = coverage(base, size, grid, 1)
  let prev: Uint8Array = base
  for (let n = size >> 1; n >= 1; n >>= 1) {
    const next = halve(prev, n * 2)
    const out = new Uint8Array(next)
    const cell = n / grid
    if (cell >= 1) {
      for (let c = 0; c < grid * grid; c++) {
        let lo = 0.2
        let hi = 6
        for (let k = 0; k < 9; k++) {
          const mid = (lo + hi) / 2
          if (coverage(next, n, grid, mid, c)[0] < target[c]) lo = mid
          else hi = mid
        }
        const x0 = (c % grid) * cell
        const y0 = Math.floor(c / grid) * cell
        for (let y = y0; y < y0 + cell; y++)
          for (let x = x0; x < x0 + cell; x++) out[(y * n + x) * 4 + 3] = Math.min(255, next[(y * n + x) * 4 + 3] * hi)
      }
    }
    levels.push({ data: out, width: n, height: n })
    prev = next
  }
  return levels
}

/** Every page of foliage is a texture like this one, so they all work with the same shader. */
export function foliageTexture(levels: FoliageLevel[]): DataTexture {
  const { data, width, height } = levels[0]
  const t = new DataTexture(data, width, height, RGBAFormat, UnsignedByteType)
  t.mipmaps = levels as any
  t.generateMipmaps = false
  t.minFilter = LinearMipmapLinearFilter
  t.magFilter = LinearFilter
  t.wrapS = t.wrapT = ClampToEdgeWrapping
  t.colorSpace = NoColorSpace
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

/** Share of solid pixels in each cell after scaling alpha by `k`. */
function coverage(d: Uint8Array, n: number, grid: number, k: number, only = -1): number[] {
  const cell = n / grid
  const cut = (LEAF_CUTOFF * 255) / k
  const out: number[] = []
  for (let c = 0; c < grid * grid; c++) {
    if (only >= 0 && c !== only) continue
    const x0 = (c % grid) * cell
    const y0 = Math.floor(c / grid) * cell
    let solid = 0
    for (let y = y0; y < y0 + cell; y++) for (let x = x0; x < x0 + cell; x++) if (d[(y * n + x) * 4 + 3] > cut) solid++
    out.push(solid / (cell * cell))
  }
  return out
}

/** Average 2 by 2 blocks, weighing color by coverage. */
function halve(d: Uint8Array, n: number): Uint8Array {
  const m = n >> 1
  const out = new Uint8Array(new ArrayBuffer(m * m * 4))
  for (let y = 0; y < m; y++)
    for (let x = 0; x < m; x++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (const o of [y * 2 * n + x * 2, y * 2 * n + x * 2 + 1, (y * 2 + 1) * n + x * 2, (y * 2 + 1) * n + x * 2 + 1]) {
        const w = d[o * 4 + 3] + 1
        r += d[o * 4] * w
        g += d[o * 4 + 1] * w
        b += d[o * 4 + 2] * w
        a += w
      }
      const o = (y * m + x) * 4
      out[o] = r / a
      out[o + 1] = g / a
      out[o + 2] = b / a
      out[o + 3] = (a - 4) / 4
    }
  return out
}

/** Give clear pixels the color of nearby paint, so filtered edges don't turn dark. */
function bleed(d: Uint8Array, n: number, grid: number) {
  const cell = n / grid
  for (let c = 0; c < grid * grid; c++) {
    const x0 = (c % grid) * cell
    const y0 = Math.floor(c / grid) * cell
    let r = 0
    let g = 0
    let b = 0
    let count = 0
    for (let y = y0; y < y0 + cell; y++)
      for (let x = x0; x < x0 + cell; x++) {
        const o = (y * n + x) * 4
        // Edge pixels say most about what sits next to empty space.
        if (d[o + 3] > 40 && d[o + 3] < 250) {
          r += d[o]
          g += d[o + 1]
          b += d[o + 2]
          count++
        }
      }
    if (count === 0) continue
    for (let y = y0; y < y0 + cell; y++)
      for (let x = x0; x < x0 + cell; x++) {
        const o = (y * n + x) * 4
        if (d[o + 3] > 12) continue
        d[o] = r / count
        d[o + 1] = g / count
        d[o + 2] = b / count
      }
  }
}
