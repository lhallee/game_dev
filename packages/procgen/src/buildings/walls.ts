import { hypot } from '@gf/core'
import type { StructureMaterial } from '@gf/physics'
import type { BoxOptions, Builder } from '../geo/builder.ts'
import { boxPoly, cut, type Poly, tidy } from '../geo/poly.ts'
import { arch, type V2, type V3 } from '../geo/shapes.ts'
import type { BuildContext, OpeningStyle, WallStyle } from './define.ts'

// Walls are drawn in their own space: X runs along the wall from its middle, Y
// up from the floor, and Z = 0 is the outer face with the outside at +Z.

export interface Opening {
  /** The middle, and the bottom edge. */
  x: number
  y: number
  w: number
  h: number
  style: OpeningStyle
  /** The letter it came from, so matching openings make matching choices. */
  key: string
  /** A doorway between two parts of one building. */
  inner?: boolean
}

/** Bare wood, or painted when a color is given. */
export const painted = (tint: string) => ({ surface: tint === '#ffffff' ? 'wood' : 'wood-painted', tint })
/** The ends of a wall that are corners of the building: -1 left, 1 right. */
const corners = (run: Run) => [-1, 1].filter((s) => !run.shared?.[s < 0 ? 0 : 1])

export interface Run {
  length: number
  height: number
  openings: Opening[]
  /** Edges between bays, including both ends. */
  bays: number[]
  /** Cuts pieces to the roofline. */
  clip?: (p: Poly) => Poly
  floor: number
  /** The run bends around a round building. */
  round?: boolean
  /** It meets other walls at its ends and draws the corners. */
  corners: boolean
  /** Its left or right end joins the wall of the house next door. */
  shared?: readonly [boolean, boolean]
  /** Something carries on above it. */
  above: boolean
  /** What stands on it lies in the same plane, so the seam between them shows. */
  lip?: boolean
  /** Openings in the walls around its left and right corners. Their X counts from the corner. */
  turned?: readonly [Opening[], Opening[]]
}

export interface Cell {
  x0: number
  x1: number
  y0: number
  y1: number
  /** Heights at the left and right edges where a panel next door has a corner. */
  ties?: readonly [number[], number[]]
  /** A strip at the top reaches up behind the wall above. */
  lip?: boolean
}

/**
 * Split a wall into panels around its openings. Old walls are bent, which moves
 * corners but leaves edges straight. So where one panel has a corner, the panel
 * next door needs one too, or a gap opens between them.
 */
export function cells(run: Run, maxW: number, maxH: number, o: { from?: number; to?: number; xs?: number[] } = {}): Cell[] {
  const lo = o.from ?? -run.length / 2
  const hi = o.to ?? run.length / 2
  const xs = [lo, hi]
  const put = (x: number) => {
    if (x > lo + 0.03 && x < hi - 0.03 && xs.every((q) => Math.abs(q - x) > 0.015)) xs.push(x)
  }
  for (const p of run.openings) for (const s of [-1, 1]) put(p.x + (s * p.w) / 2)
  for (const x of o.xs ?? []) put(x)
  xs.sort((a, b) => a - b)
  const columns: Cell[][] = []
  // Heights where each column has a corner.
  const marks: number[][] = []
  for (let i = 0; i + 1 < xs.length; i++) {
    const n = Math.max(1, Math.ceil((xs[i + 1] - xs[i]) / maxW - 0.05))
    const step = (xs[i + 1] - xs[i]) / n
    for (let k = 0; k < n; k++) {
      const [x0, x1] = [xs[i] + step * k, xs[i] + step * (k + 1)]
      const mid = (x0 + x1) / 2
      const holes = run.openings.filter((p) => Math.abs(p.x - mid) < p.w / 2).sort((a, b) => a.y - b.y)
      const column: Cell[] = []
      const heights: number[] = []
      let y = 0
      for (const p of [...holes, null]) {
        const end = p ? p.y : run.height
        if (end - y > 0.02) {
          const rows = Math.max(1, Math.round((end - y) / maxH))
          for (let r = 0; r < rows; r++) {
            const [y0, y1] = [y + ((end - y) * r) / rows, y + ((end - y) * (r + 1)) / rows]
            column.push({ x0, x1, y0, y1, lip: run.lip && !p && r === rows - 1 })
            heights.push(y0, y1)
          }
        }
        if (p) {
          y = p.y + p.h
          heights.push(y - archRise(p))
        }
      }
      columns.push(column)
      marks.push(heights)
    }
  }
  const beside = (i: number, c: Cell) => [...new Set(marks[i])].filter((y) => y > c.y0 + 0.004 && y < c.y1 - 0.004).sort((a, b) => a - b)
  return columns.flatMap((column, i) => column.map((c): Cell => ({ ...c, ties: [beside(i - 1, c), beside(i + 1, c)] })))
}

