import { clamp, hypot, lerp, Rng, smoothstep, TAU } from '@gf/core'
import { Vector3 } from 'three'
import { B, SIDES, type Side, sideSign } from '../bones.ts'
import type { Body } from './body.ts'
import type { HeadBuild } from './head.ts'
import { type MeshBuilder, mixRgb, mixSkin, type Paint, paint, rgb, type Skin, scaleRgb } from './mesh.ts'
import { reach } from './sdf.ts'
import { FEEL, type Sheet, type SheetFeel, type SheetSet, sheetSkin } from './sheet.ts'
import { AXES, blob, facing, strap } from './shell.ts'

export interface HairDef {
  color: string
  /** Color the ends fade to. */
  tips?: string
  /** Hair over the forehead. */
  bangs?: 'none' | 'fringe' | 'blunt' | 'swept' | 'parted' | 'curtain' | 'spiky' | 'long'
  /** Locks in front of the ears. */
  sides?: 'none' | 'short' | 'chin' | 'long'
  back?: 'none' | 'shaved' | 'cropped' | 'short' | 'spiky' | 'bob' | 'medium' | 'long'
  tie?:
    | 'none'
    | 'ponytail'
    | 'lowtail'
    | 'twintails'
    | 'bun'
    | 'lowbun'
    | 'twinbuns'
    | 'topknot'
    | 'braid'
    | 'twinbraids'
    | 'halfup'
    | 'crown'
  /** Length of loose hair and tails, as a multiple of what's usual for the style. */
  length?: number
  /** Fullness, 1 is normal. */
  volume?: number
  /** Waves, 0..1. */
  curl?: number
  /** Loose, uneven locks, 0..1. */
  messy?: number
  /** Where the hair parts: -1 far left, 0 center, 1 far right. */
  part?: number
  /** Color of ties and ribbons. */
  ribbon?: string
  /** Tie it with a bow. */
  bow?: boolean
  beard?: 'none' | 'stubble' | 'mustache' | 'goatee' | 'short' | 'full' | 'long' | 'sideburns'
  beardColor?: string
}

/** What a hat or hood leaves showing. */
export type HairCover = 'none' | 'top' | 'hood' | 'all'

const HEAD: Skin = [[B.head, 1]]
/** Center and radii of the skull, in head lengths. */
const C = new Vector3(0, 0.645, 0.05)
const R = { x: 0.345, y: 0.355, back: 0.4, front: 0.396 }
/** Distance from the crown down to the widest part of the skull, along its surface. */
const QUARTER = 0.585

interface LockOptions {
  /** Points from root to tip, in head lengths. */
  path: Vector3[]
  width: number
  thick: number
  skin: (t: number) => Skin
  /** 0 keeps its width to the end, 1 tapers evenly, 2 stays full and ends in a point. */
  taper?: number
  root?: number
  shade?: number
  /** Leave out the color of the tips, for locks that lie under others. */
  plain?: boolean
  /** Which way faces outward at each point. Defaults to away from the head. */
  out?: (p: Vector3, t: number) => Vector3
  blunt?: boolean
}

/** Shapes hair the way figure sculptors do: overlapping locks, each with a clear flow and a pointed tip. */
export class Stylist {
  private readonly mesh: MeshBuilder
  private readonly head: HeadBuild
  private readonly sheets: SheetSet
  private readonly detail: number
  private readonly rng: Rng
  /** How far out hair must be to clear the clothes at a height and angle, in meters from the body's axis. */
  private readonly clear: (y: number, a: number) => { x: number; z: number }
  /** What long hair lies on. */
  private readonly over: Sheet['over']
  private base: [number, number, number] = [0, 0, 0]
  private tip: [number, number, number] = [0, 0, 0]
  private vol = 1
  private curl = 0
  private messy = 0
  private lockId = 0
  private hatted = false
  /** How far down from the crown the hat's edge is. */
  private edge = 0.49
  /** Set while shaping locks that belong in front of the shoulders. */
  private forward = false
  private readonly shoulderY: number

  constructor(
    mesh: MeshBuilder,
    body: Body,
    head: HeadBuild,
    sheets: SheetSet,
    clear: (y: number, a: number) => { x: number; z: number },
    over: Sheet['over'] = [],
    detail = 1,
    seed: number | string = 1,
  ) {
    this.mesh = mesh
    this.head = head
    this.sheets = sheets
    this.clear = clear
    this.over = over
    this.detail = detail
    this.rng = new Rng(seed)
    this.shoulderY = body.joints[B.rightUpperArm].y + 0.03 * body.k
  }

  /** `edge` is the height of the hat's lower edge on the head, in head lengths. */
  build(h: HairDef, cover: HairCover = 'none', edge = 0.74) {
    this.edge = QUARTER + C.y - edge
    this.base = rgb(h.color)
    this.tip = h.tips ? rgb(h.tips) : mixRgb(this.base, [1, 1, 1], 0.05)
    this.vol = h.volume ?? 1
    this.curl = h.curl ?? 0
    this.messy = h.messy ?? 0.3
    this.hatted = cover === 'top'
    const tie = h.tie ?? 'none'
    const back = h.back ?? (tie === 'none' ? 'short' : 'none')
    const part = clamp(h.part ?? 0, -1, 1)
    const len = h.length ?? 1
    if (cover !== 'all' && back !== 'none')
      this.cap(back === 'shaved' ? 0.008 : back === 'cropped' ? 0.022 : 0.03, back === 'shaved' ? 0.88 : 0.84, back === 'shaved')
    else if (cover === 'hood' || (tie !== 'none' && cover !== 'all')) this.cap(0.02, 0.84)

    if (cover === 'none' || cover === 'top') {
      if (tie !== 'none') this.tied(h, tie, len, part, cover)
      switch (back) {
        case 'cropped':
          this.cropped()
          break
        case 'short':
          this.short(len)
          break
        case 'spiky':
          this.spiky(len)
          break
        case 'bob':
          this.curtain('hair', { drop: 0.5 * len, spread: 2.05, hug: 0.25, kick: -0.05, blunt: true, count: 13, inner: true })
          break
        case 'medium':
          this.curtain('hair', { drop: 0.95 * len, spread: 1.95, hug: 0.1, kick: 0.05, count: 13, inner: true })
          break
        case 'long':
          this.curtain('hair', { drop: 2.35 * len, spread: 1.85, hug: 0.05, kick: 0.04, count: 13, inner: true })
          break
      }
      if (cover !== 'top' && (back === 'short' || back === 'bob' || back === 'medium' || back === 'long')) this.crown(11, part)
    }
    if (cover === 'hood' && (back === 'long' || back === 'medium'))
      for (const s of SIDES) this.sideLock(s, 1.75 * Math.min(1.2, len), 0.2, 1.2, 0.1)
    const bangs = h.bangs ?? 'fringe'
    if (cover !== 'all' && bangs !== 'none') this.bangs(bangs, part, cover)
    const sides = h.sides ?? 'short'
    if (cover !== 'all' && sides !== 'none') {
      const drop = { short: 0.3, chin: 0.56, long: 0.98 }[sides]
      for (const s of SIDES) {
        // A hood leaves room only beside the cheeks.
        if (cover === 'hood') this.sideLock(s, drop, 0.12, 1.02, 0.02)
        else {
          this.sideLock(s, drop, 0.135, 1.27, 0.075)
          this.sideLock(s, drop * 0.72, 0.11, 1.52, 0.06)
        }
      }
    }
    if (h.beard && h.beard !== 'none' && h.beard !== 'stubble')
      this.beard(h.beard, h.beardColor ? rgb(h.beardColor) : scaleRgb(this.base, 0.86))
  }

