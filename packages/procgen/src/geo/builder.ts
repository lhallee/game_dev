import { hashInt, hypot, Rng } from '@gf/core'
import type { Shape, StructureMaterial, StructurePlan } from '@gf/physics'
import { Euler, Matrix3, Matrix4, Quaternion, Vector3 } from 'three'
import { surfaceFit } from '../surfaces/layout.ts'
import { type Anchor, type AnchorKind, type Collider, finishModel, type Model, type ModelOptions } from './model.ts'
import { boxPoly, faceNormal, faceTriangles, type Poly, rockPoly, tidy } from './poly.ts'
import {
  add,
  ccw,
  chamfer,
  cross3,
  dist,
  dot3,
  inset,
  len3,
  length3,
  mix3,
  mul,
  ngon,
  spline,
  sub,
  triangulate,
  unit,
  type V2,
  type V3,
} from './shapes.ts'

/** 0 is full detail, 1 is for the middle distance, 2 is a silhouette. */
export type Level = 0 | 1 | 2

/** How new parts look. Set with `use`. */
export interface Finish {
  /** A name from the surface library. */
  surface: string
  /** Multiplies the surface's color. sRGB hex. */
  tint: string
  /** Shines by itself day and night, 0..1. Embers, runes, magic. */
  glow: number
  /** Shines after dark, 0..1. Windows and lanterns. */
  lamp: number
  /** How far the wind pushes it, in meters, up to 0.5. */
  sway: number
  /** How rubbed the edges are, 0..1. */
  wear: number
  /** How crooked it is: the most a corner strays, in meters. Thin parts stray less. */
  loose: number
  /** Edge bevel in meters. */
  bevel: number
  /** Give every part the same shade. For one wall made from several panels. */
  even: boolean
  /** Draw it at every level of detail, however small. For parts that would leave a hole. */
  keep: boolean
}

export interface Place {
  at?: V3
  /** Radians. A number turns around the vertical axis; three are pitch, yaw, and roll. */
  turn?: number | V3
  scale?: number | V3
  mirror?: 'x' | 'y' | 'z'
}

export type PartOptions = Place & Partial<Finish>

export interface BoxOptions extends PartOptions {
  /** `at` is the center, or the middle of the bottom. Default center. */
  from?: 'center' | 'base'
  /** Scale of the top face across X and Z, for tapered posts and wedges. */
  top?: V2
  /** Surface for the two ends across the grain. Thick wood gets `end-grain` by itself; pass false to turn that off. */
  ends?: string | false
  /** Which way wood grain runs. Default the longest side. */
  grain?: 'x' | 'y' | 'z'
}

export interface GridOptions extends PartOptions {
  /** The last column joins the first. */
  closed?: boolean
  /** Edges sharper than this many degrees stay hard. Default 48. */
  crease?: number
  /** Edge wear for each column and row, 0..1. */
  wearU?: number[]
  wearV?: number[]
  /** Visible from both sides, for cloth and leaves. */
  twoSided?: boolean
  /** Share of `sway` each point gets, 0..1. */
  swayAt?: (row: number, column: number) => number
  /** Fixed normals for the first and last rows, so they meet a cap cleanly. */
  startNormal?: V3
  endNormal?: V3
  /** Swap the texture's directions. */
  turnUv?: boolean
}

export interface LatheOptions extends PartOptions {
  segments?: number
  /** Radians to sweep. Default a full turn. */
  arc?: number
  /** Close the ends with flat discs. Default true. */
  caps?: boolean
  /** Surface of the end discs, such as `end-grain`. */
  ends?: string
  /** Pushes the surface in or out: takes the angle and height, returns meters. */
  bump?: (angle: number, y: number) => number
  crease?: number
}

export interface SweepOptions extends PartOptions {
  /** The path is a loop. */
  loop?: boolean
  /** Size of the section along the path, 0..1. */
  size?: (t: number) => number | V2
  /** Radians of twist along the path. */
  twist?: (t: number) => number
  /** Keeps the section's Y pointing this way. Without it, the section rolls as little as possible. */
  up?: V3
  caps?: boolean
  ends?: string
  crease?: number
}

export interface ExtrudeOptions extends PartOptions {
  holes?: V2[][]
  /** Surface of the front and back. */
  faces?: string
  crease?: number
}

export interface PieceOptions {
  anchored?: boolean
}

/** A part of a breakable structure while it's being built. */
export interface PieceDraft {
  material: StructureMaterial
  anchored: boolean
  frame: Matrix4
  /** Vertices that define its shape: [from, to). Details added later don't count. */
  from: number
  to: number
}

interface Stage {
  bend: (p: V3) => V3
  m: Matrix4
  nm: Matrix3
}

export interface BuilderOptions {
  seed?: number | string
  level?: Level
  /** Parts thinner than this are dropped at levels 1 and 2. Meters. */
  small?: V2
  finish?: Partial<Finish>
}

const AXES = { x: 0, y: 1, z: 2 } as const
/** Vertices to make room for at first. */
const ROOM = 1024
/** The point handed to bends. */
const bending: [number, number, number] = [0, 0, 0]
const unset: Finish = {
  surface: 'stone',
  tint: '#ffffff',
  glow: 0,
  lamp: 0,
  sway: 0,
  wear: 1,
  loose: 0,
  bevel: 0.008,
  even: false,
  keep: false,
}

/**
 * Builds solid-looking models from beveled parts.
 *
 *   const b = new Builder({ seed: 7 })
 *   b.use({ surface: 'wood', bevel: 0.01 })
 *   b.box([1.4, 0.05, 0.8], { at: [0, 0.75, 0] })
 *   for (const x of [-0.6, 0.6]) b.box([0.08, 0.75, 0.08], { at: [x, 0, 0], from: 'base' })
 *   const table = b.build()
 *
 * Texture coordinates are in meters. Every edge catches light, and each part
 * gets its own shade and grain. The same seed gives the same model at every
 * level of detail, as long as a recipe never rolls dice based on `level`.
 */
export class Builder {
  readonly rng: Rng
  readonly level: Level
  readonly small: V2
  readonly anchors: Anchor[] = []
  readonly colliders: Collider[] = []
  /** @internal */
  readonly pieces: PieceDraft[] = []
  /** The look of the next part. */
  finish: Finish

  /** Vertices so far. @internal */
  count = 0
  // Their values, in arrays that double when they fill up.
  /** @internal */ pos = new Float64Array(3 * ROOM)
  /** @internal */ nor = new Float32Array(3 * ROOM)
  /** @internal */ uvs = new Float32Array(2 * ROOM)
  /** @internal */ shade = new Uint8Array(4 * ROOM)
  /** @internal */ tints = new Uint8Array(4 * ROOM)
  /** @internal */ layers = new Uint16Array(ROOM)
  /** @internal */ owners = new Int32Array(ROOM)
  /** Triangles by surface. @internal */
  readonly faces = new Map<string, number[]>()
  private readonly layerOf = new Map<string, number>()

  private m = new Matrix4()
  private nm = new Matrix3()
  /** The whole transform, ignoring bends. */
  private full = new Matrix4()
  private flip = false
  private stages: Stage[] = []
  private piece_ = -1
  /** Parts asked for so far, including those too small for this level. */
  private asked = 0
  // Set by `part`.
  private vary = 0.5
  private ou = 0
  private ov = 0
  private tint: V3 = [1, 1, 1]
  private power = 0
  private share: ((p: V3) => number) | null = null
  private readonly tintCache = new Map<string, V3>()

  constructor(o: BuilderOptions = {}) {
    this.rng = new Rng(o.seed ?? 1)
    this.level = o.level ?? 0
    this.small = o.small ?? [0.045, 0.18]
    this.finish = { ...unset, ...o.finish }
  }

  // --- state ---