/** How far a lip reaches up, and how far behind the face it ends. Meters. */
const LIP = [0.012, 0.004] as const

/** A panel as a solid, with its faces in the order of `boxFaces`. */
function solid({ x0, x1, y0, y1, ties = [[], []], lip }: Cell, z0: number, z1: number): Poly {
  const verts: V3[] = []
  const put = (x: number, y: number, z: number) => verts.push([x, y, z]) - 1
  // Corners up the front left, front right, back left, and back right edges.
  const [a, b, c, d] = [0, 1, 2, 3].map((k) => [y0, ...ties[k % 2], y1].map((y) => put(k % 2 ? x1 : x0, y, k < 2 ? z1 : z0)))
  const down = (edge: number[]) => edge.slice(1).reverse()
  const top = (edge: number[]) => edge[edge.length - 1]
  const [left, right] = lip ? [x0, x1].map((x) => [put(x, y1 + LIP[0], z1 - LIP[1])]) : [[], []]
  const faces = [
    [b[0], ...d, ...right, ...down(b)],
    [c[0], ...a, ...left, ...down(c)],
    [left[0] ?? top(a), right[0] ?? top(b), top(d), top(c)],
    [c[0], d[0], b[0], a[0]],
    [a[0], ...b, ...down(a)],
    [d[0], ...c, ...down(d)],
  ]
  if (lip) faces.push([top(a), top(b), right[0], left[0]])
  return { verts, faces }
}

/** A box in wall space, cut to the roofline. Returns null when nothing is left. */
export function block(run: Run, c: Cell, z0: number, z1: number): Poly | null {
  let p = solid(c, z0, z1)
  if (run.clip) {
    const whole = p
    p = run.clip(p)
    if (p !== whole) p = tidy(p, 0.012)
  }
  return p.faces.length >= 4 ? p : null
}

export function slab(b: Builder, run: Run, c: Cell, z0: number, z1: number, o: BoxOptions & { axis?: number } = {}): boolean {
  // Beveled parts show their joints anyway, and nobody sees a gap from far away.
  const p = block(run, o.bevel === 0 && b.level < 2 ? c : { ...c, ties: undefined, lip: false }, z0, z1)
  if (p) b.poly(p, o)
  return p !== null
}

/** Stretches of wall between the given openings. */
const clearSpans = (run: Run, holes: Opening[]): V2[] => {
  const out: V2[] = []
  let x = -run.length / 2
  for (const p of [...holes].sort((a, d) => a.x - d.x)) {
    out.push([x, p.x - p.w / 2])
    x = p.x + p.w / 2
  }
  out.push([x, run.length / 2])
  return out.filter(([a, d]) => d - a > 0.1)
}

/** A timber lying in the wall, cut to the roofline. */
function timber(b: Builder, run: Run, a: V2, d: V2, width: number, z0: number, z1: number, o: BoxOptions = {}) {
  const l = hypot(d[0] - a[0], d[1] - a[1])
  if (l < 0.06) return
  const turn = Math.atan2(d[1] - a[1], d[0] - a[0])
  let p = boxPoly(l, width, z1 - z0, [0, 0, (z0 + z1) / 2])
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const [mx, my] = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2]
  p = { faces: p.faces, verts: p.verts.map((v): V3 => [v[0] * c - v[1] * s + mx, v[0] * s + v[1] * c + my, v[2]]) }
  if (run.clip) p = tidy(run.clip(p), 0.012)
  if (p.faces.length < 4) return
  // Grain follows the longer direction.
  b.piece('wood', () => b.poly(p, { axis: Math.abs(c) > Math.abs(s) ? 0 : 1, ...o }))
}

const materials: Record<string, StructureMaterial> = {
  brick: 'brick',
  plaster: 'plaster',
  daub: 'plaster',
  adobe: 'earth',
  linen: 'cloth',
  wool: 'cloth',
  hide: 'cloth',
  paper: 'cloth',
  glass: 'glass',
  window: 'glass',
  plate: 'metal',
  iron: 'metal',
  steel: 'metal',
  bronze: 'metal',
  ice: 'ice',
  thatch: 'thatch',
  straw: 'thatch',
  'clay-tile': 'tile',
  slate: 'tile',
}
/** What a surface is made of, for breaking. */
export const materialOf = (surface: string): StructureMaterial =>
  materials[surface] ?? (/wood|plank|bark|shingle|wicker/.test(surface) ? 'wood' : 'stone')

