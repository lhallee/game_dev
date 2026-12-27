import { hashInt, hashString, Rng } from '@gf/core'
import type { BufferGeometry } from 'three'
import { Matrix4, Vector3 } from 'three'
import type { Builder } from '../geo/builder.ts'
import { type Anchor, type Model, makeModel } from '../geo/model.ts'
import type { V2, V3 } from '../geo/shapes.ts'
import { axes, type Face, flatFaces, scatter } from './faces.ts'

/** What a detail knows while it's being built: its size in meters, and which variant it is. */
export interface DetailContext {
  w: number
  h: number
  unit: number
  variant: number
}

/**
 * A small part that gets copied across a surface. Build it around the origin,
 * with X to the right, Y up, and +Z out of the surface.
 */
export interface Detail {
  name: string
  /** Width and height in grid squares. */
  size: V2
  /** How often it's picked. Default 1. */
  weight?: number
  /** Most copies on one face. */
  most?: number
  /** Different versions to build. Default 2. */
  variants?: number
  build: (b: Builder, c: DetailContext) => void
}

/** A line that wanders across the surface: pipes, cables, glowing channels. Each part fills one square. */
export interface Runner {
  name: string
  weight?: number
  /** Squares it crosses. Default [5, 16]. */
  length?: readonly [number, number]
  /** Enters from below and leaves above. */
  straight: (b: Builder, c: DetailContext) => void
  /** Enters from below and leaves to the right. */
  elbow: (b: Builder, c: DetailContext) => void
  /** Enters from below and stops. */
  end: (b: Builder, c: DetailContext) => void
}

export interface GreebleStyle {
  name: string
  about: string
  /** Side of a grid square in meters. */
  unit: number
  details: Detail[]
  runners?: Runner[]
  /** Share of squares that lines may use, compared to `density`. Default 0.35. */
  running?: number
  /** One large piece in the middle of the biggest face. */
  center?: Detail
  /** Repeat everything left to right and keep each kind in rows, as builders do with trim. */
  orderly?: boolean
  /** Trim along the edges of rectangular faces. Sized to fit, `size[0]` squares long. */
  edges?: { top?: Detail; bottom?: Detail; side?: Detail }
}

const registry = new Map<string, GreebleStyle>()

/** Add a style of surface detail. See styles.ts for examples. */
export function defineGreebleStyle(style: GreebleStyle): GreebleStyle {
  registry.set(style.name, style)
  return style
}

export interface GreebleOptions {
  /** One of `greebleStyles()`. */
  style: string
  /** 0 bare to 1 packed. Default 0.6. */
  density?: number
  seed?: number | string
  /** Makes everything larger or smaller. */
  scale?: number
  /** Which faces to cover. Default all but those facing down. */
  where?: (normal: V3, center: V3) => boolean
  /** Leave out the edge trim or the centerpiece. */
  edges?: boolean
  center?: boolean
}

/** Copies of one detail. */
export interface GreeblePart {
  name: string
  model: Model
  /** One for each copy, in the space of the mesh it sits on. */
  matrices: Matrix4[]
  /** The breakable piece each copy sits on, for meshes with a `piece` attribute. */
  pieces: number[]
}

export interface Greebles {
  parts: GreeblePart[]
  count: number
  /** Lights and other marked points of every copy. */
  anchors: Anchor[]
}

export const greebleStyles = (): string[] => [...registry.keys()]
export function describeGreebles(name: string): GreebleStyle {
  const s = registry.get(name)
  if (!s) throw new Error(`No greeble style "${name}". Add it with defineGreebleStyle, or use one of: ${[...registry.keys()].join(', ')}`)
  return s
}

/**
 * Cover the flat faces of a mesh with small detail, and dot the curved parts.
 * The result is a few models with a transform for each copy.
 *
 *   const details = greeble(wall, { style: 'pipes', density: 0.7, seed: 4 })
 *   scene.add(surfaces.copies(details.parts))
 */
