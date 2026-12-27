import { clamp, hash01, lerp, type Rng, smoothstep } from '@gf/core'
import * as THREE from 'three/webgpu'

/** The top edge of a hill or mountain range, as evenly spaced heights, and the peak that each point belongs to. */
export interface Outline {
  width: number
  y: Float32Array
  peakX: Float32Array
  peakY: Float32Array
}

export interface RidgeOptions {
  width: number
  height: number
  seed?: number
  /** How many summits. */
  peaks?: number
  /** 0 is a smooth hill, 1 is a broken crag. */
  roughness?: number
  points?: number
}

/** Draw a mountain range as a line. The highest point is `height` and the lowest is near 0. */
export function ridgeLine({ width, height, seed = 1, peaks = 5, roughness = 0.5, points = 640 }: RidgeOptions): Outline {
  const r = (i: number, k: number) => hash01(seed * 131 + i, k)
  const tops = Array.from({ length: peaks }, (_, i) => ({
    x: ((i + 0.15 + r(i, 1) * 0.7) / peaks - 0.5) * width * 1.08,
    h: lerp(0.5, 1, r(i, 2)),
    left: (width / peaks) * lerp(0.75, 1.5, r(i, 3)),
    right: (width / peaks) * lerp(0.75, 1.5, r(i, 4)),
  }))
  // Real flanks sag toward the valley. Smooth hills round over instead.
  const sag = lerp(1.9, 0.82, clamp(roughness * 1.6, 0, 1))
  const out: Outline = { width, y: new Float32Array(points), peakX: new Float32Array(points), peakY: new Float32Array(points) }
  let top = 0
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1) - 0.5) * width
    let best = -1
    let owner = 0
    for (let k = 0; k < peaks; k++) {
      const p = tops[k]
      const d = Math.abs(x - p.x) / (x < p.x ? p.left : p.right)
      const h = p.h * (1 - Math.min(1, d) ** sag)
      if (h > best) {
        best = h
        owner = k
      }
    }
    let n = 0
    let amp = 0.5
    for (let o = 0, f = peaks * 2.3; o < 6; o++, f *= 2.17, amp *= 0.52) {
      const at = (i / (points - 1)) * f + o * 17.3
      const c = Math.floor(at)
      const t = at - c
      // Straight pieces between random heights look like rock. Curves look like hills.
      const s = lerp(smoothstep(0, 1, t), t, roughness)
      n += (lerp(r(c, 20 + o), r(c + 1, 20 + o), s) - 0.5) * amp
    }
    const h = Math.max(0, best) * (1 + n * roughness * 0.9) + n * lerp(0.1, 0.24, roughness) + 0.08
    out.y[i] = h
    out.peakX[i] = tops[owner].x
    top = Math.max(top, h)
  }
  for (let i = 0; i < points; i++) out.y[i] = Math.max(0, (out.y[i] / top) * height)
  // Summits moved while roughening, so read their final heights back.
  const at = (x: number) => out.y[clamp(Math.round((x / width + 0.5) * (points - 1)), 0, points - 1)]
  for (let i = 0; i < points; i++) out.peakY[i] = Math.max(at(out.peakX[i]), out.y[i])
  return out
}

/** Height of an outline at `x`, measured from its middle. */
export function outlineAt(o: Outline, x: number): number {
  const f = clamp(x / o.width + 0.5, 0, 1) * (o.y.length - 1)
  const i = Math.min(o.y.length - 2, Math.floor(f))
  return lerp(o.y[i], o.y[i + 1], f - i)
}

/**
 * Builds flat pictures out of triangles: mountains, trees, castles, people.
 * They have made-up normals, so light can still shape them.
 *
 * Attributes: `edge` is the distance in from the outline, for rim light.
 * `facet` is the position relative to the nearest summit, for rock faces.
 * `sway` is how far wind moves a point, and `flap` moves wing tips.
 */
export class Cutout {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly edge: number[] = []
  private readonly facet: number[] = []
  private readonly motion: number[] = []
  private readonly index: number[] = []