export interface WallParts {
  run: Run
  style: WallStyle
  c: BuildContext
  tint: string
  trim: string
  trimTint: string
  /** Panels that show on the inside too get a lining. */
  lining?: string
}
type WallMaker = (b: Builder, w: WallParts) => void
const makers = new Map<string, WallMaker>()

/** Add a way of building walls, for use as `walls.kind` in a style. */
export const defineWall = (kind: string, make: WallMaker) => void makers.set(kind, make)

export function wall(b: Builder, c: BuildContext, style: WallStyle, run: Run, lining?: string) {
  const make = makers.get(style.kind)
  if (!make) throw new Error(`No wall kind "${style.kind}". Add it with defineWall, or use one of: ${[...makers.keys()].join(', ')}`)
  make(b, {
    run,
    style,
    c,
    lining,
    tint: c.pick('wall', style.tint, '#ffffff'),
    trim: style.trim ?? 'wood-dark',
    trimTint: c.pick('timber', style.trimTint, '#ffffff'),
  })
}

/** The flat skin of a wall as breakable panels, with an optional inner layer. */
function skin(
  b: Builder,
  w: WallParts,
  maxW: number,
  maxH: number,
  o: { z?: number; xs?: number[]; surface?: string; tint?: string; from?: number; to?: number } = {},
) {
  const { run, style, lining } = w
  const surface = o.surface ?? style.surface
  const z = o.z ?? 0
  for (const cell of cells(run, maxW, maxH, o)) {
    if (!block(run, cell, -style.thick, z)) continue
    b.piece(materialOf(surface), () => {
      const inner = lining ? Math.min(0.05, style.thick * 0.35) : 0
      const look: BoxOptions = { surface, tint: o.tint ?? w.tint, bevel: 0, even: true, keep: true }
      slab(b, run, cell, -style.thick + inner, z, look)
      if (lining) line(b, run, cell, style.thick, inner, lining, look)
    })
  }
}

/** The inner layer of a wall. It stops short of outside corners, where its edge would show. */
function line(b: Builder, run: Run, c: Cell, thick: number, deep: number, surface: string, outer: BoxOptions) {
  const end = run.length / 2 - (run.corners ? thick : 0)
  const [x0, x1] = [Math.max(c.x0, -end), Math.min(c.x1, end)]
  const part = (a: number, d: number, o: BoxOptions) => {
    const ties = [a > c.x0 ? [] : (c.ties?.[0] ?? []), d < c.x1 ? [] : (c.ties?.[1] ?? [])] as const
    slab(b, run, { ...c, x0: a, x1: d, ties, lip: false }, -thick, -thick + deep, o)
  }
  if (x1 - x0 > 0.01) part(x0, x1, { surface, bevel: 0, even: true, tint: '#ffffff' })
  if (c.x0 < -end - 0.01) part(c.x0, Math.min(c.x1, -end), outer)
  if (c.x1 > end + 0.01) part(Math.max(c.x0, end), c.x1, outer)
}

/** The wall above a round or pointed opening. */
export function spandrel(b: Builder, w: WallParts, p: Opening, z: number, surface = w.style.surface) {
  if (!p.style.top || p.style.top === 'flat') return
  const n = b.level === 0 ? 9 : 4
  const line = arch(p.w, p.h, n, p.style.top === 'pointed' ? 0.55 : 0)
  const spring = p.h - archRise(p)
  const high = line.filter((q) => q[1] >= spring - 0.001)
  const right = high.filter((q) => q[0] >= -1e-6).sort((a, d) => a[1] - d[1])
  b.piece(materialOf(surface), () => {
    for (const s of [-1, 1]) {
      const edge = right.map((q): V2 => [q[0] * s, q[1]])
      b.extrude([[(s * p.w) / 2, spring], ...edge.slice(1), [0, p.h + 0.001], [(s * p.w) / 2, p.h + 0.001]], w.style.thick + z, {
        at: [p.x, p.y, (z - w.style.thick) / 2],
        surface,
        tint: w.tint,
        bevel: 0,
        even: true,
        keep: true,
      })
    }
  })
}

