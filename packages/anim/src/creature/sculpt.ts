import { clamp, lerp, Rng, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { MeshBuilder, mixRgb, type Paint, type PatternName, paint, type Skin } from '../model/mesh.ts'
import { ellipsoid, gradient, limb, type Sdf, smin, surfaceNets } from '../model/sdf.ts'
import { type Sheet, type SheetFeel, SheetSet } from '../model/sheet.ts'

export type P3 = readonly [number, number, number]
export type Rgb = readonly [number, number, number]

/** A skeleton under construction. Bones rest at identity rotation, wherever they are placed. */
export class Frame {
  readonly names: string[] = []
  readonly parent: number[] = []
  readonly at: Vector3[] = []
  /** Other names for bones, for parts that were made for a different skeleton. */
  readonly alias = new Map<string, string>()

  add(name: string, parent: string | null, at: P3 | Vector3): number {
    if (this.names.includes(name)) throw new Error(`Two bones are called "${name}"`)
    this.names.push(name)
    this.parent.push(parent === null ? -1 : this.id(parent))
    this.at.push(at instanceof Vector3 ? at.clone() : new Vector3(...at))
    return this.names.length - 1
  }
  /** Bones in a row from `parent`, named `name1`, `name2`... Gives their names. */
  chain(name: string, parent: string, points: readonly (P3 | Vector3)[]): string[] {
    let up = parent
    return points.map((p, i) => {
      const n = `${name}${i + 1}`
      this.add(n, up, p)
      up = n
      return n
    })
  }
  has(name: string) {
    return this.names.includes(this.alias.get(name) ?? name)
  }
  id(name: string): number {
    const i = this.names.indexOf(this.alias.get(name) ?? name)
    if (i < 0) throw new Error(`No bone "${name}" yet. So far: ${this.names.join(', ')}`)
    return i
  }
  pos(name: string): Vector3 {
    return this.at[this.id(name)]
  }
}

/** One soft shape in a body, and the bone that carries it. */
export interface Lump {
  f: Sdf
  /** A box around it. */
  lo: Vector3
  hi: Vector3
  skin: Skin
  /** How far it melts into its neighbors, in meters. */
  blend: number
  /** Paint this lump differently from the coat. */
  color?: Rgb
  /** Carve it out instead of adding it. */
  cut?: boolean
}
export interface LumpOptions {
  blend?: number
  color?: Rgb
  cut?: boolean
  /** Squeeze it sideways about its own middle: 0.6 is a narrow snout, 1.4 a broad chest. */
  wide?: number
}

const vec = (p: P3 | Vector3) => (p instanceof Vector3 ? p : new Vector3(...p))

/** A rounded cone from one ball to another. */
export function cone(a: P3 | Vector3, ra: number, b: P3 | Vector3, rb: number, skin: Skin, o: LumpOptions = {}): Lump {
  const p = vec(a)
  const q = vec(b)
  const f = limb([p.x, p.y, p.z], ra, [q.x, q.y, q.z], rb)
  const k = o.wide ?? 1
  const cx = (p.x + q.x) / 2
  const w1 = Math.max(k, 1)
  return {
    f: k === 1 ? f : narrow(f, k, cx),
    lo: new Vector3(Math.min(p.x - ra * w1, q.x - rb * w1), Math.min(p.y - ra, q.y - rb), Math.min(p.z - ra, q.z - rb)),
    hi: new Vector3(Math.max(p.x + ra * w1, q.x + rb * w1), Math.max(p.y + ra, q.y + rb), Math.max(p.z + ra, q.z + rb)),
    skin,
    blend: o.blend ?? Math.min(ra, rb) * 0.6,
    color: o.color,
    cut: o.cut,
  }
}
/** An egg shape, turned `pitch` degrees nose up. */
export function oval(c: P3 | Vector3, r: P3, skin: Skin, o: LumpOptions & { pitch?: number } = {}): Lump {
  const p = vec(c)
  const e = ellipsoid(0, 0, 0, r[0], r[1], r[2])
  const t = ((o.pitch ?? 0) * Math.PI) / 180
  const cs = Math.cos(t)
  const sn = Math.sin(t)
  const big = Math.max(r[1], r[2])
  return {
    // Rotation about X that lifts -Z for positive pitch.
    f:
      t === 0
        ? (x, y, z) => e(x - p.x, y - p.y, z - p.z)
        : (x, y, z) => {
            const dy = y - p.y
            const dz = z - p.z
            return e(x - p.x, dy * cs + dz * sn, dz * cs - dy * sn)
          },
    lo: new Vector3(p.x - r[0], p.y - (t ? big : r[1]), p.z - (t ? big : r[2])),
    hi: new Vector3(p.x + r[0], p.y + (t ? big : r[1]), p.z + (t ? big : r[2])),
    skin,
    blend: o.blend ?? Math.min(...r) * 0.6,
    color: o.color,
    cut: o.cut,
  }
}

export interface Coat {
  /** Color for a spot, given where it is and which way it faces. */
  color: (p: Vector3, n: Vector3) => Rgb
  roughness?: number
  pattern?: PatternName
  metalness?: number
  thin?: number
  glow?: (p: Vector3) => number
}

const X = new Vector3(1, 0, 0)
const v = new Vector3()
const w = new Vector3()

/**
 * Shapes creatures: soft bodies from blended lumps, plus the crisp parts that
 * give them character: horns, claws, fur tufts, feathers, membranes, and eyes.
 */
export class Sculptor {
  readonly mesh = new MeshBuilder()
  readonly frame: Frame
  readonly rng: Rng
  /** Polygon scale: 1 is close up. */
  readonly detail: number
  readonly sheets: SheetSet
  /** Every soft body so far, for parts that need to sit on the surface. */
  private solids: Sdf[] = []

  constructor(frame: Frame, seed: number | string, detail: number, firstSheetBone: number) {
    this.frame = frame
    this.rng = new Rng(seed).fork('creature')
    this.detail = detail
    this.sheets = new SheetSet(firstSheetBone)
  }

  bone(name: string, weight = 1): Skin {
    return [[this.frame.id(name), weight]]
  }

  /** Blend lumps into one skin. `cell` is the size of a polygon in meters. Gives the finished surface. */
  body(lumps: readonly Lump[], cell: number, coat: Coat): Sdf {
    const add = lumps.filter((l) => !l.cut)
    const cut = lumps.filter((l) => l.cut)
    const f: Sdf = (x, y, z) => {
      let d = 1e3
      for (const l of add) {
        // Most lumps are too far away to matter, and their box is quicker to check than their shape.
        const { lo, hi } = l
        const dx = x < lo.x ? lo.x - x : x > hi.x ? x - hi.x : 0
        const dy = y < lo.y ? lo.y - y : y > hi.y ? y - hi.y : 0
        const dz = z < lo.z ? lo.z - z : z > hi.z ? z - hi.z : 0
        const near = (Math.max(d, 0) + l.blend) * 1.4
        if (dx * dx + dy * dy + dz * dz < near * near) d = smin(d, l.f(x, y, z), l.blend)
      }
      for (const l of cut) d = -smin(-d, l.f(x, y, z), l.blend)
      return d
    }
    const size = cell / Math.sqrt(this.detail)
    const min = new Vector3(Infinity, Infinity, Infinity)
    const max = new Vector3(-Infinity, -Infinity, -Infinity)
    for (const l of add) {
      min.min(l.lo)
      max.max(l.hi)
    }
    const pad = size * 2.5 + Math.max(...add.map((l) => l.blend)) * 0.25
    min.subScalar(pad)
    max.addScalar(pad)
    const net = surfaceNets(f, min, max, size)
    const m = this.mesh
    const base = m.count
    const p = new Vector3()
    const n = new Vector3()
    const near = new Float64Array(add.length)
    for (let i = 0; i < net.position.length; i += 3) {
      p.fromArray(net.position, i)
      n.fromArray(net.normal, i)
      let best = Infinity
      add.forEach((l, k) => {
        near[k] = l.f(p.x, p.y, p.z)
        best = Math.min(best, near[k])
      })
      const skin = skinOf(add, near, best, size)
      let tint: Rgb = coat.color(p, n)
      for (let k = 0; k < add.length; k++) {
        const c = add[k].color
        if (c) tint = mixRgb(tint, c, smoothstep(0.012 + size * 0.8, -size * 0.2, near[k] - best))
      }
      const id = m.vertex(p, 0, 0, paintOf(coat, tint, p), skin)
      m.normal[id * 3] = n.x
      m.normal[id * 3 + 1] = n.y
      m.normal[id * 3 + 2] = n.z
    }
    for (const i of net.index) m.index.push(base + i)
    this.solids.push(f)
    this.lumps.push(...add)
    return f
  }
  private readonly lumps: Lump[] = []

  /** The bones that move the skin at a point. */
  skinAt(p: Vector3): Skin {
    const near = this.lumps.map((l) => l.f(p.x, p.y, p.z))
    return skinOf(this.lumps, near, Math.min(...near), 0.01)
  }

  /** Distance to everything soft made so far. */
  readonly surface: Sdf = (x, y, z) => {
    let d = 1e3
    for (const f of this.solids) d = Math.min(d, f(x, y, z))
    return d
  }
  /** Move a point onto the skin and give the direction it faces. */
  settle(p: Vector3, lift = 0, f: Sdf = this.surface): Vector3 {
    const g = new Vector3()
    for (let i = 0; i < 6; i++) {
      const d = f(p.x, p.y, p.z)
      gradient(f, p.x, p.y, p.z, 1e-3, g)
      p.addScaledVector(g, -d * 0.95)
      if (Math.abs(d) < 1e-4) break
    }
    p.addScaledVector(g, lift)
    return g
  }

  /**
   * A tapering, curving solid through `path`: horns, claws, teeth, spines,
   * tentacles, branches. `radius` runs along its length, 0..1.
   */
  spike(
    path: readonly Vector3[],
    radius: (t: number) => number,
    p: Paint | ((t: number, around: number) => Paint),
    skin: Skin | ((t: number) => Skin),
    o: { sides?: number; flat?: number; facing?: Vector3; smooth?: number; blunt?: boolean } = {},
  ) {
    const m = this.mesh
    const sides = Math.max(4, Math.round((o.sides ?? 8) * Math.sqrt(this.detail)))
    const start = m.count
    const first = m.index.length
    const n = path.length
    const along = new Vector3()
    const across = new Vector3()
    const out = new Vector3()
    const front = o.facing?.clone() ?? new Vector3(0, 0, -1)
    const q = new Vector3()
    let last: Vector3 | null = null
    m.grid(sides, n - 1, (u, t, _i, j) => {
      const a = path[Math.max(0, j - 1)]
      const b = path[Math.min(n - 1, j + 1)]
      along.subVectors(b, a).normalize()
      if (last && Math.abs(last.dot(along)) > 0.98) across.crossVectors(along, X)
      across.crossVectors(along, front)
      if (across.lengthSq() < 1e-4) across.crossVectors(along, X)
      across.normalize()
      out.crossVectors(across, along).normalize()
      last = along
      const r = Math.max(1e-4, radius(t))
      const ang = u * TAU
      q.copy(path[j])
        .addScaledVector(across, Math.cos(ang) * r)
        .addScaledVector(out, Math.sin(ang) * r * (o.flat ?? 1))
      return m.vertex(q, u, t, typeof p === 'function' ? p(t, u) : p, typeof skin === 'function' ? skin(t) : skin)
    })
    // Close the base and the tip.
    for (const [j, dir] of [
      [0, 1],
      [n - 1, -1],
    ] as const) {
      const t = j / (n - 1)
      if (radius(t) < 1e-3) continue
      const c = m.vertex(path[j], 0.5, t, typeof p === 'function' ? p(t, 0.5) : p, typeof skin === 'function' ? skin(t) : skin)
      for (let i = 0; i < sides; i++) {
        const a = start + j * (sides + 1) + i
        if (dir > 0) m.triangle(c, a, a + 1)
        else m.triangle(c, a + 1, a)
      }
    }
    m.outward(start, first)
    m.smooth(start, first, o.smooth ?? 70)
  }

  /** One pointed clump of fur or one feather: a curved blade with a ridge down its middle. */
  tuft(
    root: Vector3,
    dir: Vector3,
    up: Vector3,
    length: number,
    width: number,
    colors: readonly [Rgb, Rgb],
    skin: Skin | ((t: number) => Skin),
    o: {
      droop?: number
      thick?: number
      rows?: number
      pattern?: PatternName
      full?: number
      thin?: number
      curl?: number
      rough?: number
    } = {},
  ) {
    const m = this.mesh
    const rows = o.rows ?? Math.max(3, Math.round(4 * Math.sqrt(this.detail)))
    const side = new Vector3().crossVectors(dir, up).normalize()
    const n = new Vector3().crossVectors(side, dir).normalize()
    const start = m.count
    const first = m.index.length
    const thick = o.thick ?? width * 0.3
    const full = o.full ?? 0.35
    const q = new Vector3()
    const profile = (t: number) =>
      t < full ? lerp(0.72, 1, Math.sin((t / full) * Math.PI * 0.5)) : Math.cos(((t - full) / (1 - full)) * Math.PI * 0.5) ** 0.85
    m.grid(4, rows, (u, t) => {
      const wide = profile(t) * width * 0.5
      const s = u * 2 - 1
      q.copy(root)
        .addScaledVector(dir, length * t)
        .addScaledVector(n, (o.curl ?? 0) * length * t * t)
        .addScaledVector(side, s * wide)
        .addScaledVector(n, (1 - s * s) * thick * profile(t))
      q.y -= (o.droop ?? 0) * length * t * t
      const c = mixRgb(colors[0], colors[1], t)
      return m.vertex(
        q,
        u,
        t,
        paint(c, { roughness: o.rough ?? 0.85, pattern: o.pattern ?? 'fur', thin: (o.thin ?? 0.3) * t }),
        typeof skin === 'function' ? skin(t) : skin,
      )
    })
    m.smooth(start, first)
    // The underside, so it is solid from every angle.
    const s2 = m.count
    const f2 = m.index.length
    m.grid(
      4,
      rows,
      (u, t) => {
        const wide = profile(t) * width * 0.5
        const s = u * 2 - 1
        q.copy(root)
          .addScaledVector(dir, length * t)
          .addScaledVector(n, (o.curl ?? 0) * length * t * t)
          .addScaledVector(side, s * wide)
          .addScaledVector(n, -(1 - s * s) * thick * 0.35 * profile(t))
        q.y -= (o.droop ?? 0) * length * t * t
        const c = mixRgb(colors[0], colors[1], t * 0.8)
        return m.vertex(
          q,
          u,
          t,
          paint([c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], { roughness: 0.9, pattern: o.pattern ?? 'fur' }),
          typeof skin === 'function' ? skin(t) : skin,
        )
      },
      true,
    )
    m.smooth(s2, f2)
  }

  /**
   * A painted eye that lies on the skin: dark rim, iris, pupil, and a glint.
   * It hangs from its own bone, which squeezes it shut to blink.
   */
  eye(
    center: Vector3,
    face: Vector3,
    o: {
      width: number
      height: number
      tilt?: number
      iris: Rgb
      rim?: Rgb
      white?: Rgb | null
      pupil?: 'round' | 'slit' | 'bar' | 'none'
      size?: number
      glow?: number
      glint?: number
      lift?: number
      angry?: number
    },
    skin: Skin,
    f: Sdf = this.surface,
  ) {
    const n = this.settle(center, 0, f)
    if (face.lengthSq() > 0) n.lerp(face, 0.35).normalize()
    const up = new Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize()
    const side = new Vector3().crossVectors(up, n)
    const c = Math.cos(o.tilt ?? 0)
    const s = Math.sin(o.tilt ?? 0)
    const ax = side.clone().multiplyScalar(c).addScaledVector(up, s)
    const ay = up.clone().multiplyScalar(c).addScaledVector(side, -s)
    const m = this.mesh
    const lift = o.lift ?? 0.0025
    const q = new Vector3()
    // Upper lid lower than it is round, and slanting when angry.
    const lid = (x: number, y: number) => (y > 0 ? y * (1 - 0.32 * (o.angry ?? 0) * (0.5 - x * 0.5)) : y * 0.92)
    const disc = (
      r0: number,
      r1: number,
      color: Rgb,
      glow: number,
      h: number,
      cx = 0,
      cy = 0,
      sx = 1,
      sy = 1,
      rough = 0.12,
      almond = true,
    ) => {
      const seg = Math.max(12, Math.round(20 * Math.sqrt(this.detail)))
      const start = m.count
      const first = m.index.length
      m.grid(seg, 1, (u, t) => {
        const a = u * TAU
        const r = lerp(r0, r1, t)
        let x = Math.cos(a) * r * sx + cx
        let y = Math.sin(a) * r * sy + cy
        if (almond) {
          // Pinch the corners.
          y *= lerp(1, Math.sqrt(Math.max(0, 1 - x * x * 0.55)), 0.9)
          y = lid(x, y)
        }
        x *= o.width * 0.5
        y *= o.height * 0.5
        q.copy(center).addScaledVector(ax, x).addScaledVector(ay, y)
        this.settle(q, h, f)
        return m.vertex(q, u, t, paint(color, { roughness: rough, glow }), skin)
      })
      m.outward(start, first)
      const firstFace = first
      m.smooth(start, firstFace)
      // Face the way the head does, whichever way the winding came out.
      const [a, b, d] = [m.index[first] * 3, m.index[first + 1] * 3, m.index[first + 2] * 3]
      const P = m.position
      v.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2])
      w.set(P[d] - P[a], P[d + 1] - P[a + 1], P[d + 2] - P[a + 2])
      if (v.cross(w).dot(n) < 0) {
        for (let i = first; i < m.index.length; i += 3) {
          const k = m.index[i + 1]
          m.index[i + 1] = m.index[i + 2]
          m.index[i + 2] = k
        }
        m.smooth(start, firstFace)
      }
    }
    const glow = o.glow ?? 0
    const rim = o.rim ?? [0.012, 0.01, 0.01]
    disc(0, 1.24, rim, 0, lift * 0.5, 0, 0.04)
    const size = o.size ?? 0.86
    const ratio = o.width / o.height
    if (o.white) {
      disc(0, 0.94, o.white, 0, lift * 1.0)
      disc(0, size, o.iris, glow, lift * 1.6, 0, 0, 1 / ratio, 1)
    } else {
      disc(0, 0.94, mixRgb(o.iris, [0, 0, 0], 0.35), glow * 0.7, lift * 1.0)
      disc(0, size * 0.8, o.iris, glow, lift * 1.6, 0, -0.06, Math.min(1, 1.15 / ratio), 1)
    }
    const dark: Rgb = [0.006, 0.005, 0.008]
    if (o.pupil !== 'none') {
      const p = o.pupil ?? 'round'
      disc(
        0,
        p === 'round' ? size * 0.5 : size * 0.82,
        dark,
        0,
        lift * 2.2,
        0,
        0,
        p === 'slit' ? 0.2 / ratio : p === 'bar' ? 0.95 / ratio : 1 / ratio,
        p === 'bar' ? 0.32 : 1,
        0.06,
      )
    }
    if ((o.glint ?? 1) > 0) disc(0, 0.24 * (o.glint ?? 1), [1, 1, 1], 1.4, lift * 2.9, -0.24 / ratio, 0.34, 1 / ratio, 1, 0.05, false)
  }

  /** Cloth, fur, or hair that swings: `cols` strands of `rows` segments, hanging from bones. */
  sheet(name: string, points: Vector3[], cols: number, anchor: Skin[], feel: SheetFeel, avoid: Sheet['avoid'], closed = false): Sheet {
    return this.sheets.add({ name, cols, rows: points.length / cols - 1, closed, points, anchor, feel, avoid })
  }
}

