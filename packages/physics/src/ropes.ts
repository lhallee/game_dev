import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, lerp } from '@gf/core'
import { Vector3 } from 'three'
import { Grip, type Holder, type JointHost } from './joints.ts'
import { Layer } from './layers.ts'

export interface RopeEnd {
  /** What it's tied to. Leave out for the world. */
  on?: Holder
  /** Where, in the world. */
  at: Vector3
}

export interface RopeOptions {
  from: RopeEnd
  /** Leave out for a rope that hangs free. */
  to?: RopeEnd
  /** Meters. Default 3% more than the distance between the ends. */
  length?: number
  /** Half its thickness, in meters. Default 0.015. */
  radius?: number
  /** Chains are heavier, hang stiller, and look and sound like iron. Default `rope`. */
  kind?: 'rope' | 'chain'
  /** Newtons it holds before it snaps. Default unbreakable. */
  strength?: number
  /** Points it's made of. More bend tighter and cost more. Default one every 15 cm, up to 40. */
  points?: number
}

/** Where air moves. */
export type Breeze = (at: Vector3, out: Vector3) => Vector3

const SUBSTEPS = 6
const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const away = new Vector3()
const axis = new Vector3()
const air = new Vector3()
const DOWN = new Vector3(0, -1, 0)

/**
 * A rope or chain: a line of points that swings, sags, and lies on the ground.
 * Between two things that physics moves, the solver keeps them within its
 * length, so it can hold up a heavy weight without stretching.
 */
export class Rope {
  readonly kind: 'rope' | 'chain'
  readonly radius: number
  strength: number
  /** Meters. Shorten it to haul something up. */
  length: number
  /** World positions, three numbers for each point. */
  points: Float64Array
  /** The same, one step ago. Drawing blends between the two. */
  last: Float64Array
  from: Grip | null
  to: Grip | null
  /** Newtons pulling on it. 0 while it's slack. */
  tension = 0
  /** Nothing moves, so there's nothing to simulate or redraw. */
  resting = false
  gone = false
  /** Seconds it has been on fire, or 0. */
  burning = 0
  private readonly host: JointHost
  private was: Float64Array
  /** Height of the ground below each point, looked up a few at a time. */
  private floor: Float64Array
  private look = 0
  private still = 0
  private leash: RAPIER.ImpulseJoint | null = null
  /** The length that the leash was made for. */
  private tied = 0

