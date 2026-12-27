import { type Element, type Entity, hash01 } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import type { DestructionService } from './destruction.ts'
import type { StructureNode } from './structure.ts'

/**
 *   attract   a singularity: tears pieces loose, reels them in, and keeps them in orbit
 *   vortex    a tornado: `at` is its foot, `strength` its wind speed
 *   gust      wind along `direction`
 *   repel     pushes everything away from the middle
 *   levitate  lifts loose things and lets them drift
 *   freeze    stops loose things in midair, and gives their speed back when it ends
 */
export type FieldKind = 'attract' | 'vortex' | 'gust' | 'repel' | 'levitate' | 'freeze'

export interface FieldOptions {
  kind: FieldKind
  at: Vector3
  radius: number
  /** Acceleration in m/s² for `attract`, `repel`, and `levitate`: 25 lifts stones, 60 reels them in fast. Wind speed in m/s for `gust` and `vortex`: 60 strips roofs, 120 takes walls. */
  strength?: number
  /** Which way a gust blows. The axis that things circle for `attract` and `vortex`. */
  direction?: Vector3
  /** For `attract`: how far out things circle, in meters, and how fast, in m/s. */
  orbit?: number
  spin?: number
  /** Pieces it tears out of standing structures each second. 0 leaves buildings alone. */
  pull?: number
  /** The heaviest thing it can move, in kilograms. */
  maxMass?: number
  /** The most things it can hold at once. */
  hold?: number
  /** It ends by itself after this long, dropping what it holds. */
  seconds?: number
  element?: Element
  /** Credited with whatever the pieces hit. */
  source?: Entity | null
  seed?: number
}

export interface ReleaseOptions {
  /** Throw everything this way... */
  direction?: Vector3
  /** ...or at this point, allowing for gravity. */
  at?: Vector3
  /** Meters per second. */
  speed?: number
  /** How far shots stray, 0..1. */
  spread?: number
  /** Let go over this many seconds instead of all at once. Heavier pieces go last. */
  stagger?: number
}

/** Something a field can push: a cluster of broken pieces, or any loose entity with a `Body`. */
export interface Movable {
  readonly center: Vector3
  readonly velocity: Vector3
  readonly spin: Vector3
  readonly mass: number
  readonly radius: number
  readonly alive: boolean
  field: { drop(m: any): void } | null
  source: Entity | null
  thrown: number
  readonly seat: { ring: number; radius: number; tilt: number; speed: number; since: number }
  readonly body: {
    setGravityScale(k: number, wake: boolean): void
    setBodyType(t: number, wake: boolean): void
    enableCcd(on: boolean): void
  }
  setVelocity(v: Vector3): void
  setSpin(v: Vector3): void
}

const DYNAMIC = 0
const HELD_STILL = 3
/** Air is stronger in magic than in life; at true strength a tornado could never lift a stone. */
const DRAG = 0.5 * 1.2 * 1.2 * 5

const rel = new Vector3()
const want = new Vector3()
const n = new Vector3()
const out = new Vector3()
const side = new Vector3()
const air = new Vector3()
const turn = new Quaternion()

export class Field {
  readonly kind: FieldKind
  readonly at = new Vector3()
  radius: number
  strength: number
  readonly direction = new Vector3(0, 1, 0)
  orbit: number
  spin: number
  pull: number
  maxMass: number
  hold: number
  seconds: number
  readonly element: Element
  readonly source: Entity | null
  readonly seed: number
  /** Everything it holds or pushes right now. */
  readonly held: Movable[] = []
  age = 0
  alive = true
  private readonly owner: DestructionService
  private readonly gripped: { node: StructureNode; t: number; need: number }[] = []
  private readonly leaving: { m: Movable; t: number; velocity: Vector3 }[] = []
  private readonly frozen = new Map<Movable, { velocity: Vector3; spin: Vector3 }>()
  private owed = 0
  private letting = false
  private count = 0

  constructor(owner: DestructionService, o: FieldOptions) {
    this.owner = owner
    this.kind = o.kind
    this.at.copy(o.at)
    this.radius = o.radius
    const windy = o.kind === 'gust' || o.kind === 'vortex'
    this.strength = o.strength ?? (windy ? 60 : 40)
    if (o.direction && o.direction.lengthSq() > 1e-8) this.direction.copy(o.direction).normalize()
    this.orbit = o.orbit ?? o.radius * 0.4
    this.spin = o.spin ?? 9
    this.pull = o.pull ?? { attract: 14, vortex: 16, gust: 24, repel: 0, levitate: 0, freeze: 0 }[o.kind]
    this.maxMass = o.maxMass ?? 2500
    this.hold = o.hold ?? Math.round(owner.limits.bodies * 0.7)
    this.seconds = o.seconds ?? (o.kind === 'gust' ? 0.8 : Infinity)
    this.element = o.element ?? (windy ? 'wind' : 'void')
    this.source = o.source ?? null
    this.seed = o.seed ?? 1
  }