  /** Change the look of what follows. With `body`, only for the parts made inside it. */
  use(f: Partial<Finish>, body?: () => void): this {
    const before = this.finish
    this.finish = { ...before, ...f }
    if (body) {
      body()
      this.finish = before
    }
    return this
  }

  /** Build inside a moved, turned, scaled, or mirrored space. */
  group(o: Place, body: () => void): this {
    const undo = this.enter(o)
    const look = this.finish
    body()
    this.finish = look
    undo()
    return this
  }

  /** Reshape everything built inside by moving its points: curl, twist, sag. */
  bend(fn: (p: V3) => V3, body: () => void): this {
    const { m, nm, stages, flip } = this
    this.stages = [{ bend: fn, m, nm }, ...stages]
    this.m = new Matrix4()
    this.nm = new Matrix3()
    this.flip = false
    body()
    this.m = m
    this.nm = nm
    this.stages = stages
    this.flip = flip
    return this
  }

  /**
   * Share the wind out by position instead of by row, so trim sewn onto cloth
   * moves with it. Takes a point in the current group and returns 0..1.
   */
  flutter(share: (p: V3) => number, body: () => void): this {
    const before = this.share
    const inv = this.full.clone().invert()
    this.share = (p) => share(apply(inv, p))
    body()
    this.share = before
    return this
  }

  /**
   * Everything built inside is one breakable part. Its collision shape comes
   * from its geometry, in the current group's axes. Returns its number.
   */
  piece(material: StructureMaterial, body: () => void, o: PieceOptions = {}): number {
    if (this.piece_ >= 0) {
      // A part of a larger piece.
      body()
      return this.piece_
    }
    const from = this.count
    const id = this.pieces.length
    const asked = this.asked
    this.pieces.push({ material, anchored: o.anchored ?? false, frame: this.full.clone(), from, to: from })
    this.piece_ = id
    body()
    this.piece_ = -1
    // A piece too small for this level stays in the list, so numbers match at every level.
    if (this.asked === asked) this.pieces.pop()
    else this.pieces[id].to = this.count
    return id
  }

  /** Add detail to an existing piece, such as nails or trim. It moves with the piece but doesn't change its shape. */
  onto(piece: number, body: () => void): this {
    const before = this.piece_
    this.piece_ = piece < this.pieces.length ? piece : -1
    body()
    this.piece_ = before
    return this
  }

  /** Mark a point that games can use: a flame, a chimney top, a door. */
  anchor(kind: AnchorKind, at: V3, o: Partial<Omit<Anchor, 'kind' | 'at'>> = {}): this {
    const p = this.toModel(at)
    const dir = o.dir ? unit(sub(this.toModel(add(at, mul(o.dir, 0.01))), p)) : undefined
    this.anchors.push({ kind, at: p, ...o, ...(dir ? { dir } : {}) })
    return this
  }

  collide(shape: Shape, o: Place & { surface?: string } = {}): this {
    const m = this.full.clone().multiply(toMatrix(o))
    const [p, q, s] = [new Vector3(), new Quaternion(), new Vector3()]
    m.decompose(p, q, s)
    this.colliders.push({
      shape: scaleShape(shape, [s.x, s.y, s.z]),
      position: [p.x, p.y, p.z],
      quaternion: [q.x, q.y, q.z, q.w],
      surface: o.surface ?? this.finish.surface,
    })
    return this
  }

  /** Wrap what's built inside in one collision shape, fitted to it. */
  solid(kind: 'box' | 'cylinder' | 'hull', body: () => void): this {
    const from = this.count
    body()
    if (this.count === from) return this
    const inv = this.full.clone().invert()
    const v = new Vector3()
    const points: V3[] = []
    for (let i = from * 3; i < this.count * 3; i += 3) {
      v.set(this.pos[i], this.pos[i + 1], this.pos[i + 2]).applyMatrix4(inv)
      points.push([v.x, v.y, v.z])
    }
    if (kind === 'hull') return this.collide({ kind: 'hull', points: hullPoints(points) })
    const { center, half } = bounds(points)
    if (kind === 'box') return this.collide({ kind: 'box', half }, { at: center })
    return this.collide({ kind: 'cylinder', halfHeight: half[1], radius: Math.max(half[0], half[2]) }, { at: center })
  }

  // --- parts ---

  /** A beveled box, given width, height, and depth. */
  box(size: V3, o: BoxOptions = {}): this {
    return this.part(size, o, (h) => {
      const base = o.from === 'base' ? size[1] / 2 : 0
      const p = boxPoly(size[0], size[1], size[2], [0, base, 0])
      if (o.top) for (let i = 4; i < 8; i++) p.verts[i] = [p.verts[i][0] * o.top[0], p.verts[i][1], p.verts[i][2] * o.top[1]]
      this.solidPart(p, h, { ...o, axis: o.grain ? AXES[o.grain] : longest(size), thick: middle(size) })
    })
  }

  /** A box stretched between two points. `width` is across, `depth` faces `front`. */
  beam(from: V3, to: V3, width: number, depth: number, o: BoxOptions & { front?: V3 } = {}): this {
    const { at: _, turn: __, ...rest } = o
    const undo = this.enter({}, aim(from, to, o.front))
    this.box([width, dist(from, to), depth], { ...rest, from: 'base', grain: 'y' })
    undo()
    return this
  }

  /** Any solid with flat faces. */
  poly(p: Poly, o: BoxOptions & { axis?: number } = {}): this {
    const { half } = bounds(p.verts)
    const size = mul(half, 2)
    return this.part(size, o, (h) => this.solidPart(p, h, { ...o, axis: o.axis ?? longest(size), thick: middle(size) }))
  }

  /** A rough stone. `rounded` 0 is a squared block, 1 a boulder. */
  stone(size: V3, o: BoxOptions & { cuts?: number; rounded?: number } = {}): this {
    return this.part(size, o, (h) => {
      const rng = new Rng(h)
      const cuts = Math.round((o.cuts ?? 10) * [1, 0.8, 0.5][this.level])
      const p = tidy(rockPoly(rng, size, { cuts, rounded: o.rounded ?? 0.4 }), Math.min(...size) * 0.05)
      if (o.from === 'base') p.verts = p.verts.map((v) => add(v, [0, size[1] / 2, 0]))
      this.solidPart(p, h, { ...o, axis: longest(size), thick: middle(size) })
    })
  }

  /**
   * A smooth surface through rows of points. Rows run along the length and
   * columns around it, so that columns x rows points outward.
   */
  grid(rows: V3[][], o: GridOptions = {}): this {
    const { half } = bounds(rows.flat())
    return this.part(mul(half, 2), o, () => this.skin(rows, o))
  }

  /** Cloth or hide, seen from both sides. Rows run downward from where it hangs. */
  sheet(rows: V3[][], o: GridOptions = {}): this {
    const n = rows.length - 1
    return this.grid(rows, { twoSided: true, crease: 180, swayAt: (i) => i / n, ...o })
  }