/** How much of an opening's height its arch takes. */
export const archRise = (p: { w: number; h: number; style: OpeningStyle }) =>
  p.style.top === 'round' ? Math.min(p.w / 2, p.h * 0.6) : p.style.top === 'pointed' ? Math.min(p.w * 0.8, p.h * 0.7) : 0

defineWall('frame', (b, w) => {
  const { run, style, c, trim, trimTint } = w
  const t = style.thick
  const half = run.length / 2
  const pw = 0.17
  const look = { surface: trim, tint: trimTint, bevel: 0.012 }
  const low = run.floor === 0 && !run.clip ? 0.17 : 0.15
  const pattern = c.pick('pattern', style.pattern, 'angle')
  const inBay = (i: number) => run.openings.filter((p) => p.x > run.bays[i] && p.x < run.bays[i + 1])

  skin(b, w, 1.7, 9, { z: -0.035, xs: run.bays })

  // Sill and top beams, broken where a door passes.
  for (const [x0, x1] of clearSpans(
    run,
    run.openings.filter((p) => p.y < 0.1),
  ))
    timber(b, run, [x0, low / 2], [x1, low / 2], low, -t, 0.012, look)
  if (!run.clip) {
    const n = Math.max(1, Math.round(run.length / 3.4))
    for (let i = 0; i < n; i++)
      timber(
        b,
        run,
        [-half + (run.length * i) / n, run.height - 0.09],
        [-half + (run.length * (i + 1)) / n, run.height - 0.09],
        0.18,
        -t,
        0.014,
        look,
      )
  }
  const [y0, y1] = [low, run.clip ? run.height : run.height - 0.18]

  // Posts between bays. Those at the ends belong to the corners.
  run.bays.forEach((x, i) => {
    const end = i === 0 || i === run.bays.length - 1
    if (run.clip && end) return
    if (run.openings.some((p) => Math.abs(p.x - x) < p.w / 2)) return
    const at = i === 0 ? x + pw / 2 : i === run.bays.length - 1 ? x - pw / 2 : x
    timber(b, run, [at, y0], [at, y1], pw, -t, end && run.corners ? 0.02 : 0.008, look)
  })

  for (let i = 0; i + 1 < run.bays.length; i++) {
    const [x0, x1] = [run.bays[i] + pw / 2, run.bays[i + 1] - pw / 2]
    const here = inBay(i)
    if (here.length) {
      const p = here[0]
      const rail = (y: number) => {
        if (y > y0 + 0.1 && y < y1 - 0.1) timber(b, run, [x0, y], [x1, y], 0.12, -t, 0.004, look)
      }
      rail(p.y + p.h + 0.06)
      if (p.y > 0.2) {
        rail(p.y - 0.06)
        // Short braces under a window.
        if (pattern !== 'post' && !run.clip && p.y > 0.6) {
          const top = p.y - 0.12
          if (pattern === 'cross') {
            timber(b, run, [x0, y0], [x1, top], 0.1, -t * 0.7, -0.006, look)
            timber(b, run, [x0, top], [x1, y0], 0.1, -t * 0.7, -0.012, look)
          } else if (pattern === 'grid') timber(b, run, [(x0 + x1) / 2, y0], [(x0 + x1) / 2, top], 0.11, -t, 0, look)
          else if (pattern === 'chevron')
            for (const s of [-1, 1]) timber(b, run, [(x0 + x1) / 2, top], [s < 0 ? x0 : x1, y0], 0.1, -t * 0.7, -0.008, look)
        }
      }
      continue
    }
    if (run.clip) continue
    const left = run.bays[i] + run.bays[i + 1] < 0
    const mid = (y0 + y1) / 2
    if (pattern === 'post') timber(b, run, [x0, mid], [x1, mid], 0.12, -t, 0.002, look)
    else if (pattern === 'angle') {
      timber(b, run, left ? [x0, y0] : [x1, y0], left ? [x1, y1] : [x0, y1], 0.14, -t * 0.8, 0, look)
    } else if (pattern === 'cross') {
      timber(b, run, [x0, mid], [x1, mid], 0.12, -t, 0.002, look)
      for (const [lo, hi] of [
        [y0, mid - 0.06],
        [mid + 0.06, y1],
      ]) {
        timber(b, run, [x0, lo], [x1, hi], 0.11, -t * 0.7, -0.004, look)
        timber(b, run, [x0, hi], [x1, lo], 0.11, -t * 0.7, -0.01, look)
      }
    } else if (pattern === 'grid') {
      timber(b, run, [(x0 + x1) / 2, y0], [(x0 + x1) / 2, y1], 0.12, -t, 0.002, look)
      for (const k of [1 / 3, 2 / 3]) timber(b, run, [x0, y0 + (y1 - y0) * k], [x1, y0 + (y1 - y0) * k], 0.11, -t, -0.002, look)
    } else if (pattern === 'chevron') {
      const m = (x0 + x1) / 2
      timber(b, run, [m, y0], [m, y1], 0.12, -t, 0.002, look)
      for (const s of [-1, 1])
        for (let k = 0; k < 3; k++) {
          const y = y0 + ((y1 - y0) * k) / 3
          timber(b, run, [s < 0 ? x0 : x1, y], [m + s * 0.06, y + (y1 - y0) / 3], 0.1, -t * 0.7, -0.004, look)
        }
    } else {
      // Curved braces rising to the middle of the post.
      timber(b, run, [x0, mid], [x1, mid], 0.12, -t, 0.002, look)
      const s = left ? 1 : -1
      const [a, d] = [left ? x0 : x1, left ? x1 : x0]
      b.piece('wood', () => {
        const n = b.level === 0 ? 7 : 3
        const width = Math.abs(d - a)
        const at = (k: number, r: number): V2 => [
          a + s * Math.sin(k) * (width - r),
          y0 + (1 - Math.cos(k)) * (mid - 0.06 - y0) + r * Math.cos(k) * 0.9,
        ]
        const outer = Array.from({ length: n + 1 }, (_, q) => at(((q / n) * Math.PI) / 2, 0))
        const inner = Array.from({ length: n + 1 }, (_, q) => at(((q / n) * Math.PI) / 2, 0.14))
        b.extrude([...outer, ...inner.reverse()], t * 0.7, { at: [0, 0, -t * 0.35 - 0.004], ...look })
      })
    }
  }
  if (run.clip) {
    // A post in the middle of the gable and two struts.
    const free = !run.openings.some((p) => Math.abs(p.x) < p.w / 2 + 0.1)
    if (free) timber(b, run, [0, y0], [0, run.height], 0.15, -t, 0.006, look)
    for (const s of [-1, 1]) timber(b, run, [s * half * 0.16, y0], [s * half * 0.62, y0 + run.height * 0.7], 0.12, -t * 0.8, -0.002, look)
  }
})

