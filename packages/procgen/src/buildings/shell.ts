import { hypot } from '@gf/core'
import type { Builder, PartOptions } from '../geo/builder.ts'
import { boxPoly } from '../geo/poly.ts'
import type { V2, V3 } from '../geo/shapes.ts'
import type { BaysStyle, BuildContext, BuildingStyle, OpeningStyle, RoofStyle, WallStyle, WingStyle } from './define.ts'
import { furnish, hearth } from './inside.ts'
import { opening, railing, stair, steps } from './openings.ts'
import { capRidge, drawSlope, planRoof, type RoofShape } from './roofs.ts'
import { cells, materialOf, type Opening, painted, type Run, SOFT, under, wall } from './walls.ts'

/** One box of a building: its floors, walls, and roof. */
interface Block {
  /** Middle of the footprint. */
  x: number
  z: number
  w: number
  d: number
  floors: number[]
  /** Height of the ground floor. */
  y: number
  walls: readonly WallStyle[]
  gable?: WallStyle
  bays: BaysStyle
  roof: RoofStyle
  pitch: number
  jetty: number
  round: boolean
  /** Stretches of each side that touch another block: [from, to, height]. */
  covered: [number, number, number][][]
  /** Sides with no wall up to this height, because another block stands there. */
  open: number[]
  /** The side a shed roof slopes down to. */
  low?: number
  /** Where a chimney blocks windows: a side, and the stretch along it. */
  stack?: { side: number; from: number; to: number }
  chimney?: { x: number; z: number; turn: number; inside: boolean; face: number }
  porch?: boolean
  key: string
}

const deg = Math.PI / 180
const list = <T>(v: T | readonly T[]): readonly T[] => (Array.isArray(v) ? (v as readonly T[]) : [v as T])

/** How many bays fit. A pattern with a middle keeps it, so odd patterns get an odd number. */
function countBays(length: number, width: number, pattern: string): number {
  const n = Math.max(1, Math.round(length / width))
  if (pattern.length < 2 || n % 2 === pattern.length % 2) return n
  return length / width > n || n === 1 ? n + 1 : n - 1
}

/** Fit a pattern such as `wdw` to `n` bays: the middle stays in the middle and the ends repeat. */
export function fitBays(pattern: string, n: number): string {
  const m = pattern.length
  if (m === 0) return '.'.repeat(n)
  // A single letter means one opening in the middle.
  if (m === 1) return Array.from({ length: n }, (_, i) => (i === Math.floor((n - 1) / 2) ? pattern : '.')).join('')
  return Array.from({ length: n }, (_, i) => {
    const from = i - (n - 1) / 2
    const k = (m - 1) / 2 + (m > n && n > 1 ? from * ((m - 1) / (n - 1)) : from)
    return pattern[Math.min(m - 1, Math.max(0, Math.round(k)))]
  }).join('')
}

const YAW = [Math.PI, Math.PI / 2, 0, -Math.PI / 2]

/** Draw a building from its style. */
export function shell(b: Builder, c: BuildContext, style: BuildingStyle) {
  const units = style.row ? c.rng.int(style.row[0], style.row[1]) : 1
  if (units === 1) return unit(b, c, style, 0)
  // Neighbors share side walls, so only the ends show theirs.
  const w = c.options.width ? c.options.width / units : c.rng.range(...style.width)
  for (let i = 0; i < units; i++) {
    const own: BuildContext = {
      ...c,
      pick: (key, choice, fallback) => c.pick(`${key}:${i}`, choice, fallback),
      options: { ...c.options, width: w },
    }
    b.group({ at: [(i - (units - 1) / 2) * w, 0, 0] }, () => unit(b, own, style, i, units))
  }
}

function unit(b: Builder, c: BuildContext, style: BuildingStyle, index: number, units = 1) {
  const { rng, options } = c
  const w = options.width ?? rng.range(...style.width)
  const d = options.depth ?? rng.range(...style.depth)
  const count = options.floors ?? rng.int(...(style.floors ?? ([1, 1] as const)))
  const storeys = list(style.storey ?? 2.6)
  const floors = Array.from({ length: count }, (_, i) => storeys[Math.min(i, storeys.length - 1)])
  const base = style.base ?? { height: 0.15, surface: 'fieldstone' }
  const pitch = rng.range(...(style.roof.pitch ?? ([42, 48] as const)))
  const main: Block = {
    x: 0,
    z: 0,
    w,
    d,
    floors,
    y: base.height,
    walls: list(style.walls),
    gable: style.gable,
    bays: style.bays,
    roof: style.roof,
    pitch,
    jetty: style.jetty ?? 0,
    round: style.round ?? false,
    covered: [[], units > 1 && index < units - 1 ? [[-99, 99, 99]] : [], [], units > 1 && index > 0 ? [[-99, 99, 99]] : []],
    open: [0, 0, 0, 0],
    key: 'main',
  }
  const blocks = [main]
  for (const [i, wing] of (style.wings ?? []).entries()) {
    const made = addWing(c, style, main, wing, i)
    if (made) blocks.push(made)
  }
  if (style.chimney) placeChimney(c, style, main)
  main.porch = Boolean(style.porch) && rng.float() < (style.porch?.chance ?? 1)
  // Slightly crooked walls, the same way everywhere, so nothing pulls apart.
  const k = style.wobble ?? 0.02
  const phase = rng.range(0, 9)
  const crooked = ([x, y, z]: V3): V3 => [
    x + k * Math.sin(y * 0.9 + z * 0.5 + phase) * Math.min(1, y),
    y + k * 0.7 * Math.sin(x * 0.7 + z * 0.55 + phase * 2) * Math.min(1, y * 0.5),
    z + k * Math.sin(y * 0.8 + x * 0.6 + phase * 3) * Math.min(1, y),
  ]
  const draw = () => {
    for (const q of blocks) block(b, c, style, q)
    if (style.turrets) turrets(b, c, style, main)
    if (style.buttresses) buttresses(b, style, main)
  }
  if (k) b.bend(crooked, draw)
  else draw()
}

