import { clamp, damp, packHalf, smoothstep as step } from '@gf/core'
import * as THREE from 'three/webgpu'
import { exp, length, max, mix, type N, positionWorld, saturate, smoothstep, texture, uniform, varying, vec3, vec4 } from './tsl.ts'

const CELLS = 128
/** Meters. Light comes in from the side as well, so shade under trees has no sharp edges and needs no fine grid. */
const CELL = 8
const SIZE = CELLS * CELL
/** A crown also takes light from what stands this many meters beside it. */
const BESIDE = 8
/** Meters from its trunk to where the widest tree still matters. */
const WIDEST = 24

/**
 * One tree, or anything else that keeps the sky out. `reach` is how far its crown
 * spreads. It starts at world height `from` and ends at `to`. `leaves` is how much
 * it hides: 1 in full leaf, about 0.25 with bare branches. `green` is the color of
 * the light that gets through: 1 for green leaves, 0 for none, -1 for gold ones.
 */
export type AddCrown = (x: number, z: number, reach: number, from: number, to: number, leaves: number, green: number) => void
/** Calls `add` for every crown whose trunk stands in a box. */
export type CanopySource = (minX: number, minZ: number, maxX: number, maxZ: number, add: AddCrown) => void

/**
 * What hangs overhead, in a square around the camera. Shadow maps keep the sun
 * out of a forest. This keeps the sky out: its light comes from everywhere, so
 * under trees there is much less of it, and what there is has gone through
 * leaves. Every `SurfaceMaterial` is lit accordingly.
 *
 * Whoever plants trees gives them to it as a source. It asks again wherever the
 * camera goes, and wherever `refresh` says that something changed.
 */
export class Canopy {
  /** Meters per side of what it covers. */
  readonly size = SIZE
  readonly sources = new Set<CanopySource>()
  /** How dark it is where the camera is, as far as eyes have got used to it, 0..1. */
  adapted = 0
  /** For each cell: leaves overhead, then their lower end, upper end, and color, each times the leaves. */
  private readonly data = new Float32Array(CELLS * CELLS * 4)
  private readonly half = new Uint16Array(new ArrayBuffer(CELLS * CELLS * 8))
  private readonly map: THREE.DataTexture
  private readonly boxes: number[] = []
  /** The cell in the middle. */
  private i = Number.NaN
  private j = Number.NaN
  /** Heights on the GPU count from here. Half floats are only exact near zero. */
  private base = 0
  private dirty = true
  /** Seconds since the map was last sent. */
  private age = 1

  private readonly uMiddle: N = uniform(new THREE.Vector2())
  private readonly uShift: N = uniform(new THREE.Vector2())
  private readonly uBase: N = uniform(0)
  private readonly uEye: N = uniform(new THREE.Vector3())
  /** Meters to where shadow maps end, and how high the sun stands. */
  private readonly uSun: N = uniform(new THREE.Vector2(100, 1))
  /** 1 while anyone plants trees. */
  private readonly uOn: N = uniform(0)
  /** How much darker it gets under dense trees, 0..1. */
  readonly depth: N = uniform(0.62)

  constructor() {
    this.map = new THREE.DataTexture(this.half, CELLS, CELLS, THREE.RGBAFormat, THREE.HalfFloatType)
    this.map.wrapS = this.map.wrapT = THREE.RepeatWrapping
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter
    this.map.needsUpdate = true
  }

  /** Something grew or fell in this box of the world. */
  refresh(minX: number, minZ: number, maxX: number, maxZ: number) {
    const m = WIDEST
    this.boxes.push(
      Math.floor((minX - m) / CELL),
      Math.floor((minZ - m) / CELL),
      Math.ceil((maxX + m) / CELL),
      Math.ceil((maxZ + m) / CELL),
    )
  }

  /** How much of the sky foliage hides from a point, 0..1. 0 where the map doesn't reach. */
  under(x: number, y: number, z: number): number {
    const fx = x / CELL - 0.5
    const fz = z / CELL - 0.5
    const [i, j] = [Math.floor(fx), Math.floor(fz)]
    if (!this.covers(i, j) || !this.covers(i + 1, j + 1)) return 0
    const d = this.data
    let [leaves, from, to] = [0, 0, 0]
    for (let k = 0; k < 4; k++) {
      const [a, b] = [k & 1, k >> 1]
      const at = cellAt(i + a, j + b)
      const w = (a ? fx - i : 1 - fx + i) * (b ? fz - j : 1 - fz + j)
      leaves += d[at] * w
      from += d[at + 1] * w
      to += d[at + 2] * w
    }
    if (leaves < 1e-3) return 0
    from /= leaves
    to = Math.max(to / leaves, from + 1)
    return hidden(leaves * step(to, from, y))
  }