  /** Spin a profile of [radius, height] points around the vertical axis, bottom first. */
  lathe(profile: V2[], o: LatheOptions = {}): this {
    const ys = profile.map((p) => p[1])
    const r = Math.max(...profile.map((p) => p[0]))
    const h = Math.max(...ys) - Math.min(...ys)
    return this.part([r * 2, h, r * 2], o, () => {
      const f = this.finish
      const caps = o.caps ?? true
      const arc = o.arc ?? Math.PI * 2
      const whole = arc > Math.PI * 2 - 1e-6
      const n = this.segments(o.segments ?? Math.min(28, Math.max(7, Math.round(6 + r * 26))))
      const [first, last] = [profile[0], profile[profile.length - 1]]
      const bottom = caps && first[0] > 1e-4
      const top = caps && last[0] > 1e-4
      const line: V2[] = [...(bottom ? [[0, first[1]] as V2] : []), ...profile, ...(top ? [[0, last[1]] as V2] : [])]
      const cut = chamfer(line, this.level === 0 ? f.bevel : 0, false)
      if (bottom) drop(cut, 0)
      if (top) drop(cut, cut.points.length - 1)
      const rows = cut.points.map(([pr, y]) =>
        Array.from({ length: whole ? n : n + 1 }, (_, j): V3 => {
          const a = (j / n) * arc
          const q = pr + (o.bump && pr > 1e-4 ? o.bump(a, y) : 0)
          return [Math.cos(a) * q, y, -Math.sin(a) * q]
        }),
      )
      const inside = this.level === 0 && f.bevel > 0
      this.skin(rows, {
        closed: whole,
        crease: o.crease,
        wearV: cut.wear,
        startNormal: bottom && inside ? [0, -1, 0] : undefined,
        endNormal: top && inside ? [0, 1, 0] : undefined,
      })
      if (bottom) this.cap(rows[0], [0, -1, 0], o.ends, first[0])
      if (top) this.cap(rows[rows.length - 1], [0, 1, 0], o.ends, last[0])
    })
  }

  /** A round post standing on `at`. `top` is the upper radius. */
  cylinder(radius: number, height: number, o: LatheOptions & { top?: number } = {}): this {
    return this.lathe(
      [
        [radius, 0],
        [o.top ?? radius, height],
      ],
      o,
    )
  }

