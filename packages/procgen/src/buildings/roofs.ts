import type { StructureMaterial } from '@gf/physics'
import type { Builder, PartOptions } from '../geo/builder.ts'
import { boxFaces, boxPoly, cut, type Poly, tidy } from '../geo/poly.ts'
import { mix3, rect, type V2, type V3 } from '../geo/shapes.ts'
import type { BuildContext, RoofStyle } from './define.ts'
import { materialOf } from './walls.ts'

// Each slope is drawn lying flat in its own space: X along the eave, Y up the
// slope from the eave, and Z out of the roof. Z = 0 is the top of the boards.

export interface Slope {
  /** Where the middle of the eave is, which way the slope faces, and how steep it is (radians). */
  at: V3
  yaw: number
  pitch: number
  /** Convex, counterclockwise. */
  outline: V2[]
  /** Boards along the left and right edges. */
  rake?: boolean
  /** Its lower edge hangs free. */
  eave?: boolean
}

export interface RoofShape {
  slopes: Slope[]
  /** Walls that continue above the eaves on each side (front, right, back, left): the roofline from left to right. */
  gables: (V2[] | null)[]
  /** Lines to cover with a cap, and how fast the roof falls away on both sides. */
  ridges: { from: V3; to: V3; fall: number; hip?: boolean }[]
  /** Small walls high in a hipped roof. */
  inner: { at: V3; yaw: number; line: V2[] }[]
  /** Height of the ridge. */
  top: number
  /** Reshapes the roof: sagging slopes and lifted corners. */
  bend?: (p: V3) => V3
}

const DECK = 0.03
const deg = Math.PI / 180

/**
 * Work out a roof over a rectangle centered on the origin, `w` across the front
 * and `d` deep, with walls that end at height `y`. A shed slopes down toward the
 * side `low`: 0 front, 1 right, 2 back, 3 left.
 */