  private covers(i: number, j: number) {
    return Math.abs(i - this.i) < CELLS / 2 - 1 && Math.abs(j - this.j) < CELLS / 2 - 1
  }

  /**
   * What reaches a point in shader world space. `rgb` is the share of the sky's
   * light. `w` is the share of sunlight beyond the shadow maps, and 1 where they
   * still reach.
   */
  at(pos: N): N {
    const d = pos.xz.sub(this.uMiddle).abs()
    const inside = smoothstep(SIZE / 2 - CELL * 2, SIZE / 2 - CELL * 12, max(d.x, d.y))
    const c = texture(this.map, pos.xz.add(this.uShift).div(SIZE)).level(0).toVar()
    const leaves = c.x.mul(inside).toVar()
    const thin = max(c.x, 1e-3)
    const from = c.y.div(thin).add(this.uBase).toVar()
    const above = smoothstep(max(c.z.div(thin).add(this.uBase), from.add(1)), from, pos.y)
    const through = leaves.mul(above).toVar()
    const sun = exp(through.mul(-1.9).div(max(this.uSun.y, 0.35)))
    const far = smoothstep(this.uSun.x.mul(0.7), this.uSun.x, length(pos.sub(this.uEye)))
    return vec4(this.light(through, c.w.div(thin)), mix(1, sun, far))
  }

  /** The share of the sky's light under this many leaves, as a color. */
  private light(leaves: N, green: N): N {
    const tint = mix(mix(vec3(1), GOLD, saturate(green.negate())), GREEN, saturate(green))
    return mix(vec3(1), tint.mul(this.depth.oneMinus()), exp(leaves.mul(-THICK)).oneMinus())
  }

  /** The same for land beyond the map, which only knows what share of it is wooded. Brightness alone. */
  beyond(pos: N, cover: N): N {
    const d = pos.xz.sub(this.uMiddle).abs()
    const outside = smoothstep(SIZE / 2 - CELL * 12, SIZE / 2 - CELL * 2, max(d.x, d.y))
    return exp(cover.mul(-THICK)).oneMinus().mul(this.depth).mul(outside).mul(this.uOn).oneMinus()
  }

  /** @internal Follow the camera, take in what has changed, and send it. */
  _update(
    dt: number,
    eye: { x: number; y: number; z: number },
    origin: { x: number; y: number; z: number },
    shadows: number,
    sunUp: number,
  ) {
    this.age += dt
    this.uOn.value = this.sources.size > 0 ? 1 : 0
    const i = Math.round(eye.x / CELL)
    const j = Math.round(eye.z / CELL)
    const near = Math.abs(i - this.i) < 2 && Math.abs(j - this.j) < 2
    this.filled = 0
    if (i !== this.i || j !== this.j) this.move(i, j)
    const { boxes } = this
    for (let k = 0; k < boxes.length; k += 4) this.fill(boxes[k], boxes[k + 1], boxes[k + 2], boxes[k + 3])
    boxes.length = 0
    // A new place, or one whose trees have only just loaded. Neither should be seen as it was before.
    const anew = !near || this.filled > (CELLS * CELLS) / 4
    if (anew) this.age = 1
    // Eyes get used to light faster than to the dark, and a film cuts to a picture that is exposed already.
    const dark = this.under(eye.x, eye.y, eye.z)
    this.adapted = anew ? dark : damp(this.adapted, dark, dark > this.adapted ? 1.3 : 3, dt)
    this.uMiddle.value.set(i * CELL - origin.x, j * CELL - origin.z)
    this.uShift.value.set(wrap(origin.x), wrap(origin.z))
    this.uEye.value.set(eye.x - origin.x, eye.y - origin.y, eye.z - origin.z)
    this.uSun.value.set(shadows, sunUp)
    if (Math.abs(eye.y - this.base) > 300) {
      this.base = Math.round(eye.y / 100) * 100
      this.dirty = true
      this.age = 1
    }
    // While a forest grows around the camera, something changes every frame. Nobody sees that in steps of a tenth of a second.
    if (this.dirty && this.age > 0.1) this.send()
    this.uBase.value = this.base - origin.y
  }