/** How much each lump's bones pull on a spot: the nearest most, its neighbors as far as they blend. */
function skinOf(lumps: readonly Lump[], near: ArrayLike<number>, best: number, size: number): [number, number][] {
  const skin: [number, number][] = []
  lumps.forEach((l, k) => {
    const a = 1 - (near[k] - best) / (Math.max(l.blend, size * 2) * 1.1)
    if (a <= 0) return
    for (const [b, bw] of l.skin) skin.push([b, a * a * bw])
  })
  return skin
}

function paintOf(c: Coat, color: Rgb, p: Vector3): Paint {
  return paint(color, {
    roughness: c.roughness ?? 0.85,
    pattern: c.pattern ?? 'fur',
    metalness: c.metalness ?? 0,
    thin: c.thin ?? 0,
    glow: c.glow?.(p) ?? 0,
  })
}

/** A smooth curve through points. */
export function curve(points: readonly (P3 | Vector3)[], n: number): Vector3[] {
  const p = points.map((q) => (q instanceof Vector3 ? q : new Vector3(...q)))
  const at = (i: number) => p[clamp(i, 0, p.length - 1)]
  const out: Vector3[] = []
  for (let k = 0; k <= n; k++) {
    const f = (k / n) * (p.length - 1)
    const i = Math.min(p.length - 2, Math.floor(f))
    const t = f - i
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const t2 = t * t
    const t3 = t2 * t
    out.push(
      new Vector3()
        .addScaledVector(a, -0.5 * t3 + t2 - 0.5 * t)
        .addScaledVector(b, 1.5 * t3 - 2.5 * t2 + 1)
        .addScaledVector(c, -1.5 * t3 + 2 * t2 + 0.5 * t)
        .addScaledVector(d, 0.5 * t3 - 0.5 * t2),
    )
  }
  return out
}

/** Squeeze a shape sideways about the middle of the body, for narrow snouts and flat tails. */
export const narrow =
  (f: Sdf, k: number, cx = 0): Sdf =>
  (x, y, z) =>
    f((x - cx) / k + cx, y, z) * Math.min(1, k)

/** Mirror a shape across the middle, blending where the halves meet. */
export const both = (f: Sdf, k = 0): Sdf => (k > 0 ? (x, y, z) => smin(f(x, y, z), f(-x, y, z), k) : (x, y, z) => f(Math.abs(x), y, z))
