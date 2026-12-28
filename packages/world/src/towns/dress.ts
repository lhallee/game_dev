import { clamp, lerp, Rng, yawOf } from '@gf/core'
import type { Collider } from '@gf/procgen'
import { Matrix4, Quaternion, Vector3 } from 'three'
import type { GroundKind } from '../types.ts'
import type { YardProp } from './customs.ts'
import { fieldsOf, type Layout } from './layout.ts'
import { Bins, Line, nearestIn, outside, type Rect, rect, rectOf, segmentToRect, touching, turned } from './shapes.ts'
import { type Sketch, sectionOf, sketch, sketchProp } from './sketch.ts'
import type { Lot, Plot, Spot, TownProp } from './types.ts'

/** Different models of one fence, so that a long run of it doesn't show a pattern. Everything else has one, turned this way and that. */
const SEEDS = 2
/** Ground that says nothing about what grows in the open. */
const covered = new Set<GroundKind>(['forest', 'needles', 'moss', 'crops', 'dirt', 'mud', 'road', 'cobble', 'reed', 'marsh', 'ice'])

/**
 * Everything around the houses: what leans on the walls and stands in the
 * yards, gardens and fences, the square, the shore, and the fields.
 */
export class Dressing {
  readonly props: TownProp[] = []
  readonly gardens: Plot[] = []
  readonly fields: Plot[] = []
  private readonly t: Layout
  private readonly rng: Rng
  private readonly clutter = new Bins<Rect>(12)

  constructor(t: Layout) {
    this.t = t
    this.rng = new Rng(`town-props:${t.seed}`)
  }

  run() {
    this.fillSquare()
    this.lineStreets()
    this.markEnds()
    for (const l of this.t.lots) if (l.role !== 'stall' && l.role !== 'tower') this.fillYard(l, this.rng.fork(l.id))
    for (const l of this.t.lots) if (l.role === 'home') this.layGarden(l, this.rng.fork(`garden:${l.id}`))
    this.fillShore()
    this.raiseWalls()
    this.layFields()
  }

  // --- standing things up ---

  /** Stand a prop somewhere, unless something is in the way. */
  private put(
    p: { prop: string; variant?: string },
    at: Spot,
    yaw: number,
    o: { own?: Rect | null; kerb?: number; gap?: number; seed?: number } = {},
  ): boolean {
    const { t } = this
    const prop: TownProp = { prop: p.prop, variant: p.variant, x: at.x, z: at.z, yaw, seed: o.seed ?? 1 }
    const r = rectOf(at.x, at.z, yaw, sketchProp(prop).box)
    const reach = Math.hypot(r.hw, r.hd) + 1
    if (t.wet(r.x, r.z, reach - 0.6)) return false
    if (t.solids.some(r.x, r.z, reach, (s) => s !== o.own && touching(r, s, o.gap ?? 0.05))) return false
    // Streets may lose a little of their edge to a lamp or a cart. Paths from doors never do.
    if (t.lines.some(r.x, r.z, reach, (l) => segmentToRect(l.a, l.b, r) < l.half + (l.path ? 0.15 : -(o.kerb ?? -0.2)))) return false
    if (this.clutter.some(r.x, r.z, reach, (c) => touching(r, c, 0.12))) return false
    this.clutter.addRect(r, r)
    this.props.push(prop)
    return true
  }

  private fillYard(l: Lot, rng: Rng) {
    const { t } = this
    const { kind } = t
    const list = t.customs.work?.[l.role] ?? t.customs.yard ?? []
    const form = sketch(l.model)
    const own =
      [...t.solids.near(l.x, l.z, 2)].find(
        (r) => Math.hypot(r.x - rectOf(l.x, l.z, l.yaw, l.box).x, r.z - rectOf(l.x, l.z, l.yaw, l.box).z) < 0.01,
      ) ?? null
    for (const y of rng.shuffle([...list])) {
      if ((y.kinds && !y.kinds.includes(kind)) || !rng.chance(y.chance)) continue
      const n = y.count ? rng.int(...y.count) : 1
      if (y.where === 'yard') this.standInYard(l, y, n, rng)
      else if (y.where === 'street') this.standByStreet(l, y, rng)
      else this.leanOnWall(l, form, y, y.where, n, own, rng)
    }
  }