  /** A ball, flattened by `squash`. */
  ball(radius: number, o: LatheOptions & { squash?: number } = {}): this {
    const n = this.segments(Math.min(16, Math.max(6, Math.round(5 + radius * 24))))
    const k = o.squash ?? 1
    return this.lathe(
      Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n - 0.5) * Math.PI
        return [i === 0 || i === n ? 0 : Math.cos(a) * radius, Math.sin(a) * radius * k]
      }),
      { crease: 180, ...o, bevel: 0 },
    )
  }

  /** A log or branch along a path, with rough sides and sawn ends. */
  log(path: V3[], radius: number | ((t: number) => number), o: SweepOptions & { rough?: number } = {}): this {
    const r = typeof radius === 'number' ? () => radius : radius
    const seed = Math.floor(this.rng.float() * 1e6)
    const n = 10
    const wobble = (i: number) => 1 + (hash01(seed, i) - 0.5) * (o.rough ?? 0.16)
    const shape = ngon(1, n).map((p, i): V2 => [p[0] * wobble(i), p[1] * wobble(i)])
    return this.sweep(path, shape, { ends: 'end-grain', crease: 80, ...o, size: r })
  }

  /** A pipe with a round section. */
  tube(path: V3[], radius: number | ((t: number) => number), o: SweepOptions & { sides?: number } = {}): this {
    const r = typeof radius === 'number' ? () => radius : radius
    const widest = Math.max(r(0), r(0.5), r(1))
    return this.sweep(path, ngon(1, this.segments(o.sides ?? Math.min(16, Math.max(6, Math.round(6 + widest * 60))))), {
      crease: 60,
      bevel: 0,
      ...o,
      size: r,
    })
  }

  /** Drag a flat, counterclockwise section along a path. */
  sweep(path: V3[], section: V2[], o: SweepOptions = {}): this {
    const n = path.length
    const size = (t: number): V2 => {
      const s = o.size?.(t) ?? 1
      return typeof s === 'number' ? [s, s] : s
    }
    const reach = Math.max(...section.map((p) => hypot(p[0] * size(0.5)[0], p[1] * size(0.5)[1]))) * 2
    const box = mul(bounds(path).half, 2)
    return this.part([Math.max(box[0], reach), Math.max(box[1], reach), Math.max(box[2], reach)], o, () => {
      const fine = this.level === 0 ? this.finish.bevel : 0
      const scaleHint = Math.max(size(0.5)[0], size(0.5)[1], 1e-6)
      const line = chamfer(section, fine / scaleHint, true)
      const caps = (o.caps ?? true) && !o.loop
      const frames = frameAlong(path, o.loop ?? false, o.up)
      const total = path.reduce((s, p, i) => (i ? s + dist(p, path[i - 1]) : 0), 0)
      const ring = (i: number, t: number, shrink: number, push: number) => {
        const { x, y, t: dir } = frames[i]
        const [sx, sy] = size(t)
        const w = o.twist?.(t) ?? 0
        const [c, s] = [Math.cos(w), Math.sin(w)]
        const pts = shrink > 0 ? inset(line.points, shrink / Math.max(sx, sy, 1e-6)) : line.points
        const o3 = add(path[i], mul(dir, push))
        return pts.map((p): V3 => {
          const [px, py] = [p[0] * sx, p[1] * sy]
          const [a, b] = [px * c - py * s, px * s + py * c]
          return [o3[0] + x[0] * a + y[0] * b, o3[1] + x[1] * a + y[1] * b, o3[2] + x[2] * a + y[2] * b]
        })
      }
      const rows: V3[][] = []
      const wearV: number[] = []
      const lip = caps ? Math.min(fine, total * 0.2) : 0
      let run = 0
      for (let i = 0; i < n; i++) {
        if (i) run += dist(path[i], path[i - 1])
        const t = total > 0 ? run / total : 0
        if (i === 0 && lip > 0) {
          rows.push(ring(0, 0, lip, 0), ring(0, 0, 0, lip))
          wearV.push(1, 1)
        } else if (i === n - 1 && lip > 0) {
          rows.push(ring(i, 1, 0, -lip), ring(i, 1, lip, 0))
          wearV.push(1, 1)
        } else {
          rows.push(ring(i, t, 0, 0))
          wearV.push(0)
        }
      }
      if (o.loop) {
        rows.push(rows[0])
        wearV.push(0)
      }
      const [t0, t1] = [mul(frames[0].t, -1), frames[n - 1].t]
      this.skin(rows, {
        closed: true,
        crease: o.crease,
        wearU: line.wear,
        wearV,
        startNormal: lip > 0 ? t0 : undefined,
        endNormal: lip > 0 ? t1 : undefined,
      })
      if (caps) {
        this.cap(rows[0], t0, o.ends, reach / 2)
        this.cap(rows[rows.length - 1], t1, o.ends, reach / 2)
      }
    })
  }

  /** Stretch a skin over matching outlines, first to last. */
  loft(outlines: V3[][], o: GridOptions & { caps?: boolean } = {}): this {
    return this.part(mul(bounds(outlines.flat()).half, 2), o, () => {
      const sections = facesOut(outlines) ? outlines : outlines.map((r) => [...r].reverse())
      this.skin(sections, { closed: true, ...o })
      if (o.caps ?? true) {
        for (const end of [0, sections.length - 1]) {
          const s = sections[end]
          if (dist(s[0], s[Math.floor(s.length / 2)]) < 1e-5) continue
          const n = loopNormal(s)
          this.cap(s, end === 0 ? mul(n, -1) : n)
        }
      }
    })
  }

  /** A flat outline in X and Y with thickness along Z, centered on Z = 0. */
  extrude(outline: V2[], depth: number, o: ExtrudeOptions = {}): this {
    const { half } = bounds(outline.map((p): V3 => [p[0], p[1], 0]))
    return this.part([half[0] * 2, half[1] * 2, depth], o, () => {
      const fine = this.level === 0 ? Math.min(this.finish.bevel, depth * 0.3) : 0
      const z = depth / 2
      const wall = (loop: V2[]) => {
        const line = chamfer(loop, fine, true)
        const at = (p: V2[], k: number) => p.map((q): V3 => [q[0], q[1], k])
        const small = fine > 0 ? inset(line.points, fine) : line.points
        const rows =
          fine > 0
            ? [at(small, -z), at(line.points, -z + fine), at(line.points, z - fine), at(small, z)]
            : [at(line.points, -z), at(line.points, z)]
        this.skin(rows, {
          closed: true,
          crease: o.crease,
          wearU: line.wear,
          wearV: fine > 0 ? [1, 1, 1, 1] : undefined,
          startNormal: fine > 0 ? [0, 0, -1] : undefined,
          endNormal: fine > 0 ? [0, 0, 1] : undefined,
          turnUv: true,
        })
        return small
      }
      const rim = wall(ccw(outline))
      // Holes run clockwise so their walls face inward.
      const holes = (o.holes ?? []).map((h) => wall(ccw(h).reverse()))
      const tris = triangulate(rim, holes)
      const flat = [...rim, ...holes.flat()]
      const surface = o.faces ?? this.finish.surface
      const layer = this.layer(surface)
      const list = this.list(surface)
      for (const s of [1, -1]) {
        const first = this.count
        for (const p of flat) this.vert(p[0], p[1], z * s, 0, 0, s, p[0] * s + this.ou, p[1] + this.ov, 0, layer)
        for (const [a, b, c] of tris)
          s > 0 ? this.tri(list, first + a, first + b, first + c) : this.tri(list, first + a, first + c, first + b)
      }
    })
  }

  /** Twisted rope through a path. */
  rope(path: V3[], radius: number, o: SweepOptions = {}): this {
    this.use({ surface: 'rope', wear: 0 }, () => {
      // Twisted strands don't show on thin cord.
      if (this.level > 0 || radius < 0.009) {
        this.tube(path, radius, { sides: 6, ...o })
        return
      }
      const length = path.reduce((s, p, i) => (i ? s + dist(p, path[i - 1]) : 0), 0)
      const lobes = Array.from({ length: 12 }, (_, i): V2 => {
        const a = (i / 12) * Math.PI * 2
        const r = 0.86 + 0.16 * Math.cos(a * 3)
        return [Math.cos(a) * r, Math.sin(a) * r]
      })
      const tight = length / (radius * 9)
      const steps = Math.min(160, Math.max(path.length - 1, Math.round(tight * 9)))
      // A long rope runs out of steps. Wind it looser then, or each step would twist so far that the sides fold over.
      const turns = Math.min(tight, steps / 8)
      this.sweep(spline(path, steps, o.loop), lobes, {
        bevel: 0,
        crease: 180,
        ...o,
        size: () => radius,
        twist: (t) => t * turns * Math.PI * 2,
      })
    })
    return this
  }

  /** Linked rings through a path. */
  chain(path: V3[], thick: number, o: PartOptions = {}): this {
    const link = thick * 7
    const length = path.reduce((s, p, i) => (i ? s + dist(p, path[i - 1]) : 0), 0)
    const n = Math.max(1, Math.round(length / (link * 0.74)))
    const pts = spline(path, n)
    const oval = Array.from({ length: 10 }, (_, i): V3 => {
      const a = (i / 10) * Math.PI * 2
      return [Math.cos(a) * thick * 2, Math.sin(a) * link * 0.5, 0]
    })
    this.use({ surface: 'iron', ...pickFinish(o) }, () => {
      for (let i = 0; i < n; i++) {
        const mid = mix3(pts[i], pts[i + 1], 0.5)
        const d = unit(sub(pts[i + 1], pts[i]))
        const undo = this.enter({}, aim(mid, add(mid, d)))
        this.tube(oval, thick, { loop: true, sides: 5, turn: (i % 2) * (Math.PI / 2) + 0.3 })
        undo()
      }
    })
    return this
  }

  /** A ring lying flat. `thick` is the radius of the bar. */
  ring(radius: number, thick: number, o: SweepOptions & { sides?: number; segments?: number } = {}): this {
    const n = this.segments(o.segments ?? Math.max(10, Math.round(10 + radius * 30)))
    return this.tube(
      ngon(radius, n).map(([x, z]): V3 => [x, 0, -z]),
      thick,
      { loop: true, ...o },
    )
  }

  /** A nail head, stud, or rivet on a surface facing `out`. */
  stud(at: V3, out: V3, radius = 0.012, o: PartOptions = {}): this {
    if (this.level > 0) {
      this.asked++
      this.rng.float()
      return this
    }
    const undo = this.enter({}, aim(at, add(at, out)))
    this.lathe(
      [
        [radius, -radius * 0.2],
        [radius * 0.82, radius * 0.45],
        [0, radius * 0.72],
      ],
      { segments: 7, caps: false, crease: 180, surface: 'iron', bevel: 0, ...pickFinish(o) },
    )
    undo()
    return this
  }

  /** Copy geometry from another model into this one, as part of the current piece. */
  add(model: Model, o: PartOptions = {}): this {
    const undo = this.enter(o)
    this.asked++
    const g = model.geometry
    const at = (n: string) => g.getAttribute(n).array
    const [p, nr, uv, sh, ti, la] = [at('position'), at('normal'), at('uv'), at('shade'), at('tint'), at('layer')]
    const first = this.count
    const count = p.length / 3
    const names = model.surfaces.map((s) => o.surface ?? s)
    const before = this.finish
    for (let i = 0; i < count; i++) {
      this.vert(
        p[i * 3],
        p[i * 3 + 1],
        p[i * 3 + 2],
        nr[i * 3],
        nr[i * 3 + 1],
        nr[i * 3 + 2],
        uv[i * 2],
        uv[i * 2 + 1],
        sh[i * 4 + 1] / 255,
        this.layer(names[la[i]]),
      )
      const k = (first + i) * 4
      this.shade[k + 2] = sh[i * 4 + 2]
      this.shade[k + 3] = sh[i * 4 + 3]
      for (let c = 0; c < 4; c++) this.tints[k + c] = ti[i * 4 + c]
    }
    const index = g.index?.array
    if (index)
      for (const part of g.groups) {
        const list = this.list(names[part.materialIndex ?? 0])
        for (let i = part.start; i < part.start + part.count; i += 3)
          this.tri(list, first + index[i], first + index[i + 1], first + index[i + 2])
      }
    for (const a of model.anchors) this.anchor(a.kind, a.at, a)
    this.finish = before
    undo()
    return this
  }

  /**
   * Finish the model: bake shading, fit collision shapes, and work out what
   * holds what. Give the full model's `plan` when building a simpler version.
   */
  build(o: ModelOptions = {}, plan?: StructurePlan | null): Model {
    return finishModel(this, o, plan)
  }

  // --- internals ---

  /** Fewer sides for lower levels. */
  segments(n: number): number {
    return this.level === 0 ? n : Math.max(this.level === 1 ? 6 : 5, Math.round(n * (this.level === 1 ? 0.6 : 0.35)))
  }

  /** Set up one part, unless it's too small to see at this level. */
  private part(size: V3, o: PartOptions, body: (h: number) => void): this {
    // Always rolls once, so every level of detail makes the same choices.
    const h = Math.floor(this.rng.float() * 4294967296)
    this.asked++
    if (this.level > 0 && !(o.keep ?? this.finish.keep)) {
      const s = new Vector3(...size).multiply(new Vector3().setFromMatrixScale(this.full))
      if (middle([Math.abs(s.x), Math.abs(s.y), Math.abs(s.z)]) < this.small[this.level - 1]) return this
    }
    const before = this.finish
    this.finish = { ...before, ...pickFinish(o) }
    const undo = this.enter(o)
    const f = this.finish
    const fit = surfaceFit(f.surface)
    this.vary = f.even ? 0.5 : hash01(h, 1)
    this.ou = fit.layout === 'aligned' ? 0 : hash01(h, 2) * fit.size
    this.ov = fit.layout === 'aligned' ? 0 : hash01(h, 3) * fit.size
    this.tint = this.toTint(f.tint)
    // Two kinds of light share one channel: lamps fill the lower half and glow the upper half.
    this.power = f.glow > 0 ? 0.5 + f.glow * 0.5 : f.lamp * 0.49
    body(h)
    undo()
    this.finish = before
    return this
  }

  private toTint(hex: string): V3 {
    let t = this.tintCache.get(hex)
    if (!t) {
      const n = Number.parseInt(hex.slice(1), 16)
      if (hex.length !== 7 || Number.isNaN(n)) throw new Error(`Tint "${hex}" isn't a color. Write it like #aa3322.`)
      // Stored as the square root of linear light, which spends the 8 bits where eyes notice.
      const lin = (c: number) => Math.sqrt(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      t = [byte(lin(((n >> 16) & 255) / 255)), byte(lin(((n >> 8) & 255) / 255)), byte(lin((n & 255) / 255))]
      this.tintCache.set(hex, t)
    }
    return t
  }

  private layer(surface: string): number {
    let i = this.layerOf.get(surface)
    if (i === undefined) {
      i = this.layerOf.size
      this.layerOf.set(surface, i)
    }
    return i
  }
  private list(surface: string): number[] {
    let l = this.faces.get(surface)
    if (!l) {
      l = []
      this.faces.set(surface, l)
    }
    return l
  }
  /** Surface names in layer order. @internal */
  surfaceNames(): string[] {
    return [...this.layerOf.keys()]
  }

  private enter(o: Place, extra?: Matrix4): () => void {
    if (!extra && !o.at && o.turn === undefined && o.scale === undefined && !o.mirror) return noop
    const { m, nm, full, flip } = this
    const t = toMatrix(o)
    if (extra) t.premultiply(extra)
    this.m = m.clone().multiply(t)
    this.full = full.clone().multiply(t)
    this.nm = new Matrix3().getNormalMatrix(this.m)
    if (t.determinant() < 0) this.flip = !flip
    return () => {
      this.m = m
      this.nm = nm
      this.full = full
      this.flip = flip
    }
  }

  private toModel(p: V3): V3 {
    let q = apply(this.m, p)
    for (const s of this.stages) q = apply(s.m, s.bend(q))
    return q
  }

  private vert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    wear: number,
    layer: number,
    sway = 1,
  ): number {
    const e = this.m.elements
    let px = e[0] * x + e[4] * y + e[8] * z + e[12]
    let py = e[1] * x + e[5] * y + e[9] * z + e[13]
    let pz = e[2] * x + e[6] * y + e[10] * z + e[14]
    const g = this.nm.elements
    let ax = g[0] * nx + g[3] * ny + g[6] * nz
    let ay = g[1] * nx + g[4] * ny + g[7] * nz
    let az = g[2] * nx + g[5] * ny + g[8] * nz
    let l = length3(ax, ay, az) || 1
    ax /= l
    ay /= l
    az /= l
    for (const s of this.stages) {
      // Bend the point and two neighbors on the surface to see how the normal turned.
      // The first neighbor lies along the normal crossed with whichever axis is far from it.
      let sx: number
      let sy: number
      let sz: number
      if (Math.abs(ay) < 0.9) {
        l = length3(az, 0, -ax) || 1
        sx = az / l
        sy = 0
        sz = -ax / l
      } else {
        l = length3(0, -az, ay) || 1
        sx = 0
        sy = -az / l
        sz = ay / l
      }
      const step = 1e-3
      // This runs for every vertex, so all three calls share one array, and answers are read before the next call.
      const p = bending
      p[0] = px + sx * step
      p[1] = py + sy * step
      p[2] = pz + sz * step
      let q = s.bend(p)
      let ux = q[0]
      let uy = q[1]
      let uz = q[2]
      p[0] = px + (ay * sz - az * sy) * step
      p[1] = py + (az * sx - ax * sz) * step
      p[2] = pz + (ax * sy - ay * sx) * step
      q = s.bend(p)
      let vx = q[0]
      let vy = q[1]
      let vz = q[2]
      p[0] = px
      p[1] = py
      p[2] = pz
      const p0 = s.bend(p)
      ux -= p0[0]
      uy -= p0[1]
      uz -= p0[2]
      vx -= p0[0]
      vy -= p0[1]
      vz -= p0[2]
      let bx = uy * vz - uz * vy
      let by = uz * vx - ux * vz
      let bz = ux * vy - uy * vx
      l = length3(bx, by, bz) || 1
      bx /= l
      by /= l
      bz /= l
      const k = s.m.elements
      px = k[0] * p0[0] + k[4] * p0[1] + k[8] * p0[2] + k[12]
      py = k[1] * p0[0] + k[5] * p0[1] + k[9] * p0[2] + k[13]
      pz = k[2] * p0[0] + k[6] * p0[1] + k[10] * p0[2] + k[14]
      const w = s.nm.elements
      ax = w[0] * bx + w[3] * by + w[6] * bz
      ay = w[1] * bx + w[4] * by + w[7] * bz
      az = w[2] * bx + w[5] * by + w[8] * bz
      l = length3(ax, ay, az) || 1
      ax /= l
      ay /= l
      az /= l
    }
    const i = this.count++
    if (i === this.layers.length) this.grow()
    const { pos, nor, uvs, shade, tints, finish, tint } = this
    pos[i * 3] = px
    pos[i * 3 + 1] = py
    pos[i * 3 + 2] = pz
    nor[i * 3] = ax
    nor[i * 3 + 1] = ay
    nor[i * 3 + 2] = az
    uvs[i * 2] = u
    uvs[i * 2 + 1] = v
    const c = i * 4
    shade[c] = 255
    shade[c + 1] = byte(wear * finish.wear)
    shade[c + 2] = byte(this.vary)
    shade[c + 3] = byte(this.power)
    tints[c] = tint[0]
    tints[c + 1] = tint[1]
    tints[c + 2] = tint[2]
    if (finish.sway > 0) tints[c + 3] = byte(finish.sway * (this.share ? this.share([px, py, pz]) : sway) * 2)
    this.layers[i] = layer
    this.owners[i] = this.piece_
    return i
  }

  private grow() {
    this.pos = doubled(this.pos)
    this.nor = doubled(this.nor)
    this.uvs = doubled(this.uvs)
    this.shade = doubled(this.shade)
    this.tints = doubled(this.tints)
    this.layers = doubled(this.layers)
    this.owners = doubled(this.owners)
  }

  private tri(list: number[], a: number, b: number, c: number) {
    // Bends keep their own handedness, so flips from outside them still apply.
    if (this.flip) list.push(a, c, b)
    else list.push(a, b, c)
  }

  /** A flat-faced solid with rounded-looking edges. */
  private solidPart(
    p: Poly,
    h: number,
    o: { axis: number; thick: number; ends?: string | false; grain?: string; at?: V3; turn?: number | V3 },
  ) {
    const f = this.finish
    const { verts, faces } = p
    // Thin parts stray less, or they would turn inside out.
    const stray = Math.min(f.loose, Math.min(...bounds(verts).half) * 0.4) * 2
    if (stray > 0)
      p = {
        faces,
        verts: verts.map(
          (v, i): V3 => [
            v[0] + (hash01(h, i * 3 + 10) - 0.5) * stray,
            v[1] + (hash01(h, i * 3 + 11) - 0.5) * stray,
            v[2] + (hash01(h, i * 3 + 12) - 0.5) * stray,
          ],
        ),
      }
    const v = p.verts
    const nf = faces.length
    const normals = faces.map((face) => faceNormal(p, face))
    const layout = surfaceFit(f.surface).layout
    const along: V3 = [o.axis === 0 ? 1 : 0, o.axis === 1 ? 1 : 0, o.axis === 2 ? 1 : 0]
    const base = this.layer(f.surface)
    const baseList = this.list(f.surface)
    const wood = f.surface.startsWith('wood')
    const ends = o.ends === false ? undefined : (o.ends ?? (wood && layout === 'grain' && o.thick >= 0.055 ? 'end-grain' : undefined))
    // Neighboring parts of an aligned surface share one pattern, so count from the group's origin.
    const shift: V3 = layout === 'aligned' && o.at && o.turn === undefined ? o.at : [0, 0, 0]

    // Texture axes for each face.
    const us: V3[] = []
    const vs: V3[] = []
    const layers: number[] = []
    const lists: number[][] = []
    const offU: number[] = []
    const offV: number[] = []
    for (let i = 0; i < nf; i++) {
      const n = normals[i]
      const end = Math.abs(dot3(n, along)) > 0.8
      let up: V3 = layout === 'grain' ? along : [0, 1, 0]
      if (Math.abs(dot3(n, up)) > 0.8) up = layout === 'grain' ? (o.axis === 1 ? [0, 0, 1] : [0, 1, 0]) : [0, 0, -1]
      if (Math.abs(dot3(n, up)) > 0.98) up = [1, 0, 0]
      const vAxis = unit(sub(up, mul(n, dot3(n, up))))
      vs.push(vAxis)
      us.push(cross3(vAxis, n))
      if (end && ends) {
        layers.push(this.layer(ends))
        lists.push(this.list(ends))
        const c = faces[i].reduce((s, k) => add(s, mul(v[k], 1 / faces[i].length)), [0, 0, 0] as V3)
        // The middle of the end-grain texture is the heart of the log.
        offU.push(0.25 - dot3(c, us[i]) + (hash01(h, 5) - 0.5) * 0.12)
        offV.push(0.25 - dot3(c, vAxis) + (hash01(h, 6) - 0.5) * 0.12)
      } else {
        layers.push(base)
        lists.push(baseList)
        // Give each side of a wooden part different grain.
        offU.push(this.ou + dot3(shift, us[i]) + (layout === 'aligned' ? 0 : i * 0.37))
        offV.push(this.ov + dot3(shift, vAxis))
      }
    }

    const put = (q: V3, n: V3, chart: number, wear: number) =>
      this.vert(q[0], q[1], q[2], n[0], n[1], n[2], dot3(q, us[chart]) + offU[chart], dot3(q, vs[chart]) + offV[chart], wear, layers[chart])

    let bevel = this.level === 0 ? f.bevel : 0
    if (bevel > 0) {
      let shortest = Number.POSITIVE_INFINITY
      for (const face of faces)
        for (let k = 0; k < face.length; k++) shortest = Math.min(shortest, dist(v[face[k]], v[face[(k + 1) % face.length]]))
      bevel = Math.min(bevel, shortest * 0.36)
      if (bevel < 0.0004) bevel = 0
    }
    if (bevel === 0) {
      for (let i = 0; i < nf; i++) {
        const first = this.count
        for (const k of faces[i]) put(v[k], normals[i], i, 0)
        if (faces[i].length > 4) {
          const t = faceTriangles(v, faces[i])
          for (let k = 0; k < t.length; k += 3) this.tri(lists[i], first + t[k], first + t[k + 1], first + t[k + 2])
        } else for (let k = 1; k < faces[i].length - 1; k++) this.tri(lists[i], first, first + k, first + k + 1)
      }
      return
    }

    // Pull each face's corners inward, then bridge the gaps with strips and corner patches.
    const inner: V3[][] = []
    const at: number[][] = []
    const edge = new Map<number, number>()
    const nv = v.length
    for (let i = 0; i < nf; i++) {
      const face = faces[i]
      const n = face.length
      inner.push(
        face.map((k, j) => {
          const c = v[k]
          const a = unit(sub(v[face[(j + n - 1) % n]], c))
          const b = unit(sub(v[face[(j + 1) % n]], c))
          const sin = Math.max(0.35, len3(cross3(a, b)))
          return add(c, mul(add(a, b), bevel / sin))
        }),
      )
      at.push(inner[i].map((q) => put(q, normals[i], i, 0)))
      for (let k = 1; k < n - 1; k++) this.tri(lists[i], at[i][0], at[i][k], at[i][k + 1])
      for (let j = 0; j < n; j++) edge.set(face[j] * nv + face[(j + 1) % n], i * 64 + j)
    }
    // Corners of face g drawn with the texture of face f.
    const borrowed = new Map<number, number>()
    const borrow = (chart: number, owner: number, corner: number) => {
      if (chart === owner) return at[owner][corner]
      const key = (chart * nf + owner) * 64 + corner
      let i = borrowed.get(key)
      if (i === undefined) {
        i = put(inner[owner][corner], normals[owner], chart, 1)
        borrowed.set(key, i)
      }
      return i
    }
    for (let i = 0; i < nf; i++) {
      const face = faces[i]
      const n = face.length
      for (let j = 0; j < n; j++) {
        const [a, b] = [face[j], face[(j + 1) % n]]
        const other = edge.get(b * nv + a)
        if (other === undefined) continue
        const g = Math.floor(other / 64)
        if (g < i) continue
        const k = other % 64
        const gb = borrow(i, g, k)
        const ga = borrow(i, g, (k + 1) % faces[g].length)
        this.tri(lists[i], at[i][(j + 1) % n], at[i][j], ga)
        this.tri(lists[i], at[i][(j + 1) % n], ga, gb)
      }
    }
    const done = new Uint8Array(nv)
    for (let i = 0; i < nf; i++) {
      for (let j = 0; j < faces[i].length; j++) {
        const corner = faces[i][j]
        if (done[corner]) continue
        done[corner] = 1
        // Walk around the corner from face to face.
        const fan: number[] = []
        let [face, k] = [i, j]
        do {
          fan.push(borrow(i, face, k))
          const next = edge.get(faces[face][(k + 1) % faces[face].length] * nv + corner)
          if (next === undefined) break
          face = Math.floor(next / 64)
          k = ((next % 64) + 1) % faces[face].length
        } while (face !== i && fan.length < 24)
        for (let t = 1; t < fan.length - 1; t++) this.tri(lists[i], fan[0], fan[t + 1], fan[t])
      }
    }
  }

  private skin(rows: V3[][], o: GridOptions) {
    const R = rows.length
    const C = rows[0].length
    const closed = o.closed ?? false
    const Q = closed ? C : C - 1
    const limit = Math.cos(((o.crease ?? 48) * Math.PI) / 180)
    // Area-weighted normal of every patch, so big flat areas win over thin bevels.
    const nx = new Float64Array((R - 1) * Q)
    const ny = new Float64Array((R - 1) * Q)
    const nz = new Float64Array((R - 1) * Q)
    for (let i = 0; i < R - 1; i++)
      for (let j = 0; j < Q; j++) {
        const j1 = (j + 1) % C
        const a = rows[i][j]
        const b = rows[i][j1]
        const c = rows[i + 1][j1]
        const d = rows[i + 1][j]
        const ux = c[0] - a[0]
        const uy = c[1] - a[1]
        const uz = c[2] - a[2]
        const vx = d[0] - b[0]
        const vy = d[1] - b[1]
        const vz = d[2] - b[2]
        const k = i * Q + j
        nx[k] = uy * vz - uz * vy
        ny[k] = uz * vx - ux * vz
        nz[k] = ux * vy - uy * vx
      }
    const sharp = (a: number, b: number) => {
      const la = length3(nx[a], ny[a], nz[a])
      const lb = length3(nx[b], ny[b], nz[b])
      return la > 1e-12 && lb > 1e-12 && (nx[a] * nx[b] + ny[a] * ny[b] + nz[a] * nz[b]) / (la * lb) < limit
    }
    // A hard edge doubles its vertices, one set for each side.
    interface Slot {
      at: number
      along: number
      side: 0 | -1 | 1
    }
    const fit = surfaceFit(this.finish.surface)
    const meanU = new Array<number>(C + 1).fill(0)
    for (let j = 1; j <= (closed ? C : C - 1); j++) {
      let s = 0
      for (const r of rows) s += dist(r[j % C], r[j - 1])
      meanU[j] = meanU[j - 1] + s / R
    }
    const meanV = new Array<number>(R).fill(0)
    for (let i = 1; i < R; i++) {
      let s = 0
      for (let j = 0; j < C; j++) s += dist(rows[i][j], rows[i - 1][j])
      meanV[i] = meanV[i - 1] + s / C
    }
    if (closed && meanU[C] > fit.size * 0.6) {
      // Wrap a whole number of repeats so no seam shows.
      const k = (Math.max(1, Math.round(meanU[C] / fit.size)) * fit.size) / meanU[C]
      for (let j = 0; j <= C; j++) meanU[j] *= k
    }
    const cols: Slot[] = []
    const left: number[] = []
    const right: number[] = []
    for (let j = 0; j < (closed ? C + 1 : C); j++) {
      const before = closed ? (j + C - 1) % C : j - 1
      const after = closed ? j % C : j
      const seam = closed && (j === 0 || j === C)
      let hard = false
      if (before >= 0 && after < Q && limit > -0.999) for (let i = 0; i < R - 1 && !hard; i++) hard = sharp(i * Q + before, i * Q + after)
      const own = j % C
      if (seam) {
        cols.push({ at: own, along: meanU[j], side: hard ? (j === 0 ? 1 : -1) : 0 })
        if (j === 0) right[0] = cols.length - 1
        else left[C - 1] = cols.length - 1
      } else if (hard) {
        cols.push({ at: own, along: meanU[j], side: -1 }, { at: own, along: meanU[j], side: 1 })
        left[j - 1] = cols.length - 2
        right[j] = cols.length - 1
      } else {
        cols.push({ at: own, along: meanU[j], side: 0 })
        if (j > 0) left[j - 1] = cols.length - 1
        right[j] = cols.length - 1
      }
    }
    const lines: Slot[] = []
    const lower: number[] = []
    const upper: number[] = []
    for (let i = 0; i < R; i++) {
      let hard = false
      if (i > 0 && i < R - 1 && limit > -0.999) for (let j = 0; j < Q && !hard; j++) hard = sharp((i - 1) * Q + j, i * Q + j)
      if (hard) {
        lines.push({ at: i, along: meanV[i], side: -1 }, { at: i, along: meanV[i], side: 1 })
        upper[i - 1] = lines.length - 2
        lower[i] = lines.length - 1
      } else {
        lines.push({ at: i, along: meanV[i], side: 0 })
        if (i > 0) upper[i - 1] = lines.length - 1
        lower[i] = lines.length - 1
      }
    }
    const layer = this.layer(this.finish.surface)
    const list = this.list(this.finish.surface)
    const point = rows.map((r) => dist(r[0], r[Math.floor(C / 2)]) < 1e-6 && dist(r[0], r[Math.floor(C / 4)]) < 1e-6)
    for (const back of o.twoSided ? [false, true] : [false]) {
      const first = this.count
      const sign = back ? -1 : 1
      for (const line of lines) {
        const i = line.at
        const fixed = i === 0 ? o.startNormal : i === R - 1 ? o.endNormal : undefined
        for (const col of cols) {
          const j = col.at
          let x = 0
          let y = 0
          let z = 0
          if (fixed) {
            x = fixed[0]
            y = fixed[1]
            z = fixed[2]
          } else {
            for (let a = i - 1; a <= i; a++) {
              if (a < 0 || a >= R - 1 || (line.side === -1 && a === i) || (line.side === 1 && a < i)) continue
              // The tip of a cone or dome looks the same from every side.
              if (point[i]) {
                for (let k = a * Q; k < (a + 1) * Q; k++) {
                  x += nx[k]
                  y += ny[k]
                  z += nz[k]
                }
                continue
              }
              for (let q = j - 1; q <= j; q++) {
                const b = closed ? (q + C) % C : q
                if (b < 0 || b >= Q || (col.side === -1 && q === j) || (col.side === 1 && q < j)) continue
                x += nx[a * Q + b]
                y += ny[a * Q + b]
                z += nz[a * Q + b]
              }
            }
            const l = length3(x, y, z) || 1
            x /= l
            y /= l
            z /= l
          }
          const p = rows[i][j]
          const wear = Math.max(o.wearU?.[j] ?? 0, o.wearV?.[i] ?? 0)
          const u = o.turnUv ? line.along : col.along
          const v = o.turnUv ? col.along : line.along
          this.vert(p[0], p[1], p[2], x * sign, y * sign, z * sign, u + this.ou, v + this.ov, wear, layer, o.swayAt?.(i, j) ?? 1)
        }
      }
      const W = cols.length
      for (let i = 0; i < R - 1; i++)
        for (let j = 0; j < Q; j++) {
          const j1 = (j + 1) % C
          const a = first + lower[i] * W + right[j]
          const b = first + lower[i] * W + left[j]
          const c = first + upper[i] * W + left[j]
          const d = first + upper[i] * W + right[j]
          if (dist(rows[i][j], rows[i][j1]) > 1e-7) back ? this.tri(list, a, c, b) : this.tri(list, a, b, c)
          if (dist(rows[i + 1][j], rows[i + 1][j1]) > 1e-7) back ? this.tri(list, a, d, c) : this.tri(list, a, c, d)
        }
    }
  }

  /** Close a loop of points with a flat face. */
  private cap(loop: V3[], normal: V3, surface?: string, reach = 0.25) {
    const name = surface ?? this.finish.surface
    const layer = this.layer(name)
    const list = this.list(name)
    const up: V3 = Math.abs(normal[1]) > 0.8 ? [0, 0, -1] : [0, 1, 0]
    const v = unit(sub(up, mul(normal, dot3(normal, up))))
    const u = cross3(v, normal)
    const c = mul(
      loop.reduce((s, p) => add(s, p), [0, 0, 0] as V3),
      1 / loop.length,
    )
    const flat = loop.map((p): V2 => [dot3(sub(p, c), u), dot3(sub(p, c), v)])
    // Show the whole cross section of a log on its end, whatever its size.
    const rings = name === 'end-grain'
    const k = rings ? 0.235 / Math.max(reach, 1e-4) : 1
    const [ou, ov] = rings ? [0.25, 0.25] : [this.ou, this.ov]
    const first = this.count
    for (let i = 0; i < loop.length; i++)
      this.vert(loop[i][0], loop[i][1], loop[i][2], normal[0], normal[1], normal[2], flat[i][0] * k + ou, flat[i][1] * k + ov, 0, layer)
    let turned = 0
    for (let i = 0; i < flat.length; i++)
      turned += flat[i][0] * flat[(i + 1) % flat.length][1] - flat[(i + 1) % flat.length][0] * flat[i][1]
    const tris = triangulate(turned < 0 ? [...flat].reverse() : flat)
    const last = flat.length - 1
    for (const [a, b, d] of tris)
      turned < 0 ? this.tri(list, first + last - a, first + last - b, first + last - d) : this.tri(list, first + a, first + b, first + d)
  }
}