/** Flat trim at outer corners. Side walls start behind the front ones, so only those draw it. */
function cornerBoards(b: Builder, w: WallParts, wide: number, out: number) {
  const { run } = w
  if (!run.corners || run.clip) return
  for (const s of corners(run))
    b.piece('wood', () =>
      b.box([wide, run.height, wide], {
        at: [s * (run.length / 2 - wide / 2 + out), run.height / 2, -wide / 2 + out],
        surface: w.trim,
        tint: w.trimTint,
        bevel: 0.008,
      }),
    )
}

/** Whether the wall carries on past `x` at height `y`. Panels on both sides get the same answer. */
const joined = (run: Run, x: number, y: number) =>
  Math.abs(Math.abs(x) - run.length / 2) > 0.02 &&
  !run.openings.some((p) => Math.abs(Math.abs(p.x - x) - p.w / 2) < 0.2 && y > p.y - 0.1 && y < p.y + p.h + 0.1)

defineWall('lap', (b, w) => {
  const { run, style } = w
  const t = style.thick
  const tall = 0.17
  for (const cell of cells(run, 2.3, 1.2, { xs: run.bays.length > 3 ? run.bays.filter((_, i) => i % 2 === 0) : [] })) {
    if (!block(run, cell, -t, 0)) continue
    b.piece('wood', () => {
      slab(b, run, cell, -t, -0.012, { surface: 'planks', bevel: 0, even: true, keep: true })
      if (b.level) return void slab(b, run, cell, -0.012, 0.012, { surface: 'wood', tint: w.tint, bevel: 0, axis: 0 })
      const first = Math.floor(cell.y0 / tall + 0.5)
      const last = Math.floor(cell.y1 / tall + 0.5)
      for (let k = first; k < last || (k * tall < cell.y1 - 0.03 && k <= last); k++) {
        const [y0, y1] = [Math.max(cell.y0, k * tall), Math.min(cell.y1, (k + 1) * tall + 0.02)]
        if (y1 - y0 < 0.03) continue
        // Each board leans out over the one below. Joints step back and forth, so panels don't show.
        const [step, mid] = [k % 2 ? 0.14 : -0.14, (k + 0.5) * tall]
        const x0 = cell.x0 + (joined(run, cell.x0, mid) ? step : 0) + 0.0015
        const x1 = cell.x1 + (joined(run, cell.x1, mid) ? step : 0) - 0.0015
        const low = 0.024 + b.rng.range(0, 0.004)
        let p: Poly = boxPoly(1, 1, 1)
        p = {
          faces: p.faces,
          verts: [
            [x0, y0, low],
            [x1, y0, low],
            [x1, y0, -0.012],
            [x0, y0, -0.012],
            [x0, y1, 0.004],
            [x1, y1, 0.004],
            [x1, y1, -0.012],
            [x0, y1, -0.012],
          ],
        }
        if (run.clip) p = tidy(run.clip(p), 0.01)
        if (p.faces.length >= 4) b.poly(p, { axis: 0, surface: style.surface, tint: w.tint, bevel: 0.0035, ends: false })
      }
    })
  }
  cornerBoards(b, w, 0.13, 0.03)
})

