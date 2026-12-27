import { clamp, fbm2, hash01, saturate, smoothstep } from '@gf/core'
import type { MapPatch, MapTerrain } from '../models/map.ts'
import { alpha, mixColor, type Pt, rgb } from '../theme/ornament.ts'
import { contours, Grid, shoreDistance, soften } from './field.ts'
import type { MapStyle } from './style.ts'

export interface MapView {
  /** World position at the center, in meters. */
  x: number
  z: number
  /** Device pixels per meter. */
  scale: number
  /** Device pixels. */
  width: number
  height: number
  /** Device pixels per layout unit. Symbols and lines scale with it. */
  dense: number
}

/** Pixels per tile side, terrain cells per tile, and extra cells around it so symbols cross tile edges whole. */
const PX = 512
const CELLS = 64
const PAD = 10
/** Shore lines and symbols are drawn on a grid this many times finer. */
const FINE = 2

interface Tile {
  art: HTMLCanvasElement | null
  fog: HTMLCanvasElement | null
  fogVersion: number
  used: number
}

interface Ground {
  /** World size of the tile, meters per pixel. */
  size: number
  mpp: number
  ix: number
  iz: number
  height: Grid
  trees: Grid
  /** Above 0 on land, below 0 in water. */
  shore: Grid
  /** Pixels from the shore. Positive in water. */
  reach: Grid
  dense: number
}

const canvasOf = (w: number, h = w) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/**
 * Draws a map of any size, one square at a time, in a theme's own hand.
 * Squares are cached, and a coarser one stands in while a new one is drawn, so
 * panning stays smooth over a whole continent.
 */
export class Cartographer {
  readonly style: MapStyle
  private readonly terrain: MapTerrain
  private readonly tiles = new Map<string, Tile>()
  private readonly waiting = new Set<string>()
  private clock = 0
  private readonly stamps = new Map<string, HTMLCanvasElement[]>()
  explored: ((x: number, z: number) => boolean) | null = null
  exploredVersion = 0
  /** Set when a square finished in the background, so the view knows to draw again. */
  dirty = true

  constructor(terrain: MapTerrain, style: MapStyle) {
    this.terrain = terrain
    this.style = style
  }