  private leanOnWall(l: Lot, form: Sketch, y: YardProp, where: 'side' | 'back' | 'front', n: number, own: Rect | null, rng: Rng) {
    const { box } = l
    const turn = ((y.turn ?? 0) * Math.PI) / 180
    const shape = rectOf(0, 0, turn, sketchProp({ prop: y.prop, variant: y.variant, seed: 1 }).box)
    // Half its width along the wall, and how far its back is behind its origin.
    const wide = Math.abs(shape.hw * shape.cos) + Math.abs(shape.hd * shape.sin)
    const back = shape.z + Math.abs(shape.hw * shape.sin) + Math.abs(shape.hd * shape.cos)
    const sides = where !== 'side' ? [where] : rng.chance(0.5) ? (['left', 'right'] as const) : (['right', 'left'] as const)
    for (const side of sides) {
      const [lo, hi] = side === 'left' || side === 'right' ? [box[1], box[3]] : [box[0], box[2]]
      for (let tries = 0; tries < 5; tries++) {
        let s = rng.range(lo + wide + 0.5, Math.max(lo + wide + 0.5, hi - wide - 0.5 - (n - 1) * wide * 2))
        if (side === 'front') s = turnedX(l) + rng.sign() * rng.range(1.1 + wide, 2 + wide)
        let stood = 0
        for (let i = 0; i < n; i++, s += wide * 2 + 0.12) {
          const wall = reachOf(form.colliders, side, s, wide)
          if (wall === null) break
          const off = wall + (side === 'left' || side === 'front' ? -1 : 1) * (back + 0.06)
          const [lx, lz, facing] =
            side === 'front'
              ? [s, off, 0]
              : side === 'back'
                ? [s, off, Math.PI]
                : side === 'left'
                  ? [off, s, Math.PI / 2]
                  : [off, s, -Math.PI / 2]
          if (!this.put(y, turned(l.x, l.z, l.yaw, lx, lz), l.yaw + facing + turn, { own })) break
          stood++
        }
        if (stood) return
      }
    }
  }

  private standInYard(l: Lot, y: YardProp, n: number, rng: Rng) {
    const { box } = l
    if (n > 4) {
      // Rows, as graves are.
      const [cols, gap] = [Math.ceil(Math.sqrt(n * 1.6)), 1.7]
      const flip = rng.sign()
      for (let i = 0; i < n; i++) {
        const lx = flip * (box[2] + 2.4 + Math.floor(i / cols) * 2.9)
        const lz = lerp(box[1], box[3], 0.55) + ((i % cols) - (cols - 1) / 2) * gap
        this.put(
          y,
          turned(l.x, l.z, l.yaw, lx + rng.range(-0.15, 0.15), lz + rng.range(-0.15, 0.15)),
          l.yaw + (flip * Math.PI) / 2 + rng.range(-0.09, 0.09),
          { seed: 1 + (i % 3) },
        )
      }
      return
    }
    for (let i = 0; i < n; i++)
      for (let tries = 0; tries < 6; tries++) {
        const behind = rng.chance(0.65)
        const lx = behind ? rng.range(box[0] - 1, box[2] + 1) : rng.sign() * rng.range(box[2] + 1.4, box[2] + 4.5)
        const lz = behind ? rng.range(box[3] + 1.8, box[3] + 6) : rng.range(box[1] + 1, box[3] + 2)
        const facing =
          y.turn === undefined
            ? rng.range(-0.5, 0.5) + (behind ? Math.PI : lx > 0 ? -Math.PI / 2 : Math.PI / 2)
            : (y.turn * Math.PI) / 180 + rng.range(-0.4, 0.4)
        if (this.put(y, turned(l.x, l.z, l.yaw, lx, lz), l.yaw + facing, { gap: 0.5 })) break
      }
  }

  private standByStreet(l: Lot, y: YardProp, rng: Rng) {
    const [dx, dz] = [l.way.x - l.door.x, l.way.z - l.door.z]
    const d = Math.hypot(dx, dz)
    if (d < 0.6) return
    const [ux, uz] = [dx / d, dz / d]
    const shape = rectOf(0, 0, ((y.turn ?? 0) * Math.PI) / 180, sketchProp({ prop: y.prop, variant: y.variant, seed: 1 }).box)
    const wide = Math.abs(shape.hw * shape.cos) + Math.abs(shape.hd * shape.sin)
    const side = rng.sign()
    for (const s of [side, -side])
      for (const back of [0.9, 1.6, 2.6]) {
        const at = { x: l.way.x - ux * back - uz * s * (wide + 1.1), z: l.way.z - uz * back + ux * s * (wide + 1.1) }
        if (this.put(y, at, yawOf(ux, uz) + ((y.turn ?? 0) * Math.PI) / 180, { kerb: 0.5 })) return
      }
  }