  private send() {
    this.dirty = false
    this.age = 0
    const { data: d, base } = this
    for (let k = 0; k < d.length; k += 4) {
      d[k + 1] -= d[k] * base
      d[k + 2] -= d[k] * base
    }
    packHalf(d, 0, d.length, this.half, 0, 1)
    for (let k = 0; k < d.length; k += 4) {
      d[k + 1] += d[k] * base
      d[k + 2] += d[k] * base
    }
    this.map.needsUpdate = true
  }

  /** The map wraps around: a cell of the world always lives at the same texel, so moving only means filling the strip that comes into range. */
  private move(i: number, j: number) {
    const [oldI, oldJ] = [this.i, this.j]
    this.i = i
    this.j = j
    const [i0, j0, h] = [i - CELLS / 2, j - CELLS / 2, CELLS]
    const [di, dj] = [i - oldI, j - oldJ]
    if (!(Math.abs(di) < CELLS && Math.abs(dj) < CELLS)) {
      this.fill(i0, j0, i0 + h, j0 + h)
      return
    }
    if (di > 0) this.fill(i0 + h - di, j0, i0 + h, j0 + h)
    if (di < 0) this.fill(i0, j0, i0 - di, j0 + h)
    if (dj > 0) this.fill(i0, j0 + h - dj, i0 + h, j0 + h)
    if (dj < 0) this.fill(i0, j0, i0 + h, j0 - dj)
  }

  /** The cells being filled. */
  private readonly now = { i0: 0, j0: 0, i1: 0, j1: 0 }
  /** How many cells were filled this frame. */
  private filled = 0

  /** Work out these cells anew, up to but without `i1` and `j1`. */
  private fill(i0: number, j0: number, i1: number, j1: number) {
    const n = this.now
    n.i0 = Math.max(i0, this.i - CELLS / 2)
    n.j0 = Math.max(j0, this.j - CELLS / 2)
    n.i1 = Math.min(i1, this.i + CELLS / 2)
    n.j1 = Math.min(j1, this.j + CELLS / 2)
    if (!(n.i0 < n.i1 && n.j0 < n.j1)) return
    this.filled += (n.i1 - n.i0) * (n.j1 - n.j0)
    for (let j = n.j0; j < n.j1; j++)
      for (let i = n.i0; i < n.i1; i++) {
        const at = cellAt(i, j)
        this.data[at] = this.data[at + 1] = this.data[at + 2] = this.data[at + 3] = 0
      }
    for (const s of this.sources) s(n.i0 * CELL - WIDEST, n.j0 * CELL - WIDEST, n.i1 * CELL + WIDEST, n.j1 * CELL + WIDEST, this.add)
    this.dirty = true
  }

  private readonly add: AddCrown = (x, z, reach, from, to, leaves, green) => {
    const { i0, j0, i1, j1 } = this.now
    const r = Math.min(reach + BESIDE, WIDEST)
    // Spread over the wider circle, it still hides as much as the crown does.
    const most = leaves * 3 * (reach / r) ** 2
    const d = this.data
    for (let j = Math.max(j0, Math.floor((z - r) / CELL)); j < j1 && j * CELL < z + r; j++)
      for (let i = Math.max(i0, Math.floor((x - r) / CELL)); i < i1 && i * CELL < x + r; i++) {
        const k = 1 - (((i + 0.5) * CELL - x) ** 2 + ((j + 0.5) * CELL - z) ** 2) / (r * r)
        if (k <= 0) continue
        const w = most * k * k
        const at = cellAt(i, j)
        d[at] += w
        d[at + 1] += w * from
        d[at + 2] += w * to
        d[at + 3] += w * green
      }
  }

  /** Forget everything, for the next game on the same page. */
  clear() {
    this.sources.clear()
    this.boxes.length = 0
    this.data.fill(0)
    this.i = this.j = Number.NaN
    this.dirty = true
    this.age = 1
    this.adapted = 0
  }
}

/** How fast light fades with leaves. One layer of crowns side by side hides three quarters of the sky. */
const THICK = 1.4
const GREEN = vec3(0.92, 1.12, 0.74)
const GOLD = vec3(1.22, 1, 0.66)

const hidden = (leaves: number) => 1 - Math.exp(-THICK * leaves)
const cellAt = (i: number, j: number) => ((j & (CELLS - 1)) * CELLS + (i & (CELLS - 1))) * 4
const wrap = (v: number) => clamp(v - Math.floor(v / SIZE) * SIZE, 0, SIZE)

/** What hangs over the world on this page. */
export const canopy = new Canopy()
/** What the canopy lets through to the surface being drawn. See `Canopy.at`. */
export const overhead: N = varying(canopy.at(positionWorld), 'gfOverhead')