export function planRoof(r: RoofStyle, w: number, d: number, y: number, pitch: number, low = 2): RoofShape {
  const out: RoofShape = { slopes: [], gables: [null, null, null, null], ridges: [], inner: [], top: y }
  const [e, g] = [r.eave ?? 0.4, r.rake ?? 0.3]
  const a = pitch * deg
  const [cos, tan] = [Math.cos(a), Math.tan(a)]
  // Work with the ridge along X, then turn everything if it runs front to back.
  const deep = r.ridge === 'deep' || ((r.ridge ?? 'long') === 'long' && d > w)
  const [W, D] = deep ? [d, w] : [w, d]
  const spin = deep ? Math.PI / 2 : 0
  const turned = (p: V3): V3 => (deep ? [p[2], p[1], -p[0]] : p)
  const slope = (s: Slope) => out.slopes.push({ ...s, at: turned(s.at), yaw: s.yaw + spin })
  // Sides 0..3 are front, right, back, left. With a turned ridge, "right" becomes the front.
  const side = (i: number) => (deep ? [3, 0, 1, 2][i] : i)
  const lift = DECK / cos
  const half = D / 2

  if (r.kind === 'gable' || r.kind === 'gambrel') {
    const X = W / 2 + g
    let line: V2[]
    if (r.kind === 'gable') {
      const S = (half + e) / cos
      for (const s of [-1, 1])
        slope({
          at: [0, y - e * tan + lift, s * (half + e)],
          yaw: s < 0 ? Math.PI : 0,
          pitch: a,
          outline: [
            [-X, 0],
            [X, 0],
            [X, S],
            [-X, S],
          ],
          rake: true,
          eave: true,
        })
      out.top = y + half * tan
      line = [
        [-half, 0],
        [0, half * tan],
        [half, 0],
      ]
      out.ridges.push({ from: turned([-X, out.top + lift, 0]), to: turned([X, out.top + lift, 0]), fall: tan })
    } else {
      // Two pitches: steep below, shallow above.
      const [low, high] = [Math.min(68, pitch + 14) * deg, Math.max(18, pitch - 26) * deg]
      const k = half * 0.52
      const y1 = (half - k) * Math.tan(low)
      const y2 = y1 + k * Math.tan(high)
      for (const s of [-1, 1]) {
        const yaw = s < 0 ? Math.PI : 0
        const S1 = (half + e - k) / Math.cos(low)
        const S2 = (k + 0.1) / Math.cos(high)
        slope({
          at: [0, y - e * Math.tan(low) + DECK / Math.cos(low), s * (half + e)],
          yaw,
          pitch: low,
          outline: [
            [-X, 0],
            [X, 0],
            [X, S1],
            [-X, S1],
          ],
          rake: true,
          eave: true,
        })
        slope({
          at: [0, y + y1 - 0.1 * Math.tan(high) + DECK / Math.cos(high) + 0.03, s * (k + 0.1)],
          yaw,
          pitch: high,
          outline: [
            [-X, 0],
            [X, 0],
            [X, S2],
            [-X, S2],
          ],
          rake: true,
        })
      }
      out.top = y + y2
      line = [
        [-half, 0],
        [-k, y1],
        [0, y2],
        [k, y1],
        [half, 0],
      ]
      out.ridges.push({ from: turned([-X, out.top + 0.06, 0]), to: turned([X, out.top + 0.06, 0]), fall: Math.tan(high) })
    }
    out.gables[side(1)] = line
    out.gables[side(3)] = line
  } else if (r.kind === 'shed') {
    const [long, across] = low % 2 ? [d, w] : [w, d]
    const yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][low]
    const S = (across + e * 2) / cos
    const [X, reach] = [long / 2 + g, across / 2 + e]
    out.slopes.push({
      at: [Math.sin(yaw) * reach, y - e * tan + lift, Math.cos(yaw) * reach],
      yaw,
      pitch: a,
      outline: [
        [-X, 0],
        [X, 0],
        [X, S],
        [-X, S],
      ],
      rake: true,
      eave: true,
    })
    const high = across * tan
    out.top = y + high
    out.gables[(low + 2) % 4] = [
      [-long / 2, 0],
      [-long / 2, high],
      [long / 2, high],
      [long / 2, 0],
    ]
    // Seen from outside, the high side is on the right of one end wall and on the left of the other.
    out.gables[(low + 1) % 4] = [
      [-across / 2, 0],
      [across / 2, high],
      [across / 2, 0],
    ]
    out.gables[(low + 3) % 4] = [
      [-across / 2, 0],
      [-across / 2, high],
      [across / 2, 0],
    ]
  } else if (r.kind === 'hip' || r.kind === 'hipgable') {
    const [X, Z] = [W / 2 + e, half + e]
    const ridge = Math.max(0, W / 2 - half)
    const S = Z / cos
    const base = y - e * tan + lift
    out.top = y + half * tan
    // How far in the small gables sit.
    const i = r.kind === 'hipgable' ? Z * 0.46 : 0
    for (const s of [-1, 1]) {
      const yaw = s < 0 ? Math.PI : 0
      const at: V3 = [0, base, s * Z]
      if (i) {
        const [x1, y1] = [X - i, i / cos]
        slope({
          at,
          yaw,
          pitch: a,
          outline: [
            [-X, 0],
            [X, 0],
            [x1, y1],
            [-x1, y1],
          ],
          eave: true,
        })
        slope({
          at,
          yaw,
          pitch: a,
          outline: [
            [-x1 - 0.22, y1],
            [x1 + 0.22, y1],
            [x1 + 0.22, S],
            [-x1 - 0.22, S],
          ],
          rake: true,
        })
      } else
        slope({
          at,
          yaw,
          pitch: a,
          outline:
            ridge > 0.02
              ? [
                  [-X, 0],
                  [X, 0],
                  [ridge, S],
                  [-ridge, S],
                ]
              : [
                  [-X, 0],
                  [X, 0],
                  [0, S],
                ],
          eave: true,
        })
      const end: V3 = [s * X, base, 0]
      const turn = (s * Math.PI) / 2
      if (i) {
        slope({
          at: end,
          yaw: turn,
          pitch: a,
          outline: [
            [-Z, 0],
            [Z, 0],
            [Z - i, i / cos],
            [-Z + i, i / cos],
          ],
          eave: true,
        })
        out.inner.push({
          at: turned([s * (X - i + 0.1), base + i * tan - 0.22, 0]),
          yaw: turn + spin,
          line: [
            [-Z + i - 0.12, 0],
            [0, (Z - i) * tan + 0.17],
            [Z - i + 0.12, 0],
          ],
        })
      } else
        slope({
          at: end,
          yaw: turn,
          pitch: a,
          outline: [
            [-Z, 0],
            [Z, 0],
            [0, S],
          ],
          eave: true,
        })
      for (const q of [-1, 1]) {
        const corner: V3 = [s * X, base, q * Z]
        const peak: V3 = i ? [s * (X - i), base + i * tan, q * (Z - i)] : [s * ridge, base + Z * tan, 0]
        out.ridges.push({ from: turned(corner), to: turned(peak), fall: tan * 0.62, hip: true })
      }
    }
    const l = i ? X - i + 0.22 : ridge
    if (l > 0.05) out.ridges.push({ from: turned([-l, base + Z * tan, 0]), to: turned([l, base + Z * tan, 0]), fall: tan })
  } else if (r.kind === 'cone') {
    const n = 14
    const R = w / 2 + e
    const apothem = R * Math.cos(Math.PI / n)
    const S = apothem / cos
    const side2 = R * Math.sin(Math.PI / n)
    // The middle of each facet is closer in than its corners, so lift it clear of a round wall.
    const clear = lift + (w / 2) * (1 - Math.cos(Math.PI / n)) * tan
    for (let k = 0; k < n; k++) {
      const yaw = ((k + 0.5) / n) * Math.PI * 2
      out.slopes.push({
        at: [Math.sin(yaw) * apothem, y - e * tan + clear, Math.cos(yaw) * apothem],
        yaw,
        pitch: a,
        outline: [
          [-side2, 0],
          [side2, 0],
          [0, S],
        ],
        eave: true,
      })
    }
    out.top = y - e * tan + clear + apothem * tan
  } else {
    const h = r.parapet ?? (r.kind === 'battlement' ? 0.62 : 0.45)
    out.top = y + h
    for (const [k, l] of [w, d, w, d].entries())
      out.gables[k] = [
        [-l / 2, 0],
        [-l / 2, h],
        [l / 2, h],
        [l / 2, 0],
      ]
  }

  const [curve, up] = [r.curve ?? 0, r.lift ?? 0]
  if (curve || up) {
    const rise = Math.max(0.1, out.top - y)
    const [hw, hd] = [w / 2 + e, d / 2 + e]
    // Slopes sink between the walls and the ridge, and the eaves kick up. At the walls nothing moves.
    out.bend = ([px, py, pz]) => {
      const t = Math.min(1, Math.max(-0.5, (py - y) / rise))
      const corner = (Math.min(1, Math.abs(px) / hw) * Math.min(1, Math.abs(pz) / hd)) ** 3
      return [px, py - curve * Math.sin(t * Math.PI) + up * corner * (1 - Math.max(0, t)) ** 2, pz]
    }
  }
  return out
}