  // --- fences and gardens ---

  /** Sections in a row from `a` to `b`, stretched a little to come out even. They step aside for streets and paths. */
  private fence(prop: string, variant: string | undefined, a: Spot, b: Spot, skip: (x: number, z: number) => boolean = () => false) {
    const length = Math.hypot(b.x - a.x, b.z - a.z)
    if (length < 0.8) return
    const n = Math.max(1, Math.round(length / sectionOf(prop)))
    // Sections have their post on the +X end, and runs start with a post.
    const yaw = Math.atan2(b.z - a.z, a.x - b.x)
    for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n
      this.section(prop, variant, lerp(a.x, b.x, k), lerp(a.z, b.z, k), yaw, length / n, skip)
    }
  }
  private section(
    prop: string,
    variant: string | undefined,
    x: number,
    z: number,
    yaw: number,
    length: number,
    skip: (x: number, z: number) => boolean,
  ) {
    const { t } = this
    const r = rect(x, z, yaw, length, 0.3)
    if (skip(x, z) || t.wet(x, z)) return
    if (t.lines.some(x, z, length, (l) => segmentToRect(l.a, l.b, r) < l.half + 0.25)) return
    if (t.solids.some(x, z, length, (s) => touching(r, s, -0.1))) return
    this.clutter.addRect(r, r)
    this.props.push({ prop, variant, x, z, yaw, seed: 1 + (Math.abs(Math.round(x * 3 + z * 5)) % SEEDS), length })
  }

  private layGarden(l: Lot, rng: Rng) {
    const { t } = this
    const { gardens = 0, fences = [] } = t.customs
    if (!rng.chance(gardens)) return
    const { box } = l
    const width = clamp(box[2] - box[0] + rng.range(-1, 5), 6, 15)
    const shift = (box[0] + box[2]) / 2 + rng.range(-1.5, 1.5)
    const full = rng.range(8, 16)
    for (let deep = full; deep >= 5; deep -= 2.2) {
      const front = box[3] + 1.5
      const at = turned(l.x, l.z, l.yaw, shift, front + deep / 2)
      const r = rect(at.x, at.z, l.yaw, width, deep)
      if (this.t.away(at.x, at.z) > t.radius * 1.35 || t.relief(r) > 3.4) continue
      if (t.square && touching(r, t.squareRect(t.square), 0.6)) continue
      const reach = Math.hypot(r.hw, r.hd) + 1
      if (t.solids.some(r.x, r.z, reach, (s) => touching(r, s, 0.5))) continue
      if (t.lines.some(r.x, r.z, reach, (s) => segmentToRect(s.a, s.b, r) < s.half + 0.7)) continue
      if (this.clutter.some(r.x, r.z, reach, (c) => touching(r, c, 0.1))) continue
      this.gardens.push({ ...at, yaw: l.yaw, width: width - 1.2, depth: deep - 1.2, ground: 'crops' })
      if (fences.length) {
        const fence = rng.pick(fences)
        const variant = fence === 'picket-fence' ? rng.pick(['pointed', 'rounded']) : undefined
        const at4 = (lx: number, lz: number) => turned(l.x, l.z, l.yaw, shift + lx * (width / 2), lz)
        // Three sides, open toward the house.
        this.fence(fence, variant, at4(-1, front + deep), at4(-1, front - 0.4))
        this.fence(fence, variant, at4(1, front + deep), at4(-1, front + deep))
        this.fence(fence, variant, at4(1, front - 0.4), at4(1, front + deep))
      }
      t.solids.addRect(r, r)
      return
    }
  }

  // --- streets and the square ---

  private fillSquare() {
    const { t } = this
    const s = t.square
    if (!s) return
    const rng = this.rng.fork('square')
    const round = s.round > s.width * 0.4
    let middle = 0
    for (const c of t.customs.square ?? []) {
      if ((c.kinds && !c.kinds.includes(t.kind)) || t.people < (c.from ?? 0)) continue
      const n = Math.max(1, c.count ? rng.int(...c.count) : 1)
      for (let i = 0; i < n; i++)
        for (let tries = 0; tries < 10; tries++) {
          let [lx, lz] = [0, 0]
          let facing = 0
          if (c.where === 'middle') {
            // The first takes the middle. The rest stand around it.
            const [a, r] = [rng.range(0, Math.PI * 2), middle === 0 ? 0 : rng.range(2.2, 3.4) + tries * 0.25]
            ;[lx, lz] = [Math.cos(a) * r, Math.sin(a) * r]
            facing = middle === 0 ? 0 : yawOf(-lx, -lz)
          } else if (round) {
            const a = rng.range(0, Math.PI * 2)
            ;[lx, lz] = [Math.cos(a) * (s.width / 2 - 1.5), Math.sin(a) * (s.width / 2 - 1.5)]
            facing = yawOf(-lx, -lz)
          } else {
            // Along the back and the sides. The front is the street.
            const side = rng.int(0, 2)
            const [w, d] = [s.width / 2 - 1.4, s.depth / 2 - 1.4]
            ;[lx, lz] = side === 0 ? [rng.range(-w, w), d] : [side === 1 ? -w : w, rng.range(-d, d)]
            facing = side === 0 ? 0 : side === 1 ? -Math.PI / 2 : Math.PI / 2
          }
          if (
            !this.put(
              c,
              turned(s.x, s.z, s.yaw, lx, lz),
              s.yaw + facing + (c.where === 'middle' && middle === 0 ? 0 : rng.range(-0.25, 0.25)),
              { gap: 0.3 },
            )
          )
            continue
          if (c.where === 'middle') middle++
          break
        }
    }
  }

  private lineStreets() {
    const { t } = this
    for (const s of t.customs.street ?? []) {
      if (s.kinds && !s.kinds.includes(t.kind)) continue
      for (const w of t.ways) {
        if (w.rank > (t.kind === 'city' ? 1 : 0) || w.line.closed) continue
        let side = 1
        for (let d = s.every * 0.4; d < w.line.length; d += s.every, side = -side) {
          const p = w.line.pose(d, 6)
          if (t.away(p.x, p.z) > t.radius) continue
          const [nx, nz] = [-p.tz * side, p.tx * side]
          const off = w.width / 2 + 0.35
          this.put(s, { x: p.x + nx * off, z: p.z + nz * off }, yawOf(-nx, -nz), { kerb: 0.7 })
        }
      }
    }
  }

  /** A signpost, or whatever these people put where a road comes in. */
  private markEnds() {
    const { t } = this
    const main = t.ways.find((w) => w.rank === 0)
    if (!main || t.kind === 'farm') return
    for (const e of t.customs.ends ?? [])
      for (const [k, back] of [
        [0, 1],
        [1, -1],
      ] as const) {
        let d = k * main.line.length
        // Just past the last house.
        const last = Math.max(20, ...t.lots.map((l) => t.away(l.way.x, l.way.z)))
        while (d >= 0 && d <= main.line.length && t.away(main.line.point(d).x, main.line.point(d).z) > last + 9) d += back * 3
        const p = main.line.pose(d, 8)
        for (const side of [1, -1]) {
          const [nx, nz] = [-p.tz * side, p.tx * side]
          const off = main.width / 2 + 1
          if (this.put(e, { x: p.x + nx * off, z: p.z + nz * off }, yawOf(-p.tx * back, -p.tz * back))) break
        }
      }
  }

  private fillShore() {
    const { t } = this
    const l = t.landing
    if (!l) return
    const rng = this.rng.fork('shore')
    const { ground } = t
    let k = 0
    for (const s of t.customs.shore ?? []) {
      const boat = s.prop === 'canoe' || s.prop === 'rowboat'
      const { box } = sketchProp({ prop: s.prop, variant: s.variant, seed: 1 })
      const wide = (boat ? box[2] - box[0] : box[2] - box[0]) + 0.9
      const n = rng.int(...s.count)
      for (let i = 0, tries = 0; i < n && tries < n * 4; tries++, k++) {
        // Out from the landing, one side and then the other.
        const off = (k % 2 ? 1 : -1) * (Math.floor(k / 2) + 0.6) * (boat ? wide : wide * 0.8)
        const p = { x: l.x - l.dz * off, z: l.z + l.dx * off }
        // The shore wanders, so look for its edge from here.
        let d = 10
        while (d > -16 && ground.waterAt(p.x + l.dx * d, p.z + l.dz * d) !== null) d -= 0.5
        if (d >= 10 || d <= -16) continue
        const inland = d - (boat ? box[3] - box[1] : 0) / 2 - (boat ? rng.range(0.4, 1.3) : rng.range(6, 9))
        const at = { x: p.x + l.dx * inland, z: p.z + l.dz * inland }
        if (this.put(s, at, yawOf(l.dx, l.dz) + rng.range(-0.16, 0.16), { kerb: 0.4 })) i++
      }
    }
  }

  private raiseWalls() {
    const { t } = this
    for (const w of t.walls) {
      const prop = w.kind === 'timber' ? 'palisade' : w.kind === 'stone' || w.kind === 'brick' ? 'rampart' : null
      if (!prop) continue
      const line = new Line(w.ring, true)
      const n = Math.max(3, Math.round(line.length / sectionOf(prop)))
      for (let i = 0; i < n; i++) {
        const [a, b] = [line.point((i / n) * line.length), line.point(((i + 1) / n) * line.length)]
        const [x, z] = [(a.x + b.x) / 2, (a.z + b.z) / 2]
        if (w.gates.some((g) => Math.hypot(g.x - x, g.z - z) < g.width / 2 + sectionOf(prop) * 0.45)) continue
        if (t.wet(x, z)) continue
        let yaw = Math.atan2(b.z - a.z, a.x - b.x)
        // Its face is the outside.
        if (-Math.sin(yaw) * (x - t.middle.x) - Math.cos(yaw) * (z - t.middle.z) < 0) yaw += Math.PI
        this.props.push({
          prop,
          variant: w.kind === 'brick' ? 'brick' : undefined,
          x,
          z,
          yaw,
          seed: 1 + (i % SEEDS),
          length: Math.hypot(b.x - a.x, b.z - a.z),
        })
      }
    }
  }

  // --- fields ---

  /** Strips of plowed land and pasture, several side by side, along the lie of the land. */
  private layFields() {
    const { t } = this
    const custom = t.customs.fields
    const reach = fieldsOf(t.site, t.radius)
    if (!custom || reach <= t.radius || t.kind === 'castle' || t.kind === 'camp' || t.kind === 'ruin') return
    const rng = this.rng.fork('fields')
    const wall = t.walls[0] ? Math.max(...t.walls[0].ring.map((p) => t.away(p.x, p.z))) : 0
    // Right up to the last gardens, unless a wall is in between.
    const inner = Math.max(t.radius * 0.5, wall + 8)
    const taken = new Bins<Rect>(40)
    let left = clamp(Math.round(t.people / 4), 4, 60)
    const phase = rng.range(0, Math.PI * 2)
    for (let i = 0; i < 150 && left > 0; i++) {
      const a = phase + i * 2.39996
      const r = lerp(inner + 22, reach, (i + 0.5) / 150)
      const [x, z] = [t.middle.x + Math.cos(a) * r, t.middle.z + Math.sin(a) * r]
      const g = { x: (t.height(x + 20, z) - t.height(x - 20, z)) / 40, z: (t.height(x, z + 20) - t.height(x, z - 20)) / 40 }
      const near = t.nearestStreet(x, z)
      const p = near ? near.way.line.pose(near.way.line.nearest(x, z).s, 20) : { tx: 1, tz: 0 }
      // Plows follow the slope around where there is one, and the road where there isn't.
      const along = Math.hypot(g.x, g.z) > 0.05 ? yawOf(-g.z, g.x) : yawOf(p.tx, p.tz) + (rng.chance(0.4) ? Math.PI / 2 : 0)
      const yaw = along + rng.range(-0.12, 0.12)
      const [wide, deep] = [rng.range(13, 24), rng.range(44, 88)]
      const n = Math.min(left, rng.int(2, 5))
      let last: GroundKind | null = null
      for (let k = 0; k < n; k++) {
        const long = deep * rng.range(0.88, 1)
        const at = turned(x, z, yaw, (k - (n - 1) / 2) * (wide + 1.4), rng.range(-2, 2))
        const f = rect(at.x, at.z, yaw, wide, long)
        const size = Math.hypot(f.hw, f.hd)
        if (t.away(at.x, at.z) > reach || outsideRing(f, t.middle, inner) || t.relief(f, 4) > long * 0.17) continue
        if (taken.some(f.x, f.z, size + 2, (o) => touching(f, o, 1))) continue
        if (t.solids.some(f.x, f.z, size + 5, (o) => touching(f, o, 4))) continue
        if (t.lines.some(f.x, f.z, size + 3, (l) => segmentToRect(l.a, l.b, f) < l.half + 1.4)) continue
        const ground: GroundKind = rng.pick(custom.grounds.filter((q) => q !== last || custom.grounds.every((o) => o === q)))
        last = ground
        taken.addRect(f, f)
        this.fields.push({ ...at, yaw, width: wide, depth: long, ground })
        left--
        if (custom.fence && ground === 'meadow') {
          const [w, d] = [wide / 2 + 0.3, long / 2 + 0.3]
          const c = [
            turned(at.x, at.z, yaw, -w, -d),
            turned(at.x, at.z, yaw, w, -d),
            turned(at.x, at.z, yaw, w, d),
            turned(at.x, at.z, yaw, -w, d),
          ]
          const gap = rng.pick(c)
          for (let e = 0; e < 4; e++)
            this.fence(custom.fence, undefined, c[e], c[(e + 1) % 4], (px, pz) => Math.hypot(px - gap.x, pz - gap.z) < 3)
        }
        if (custom.stacks && ground !== 'crops' && rng.chance(0.6))
          for (let j = rng.int(1, 4); j > 0; j--)
            this.put(custom.stacks, turned(at.x, at.z, yaw, rng.range(-0.3, 0.3) * wide, rng.range(-0.42, 0.42) * long), rng.range(0, 6.3))
      }
    }
  }

  /** What grows between the houses: whatever grows in the open around here. */
  green(): GroundKind | null {
    const { t } = this
    if (!t.ground.kindAt) return null
    const count = new Map<GroundKind, number>()
    for (let i = 0; i < 36; i++) {
      const [a, r] = [i * 2.4, t.radius * lerp(1.05, 1.7, (i % 6) / 5)]
      const [x, z] = [t.middle.x + Math.cos(a) * r, t.middle.z + Math.sin(a) * r]
      if (t.ground.waterAt(x, z) !== null) continue
      const k = t.ground.kindAt(x, z)
      count.set(k, (count.get(k) ?? 0) + 1)
    }
    const ranked = [...count].sort((p, q) => q[1] - p[1])
    return ranked.find(([k]) => !covered.has(k))?.[0] ?? (ranked.length ? 'grass' : null)
  }
}