const noop = () => {}
const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255)

function doubled<T extends Float64Array | Float32Array | Uint8Array | Uint16Array | Int32Array>(a: T): T {
  const b = new (a.constructor as new (n: number) => T)(a.length * 2)
  b.set(a)
  return b
}

const hash01 = (a: number, b: number) => hashInt(a, b) / 4294967296

function pickFinish(o: Partial<Finish>): Partial<Finish> {
  const out: Partial<Finish> = {}
  if (o.surface !== undefined) out.surface = o.surface
  if (o.tint !== undefined) out.tint = o.tint
  if (o.glow !== undefined) out.glow = o.glow
  if (o.lamp !== undefined) out.lamp = o.lamp
  if (o.sway !== undefined) out.sway = o.sway
  if (o.wear !== undefined) out.wear = o.wear
  if (o.loose !== undefined) out.loose = o.loose
  if (o.bevel !== undefined) out.bevel = o.bevel
  if (o.even !== undefined) out.even = o.even
  if (o.keep !== undefined) out.keep = o.keep
  return out
}

function drop(line: { points: V2[]; wear: number[] }, i: number) {
  line.points.splice(i, 1)
  line.wear.splice(i, 1)
}

const middle = (s: V3) => Math.max(Math.min(s[0], s[1]), Math.min(Math.max(s[0], s[1]), s[2]))
const longest = (s: V3) => (s[1] >= s[0] && s[1] >= s[2] ? 1 : s[0] >= s[2] ? 0 : 2)

