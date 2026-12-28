import { Rng } from '@gf/core'
import { Vector3 } from 'three'
import type { Triple } from '../particle-def.ts'
import type { ShapeOptions, StripKind } from '../shape.ts'
import type { StripLook, StripStyle, Strips } from '../strips.ts'
import { at as evalTrack, type Track } from '../track.ts'

const a = new Vector3()
const b = new Vector3()
const dir = new Vector3()
const view = new Vector3()
const side = new Vector3()

/** Pixels a line must cover to draw unbroken. Its bright core is about a quarter of that. */
const THINNEST = 5

/**
 * Draw a camera-facing line through points given as x, y, z, width. A line too
 * thin for the screen is widened and dimmed instead, so it doesn't break into
 * dots. `pixel` is the meters a pixel covers one meter away.
 */
export function drawLine(
  strips: Strips,
  pts: ArrayLike<number>,
  camera: Vector3,
  glow: number,
  erode: (t: number) => number,
  look: StripLook,
  width = 1,
  pixel = 0,
) {
  const n = pts.length / 4
  if (n < 2) return
  let u = 0
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, i - 1) * 4
    const q = Math.min(n - 1, i + 1) * 4
    const k = i * 4
    dir.set(pts[q] - pts[p], pts[q + 1] - pts[p + 1], pts[q + 2] - pts[p + 2])
    a.set(pts[k], pts[k + 1], pts[k + 2])
    view.subVectors(camera, a)
    side.crossVectors(dir, view)
    const l = side.length()
    const wide = pts[k + 3] * width
    const least = view.length() * pixel * THINNEST
    if (l > 1e-9) side.multiplyScalar((Math.max(wide, least) * 0.5) / l)
    else side.set(0, 0, 0)
    if (i > 0) u += Math.hypot(pts[k] - pts[k - 4], pts[k + 1] - pts[k - 3], pts[k + 2] - pts[k - 2])
    strips.rib(
      a.x - side.x,
      a.y - side.y,
      a.z - side.z,
      a.x + side.x,
      a.y + side.y,
      a.z + side.z,
      u,
      erode(i / (n - 1)),
      glow * (wide < least ? Math.max(0.3, wide / least) : 1),
      look,
      i === n - 1,
    )
  }
}

export interface BoltOptions extends ShapeOptions {
  /** End point, relative to the effect. Defaults to the effect's target. */
  to?: Triple
  /** Width of the glow around the core, in meters. */
  width?: Track
  /** How far it strays from a straight line, as a share of its length. */
  jag?: number
  /** Side branches off the main bolt. */
  branches?: number
  /** Seconds between new paths. The bolt holds still in between, which reads as a series of strikes. */
  hold?: number
  /** How many times it strikes before the last path fades. */
  strikes?: number
  /** Bend upward into an arc, as a share of its length. */
  arc?: number
}

interface BoltState {
  strike: number
  lines: Float64Array[]
}

/** @internal Seconds between new paths for players who asked for fewer flashes. More than three jumps a second can be dangerous. */
export const CALM = 0.6

/** Lightning: jagged, forked, and restruck along a new path a few times before it fades. */
export const bolt: StripKind<BoltOptions> = {
  name: 'bolt',
  defaults: {
    width: [
      [0, 1.5],
      [0.2, 1],
      [1, 0.25],
    ],
    jag: 0.16,
    branches: 5,
    hold: 0.055,
    strikes: 3,
    glow: [
      [0, 1.5],
      [0.15, 1],
      [1, 0.7],
    ],
    erode: [
      [0, 0],
      [0.45, 0],
      [1, 1, 'quadIn'],
    ],
  },
  draw(s, strips, at) {
    const { o } = s
    a.copy(at.position)
    if (o.to) s.fx.point(o.to, b)
    else if (s.fx.target) b.copy(s.fx.target)
    else b.set(0, -10, 0).multiplyScalar(at.scale).applyQuaternion(at.quaternion).add(a)
    const { steady } = s.fx.vfx
    const n = Math.floor(s.age / (steady ? CALM : (o.hold ?? 0.055)))
    const strike = o.life === undefined && s.endless ? n : steady ? 0 : Math.min(n, (o.strikes ?? 3) - 1)
    const st: BoltState = (s.state ??= { strike: -1, lines: [] })
    if (st.strike !== strike) {
      st.strike = strike
      st.lines = forkedPath(a, b, o, new Rng(Math.floor(s.seed * 1e6) + strike * 977))
    }
    // Alternate strikes are dimmer, which gives the flicker its rhythm.
    const beat = strike % 2 === 1 && !steady ? 0.6 : 1
    const erode = s.value(o.erode, 0)
    const width = s.value(o.width, 1) * at.scale
    const look: StripLook = { row: at.row, style: 'bolt', seed: s.seed, cover: o.cover ?? 0.15 }
    const fade = () => erode
    for (let i = 0; i < st.lines.length; i++)
      drawLine(strips, st.lines[i], at.camera, at.glow * at.alpha * beat * (i === 0 ? 1 : 0.75), fade, look, width, at.pixel)
  },
}