// --- coverings ---

interface Cover {
  /** Distance between rows of tiles or shingles, which must match the texture. */
  course: number
  surface: string
  draw: 'shingles' | 'tiles' | 'thatch' | 'boards' | 'bark' | 'turf' | 'metal'
  thick: number
  material?: StructureMaterial
}
const covers: Record<string, Cover> = {
  shingles: { course: 0.25, surface: 'shingles', draw: 'shingles', thick: 0.034 },
  slate: { course: 2 / 9, surface: 'slate', draw: 'shingles', thick: 0.02 },
  tiles: { course: 2 / 7, surface: 'clay-tile', draw: 'tiles', thick: 0.05 },
  thatch: { course: 0.5, surface: 'thatch', draw: 'thatch', thick: 0.3 },
  boards: { course: 1, surface: 'planks', draw: 'boards', thick: 0.03 },
  bark: { course: 1, surface: 'bark-sheet', draw: 'bark', thick: 0.02 },
  turf: { course: 1, surface: 'moss', draw: 'turf', thick: 0.22, material: 'earth' },
  metal: { course: 1, surface: 'plate', draw: 'metal', thick: 0.014 },
  slab: { course: 1, surface: 'concrete', draw: 'metal', thick: 0.05 },
}
export const roofCovers = Object.keys(covers)
/** Add a roof covering, such as `{ course: 0.3, surface: 'my-tiles', draw: 'tiles', thick: 0.05 }`. */
export const defineRoofCover = (name: string, cover: Cover) => void (covers[name] = cover)