function addWing(c: BuildContext, style: BuildingStyle, main: Block, wing: WingStyle, i: number): Block | null {
  const { rng } = c
  const roll = rng.float()
  const [wide, deep] = [rng.range(...wing.size[0]), rng.range(...wing.size[1])]
  const slide = rng.range(...(wing.shift ?? ([-1, 1] as const)))
  if (roll > (wing.chance ?? 1)) return null
  const side = { front: 0, right: 1, back: 2, left: 3 }[wing.side]
  const along = side % 2 ? main.d : main.w
  const width = Math.min(wide, along)
  const shift = (slide * (along - width)) / 2
  const across = (side % 2 ? main.w : main.d) / 2 + deep / 2 - 0.02
  const yaw = YAW[side]
  // The middle of the wing, from the middle of the wall it grows from.
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)]
  const x = main.x + sin * across + cos * shift
  const z = main.z + cos * across - sin * shift
  const [w, d] = side % 2 ? [deep, width] : [width, deep]
  const roof = { ...style.roof, dormers: undefined, ...wing.roof }
  let pitch = rng.range(...(roof.pitch ?? ([42, 48] as const)))
  let storey = wing.storey ?? main.floors[0]
  if (roof.kind === 'shed') {
    // A lean-to tucks in below the eaves of the main block.
    const room = main.floors.reduce((s, v) => s + v, 0) - 0.12
    pitch = Math.min(pitch, Math.atan(Math.max(0.12, (room - 1.85) / deep)) / deg)
    storey = Math.min(storey, room - deep * Math.tan(pitch * deg))
  }
  const floors = Array.from({ length: wing.floors ?? 1 }, () => storey)
  const block: Block = {
    x,
    z,
    w,
    d,
    floors,
    y: main.y,
    walls: wing.walls ? list(wing.walls) : main.walls,
    gable: wing.walls ? undefined : main.gable,
    bays: { ...main.bays, ...wing.bays },
    // The ridge of a wing points away from the main block.
    roof: { ...roof, ridge: roof.ridge && wing.roof.ridge ? roof.ridge : side % 2 ? 'across' : 'deep' },
    pitch,
    low: side,
    jetty: 0,
    round: wing.round ?? false,
    covered: [[], [], [], []],
    open: [0, 0, 0, 0],
    key: `wing${i}`,
  }
  const height = floors.reduce((s, v) => s + v, 0)
  main.covered[side].push([shift - width / 2, shift + width / 2, height])
  if (!block.round) block.open[(side + 2) % 4] = main.floors.reduce((s, v) => s + v, 0)
  return block
}

function block(b: Builder, c: BuildContext, style: BuildingStyle, q: Block) {
  const base = style.base ?? { height: 0.15, surface: 'fieldstone' }
  const total = q.floors.reduce((s, v) => s + v, 0)
  const roof = planRoof(q.roof, q.w, q.d + q.jetty * (q.floors.length - 1), q.y + total, q.pitch, q.low)
  // Upper floors hang out over the street, which moves the middle of the roof.
  const lean = (-q.jetty * (q.floors.length - 1)) / 2
  b.group({ at: [q.x, 0, q.z] }, () => {
    foundation(b, c, style, q)
    let y = q.y
    q.floors.forEach((h, f) => {
      const out = q.jetty * f
      const [w, d] = [q.w, q.d + out]
      const ws = q.walls[Math.min(f, q.walls.length - 1)]
      b.group({ at: [0, y, -out / 2] }, () => {
        floor(b, c, style, q, w, d, f)
        if (out && f) jettyBeams(b, c, style, w, d, q.jetty, y)
        if (q.round) roundWalls(b, c, style, q, ws, f, h)
        else walls(b, c, style, q, ws, w, d, f, h, roof.gables)
      })
      y += h
    })
    b.group({ at: [0, 0, lean] }, () => cap(b, c, style, q, roof, y))
    if (style.enterable && q.key === 'main')
      b.group({ at: [0, q.y, 0] }, () => furnish(b, c, style, { w: q.w, d: q.d, h: q.floors[0], t: q.walls[0].thick }))
  })
  if (q.key === 'main') {
    if (style.chimney) chimney(b, c, style, q, roof)
    if (q.porch) porch(b, c, style, q, roof)
  }
  void base
}

/** Whether a side is a wall between two houses in a row. */
const shared = (q: Block, side: number) => q.covered[side].some(([a, d, high]) => a < -90 && d > 90 && high > 90)

/** What fills each bay along one side of one floor. */
function plan(style: BuildingStyle, q: Block, side: number, f: number, length: number, h: number, top: boolean): Run {
  const b = q.bays
  const pattern = [b.front, b.sides, b.back, b.sides][side]
  const letterRow = pattern[Math.min(f, pattern.length - 1)] ?? ''
  const n = countBays(length, b.width, letterRow)
  const letters = fitBays(letterRow, n)
  const step = length / n
  const openings: Opening[] = []
  for (let i = 0; i < n; i++) {
    const o: OpeningStyle | undefined = style.openings[letters[i]]
    if (!o || o.kind === 'none') continue
    if (o.kind === 'door' && f > 0 && !o.balcony) continue
    const x = -length / 2 + step * (i + 0.5)
    const y = o.sill ?? (o.kind === 'door' ? 0 : 0.95)
    const [w, tall] = [Math.min(o.size[0], length - 0.3), Math.min(o.size[1], h - y - 0.2)]
    if (tall < 0.35) continue
    // No windows where another part of the building stands.
    const low = q.floors.slice(0, f).reduce((s, v) => s + v, 0)
    if (q.covered[side].some(([a, d, high]) => x + w / 2 > a - 0.05 && x - w / 2 < d + 0.05 && low < high - 0.5)) continue
    if (q.stack?.side === side && o.kind !== 'door' && x + w / 2 > q.stack.from && x - w / 2 < q.stack.to) continue
    openings.push({ x, y, w, h: tall, style: o, key: `${side}${f}${i}` })
  }
  // Rooms in a wing open onto the main one.
  if (style.enterable && f === 0)
    for (const [a, d] of q.covered[side])
      if (d - a > 1.4 && d - a < 90)
        openings.push({
          x: (a + d) / 2,
          y: 0,
          w: 0.95,
          h: Math.min(1.95, h - 0.3),
          style: { kind: 'door', size: [0.95, 1.95], fill: 'none', frame: 'thin' },
          key: `i${side}`,
          inner: true,
        })
  return {
    length,
    height: h,
    openings,
    bays: Array.from({ length: n + 1 }, (_, i) => -length / 2 + step * i),
    floor: f,
    corners: true,
    above: !top,
  }
}