const outsideRing = (r: Rect, middle: Spot, inner: number) => {
  const p = nearestIn(r, middle)
  return Math.hypot(p.x - middle.x, p.z - middle.z) < inner && outside(r, middle.x, middle.z) < inner
}

/** Where the front door is along the front. */
const turnedX = (l: Lot) => {
  const [dx, dz] = [l.door.x - l.x, l.door.z - l.z]
  return dx * Math.cos(l.yaw) - dz * Math.sin(l.yaw)
}

const v = new Vector3()
const m = new Matrix4()
const q = new Quaternion()
const spans = new WeakMap<Collider, number[]>()
/** Least x, y, and z, then greatest, of a piece of collision. */
export function spanOf(c: Collider): number[] {
  let s = spans.get(c)
  if (s) return s
  m.makeRotationFromQuaternion(q.fromArray(c.quaternion))
  s = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  const { shape } = c
  const points: number[][] = []
  if (shape.kind === 'hull')
    for (let i = 0; i < shape.points.length; i += 3) points.push([shape.points[i], shape.points[i + 1], shape.points[i + 2]])
  else {
    const h =
      shape.kind === 'box'
        ? shape.half
        : shape.kind === 'cylinder'
          ? [shape.radius, shape.halfHeight, shape.radius]
          : shape.kind === 'capsule'
            ? [shape.radius, shape.halfHeight + shape.radius, shape.radius]
            : [0.5, 0.5, 0.5]
    for (let i = 0; i < 8; i++) points.push([i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]])
  }
  for (const p of points) {
    v.fromArray(p).applyMatrix4(m)
    for (const [k, o] of [v.x + c.position[0], v.y + c.position[1], v.z + c.position[2]].entries()) {
      s[k] = Math.min(s[k], o)
      s[k + 3] = Math.max(s[k + 3], o)
    }
  }
  spans.set(c, s)
  return s
}

/** How far a building reaches on one side, at a place along it, up to the height of a person. Null where there is no wall. */
function reachOf(colliders: readonly Collider[], side: 'front' | 'back' | 'left' | 'right', at: number, half: number): number | null {
  const [axis, along, sign] = side === 'front' ? [2, 0, -1] : side === 'back' ? [2, 0, 1] : side === 'left' ? [0, 2, -1] : [0, 2, 1]
  let best: number | null = null
  for (const c of colliders) {
    const s = spanOf(c)
    if (s[1] > 1.2 || s[4] < 0.25 || s[along] > at + half * 0.6 || s[along + 3] < at - half * 0.6) continue
    const d = sign > 0 ? s[axis + 3] : s[axis]
    if (best === null || d * sign > best * sign) best = d
  }
  return best
}