/** Midpoint-displaced path from p to q, with branches. Points are x, y, z, relative width. */
export function forkedPath(p: Vector3, q: Vector3, o: BoltOptions, rng: Rng): Float64Array[] {
  const length = p.distanceTo(q)
  const jag = o.jag ?? 0.16
  const lines: Float64Array[] = []
  const trunk = displaced(
    p,
    q,
    length * jag,
    Math.max(3, Math.min(7, Math.ceil(Math.log2(length / 0.35)))),
    rng,
    1,
    0.55,
    (o.arc ?? 0) * length,
  )
  lines.push(trunk)
  const count = o.branches ?? 5
  const n = trunk.length / 4
  const s = new Vector3()
  const e = new Vector3()
  const main = new Vector3().subVectors(q, p).normalize()
  for (let i = 0; i < count; i++) {
    const k = Math.min(n - 2, 1 + Math.floor(rng.range(0.08, 0.86) * n)) * 4
    s.set(trunk[k], trunk[k + 1], trunk[k + 2])
    // Branches lean forward along the strike, the way real ones do.
    e.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize().multiplyScalar(0.75).add(main).normalize()
    const reach = length * rng.range(0.1, 0.34)
    e.multiplyScalar(reach).add(s)
    const w = rng.range(0.22, 0.45)
    const line = displaced(s, e, reach * jag * 1.3, 4, rng, w, 0.05, 0)
    lines.push(line)
    if (rng.chance(0.45)) {
      const m = Math.floor(line.length / 8) * 4
      const s2 = new Vector3(line[m], line[m + 1], line[m + 2])
      const e2 = new Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1))
        .normalize()
        .multiplyScalar(0.8)
        .add(main)
        .normalize()
        .multiplyScalar(reach * 0.5)
        .add(s2)
      lines.push(displaced(s2, e2, reach * jag, 3, rng, w * 0.6, 0.03, 0))
    }
  }
  return lines
}

function displaced(p: Vector3, q: Vector3, amount: number, levels: number, rng: Rng, w0: number, w1: number, arc: number): Float64Array {
  let pts: number[][] = [
    [p.x, p.y, p.z],
    [q.x, q.y, q.z],
  ]
  let k = amount
  for (let l = 0; l < levels; l++) {
    const next: number[][] = [pts[0]]
    for (let i = 1; i < pts.length; i++) {
      const m = rng.range(0.38, 0.62)
      const [s, e] = [pts[i - 1], pts[i]]
      next.push(
        [
          s[0] + (e[0] - s[0]) * m + rng.range(-k, k),
          s[1] + (e[1] - s[1]) * m + rng.range(-k, k),
          s[2] + (e[2] - s[2]) * m + rng.range(-k, k),
        ],
        e,
      )
    }
    pts = next
    k *= 0.52
  }
  const out = new Float64Array(pts.length * 4)
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1)
    out[i * 4] = pts[i][0]
    out[i * 4 + 1] = pts[i][1] + Math.sin(t * Math.PI) * arc
    out[i * 4 + 2] = pts[i][2]
    out[i * 4 + 3] = (w0 + (w1 - w0) * t) * rng.range(0.75, 1.2)
  }
  return out
}