export function greeble(target: BufferGeometry | Model, o: GreebleOptions): Greebles {
  const style = describeGreebles(o.style)
  const geometry = 'geometry' in target ? target.geometry : target
  const unit = style.unit * (o.scale ?? 1)
  const density = Math.min(1, Math.max(0, o.density ?? 0.6))
  const seed = hashString(`${o.style}:${o.seed ?? 1}`)
  const rng = new Rng(seed)
  const parts = new Map<string, GreeblePart>()
  const where = o.where ?? ((n: V3) => n[1] > -0.5)

  /** The model for one version of a detail, built the first time it's needed. */
  const part = (name: string, variant: number, w: number, h: number, build: Detail['build']): GreeblePart => {
    const key = `${name}:${variant}`
    let p = parts.get(key)
    if (!p) {
      const model = makeModel((b) => build(b, { w, h, unit, variant }), {
        seed: hashInt(seed, hashString(key)),
        ground: false,
        collide: 'none',
        lods: 1,
        small: [unit * 0.12, unit * 0.4],
      })
      p = { name, model, matrices: [], pieces: [] }
      parts.set(key, p)
    }
    return p
  }
  const roll = (d: Detail) => rng.int(0, (d.variants ?? 2) - 1)

  const { faces, rest } = flatFaces(geometry, unit * 1.2)
  let largest = true
  for (const f of faces) {
    const middle: V3 = [0, 1, 2].map((i) => f.origin[i] + (f.u[i] * f.width) / 2 + (f.v[i] * f.height) / 2) as unknown as V3
    if (!where(f.n, middle)) continue
    const put = (p: GreeblePart, x: number, y: number, turn = 0, sx = 1, sy = 1) => {
      p.matrices.push(
        frame(f, x, y)
          .multiply(new Matrix4().makeRotationZ(turn))
          .multiply(new Matrix4().makeScale(sx, sy, 1)),
      )
      p.pieces.push(Math.max(0, f.pieceAt(x, y)))
    }
    // Trim takes a band along each edge.
    const inset = { left: 0, right: 0, top: 0, bottom: 0 }
    if (f.square && o.edges !== false && style.edges && Math.min(f.width, f.height) > unit * 3) {
      const { top, bottom, side } = style.edges
      const row = (d: Detail, y: number) => {
        const w = d.size[0] * unit
        const n = Math.max(1, Math.round(f.width / w))
        for (let i = 0; i < n; i++)
          put(part(d.name, roll(d), w, d.size[1] * unit, d.build), ((i + 0.5) * f.width) / n, y, 0, f.width / n / w)
      }
      if (top) {
        inset.top = top.size[1] * unit
        row(top, f.height - inset.top / 2)
      }
      if (bottom) {
        inset.bottom = bottom.size[1] * unit
        row(bottom, inset.bottom / 2)
      }
      if (side) {
        const h = side.size[1] * unit
        inset.left = inset.right = side.size[0] * unit
        const tall = f.height - inset.top - inset.bottom
        const n = Math.max(1, Math.round(tall / h))
        for (const s of [0, 1])
          for (let i = 0; i < n; i++) {
            const p = part(side.name, i % (side.variants ?? 2), side.size[0] * unit, h, side.build)
            const m = frame(f, s ? f.width - inset.right / 2 : inset.left / 2, inset.bottom + ((i + 0.5) * tall) / n)
            // Turned around rather than mirrored, because mirrored copies would show their insides.
            p.matrices.push(m.multiply(new Matrix4().makeRotationZ(s * Math.PI)).multiply(new Matrix4().makeScale(1, tall / n / h, 1)))
            p.pieces.push(Math.max(0, f.pieceAt(f.width / 2, f.height / 2)))
          }
      }
    }
    const [fw, fh] = [f.width - inset.left - inset.right, f.height - inset.top - inset.bottom]
    const [nx, ny] = [Math.floor(fw / unit + 0.02), Math.floor(fh / unit + 0.02)]
    if (nx < 1 || ny < 1) continue
    const [x0, y0] = [inset.left + (fw - nx * unit) / 2, inset.bottom + (fh - ny * unit) / 2]
    // Squares that lie fully on the face are free.
    const free = new Uint8Array(nx * ny)
    let open = 0
    const e = unit * 0.03
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const [x, y] = [x0 + i * unit, y0 + j * unit]
        const spots: V2[] = [
          [x + e, y + e],
          [x + unit - e, y + e],
          [x + e, y + unit - e],
          [x + unit - e, y + unit - e],
          [x + unit / 2, y + unit / 2],
        ]
        if (spots.every(([p, q]) => f.pieceAt(p, q) >= 0)) {
          free[j * nx + i] = 1
          open++
        }
      }
    const fits = (i: number, j: number, w: number, h: number) => {
      if (i < 0 || j < 0 || i + w > nx || j + h > ny) return false
      for (let q = j; q < j + h; q++) for (let p = i; p < i + w; p++) if (!free[q * nx + p]) return false
      return true
    }
    const take = (i: number, j: number, w: number, h: number) => {
      for (let q = j; q < j + h; q++) for (let p = i; p < i + w; p++) free[q * nx + p] = 0
    }
    const at = (i: number, w: number, base: number) => base + (i + w / 2) * unit
    const total = open
    let used = 0

    if (largest && style.center && o.center !== false) {
      const [w, h] = style.center.size
      const [i, j] = [Math.round((nx - w) / 2), Math.round((ny - h) / 2)]
      if (fits(i, j, w, h)) {
        take(i, j, w, h)
        used += w * h
        put(part(style.center.name, 0, w * unit, h * unit, style.center.build), at(i, w, x0), at(j, h, y0))
      }
    }
    largest = false

    // Lines first, so they get long clear stretches.
    const budget = total * density * (style.running ?? 0.35)
    for (let tries = 0, spent = 0; style.runners && tries < 60 && spent < budget; tries++) {
      const r = rng.weighted(style.runners, (q) => q.weight ?? 1)
      const path = walk(rng, nx, ny, free, r.length ?? [5, 16])
      if (path.length < 3) continue
      const c = [unit, unit] as const
      path.forEach(([i, j], k) => {
        free[j * nx + i] = 0
        const [x, y] = [at(i, 1, x0), at(j, 1, y0)]
        const into = k > 0 ? heading(path[k - 1], path[k]) : null
        const out = k + 1 < path.length ? heading(path[k], path[k + 1]) : null
        const v = rng.int(0, 2)
        // Headings are quarter turns from up, counterclockwise.
        if (into === null || out === null) {
          // The first square runs backward, so its open side meets the next one.
          const facing = into ?? ((out ?? 0) + 2) % 4
          put(part(`${r.name}-end`, 0, ...c, r.end), x, y, (facing * Math.PI) / 2)
        } else if (into === out) put(part(r.name, v, ...c, r.straight), x, y, (into * Math.PI) / 2)
        // A left turn is a right turn seen from the other end.
        else if ((into + 3) % 4 === out) put(part(`${r.name}-elbow`, 0, ...c, r.elbow), x, y, (into * Math.PI) / 2)
        else put(part(`${r.name}-elbow`, 0, ...c, r.elbow), x, y, (((out + 2) % 4) * Math.PI) / 2)
      })
      spent += path.length
      used += path.length
    }

    // Then blocks, large ones before small ones.
    const order = [...style.details].sort((p, q) => q.size[0] * q.size[1] - p.size[0] * p.size[1])
    const sum = order.reduce((s, d) => s + (d.weight ?? 1) * d.size[0] * d.size[1], 0)
    const left = Math.max(0, total * density - used)
    let owed = 0
    for (const d of order) {
      const [w, h] = d.size
      owed += (left * (d.weight ?? 1) * w * h) / sum
      let placed = 0
      let row = -1
      for (let tries = 0; owed >= w * h * 0.6 && placed < (d.most ?? 1e9) && tries < 24 + (owed / (w * h)) * 12; tries++) {
        const i = rng.int(0, Math.max(0, nx - w))
        const j = style.orderly && row >= 0 && tries % 3 ? row : rng.int(0, Math.max(0, ny - h))
        const twin = style.orderly ? nx - w - i : i
        if (Math.abs(twin - i) < w && twin !== i) continue
        if (!fits(i, j, w, h) || !fits(twin, j, w, h)) continue
        const p = part(d.name, roll(d), w * unit, h * unit, d.build)
        for (const k of new Set([i, twin])) {
          take(k, j, w, h)
          put(p, at(k, w, x0), at(j, h, y0))
          placed++
          owed -= w * h
        }
        row = j
      }
    }
  }

  // Curved parts get single squares, turned to follow the surface.
  const singles = style.details.filter((d) => d.size[0] === 1 && d.size[1] === 1)
  const area = rest.reduce((s, t) => s + t.area, 0)
  if (singles.length && area > unit * unit) {
    const spots = scatter(rest, unit * (1.9 - density * 0.75), Math.min(6000, Math.round((area / (unit * unit)) * density * 5)), () =>
      rng.float(),
    )
    for (const s of spots) {
      if (!where(s.n, s.at)) continue
      const d = rng.weighted(singles, (q) => q.weight ?? 1)
      const p = part(d.name, roll(d), unit, unit, d.build)
      p.matrices.push(basis(axes(s.n).u, axes(s.n).v, s.n, s.at))
      p.pieces.push(s.piece)
    }
  }

  const list = [...parts.values()].filter((p) => p.matrices.length > 0)
  const v = new Vector3()
  return {
    parts: list,
    count: list.reduce((s, p) => s + p.matrices.length, 0),
    anchors: list.flatMap((p) =>
      p.model.anchors.flatMap((a) =>
        p.matrices.map((m): Anchor => {
          const at = v
            .set(...a.at)
            .applyMatrix4(m)
            .toArray() as V3
          return {
            ...a,
            at,
            ...(a.dir
              ? {
                  dir: v
                    .set(...a.dir)
                    .transformDirection(m)
                    .toArray() as V3,
                }
              : {}),
          }
        }),
      ),
    ),
  }
}