function walls(
  b: Builder,
  c: BuildContext,
  style: BuildingStyle,
  q: Block,
  ws: WallStyle,
  w: number,
  d: number,
  f: number,
  h: number,
  gables: RoofShape['gables'],
) {
  const inside = Boolean(style.enterable) && q.key === 'main'
  const lining = inside
    ? ws.kind === 'logs'
      ? undefined
      : ws.kind === 'masonry'
        ? 'plaster'
        : ws.kind === 'smooth'
          ? undefined
          : ws.surface === 'plaster'
            ? undefined
            : 'planks'
    : undefined
  const low = q.floors.slice(0, f).reduce((s, v) => s + v, 0)
  for (let side = 0; side < 4; side++) {
    if (low + h < q.open[side] + 0.1 || shared(q, side)) continue
    const front = side % 2 === 0
    const out = (front ? d : w) / 2
    // Side walls fit between the front and back ones.
    const length = front ? w : ws.kind === 'logs' ? d : d - ws.thick * 2 * (ws.kind === 'smooth' ? SOFT : 1)
    const run = plan(style, q, side, f, length, h, f === q.floors.length - 1)
    run.lip = run.above || gables[side] !== null
    run.corners = front
    if (front) {
      run.shared = side ? [shared(q, 3), shared(q, 1)] : [shared(q, 1), shared(q, 3)]
      const deep = d - ws.thick * 2
      const around = (step: 1 | 3) =>
        plan(style, q, (side + step) % 4, f, deep, h, true).openings.map((p) => ({ ...p, x: d / 2 - (step === 1 ? p.x : -p.x) }))
      run.turned = [around(1), around(3)]
    }
    const yaw = YAW[side]
    b.group({ at: [Math.sin(yaw) * out, 0, Math.cos(yaw) * out], turn: yaw }, () => {
      wall(b, c, ws, run, lining)
      for (const p of run.openings) opening(b, c, run, p, ws.thick, inside)
      for (const p of run.openings)
        if (p.style.kind === 'door' && f === 0 && p.y < 0.1 && q.y > 0.12 && !p.inner && !(q.key === 'main' && side === 0 && q.porch))
          b.group({ at: [p.x, -q.y, 0.02] }, () =>
            steps(b, p.w, q.y, style.base?.surface ?? 'stone', c.pick('base', style.base?.tint, '#ffffff')),
          )
      solids(b, run, ws)
    })
  }
}

/** Simple collision boxes for a wall, with gaps only at doors. */
function solids(b: Builder, run: Run, ws: WallStyle) {
  const doors = run.openings.filter((p) => p.style.kind === 'door').sort((a, d) => a.x - d.x)
  const surface = ws.surface
  const box = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 > 0.05 && y1 - y0 > 0.05)
      b.collide(
        { kind: 'box', half: [(x1 - x0) / 2, (y1 - y0) / 2, ws.thick / 2] },
        { at: [(x0 + x1) / 2, (y0 + y1) / 2, -ws.thick / 2], surface },
      )
  }
  let x = -run.length / 2
  for (const p of doors) {
    box(x, p.x - p.w / 2, 0, run.height)
    box(p.x - p.w / 2, p.x + p.w / 2, p.y + p.h, run.height)
    x = p.x + p.w / 2
  }
  box(x, run.length / 2, 0, run.height)
}

/** Bend a straight wall into a ring. The middle of the wall faces the front. */
const ring =
  (r: number) =>
  ([x, y, z]: V3): V3 => {
    const a = Math.PI + x / r
    return [Math.sin(a) * (r + z), y, Math.cos(a) * (r + z)]
  }

function roundWalls(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, ws: WallStyle, f: number, h: number) {
  const r = q.w / 2
  const length = Math.PI * 2 * r
  // One long run: back half, front, back half.
  const n = Math.max(6, Math.round(length / q.bays.width / 2) * 2)
  const step = length / n
  const front = q.bays.front[Math.min(f, q.bays.front.length - 1)] ?? ''
  const rest = q.bays.sides[Math.min(f, q.bays.sides.length - 1)] ?? ''
  const openings: Opening[] = []
  for (let i = 0; i < n; i++) {
    // Bay 0 is the front; the rest go around.
    const k = i > n / 2 ? i - n : i
    const letter = k === 0 ? front[Math.floor(front.length / 2)] : rest[(i - 1) % Math.max(1, rest.length)]
    const o = style.openings[letter]
    if (!o || o.kind === 'none' || (o.kind === 'door' && f > 0) || Math.abs(k * step) + o.size[0] > length / 2) continue
    const y = o.sill ?? (o.kind === 'door' ? 0 : 0.95)
    openings.push({ x: k * step, y, w: o.size[0], h: Math.min(o.size[1], h - y - 0.2), style: o, key: `r${f}${i}` })
  }
  const run: Run = {
    length,
    height: h,
    openings,
    bays: Array.from({ length: n + 1 }, (_, i) => -length / 2 + step * i),
    floor: f,
    round: true,
    corners: false,
    above: true,
    lip: true,
  }
  b.bend(ring(r), () => {
    wall(b, c, ws, run)
    for (const p of openings) opening(b, c, run, p, ws.thick, false)
    for (const p of openings)
      if (p.style.kind === 'door' && f === 0 && q.y > 0.12)
        b.group({ at: [p.x, -q.y, 0.02] }, () => steps(b, p.w, q.y, style.base?.surface ?? 'stone'))
  })
  const k = 12
  for (let i = 0; i < k; i++) {
    const a = ((i + 0.5) / k) * Math.PI * 2
    if (openings.some((p) => p.style.kind === 'door') && Math.cos(a) < -0.9) continue
    b.collide(
      { kind: 'box', half: [(r * Math.PI) / k, h / 2, ws.thick / 2] },
      { at: [Math.sin(a) * (r - ws.thick / 2), h / 2, Math.cos(a) * (r - ws.thick / 2)], turn: a, surface: ws.surface },
    )
  }
}

function foundation(b: Builder, c: BuildContext, style: BuildingStyle, q: Block) {
  const base = style.base ?? { height: 0.15, surface: 'fieldstone' }
  const s = base.spread ?? 0.07
  const look: PartOptions = { surface: base.surface, tint: c.pick('base', base.tint, '#ffffff') }
  // It goes a little way down, so it still meets the ground on a slope.
  const low = -0.35
  if (base.kind === 'posts') {
    const [nx, nz] = [Math.max(2, Math.round(q.w / 1.9) + 1), Math.max(2, Math.round(q.d / 1.9) + 1)]
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz; k++) {
        const at: V3 = [(i / (nx - 1) - 0.5) * (q.w - 0.2), 0, (k / (nz - 1) - 0.5) * (q.d - 0.2)]
        b.piece(
          'wood',
          () => {
            b.stone([0.42, 0.24, 0.42], { at: [at[0], -0.02, at[2]], from: 'base', surface: 'stone', rounded: 0.5, cuts: 9 })
            b.box([0.15, base.height - 0.12, 0.15], {
              at: [at[0], 0.12, at[2]],
              from: 'base',
              surface: 'wood',
              tint: c.pick('timber', style.walls && list(style.walls)[0].trimTint, '#ffffff'),
            })
          },
          { anchored: true },
        )
      }
    return
  }
  if (q.round) {
    const r = q.w / 2 + s
    const n = 12
    for (let i = 0; i < n; i++)
      b.piece(
        materialOf(base.surface),
        () =>
          b.bend(ring(r), () =>
            b.box([(Math.PI * 2 * r) / n, q.y - low, 0.5], {
              at: [((i + 0.5) / n - 0.5) * Math.PI * 2 * r, (q.y + low) / 2, -0.25],
              ...look,
              bevel: 0,
              even: true,
            }),
          ),
        { anchored: true },
      )
    return
  }
  // Four strips of stone blocks under the walls.
  const deep = 0.55
  for (let side = 0; side < 4; side++) {
    if (q.open[side]) continue
    const front = side % 2 === 0
    const out = (front ? q.d : q.w) / 2 + s
    const length = front ? q.w + s * 2 : q.d + s * 2 - deep * 2
    const n = Math.max(1, Math.round(length / 1.5))
    b.group({ at: [Math.sin(YAW[side]) * out, 0, Math.cos(YAW[side]) * out], turn: YAW[side] }, () => {
      for (let i = 0; i < n; i++)
        b.piece(
          materialOf(base.surface),
          () =>
            b.poly(boxPoly(length / n, q.y - low, deep, [((i + 0.5) / n - 0.5) * length, (q.y + low) / 2, -deep / 2]), {
              ...look,
              bevel: 0.018,
              even: true,
            }),
          { anchored: true },
        )
    })
  }
  b.collide(
    { kind: 'box', half: [q.w / 2 + s, (q.y - low) / 2, q.d / 2 + s] },
    { at: [0, (q.y + low) / 2 - 0.005, 0], surface: base.surface },
  )
}