defineWall('upright', (b, w) => {
  const { run, style } = w
  const t = style.thick
  const pitch = 0.28
  for (const cell of cells(run, 1.4, 1.6)) {
    if (!block(run, cell, -t, 0)) continue
    b.piece('wood', () => {
      slab(b, run, cell, -t, 0, { surface: style.surface, tint: w.tint, bevel: 0, even: true, keep: true, axis: 1 })
      if (b.level) return
      for (let k = Math.ceil(cell.x0 / pitch); k * pitch < cell.x1 - 0.02; k++) {
        const x = k * pitch
        if (x < cell.x0 + 0.02) continue
        slab(b, run, { ...cell, x0: x - 0.022, x1: x + 0.022 }, -0.004, 0.02, {
          surface: style.surface === 'planks' ? 'wood' : style.surface,
          tint: w.tint,
          bevel: 0.004,
          axis: 1,
          ends: false,
        })
      }
    })
  }
  cornerBoards(b, w, 0.15, 0.03)
})

defineWall('masonry', (b, w) => {
  const { run, style, c } = w
  skin(b, w, 1.35, 1.05)
  for (const p of run.openings) spandrel(b, w, p, 0)
  if (style.bands && run.above) {
    // A ledge between floors.
    const n = Math.max(1, Math.round(run.length / (run.round ? 0.8 : 1.5)))
    for (let i = 0; i < n; i++)
      b.piece('stone', () =>
        b.box([run.length / n - 0.006, 0.16, 0.2], {
          at: [((i + 0.5) / n - 0.5) * run.length, run.height, -0.01],
          surface: 'stone',
          tint: w.trimTint,
          bevel: 0.022,
        }),
      )
  }
  if (!run.corners || run.clip || run.round) return
  // Corner stones, long and short by turns.
  const tall = 0.34
  const n = Math.max(1, Math.round(run.height / tall))
  const h = run.height / n
  const tones = ['#ffffff', '#ece6da', '#ddd8cf', '#f3ead8']
  // They stop short of the frame around an opening.
  const fit = (want: number, openings: Opening[], y: number) => {
    const by = openings.filter((p) => y + h > p.y - 0.08 && y < p.y + p.h + 0.12)
    return Math.max(0.16, Math.min(want, ...by.map((p) => p.x - p.w / 2 - (p.style.frame === 'stone' ? 0.24 : 0.08))))
  }
  for (const s of corners(run)) {
    const here = run.openings.map((p) => ({ ...p, x: run.length / 2 - s * p.x }))
    const turned = run.turned?.[s < 0 ? 0 : 1] ?? []
    for (let i = 0; i < n; i++) {
      const long = (i + run.floor * n) % 2 === 0
      const wx = fit(long ? 0.52 : 0.3, here, i * h)
      const wz = fit(long ? 0.3 : 0.52, turned, i * h)
      const tint = tones[Math.floor(c.rng.float() * tones.length)]
      b.piece('stone', () =>
        b.box([wx, h - 0.012, wz], {
          at: [s * (run.length / 2 + 0.03 - wx / 2), (i + 0.5) * h, 0.03 - wz / 2],
          surface: w.trim === 'wood-dark' ? 'stone' : w.trim,
          tint: w.trimTint === '#ffffff' ? tint : w.trimTint,
          bevel: 0.022,
          loose: 0.004,
        }),
      )
    }
  }
})

/** Corner radius of a soft wall, as a share of its thickness. */
export const SOFT = 0.62