  /** Move its middle. What it holds comes along. */
  move(p: Vector3): this {
    this.at.copy(p)
    return this
  }

  /** End it by throwing everything it holds. Without a direction or target, things keep the speed they have. */
  release(o: ReleaseOptions = {}): number {
    if (!this.alive) return 0
    const { speed = 38, spread = 0.12, stagger = 0.25 } = o
    const aim = o.direction && o.direction.lengthSq() > 1e-8 ? o.direction.clone().normalize() : null
    this.pull = 0
    this.loosen()
    const order = this.held.slice().sort((a, b) => a.mass - b.mass)
    order.forEach((m, i) => {
      const v = m.velocity.clone()
      const r = (k: number) => hash01(i, k, this.count, this.seed) * 2 - 1
      if (o.at) {
        const d = o.at.clone().sub(m.center)
        const far = Math.max(0.5, d.length())
        d.x += r(1) * spread * far
        d.y += r(2) * spread * far * 0.5
        d.z += r(3) * spread * far
        const time = far / speed
        v.copy(d).divideScalar(time)
        v.y += this.owner.gravity * time * 0.5
      } else if (aim) {
        v.copy(aim).multiplyScalar(speed * (0.92 + r(1) * 0.12))
        v.add(side.set(r(2), r(3), r(4)).multiplyScalar(speed * spread))
      }
      this.leaving.push({ m, t: (i / Math.max(1, order.length)) * stagger, velocity: v })
    })
    this.count++
    this.letting = true
    return order.length
  }

  /** End it now. Everything it holds falls. */
  stop() {
    if (!this.alive) return
    this.alive = false
    this.loosen()
    for (const m of this.held.slice()) this.free(m)
    this.leaving.length = 0
  }

  /** @internal The thing no longer exists, or something else took it. */
  drop(m: Movable) {
    const i = this.held.indexOf(m)
    if (i >= 0) this.held.splice(i, 1)
    this.frozen.delete(m)
    m.field = null
    if (this.kind === 'attract' && m.alive) this.owner.hush(m, false)
  }

  private loosen() {
    for (const g of this.gripped) g.node.shake = 0
    this.gripped.length = 0
  }

  private free(m: Movable) {
    if (m.alive) {
      const was = this.frozen.get(m)
      if (was) {
        m.body.setBodyType(DYNAMIC, true)
        m.setVelocity(was.velocity)
        m.setSpin(was.spin)
      }
      m.body.setGravityScale(1, true)
    }
    this.drop(m)
  }

  /** @internal */
  step(dt: number) {
    if (!this.alive) return
    this.age += dt
    if (this.letting) {
      for (let i = this.leaving.length - 1; i >= 0; i--) {
        const l = this.leaving[i]
        l.t -= dt
        if (l.t > 0) continue
        this.leaving.splice(i, 1)
        if (!l.m.alive || l.m.field !== this) continue
        this.free(l.m)
        l.m.body.enableCcd(true)
        l.m.setVelocity(l.velocity)
        l.m.thrown = 2.5
        l.m.source = this.source
      }
      if (!this.leaving.length) {
        this.stop()
        return
      }
    } else if (this.age >= this.seconds) {
      this.stop()
      return
    }
    this.gather()
    if (this.pull > 0) this.pluck(dt)
    for (const m of this.held.slice()) {
      if (!m.alive) this.drop(m)
      else this.push(m, dt)
    }
  }

  /** Take hold of loose things that come within reach, and let go of ones that leave. */
  private gather() {
    const reach = this.kind === 'attract' || this.kind === 'freeze' ? this.radius : this.radius * 1.1
    for (const m of this.held.slice()) {
      const gone = this.distance(m.center) > reach * 1.6
      if (gone && this.kind !== 'attract') this.free(m)
    }
    if (this.letting) return
    for (const m of this.owner.movables(this.at, this.reach())) {
      if (this.held.length >= this.hold) break
      if (m.field || m.mass > this.maxMass || m.thrown > 0 || this.distance(m.center) > reach) continue
      m.field = this
      m.source = this.source ?? m.source
      this.held.push(m)
      const i = this.count++
      const h = (k: number) => hash01(i, k, 5, this.seed)
      m.seat.ring = Math.floor(h(1) * 3)
      // Small things swing wide and quick, large ones ride close in, so the big shapes stay readable.
      const weight = Math.min(1, m.radius / 1.1)
      m.seat.radius = this.orbit * (1.25 - 0.45 * weight) * (0.75 + 0.5 * h(2))
      m.seat.tilt = (h(3) - 0.5) * 0.35
      m.seat.speed = (0.8 + 0.4 * h(4)) * (1.15 - 0.35 * weight)
      m.seat.since = 0
      if (this.kind === 'freeze') {
        this.frozen.set(m, { velocity: m.velocity.clone(), spin: m.spin.clone() })
        m.setVelocity(out.set(0, 0, 0))
        m.setSpin(out)
        m.body.setBodyType(HELD_STILL, true)
      } else if (this.kind === 'attract' || this.kind === 'levitate') m.body.setGravityScale(0, true)
      // A crowded orbit would grind itself to gravel.
      if (this.kind === 'attract') this.owner.hush(m, true)
    }
  }