const inside = (p: Poly, outline: V2[]): Poly => {
  let q = p
  for (let i = 0; i < outline.length && q.faces.length; i++) {
    const [a, d] = [outline[i], outline[(i + 1) % outline.length]]
    const n: V3 = [d[1] - a[1], a[0] - d[0], 0]
    const l = Math.hypot(n[0], n[1])
    if (l > 1e-6) q = cut(q, n, (n[0] * a[0] + n[1] * a[1]) / l)
  }
  return q === p ? p : tidy(q, 0.008)
}

/** The stretch of X that an outline covers at height `y`. */
function spanAt(outline: V2[], y: number): V2 | null {
  let [lo, hi] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]
  for (let i = 0; i < outline.length; i++) {
    const [a, d] = [outline[i], outline[(i + 1) % outline.length]]
    if ((a[1] - y) * (d[1] - y) > 0) continue
    const x = Math.abs(d[1] - a[1]) < 1e-9 ? [a[0], d[0]] : [a[0] + ((y - a[1]) / (d[1] - a[1])) * (d[0] - a[0])]
    lo = Math.min(lo, ...x)
    hi = Math.max(hi, ...x)
  }
  return hi > lo ? [lo, hi] : null
}

/** A plank-like solid that is thicker at its lower end. */
const wedge = (x0: number, x1: number, y0: number, y1: number, z: number, low: number, high: number): Poly => ({
  faces: boxFaces,
  verts: [
    [x0, y0, low],
    [x1, y0, low],
    [x1, y0, z],
    [x0, y0, z],
    [x0, y1, high],
    [x1, y1, high],
    [x1, y1, z],
    [x0, y1, z],
  ],
})