  get triangles(): number {
    return this.index.length / 3
  }

  /** Add a point and return its number. `bend` is -1 facing left to 1 facing right, and `rise` is how far it faces up. */
  point(
    x: number,
    y: number,
    o: { bend?: number; rise?: number; edge?: number; facet?: [number, number]; sway?: number; flap?: number; z?: number } = {},
  ): number {
    const { bend = 0, rise = 0.25, edge = 1e6, facet = [0, 0], sway = 0, flap = 0, z = 0 } = o
    const out = Math.sqrt(Math.max(0.05, 1 - bend * bend - rise * rise))
    const l = Math.hypot(bend, rise, out)
    this.position.push(x, y, z)
    this.normal.push(bend / l, rise / l, out / l)
    this.edge.push(edge)
    this.facet.push(facet[0], facet[1])
    this.motion.push(sway, flap)
    return this.edge.length - 1
  }
  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c)
  }
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }

  /** Fill the area under an outline, down to `bottom`. */
  ridge(o: Outline, bottom: number, x0 = 0, y0 = 0) {
    const n = o.y.length
    for (let i = 0; i < n - 1; i++) {
      const xa = (i / (n - 1) - 0.5) * o.width
      const xb = ((i + 1) / (n - 1) - 0.5) * o.width
      const slope = clamp(((o.y[i] - o.y[i + 1]) / (xb - xa)) * 0.6, -0.8, 0.8)
      const px = o.peakX[i]
      const py = o.peakY[i]
      const v = (x: number, y: number, top: number) =>
        this.point(x0 + x, y0 + y, { bend: slope, rise: 0.4, edge: top - y, facet: [x - px, py - y] })
      this.quad(v(xa, bottom, o.y[i]), v(xb, bottom, o.y[i + 1]), v(xb, o.y[i + 1], o.y[i + 1]), v(xa, o.y[i], o.y[i]))
    }
  }

  /** A conifer. */
  pine(rng: Rng, x: number, y: number, h: number) {
    const tiers = 8 + Math.floor(rng.float() * 6)
    const wide = h * lerp(0.15, 0.23, rng.float())
    const lean = (rng.float() - 0.5) * h * 0.05
    const at = (up: number) => x + lean * up * up
    const t = h * 0.014
    this.quad(
      this.point(x - t, y - h * 0.08),
      this.point(x + t, y - h * 0.08),
      this.point(at(0.3) + t, y + h * 0.3),
      this.point(at(0.3) - t, y + h * 0.3),
    )
    for (let k = 0; k < tiers; k++) {
      const down = k / tiers
      const top = 1 - down * 0.9
      const low = Math.max(0.06, top - (1.8 / tiers) * 0.9)
      const w = wide * (down * 0.92 + 0.1)
      const l = w * lerp(0.72, 1.18, rng.float())
      const r = w * lerp(0.72, 1.18, rng.float())
      const hang = h * 0.02 + w * 0.22
      const sway = top * top * h * 0.012
      const apex = this.point(at(top), y + top * h, { rise: 0.5, edge: 0, sway })
      const mid = this.point(at(low), y + low * h + w * 0.1, { rise: 0.2, edge: h * 0.12, sway })
      const left = this.point(at(low) - l, y + low * h - hang * lerp(0.6, 1.2, rng.float()), {
        bend: -0.75,
        rise: 0.4,
        edge: 0,
        sway: sway * 1.6,
      })
      const right = this.point(at(low) + r, y + low * h - hang * lerp(0.6, 1.2, rng.float()), {
        bend: 0.75,
        rise: 0.4,
        edge: 0,
        sway: sway * 1.6,
      })
      this.triangle(apex, left, mid)
      this.triangle(apex, mid, right)
    }
  }

  /** A line that gets thinner, such as a branch, a staff, or a flagpole. */
  taper(x0: number, y0: number, w0: number, x1: number, y1: number, w1: number, sway0 = 0, sway1 = 0) {
    const dx = x1 - x0
    const dy = y1 - y0
    const l = Math.hypot(dx, dy) || 1
    const nx = -dy / l
    const ny = dx / l
    const p = (x: number, y: number, w: number, s: number, sway: number) =>
      this.point(x + (nx * w * s) / 2, y + (ny * w * s) / 2, { bend: nx * s * 0.8, rise: clamp(ny * s * 0.8, -0.2, 0.8), edge: 0, sway })
    this.quad(p(x0, y0, w0, -1, sway0), p(x1, y1, w1, -1, sway1), p(x1, y1, w1, 1, sway1), p(x0, y0, w0, 1, sway0))
  }

  blob(x: number, y: number, rx: number, ry: number, sides: number, turn: number, sway = 0) {
    const mid = this.point(x, y, { rise: 0.3, edge: Math.min(rx, ry), sway })
    const ring = Array.from({ length: sides }, (_, i) => {
      const a = turn + (i / sides) * Math.PI * 2
      return this.point(x + Math.cos(a) * rx, y + Math.sin(a) * ry, { bend: Math.cos(a) * 0.8, rise: Math.sin(a) * 0.8, edge: 0, sway })
    })
    for (let i = 0; i < sides; i++) this.triangle(mid, ring[i], ring[(i + 1) % sides])
  }

  /** An old broadleaf tree. `lean` tips the whole crown sideways, for framing a picture. */
  tree(rng: Rng, x: number, y: number, h: number, lean = 0, leaves = 1) {
    const grow = (px: number, py: number, angle: number, len: number, w: number, depth: number) => {
      let cx = px
      let cy = py
      let a = angle
      const parts = depth === 0 ? 4 : 3
      for (let i = 0; i < parts; i++) {
        a += (rng.float() - 0.5) * 0.5 + (depth === 0 ? lean * 0.12 : 0)
        const nx = cx + Math.sin(a) * (len / parts)
        const ny = cy + Math.cos(a) * (len / parts)
        const w0 = w * (1 - (i / parts) * 0.45)
        const w1 = w * (1 - ((i + 1) / parts) * 0.45)
        const s = (up: number) => ((up - y) / h) ** 2 * h * 0.014
        this.taper(cx, cy, w0, nx, ny, w1, s(cy), s(ny))
        cx = nx
        cy = ny
        if (depth < 4 && (depth > 0 || i > 0) && rng.float() < 0.85) {
          const side = rng.float() < 0.5 ? -1 : 1
          grow(cx, cy, a + side * lerp(0.45, 1.05, rng.float()) + lean * 0.18, len * lerp(0.55, 0.76, rng.float()), w1 * 0.66, depth + 1)
        }
      }
      if (depth < 4) grow(cx, cy, a + (rng.float() - 0.5) * 0.7, len * 0.62, w * 0.5, depth + 1)
      // Leaves gather in flat-bottomed pads around the twigs, and leave the lower trunk bare.
      if (depth >= 2 && leaves > 0 && cy > y + h * 0.42) {
        const n = Math.round(26 * leaves)
        const pad = Math.max(len * 0.8, h * 0.045)
        for (let i = 0; i < n; i++) {
          const q = rng.float() * Math.PI
          const d = Math.sqrt(rng.float()) * pad
          const size = h * lerp(0.0035, 0.0095, rng.float())
          const lx = cx + Math.cos(q) * d * 1.25
          const ly = cy + (Math.sin(q) * 0.75 - 0.18) * d
          const turn = rng.float() * Math.PI
          const sway = ((cy - y) / h) ** 2 * h * 0.02
          const tipX = Math.cos(turn) * size * 1.7
          const tipY = Math.sin(turn) * size * 1.7
          const a = this.point(lx - tipX, ly - tipY, { rise: 0.6, edge: 0, sway })
          const b = this.point(lx + tipX, ly + tipY, { rise: 0.6, edge: 0, sway })
          const l = this.point(lx - tipY * 0.42, ly + tipX * 0.42, { rise: 0.6, edge: h * 0.02, sway })
          const r = this.point(lx + tipY * 0.42, ly - tipX * 0.42, { rise: 0.6, edge: h * 0.02, sway })
          this.quad(a, r, b, l)
        }
      }
    }
    grow(x, y, lean * 0.35, h * 0.44, h * 0.06, 0)
  }

  /** A round tower. Windows go into `lights`. */
  tower(rng: Rng, lights: Cutout, x: number, y: number, w: number, h: number, roof: number) {
    const r = w / 2
    const column = (y0: number, y1: number, a: number, b: number) => {
      const row = (yy: number, half: number) =>
        [-1, 0, 1].map((s) => this.point(x + s * half, yy, { bend: s * 0.92, rise: 0.1, edge: s === 0 ? half : 0 }))
      const lo = row(y0, a)
      const hi = row(y1, b)
      this.quad(lo[0], lo[1], hi[1], hi[0])
      this.quad(lo[1], lo[2], hi[2], hi[1])
    }
    column(y - h * 0.3, y + h, r * 1.12, r)
    column(y + h, y + h + w * 0.2, r * 1.02, r * 1.3)
    column(y + h + w * 0.2, y + h + w * 0.52, r * 1.3, r * 1.3)
    const top = y + h + w * 0.52
    if (roof > 0) {
      const mid = this.point(x, top, { edge: r, rise: 0.4 })
      const peak = this.point(x, top + roof, { edge: 0, rise: 0.4 })
      const hip = roof * 0.3
      for (const s of [-1, 1]) {
        const eave = this.point(x + s * r * 1.5, top - w * 0.05, { bend: s * 0.8, rise: 0.4, edge: 0 })
        const waist = this.point(x + s * r * 0.72, top + hip, { bend: s * 0.8, rise: 0.4, edge: 0 })
        this.quad(mid, eave, waist, peak)
      }
      this.taper(x, top + roof * 0.98, w * 0.05, x, top + roof + w * 0.6, w * 0.02)
    } else {
      for (let i = 0; i < 4; i++) {
        const cx = x + (i / 3 - 0.5) * r * 2.3
        const c = r * 0.2
        this.quad(
          this.point(cx - c, top, { edge: 0 }),
          this.point(cx + c, top, { edge: 0 }),
          this.point(cx + c, top + w * 0.2, { edge: 0, rise: 0.7 }),
          this.point(cx - c, top + w * 0.2, { edge: 0, rise: 0.7 }),
        )
      }
    }
    const floors = Math.max(1, Math.floor(h / (w * 0.95)))
    for (let i = 0; i < floors; i++) {
      if (rng.float() < 0.36) continue
      const wx = x + (rng.float() - 0.5) * r
      const wy = y + h * ((i + 0.55) / floors)
      lights.window(wx, wy, w * 0.075, w * 0.2, lerp(0.4, 1, rng.float()))
    }
  }

  /** A narrow window with a round top. `glow` goes into `edge`. */
  window(x: number, y: number, half: number, tall: number, glow: number) {
    const p = (a: number, b: number) => this.point(x + a, y + b, { edge: glow, z: 0.01 })
    this.quad(p(-half, 0), p(half, 0), p(half, tall), p(-half, tall))
    this.triangle(p(-half, tall), p(half, tall), p(0, tall + half * 1.4))
  }

  /** Blades of grass along the top of an outline. */
  grass(rng: Rng, o: Outline, count: number, size: number, x0 = 0, y0 = 0) {
    for (let i = 0; i < count; i++) {
      const x = (rng.float() - 0.5) * o.width
      const h = size * lerp(0.35, 1.15, rng.float() ** 1.6)
      const w = size * 0.017
      const y = outlineAt(o, x) - size * 0.08
      const lean = (rng.float() - 0.35) * h * 0.5
      const a = this.point(x0 + x - w, y0 + y, { edge: size })
      const b = this.point(x0 + x + w, y0 + y, { edge: size })
      const m = this.point(x0 + x + lean * 0.3, y0 + y + h * 0.6, { edge: 0, rise: 0.6, sway: h * 0.07 })
      const t = this.point(x0 + x + lean, y0 + y + h, { edge: 0, rise: 0.6, sway: h * 0.22 })
      this.triangle(a, b, m)
      this.triangle(m, b, t)
    }
  }

  bird(x: number, y: number, span: number, phase: number) {
    const body = this.point(x, y, { flap: 0 })
    for (const s of [-1, 1]) {
      const elbow = this.point(x + s * span * 0.24, y + span * 0.05, { flap: phase * 0.0001 + 0.35 })
      const tip = this.point(x + s * span * 0.5, y, { flap: phase * 0.0001 + 1 })
      const back = this.point(x + s * span * 0.08, y - span * 0.07)
      this.triangle(body, back, elbow)
      this.triangle(elbow, back, tip)
    }
  }

  /** A traveler in a cloak, seen from behind, with a staff and a lantern. Facing is -1 or 1. */
  figure(lights: Cutout, x: number, y: number, h: number, facing: number, cloak: number) {
    const f = facing
    const at = (a: number, b: number) => [x + a * h * f, y + b * h] as const
    // Outline of the cloak, bottom left to bottom right. The trailing side blows out behind.
    const back: [number, number, number][] = [
      [-0.17 - cloak * 0.34, 0.035, 0.09],
      [-0.2 - cloak * 0.25, 0.19, 0.065],
      [-0.175 - cloak * 0.11, 0.38, 0.03],
      [-0.135, 0.58, 0.008],
      [-0.115, 0.72, 0],
      [-0.06, 0.815, 0],
    ]
    const front: [number, number, number][] = [
      [0.13, 0.0, 0.012],
      [0.135, 0.19, 0.008],
      [0.125, 0.38, 0.004],
      [0.115, 0.58, 0],
      [0.105, 0.72, 0],
      [0.05, 0.815, 0],
    ]
    const l = back.map(([a, b, s]) => this.point(...at(a, b), { bend: -0.7 * f, rise: 0.3, edge: 0, sway: s * h }))
    const m = back.map(([a, b, s], i) => this.point(...at((a + front[i][0]) / 2, b), { rise: 0.15, edge: h * 0.12, sway: s * h * 0.4 }))
    const r = front.map(([a, b, s]) => this.point(...at(a, b), { bend: 0.7 * f, rise: 0.3, edge: 0, sway: s * h }))
    for (let i = 0; i < 5; i++) {
      this.quad(l[i], m[i], m[i + 1], l[i + 1])
      this.quad(m[i], r[i], r[i + 1], m[i + 1])
    }
    const [hx, hy] = at(0.005, 0.9)
    this.blob(hx, hy, h * 0.062, h * 0.078, 14, 0)
    // Hood falling to the shoulders.
    this.triangle(
      this.point(...at(-0.075, 0.9), { bend: -0.6 * f, edge: 0 }),
      this.point(...at(-0.1, 0.77), { edge: 0 }),
      this.point(...at(0.05, 0.8), { edge: h * 0.05 }),
    )
    this.taper(...at(0.225, -0.02), h * 0.02, ...at(0.19, 1.06), h * 0.018)
    this.taper(...at(0.1, 0.66), h * 0.05, ...at(0.205, 0.6), h * 0.035)
    this.taper(...at(0.19, 1.05), h * 0.016, ...at(0.265, 1.02), h * 0.012)
    this.taper(...at(0.262, 1.02), h * 0.006, ...at(0.262, 0.965), h * 0.006)
    const [lx, ly] = at(0.262, 0.9)
    lights.window(lx, ly, h * 0.018, h * 0.042, 2.4)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('edge', new THREE.Float32BufferAttribute(this.edge, 1))
    g.setAttribute('facet', new THREE.Float32BufferAttribute(this.facet, 2))
    g.setAttribute('motion', new THREE.Float32BufferAttribute(this.motion, 2))
    g.setIndex(this.index)
    return g
  }
}