export interface TrailOptions extends ShapeOptions {
  /** Width in meters, over the trail's length from its head to its tail. */
  width?: Track
  /** Seconds before a point on the trail is gone. */
  linger?: number
  style?: StripStyle
  /**
   * The two edges of a blade, sampled each frame in absolute coordinates.
   * Without this, the trail follows the effect and faces the camera.
   */
  edges?: (base: Vector3, tip: Vector3) => void
  /** Sideways waves: how wide in meters, and how many per meter. */
  wave?: readonly [amount: number, frequency: number]
}

interface TrailState {
  /** Newest last. Each is base xyz, tip xyz, time, distance. */
  pts: number[][]
}

const tmpA = new Vector3()
const tmpB = new Vector3()

/** A ribbon through everywhere the effect has been. Smooth even when it moves meters between frames. */
export const trail: StripKind<TrailOptions> = {
  name: 'trail',
  defaults: {
    width: [
      [0, 0.3],
      [1, 0],
    ],
    linger: 0.35,
    style: 'silk',
    cover: 0.4,
    exit: 0.4,
  },
  draw(s, strips, at) {
    const { o } = s
    const linger = o.linger ?? 0.35
    const st: TrailState = (s.state ??= { pts: [] })
    const { pts } = st
    const leaving = s.life > 0.5 && s.endless
    if (!leaving) {
      if (o.edges) o.edges(tmpA, tmpB)
      else {
        tmpA.copy(at.position)
        if (o.wave) {
          const t = (pts.at(-1)?.[7] ?? 0) * o.wave[1] * Math.PI * 2 + s.seed * 6
          tmpA.x += Math.cos(t) * o.wave[0] * at.scale
          tmpA.y += Math.sin(t * 1.3) * o.wave[0] * at.scale
        }
        tmpB.copy(tmpA)
      }
      const p = pts.at(-1)
      const moved = p
        ? Math.hypot(tmpA.x - p[0], tmpA.y - p[1], tmpA.z - p[2]) + (o.edges ? Math.hypot(tmpB.x - p[3], tmpB.y - p[4], tmpB.z - p[5]) : 0)
        : 1
      if (moved > 1e-4) pts.push([tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z, s.age, (p?.[7] ?? 0) + moved])
    }
    while (pts.length > 0 && s.age - pts[0][6] > linger) pts.shift()
    if (pts.length < 2) return
    // Fill the gaps between frames with a curve, so a fast swing stays round.
    const total = pts.length - 1
    const steps = Math.min(8, Math.max(1, Math.ceil(28 / total)))
    const look: StripLook = { row: at.row, style: o.style ?? 'silk', seed: s.seed, cover: o.cover }
    const extra = s.value(o.erode, 0)
    const ribs: number[] = []
    for (let i = 0; i < total; i++) {
      const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(total, i + 2)]]
      const m = i === total - 1 ? steps + 1 : steps
      for (let j = 0; j < m; j++) {
        const t = j / steps
        for (let c = 0; c < 8; c++) ribs.push(c < 6 ? catmull(p0[c], p1[c], p2[c], p3[c], t) : p1[c] + (p2[c] - p1[c]) * t)
      }
    }
    const n = ribs.length / 8
    for (let i = 0; i < n; i++) {
      const k = i * 8
      const gone = Math.max(0, Math.min(1, (s.age - ribs[k + 6]) / linger))
      const fade = Math.max(gone, extra)
      a.set(ribs[k], ribs[k + 1], ribs[k + 2])
      b.set(ribs[k + 3], ribs[k + 4], ribs[k + 5])
      if (!o.edges) {
        const p = Math.max(0, i - 1) * 8
        const q = Math.min(n - 1, i + 1) * 8
        dir.set(ribs[q] - ribs[p], ribs[q + 1] - ribs[p + 1], ribs[q + 2] - ribs[p + 2])
        side.crossVectors(dir, view.subVectors(at.camera, a)).normalize()
        const w = trackAt(o.width, gone) * at.scale * 0.5
        b.copy(a).addScaledVector(side, w)
        a.addScaledVector(side, -w)
      }
      strips.rib(a.x, a.y, a.z, b.x, b.y, b.z, ribs[k + 7] / at.scale, fade, at.glow * at.alpha, look, i === n - 1)
    }
  },
}

const trackAt = (t: Track | undefined, x: number) => (t === undefined ? 0.3 : evalTrack(t, x))

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3)
}