  /**
   * Draw the land. `budget` is how many new squares may be drawn now.
   * Returns true once everything in view is there.
   */
  draw(g: CanvasRenderingContext2D, v: MapView, budget = 1): boolean {
    this.clock++
    this.dirty = false
    // The level whose squares come out nearest to their natural size.
    const level = Math.round(Math.log2(PX / (v.scale * 256)))
    const size = 256 * 2 ** level
    const x0 = Math.floor((v.x - v.width / 2 / v.scale) / size)
    const x1 = Math.floor((v.x + v.width / 2 / v.scale) / size)
    const z0 = Math.floor((v.z - v.height / 2 / v.scale) / size)
    const z1 = Math.floor((v.z + v.height / 2 / v.scale) / size)
    const cx = v.x / size - 0.5
    const cz = v.z / size - 0.5
    const list: [number, number][] = []
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) list.push([ix, iz])
    list.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cz) - Math.hypot(b[0] - cx, b[1] - cz))
    g.fillStyle = this.style.fog
    g.fillRect(0, 0, v.width, v.height)
    g.imageSmoothingQuality = 'high'
    let done = true
    for (const [ix, iz] of list) {
      const sx = Math.round((ix * size - v.x) * v.scale + v.width / 2)
      const sz = Math.round((iz * size - v.z) * v.scale + v.height / 2)
      const w = Math.round(((ix + 1) * size - v.x) * v.scale + v.width / 2) - sx
      const h = Math.round(((iz + 1) * size - v.z) * v.scale + v.height / 2) - sz
      const key = `${level}/${ix}/${iz}`
      let tile = this.tiles.get(key)
      if (!tile?.art && budget > 0 && !this.waiting.has(key)) {
        budget--
        this.make(key, level, ix, iz, v.dense)
        tile = this.tiles.get(key)
      }
      if (tile?.art) {
        tile.used = this.clock
        g.drawImage(tile.art, sx, sz, w, h)
      } else {
        done = false
        this.standIn(g, level, ix, iz, sx, sz, w, h)
      }
      this.drawFog(g, key, ix, iz, size, sx, sz, w, h)
    }
    this.trim()
    return done
  }

  /** Part of a coarser square, while the right one is on its way. */
  private standIn(g: CanvasRenderingContext2D, level: number, ix: number, iz: number, x: number, y: number, w: number, h: number) {
    for (let up = 1; up <= 3; up++) {
      const k = 2 ** up
      const t = this.tiles.get(`${level + up}/${Math.floor(ix / k)}/${Math.floor(iz / k)}`)
      if (!t?.art) continue
      t.used = this.clock
      const s = PX / k
      g.drawImage(t.art, (ix - Math.floor(ix / k) * k) * s, (iz - Math.floor(iz / k) * k) * s, s, s, x, y, w, h)
      return
    }
  }

  private trim() {
    if (this.tiles.size <= 140) return
    const old = [...this.tiles].sort((a, b) => a[1].used - b[1].used).slice(0, 40)
    for (const [k] of old) this.tiles.delete(k)
  }

  private make(key: string, level: number, ix: number, iz: number, dense: number) {
    const size = 256 * 2 ** level
    const cell = size / CELLS
    const answer = this.terrain(ix * size - PAD * cell, iz * size - PAD * cell, size + PAD * 2 * cell, CELLS + PAD * 2)
    const put = (p: MapPatch) => {
      this.tiles.set(key, { art: this.paint(this.survey(p, size, ix, iz, dense)), fog: null, fogVersion: -1, used: this.clock })
      this.dirty = true
    }
    if (!(answer instanceof Promise)) return put(answer)
    this.waiting.add(key)
    answer
      .then(put)
      .catch((e) => console.warn(`The map couldn't draw ${key}:`, e))
      .finally(() => this.waiting.delete(key))
  }

  private survey(p: MapPatch, size: number, ix: number, iz: number, dense: number): Ground {
    const n = p.cells + 1
    const shore = new Grid(n)
    for (let k = 0; k < shore.v.length; k++)
      shore.v[k] =
        p.water[k] > 0 || p.heights[k] < 0 ? -clamp(Math.max(p.water[k], -p.heights[k]), 0.4, 3) : clamp(p.heights[k] || 3, 0.4, 3)
    const fine = shore.finer(FINE)
    const reach = shoreDistance(fine)
    const step = PX / CELLS / FINE
    for (let k = 0; k < reach.v.length; k++) reach.v[k] *= step
    return {
      size,
      mpp: size / PX,
      ix,
      iz,
      height: new Grid(n, Float32Array.from(p.heights)),
      trees: new Grid(n, Float32Array.from(p.trees)),
      shore: fine,
      reach,
      dense,
    }
  }

  // --- painting one square ---

  private paint(o: Ground): HTMLCanvasElement {
    const c = canvasOf(PX)
    const g = c.getContext('2d') as CanvasRenderingContext2D
    this.wash(g, o)
    const { hand } = this.style
    if (hand === 'engraved') {
      this.waterLines(g, o, [7, 15, 25, 37], [0.5, 0.36, 0.24, 0.14], 1)
      this.hachures(g, o)
      this.coast(g, o, 1.9, 1)
      this.symbols(g, o)
    } else if (hand === 'carved') {
      this.waves(g, o)
      this.coast(g, o, 3.4, 1.6)
      this.symbols(g, o)
    } else if (hand === 'flat') {
      this.coast(g, o, 3, 0)
      this.symbols(g, o)
    } else {
      this.contourLines(g, o)
      this.waterLines(g, o, [9, 20, 34], [0.55, 0.38, 0.2], 1)
      this.coast(g, o, 1.8, 0)
      this.symbols(g, o)
    }
    return c
  }

  /** Flat color: height on land, distance from shore in water, and a little light from the northwest. */
  private wash(g: CanvasRenderingContext2D, o: Ground) {
    const { style } = this
    // Half size, with a pixel to spare all round so the blur of scaling it up doesn't show as a seam.
    const N = PX / 2 + 2
    const img = g.createImageData(N, N)
    const land = rgb(style.land)
    const high = rgb(style.high)
    const water = rgb(style.water)
    const deep = rgb(style.deep)
    const flat = style.hand === 'flat'
    const relief = { engraved: 0.13, carved: 0.05, flat: 0.1, survey: 0.12 }[style.hand]
    const k = (CELLS * 2) / PX
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const gx = (x - 0.5) * k + PAD
        const gy = (y - 0.5) * k + PAD
        const i = (y * N + x) * 4
        const dry = o.shore.at(gx * FINE, gy * FINE)
        let r: number
        let gr: number
        let b: number
        if (dry > 0) {
          // A log scale suits both low islands and mountain ranges.
          let t = saturate(Math.log2(1 + Math.max(0, o.height.at(gx, gy)) / 40) / 4.6)
          if (flat) t = Math.floor(t * 6) / 5
          const slope = (o.height.at(gx + 1, gy + 1) - o.height.at(gx - 1, gy - 1)) / ((o.size / CELLS) * 2.8)
          const s = 1 - clamp(-slope * 0.9, -0.5, 1) * relief
          r = (land[0] + (high[0] - land[0]) * t) * s
          gr = (land[1] + (high[1] - land[1]) * t) * s
          b = (land[2] + (high[2] - land[2]) * t) * s
        } else {
          const t = flat ? 0 : smoothstep(0, 70 * o.dense, o.reach.at(gx * FINE, gy * FINE))
          r = water[0] + (deep[0] - water[0]) * t
          gr = water[1] + (deep[1] - water[1]) * t
          b = water[2] + (deep[2] - water[2]) * t
        }
        img.data[i] = r
        img.data[i + 1] = gr
        img.data[i + 2] = b
        img.data[i + 3] = 255
      }
    const small = canvasOf(N)
    small.getContext('2d')?.putImageData(img, 0, 0)
    g.imageSmoothingQuality = 'high'
    g.drawImage(small, -2, -2, PX + 4, PX + 4)
  }

  /** Grid lines to pixels in this square. */
  private toPx(line: Pt[]): Pt[] {
    const k = PX / CELLS / FINE
    return line.map(([x, y]) => [(x - PAD * FINE) * k, (y - PAD * FINE) * k])
  }

  private trace(g: CanvasRenderingContext2D, line: Pt[]) {
    g.moveTo(line[0][0], line[0][1])
    for (let i = 1; i < line.length; i++) g.lineTo(line[i][0], line[i][1])
  }

  /** The shoreline. `wander` makes it look drawn rather than computed. */
  private coast(g: CanvasRenderingContext2D, o: Ground, width: number, wander: number) {
    g.strokeStyle = this.style.ink
    g.lineJoin = 'round'
    g.lineCap = 'round'
    const ox = o.ix * PX
    const oz = o.iz * PX
    for (const raw of contours(o.shore, 0)) {
      const line = soften(this.toPx(raw))
      if (!wander) {
        g.lineWidth = width * o.dense
        g.beginPath()
        this.trace(g, line)
        g.stroke()
        continue
      }
      // Pressure comes and goes along the stroke. Batching by eighths keeps the number of strokes low.
      const batches: Pt[][][] = [[], [], [], []]
      const at = (p: Pt): Pt => {
        const u = (p[0] + ox) / (26 * o.dense)
        const v = (p[1] + oz) / (26 * o.dense)
        return [p[0] + fbm2(u, v, { octaves: 2 }) * wander * o.dense, p[1] + fbm2(u + 50, v, { octaves: 2 }) * wander * o.dense]
      }
      for (let i = 0; i < line.length - 1; i += 6) {
        const part = line.slice(i, i + 7).map(at)
        const p = saturate(
          0.5 + fbm2((line[i][0] + ox) / (70 * o.dense), (line[i][1] + oz) / (70 * o.dense), { octaves: 2, seed: 3 }) * 0.9,
        )
        batches[Math.min(3, Math.floor(p * 4))].push(part)
      }
      batches.forEach((parts, b) => {
        if (!parts.length) return
        g.lineWidth = width * o.dense * (0.6 + b * 0.24)
        g.beginPath()
        for (const p of parts) this.trace(g, p)
        g.stroke()
      })
    }
  }

  /** Lines that echo the shore, fainter as they go out. */
  private waterLines(g: CanvasRenderingContext2D, o: Ground, at: number[], strength: number[], width: number) {
    at.forEach((d, i) => {
      g.strokeStyle = alpha(this.style.ink, strength[i])
      g.lineWidth = width * o.dense
      g.beginPath()
      for (const raw of contours(o.reach, Math.min(d * o.dense, 66))) this.trace(g, soften(this.toPx(raw)))
      g.stroke()
    })
  }

  /** Short gouges across open water. */
  private waves(g: CanvasRenderingContext2D, o: Ground) {
    const n = Math.round(PX / (10 * o.dense))
    const step = PX / n
    g.strokeStyle = alpha(this.style.ink, 0.5)
    g.lineCap = 'round'
    for (let j = -1; j <= n; j++)
      for (let i = -1; i <= n / 3; i++) {
        const wi = o.ix * Math.ceil(n / 3) + i
        const wj = o.iz * n + j
        const h = hash01(wi, wj, 3)
        const x = (i + h) * step * 3
        const y = (j + hash01(wi, wj, 4) * 0.3) * step
        const len = step * (1.5 + hash01(wi, wj, 5) * 2)
        const reach = this.sample(o.reach, o, x + len / 2, y)
        if (reach < 5 * o.dense) continue
        // Dense near land, sparse far out.
        if (hash01(wi, wj, 6) < smoothstep(20, 150, reach / o.dense) * 0.72) continue
        g.lineWidth = (0.9 + hash01(wi, wj, 7) * 1.1) * o.dense
        g.beginPath()
        g.moveTo(x, y)
        g.quadraticCurveTo(x + len * 0.5, y - step * 0.3, x + len, y)
        g.stroke()
      }
  }

  /** Read a fine grid at a pixel of this square. */
  private sample(f: Grid, _o: Ground, x: number, y: number) {
    const k = (CELLS * FINE) / PX
    return f.at(x * k + PAD * FINE, y * k + PAD * FINE)
  }
  private rough(f: Grid, x: number, y: number) {
    const k = CELLS / PX
    return f.at(x * k + PAD, y * k + PAD)
  }

  /** Strokes that run downhill: closer and heavier where it's steep, and on the side away from the light. */
  private hachures(g: CanvasRenderingContext2D, o: Ground) {
    const n = Math.round(PX / (8.5 * o.dense))
    const step = PX / n
    const batches = [new Path2D(), new Path2D(), new Path2D(), new Path2D()]
    const meters = o.mpp * 8
    // Start outside the square, so strokes that cross its edge are drawn on both sides.
    for (let j = -2; j <= n + 1; j++)
      for (let i = -2; i <= n + 1; i++) {
        const wi = o.ix * n + i
        const wj = o.iz * n + j
        const x = (i + hash01(wi, wj, 11) * 0.8) * step
        const y = (j + hash01(wi, wj, 12) * 0.8) * step
        if (this.sample(o.shore, o, x, y) <= 0.4) continue
        const dx = (this.rough(o.height, x + 4, y) - this.rough(o.height, x - 4, y)) / meters
        const dy = (this.rough(o.height, x, y + 4) - this.rough(o.height, x, y - 4)) / meters
        const slope = Math.hypot(dx, dy)
        if (slope < 0.09) continue
        const ux = -dx / slope
        const uy = -dy / slope
        const shade = 0.5 + 0.5 * ((ux + uy) / Math.SQRT2)
        const len = step * (0.45 + Math.min(slope, 0.9) * 0.55)
        const w = saturate((slope - 0.05) * 1.4) * (0.3 + shade * 0.9)
        batches[Math.min(3, Math.floor(w * 4))].moveTo(x - ux * len, y - uy * len)
        batches[Math.min(3, Math.floor(w * 4))].lineTo(x + ux * len, y + uy * len)
      }
    g.lineCap = 'round'
    batches.forEach((b, i) => {
      g.strokeStyle = alpha(this.style.ink, 0.2 + i * 0.12)
      g.lineWidth = (0.65 + i * 0.32) * o.dense
      g.stroke(b)
    })
  }

  /** Lines of equal height. Every fifth is heavier. */
  private contourLines(g: CanvasRenderingContext2D, o: Ground) {
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]
    const want = o.size / 34
    const gap = steps.find((s) => s >= want) ?? 1000
    let top = 0
    for (const h of o.height.v) if (h > top) top = h
    const fine = o.height.finer(FINE)
    g.lineJoin = 'round'
    for (let h = gap, i = 1; h < top && i < 80; h += gap, i++) {
      const strong = i % 5 === 0
      g.strokeStyle = alpha(this.style.ink, strong ? 0.46 : 0.2)
      g.lineWidth = (strong ? 1.3 : 0.9) * o.dense
      g.beginPath()
      for (const raw of contours(fine, h)) this.trace(g, soften(this.toPx(raw), 1))
      g.stroke()
    }
  }

  // --- hills and trees, drawn north to south so nearer ones overlap farther ones ---

  private symbols(g: CanvasRenderingContext2D, o: Ground) {
    const { hand } = this.style
    const list: { y: number; draw: () => void }[] = []
    const margin = 46 * o.dense
    if (hand === 'engraved' || hand === 'carved') {
      const n = Math.max(2, Math.round(PX / (31 * o.dense)))
      const step = PX / n
      const around = Math.ceil(margin / step)
      for (let j = -around; j <= n + around; j++)
        for (let i = -around; i <= n + around; i++) {
          const wi = o.ix * n + i
          const wj = o.iz * n + j
          const x = (i + 0.5 + (hash01(wi, wj, 21) - 0.5) * 0.7) * step
          const y = (j + 0.5 + (hash01(wi, wj, 22) - 0.5) * 0.7) * step
          if (this.sample(o.reach, o, x, y) > -9 * o.dense) continue
          const h = this.rough(o.height, x, y)
          const d = step * 0.9
          const mean =
            (this.rough(o.height, x - d, y) +
              this.rough(o.height, x + d, y) +
              this.rough(o.height, x, y - d) +
              this.rough(o.height, x, y + d)) /
            4
          const rise = (h - mean) / (d * o.mpp)
          if (rise < 0.055) continue
          const size = clamp(0.62 + rise * 2.6, 0.62, 1.3) * step * 1.12
          list.push({ y, draw: () => this.hill(g, x, y, size, hash01(wi, wj, 23), o.dense) })
        }
    }
    const gap = hand === 'survey' ? 9 : hand === 'flat' ? 17 : 13
    const n = Math.round(PX / (gap * o.dense))
    const step = PX / n
    const around = Math.ceil((20 * o.dense) / step)
    const stamps = this.treeStamps(o.dense)
    const half = stamps[0].width / 2
    for (let j = -around; j <= n + around; j++)
      for (let i = -around; i <= n + around; i++) {
        const wi = o.ix * n + i
        const wj = o.iz * n + j
        const x = (i + 0.5 + (hash01(wi, wj, 31) - 0.5) * 0.9) * step
        const y = (j + 0.5 + (hash01(wi, wj, 32) - 0.5) * 0.9) * step
        const cover = this.rough(o.trees, x, y)
        if (cover < 0.12 || hash01(wi, wj, 33) > cover * 0.84) continue
        if (this.sample(o.reach, o, x, y) > -6 * o.dense) continue
        const s = stamps[Math.floor(hash01(wi, wj, 34) * stamps.length)]
        list.push({ y, draw: () => g.drawImage(s, x - half, y - s.height * 0.86) })
      }
    list.sort((a, b) => a.y - b.y)
    for (const s of list) s.draw()
  }

  private hill(g: CanvasRenderingContext2D, x: number, y: number, w: number, r: number, dense: number) {
    const { style } = this
    const carved = style.hand === 'carved'
    const h = w * (0.62 + r * 0.26)
    const px = x + (r - 0.5) * w * 0.22
    const j = (i: number) => (hash01(Math.round(x * 7), Math.round(y * 7), i) - 0.5) * w * 0.09
    const left: Pt[] = [
      [x - w * 0.56, y],
      [x - w * 0.36 + j(1), y - h * 0.34 + j(2)],
      [px - w * 0.15 + j(3), y - h * 0.74],
      [px, y - h],
    ]
    const right: Pt[] = [
      [px, y - h],
      [px + w * 0.12, y - h * 0.8 + j(4)],
      [x + w * 0.31 + j(5), y - h * 0.36 + j(6)],
      [x + w * 0.56, y],
    ]
    g.beginPath()
    this.trace(g, [...left, ...right.slice(1)])
    g.closePath()
    const body = mixColor(style.land, style.high, 0.45)
    const fade = g.createLinearGradient(0, y - h, 0, y)
    fade.addColorStop(0.5, body)
    fade.addColorStop(1, alpha(body, 0))
    g.fillStyle = fade
    g.fill()
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.strokeStyle = carved ? style.ink : mixColor(style.ink, style.land, 0.16)
    // Shading falls away from the ridge on the side opposite the light.
    const rows = carved ? 4 : 6
    for (let i = 0; i < rows; i++) {
      const t = (i + 0.6) / rows
      const k = t * (right.length - 1)
      const a = right[Math.floor(k)]
      const b = right[Math.min(right.length - 1, Math.floor(k) + 1)]
      const f = k - Math.floor(k)
      const sx = a[0] + (b[0] - a[0]) * f
      const sy = a[1] + (b[1] - a[1]) * f
      const len = h * (0.4 - t * 0.24)
      g.globalAlpha = carved ? 1 : 0.75
      g.lineWidth = (carved ? 2.2 - t * 0.8 : 0.9) * dense
      g.beginPath()
      g.moveTo(sx - w * 0.015, sy + h * 0.03)
      g.quadraticCurveTo(sx - w * 0.04, sy + len * 0.6, sx - w * 0.12, sy + len)
      g.stroke()
    }
    g.globalAlpha = 1
    g.lineWidth = (carved ? 2.4 : 1.4) * dense
    g.beginPath()
    this.trace(g, soften(left, 1))
    g.stroke()
    g.lineWidth = (carved ? 3 : 1.9) * dense
    g.beginPath()
    this.trace(g, soften(right, 1))
    g.stroke()
  }

  /** A few trees drawn once and stamped many times. */
  private treeStamps(dense: number): HTMLCanvasElement[] {
    const key = dense.toFixed(2)
    const old = this.stamps.get(key)
    if (old) return old
    const { style } = this
    const out: HTMLCanvasElement[] = []
    for (let v = 0; v < 5; v++) {
      const s = 1 + (v / 4 - 0.5) * 0.34
      const W = 24 * dense
      const c = canvasOf(Math.ceil(W), Math.ceil(W))
      const g = c.getContext('2d') as CanvasRenderingContext2D
      g.translate(W / 2, W * 0.86)
      g.scale(dense * s, dense * s)
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.strokeStyle = style.hand === 'engraved' ? mixColor(style.ink, style.land, 0.24) : style.ink
      if (style.hand === 'survey') {
        g.fillStyle = style.forest
        g.beginPath()
        g.arc(0, -3, 1.7, 0, 7)
        g.fill()
      } else if (style.hand === 'flat') {
        g.fillStyle = style.forest
        g.beginPath()
        g.moveTo(0, -17)
        g.lineTo(6.6, 0)
        g.lineTo(-6.6, 0)
        g.fill()
      } else if (style.hand === 'carved') {
        // A fir, cut from the block with three strokes a side.
        g.fillStyle = style.land
        g.beginPath()
        g.moveTo(0, -18)
        g.lineTo(6.5, -1)
        g.lineTo(-6.5, -1)
        g.fill()
        g.lineWidth = 1.5
        g.beginPath()
        for (let i = 0; i < 4; i++) {
          const y = -15 + i * 4
          const r = 1.8 + i * 1.5
          g.moveTo(0, y - 1.5)
          g.lineTo(-r, y + 1.6)
          g.moveTo(0, y - 1.5)
          g.lineTo(r, y + 1.6)
        }
        g.moveTo(0, -1)
        g.lineTo(0, 1.5)
        g.stroke()
      } else {
        // A round crown with a shaded side.
        const bumps: [number, number, number][] =
          v % 2
            ? [
                [-3, -7.4, 3.5],
                [2.8, -7.6, 3.6],
                [-0.2, -11.2, 3.7],
              ]
            : [
                [-2.4, -7.8, 3.7],
                [2.6, -8.6, 3.5],
                [0.4, -11.6, 3],
              ]
        g.lineWidth = 1.1
        g.beginPath()
        g.moveTo(0, -4.6)
        g.lineTo(0, 0)
        g.stroke()
        g.beginPath()
        for (const [x, y, r] of bumps) {
          g.moveTo(x + r, y)
          g.arc(x, y, r, 0, 7)
        }
        g.stroke()
        g.fillStyle = mixColor(style.land, style.forest, 0.36)
        g.beginPath()
        for (const [x, y, r] of bumps) {
          g.moveTo(x + r, y)
          g.arc(x, y, r - 0.3, 0, 7)
        }
        g.fill()
        g.lineWidth = 0.8
        g.globalAlpha = 0.85
        g.beginPath()
        for (const [x, y] of [
          [4.6, -9.6],
          [3.3, -7.3],
          [1.4, -5.6],
        ]) {
          g.moveTo(x, y)
          g.quadraticCurveTo(x - 1.2, y + 1.6, x - 3, y + 1.4)
        }
        g.stroke()
        g.globalAlpha = 1
      }
      out.push(c)
    }
    this.stamps.set(key, out)
    return out
  }

  // --- where the player hasn't been ---

  private drawFog(
    g: CanvasRenderingContext2D,
    key: string,
    ix: number,
    iz: number,
    size: number,
    x: number,
    y: number,
    w: number,
    h: number,
  ) {
    if (!this.explored) return
    let t = this.tiles.get(key)
    if (!t) {
      t = { art: null, fog: null, fogVersion: -1, used: this.clock }
      this.tiles.set(key, t)
    }
    const N = 32
    if (t.fogVersion !== this.exploredVersion) {
      const [r, gr, b] = rgb(this.style.fog)
      const raw = new Grid(N + 5)
      for (let j = 0; j < N + 5; j++)
        for (let i = 0; i < N + 5; i++) raw.v[j * raw.n + i] = this.explored((ix + (i - 2) / N) * size, (iz + (j - 2) / N) * size) ? 0 : 1
      const c = canvasOf(N + 1)
      const f = c.getContext('2d') as CanvasRenderingContext2D
      const img = f.createImageData(N + 1, N + 1)
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          // A small blur turns the steps of the mask into a soft edge.
          let s = 0
          for (let q = 0; q < 5; q++) for (let p = 0; p < 5; p++) s += raw.v[(j + q) * raw.n + i + p]
          const k = (j * (N + 1) + i) * 4
          img.data[k] = r
          img.data[k + 1] = gr
          img.data[k + 2] = b
          img.data[k + 3] = smoothstep(0.1, 0.8, s / 25) * 255
        }
      f.putImageData(img, 0, 0)
      t.fog = c
      t.fogVersion = this.exploredVersion
    }
    // Sampling from texel centers makes neighboring squares meet without a seam.
    if (t.fog) g.drawImage(t.fog, 0.5, 0.5, N, N, x, y, w, h)
  }
}