/** Draw one slope: boards, covering, rafters, and trim. */
export function drawSlope(
  b: Builder,
  c: BuildContext,
  r: RoofStyle,
  s: Slope,
  o: { rafters: boolean; panel?: number } = { rafters: true },
) {
  const cover = covers[r.cover]
  if (!cover) throw new Error(`No roof covering "${r.cover}". Add it with defineRoofCover, or use one of: ${roofCovers.join(', ')}`)
  const tint = c.pick('roof', r.tint, '#ffffff')
  const trim: PartOptions = { surface: r.trim ?? 'wood', tint: c.pick('trim', r.trimTint, '#ffffff'), bevel: 0.008 }
  // Flat boards bridge the hollow of a curved roof, so they sit a little deeper.
  const sunk = r.curve ? -0.028 : 0
  const ys = s.outline.map((p) => p[1])
  const xs = s.outline.map((p) => p[0])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  b.group({ at: s.at, turn: [-(Math.PI / 2 - s.pitch), s.yaw, 0] }, () => {
    // Pieces of a few courses each, shifted by half from row to row.
    const course = cover.course
    const rows = Math.max(1, Math.round((y1 - y0) / Math.max(course, course >= 0.5 ? 1.25 : course * 5)))
    const lines = Array.from({ length: rows + 1 }, (_, i) =>
      i === 0
        ? y0
        : i === rows
          ? y1
          : course < 0.5
            ? Math.round((y0 + ((y1 - y0) * i) / rows) / course) * course
            : y0 + ((y1 - y0) * i) / rows,
    )
    const wide = o.panel ?? 1.55
    const columns = Math.max(1, Math.round((x1 - x0) / wide))
    for (let i = 0; i < rows; i++) {
      const shift = i % 2 && columns > 1 && cover.draw !== 'thatch' ? 0.5 : 0
      for (let k = -1; k < columns + 1; k++) {
        const [a, d] = [Math.max(x0, x0 + ((k + shift) * (x1 - x0)) / columns), Math.min(x1, x0 + ((k + 1 + shift) * (x1 - x0)) / columns)]
        if (d - a < 0.05) continue
        const deck = inside(
          boxPoly(d - a, lines[i + 1] - lines[i], DECK, [(a + d) / 2, (lines[i] + lines[i + 1]) / 2, sunk - DECK / 2]),
          s.outline,
        )
        if (deck.faces.length < 4) continue
        b.piece(cover.material ?? materialOf(cover.surface), () => {
          if (cover.draw !== 'thatch' && cover.draw !== 'turf') b.poly(deck, { surface: 'planks', bevel: 0, axis: 1, even: true })
          panel(b, cover, s, { x0: a, x1: d, y0: lines[i], y1: lines[i + 1] }, tint, i === rows - 1)
        })
      }
    }

    // Long timbers get joints so they can follow a curved roof.
    const along = (x: number, from: number, to: number, z: number) => {
      const n = r.curve || r.lift ? Math.max(1, Math.round((to - from) / (b.level ? 2 : 0.8))) : 1
      return Array.from({ length: n + 1 }, (_, i): V3 => [x, from + ((to - from) * i) / n, z])
    }
    if (o.rafters) {
      const n = Math.max(1, Math.round((x1 - x0) / 0.95))
      const square = s.outline.length === 4 && Math.abs(s.outline[0][0] - s.outline[3][0]) < 0.01
      for (let i = 0; i <= n; i++) {
        const x = x0 + 0.12 + ((x1 - x0 - 0.24) * i) / n
        const reach = tallest(s.outline, x) - (square ? 0 : 0.2)
        if (reach - y0 < 0.4) continue
        b.piece('wood', () =>
          b.sweep(along(x, y0 + 0.02, reach, sunk - DECK - 0.066), rect(0.085, 0.13), { up: [0, 0, 1], ...trim, bevel: 0.01 }),
        )
      }
    }
    if (s.rake && cover.draw !== 'thatch' && cover.draw !== 'turf')
      for (const q of [-1, 1])
        b.piece('wood', () =>
          b.sweep(along((q < 0 ? x0 : x1) + q * 0.012, y0 - 0.01, y1 + 0.02, cover.thick - 0.085), rect(0.042, 0.2), {
            up: [0, 0, 1],
            ...trim,
          }),
        )
    if (s.eave && ['tiles', 'metal'].includes(cover.draw)) {
      const n = r.lift ? (b.level ? 6 : 14) : 1
      const [lo, hi] = [x0 + 0.02, x1 - 0.02]
      b.piece('wood', () =>
        b.sweep(
          Array.from({ length: n + 1 }, (_, i): V3 => [lo + ((hi - lo) * i) / n, y0 + 0.03, sunk - 0.075]),
          rect(0.13, 0.04),
          { up: [0, 1, 0], ...trim },
        ),
      )
    }
  })
}

const tallest = (outline: V2[], x: number) => {
  let hi = Number.NEGATIVE_INFINITY
  for (let i = 0; i < outline.length; i++) {
    const [a, d] = [outline[i], outline[(i + 1) % outline.length]]
    if ((a[0] - x) * (d[0] - x) > 0 || Math.abs(d[0] - a[0]) < 1e-9) continue
    hi = Math.max(hi, a[1] + ((x - a[0]) / (d[0] - a[0])) * (d[1] - a[1]))
  }
  return hi
}