/** Boards or flagstones, and the beams that carry them. */
function floor(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, w: number, d: number, f: number) {
  const t = q.walls[Math.min(f, q.walls.length - 1)].thick
  const [iw, id] = [w - t * 1.2, d - t * 1.2]
  const earth = f === 0 && q.y < 0.2
  const surface = earth
    ? 'dirt'
    : f === 0 && style.base?.kind !== 'posts' && style.walls && list(style.walls)[0].kind === 'masonry'
      ? 'fieldstone'
      : 'planks'
  if (q.round) {
    b.piece(
      materialOf(surface),
      () =>
        b.lathe(
          [
            [w / 2 - t * 0.6, -0.06],
            [w / 2 - t * 0.6, 0],
          ],
          { surface, segments: 20, bevel: 0 },
        ),
      { anchored: f === 0 },
    )
    return
  }
  const n = Math.max(1, Math.round(iw / 2.4))
  const m = Math.max(1, Math.round(id / 2.4))
  for (let i = 0; i < n; i++)
    for (let k = 0; k < m; k++)
      b.piece(
        materialOf(surface),
        () =>
          b.poly(boxPoly(iw / n, 0.06, id / m, [((i + 0.5) / n - 0.5) * iw, -0.012, ((k + 0.5) / m - 0.5) * id]), {
            surface,
            bevel: 0,
            even: true,
            axis: 2,
          }),
        { anchored: f === 0 && !style.base?.kind },
      )
  if (f > 0) {
    b.collide({ kind: 'box', half: [iw / 2, 0.05, id / 2] }, { at: [0, -0.05, 0], surface: 'planks' })
    const beams = Math.max(2, Math.round(iw / 1.1))
    const look: PartOptions = { surface: 'wood-dark', tint: c.pick('timber', list(style.walls)[0].trimTint, '#ffffff') }
    for (let i = 0; i <= beams; i++)
      b.piece('wood', () => b.box([0.13, 0.17, id + 0.1], { at: [(i / beams - 0.5) * (iw - 0.2), -0.14, 0], ...look }))
  }
}

/** What carries an upper floor out over the street. */
function jettyBeams(b: Builder, c: BuildContext, style: BuildingStyle, w: number, d: number, out: number, below: number) {
  if (style.jettyBy === 'columns') {
    const n = Math.max(1, Math.round(w / 2.4))
    for (let i = 0; i < n; i++)
      b.piece('stone', () =>
        b.box([w / n - 0.004, 0.16, out + 0.3], {
          at: [((i + 0.5) / n - 0.5) * w, -0.09, -d / 2 + (out + 0.3) / 2 + 0.01],
          surface: 'concrete',
          bevel: 0.01,
          even: true,
        }),
      )
    for (const s of [-1, 1])
      b.piece(
        'metal',
        () =>
          b.cylinder(0.055, below - 0.16, {
            at: [s * (w / 2 - 0.35), -below, -d / 2 + 0.3],
            surface: 'steel',
            tint: '#6b7074',
            segments: 14,
          }),
        { anchored: true },
      )
    return
  }
  const look: PartOptions = { surface: 'wood-dark', tint: c.pick('timber', list(style.walls)[0].trimTint, '#ffffff') }
  const n = Math.round(w / 0.55)
  for (let i = 0; i <= n; i++)
    b.piece('wood', () =>
      b.box([0.12, 0.15, out + 0.35], { at: [(i / n - 0.5) * (w - 0.16), -0.09, -d / 2 + (out + 0.35) / 2 + 0.02], ...look, bevel: 0.014 }),
    )
  const m = Math.max(2, Math.round(w / 1.6))
  for (let i = 0; i <= m; i++)
    b.piece('wood', () =>
      b.beam([(i / m - 0.5) * (w - 0.24), -0.62, -d / 2 + out], [(i / m - 0.5) * (w - 0.24), -0.15, -d / 2 + 0.1], 0.1, 0.11, look),
    )
}