  // --- placing locks ---

  /**
   * The outline hair drapes over. `d` is the distance down from the crown, in
   * head lengths. `hug` 1 follows the skull into the nape; 0 falls straight.
   */
  private drape(a: number, d: number, off: number, hug: number, out = new Vector3()): Vector3 {
    // Under a hat, hair lies flat until it comes out below.
    const lift = this.hatted ? off * smoothstep(this.edge - 0.07, this.edge + 0.17, d) : off
    const { scale, origin } = this.head
    if (d <= QUARTER) {
      const e = (1 - d / QUARTER) * Math.PI * 0.5
      const ce = Math.cos(e)
      const c = Math.cos(a)
      return out.set(Math.sin(a) * (R.x + lift) * ce, C.y + (R.y + lift) * Math.sin(e), C.z + c * ((c > 0 ? R.back : R.front) + lift) * ce)
    }
    const y = C.y - (d - QUARTER)
    const wy = y * scale + origin.y
    // Hair from the sides gathers behind the shoulders instead of lying across them.
    const q = Math.atan2(Math.sin(a), Math.cos(a))
    const fall = this.shoulderY
    const gather = Math.abs(q) < 2.1 && !this.forward ? smoothstep(fall + 0.09, fall - 0.01, wy) : 0
    const turned = q * lerp(1, 0.6, gather)
    const s = Math.sin(turned)
    const c = Math.cos(turned)
    const rz = c > 0 ? R.back : R.front
    // The back of the skull curves in to the neck.
    const nape = lerp(1, 0.52, smoothstep(C.y - 0.05, 0.22, y))
    const r = lerp(1, nape, hug * Math.max(0, c * 0.8 + 0.2))
    out.set(s * (R.x * r + lift), y, C.z + c * (rz * r + lift))
    // Past the neck, rest on the back or chest instead of passing through.
    const { x, z } = this.clear(wy, this.forward ? Math.PI : turned)
    if (x > 1e-4) {
      const across = Math.min(0.999, Math.abs(out.x) / ((x + 0.004) / scale))
      const need = ((Math.abs(z) / scale) * (1 - across ** 2.2) ** (1 / 2.2) + 0.02 + off * 0.35) * smoothstep(1.05, 0.8, across)
      const from = -origin.z / scale
      if (c > 0 && !this.forward) out.z = Math.max(out.z, from + need)
      else out.z = Math.min(out.z, from - need)
    }
    return out
  }

  /** Point on the skull in a direction from its center. */
  private onSkull(dir: Vector3, lift: number, out = new Vector3()): Vector3 {
    const n = dir.length() || 1
    const y = dir.y / n
    const d = y >= 0 ? QUARTER * (1 - Math.asin(y) / (Math.PI / 2)) : QUARTER - y * 0.46
    return this.drape(Math.atan2(dir.x, dir.z), d, lift, 1, out)
  }

  private toWorld(p: Vector3): Vector3 {
    return p.multiplyScalar(this.head.scale).add(this.head.origin)
  }

  private color(t: number, shade: number): Paint {
    const c = mixRgb(this.base, this.tip, smoothstep(0.35, 1, t))
    return paint(scaleRgb(c, shade * lerp(0.82, 1, smoothstep(0, 0.35, t))), {
      roughness: 0.46,
      pattern: 'hair',
      thin: 0.12 + 0.3 * smoothstep(0.6, 1, t),
    })
  }

  /** Draw one lock along a path. */
  private lock(o: LockOptions) {
    const { mesh } = this
    const n = o.path.length - 1
    const sides = this.detail >= 0.8 ? 7 : this.detail >= 0.45 ? 5 : 4
    const start = mesh.count
    const first = mesh.index.length
    const id = this.lockId++
    const T = new Vector3()
    const S = new Vector3()
    const N = new Vector3()
    const p = new Vector3()
    const taper = o.taper ?? 2
    const outs: Vector3[] = []
    /** 1 where the lock lies on the head, so that no sun gets under it. 0 where it hangs free. */
    const lying: number[] = []
    mesh.grid(
      sides,
      n,
      (u, t, _i, j) => {
        const c = o.path[j]
        T.subVectors(o.path[Math.min(n, j + 1)], o.path[Math.max(0, j - 1)]).normalize()
        if (o.out) N.copy(o.out(c, t))
        else N.set(c.x, c.y > C.y ? (c.y - C.y) * 1.2 : 0, c.z - C.z).normalize()
        S.crossVectors(T, N)
        if (S.lengthSq() < 1e-5) S.set(1, 0, 0)
        S.normalize()
        N.crossVectors(S, T).normalize()
        const root = lerp(o.root ?? 0.62, 1, smoothstep(0, 0.32, t))
        const end = o.blunt
          ? Math.sqrt(Math.max(0, 1 - Math.max(0, (t - 0.86) / 0.14) ** 2)) * 0.5 + 0.5 * (t < 1 ? 1 : 0)
          : taper === 0
            ? t < 1
              ? 1
              : 0
            : Math.max(0, 1 - t ** (0.8 + taper)) ** 0.86
        const w = o.width * root * end * 0.5
        const h = o.thick * root * Math.max(0, end) ** 0.75
        const q = u * TAU
        const cq = Math.cos(q)
        const sq = Math.sin(q)
        // A ridge on the outside and a shallow inside, so each lock catches light along its middle.
        const x = Math.sign(cq) * Math.abs(cq) ** 0.86 * w
        const y = sq > 0 ? sq ** 0.9 * h * 0.72 : sq * h * 0.3
        p.copy(c).addScaledVector(S, x).addScaledVector(N, y)
        outs.push(N.clone())
        const from = hypot(c.x / R.x, (c.y - C.y) / R.y, (c.z - C.z) / (c.z > C.z ? R.back : R.front))
        lying.push(1 - smoothstep(1.25, 1.6, from))
        const col = this.color(o.plain ? Math.min(t, 0.35) : t, (o.shade ?? 1) * (sq < -0.2 ? 0.6 : 1))
        return mesh.vertex(this.toWorld(p), u + id, t, col, o.skin(t))
      },
      true,
    )
    mesh.smooth(start, first)
    // Lean each normal toward the flow of the whole head, so light falls across the hair in broad shapes. The edges
    // of a lock that lies on the head lean most: on the head's dark side they'd face the sun, and draw bright lines.
    const nn = mesh.normal
    for (let i = start; i < mesh.count; i++) {
      const o3 = outs[i - start]
      const out = nn[i * 3] * o3.x + nn[i * 3 + 1] * o3.y + nn[i * 3 + 2] * o3.z
      const k = Math.max(out > -0.1 ? 0.42 : 0, 0.86 * lying[i - start] * (1 - clamp(out, 0, 1)))
      const x = lerp(nn[i * 3], o3.x, k)
      const y = lerp(nn[i * 3 + 1], o3.y, k)
      const z = lerp(nn[i * 3 + 2], o3.z, k)
      const l = hypot(x, y, z) || 1
      nn[i * 3] = x / l
      nn[i * 3 + 1] = y / l
      nn[i * 3 + 2] = z / l
      mesh.extra[i * 2] = -lying[i - start]
      mesh.extra[i * 2 + 1] = lerp(0.72, 1, smoothstep(0, 0.4, mesh.uv[i * 2 + 1]))
    }
  }