interface Panel {
  x0: number
  x1: number
  y0: number
  y1: number
}

function panel(b: Builder, cover: Cover, s: Slope, p: Panel, tint: string, last: boolean) {
  const look: PartOptions = { surface: cover.surface, tint, bevel: 0, keep: b.level > 0 }
  const { thick, course } = cover
  const put = (q: Poly, o: PartOptions = {}, axis = 1) => {
    const r = inside(q, s.outline)
    if (r.faces.length >= 4) b.poly(r, { ...look, axis, ...o })
  }
  const flat = (low: number, high: number, o: PartOptions = {}) =>
    put(boxPoly(p.x1 - p.x0, p.y1 - p.y0, high - low, [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, (low + high) / 2]), o)
  if (b.level && cover.draw !== 'thatch' && cover.draw !== 'turf') return flat(0, thick, { even: true })

  const edges = [Math.min(...s.outline.map((v) => v[0])), Math.max(...s.outline.map((v) => v[0]))]
  if (cover.draw === 'shingles') {
    for (let k = Math.round(p.y0 / course); k * course < p.y1 - 0.02; k++) {
      const y = k * course
      // Joints step back and forth from row to row, so panels don't show.
      const step = k % 2 ? 0.12 : -0.12
      let x = p.x0 + (p.x0 > edges[0] + 0.01 ? step : 0)
      const end = p.x1 + (p.x1 < edges[1] - 0.01 ? step : 0)
      while (x < end - 0.01) {
        const w = end - x < 0.5 ? end - x : b.rng.range(0.26, 0.5)
        const slip = b.rng.range(-0.022, 0.014)
        const lift = b.rng.range(0, thick * 0.35)
        const high = Math.min(p.y1 + (last ? 0 : 0.05), y + course + 0.05)
        put(wedge(x + 0.002, x + w - 0.002, y + slip, high, -0.004, thick + lift, thick * 0.22))
        x += w
      }
    }
  } else if (cover.draw === 'tiles') {
    // Curved tiles, one texture column each.
    const wide = 0.2
    for (let k = Math.round(p.y0 / course); k * course < p.y1 - 0.02; k++) {
      const y = k * course
      const span = spanAt(s.outline, Math.min(y + course * 0.4, p.y1 - 0.01))
      if (!span) continue
      const [a, d] = [Math.max(p.x0, span[0]), Math.min(p.x1, span[1])]
      if (d - a < 0.05) continue
      // Neighbors round a shared edge the same way, so only the edges of the slope need trimming.
      const from = Math.round(a / wide)
      const to = Math.max(from + 1, Math.round(d / wide))
      const n = 5
      const xs: number[] = []
      for (let t = from; t < to; t++) for (let q = 0; q < n; q++) xs.push((t + q / n) * wide)
      xs.push(to * wide)
      const wave = (x: number) => {
        const u = (((x / wide) % 1) + 1) % 1
        return Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(u - 0.5) * 2.05) ** 2))
      }
      const up = Math.min(y + course + 0.04, last ? p.y1 : 1e9)
      const row = (yy: number, lift: number, k2: number) =>
        xs.map((x): V3 => [Math.min(span[1] + 0.02, Math.max(span[0] - 0.02, x)), yy, lift + wave(x) * thick * k2])
      b.grid([row(y, -0.004, 0.02), row(y - 0.004, 0.034, 1), row(up, 0.008, 0.92)], { ...look, crease: 55, wearV: [0, 1, 0] })
    }
  } else if (cover.draw === 'boards') {
    flat(0, thick, { even: true })
    for (let x = Math.ceil(p.x0 / 0.44) * 0.44; x < p.x1 - 0.03; x += 0.44)
      if (x > p.x0 + 0.03) put(boxPoly(0.07, p.y1 - p.y0, 0.024, [x, (p.y0 + p.y1) / 2, thick + 0.01]), { surface: 'wood', bevel: 0.004 })
  } else if (cover.draw === 'bark') {
    // Sheets lap like shingles, held down by poles.
    let x = p.x0
    while (x < p.x1 - 0.01) {
      const w = p.x1 - x < 1 ? p.x1 - x : b.rng.range(0.65, 0.95)
      put(wedge(x - 0.03, x + w + 0.03, p.y0 - 0.05, p.y1 + (last ? 0 : 0.1), 0, thick + b.rng.range(0.025, 0.05), thick))
      x += w
    }
    for (const t of [0.22, 0.78]) {
      const y = p.y0 + (p.y1 - p.y0) * t
      const span = spanAt(s.outline, y)
      if (span)
        b.log(
          [
            [Math.max(p.x0, span[0]), y, thick + 0.05],
            [Math.min(p.x1, span[1]), y, thick + 0.05],
          ],
          0.026,
          { surface: 'bark-dead' },
        )
    }
  } else if (cover.draw === 'metal') {
    flat(0, thick, { even: true })
    if (cover.surface === 'plate')
      for (let x = Math.ceil(p.x0 / 0.42) * 0.42; x < p.x1 - 0.02; x += 0.42)
        if (x > p.x0 + 0.02) put(boxPoly(0.028, p.y1 - p.y0, 0.045, [x, (p.y0 + p.y1) / 2, thick + 0.02]), { bevel: 0.004 })
  } else {
    // One thick coat with a rounded lower edge and soft verges.
    const soft = cover.draw === 'thatch'
    const under = soft ? -0.1 : -DECK
    let q = boxPoly(p.x1 - p.x0, p.y1 - p.y0, thick - under, [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, (thick + under) / 2])
    if (s.eave && p.y0 < Math.min(...s.outline.map((v) => v[1])) + 0.01) {
      const y = p.y0
      q = cut(q, [0, -1, 0.7], (-y + 0.7 * (thick - 0.13)) / Math.hypot(1, 0.7))
      q = cut(q, [0, -0.45, 1], (-0.45 * y + thick - 0.035) / Math.hypot(1, 0.45))
      if (soft) q = cut(q, [0, -1, -0.8], (-y - 0.8 * (under + 0.08)) / Math.hypot(1, 0.8))
    }
    if (s.rake)
      for (const side of [-1, 1]) {
        const edge = side < 0 ? Math.min(...s.outline.map((v) => v[0])) : Math.max(...s.outline.map((v) => v[0]))
        if (Math.abs((side < 0 ? p.x0 : p.x1) - edge) > 0.02) continue
        q = cut(q, [side, 0, 0.8], (side * edge + 0.8 * (thick - 0.12)) / Math.hypot(1, 0.8))
        q = cut(q, [side * 0.4, 0, 1], (side * 0.4 * edge + thick - 0.03) / Math.hypot(1, 0.4))
      }
    put(q, { even: true })
  }
}