/** Everything above the top floor. */
function cap(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, roof: RoofShape, y: number) {
  const { roof: r } = q
  const flat = r.kind === 'flat' || r.kind === 'battlement'
  const top = q.walls[q.walls.length - 1]
  const ws = flat ? top : (q.gable ?? top)
  const [w, d] = [q.w, q.d + q.jetty * (q.floors.length - 1)]
  const shaped = (body: () => void) => (roof.bend ? b.bend(roof.bend, body) : body())
  const rising = () =>
    roof.gables.forEach((line, side) => {
      if (!line || (flat && roof.top - q.y < q.open[side] + 0.6) || shared(q, side)) return
      const front = side % 2 === 0
      const out = (front ? d : w) / 2
      const trimmed =
        flat && !front ? line.map(([x, h]): V2 => [Math.sign(x) * (Math.abs(x) - ws.thick * (ws.kind === 'smooth' ? SOFT : 1)), h]) : line
      const length = trimmed[trimmed.length - 1][0] - trimmed[0][0]
      const height = Math.max(...line.map((p) => p[1]))
      const run: Run = {
        length,
        height,
        openings: [],
        bays: [-length / 2, length / 2],
        clip: flat ? undefined : under(trimmed),
        floor: q.floors.length,
        corners: flat && front,
        above: false,
      }
      const hole = style.bays.gable ? style.openings[style.bays.gable] : undefined
      if (hole && !flat && line.length < 6 && height > hole.size[1] * 1.9 && q.key === 'main')
        run.openings.push({ x: 0, y: height * 0.2, w: hole.size[0], h: hole.size[1], style: hole, key: `g${side}` })
      b.group({ at: [Math.sin(YAW[side]) * out, y, Math.cos(YAW[side]) * out], turn: YAW[side] }, () => {
        wall(b, c, flat && ws.kind === 'frame' ? { ...ws, kind: 'masonry' } : ws, run, undefined)
        for (const p of run.openings) opening(b, c, run, p, ws.thick, false)
        if (flat) parapet(b, c, q, ws, run, r.kind === 'battlement')
      })
    })
  if (q.round && flat) crown(b, c, q, ws, y, roof.top - y, r.kind === 'battlement')
  else shaped(rising)
  if (flat) {
    const t = ws.thick
    const [n, m] = [Math.max(1, Math.round(w / 2.4)), Math.max(1, Math.round(d / 2.4))]
    const surface = r.cover
    if (q.round)
      b.piece(materialOf(surface), () =>
        b.lathe(
          [
            [w / 2 - t * 0.7, y - 0.12],
            [w / 2 - t * 0.7, y],
          ],
          { surface, segments: 20, bevel: 0 },
        ),
      )
    else
      for (let i = 0; i < n; i++)
        for (let k = 0; k < m; k++)
          b.piece(materialOf(surface), () =>
            b.poly(boxPoly((w - t) / n, 0.14, (d - t) / m, [((i + 0.5) / n - 0.5) * (w - t), y - 0.07, ((k + 0.5) / m - 0.5) * (d - t)]), {
              surface,
              bevel: 0,
              even: true,
            }),
          )
    b.collide({ kind: 'box', half: [w / 2, 0.07, d / 2] }, { at: [0, y - 0.07, 0], surface })
    if (r.beams) {
      const long = Math.max(2, Math.round(w / 0.85))
      for (let i = 0; i <= long; i++)
        for (const s of [-1, 1]) {
          const x = (i / long - 0.5) * (w - 0.7)
          b.piece('wood', () =>
            b.log(
              [
                [x, y - 0.22, s * (d / 2 - 0.35)],
                [x, y - 0.22, s * (d / 2 + c.rng.range(0.26, 0.4))],
              ],
              0.075,
              { surface: 'bark-dead', bevel: 0.01 },
            ),
          )
        }
    }
    return
  }
  const draw = () => {
    for (const s of roof.slopes) drawSlope(b, c, r, s, { rafters: r.kind !== 'cone', panel: r.kind === 'cone' ? 3 : undefined })
    for (const line of roof.ridges) capRidge(b, c, r, line)
    for (const g of roof.inner)
      b.group({ at: g.at, turn: g.yaw }, () => {
        const line = g.line
        const run: Run = {
          length: line[2][0] - line[0][0],
          height: line[1][1],
          openings: [],
          bays: [line[0][0], line[2][0]],
          clip: under(line),
          floor: 9,
          corners: false,
          above: false,
        }
        for (const cell of cells(run, 1.4, 9))
          b.piece('wood', () => {
            const p = run.clip?.(
              boxPoly(cell.x1 - cell.x0, cell.y1 - cell.y0, 0.06, [(cell.x0 + cell.x1) / 2, (cell.y0 + cell.y1) / 2, -0.12]),
            )
            if (p && p.faces.length >= 4) b.poly(p, { surface: 'planks', axis: 1, bevel: 0, tint: c.pick('timber', r.trimTint, '#ffffff') })
          })
      })
  }
  shaped(draw)
  if (r.finial && r.finial !== 'none') finials(b, c, r, roof, y)
  for (const s of roof.slopes) {
    const xs = s.outline.map((p) => p[0])
    const ys = s.outline.map((p) => p[1])
    if (r.kind === 'cone') continue
    const corners = new Float32Array(s.outline.flatMap(([x, yy]) => [x, yy, 0.05, x, yy, -0.12]))
    b.group({ at: s.at, turn: [-(Math.PI / 2 - s.pitch), s.yaw, 0] }, () => {
      if (s.outline.length === 4 && Math.abs(xs[0] - xs[3]) < 0.01)
        b.collide(
          { kind: 'box', half: [(Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2, 0.08] },
          { at: [0, (Math.max(...ys) + Math.min(...ys)) / 2, -0.03], surface: 'wood' },
        )
      else b.collide({ kind: 'hull', points: corners }, { surface: 'wood' })
    })
  }
  if (r.dormers) dormers(b, c, style, q, roof, y)
}

/** Coping stones, or teeth to hide behind. */
function parapet(b: Builder, c: BuildContext, q: Block, ws: WallStyle, run: Run, teeth: boolean) {
  const t = ws.thick
  const top = run.height
  if (!teeth) {
    const soft = ws.kind === 'smooth'
    const n = Math.max(1, Math.round(run.length / 1.4))
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * run.length
      b.piece(materialOf(ws.surface), () => {
        if (soft) {
          // A rounded top edge.
          const s = Array.from(
            { length: 9 },
            (_, k): V2 => [Math.cos((k / 8) * Math.PI) * t * 0.52, Math.sin((k / 8) * Math.PI) * t * 0.42],
          )
          b.sweep(
            [
              [x - run.length / n / 2, top, -t / 2],
              [x + run.length / n / 2, top, -t / 2],
            ],
            s,
            { up: [0, 1, 0], surface: ws.surface, tint: c.pick('wall', ws.tint, '#ffffff'), bevel: 0, crease: 80, even: true },
          )
        } else
          b.box([run.length / n - 0.006, 0.1, t + 0.12], {
            at: [x, top + 0.03, -t / 2],
            surface: q.roof.trim ?? (ws.surface === 'brick' || ws.surface === 'fieldstone' ? 'stone' : ws.surface),
            tint: c.pick('trim', q.roof.trimTint, '#ffffff'),
            bevel: 0.014,
          })
      })
    }
    return
  }
  const pitch = 1.15
  const n = Math.max(2, Math.round(run.length / pitch))
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * run.length
    const w = (run.length / n) * 0.56
    b.piece('stone', () => {
      b.box([w, 0.62, t * 0.8], { at: [x, top, -t * 0.42], from: 'base', surface: ws.surface, even: true, bevel: 0.02 })
      b.box([w + 0.1, 0.11, t * 0.8 + 0.1], {
        at: [x, top + 0.6, -t * 0.42],
        from: 'base',
        top: [0.86, 0.7],
        surface: 'stone',
        bevel: 0.018,
      })
    })
  }
  // A ledge with brackets below the teeth.
  const m = Math.max(2, Math.round(run.length / 0.62))
  for (let i = 0; i < m; i++)
    b.piece('stone', () =>
      b.box([0.2, 0.3, 0.2], { at: [((i + 0.5) / m - 0.5) * run.length, -0.16, 0.08], surface: 'stone', top: [1, 1.0], bevel: 0.03 }),
    )
  const k = Math.max(1, Math.round(run.length / 1.6))
  for (let i = 0; i < k; i++)
    b.piece('stone', () =>
      b.box([run.length / k - 0.006, 0.14, 0.26], { at: [((i + 0.5) / k - 0.5) * run.length, 0.06, 0.07], surface: 'stone', bevel: 0.02 }),
    )
  void q
}

/** The same around a round tower. */
function crown(b: Builder, c: BuildContext, q: Block, ws: WallStyle, y: number, h: number, teeth: boolean) {
  const r = q.w / 2
  const length = Math.PI * 2 * r
  const run: Run = { length, height: h, openings: [], bays: [-length / 2, length / 2], floor: 9, round: true, corners: false, above: false }
  b.bend(ring(r), () =>
    b.group({ at: [0, y, 0] }, () => {
      wall(b, c, ws, run)
      parapet(b, c, q, ws, run, teeth)
    }),
  )
}