defineWall('smooth', (b, w) => {
  const { run, style } = w
  const t = style.thick
  const r = t * SOFT
  const ends = run.corners && !run.round && !run.clip ? corners(run) : []
  const edge = (s: number) => (s * run.length) / 2 - (ends.includes(s) ? s * r : 0)
  const tall = 1.2
  skin(b, w, 1.4, tall, { from: edge(-1), to: edge(1) })
  for (const p of run.openings) spandrel(b, w, p, 0)
  // Round corners, as if shaped by hand, with as many rows as the panels beside them.
  const rows = Math.max(1, Math.round(run.height / tall))
  for (const s of ends)
    b.piece(materialOf(style.surface), () =>
      b.lathe(
        Array.from({ length: rows + 1 }, (_, i): V2 => [r, (run.height * i) / rows]),
        {
          at: [edge(s), 0, -r],
          surface: style.surface,
          tint: w.tint,
          segments: 16,
          bevel: 0,
          even: true,
        },
      ),
    )
})

defineWall('logs', (b, w) => {
  const { run, style } = w
  const r = style.thick / 2
  const step = r * 1.84
  const count = Math.round(run.height / step)
  const over = run.clip ? 0 : 0.26
  // Side walls sit half a log higher, so the corners interlock.
  const lift = run.corners ? 0 : 0.5
  for (let i = 0; i < count; i++) {
    const y = (i + 0.5 + lift) * (run.height / count)
    if (y - r > run.height + 0.02) continue
    const gaps = run.openings.filter((p) => y > p.y - r * 0.5 && y < p.y + p.h + r * 0.5).sort((a, d) => a.x - d.x)
    let x = -run.length / 2 - over
    for (const p of [...gaps, null]) {
      const end = p ? p.x - p.w / 2 : run.length / 2 + over
      let [x0, x1] = [x, end]
      if (run.clip) {
        // Trim to the roofline.
        const probe = run.clip(boxPoly(end - x, r * 1.2, r, [(x + end) / 2, y + r * 0.3, 0]))
        if (probe.faces.length < 4) {
          if (p) x = p.x + p.w / 2
          continue
        }
        const xs = probe.verts.filter((v) => v[1] > y + r * 0.2).map((v) => v[0])
        x0 = Math.min(...xs)
        x1 = Math.max(...xs)
      }
      if (x1 - x0 > 0.12) {
        const parts = Math.max(1, Math.round((x1 - x0) / 4.5))
        const tone = w.c.rng.pick(['#ffffff', '#efe4d6', '#dccdb9', '#f4ecdf'])
        for (let k = 0; k < parts; k++) {
          const [a, d] = [x0 + ((x1 - x0) * k) / parts, x0 + ((x1 - x0) * (k + 1)) / parts]
          b.piece('wood', () =>
            b.log(
              [
                [a, y, -r],
                [(a + d) / 2, y + 0.006, -r],
                [d, y, -r],
              ],
              (q) => r * (1.03 - q * 0.07),
              { surface: style.surface, tint: tone, bevel: 0.015, rough: 0.07 },
            ),
          )
        }
      }
      if (p) x = p.x + p.w / 2
    }
  }
})

defineWall('screens', (b, w) => {
  const { run, c, trim, trimTint } = w
  const look = { surface: trim, tint: trimTint, bevel: 0.006 }
  const head = Math.min(2.05, run.height - 0.35)
  const depth = 0.13
  const half = run.length / 2
  run.bays.forEach((x, i) => {
    const at = i === 0 ? x + 0.06 : i === run.bays.length - 1 ? x - 0.06 : x
    timber(b, run, [at, 0], [at, run.height], 0.12, -depth, 0.01, look)
  })
  for (const y of [0.05, head + 0.05, run.height - 0.07]) timber(b, run, [-half, y], [half, y], y < 0.1 ? 0.1 : 0.12, -depth, 0.004, look)
  // Plaster above the panels.
  for (const cell of cells({ ...run, openings: [] }, 2, 9, { xs: run.bays }))
    b.piece('plaster', () =>
      slab(b, run, { ...cell, y0: head + 0.1, y1: run.height - 0.12 }, -0.09, -0.035, {
        surface: 'plaster',
        tint: w.tint,
        bevel: 0,
        even: true,
      }),
    )
  for (let i = 0; i + 1 < run.bays.length; i++) {
    const [x0, x1] = [run.bays[i] + 0.06, run.bays[i + 1] - 0.06]
    const door = run.openings.find((p) => p.x > x0 && p.x < x1)
    if (door && c.doors !== 'closed') continue
    const solid = !door && (i + run.floor) % 3 === 2
    const mid = (x0 + x1) / 2
    for (const s of [-1, 1]) screen(b, w, s < 0 ? x0 : mid - 0.02, s < 0 ? mid + 0.02 : x1, 0.1, head, s < 0 ? -0.075 : -0.045, solid)
  }
})