  constructor(host: JointHost, o: RopeOptions, line?: { points: Float64Array; last: Float64Array; to: Grip | null; from: Grip | null }) {
    this.host = host
    this.kind = o.kind ?? 'rope'
    this.radius = o.radius ?? (this.kind === 'chain' ? 0.02 : 0.015)
    this.strength = o.strength ?? Number.POSITIVE_INFINITY
    if (line) {
      this.from = line.from
      this.to = line.to
      this.points = line.points
      this.last = line.last
      this.length = o.length as number
    } else {
      this.from = new Grip(host, o.from.on ?? null, o.from.at)
      this.to = o.to ? new Grip(host, o.to.on ?? null, o.to.at) : null
      const apart = o.to ? o.from.at.distanceTo(o.to.at) : 0
      this.length = Math.max(0.05, o.length ?? (o.to ? apart * 1.03 : 2))
      const n = clamp(Math.round(o.points ?? this.length / 0.15) + 1, 4, 41)
      this.points = new Float64Array(n * 3)
      // Start out hanging, so that it doesn't drop into place.
      const end = o.to?.at ?? a.copy(o.from.at).addScaledVector(DOWN, this.length)
      const sag = o.to ? Math.sqrt(Math.max(0, this.length ** 2 - apart ** 2) * 0.1875) : 0
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1)
        this.points[i * 3] = lerp(o.from.at.x, end.x, t)
        this.points[i * 3 + 1] = lerp(o.from.at.y, end.y, t) - 4 * sag * t * (1 - t)
        this.points[i * 3 + 2] = lerp(o.from.at.z, end.z, t)
      }
      this.last = this.points.slice()
      this.tie()
    }
    this.was = this.points.slice()
    this.floor = new Float64Array(this.count).fill(Number.NEGATIVE_INFINITY)
  }

  get count(): number {
    return this.points.length / 3
  }
  /** A place along it, from 0 at the start to 1 at the end. */
  at(t: number, out = new Vector3()): Vector3 {
    const { points: p } = this
    const x = clamp(t, 0, 1) * (this.count - 1)
    const i = Math.min(this.count - 2, Math.floor(x))
    const k = x - i
    return out.set(lerp(p[i * 3], p[i * 3 + 3], k), lerp(p[i * 3 + 1], p[i * 3 + 4], k), lerp(p[i * 3 + 2], p[i * 3 + 5], k))
  }
  /** The place along it that is closest to a point, from 0 to 1, and how far away that is. */
  nearest(to: Vector3): { t: number; distance: number } {
    const { points: p, count: n } = this
    let best = Number.POSITIVE_INFINITY
    let t = 0
    for (let i = 0; i < n - 1; i++) {
      a.fromArray(p, i * 3)
      b.fromArray(p, i * 3 + 3).sub(a)
      const k = clamp(air.subVectors(to, a).dot(b) / Math.max(1e-9, b.lengthSq()), 0, 1)
      const d = a.addScaledVector(b, k).distanceTo(to)
      if (d < best) {
        best = d
        t = (i + k) / (n - 1)
      }
    }
    return { t, distance: best }
  }

  /** Give every point near a place a push, in m/s. */
  push(at: Vector3, radius: number, by: (away: Vector3, k: number) => Vector3) {
    for (let i = 0; i < this.count; i++) {
      a.fromArray(this.points, i * 3).sub(at)
      const d = a.length()
      if (d > radius) continue
      const v = by(a, 1 - d / radius)
      const { fixedDt } = this.host.game.time
      this.was[i * 3] -= v.x * fixedDt
      this.was[i * 3 + 1] -= v.y * fixedDt
      this.was[i * 3 + 2] -= v.z * fixedDt
      this.wake()
    }
  }
  wake() {
    this.resting = false
    this.still = 0
  }

  // --- loads ---

  /** Two moving things on one rope: the solver keeps them no farther apart than its length. */
  private tie() {
    const { from, to, host } = this
    this.untie()
    if (!from || !to || !(from.rigid.isDynamic() || to.rigid.isDynamic())) return
    this.leash = host.physics.world.createImpulseJoint(RAPIER.JointData.rope(this.length, from.local, to.local), from.rigid, to.rigid, true)
    this.leash.setContactsEnabled(true)
    this.tied = this.length
  }
  private untie() {
    if (this.leash?.isValid()) this.host.physics.world.removeImpulseJoint(this.leash, true)
    this.leash = null
  }

  /** Let go of an end. */
  release(end: 'from' | 'to') {
    this[end]?.dispose()
    this[end] = null
    this.untie()
    this.wake()
  }

  /** @internal Ends move before the step. Returns false once both ends are lost and nothing is left to hold. */
  follow() {
    for (const end of ['from', 'to'] as const) {
      const grip = this[end]
      if (!grip) continue
      if (!grip.alive) this.release(end)
      else if (grip.follow()) this.wake()
    }
    if (!this.leash) return
    if (Math.abs(this.tied - this.length) > 1e-3) this.tie()
    this.from?.note()
    this.to?.note()
  }

  /** @internal Measure the pull. Returns true if it's more than it can take. */
  strained(gravity: number, dt: number): boolean {
    if (this.leash && this.from?.asleep && this.to?.asleep) return false
    this.tension = 0
    if (!this.leash || !this.from || !this.to) return false
    const pull = Math.max(this.from.load(gravity, dt), this.to.load(gravity, dt))
    if (this.from.at(a).distanceTo(this.to.at(b)) < this.length * 0.985) return false
    this.tension = pull
    return pull > this.strength
  }

  /**
   * Cut it at a place along its length, from 0 to 1. This keeps the first part,
   * and what's returned is the rest.
   */
  cut(t: number): Rope {
    const n = this.count
    const i = clamp(Math.round(t * (n - 1)), 1, n - 2)
    const share = i / (n - 1)
    const split = (data: Float64Array): [Float64Array, Float64Array] => [data.slice(0, (i + 1) * 3), data.slice(i * 3)]
    const [p0, p1] = split(this.points)
    const [l0, l1] = split(this.last)
    const [w0, w1] = split(this.was)
    this.untie()
    const rest = new Rope(
      this.host,
      { from: { at: a }, kind: this.kind, radius: this.radius, strength: this.strength, length: this.length * (1 - share) },
      { points: p1, last: l1, from: null, to: this.to },
    )
    rest.was = w1
    this.to = null
    this.length *= share
    this.points = p0
    this.last = l0
    this.was = w0
    this.floor = new Float64Array(this.count).fill(Number.NEGATIVE_INFINITY)
    this.wake()
    return rest
  }

  // --- motion ---

  /** @internal */
  step(dt: number, gravity: number, breeze: Breeze | null) {
    const { points: p, last, from, to } = this
    // Pegs and bodies wake it when they move.
    const n = this.count
    if (this.resting) {
      if (from && this.moved(from, 0)) this.wake()
      if (to && this.moved(to, n - 1)) this.wake()
      if (this.resting) return
    }
    last.set(p)
    const { was } = this
    const h = dt / SUBSTEPS
    const rest = this.length / (n - 1)
    const heavy = this.kind === 'chain'
    // Air drags on rope far more than on iron.
    const drag = Math.exp(-dt * (heavy ? 0.5 : 1.1))
    if (from) from.at(a)
    else a.fromArray(p, 0)
    if (to) to.at(b)
    else b.fromArray(p, (n - 1) * 3)
    const [ax, ay, az, bx, by, bz] = [a.x, a.y, a.z, b.x, b.y, b.z]
    const [sx, sy, sz] = [p[0], p[1], p[2]]
    const e = (n - 1) * 3
    const [ex, ey, ez] = [p[e], p[e + 1], p[e + 2]]
    this.feelGround(!from || !to)
    // Points remember their path from step to step, which holds their speed.
    let fastest = 0
    for (let i = 0; i < p.length; i += 3) {
      if (breeze && i % 6 === 0) breeze(a.fromArray(p, i), air)
      else if (!breeze) air.set(0, 0, 0)
      const pull = 1 - Math.exp(-dt * (heavy ? 0.12 : 0.9))
      for (let k = 0; k < 3; k++) {
        let v = ((p[i + k] - was[i + k]) / dt) * drag
        v += (air.getComponent(k) - v) * (air.lengthSq() > 0.01 ? pull : 0)
        if (k === 1) v -= gravity * dt
        was[i + k] = p[i + k]
        speed[i + k] = clamp(v, -60, 60)
      }
    }
    for (let s = 1; s <= SUBSTEPS; s++) {
      for (let i = 0; i < p.length; i++) p[i] += speed[i] * h
      const t = s / SUBSTEPS
      const pin = () => {
        if (from) {
          p[0] = sx + (ax - sx) * t
          p[1] = sy + (ay - sy) * t
          p[2] = sz + (az - sz) * t
        }
        if (to) {
          p[e] = ex + (bx - ex) * t
          p[e + 1] = ey + (by - ey) * t
          p[e + 2] = ez + (bz - ez) * t
        }
      }
      pin()
      // There and back, so that neither end is favored.
      for (let i = 0; i < n - 1; i++) this.pull(i, rest, i === 0 && from !== null, i === n - 2 && to !== null)
      for (let i = n - 2; i >= 0; i--) this.pull(i, rest, i === 0 && from !== null, i === n - 2 && to !== null)
      if (from && to) this.straighten(rest)
      else if (from) this.reach(0, rest)
      else if (to) this.reach(n - 1, rest)
      this.rest(heavy)
    }
    for (let i = 0; i < p.length; i++) fastest = Math.max(fastest, Math.abs(p[i] - was[i]))
    this.still = fastest < 0.0012 && !(breeze && air.lengthSq() > 0.3) ? this.still + 1 : 0
    if (this.still > 40) this.resting = true
  }

  /**
   * Keep every point as near to both ends as the rope between allows. Neighbors
   * alone pass a hard pull along too slowly, and a taut chain would bow and stretch.
   */
  private straighten(rest: number) {
    const { points: p, count: n } = this
    a.fromArray(p, 0)
    b.fromArray(p, (n - 1) * 3)
    const d = a.distanceTo(b)
    const length = Math.max(rest * (n - 1), d)
    // With this much slack, the neighbors do better by themselves.
    if (d < length * 0.8) return
    for (let i = 1; i < n - 1; i++) {
      const s = (length * i) / (n - 1)
      const t = length - s
      c.fromArray(p, i * 3)
      const [r, q] = [c.distanceTo(a), c.distanceTo(b)]
      if (r <= s && q <= t) continue
      if (r > s)
        away
          .copy(c)
          .sub(a)
          .multiplyScalar(s / r)
          .add(a)
      else
        away
          .copy(c)
          .sub(b)
          .multiplyScalar(t / q)
          .add(b)
      if (r > s ? away.distanceTo(b) > t : away.distanceTo(a) > s) {
        // Too far from both: the nearest place that suits both is on the rim they share.
        axis.copy(b).sub(a).divideScalar(d)
        const along = (s * s - t * t + d * d) / (2 * d)
        c.sub(a).addScaledVector(axis, -c.dot(axis))
        c.setLength(Math.sqrt(Math.max(0, s * s - along * along)))
        away.copy(a).addScaledVector(axis, along).add(c)
      }
      away.toArray(p, i * 3)
    }
  }
  /** The same with one end free. */
  private reach(end: number, rest: number) {
    const { points: p, count: n } = this
    a.fromArray(p, end * 3)
    for (let i = 0; i < n; i++) {
      const most = Math.abs(i - end) * rest
      b.fromArray(p, i * 3).sub(a)
      if (b.lengthSq() > most * most)
        b.setLength(most)
          .add(a)
          .toArray(p, i * 3)
    }
  }

  /** Bring two neighbors within reach of each other. Rope pulls and never pushes. */
  private pull(i: number, rest: number, holdA: boolean, holdB: boolean) {
    const { points: p } = this
    const o = i * 3
    const dx = p[o + 3] - p[o]
    const dy = p[o + 4] - p[o + 1]
    const dz = p[o + 5] - p[o + 2]
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (d <= rest || d < 1e-9) return
    const k = (d - rest) / d / ((holdA ? 0 : 1) + (holdB ? 0 : 1) || 1)
    if (!holdA) {
      p[o] += dx * k
      p[o + 1] += dy * k
      p[o + 2] += dz * k
    }
    if (!holdB) {
      p[o + 3] -= dx * k
      p[o + 4] -= dy * k
      p[o + 5] -= dz * k
    }
  }

  /** Lie on the ground, and drag along it. */
  private rest(heavy: boolean) {
    const { points: p, was, floor, radius } = this
    const slip = heavy ? 0.35 : 0.5
    for (let i = 0; i < floor.length; i++) {
      const y = floor[i] + radius
      const o = i * 3
      if (p[o + 1] >= y) continue
      p[o + 1] = y
      was[o + 1] = Math.max(was[o + 1], y - 0.002)
      p[o] += (was[o] - p[o]) * slip
      p[o + 2] += (was[o + 2] - p[o + 2]) * slip
    }
  }

  private feelGround(loose: boolean) {
    const { floor, points: p, host } = this
    const many = loose ? 5 : 1
    for (let k = 0; k < many; k++) {
      const i = this.look++ % floor.length
      a.fromArray(p, i * 3)
      a.y += 0.6
      const hit = host.physics.raycast(a, DOWN, 3, { layers: Layer.terrain | Layer.static })
      floor[i] = hit && hit.normal.y > 0.4 ? hit.point.y : Number.NEGATIVE_INFINITY
    }
  }

  private moved(g: Grip, i: number): boolean {
    return g.at(a).distanceToSquared(b.fromArray(this.points, i * 3)) > 1e-6
  }

  /** @internal */
  dispose() {
    this.gone = true
    this.untie()
    this.from?.dispose()
    this.to?.dispose()
    this.from = this.to = null
  }
}
const speed = new Float64Array(41 * 3)
