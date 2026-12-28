import { clamp } from '@gf/core'
import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, Vector3 } from 'three'
import { OPEN } from './depth.ts'

/** How a point moves in wind. `lean` and `sway` are meters at 10 m/s. */
export interface Flex {
  lean: number
  sway: number
  /** 0..1, so neighboring branches move at different moments. */
  phase: number
}

const n8 = (v: number) => Math.round(clamp(v, -1, 1) * 127) & 255
const u8 = (v: number) => Math.round(clamp(v, 0, 1) * 255)
export const packSnorm4 = (x: number, y: number, z: number, w: number) => (n8(x) | (n8(y) << 8) | (n8(z) << 16) | (n8(w) << 24)) >>> 0
export const packUnorm4 = (x: number, y: number, z: number, w: number) => (u8(x) | (u8(y) << 8) | (u8(z) << 16) | (u8(w) << 24)) >>> 0

/** Collects trunks and branches. `gfFlex` holds lean, sway, phase, and occlusion. */
export class WoodMesh {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly uv: number[] = []
  readonly flex: number[] = []
  readonly index: number[] = []

  get triangles() {
    return this.index.length / 3
  }

  vertex(p: Vector3, n: Vector3, u: number, v: number, f: Flex, shade: number): number {
    this.position.push(p.x, p.y, p.z)
    this.normal.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    this.flex.push(f.lean, f.sway, f.phase, shade)
    return this.position.length / 3 - 1
  }

  /**
   * A tube along points. `shape` can push the surface out at an angle and
   * distance along, for roots, ribs, and burls. The frame is carried from ring
   * to ring so the bark never twists.
   */
  tube(o: {
    points: Vector3[]
    radii: number[]
    sides: number
    flex: (i: number) => Flex
    shade: (i: number) => number
    /** Texture repeats around the trunk, and meters per repeat along it. */
    around: number
    along: number
    offset?: number
    shape?: (angle: number, i: number) => number
    cap?: boolean
  }) {
    const { points, radii, sides } = o
    const side = new Vector3()
    const up = new Vector3()
    const t = new Vector3()
    const p = new Vector3()
    const n = new Vector3()
    let length = o.offset ?? 0
    const first = this.position.length / 3
    for (let i = 0; i < points.length; i++) {
      t.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]).normalize()
      if (i === 0) side.set(Math.abs(t.x) > 0.8 ? 0 : 1, 0, Math.abs(t.x) > 0.8 ? 1 : 0)
      else length += points[i].distanceTo(points[i - 1])
      side.addScaledVector(t, -side.dot(t)).normalize()
      up.crossVectors(t, side)
      const f = o.flex(i)
      const shade = o.shade(i)
      // Lean the normals back along the taper.
      const a = Math.max(0, i - 1)
      const b = Math.min(points.length - 1, i + 1)
      const slope = (radii[a] - radii[b]) / Math.max(1e-3, points[a].distanceTo(points[b]))
      for (let k = 0; k <= sides; k++) {
        const ang = (k / sides) * Math.PI * 2
        const c = Math.cos(ang)
        const s = Math.sin(ang)
        const grow = o.shape?.(ang, i) ?? 1
        const r = radii[i] * grow
        p.copy(points[i])
          .addScaledVector(side, c * r)
          .addScaledVector(up, s * r)
        // Where the outline changes with angle, the surface turns too.
        let dc = 0
        if (o.shape) dc = (o.shape(ang + 0.05, i) - o.shape(ang - 0.05, i)) / 0.1 / Math.max(0.2, grow)
        const nc = c + dc * s
        const ns = s - dc * c
        n.set(0, 0, 0).addScaledVector(side, nc).addScaledVector(up, ns).normalize().addScaledVector(t, slope).normalize()
        this.vertex(p, n, (k / sides) * o.around, length / o.along, f, shade)
      }
    }
    const row = sides + 1
    for (let i = 0; i < points.length - 1; i++)
      for (let k = 0; k < sides; k++) {
        const q = first + i * row + k
        this.index.push(q, q + 1, q + row, q + 1, q + row + 1, q + row)
      }
    if (o.cap) this.cap(points[points.length - 1], t, first + (points.length - 1) * row, sides, o.flex(points.length - 1))
  }

  /** Close a cut end. Its texture coordinates start at 100, which the wood material draws as growth rings. */
  cap(center: Vector3, normal: Vector3, ring: number, sides: number, flex: Flex, flip = false) {
    const c = this.vertex(center, normal, 100, 100, flex, 1)
    const p = new Vector3()
    const start = this.position.length / 3
    for (let k = 0; k <= sides; k++) {
      p.fromArray(this.position, (ring + k) * 3)
      const a = (k / sides) * Math.PI * 2
      this.vertex(p, normal, 100 + Math.cos(a) * 0.5, 100 + Math.sin(a) * 0.5, flex, 1)
    }
    for (let k = 0; k < sides; k++) this.index.push(c, start + k + (flip ? 1 : 0), start + k + (flip ? 0 : 1))
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('gfFlex', new Float32BufferAttribute(this.flex, 4))
    g.setIndex(
      this.position.length / 3 > 65535 ? new Uint32BufferAttribute(this.index, 1) : new BufferAttribute(new Uint16Array(this.index), 1),
    )
    return g
  }
}