  private reach(): number {
    return this.kind === 'vortex' ? this.radius * 3 : this.radius * 1.2
  }

  /** Distance that matters for being inside. A vortex is a tall column, the rest are balls. */
  private distance(p: Vector3): number {
    rel.subVectors(p, this.at)
    if (this.kind !== 'vortex') return rel.length()
    const h = rel.dot(this.direction)
    if (h < -this.radius * 0.5 || h > this.radius * 3) return Infinity
    return rel.addScaledVector(this.direction, -h).length()
  }

  private push(m: Movable, dt: number) {
    m.seat.since += dt
    switch (this.kind) {
      case 'attract':
        return this.circle(m, dt)
      case 'levitate': {
        const lift =
          this.at.y +
          this.radius * (0.1 + 0.5 * m.seat.radius * (1 / Math.max(0.1, this.orbit))) +
          Math.sin(this.age * 1.3 + m.seat.tilt * 40) * 0.25
        want.set(m.velocity.x * 0.6, Math.max(-3, Math.min(4, (lift - m.center.y) * 1.6)), m.velocity.z * 0.6)
        this.steer(m, dt, this.strength)
        return m.setSpin(
          out
            .copy(m.spin)
            .multiplyScalar(1 - dt * 0.8)
            .addScaledVector(side.set(m.seat.tilt, m.seat.speed - 1, -m.seat.tilt), dt * 2),
        )
      }
      case 'repel': {
        rel.subVectors(m.center, this.at)
        const d = Math.max(0.3, rel.length())
        const k = Math.max(0, 1 - d / this.radius) * this.strength * dt
        return m.setVelocity(out.copy(m.velocity).addScaledVector(rel, k / d))
      }
      case 'gust':
      case 'vortex': {
        this.wind(m.center, air)
        want.subVectors(air, m.velocity)
        const v = want.length()
        const a = Math.min((DRAG * 1.2 * m.radius * m.radius * v * v) / m.mass, v / dt / 6)
        if (v > 1e-3) m.setVelocity(out.copy(m.velocity).addScaledVector(want, (a * dt) / v))
        return
      }
    }
  }

  /** Reel something in, then keep it on its own ring. */
  private circle(m: Movable, dt: number) {
    const { ring, radius: R, tilt, speed } = m.seat
    n.copy(this.direction).applyQuaternion(turn.setFromAxisAngle(side.set(1, 0, 0), [0.12, 0.62, -0.5][ring] + tilt))
    rel.subVectors(m.center, this.at)
    const far = rel.length()
    const h = rel.dot(n)
    out.copy(rel).addScaledVector(n, -h)
    const flat = Math.max(0.05, out.length())
    out.divideScalar(flat)
    side.crossVectors(n, out)
    const around = this.spin * speed * Math.sqrt(this.orbit / Math.max(0.3, R))
    want.copy(side).multiplyScalar(around)
    want.addScaledVector(out, (R - flat) * 3).addScaledVector(n, -h * 3)
    const outer = Math.min(1, Math.max(0, (far / R - 1.3) / 1.1))
    if (outer > 0) {
      const fall = Math.min(22, 2 + Math.sqrt(2 * this.strength * Math.max(0, far - R)) * 0.75)
      side.multiplyScalar(around * 0.6).addScaledVector(rel, -fall / far)
      want.lerp(side, outer)
    }
    this.steer(m, dt, this.strength * Math.min(1.4, (400 / m.mass) ** 0.25))
    // Tumble slowly while circling.
    side
      .set(hash01(m.seat.ring, Math.floor(R * 997), 1), hash01(ring, Math.floor(R * 997), 2), hash01(ring, Math.floor(R * 997), 3))
      .subScalar(0.5)
    out
      .copy(n)
      .multiplyScalar((around / Math.max(0.5, R)) * 0.7)
      .addScaledVector(side, 2.4 * speed)
    m.setSpin(side.copy(m.spin).lerp(out, Math.min(1, dt * 2.5)))
  }

  /** Change velocity toward `want`, by no more than `limit` m/s². */
  private steer(m: Movable, dt: number, limit: number) {
    want.sub(m.velocity)
    const need = want.length()
    const most = limit * dt * 1.6
    if (need > most) want.multiplyScalar(most / need)
    m.setVelocity(out.copy(m.velocity).add(want))
  }