function finials(b: Builder, c: BuildContext, r: RoofStyle, roof: RoofShape, y: number) {
  const metal = c.pick('finial', ['bronze', 'iron', 'gold'], 'iron')
  const spike = (at: V3, h: number) =>
    b.piece('metal', () => {
      b.lathe(
        [
          [0.09, -0.12],
          [0.05, 0.05],
          [0.035, 0.12],
          [0.075, 0.2],
          [0.07, 0.27],
          [0.022, 0.34],
          [0.016, h * 0.72],
          [0.03, h * 0.76],
          [0.001, h],
        ],
        { at, surface: metal, segments: 12, caps: false, bevel: 0.004 },
      )
    })
  if (r.kind === 'cone' || roof.ridges.every((l) => l.hip || hypot(l.from[0] - l.to[0], l.from[2] - l.to[2]) < 0.8)) {
    spike([0, roof.top + 0.05, 0], 1.0)
    return
  }
  for (const l of roof.ridges) {
    if (l.hip) continue
    for (const [p, q] of [
      [l.from, l.to],
      [l.to, l.from],
    ]) {
      const out = hypot(p[0] - q[0], p[2] - q[2]) || 1
      const [dx, dz] = [(p[0] - q[0]) / out, (p[2] - q[2]) / out]
      if (r.finial === 'horns') {
        // Rafter ends that cross above the ridge.
        for (const s of [-1, 1])
          b.piece('wood', () => {
            const side: V3 = [-dz * s, 0, dx * s]
            b.beam(
              [p[0] - side[0] * 0.5 + dx * 0.02, p[1] - 0.5, p[2] - side[2] * 0.5 + dz * 0.02],
              [p[0] + side[0] * 0.42 + dx * 0.02, p[1] + 0.52, p[2] + side[2] * 0.42 + dz * 0.02],
              0.16,
              0.05,
              { front: [dx, 0, dz], surface: 'wood', tint: c.pick('trim', r.trimTint, '#ffffff') },
            )
          })
      } else if (r.finial === 'ball') {
        b.piece('tile', () => {
          b.lathe(
            [
              [0.13, 0],
              [0.1, 0.1],
              [0.14, 0.2],
              [0.09, 0.3],
              [0.05, 0.36],
            ],
            { at: [p[0] - dx * 0.1, p[1], p[2] - dz * 0.1], surface: 'clay-tile', tint: c.pick('roof', r.tint, '#ffffff'), segments: 10 },
          )
        })
      } else spike([p[0] - dx * 0.12, p[1] + 0.02, p[2] - dz * 0.12], 0.85)
    }
  }
  void y
}

/** Windows that stand up out of the roof. */
function dormers(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, roof: RoofShape, y: number) {
  const count = c.rng.int(...(q.roof.dormers ?? ([0, 0] as const)))
  const o = style.openings.o ?? { kind: 'window', size: [0.62, 0.72], fill: 'leaded', frame: 'thin' }
  const front = roof.slopes.filter((s) => Math.abs(Math.cos(s.yaw) + 1) < 0.01 && s.eave)[0]
  if (!front || !count) return
  const X = Math.max(...front.outline.map((p) => p[0]))
  const [w, h] = [o.size[0] + 0.5, o.size[1] + 0.34]
  const tan = Math.tan(front.pitch)
  // Its front stands over the wall below, where the roof is already this high.
  const set = 0.55
  const hd = (q.d + q.jetty * (q.floors.length - 1)) / 2
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count - 0.5) * (X * 2 - 1.2)
    const y0 = y + set * tan
    const rise = (w / 2) * Math.tan(44 * (Math.PI / 180))
    const reach = (h + rise) / tan
    b.group({ at: [x, y0, -hd + set], turn: Math.PI }, () => {
      const ws: WallStyle = style.gable ?? {
        kind: 'upright',
        surface: 'planks',
        thick: 0.1,
        tint: c.pick('timber', q.walls[0].trimTint, '#ffffff'),
      }
      const thin: WallStyle = {
        ...ws,
        kind: ws.kind === 'masonry' || ws.kind === 'logs' ? 'upright' : ws.kind,
        surface: ws.kind === 'masonry' || ws.kind === 'logs' ? 'planks' : ws.surface,
        thick: 0.1,
      }
      const top = [
        [-w / 2, 0],
        [-w / 2, h],
        [0, h + rise],
        [w / 2, h],
        [w / 2, 0],
      ] as V2[]
      const p: Opening = { x: 0, y: 0.16, w: o.size[0], h: o.size[1], style: o, key: `d${i}` }
      const run: Run = {
        length: w,
        height: h + rise,
        openings: [p],
        bays: [-w / 2, w / 2],
        clip: under(top),
        floor: 9,
        corners: false,
        above: false,
      }
      wall(b, c, thin, run)
      opening(b, c, run, p, 0.1, false)
      for (const s of [-1, 1])
        b.piece('wood', () =>
          b.extrude(
            [
              [0, -0.05],
              [0, h],
              [-h / tan, h],
            ],
            0.06,
            {
              at: [s * (w / 2 - 0.03), 0, 0],
              turn: -Math.PI / 2,
              surface: 'planks',
              tint: c.pick('timber', q.walls[0].trimTint, '#ffffff'),
              bevel: 0,
            },
          ),
        )
      const a = 44 * (Math.PI / 180)
      const [e, S] = [0.16, (w / 2 + 0.16) / Math.cos(a)]
      for (const s of [-1, 1])
        drawSlope(
          b,
          c,
          { ...q.roof, eave: e },
          {
            at: [s * (w / 2 + e), h - e * Math.tan(a) + 0.04, -reach / 2 + 0.1],
            yaw: (s * Math.PI) / 2,
            pitch: a,
            outline: [
              [-reach / 2 - 0.1, 0],
              [reach / 2 + 0.1, 0],
              [reach / 2 + 0.1, S],
              [-reach / 2 - 0.1, S],
            ],
            rake: false,
            eave: true,
          },
          { rafters: false, panel: 2.5 },
        )
      capRidge(b, c, q.roof, { from: [0, h + rise + 0.05, 0.2], to: [0, h + rise + 0.05, -reach], fall: Math.tan(a) })
    })
  }
}