/** One flat piece of painted foliage. */
export interface Card {
  center: Vector3
  /** Half width and half height in meters. */
  width: number
  height: number
  /** Turn within its own plane. */
  roll: number
  /** Way it faces when it isn't turning toward the viewer. */
  normal: Vector3
  /** How far it turns toward the viewer, 0..1. */
  facing: number
  /** Which way the top of the painting points. Omit to keep it upright on screen. */
  axis?: Vector3
  /** How firmly it holds to `axis`, 0..1. */
  lock?: number
  /** Shading normals fan out from here, so a clump shades like a soft ball. */
  puff: Vector3
  puffWeight?: number
  /** Position from the shaded inside of the crown (0) to its sunlit top (1). */
  light: number
  hue: number
  /** How exposed to falling snow, 0..1. */
  snow: number
  /** 0 buried, 1 open. */
  open: number
  flex: Flex
  flutter: number
  /** Atlas cell and grid size. */
  cell: number
  grid: number
  flip?: boolean
}

/**
 * Collects foliage cards. Every vertex of a card sits at its center; the vertex
 * shader pushes the corners out, so cards can turn to face the viewer and never
 * show their edges.
 */
export class LeafMesh {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly uv: number[] = []
  readonly flex: number[] = []
  readonly card: number[] = []
  readonly bits: number[] = []
  readonly index: number[] = []

  get triangles() {
    return this.index.length / 3
  }