const basis = (u: V3, v: V3, n: V3, at: V3) =>
  new Matrix4().makeBasis(new Vector3(...u), new Vector3(...v), new Vector3(...n)).setPosition(at[0], at[1], at[2])
const frame = (f: Face, x: number, y: number) =>
  basis(f.u, f.v, f.n, [0, 1, 2].map((i) => f.origin[i] + f.u[i] * x + f.v[i] * y) as unknown as V3)

/** 0 up, 1 left, 2 down, 3 right: quarter turns from up. */
const steps: V2[] = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
]
const heading = (a: V2, b: V2) => steps.findIndex(([x, y]) => a[0] + x === b[0] && a[1] + y === b[1])

/** Wander across free squares, mostly straight. */
function walk(rng: Rng, nx: number, ny: number, free: Uint8Array, length: readonly [number, number]): V2[] {
  const ok = (p: V2) => p[0] >= 0 && p[1] >= 0 && p[0] < nx && p[1] < ny && free[p[1] * nx + p[0]] === 1
  let at: V2 = [rng.int(0, nx - 1), rng.int(0, ny - 1)]
  let dir = rng.int(0, 3)
  const most = rng.int(length[0], length[1])
  if (!ok(at)) return []
  const path: V2[] = [at]
  const seen = new Set([at.join()])
  let since = 0
  while (path.length < most) {
    const options = [dir, (dir + 1) % 4, (dir + 3) % 4].filter((d) => {
      const q: V2 = [at[0] + steps[d][0], at[1] + steps[d][1]]
      return ok(q) && !seen.has(q.join())
    })
    if (options.length === 0) break
    const turn = since > 1 && rng.chance(0.24)
    const next = options.includes(dir) && !turn ? dir : rng.pick(options.filter((d) => d !== dir || options.length === 1))
    since = next === dir ? since + 1 : 0
    dir = next
    at = [at[0] + steps[dir][0], at[1] + steps[dir][1]]
    path.push(at)
    seen.add(at.join())
  }
  return path
}