/** One sliding panel: a light lattice over paper, or boards. */
function screen(b: Builder, w: WallParts, x0: number, x1: number, y0: number, y1: number, z: number, solid: boolean) {
  const { trim, trimTint, c, style } = w
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
  const [wide, tall] = [x1 - x0, y1 - y0]
  const kick = solid ? tall * 0.98 : tall * 0.24
  b.piece('cloth', () => {
    const look = { surface: trim, tint: trimTint, bevel: 0.003 }
    for (const s of [-1, 1]) {
      b.box([0.035, tall, 0.028], { at: [cx + s * (wide / 2 - 0.0175), cy, z], ...look })
      b.box([wide, 0.045, 0.028], { at: [cx, cy + s * (tall / 2 - 0.022), z], ...look })
    }
    b.box([wide - 0.05, kick, 0.014], {
      at: [cx, y0 + kick / 2, z],
      surface: 'wood',
      tint: trimTint,
      grain: solid ? 'y' : 'x',
      bevel: 0.002,
    })
    if (solid) {
      for (let k = 1; k < 5; k++) b.box([wide - 0.05, 0.03, 0.02], { at: [cx, y0 + (tall * k) / 5, z + 0.008], ...look })
      return
    }
    b.box([wide, 0.04, 0.03], { at: [cx, y0 + kick, z], ...look })
    b.box([wide - 0.06, tall - kick - 0.05, 0.004], {
      at: [cx, y0 + (kick + tall) / 2, z - 0.007],
      surface: style.surface,
      bevel: 0,
      lamp: c.lamps,
      even: true,
    })
    const [nx, ny] = [3, 6]
    if (b.level) return
    for (let k = 1; k < nx; k++)
      b.box([0.011, tall - kick, 0.012], { at: [x0 + (wide * k) / nx, y0 + (kick + tall) / 2, z + 0.004], ...look, bevel: 0 })
    for (let k = 1; k < ny; k++)
      b.box([wide - 0.05, 0.011, 0.012], { at: [cx, y0 + kick + ((tall - kick) * k) / ny, z + 0.006], ...look, bevel: 0 })
  })
}

defineWall('sheet', (b, w) => {
  const { run, style } = w
  const t = style.thick
  const ribs = style.pattern === 'ribs'
  for (const cell of cells(run, 1.5, 1.5, { xs: run.bays })) {
    if (!block(run, cell, -t, 0)) continue
    b.piece(materialOf(style.surface), () => {
      const gap = 0.006
      slab(b, run, { x0: cell.x0 + gap, x1: cell.x1 - gap, y0: cell.y0 + gap, y1: cell.y1 - gap }, -t, 0, {
        surface: style.surface,
        tint: w.tint,
        bevel: 0.008,
        even: true,
        keep: true,
      })
      if (!ribs || b.level) return
      for (let x = Math.ceil(cell.x0 / 0.15) * 0.15; x < cell.x1 - 0.03; x += 0.15)
        if (x > cell.x0 + 0.03)
          slab(b, run, { ...cell, x0: x - 0.025, x1: x + 0.025 }, -0.004, 0.026, {
            surface: style.surface,
            tint: w.tint,
            bevel: 0.01,
            even: true,
          })
    })
  }
  // Dark core behind the joints.
  if (run.corners && !run.clip)
    for (const s of [-1, 1])
      b.piece(materialOf(w.trim), () =>
        b.box([0.09, run.height, 0.09], {
          at: [s * (run.length / 2 - 0.03), run.height / 2, -0.03],
          surface: w.trim,
          tint: w.trimTint,
          bevel: 0.012,
        }),
      )
})

/** Clip to a convex roofline given left to right, rising from Y = 0 at both ends. */
export function under(line: readonly V2[]): (p: Poly) => Poly {
  const planes = line.slice(1).map((q, i) => {
    const p = line[i]
    const n: V3 = [-(q[1] - p[1]), q[0] - p[0], 0]
    const l = hypot(n[0], n[1])
    return { n: [n[0] / l, n[1] / l, 0] as V3, d: (n[0] * p[0] + n[1] * p[1]) / l }
  })
  return (p) => planes.reduce((q, { n, d }) => (q.faces.length ? cut(q, n, d) : q), p)
}
