import { Rng } from '@gf/core'

/**
 * A small toolkit for drawing ornament in code. The idea behind all of it is
 * the pen: a stroke has a path and a width that swells and tapers. Lines of
 * even width look like computer drawings. Strokes that breathe look inked.
 *
 * Everything returns SVG path data or markup as strings, so ornaments can be
 * placed in the page or packed into a CSS background.
 */
export type Pt = readonly [number, number]

const n = (x: number) => (Math.abs(x) < 0.005 ? '0' : x.toFixed(2).replace(/\.?0+$/, ''))
export const line = (pts: readonly Pt[], close = false) => `M${pts.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}${close ? 'Z' : ''}`

/** A smooth curve through every point. */
export function smooth(pts: readonly Pt[], steps = 8): Pt[] {
  if (pts.length < 3) return [...pts]
  const out: Pt[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[Math.min(pts.length - 1, i + 2)]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])])
    }
  }
  out.push(pts[pts.length - 1])
  return out
}

/** Fill the outline of a stroke whose width changes along its length. `width` gets 0..1. */
export function brush(pts: readonly Pt[], width: (t: number) => number): string {
  const left: Pt[] = []
  const right: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    const w = width(i / Math.max(1, pts.length - 1)) / 2
    left.push([pts[i][0] - (dy / len) * w, pts[i][1] + (dx / len) * w])
    right.push([pts[i][0] + (dy / len) * w, pts[i][1] - (dx / len) * w])
  }
  return line([...left, ...right.reverse()], true)
}

/** Thin at both ends, full in the middle, like a pen stroke. `lean` moves the fullest part. */
export const swell =
  (max: number, min = 0.3, lean = 0.5) =>
  (t: number) => {
    const x = t < lean ? t / lean : (1 - t) / (1 - lean)
    return min + (max - min) * Math.sin((Math.max(0, Math.min(1, x)) * Math.PI) / 2)
  }
/** Full at the start and thinning to a point. */
export const taper =
  (max: number, min = 0.2) =>
  (t: number) =>
    min + (max - min) * (1 - t) ** 0.8

/** Points along a spiral that winds inward. Angles are in radians; `turns` may be negative to wind the other way. */
export function spiral(cx: number, cy: number, radius: number, from: number, turns: number, end = 0.12, steps = 40): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const r = radius * (1 - t) ** 0.85 + radius * end * t
    const a = from + turns * Math.PI * 2 * t
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return out
}

/** A leaf from `base`, pointing along `angle`. */
export function leaf(base: Pt, angle: number, length: number, width: number, curl = 0.15): string {
  const at = (u: number, v: number): Pt => {
    const bend = curl * length * u * u
    const x = u * length
    const y = v + bend
    return [base[0] + Math.cos(angle) * x - Math.sin(angle) * y, base[1] + Math.sin(angle) * x + Math.cos(angle) * y]
  }
  const top: Pt[] = []
  const bottom: Pt[] = []
  for (let i = 0; i <= 10; i++) {
    const u = i / 10
    const w = Math.sin(Math.PI * u ** 0.72) * width * 0.5
    top.push(at(u, -w))
    bottom.push(at(u, w))
  }
  return line([...top, ...bottom.reverse()], true)
}

export const dot = (x: number, y: number, r: number) =>
  `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(r * 2)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-r * 2)} 0Z`
export const diamond = (x: number, y: number, w: number, h = w) =>
  line(
    [
      [x, y - h],
      [x + w, y],
      [x, y + h],
      [x - w, y],
    ],
    true,
  )
export const star = (x: number, y: number, r: number, points = 4, waist = 0.28, turn = -Math.PI / 2) =>
  line(
    Array.from({ length: points * 2 }, (_, i): Pt => {
      const a = turn + (i * Math.PI) / points
      const k = i % 2 ? r * waist : r
      return [x + Math.cos(a) * k, y + Math.sin(a) * k]
    }),
    true,
  )

/** A line cut by hand: its edges wander and its ends are torn. */
export function rough(pts: readonly Pt[], width: (t: number) => number, seed: number, amount = 0.5): string {
  const rng = new Rng(seed)
  const jag = pts.map(() => [rng.range(-amount, amount), rng.range(-amount, amount)])
  const left: Pt[] = []
  const right: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const nx = -(b[1] - a[1]) / len
    const ny = (b[0] - a[0]) / len
    const w = width(i / Math.max(1, pts.length - 1)) / 2
    left.push([pts[i][0] + nx * (w + jag[i][0]), pts[i][1] + ny * (w + jag[i][0])])
    right.push([pts[i][0] - nx * (w + jag[i][1]), pts[i][1] - ny * (w + jag[i][1])])
  }
  return line([...left, ...right.reverse()], true)
}

/** Evenly spaced points between two ends. */
export const span = (a: Pt, b: Pt, steps: number): Pt[] =>
  Array.from({ length: steps + 1 }, (_, i): Pt => [a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps])

/** Points around a rectangle, clockwise from the top left. */
export function box(x: number, y: number, w: number, h: number, step: number): Pt[] {
  const sx = Math.max(1, Math.round(w / step))
  const sy = Math.max(1, Math.round(h / step))
  return [
    ...span([x, y], [x + w, y], sx).slice(0, -1),
    ...span([x + w, y], [x + w, y + h], sy).slice(0, -1),
    ...span([x + w, y + h], [x, y + h], sx).slice(0, -1),
    ...span([x, y + h], [x, y], sy).slice(0, -1),
  ]
}