const apply = (m: Matrix4, p: V3): V3 => {
  const e = m.elements
  return [
    e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12],
    e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13],
    e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14],
  ]
}

export function toMatrix(o: Place): Matrix4 {
  const t = o.turn ?? 0
  const e = typeof t === 'number' ? new Euler(0, t, 0) : new Euler(t[0], t[1], t[2], 'YXZ')
  const s = o.scale ?? 1
  const v = typeof s === 'number' ? new Vector3(s, s, s) : new Vector3(...s)
  if (o.mirror) v[o.mirror] *= -1
  return new Matrix4().compose(new Vector3(...(o.at ?? [0, 0, 0])), new Quaternion().setFromEuler(e), v)
}

/** A space whose +Y runs from one point toward another, with +Z facing `front` as closely as it can. */
export function aim(from: V3, to: V3, front?: V3): Matrix4 {
  const y = unit(sub(to, from))
  let f: V3 = front ?? [0, 0, 1]
  if (Math.abs(dot3(f, y)) > 0.999) f = Math.abs(y[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0]
  const x = unit(cross3(y, f))
  const z = cross3(x, y)
  return new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z)).setPosition(new Vector3(...from))
}

function frameAlong(path: V3[], loop: boolean, up?: V3): { t: V3; x: V3; y: V3 }[] {
  const n = path.length
  const tangent = (i: number): V3 => {
    const a = loop ? path[(i + n - 1) % n] : path[Math.max(0, i - 1)]
    const b = loop ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)]
    return unit(sub(b, a))
  }
  const flat = (v: V3, t: V3): V3 | null => {
    const r = sub(v, mul(t, dot3(v, t)))
    return len3(r) > 1e-4 ? unit(r) : null
  }
  const out: { t: V3; x: V3; y: V3 }[] = []
  let y: V3 = up ?? [0, 1, 0]
  for (let i = 0; i < n; i++) {
    const t = tangent(i)
    const next = flat(up ?? y, t) ?? flat(y, t) ?? flat([0, 0, 1], t) ?? flat([1, 0, 0], t) ?? [0, 1, 0]
    // Where a path turns past `up`, the section would spin half around. Carry on smoothly instead.
    y = i > 0 && dot3(next, y) < 0 ? mul(next, -1) : next
    out.push({ t, y, x: cross3(y, t) })
  }
  if (loop && !up) {
    // Spread the leftover roll around the loop so the ends meet.
    const first = out[0]
    const last = flat(out[n - 1].y, first.t) ?? first.y
    const angle = Math.atan2(dot3(cross3(last, first.y), first.t), dot3(last, first.y))
    for (let i = 0; i < n; i++) {
      const a = (angle * i) / n
      const f = out[i]
      const yy = add(mul(f.y, Math.cos(a)), mul(cross3(f.t, f.y), Math.sin(a)))
      out[i] = { t: f.t, y: yy, x: cross3(yy, f.t) }
    }
  }
  return out
}