  add(c: Card) {
    const first = this.position.length / 3
    const cos = Math.cos(c.roll)
    const sin = Math.sin(c.roll)
    const cu = (c.cell % c.grid) / c.grid
    const cv = Math.floor(c.cell / c.grid) / c.grid
    // A plane to spread the normals over, facing out from the clump.
    const out = tmpA.subVectors(c.center, c.puff)
    if (out.lengthSq() < 1e-6) out.copy(c.normal)
    out.normalize()
    const right = tmpB.set(out.z, 0, -out.x)
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0)
    right.normalize()
    const up = tmpC.crossVectors(out, right)
    const w = c.puffWeight ?? 0.6
    const ax = c.axis
    const axis = ax ? packSnorm4(ax.x, ax.y, ax.z, c.lock ?? 1) : packSnorm4(0, 1, 0, 0)
    const shade = packUnorm4(c.light, c.hue, c.snow, c.open)
    for (const [x, y] of CORNERS) {
      this.position.push(c.center.x, c.center.y, c.center.z)
      const cx = x * c.width
      const cy = y * c.height
      const rx = cx * cos - cy * sin
      const ry = cx * sin + cy * cos
      this.card.push(rx, ry, c.facing, c.flutter)
      const n = tmpD
        .copy(c.normal)
        .multiplyScalar(1 - w)
        .addScaledVector(out, w)
        .addScaledVector(right, x * 0.42)
        .addScaledVector(up, y * 0.42)
        .normalize()
      this.normal.push(n.x, n.y, n.z)
      this.uv.push(cu + ((c.flip ? -x : x) * 0.5 + 0.5) / c.grid, cv + (y * 0.5 + 0.5) / c.grid)
      this.flex.push(c.flex.lean, c.flex.sway, c.flex.phase, 0)
      this.bits.push(axis, shade, 0, OPEN)
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3)
  }

  /**
   * A bent ribbon fixed in space, for fronds and boughs. Points run from base to
   * tip; the painting runs with them. `fold` drops the edges, like a roof.
   */
  ribbon(o: {
    points: Vector3[]
    widths: number[]
    /** Direction across the ribbon. */
    across: Vector3
    fold: number
    normal: (i: number) => Vector3
    light: (i: number, edge: number) => number
    hue: number
    snow: number
    open: (i: number) => number
    flex: (i: number, edge: number) => Flex
    flutter: number
    cell: number
    grid: number
  }) {
    const cu = (o.cell % o.grid) / o.grid
    const cv = Math.floor(o.cell / o.grid) / o.grid
    const first = this.position.length / 3
    const n = o.points.length
    const down = tmpB
    for (let i = 0; i < n; i++) {
      const along = tmpA.subVectors(o.points[Math.min(n - 1, i + 1)], o.points[Math.max(0, i - 1)]).normalize()
      const across = tmpC.copy(o.across).addScaledVector(along, -o.across.dot(along)).normalize()
      down.crossVectors(along, across)
      if (down.y > 0) down.negate()
      const face = o.normal(i)
      for (const e of o.fold === 0 ? [-1, 1] : [-1, 0, 1]) {
        const w = o.widths[i]
        const p = tmpD
          .copy(o.points[i])
          .addScaledVector(across, e * w)
          .addScaledVector(down, Math.abs(e) * w * o.fold)
        this.position.push(p.x, p.y, p.z)
        this.card.push(0, 0, 0, o.flutter * (0.3 + 0.7 * Math.abs(e)))
        const nn = tmpE
          .copy(face)
          .addScaledVector(across, e * 0.5)
          .normalize()
        this.normal.push(nn.x, nn.y, nn.z)
        this.uv.push(cu + (e * 0.5 + 0.5) / o.grid, cv + i / (n - 1) / o.grid)
        const f = o.flex(i, e)
        this.flex.push(f.lean, f.sway, f.phase, 0)
        this.bits.push(packSnorm4(0, 1, 0, 0), packUnorm4(o.light(i, e), o.hue, o.snow, o.open(i)), 0, OPEN)
      }
    }
    const row = o.fold === 0 ? 2 : 3
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < row - 1; k++) {
        const q = first + i * row + k
        this.index.push(q, q + 1, q + row, q + 1, q + row + 1, q + row)
      }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('gfFlex', new Float32BufferAttribute(this.flex, 4))
    g.setAttribute('gfCard', new Float32BufferAttribute(this.card, 4))
    // Which way the card points, how it's shaded, the number of the look it wears, and how deep it lies. The last two are filled in later.
    g.setAttribute('gfBits', new Uint32BufferAttribute(this.bits, 4))
    g.setIndex(
      this.position.length / 3 > 65535 ? new Uint32BufferAttribute(this.index, 1) : new BufferAttribute(new Uint16Array(this.index), 1),
    )
    return g
  }
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const
const tmpA = new Vector3()
const tmpB = new Vector3()
const tmpC = new Vector3()
const tmpD = new Vector3()
const tmpE = new Vector3()