/** A closed shape with wandering edges, for torn paper and carved blocks. */
export function ragged(pts: readonly Pt[], seed: number, amount: number): string {
  const rng = new Rng(seed)
  return line(
    pts.map(([x, y]): Pt => [x + rng.range(-amount, amount), y + rng.range(-amount, amount)]),
    true,
  )
}

export interface Sigil {
  /** Stroked paths, outermost first. Drawing them in order looks like the seal being inscribed. */
  strokes: string[]
  /** Filled details. */
  fills: string[]
}

/**
 * A round seal built from a seed: rings, a star polygon, and marks between them.
 * The same seed always gives the same seal, so a chapter or faction can own one.
 * Drawn in a 200 x 200 box.
 */
export function sigil(seed: number | string, o: { points?: number; rings?: number } = {}): Sigil {
  const rng = new Rng(seed)
  const c = 100
  const at = (a: number, r: number): Pt => [c + Math.cos(a) * r, c + Math.sin(a) * r]
  const circle = (r: number) => `M${c} ${n(c - r)}a${n(r)} ${n(r)} 0 1 1 -0.01 0Z`
  const points = o.points ?? rng.pick([5, 6, 7, 8, 9])
  const skip = points % 2 ? Math.floor(points / 2) : points === 6 ? 2 : 3
  const top = -Math.PI / 2
  const strokes = [circle(96), circle(90)]
  const fills: string[] = []

  // Marks between the outer rings: one glyph repeated, with a different one at each point.
  const marks = points * rng.pick([3, 4, 5])
  const ticks: string[] = []
  for (let i = 0; i < marks; i++) {
    const a = top + (i / marks) * Math.PI * 2
    if (i % (marks / points) === 0) fills.push(diamond(...at(a, 84), 2.6, 4))
    else ticks.push(line([at(a, 86.5), at(a, 81.5)]))
  }
  strokes.push(ticks.join(''), circle(78))

  // The star, as one continuous line where the numbers allow it.
  const star: Pt[] = []
  const seen = new Set<number>()
  const paths: string[] = []
  for (let s = 0; s < points; s++) {
    if (seen.has(s)) continue
    star.length = 0
    let k = s
    do {
      seen.add(k)
      star.push(at(top + (k / points) * Math.PI * 2, 78))
      k = (k + skip) % points
    } while (k !== s)
    paths.push(line(star, true))
  }
  strokes.push(paths.join(''))

  const inner = 78 * Math.cos((Math.PI * skip) / points)
  strokes.push(circle(Math.max(12, inner * 0.92)))
  const petals = rng.pick([points, points * 2])
  const petal: string[] = []
  for (let i = 0; i < petals; i++) {
    const a = top + (i / petals) * Math.PI * 2
    const r = Math.max(11, inner * 0.86)
    const p = smooth([at(a, r * 0.25), at(a + 0.55 / (petals / 6), r * 0.62), at(a, r)], 6)
    const q = smooth([at(a, r * 0.25), at(a - 0.55 / (petals / 6), r * 0.62), at(a, r)], 6)
    petal.push(line(p), line(q))
  }
  strokes.push(petal.join(''))
  for (let i = 0; i < points; i++) fills.push(dot(...at(top + ((i + 0.5) / points) * Math.PI * 2, 70), 1.6))
  fills.push(dot(c, c, 2.2))
  return { strokes, fills }
}

/** Wrap markup as an image usable in CSS. */
export const svgUrl = (markup: string, w: number, h: number, attrs = '') =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${attrs}>${markup}</svg>`,
  )
    .replace(/%20/g, ' ')
    .replace(/%3D/g, '=')
    .replace(/%3A/g, ':')
    .replace(/%2F/g, '/')
    .replace(/%22/g, "'")}")`

/**
 * A repeating texture painted in code: paper fiber, wood grain, brushed metal.
 * `paint` returns a darkness 0..1 for each pixel. Without a canvas (tests), there is no texture.
 */
export function textureUrl(size: number, color: string, paint: (x: number, y: number) => number): string {
  if (typeof document === 'undefined') return 'none'
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext?.('2d')
  if (!g) return 'none'
  const [r, gr, b] = rgb(color)
  const img = g.createImageData(size, size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      img.data[i] = r
      img.data[i + 1] = gr
      img.data[i + 2] = b
      img.data[i + 3] = Math.max(0, Math.min(1, paint(x, y))) * 255
    }
  g.putImageData(img, 0, 0)
  return `url("${canvas.toDataURL('image/png')}")`
}

/** Make any noise repeat every `size` pixels, by fading each edge into the opposite one. */
export function tiled(x: number, y: number, size: number, noise: (x: number, y: number) => number): number {
  const u = x / size
  const v = y / size
  return (
    noise(x, y) * (1 - u) * (1 - v) +
    noise(x - size, y) * u * (1 - v) +
    noise(x, y - size) * (1 - u) * v +
    noise(x - size, y - size) * u * v
  )
}

/** Parse #rgb or #rrggbb. */
export function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6)
  return [0, 2, 4].map((i) => Number.parseInt(f.slice(i, i + 2), 16)) as [number, number, number]
}
export const alpha = (hex: string, a: number) => {
  const [r, g, b] = rgb(hex)
  return `rgba(${r},${g},${b},${a})`
}
export const mixColor = (a: string, b: string, t: number) => {
  const p = rgb(a)
  const q = rgb(b)
  return `#${p
    .map((v, i) =>
      Math.round(v + (q[i] - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}
/** WCAG contrast ratio between two colors, 1..21. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = rgb(hex).map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [x, y] = [lum(a), lum(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