/** Whether a stack of outlines, closed at both ends, encloses a positive volume. */
function facesOut(rows: V3[][]): boolean {
  const o = rows[0][0]
  let volume = 0
  const add3 = (a: V3, b: V3, c: V3) => {
    volume += dot3(sub(a, o), cross3(sub(b, o), sub(c, o)))
  }
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < rows[i].length; j++) {
      const k = (j + 1) % rows[i].length
      add3(rows[i][j], rows[i][k], rows[i + 1][k])
      add3(rows[i][j], rows[i + 1][k], rows[i + 1][j])
    }
  const [first, last] = [rows[0], rows[rows.length - 1]]
  for (let j = 1; j < first.length - 1; j++) {
    add3(first[0], first[j + 1], first[j])
    add3(last[0], last[j], last[j + 1])
  }
  return volume >= 0
}

function loopNormal(p: V3[]): V3 {
  let n: V3 = [0, 0, 0]
  for (let i = 0; i < p.length; i++) n = add(n, cross3(sub(p[i], p[0]), sub(p[(i + 1) % p.length], p[0])))
  return unit(n)
}

export function bounds(p: readonly V3[]): { center: V3; half: V3 } {
  const lo = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY]
  const hi = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (const v of p)
    for (let k = 0; k < 3; k++) {
      if (v[k] < lo[k]) lo[k] = v[k]
      if (v[k] > hi[k]) hi[k] = v[k]
    }
  return {
    center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
    half: [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2],
  }
}