/** Decide where the chimney goes, so no window ends up behind it. */
function placeChimney(c: BuildContext, style: BuildingStyle, q: Block) {
  const s = style.chimney
  if (!s) return
  const [roll, sideways] = [c.rng.float(), c.rng.sign()]
  if (roll > (s.chance ?? 1)) return
  const free = q.covered[1].length ? -1 : q.covered[3].length ? 1 : sideways
  const deep = q.roof.ridge === 'deep' || ((q.roof.ridge ?? 'long') === 'long' && q.d > q.w)
  const out = 0.24
  if (s.where === 'ridge') {
    q.chimney = deep
      ? { x: q.w * 0.12, z: q.d * 0.18, turn: 0, inside: true, face: 0 }
      : { x: free * (q.w / 2 - 0.85), z: 0, turn: 0, inside: true, face: 0 }
  } else if (s.where === 'back') {
    q.chimney = { x: free * q.w * 0.22, z: q.d / 2 + out, turn: Math.PI / 2, inside: false, face: Math.PI }
    q.stack = { side: 2, from: free * q.w * 0.22 - 0.8, to: free * q.w * 0.22 + 0.8 }
  } else {
    q.chimney = { x: free * (q.w / 2 + out), z: 0, turn: 0, inside: false, face: free > 0 ? -Math.PI / 2 : Math.PI / 2 }
    q.stack = { side: free > 0 ? 1 : 3, from: -0.8, to: 0.8 }
  }
}

function chimney(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, roof: RoofShape) {
  const s = style.chimney
  if (!s || !q.chimney) return
  const { x, z, turn, inside, face } = q.chimney
  const pots = c.rng.int(1, 3)
  const tint = c.pick('chimney', s.tint, '#ffffff')
  const top = roof.top + 0.75
  // Wide at the hearth, with shoulders where it narrows.
  const wide: V2 = [0.72, 1.5]
  const slim: V2 = [0.62, 0.66]
  const shoulder = q.y + q.floors[0] * 0.95
  b.group({ at: [q.x + x, 0, q.z + z], turn }, () => {
    const part = (y0: number, y1: number, a: V2, d: V2, anchored = false) =>
      b.piece(
        materialOf(s.surface),
        () => {
          const p = boxPoly(1, y1 - y0, 1, [0, (y0 + y1) / 2, 0])
          p.verts = p.verts.map((v, i): V3 => [v[0] * (i < 4 ? a[0] : d[0]), v[1], v[2] * (i < 4 ? a[1] : d[1])])
          b.poly(p, { surface: s.surface, tint, bevel: 0.014, even: true, axis: 1 })
        },
        { anchored },
      )
    let y = inside ? q.y + q.floors[0] : -0.3
    if (!inside) {
      const n = Math.max(1, Math.round((shoulder - y) / 0.9))
      for (let i = 0; i < n; i++) part(y + ((shoulder - y) * i) / n, y + ((shoulder - y) * (i + 1)) / n, wide, wide, i === 0)
      part(shoulder, shoulder + 0.42, wide, slim)
      y = shoulder + 0.42
    } else {
      part(q.y, q.y + q.floors[0], [0.8, 1.1], [0.72, 0.9], true)
    }
    const n = Math.max(1, Math.round((top - y) / 0.75))
    for (let i = 0; i < n; i++) part(y + ((top - y) * i) / n, y + ((top - y) * (i + 1)) / n, slim, slim)
    b.piece(materialOf(s.surface), () => {
      b.box([slim[0] + 0.14, 0.11, slim[1] + 0.14], { at: [0, top + 0.05, 0], surface: 'stone', bevel: 0.018 })
      b.box([slim[0] + 0.04, 0.09, slim[1] + 0.04], { at: [0, top - 0.12, 0], surface: 'stone', bevel: 0.014 })
      if (s.pots)
        for (let i = 0; i < pots; i++)
          b.lathe(
            [
              [0.1, 0],
              [0.085, 0.26],
              [0.105, 0.3],
              [0.1, 0.36],
              [0.07, 0.36],
            ],
            {
              at: [0, top + 0.1, pots === 1 ? 0 : (i / (pots - 1) - 0.5) * 0.36],
              surface: 'clay-tile',
              tint: '#d9a184',
              segments: 12,
              bevel: 0.006,
            },
          )
      else b.box([slim[0] * 0.6, 0.02, slim[1] * 0.6], { at: [0, top + 0.106, 0], surface: 'basalt', tint: '#1d1b1b', bevel: 0 })
    })
    b.anchor('chimney', [0, top + (s.pots ? 0.5 : 0.15), 0], { dir: [0, 1, 0], size: [0.3, 0.3] })
    b.anchor('smoke', [0, top + (s.pots ? 0.5 : 0.15), 0], { power: 0.35, name: 'chimney' })
    b.collide({ kind: 'box', half: [0.36, top / 2, inside ? 0.5 : 0.6] }, { at: [0, top / 2, 0], surface: s.surface })
  })
  if (style.enterable && !inside) b.group({ at: [q.x + x, q.y, q.z + z], turn: face }, () => hearth(b, s.surface, tint, 0.36))
}