  /** Air velocity at a point, for gusts and vortices. Particles and cloth can ask too. */
  wind(p: Vector3, to: Vector3): Vector3 {
    if (this.kind === 'gust') {
      const k = Math.max(0, 1 - (p.distanceTo(this.at) / this.radius) ** 4)
      return to.copy(this.direction).multiplyScalar(this.strength * k)
    }
    if (this.kind !== 'vortex') return to.set(0, 0, 0)
    rel.subVectors(p, this.at)
    const h = rel.dot(this.direction)
    out.copy(rel).addScaledVector(this.direction, -h)
    const d = Math.max(0.05, out.length())
    out.divideScalar(d)
    // The funnel opens with height.
    const core = this.radius * (0.4 + 0.25 * Math.max(0, h / this.radius))
    const x = d / core
    const around = (2 * x) / (1 + x * x)
    const top = Math.min(1, Math.max(0, h / (this.radius * 2.6)))
    const near = Math.max(0, 1 - (d / (this.radius * 1.5)) ** 3)
    side.crossVectors(this.direction, out)
    return to
      .copy(side)
      .multiplyScalar(this.strength * around * near)
      .addScaledVector(out, this.strength * near * (0.55 * top * top - 0.4 * (1 - top)))
      .addScaledVector(this.direction, this.strength * near * 0.62 * Math.exp(-((x * 0.7) ** 2)) * (1 - top * 0.7))
  }

  // --- taking structures apart ---

  private pluck(dt: number) {
    for (let i = this.gripped.length - 1; i >= 0; i--) {
      const g = this.gripped[i]
      const { node } = g
      g.t += dt
      const ready = g.t >= g.need
      const lost = node.state !== 'home' && node.state !== 'settled' && !(node.state === 'moving' && node.cluster?.nodes.length > 1)
      node.shake = lost || ready ? 0 : 0.35 + 0.65 * (g.t / g.need)
      if (!ready && !lost) continue
      this.gripped.splice(i, 1)
      if (lost) continue
      if (this.kind === 'attract') want.subVectors(this.at, node.position).setLength(Math.min(6, 2 + this.strength * 0.05))
      else this.wind(node.position, want).multiplyScalar(0.12)
      this.owner.tear(node, want, this.source)
    }
    this.owed = Math.min(8, this.owed + this.pull * dt)
    if (this.owed < 1) return
    const near = this.owner.nodesNear(this.at, this.reach())
    // Full: small pieces fall into the middle to make room for the next stone.
    if (this.kind === 'attract' && this.held.length + this.gripped.length >= this.hold) this.swallow(2)
    while (this.owed >= 1 && this.gripped.length < 32 && this.held.length + this.gripped.length < this.hold) {
      const node = this.pick(near)
      if (!node) break
      this.owed--
      let hard = 0
      for (const b of node.bonds) if (!b.broken) hard = Math.max(hard, node.structure.breakSpeed(b))
      const force = this.kind === 'attract' ? 6 + this.strength * 0.4 : this.strength * 0.4
      this.gripped.push({ node, t: 0, need: node.state === 'home' ? 0.16 + 0.5 * Math.min(4, hard / force) : 0.05 })
    }
  }

  private swallow(count: number) {
    for (let k = 0; k < count; k++) {
      let least: Movable | null = null
      for (const m of this.held) if (m.seat.since > 1 && m.mass < 300 && (!least || m.mass < least.mass)) least = m
      if (!least || !this.owner.consume(least, this.at)) return
    }
  }

  /** The easiest piece to take next: close to the middle, and with little holding it. */
  private pick(near: StructureNode[]): StructureNode | null {
    let best: StructureNode | null = null
    let low = Infinity
    const taken = this.gripped
    for (const node of near) {
      if (node.mass > this.maxMass || taken.some((g) => g.node === node)) continue
      const d = this.distance(node.position)
      if (d > this.radius + node.radius) continue
      let links = 0
      let hard = 0
      for (const b of node.bonds) {
        if (b.broken) continue
        links++
        hard = Math.max(hard, node.structure.breakSpeed(b))
      }
      let score: number
      if (this.kind === 'attract') score = d * (0.55 + 0.07 * links) * (0.8 + 0.4 * hash01(node.id, node.piece, 9, this.seed))
      else {
        const v = this.wind(node.position, air).length()
        const push = (DRAG * 1.2 * node.radius * node.radius * v * v) / node.mass
        if (push * 0.12 < hard || (node.state === 'settled' && push < 16)) continue
        score = (hard + 4) / push + d * 0.004
      }
      if (score < low) {
        low = score
        best = node
      }
    }
    return best
  }
}