/** The outermost points in 32 directions: enough to describe a convex shape to the physics engine. */
export function hullPoints(p: readonly V3[], center: V3 = [0, 0, 0]): Float32Array {
  const picked = new Set<number>()
  const N = 32
  for (let k = 0; k < N + 6; k++) {
    let d: V3
    if (k >= N) d = [k === N ? 1 : k === N + 1 ? -1 : 0, k === N + 2 ? 1 : k === N + 3 ? -1 : 0, k === N + 4 ? 1 : k === N + 5 ? -1 : 0]
    else {
      const y = 1 - ((k + 0.5) / N) * 2
      const r = Math.sqrt(1 - y * y)
      d = [Math.cos(k * 2.39996) * r, y, Math.sin(k * 2.39996) * r]
    }
    let best = -1
    let far = Number.NEGATIVE_INFINITY
    for (let i = 0; i < p.length; i++) {
      const s = p[i][0] * d[0] + p[i][1] * d[1] + p[i][2] * d[2]
      if (s > far + 1e-7) {
        far = s
        best = i
      }
    }
    picked.add(best)
  }
  const out: V3[] = []
  for (const i of picked) if (!out.some((q) => dist(q, p[i]) < 1e-4)) out.push(p[i])
  return new Float32Array(out.flatMap((q) => [q[0] - center[0], q[1] - center[1], q[2] - center[2]]))
}

function scaleShape(s: Shape, k: V3): Shape {
  if (Math.abs(k[0] - 1) + Math.abs(k[1] - 1) + Math.abs(k[2] - 1) < 1e-6) return s
  const side = Math.max(Math.abs(k[0]), Math.abs(k[2]))
  switch (s.kind) {
    case 'box': {
      const [x, y, z] = [...(s.half as unknown as Iterable<number>)]
      return { kind: 'box', half: [x * Math.abs(k[0]), y * Math.abs(k[1]), z * Math.abs(k[2])] }
    }
    case 'sphere':
      return { kind: 'sphere', radius: s.radius * Math.max(side, Math.abs(k[1])) }
    case 'cylinder':
    case 'capsule':
      return { ...s, halfHeight: s.halfHeight * Math.abs(k[1]), radius: s.radius * side }
    case 'hull':
      return { kind: 'hull', points: s.points.map((v, i) => v * k[i % 3]) }
    default:
      return s
  }
}