/** A roofed platform along the front, or all the way around. */
function porch(b: Builder, c: BuildContext, style: BuildingStyle, q: Block, roof: RoofShape) {
  const p = style.porch
  if (!p) return
  const look: PartOptions = p.tint
    ? painted(c.pick('porch', p.tint, '#ffffff'))
    : { surface: list(style.walls)[0].trim ?? 'wood', tint: c.pick('timber', list(style.walls)[0].trimTint, '#ffffff') }
  const around = p.sides === 'around'
  const y = q.y
  // Under a deep roof, the posts reach up to it.
  const eave: V3 = [0, y + q.floors[0] - (p.depth - 0.12) * Math.tan(q.pitch * deg), -q.d / 2 - p.depth + 0.12]
  const h = around ? (roof.bend?.(eave) ?? eave)[1] - y - 0.12 : q.floors[0]
  for (let side = 0; side < 4; side++) {
    if (!around && side > 0) continue
    const front = side % 2 === 0
    const out = (front ? q.d : q.w) / 2
    const length = (front ? q.w : q.d) + (around ? p.depth * 2 : 0)
    b.group({ at: [q.x + Math.sin(YAW[side]) * out, 0, q.z + Math.cos(YAW[side]) * out], turn: YAW[side] }, () => {
      const n = Math.max(1, Math.round(length / 1.9))
      // The deck, mitred at the corners.
      const inner = around ? length / 2 - p.depth : length / 2
      const m = Math.max(1, Math.round((inner * 2) / 1.9))
      const stops = Array.from({ length: m + 1 }, (_, i) => -inner + (inner * 2 * i) / m)
      if (around) stops.unshift(-length / 2)
      if (around) stops.push(length / 2)
      for (let i = 0; i + 1 < stops.length; i++) {
        const [x0, x1] = [stops[i], stops[i + 1]]
        const back = (x: number) => (Math.abs(x) > inner + 0.01 ? -p.depth : 0)
        const outline = (
          [
            [x0, back(x0)],
            [x0, -p.depth],
            [x1, -p.depth],
            [x1, back(x1)],
          ] as V2[]
        ).filter((v, k, all) => hypot(v[0] - all[(k + 1) % 4][0], v[1] - all[(k + 1) % 4][1]) > 1e-3)
        b.piece('wood', () =>
          b.extrude(outline, 0.05, { at: [0, y - 0.03, 0], turn: [-Math.PI / 2, 0, 0], surface: 'planks', tint: look.tint, bevel: 0.004 }),
        )
      }
      b.piece('wood', () => b.box([length, 0.16, 0.07], { at: [0, y - 0.12, p.depth - 0.06], ...look }))
      for (let i = 0; i <= n; i++) {
        const x = (i / n - 0.5) * (length - 0.16)
        if (side > 1 && around && (i === 0 || i === n)) continue
        b.piece(
          'wood',
          () => {
            b.stone([0.34, 0.2, 0.34], { at: [x, -0.03, p.depth - 0.12], from: 'base', surface: 'stone', rounded: 0.5 })
            b.box([0.12, h + y - 0.3, 0.12], { at: [x, 0.1, p.depth - 0.12], from: 'base', ...look })
          },
          { anchored: true },
        )
      }
      const pitch = 20
      const roofY = y + h - 0.12
      b.piece('wood', () => b.box([length, 0.14, 0.12], { at: [0, roofY - 0.1, p.depth - 0.12], ...look }))
      if (!around) {
        const a = pitch * deg
        const S = (p.depth + 0.35) / Math.cos(a)
        drawSlope(
          b,
          c,
          { ...style.roof, cover: p.cover ?? style.roof.cover },
          {
            at: [0, roofY - 0.05 - 0.23 * Math.tan(a) + 0.09, p.depth + 0.23],
            yaw: 0,
            pitch: a,
            outline: [
              [-length / 2 - 0.15, 0],
              [length / 2 + 0.15, 0],
              [length / 2 + 0.15, S],
              [-length / 2 - 0.15, S],
            ],
            rake: true,
            eave: true,
          },
          { rafters: true },
        )
      }
      if (p.rail && side === 0) {
        const door = style.bays.front[0].indexOf('d') >= 0 ? 0.75 : 0
        for (const s of [-1, 1])
          b.piece('wood', () =>
            railing(
              b,
              [
                [s * door, y, p.depth - 0.12],
                [(s * (length - 0.16)) / 2, y, p.depth - 0.12],
                [(s * (length - 0.16)) / 2, y, 0.06],
              ].map((v): V3 => [v[0], v[1], v[2]]),
              0.9,
              look,
            ),
          )
      }
      b.collide({ kind: 'box', half: [length / 2, y / 2, p.depth / 2] }, { at: [0, y / 2 - 0.01, p.depth / 2], surface: 'planks' })
      if (side === 0)
        b.group({ at: [0, 0, p.depth] }, () =>
          y > 0.9 ? stair(b, 1.2, y, look) : steps(b, 1.3, y, style.base?.kind === 'posts' ? 'stone' : 'wood'),
        )
    })
  }
}
/** Slim round towers on the corners of a keep. */
function turrets(b: Builder, c: BuildContext, style: BuildingStyle, q: Block) {
  const t = style.turrets
  if (!t) return
  const total = q.floors.reduce((s, v) => s + v, 0)
  const from = q.y + total * 0.52
  const ws = q.walls[0]
  for (const [i, [sx, sz]] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].entries()) {
    const r = t.radius
    const h = q.y + total + t.above - from
    b.group({ at: [q.x + sx * (q.w / 2), from, q.z + sz * (q.d / 2)], turn: Math.atan2(-sx, -sz) }, () => {
      // Rings that step out from the corner.
      for (let k = 0; k < 4; k++)
        b.piece('stone', () =>
          b.lathe(
            [
              [r * (0.35 + k * 0.17), -0.34 * (4 - k)],
              [r * (0.42 + k * 0.17), -0.34 * (4 - k) + 0.1],
              [r * (0.42 + k * 0.17), -0.34 * (3 - k)],
            ],
            { surface: 'stone', segments: 14, bevel: 0.02 },
          ),
        )
      const run: Run = {
        length: Math.PI * 2 * r,
        height: h,
        openings: [{ x: 0, y: h * 0.55, w: 0.16, h: 0.8, style: { kind: 'slit', size: [0.16, 0.8] }, key: `t${i}` }],
        bays: [],
        floor: 1,
        round: true,
        corners: false,
        above: true,
      }
      b.bend(ring(r), () => {
        wall(b, c, { ...ws, thick: 0.35 }, run)
        for (const p of run.openings) opening(b, c, run, p, 0.35, false)
      })
      const small: Block = {
        ...q,
        x: 0,
        z: 0,
        w: r * 2,
        d: r * 2,
        round: true,
        floors: [h],
        y: 0,
        jetty: 0,
        roof: { ...style.roof, dormers: undefined, ...t.roof },
        walls: [{ ...ws, thick: 0.35 }],
        covered: [[], [], [], []],
        open: [0, 0, 0, 0],
        key: `turret${i}`,
      }
      const roof = planRoof(small.roof, small.w, small.d, h, small.roof.pitch ? (small.roof.pitch[0] + small.roof.pitch[1]) / 2 : 60)
      cap(b, c, style, small, roof, h)
    })
  }
}

/** Sloped piers against the walls. */
function buttresses(b: Builder, style: BuildingStyle, q: Block) {
  const total = q.y + q.floors.reduce((s, v) => s + v, 0)
  // Between the windows.
  const length = q.d - q.walls[0].thick * 2
  const n = countBays(length, style.bays.width, style.bays.sides[0] ?? '')
  for (let side = 1; side < 4; side += 2) {
    const out = q.w / 2
    b.group({ at: [q.x + Math.sin(YAW[side]) * out, 0, q.z + Math.cos(YAW[side]) * out], turn: YAW[side] }, () => {
      for (let i = 0; i <= n; i++) {
        const x = i === 0 || i === n ? (i / n - 0.5) * (q.d - 0.55) : (i / n - 0.5) * length
        if (q.covered[side].some(([a, d]) => x > a - 0.4 && x < d + 0.4)) continue
        const [h1, h2] = [total * 0.45, total * 0.8]
        b.piece(
          'stone',
          () => b.box([0.55, h1 + 0.3, 0.75], { at: [x, -0.3, 0.375], from: 'base', surface: q.walls[0].surface, bevel: 0.02, even: true }),
          { anchored: true },
        )
        b.piece('stone', () => b.box([0.6, 0.32, 0.8], { at: [x, h1, 0.4], from: 'base', top: [1, 0.55], surface: 'stone', bevel: 0.02 }))
        b.piece('stone', () =>
          b.box([0.5, h2 - h1, 0.42], { at: [x, h1, 0.21], from: 'base', surface: q.walls[0].surface, bevel: 0.02, even: true }),
        )
        b.piece('stone', () => b.box([0.56, 0.36, 0.48], { at: [x, h2, 0.24], from: 'base', top: [1, 0.2], surface: 'stone', bevel: 0.02 }))
      }
    })
  }
}