/** Cover a ridge or hip with caps to suit the roof. */
export function capRidge(b: Builder, c: BuildContext, r: RoofStyle, line: RoofShape['ridges'][number]) {
  const cover = covers[r.cover]
  const tint = c.pick('roof', r.tint, '#ffffff')
  const { from, to, fall, hip } = line
  const l = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2])
  if (l < 0.15) return
  const n = Math.max(1, Math.round(l / 1.3))
  for (let i = 0; i < n; i++) {
    const [a, d] = [mix3(from, to, i / n), mix3(from, to, (i + 1) / n)]
    const up = (p: V3, y: number): V3 => [p[0], p[1] + y, p[2]]
    if (cover.draw === 'turf' || (cover.draw === 'thatch' && hip)) {
      // A fat roll that fills the seam between two slopes.
      b.piece(cover.material ?? 'thatch', () => {
        const y = cover.thick / Math.cos(Math.atan(fall))
        const [w, v] = [0.3, 0.24]
        b.sweep(
          [up(a, 0), up(d, 0)],
          [
            [-w, y - w * fall - 0.04],
            [0, -0.08],
            [w, y - w * fall - 0.04],
            [v, y - v * fall + 0.07],
            [v * 0.5, y - v * 0.3 * fall + 0.08],
            [0, y + 0.07],
            [-v * 0.5, y - v * 0.3 * fall + 0.08],
            [-v, y - v * fall + 0.07],
          ],
          { up: [0, 1, 0], surface: cover.surface, tint, bevel: 0, crease: 60, even: true },
        )
      })
    } else if (cover.draw === 'thatch') {
      // A thick saddle with scalloped edges, pinned by crossed sticks.
      b.piece('thatch', () => {
        const w = 0.62
        const y = cover.thick / Math.cos(Math.atan(fall)) - 0.05
        const at = (x: number, z: number): V2 => [x, y - Math.abs(x) * fall + z]
        b.sweep(
          [up(a, 0), up(d, 0)],
          [at(-w, -0.02), at(0, -0.05), at(w, -0.02), at(w, 0.08), at(w * 0.5, 0.14), at(0, 0.11), at(-w * 0.5, 0.14), at(-w, 0.08)],
          {
            up: [0, 1, 0],
            surface: 'thatch',
            tint,
            bevel: 0,
            crease: 60,
            even: true,
          },
        )
        if (b.level) return
        const along = (t: number, x: number): V3 => {
          const p = mix3(a, d, t)
          const flat = Math.hypot(d[0] - a[0], d[2] - a[2]) || 1
          const [nx, nz] = [-(d[2] - a[2]) / flat, (d[0] - a[0]) / flat]
          return [p[0] + nx * x, p[1] + y - Math.abs(x) * fall + 0.15, p[2] + nz * x]
        }
        const m = Math.round(l / n / 0.42)
        for (const s of [-1, 1])
          for (let k = 0; k < m; k++) {
            b.tube([along(k / m, s * 0.2), along((k + 1) / m, s * 0.5)], 0.012, { surface: 'bark-dead', sides: 5 })
            b.tube([along(k / m, s * 0.5), along((k + 1) / m, s * 0.2)], 0.012, { surface: 'bark-dead', sides: 5 })
          }
      })
    } else if (cover.draw === 'tiles') {
      b.piece('tile', () => {
        const m = Math.max(1, Math.round(l / n / 0.36))
        for (let k = 0; k < m; k++) {
          const [p, q] = [mix3(a, d, k / m), mix3(a, d, (k + 1.06) / m)]
          const arc = Array.from({ length: 8 }, (_, j): V2 => {
            const t = Math.PI * (1.08 - (j / 7) * 1.16)
            return [Math.cos(t) * 0.125, Math.sin(t) * 0.1 - 0.0]
          })
          b.sweep([up(p, 0.045), up(q, 0.045)], [...arc].reverse(), {
            up: [0, 1, 0],
            surface: 'clay-tile',
            tint,
            bevel: 0.006,
            crease: 50,
            size: (t) => 1.1 - t * 0.12,
          })
        }
      })
    } else {
      const surface =
        cover.draw === 'shingles' && cover.surface !== 'slate'
          ? 'wood'
          : cover.surface === 'slate'
            ? 'plate'
            : cover.surface === 'planks'
              ? 'wood'
              : cover.surface
      const w = 0.17
      const z = (cover.thick * 1.35) / Math.cos(Math.atan(fall)) + 0.016
      b.piece(materialOf(surface), () => {
        const th = 0.03
        b.sweep(
          [up(a, z), up(d, z)],
          [
            [-w, -w * fall],
            [0, 0],
            [w, -w * fall],
            [w, -w * fall + th],
            [0, th * 1.2],
            [-w, -w * fall + th],
          ],
          { up: [0, 1, 0], surface, tint: surface === 'wood' ? tint : '#ffffff', bevel: 0.006, crease: 20 },
        )
      })
    }
  }
}