  private rows(n: number) {
    return Math.max(3, Math.round(n * lerp(0.55, 1, clamp(this.detail, 0, 1))))
  }

  /** A path over the head from one spot to another. */
  private flow(o: {
    a0: number
    d0: number
    a1: number
    d1: number
    off?: number
    hug?: number
    kick?: number
    rows?: number
    phase?: number
    sway?: number
  }): Vector3[] {
    const n = this.rows(o.rows ?? 9)
    const off = (o.off ?? 0.05) * this.vol
    const phase = o.phase ?? 0
    const long = o.d1 - o.d0
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n
      const d = lerp(o.d0, o.d1, t)
      // Turn early and then run straight, like combed hair.
      let a = lerp(o.a0, o.a1, 1 - (1 - t) ** 1.7)
      const wave = this.curl * smoothstep(0.2, 0.6, t)
      a += wave * 0.09 * Math.sin(d * 13 + phase)
      let lift = off * smoothstep(-0.12, 0.3, t) + (o.kick ?? 0) * t ** 3
      lift += wave * 0.035 * Math.cos(d * 13 + phase)
      const p = this.drape(a, d, lift, o.hug ?? 0)
      p.x += (o.sway ?? 0) * t * t * long
      return p
    })
  }

  // --- the parts of a hairstyle ---

  /** Close-fitting layer that hides the scalp. */
  private cap(off: number, shade: number, clean = false) {
    const { mesh } = this
    const start = mesh.count
    const first = mesh.index.length
    const p = new Vector3()
    const cols = Math.max(14, Math.round(34 * this.detail))
    const rows = Math.max(5, Math.round(12 * this.detail))
    mesh.grid(
      cols,
      rows,
      (u, v) => {
        const a = u * TAU
        const d = lerp(0.001, this.hairline(a), v)
        this.drape(a, d, off * smoothstep(1.06, 0.82, v) * lerp(1, 0.7, v), 1, p)
        const jag = v === 1 && !clean ? 0.012 * Math.sin(a * 23) : 0
        p.y += jag
        return mesh.vertex(this.toWorld(p), u * 14, v * 0.8, this.color(0.3, shade), HEAD)
      },
      true,
    )
    mesh.smooth(start, first)
  }

  /** Distance from the crown to the edge of the hair at each angle. */
  private hairline(a: number) {
    const f = Math.cos(a - Math.PI)
    const front = 0.45
    const temple = 0.62
    const ear = 0.8
    const nape = 1.02
    const s = Math.abs(Math.atan2(Math.sin(a - Math.PI), f))
    if (s < 0.95) return lerp(front, temple, smoothstep(0.35, 0.95, s))
    if (s < 1.5) return lerp(temple, ear, smoothstep(0.95, 1.3, s))
    return lerp(ear, nape, smoothstep(1.7, 2.3, s))
  }

  private wobble(k = 1) {
    return this.rng.range(-1, 1) * this.messy * k
  }

  private cropped() {
    const n = [5, 9, 12, 13]
    n.forEach((count, row) => {
      for (let i = 0; i < count; i++) {
        const a = ((i + (row % 2) * 0.5) / count) * TAU + this.wobble(0.15)
        const front = Math.max(0, -Math.cos(a))
        const d0 = 0.03 + row * 0.17
        const d1 = Math.min(this.hairline(a) + 0.02, d0 + 0.3 + this.wobble(0.04))
        if (d1 - d0 < 0.08) continue
        this.lock({
          path: this.flow({
            a0: a - 0.12,
            d0,
            a1: a + 0.1 + this.wobble(0.2),
            d1,
            off: 0.034,
            hug: 1,
            kick: 0.012 + front * 0.02,
            rows: 5,
          }),
          width: 0.19,
          thick: 0.045,
          skin: () => HEAD,
          shade: 0.92 + row * 0.02,
        })
      }
    })
  }

  private short(len: number) {
    const layers = [
      { count: 11, d0: 0.42, d1: 1.03, off: 0.04, shade: 0.7, w: 0.2 },
      { count: 9, d0: 0.24, d1: 0.93, off: 0.062, shade: 0.88, w: 0.225 },
      { count: 8, d0: 0.06, d1: 0.77, off: 0.082, shade: 1, w: 0.245 },
    ]
    for (const l of layers)
      for (let i = 0; i < l.count; i++) {
        const f = (i + 0.5) / l.count - 0.5
        const a = f * 3.75 + this.wobble(0.08)
        const back = Math.cos(a * 0.8)
        const d1 = QUARTER + (l.d1 - QUARTER) * lerp(0.72, 1.06, back) * len + this.wobble(0.05)
        if (this.hatted && l.d0 < 0.2) continue
        this.lock({
          path: this.flow({
            a0: a * 0.72,
            d0: this.hatted ? 0.42 : l.d0,
            a1: a + f * 0.12 + this.wobble(0.1),
            d1,
            off: l.off,
            hug: 0.95,
            kick: 0.03 + this.messy * 0.05 + this.wobble(0.03),
          }),
          width: l.w,
          thick: 0.062,
          skin: () => HEAD,
          shade: l.shade,
        })
      }
  }

  private spiky(len: number) {
    // Follows the head, then every lock breaks away from it with a flick.
    const layers = [
      { count: 9, d0: 0.46, d1: 0.98, off: 0.035, kick: 0.1, w: 0.25, shade: 0.76, up: -0.02 },
      { count: 9, d0: 0.3, d1: 0.86, off: 0.06, kick: 0.17, w: 0.28, shade: 0.88, up: 0.04 },
      { count: 8, d0: 0.14, d1: 0.7, off: 0.08, kick: 0.23, w: 0.3, shade: 0.96, up: 0.13 },
      { count: 5, d0: 0.0, d1: 0.5, off: 0.085, kick: 0.05, w: 0.3, shade: 1.02, up: 0.24 },
    ]
    layers.forEach((l, k) => {
      for (let i = 0; i < l.count; i++) {
        const f = (i + 0.5 + (k % 2) * 0.5) / l.count - 0.5
        const a = f * (k === 3 ? 3.4 : 4.3) + this.wobble(0.12)
        const lean = this.wobble(0.5) * 0.24
        const size = len * (1 + this.wobble(0.2))
        const path = this.flow({
          a0: a * 0.7,
          d0: l.d0,
          a1: a + lean,
          d1: l.d0 + (l.d1 - l.d0) * size,
          off: l.off,
          hug: 1,
          kick: l.kick * size * this.vol,
          rows: 10,
        })
        const n = path.length - 1
        path.forEach((p, j) => {
          const t = j / n
          p.y += l.up * size * t ** 2.6
          p.z += (k === 3 ? 0.16 : 0.05) * t ** 2
        })
        this.lock({ path, width: l.w, thick: 0.085, skin: () => HEAD, shade: l.shade, taper: 1.5, root: 0.8 })
      }
    })
  }

  /** Locks radiating from the top of the head, which hide where the other layers start. */
  private crown(count: number, part: number) {
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count - 0.5
      const a = f * 5
      this.lock({
        path: this.flow({
          a0: a * 0.62 + part * 0.25,
          d0: 0.0,
          a1: a + this.wobble(0.1),
          d1: 0.62 + 0.06 * Math.cos(a) + this.wobble(0.04),
          off: 0.09,
          hug: 1,
          kick: 0.012,
        }),
        width: 0.27,
        thick: 0.055,
        skin: () => HEAD,
        shade: 1.02,
        root: 0.55,
      })
    }
  }

  /** Hair hanging from the back and sides as one moving sheet, with locks laid along it. */
  private curtain(
    name: string,
    o: { drop: number; spread: number; hug: number; kick: number; count: number; blunt?: boolean; inner?: boolean; feel?: SheetFeel },
  ) {
    const start = QUARTER + 0.05
    const end = QUARTER + (C.y - 0.2) + o.drop
    const cols = o.drop > 0.7 ? 7 : 5
    const rows = clamp(Math.round((end - start) / 0.42), 1, 7)
    const angle = (c: number) => (c - 0.5) * 2 * o.spread
    const points: Vector3[] = []
    const off = 0.085 * this.vol
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c < cols; c++) points.push(this.toWorld(this.drape(angle(c / (cols - 1)), lerp(start, end, r / rows), off, o.hug)))
    const stiff = o.blunt ? 0.2 : 0
    const sheet = this.sheets.add({
      name,
      cols,
      rows,
      closed: false,
      points,
      anchor: Array.from({ length: cols }, () => HEAD),
      feel: o.feel ?? { ...FEEL.hair, hold: [FEEL.hair.hold[0] + stiff, FEEL.hair.hold[1] + stiff] },
      avoid: ['torso', 'arms', 'head', 'collar'],
      over: this.over,
    })
    const skinFor =
      (a: number, d0: number, d1: number) =>
      (t: number): Skin => {
        const d = lerp(d0, d1, t)
        const r = ((d - start) / (end - start)) * rows
        return mixSkin(HEAD, sheetSkin(sheet, (a / (2 * o.spread) + 0.5) * (cols - 1), r), smoothstep(-0.15, 0.55, r))
      }
    const long = this.rows(clamp(Math.round((end - 0.1) / 0.11), 9, 26))
    const layer = (count: number, d0: number, reach2: number, offset: number, width: number, shade: number, shift: number) => {
      for (let i = 0; i < count; i++) {
        const f = (i + 0.5 + shift) / count - 0.5
        const a = f * 2 * o.spread * 0.97
        const back = Math.cos(a * 0.55)
        const uneven = o.blunt ? 0 : (this.rng.range(-0.5, 0.4) * 0.16 + (i % 2 ? -0.05 : 0.05)) * (end - QUARTER)
        const d1 = QUARTER + (end - QUARTER) * reach2 * (o.blunt ? 1 : lerp(0.86, 1.02, back)) + uneven
        this.lock({
          path: this.flow({
            a0: a * 0.6,
            d0,
            a1: a + this.wobble(0.05),
            d1,
            off: offset,
            hug: o.hug,
            kick: o.kick + this.wobble(0.02),
            rows: long,
            phase: i * 1.7,
          }),
          width,
          thick: 0.07,
          skin: skinFor(a, d0, d1),
          shade,
          blunt: o.blunt,
          taper: 2.4,
        })
      }
    }
    if (o.inner) layer(o.count - 2, 0.42, 0.96, 0.05, 0.27, 0.68, 0)
    layer(o.count, this.hatted ? 0.4 : 0.16, 1, 0.092, 0.25, 0.96, 0)
    return sheet
  }

  private bangs(style: NonNullable<HairDef['bangs']>, part: number, cover: HairCover) {
    // A hat brim or hood hides the roots, so start lower.
    const top = cover === 'none' ? 0.06 : 0.36
    const lift = cover === 'none' ? 0.082 : 0.05
    const cols = 5
    const start = 0.42
    const end = 0.72
    const angle = (c: number) => Math.PI + (c - 0.5) * 2.5
    const points: Vector3[] = []
    for (let r = 0; r <= 1; r++)
      for (let c = 0; c < cols; c++) points.push(this.toWorld(this.drape(angle(c / (cols - 1)), r ? end : start, lift * this.vol, 0)))
    const sheet = this.sheets.add({
      name: 'bangs',
      cols,
      rows: 1,
      closed: false,
      points,
      anchor: Array.from({ length: cols }, () => HEAD),
      feel: { ...FEEL.hair, hold: [0.55, 0.5] },
      avoid: ['head'],
    })
    const skin =
      (a: number, d0: number, d1: number) =>
      (t: number): Skin =>
        mixSkin(
          HEAD,
          sheetSkin(sheet, ((a - Math.PI) / 2.5 + 0.5) * (cols - 1), 0.5),
          smoothstep(start - 0.05, end + 0.05, lerp(d0, d1, t)) * 0.9,
        )
    const add = (
      a0: number,
      a1: number,
      d1: number,
      width: number,
      o: { d0?: number; off?: number; kick?: number; sway?: number; shade?: number; blunt?: boolean } = {},
    ) => {
      const d0 = Math.max(top, o.d0 ?? top)
      this.lock({
        path: this.flow({
          a0: Math.PI + a0,
          d0,
          a1: Math.PI + a1,
          d1: d1 + this.wobble(0.025),
          off: o.off ?? lift,
          kick: o.kick ?? 0.012,
          sway: o.sway,
          rows: 10,
        }),
        width,
        thick: 0.062,
        skin: skin(Math.PI + a1, d0, d1),
        shade: o.shade,
        plain: o.shade !== undefined,
        blunt: o.blunt,
        root: 0.72,
      })
    }
    // Close the gap between the bangs and the hair behind them.
    for (const s of [-1, 1]) {
      add(s * 0.75, s * 1.36, QUARTER + C.y - 0.46, 0.24, { d0: 0.06, off: lift - 0.03, shade: 0.92, kick: -0.02 })
      add(s * 0.4, s * 1.1, QUARTER + C.y - 0.66, 0.25, { d0: 0.04, off: lift - 0.03, shade: 0.95, kick: -0.02 })
    }
    // `y` on the face to distance from the crown.
    const at = (y: number) => QUARTER + C.y - y
    const p = part * 0.55
    switch (style) {
      case 'fringe': {
        const tips = [0.4, 0.5, 0.56, 0.49, 0.56, 0.5, 0.4]
        tips.forEach((y, i) => {
          const f = i / (tips.length - 1) - 0.5
          add(p + f * 0.5, f * 2.2 + Math.sign(f) * 0.04, at(y), i === 3 ? 0.15 : 0.19, { off: lift - Math.abs(f) * 0.01, sway: f * 0.12 })
        })
        for (const f of [-0.33, -0.12, 0.12, 0.33])
          add(p + f * 0.5, f * 2.2, at(0.6), 0.2, { off: lift - 0.022, shade: 0.82, d0: top + 0.12 })
        break
      }
      case 'blunt': {
        for (let i = 0; i < 7; i++) {
          const f = i / 6 - 0.5
          add(p + f * 0.6, f * 2.15, at(0.565 - Math.abs(f) * 0.03), 0.2, { blunt: true, off: lift, kick: 0 })
        }
        for (const s of [-1, 1]) add(s * 0.55, s * 1.12, at(0.3), 0.14, { off: lift + 0.006 })
        break
      }
      case 'swept': {
        const dir = part >= 0 ? 1 : -1
        const from = dir * 0.62
        ;[
          [0.55, 0.36, 0.17],
          [0.2, 0.5, 0.19],
          [-0.12, 0.565, 0.2],
          [-0.42, 0.565, 0.2],
          [-0.76, 0.5, 0.19],
          [-1.04, 0.35, 0.18],
        ].forEach(([x, y, w], i) => {
          // Tips lean away from the middle, so none hangs across an eye.
          const sway = x > 0.4 ? -0.12 : x > -0.3 ? 0 : x > -0.8 ? 0.13 : 0.05
          add(from - dir * i * 0.04, dir * x - dir * 0.08, at(y), w, { off: lift + 0.012 - i * 0.003, sway: dir * sway })
        })
        for (const x of [0.1, -0.35, -0.75]) add(from, dir * x, at(0.6), 0.22, { off: lift - 0.02, shade: 0.82 })
        break
      }
      case 'parted':
      case 'curtain': {
        const long = style === 'curtain' ? 0.13 : 0
        // Swept outward from the part: over the end of the brow, then down past the outer corner of the eye.
        for (const s of [-1, 1]) {
          add(p + s * 0.05, p * 0.5 + s * 0.42, at(0.6 - long * 0.25), 0.17, { off: lift + 0.014, sway: -s * 0.17 })
          add(p + s * 0.09, p * 0.4 + s * 0.76, at(0.47 - long), 0.19, { off: lift + 0.01, sway: -s * 0.09 })
          add(p + s * 0.13, p * 0.2 + s * 1.0, at(0.36 - long), 0.19, { off: lift + 0.004, sway: -s * 0.05 })
          add(p + s * 0.13, p * 0.3 + s * 0.6, at(0.64), 0.24, { off: lift - 0.016, shade: 0.82 })
        }
        break
      }
      case 'spiky': {
        ;[
          [-0.98, 0.42],
          [-0.66, 0.47],
          [-0.36, 0.53],
          [-0.1, 0.45],
          [0.2, 0.55],
          [0.5, 0.46],
          [0.92, 0.4],
        ].forEach(([x, y], i) => {
          add(p + x * 0.3, x + (i % 2 ? 0.1 : -0.06), at(y), 0.17, {
            off: lift + (i % 2) * 0.012,
            kick: 0.05 + (i % 3) * 0.016,
            sway: x * 0.1 + 0.05,
          })
        })
        for (const x of [-0.5, 0, 0.5]) add(p + x * 0.4, x, at(0.62), 0.22, { off: lift - 0.02, shade: 0.8 })
        break
      }
      case 'long': {
        // Falls over one eye.
        const dir = part >= 0 ? 1 : -1
        ;[
          [0.98, 0.36, 0.17],
          [0.62, 0.48, 0.19],
          [0.28, 0.55, 0.18],
          [-0.12, 0.46, 0.2],
          [-0.42, 0.29, 0.22],
          [-0.7, 0.2, 0.22],
          [-1.0, 0.12, 0.18],
        ].forEach(([x, y, w], i) => {
          add(dir * 0.4 - dir * i * 0.05, dir * x, at(y), w, { off: lift + 0.01 + (i > 3 ? 0.012 : 0), sway: -dir * 0.1, kick: 0.02 })
        })
        for (const x of [0.4, 0, -0.5]) add(dir * 0.3, dir * x, at(0.6), 0.23, { off: lift - 0.018, shade: 0.8 })
        break
      }
    }
  }

  private sideLock(side: Side, drop: number, width: number, from: number, off: number) {
    const s = sideSign(side)
    this.forward = true
    const a = Math.PI - s * from
    const start = 0.55
    const end = QUARTER + 0.2 + drop
    const rows = clamp(Math.round((end - start) / 0.34), 1, 4)
    const points = Array.from({ length: rows + 1 }, (_, r) => this.toWorld(this.drape(a, lerp(start, end, r / rows), off * this.vol, 0)))
    const sheet = this.sheets.add({
      name: `side-${side}-${this.lockId}`,
      cols: 1,
      rows,
      closed: false,
      points,
      anchor: [HEAD],
      feel: { ...FEEL.hair, hold: [0.45, drop > 0.5 ? 0.12 : 0.3] },
      avoid: ['head', 'torso'],
    })
    const d0 = 0.24
    this.lock({
      path: this.flow({
        a0: a + s * 0.12,
        d0,
        a1: a,
        d1: end,
        off,
        rows: clamp(Math.round((end - d0) / 0.1), 8, 16),
        kick: -0.03,
        phase: from * 9 + s,
      }),
      width,
      thick: 0.055,
      skin: (t) => {
        const r = ((lerp(d0, end, t) - start) / (end - start)) * rows
        return mixSkin(HEAD, sheetSkin(sheet, 0, r), smoothstep(-0.1, 0.5, r))
      },
      taper: 1.8,
      root: 0.5,
    })
    this.forward = false
  }

  // --- tied hair ---

  /** Smooth locks drawn from the hairline to where the hair is tied. */
  private pulled(ties: Vector3[], o: { above?: number; count?: number } = {}) {
    // Dyed tips belong at the loose end, past the tie.
    const { tip } = this
    this.tip = mixRgb(this.base, [1, 1, 1], 0.05)
    this.pull(ties, o)
    this.tip = tip
  }
  private pull(ties: Vector3[], o: { above?: number; count?: number }) {
    const count = o.count ?? 24
    const dirs = ties.map((t) => t.clone().sub(C).normalize())
    const draw = (p0: Vector3, best: number, shade: number, width: number) => {
      const tie = dirs[best]
      // Hair from the front goes up and over the head, never around under the chin.
      const far = clamp((1 - p0.dot(tie)) * 0.62, 0, 1)
      const mid = p0
        .clone()
        .add(tie)
        .multiplyScalar(0.5)
        .add(new Vector3(p0.x * 0.55, 1, 0.1).multiplyScalar(far * 1.15 * (ties.length > 1 ? 0.4 : 1)))
      const n = this.rows(11)
      const q = new Vector3()
      const path = Array.from({ length: n + 1 }, (_, j) => {
        const t = j / n
        q.set(0, 0, 0)
          .addScaledVector(p0, (1 - t) ** 2)
          .addScaledVector(mid, 2 * t * (1 - t))
          .addScaledVector(tie, t * t)
        const p = this.onSkull(q, 0.042 * this.vol * Math.sin(Math.min(1, 0.12 + t * 1.6) * Math.PI * 0.5) + 0.012)
        return p.lerp(ties[best], smoothstep(0.84, 1, t))
      })
      this.lock({ path, width, thick: 0.042, skin: () => HEAD, shade, taper: 0.6, root: 0.3 })
    }
    for (let i = 0; i < count; i++) {
      const a = ((i + 0.5) / count) * TAU
      const edge = this.hairline(a) - 0.03
      if (o.above !== undefined && edge > o.above) continue
      const p0 = this.drape(a, edge, 0, 1).sub(C).normalize()
      let best = 0
      for (let k = 1; k < dirs.length; k++) if (dirs[k].distanceTo(p0) < dirs[best].distanceTo(p0)) best = k
      draw(p0, best, 0.93 + 0.07 * Math.sin(i * 2.4), 0.19)
    }
    if (ties.length < 2) return
    // Two ties need a parting: hair falls away from a line over the crown and down the back.
    const n = 9
    for (let i = 0; i < n; i++)
      for (const [k, tie] of dirs.entries()) {
        const s = Math.sign(tie.x)
        const e = lerp(-0.62, 2.0, i / (n - 1))
        draw(new Vector3(s * 0.06, Math.sin(e), Math.cos(e)).normalize(), k, 0.94 + 0.06 * Math.sin(i * 1.9), 0.2)
      }
  }

  private tied(h: HairDef, tie: NonNullable<HairDef['tie']>, len: number, part: number, cover: HairCover) {
    const low = cover === 'top'
    const color = h.ribbon ?? '#7a2f35'
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
    switch (tie) {
      case 'ponytail': {
        const t = low ? v(0, 0.42, 0.42) : v(0, 0.86, 0.42)
        this.pulled([t])
        this.tail('tail', t, v(0, 0.35, 0.94), 1.85 * len, 0.17, color, h.bow)
        break
      }
      case 'lowtail': {
        const t = v(0, 0.3, 0.33)
        this.pulled([t])
        this.tail('tail', t, v(0, -0.5, 0.86), 1.9 * len, 0.13, color, h.bow)
        break
      }
      case 'twintails': {
        const y = low ? 0.4 : 0.8
        const ties = SIDES.map((s) => v(sideSign(s) * (low ? 0.3 : 0.33), y, 0.2))
        this.pulled(ties, { count: 28 })
        for (const [i, t] of ties.entries())
          this.tail(`tail-${SIDES[i]}`, t, v(sideSign(SIDES[i]) * 0.9, 0.3, 0.3), 2.1 * len, 0.13, color, h.bow)
        break
      }
      case 'bun':
      case 'topknot': {
        const t = tie === 'bun' ? (low ? v(0, 0.38, 0.4) : v(0, 0.95, 0.32)) : v(0, 1.02, 0.12)
        this.pulled([t])
        const r = tie === 'bun' ? 0.17 : 0.105
        const dir = t.clone().sub(C).normalize()
        this.bun(t.clone().addScaledVector(dir, r * 0.62), r, dir)
        this.band(t.clone().addScaledVector(dir, 0.012), dir, tie === 'bun' ? 0.1 : 0.07, color)
        if (tie === 'topknot') this.tail('tail', t.clone().addScaledVector(dir, 0.16), v(0, 0.55, 0.8), 0.5 * len, 0.05, color, false, true)
        break
      }
      case 'lowbun': {
        const t = v(0, 0.33, 0.36)
        this.pulled([t])
        const dir = v(0, -0.25, 1).normalize()
        this.bun(t.clone().addScaledVector(dir, 0.1), 0.165, dir)
        this.band(t.clone().addScaledVector(dir, 0.01), dir, 0.1, color)
        break
      }
      case 'twinbuns': {
        const ties = SIDES.map((s) => v(sideSign(s) * 0.24, 0.94, 0.12))
        this.pulled(ties, { count: 28 })
        for (const t of ties) {
          const dir = t.clone().sub(C).normalize()
          this.bun(t.clone().addScaledVector(dir, 0.07), 0.125, dir)
          this.band(t, dir, 0.09, color)
        }
        break
      }
      case 'braid': {
        const t = v(0, 0.3, 0.33)
        this.pulled([t])
        this.braid('braid', t, v(0, -0.4, 0.9), 2.0 * len, 0.095, color, h.bow)
        break
      }
      case 'twinbraids': {
        const ties = SIDES.map((s) => v(sideSign(s) * 0.31, 0.24, 0.1))
        this.pulled(ties, { count: 28 })
        for (const [i, t] of ties.entries())
          this.braid(`braid-${SIDES[i]}`, t, v(sideSign(SIDES[i]) * 0.5, -0.8, -0.35), 1.5 * len, 0.078, color, h.bow)
        break
      }
      case 'halfup': {
        const t = v(0, 0.74, 0.46)
        this.curtain('hair', { drop: 1.9 * len, spread: 1.8, hug: 0.05, kick: 0.04, count: 12, inner: true })
        this.crown(7, part)
        this.pulled([t], { above: 0.7, count: 22 })
        this.tail('tail', t, v(0, 0.05, 1), 0.95 * len, 0.09, color, h.bow)
        break
      }
      case 'crown': {
        this.pulled([v(0, 0.55, 0.45)])
        // A braid worn around the head like a circlet.
        const n = 56
        const path = Array.from({ length: n + 1 }, (_, i) => {
          const a = (i / n) * TAU
          return this.drape(a, 0.47 + 0.1 * Math.cos(a), 0.075, 1)
        })
        this.plait(path, 0.062, 9, () => HEAD)
        break
      }
    }
  }

  /** Path of a tail: leaves the tie along `dir`, then gravity takes over. */
  private hang(from: Vector3, dir: Vector3, length: number, n: number): Vector3[] {
    const d = dir.clone().normalize()
    const p = from.clone()
    const step = length / n
    const v = d.clone()
    const path = [p.clone()]
    for (let i = 0; i < n; i++) {
      v.lerp(new Vector3(d.x * 0.1, -1, d.z * 0.07), 1 - Math.exp(-step * 4.2)).normalize()
      p.addScaledVector(v, step)
      // Rest against the back or chest.
      const { scale, origin } = this.head
      const { x, z } = this.clear(p.y * scale + origin.y, Math.atan2(p.x, p.z + origin.z / scale))
      if (x > 1e-4) {
        const across = Math.min(0.999, Math.abs(p.x) / ((x + 0.004) / scale))
        const need = ((Math.abs(z) + 0.02) / scale) * (1 - across ** 2.2) ** (1 / 2.2) * smoothstep(1.05, 0.8, across)
        const from2 = -origin.z / scale
        if (d.z > 0.1 ? p.z - from2 < need : p.z - from2 > -need) p.z = from2 + (d.z > 0.1 ? need : -need)
      }
      path.push(p.clone())
    }
    return path
  }

  private chain(name: string, path: Vector3[], feel: SheetFeel, cols = 1): { sheet: Sheet; skin: (t: number, c?: number) => Skin } {
    const n = path.length - 1
    const rows = clamp(Math.round(n / 3), 2, 7)
    const points: Vector3[] = []
    for (let r = 0; r <= rows; r++) {
      const f = (r / rows) * n
      const i = Math.min(n - 1, Math.floor(f))
      points.push(this.toWorld(path[i].clone().lerp(path[i + 1], f - i)))
    }
    // What hangs in front comes past the open side of a collar.
    const behind = path[n].z > path[0].z
    const sheet = this.sheets.add({
      name,
      cols,
      rows,
      closed: false,
      points,
      anchor: [HEAD],
      feel,
      avoid: behind ? ['torso', 'arms', 'head', 'collar'] : ['torso', 'arms', 'head'],
      over: this.over,
    })
    return { sheet, skin: (t) => mixSkin(HEAD, sheetSkin(sheet, 0, t * rows), smoothstep(0, 0.12, t)) }
  }

  private tail(name: string, tie: Vector3, dir: Vector3, length: number, radius: number, ribbon: string, bow = false, plain = false) {
    const n = this.rows(clamp(Math.round(length / 0.1), 7, 24))
    const center = this.hang(tie, dir, length, n)
    const { skin } = this.chain(name, center, FEEL.tail)
    const locks = radius < 0.07 ? 5 : 9
    const up = new Vector3()
    const side = new Vector3()
    const T = new Vector3()
    for (let i = -1; i < locks; i++) {
      const inner = i < 0
      const q = (i / locks) * TAU
      const reach2 = inner ? 1 : 1 - 0.14 * this.rng.float()
      const m = Math.round(n * reach2)
      const path = center.slice(0, m + 1).map((c, j) => {
        const t = j / m
        T.subVectors(center[Math.min(n, j + 1)], center[Math.max(0, j - 1)]).normalize()
        side.crossVectors(T, new Vector3(0, 0.02, 1)).normalize()
        if (side.lengthSq() < 0.5) side.set(1, 0, 0)
        up.crossVectors(side, T).normalize()
        // Swells past the tie, then narrows to a point.
        const r = inner ? 0 : radius * (0.34 + 0.66 * Math.sin(Math.min(1, t * 2.6) * Math.PI * 0.5)) * (1 - 0.72 * t ** 1.6) * this.vol
        const w = this.curl * 0.05 * Math.sin(t * 11 + i) * smoothstep(0.1, 0.4, t)
        const twist = q + t * 0.5
        return c
          .clone()
          .addScaledVector(side, Math.cos(twist) * r * 1.1 + w)
          .addScaledVector(up, Math.sin(twist) * r * 0.8)
      })
      this.lock({
        path,
        width: (inner ? 2.0 : 1.25) * radius * this.vol,
        thick: (inner ? 1.3 : 0.62) * radius * this.vol,
        skin: (t) => skin(t * reach2),
        shade: inner ? 0.7 : 0.9 + 0.12 * Math.max(0, Math.sin(q)),
        root: 0.5,
        taper: 1.9,
        out: (p, t) => {
          if (inner) return new Vector3(0, 0.1, 1)
          const c = center[Math.min(n, Math.round(t * m))]
          const o = p.clone().sub(c)
          return o.lengthSq() > 1e-6 ? o.normalize() : new Vector3(0, 0.1, 1)
        },
      })
    }
    const d = center[1].clone().sub(center[0]).normalize()
    if (!plain) this.band(tie.clone().addScaledVector(d, 0.015), d, radius * 0.62, ribbon)
    if (bow) this.bow(tie.clone().addScaledVector(d, 0.03), d, ribbon, name)
  }

  private band(at: Vector3, dir: Vector3, r: number, color: string) {
    const s = this.head.scale
    const x = new Vector3().crossVectors(dir, Math.abs(dir.y) > 0.8 ? AXES.z : AXES.y).normalize()
    const y = new Vector3().crossVectors(dir, x)
    const c = this.toWorld(at.clone())
    const path = Array.from({ length: 12 }, (_, i) => {
      const q = (i / 12) * TAU
      const out = x.clone().multiplyScalar(Math.cos(q)).addScaledVector(y, Math.sin(q))
      return { p: c.clone().addScaledVector(out, r * s), out, skin: HEAD }
    })
    strap(this.mesh, path, {
      width: 0.055 * s,
      thick: 0.03 * s,
      paint: paint(color, { roughness: 0.7, pattern: 'weave' }),
      closed: true,
      segments: 6,
    })
  }

  private bow(at: Vector3, dir: Vector3, color: string, name: string) {
    const s = this.head.scale
    const out = new Vector3(dir.x * 0.4, 0.35, dir.z * 0.5 + 0.5).normalize()
    const f = facing(out)
    const c = this.toWorld(at.clone()).addScaledVector(out, 0.075 * s)
    const cloth = paint(color, { roughness: 0.6, pattern: 'plain', thin: 0.3 })
    for (const k of [-1, 1]) {
      const n = 9
      const path = Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n
        const q = t * Math.PI
        // A loop out to the side and back.
        const x = k * Math.sin(q) * 0.2 * s
        const y = (Math.cos(q) * 0.05 + 0.02 * Math.sin(q)) * s
        return {
          p: c.clone().addScaledVector(f.x, x).addScaledVector(f.y, y),
          out: f.z.clone().addScaledVector(f.y, Math.cos(q)).normalize(),
          skin: HEAD,
        }
      })
      strap(this.mesh, path, {
        width: 0.12 * s,
        thick: 0.014 * s,
        paint: cloth,
        segments: 6,
        taper: (t) => 0.35 + 0.65 * Math.sin(t * Math.PI),
      })
      const start = c.clone()
      const end = new Vector3(k * 0.12, -0.42, 0.03).multiplyScalar(s)
      const pts = [start, start.clone().addScaledVector(end, 0.5), start.clone().add(end)]
      const sheet = this.sheets.add({
        name: `${name}-bow-${k}`,
        cols: 1,
        rows: 2,
        closed: false,
        points: pts,
        anchor: [HEAD],
        feel: FEEL.silk,
        avoid: ['head'],
      })
      const m = 7
      strap(
        this.mesh,
        Array.from({ length: m + 1 }, (_, i) => {
          const t = i / m
          return {
            p: start.clone().addScaledVector(end, t),
            out: f.z,
            skin: mixSkin(HEAD, sheetSkin(sheet, 0, t * 2), smoothstep(0, 0.2, t)),
          }
        }),
        { width: 0.085 * s, thick: 0.01 * s, paint: cloth, segments: 6, taper: (t) => 0.5 + 0.6 * t },
      )
    }
    blob(this.mesh, c, [0.035 * s, 0.045 * s, 0.03 * s], f, cloth, HEAD)
  }

  /** A coil of hair, with grooves that spiral in toward the middle. */
  private bun(at: Vector3, r: number, dir: Vector3) {
    const { mesh } = this
    const y = dir.clone().normalize()
    const x = new Vector3().crossVectors(y, Math.abs(y.y) > 0.8 ? AXES.z : AXES.y).normalize()
    const z = new Vector3().crossVectors(x, y)
    const start = mesh.count
    const first = mesh.index.length
    const id = this.lockId++
    const p = new Vector3()
    mesh.grid(
      Math.max(12, Math.round(40 * this.detail)),
      Math.max(7, Math.round(18 * this.detail)),
      (u, v) => {
        const q = u * TAU
        const e = (v - 0.5) * Math.PI * 0.99
        const strand = q * 1.5 + e * 3.2
        const groove = Math.abs(Math.sin(strand)) ** 0.55
        const rr = r * (0.88 + 0.13 * groove)
        const ce = Math.cos(e)
        p.copy(at)
          .addScaledVector(x, -Math.cos(q) * ce * rr)
          .addScaledVector(z, Math.sin(q) * ce * rr)
          .addScaledVector(y, Math.sin(e) * rr * 0.8)
        return mesh.vertex(this.toWorld(p), strand / Math.PI + id, 0.35 + 0.3 * groove, this.color(0.5, 0.72 + 0.28 * groove), HEAD)
      },
      true,
    )
    mesh.outward(start, first)
    mesh.smooth(start, first)
  }

  private braid(name: string, tie: Vector3, dir: Vector3, length: number, radius: number, ribbon: string, bow = false) {
    const n = Math.max(12, Math.round(length / 0.05))
    const center = this.hang(tie, dir, length, n)
    const { skin } = this.chain(
      name,
      center.filter((_, i) => i % 2 === 0),
      { ...FEEL.tail, hold: [0.3, 0.08], wind: 0.45 },
    )
    const end = Math.round(n * 0.86)
    this.plait(center.slice(0, end + 1), radius, Math.max(3, Math.round(length / (radius * 3.4))), (t) => skin(t * 0.86), 0.66)
    const d = center[1].clone().sub(center[0]).normalize()
    this.band(tie.clone().addScaledVector(d, 0.01), d, radius * 0.9, ribbon)
    // The loose end below the last tie.
    const c = center[end]
    const down = center[n].clone().sub(c)
    for (let i = 0; i < 5; i++) {
      const q = (i / 5) * TAU
      const o = new Vector3(Math.cos(q), 0, Math.sin(q))
      const m = 5
      const path = Array.from({ length: m + 1 }, (_, j) => {
        const t = j / m
        return c
          .clone()
          .addScaledVector(down, t * 1.15)
          .addScaledVector(o, radius * 0.6 * Math.sin(t * 2.4))
      })
      this.lock({ path, width: radius * 1.1, thick: radius * 0.6, skin: (t) => skin(0.86 + t * 0.14), out: () => o, root: 0.4 })
    }
    const s = this.head.scale
    const ring = Array.from({ length: 10 }, (_, i) => {
      const q = (i / 10) * TAU
      const out = new Vector3(Math.sin(q), 0, Math.cos(q))
      return { p: this.toWorld(c.clone()).addScaledVector(out, radius * 0.45 * s), out, skin: skin(0.86) }
    })
    strap(this.mesh, ring, {
      width: 0.07 * s,
      thick: 0.025 * s,
      paint: paint(ribbon, { roughness: 0.7, pattern: 'weave' }),
      closed: true,
      segments: 6,
    })
    if (bow) this.bow(tie.clone().addScaledVector(d, 0.02), d, ribbon, name)
  }

  /** Three strands woven along a path. */
  private plait(path: Vector3[], radius: number, turns: number, skin: (t: number) => Skin, shrink = 1) {
    const n = Math.max(path.length, turns * (this.detail > 0.6 ? 8 : 5))
    const at = (t: number, out: Vector3) => {
      const f = t * (path.length - 1)
      const i = Math.min(path.length - 2, Math.floor(f))
      return out.copy(path[i]).lerp(path[i + 1], f - i)
    }
    const c = new Vector3()
    const ahead = new Vector3()
    const T = new Vector3()
    for (let k = 0; k < 3; k++) {
      const outs: Vector3[] = []
      const strand = Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n
        at(t, c)
        T.subVectors(at(Math.min(1, t + 0.02), ahead), at(Math.max(0, t - 0.02), new Vector3())).normalize()
        const away = new Vector3(c.x, c.y > C.y ? (c.y - C.y) * 1.2 : 0, c.z - C.z).normalize()
        const S = new Vector3().crossVectors(T, away).normalize()
        const N = new Vector3().crossVectors(S, T).normalize()
        const q = (t * turns + k / 3) * TAU
        const r = radius * lerp(1, shrink, t)
        outs.push(N)
        return c
          .clone()
          .addScaledVector(S, Math.sin(q) * r * 0.72)
          .addScaledVector(N, Math.sin(q * 2) * r * 0.34)
      })
      this.lock({
        path: strand,
        width: radius * 1.35 * lerp(1, shrink, 0.5),
        thick: radius * 0.95,
        skin,
        taper: 0,
        root: 0.9,
        shade: 0.94 + k * 0.05,
        out: (_p, t) => outs[Math.round(t * n)],
      })
    }
  }

  // --- facial hair ---

  private beard(style: NonNullable<HairDef['beard']>, color: [number, number, number]) {
    const keep = [this.base, this.tip] as const
    this.base = color
    this.tip = mixRgb(color, [1, 1, 1], 0.06)
    const { sdf } = this.head
    const c = new Vector3(0, 0.3, -0.04)
    const on = (a: number, y: number, off: number) => {
      // The surface at this height, looking outward from the middle of the head.
      const dir = new Vector3(Math.sin(a), 0, Math.cos(a))
      const from = new Vector3(0, y, c.z)
      return from.addScaledVector(dir, reach(sdf, from, dir, 0.6) + off)
    }
    const jaw = (s: number) => {
      // s: 0 at the chin, ±1 below the ears.
      const k = Math.abs(s)
      return { a: Math.PI - s * 1.42, y: lerp(0.075, 0.33, k ** 1.4) }
    }
    const mustache = (size: number, droop: number) => {
      for (const s of [-1, 1])
        for (const [i, w] of [
          [0, 1],
          [1, 0.8],
        ]) {
          const n = 6
          const path = Array.from({ length: n + 1 }, (_, j) => {
            const t = j / n
            const p = on(
              Math.PI - s * (0.03 + t * (0.3 + 0.07 * i) * size),
              0.212 - i * 0.012 - droop * t * t * 0.09,
              0.016 + 0.006 * Math.sin(t * Math.PI),
            )
            return p
          })
          this.lock({
            path,
            width: 0.05 * w * size,
            thick: 0.034,
            skin: () => HEAD,
            out: () => new Vector3(0, 0, -1),
            root: 0.75,
            shade: 1 - i * 0.12,
          })
        }
    }
    const jawRow = (count: number, length: number, from: number, rise: number, w: number, shade: number, point: number) => {
      for (let i = 0; i < count; i++) {
        const s = ((i + 0.5) / count - 0.5) * 2 * from
        const { a, y } = jaw(s)
        const root = on(a, y + rise, 0.004)
        const near = 1 - Math.abs(s)
        const L = length * lerp(0.5, 1, near) * (1 + this.rng.range(-0.1, 0.1))
        const n = 6
        const outward = new Vector3(Math.sin(a), 0, Math.cos(a))
        const path = Array.from({ length: n + 1 }, (_, j) => {
          const t = j / n
          const p = root.clone().addScaledVector(outward, 0.03 * Math.sin(Math.min(1, t * 1.7) * Math.PI * 0.5))
          p.y -= t * (L + rise * 0.6)
          p.x *= 1 - point * t * t
          p.z -= 0.03 * t * near
          return p
        })
        this.lock({ path, width: w, thick: 0.05, skin: () => HEAD, out: () => outward, root: 0.75, shade })
      }
    }
    switch (style) {
      case 'mustache':
        mustache(1.15, 0.6)
        break
      case 'goatee':
        mustache(0.95, 0.8)
        jawRow(5, 0.12, 0.24, 0.035, 0.07, 1, 0.6)
        break
      case 'short':
        mustache(1, 1)
        jawRow(15, 0.06, 0.98, 0.06, 0.1, 0.86, 0.1)
        jawRow(13, 0.05, 0.98, 0.0, 0.1, 1, 0.1)
        break
      case 'full':
        mustache(1.15, 1)
        jawRow(15, 0.17, 0.98, 0.075, 0.11, 0.84, 0.35)
        jawRow(12, 0.18, 0.9, 0.015, 0.12, 1, 0.4)
        break
      case 'long':
        mustache(1.25, 1.6)
        jawRow(15, 0.42, 0.98, 0.075, 0.12, 0.84, 0.6)
        jawRow(11, 0.62, 0.72, 0.02, 0.13, 1, 0.72)
        break
      case 'sideburns':
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++) {
            const n = 5
            const path = Array.from({ length: n + 1 }, (_, j) =>
              on(Math.PI - s * (1.36 - i * 0.12 - 0.12 * (j / n)), lerp(0.5, 0.24, j / n), 0.014),
            )
            this.lock({ path, width: 0.08, thick: 0.035, skin: () => HEAD, root: 0.8 })
          }
        break
    }
    ;[this.base, this.tip] = keep
  }
}
