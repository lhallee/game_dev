import type { Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { Cast } from './cast.ts'
import { Construct } from './construct.ts'
import type { Payload } from './payload.ts'

export interface BoltOptions {
  /** Meters per second. */
  speed: number
  /** Thickness for hitting things, in meters. */
  radius?: number
  /** Seconds before it gives up. */
  life?: number
  /** Downward pull in m/s². */
  gravity?: number
  /** How fast it can turn toward its target, in degrees per second. */
  homing?: number
  /** Speed gained per second. */
  accel?: number
  /** Bodies it passes through before stopping. */
  pierce?: number
  /** Times it bounces off solid surfaces. */
  bounce?: number
  /** Thrown together in a fan this many degrees wide. */
  count?: number
  spread?: number
  /** Where it starts. `above` is over the caster's head. A function gets the number in the volley. */
  from?: 'hand' | 'above' | ((cast: Cast, index: number) => Vector3)
  /** Where it's headed. Leave out to follow the aim. */
  toward?: (cast: Cast, index: number) => Vector3
  /** What happens where it stops. */
  land?: Payload
  /** What happens to each body it passes through. Defaults to `land`. */
  pass?: Payload
  /** Applied to the ground below as it flies, every `trailEvery` meters. */
  trail?: Payload
  trailEvery?: number
  /** Breaks straight through a ward. Only one raised at the last moment turns it back. */
  unstoppable?: boolean
  /** Dress it: attach effects with `bolt.wear`. */
  look?: (bolt: Bolt) => void
}

const to = new Vector3()
const dir = new Vector3()
const aim = new Vector3()
const axis = new Vector3()

/** Something thrown. */
export class Bolt extends Construct {
  readonly kind = 'bolt'
  readonly o: BoltOptions
  readonly velocity = new Vector3()
  readonly radius: number
  target: Entity | null
  left: number
  /** Times it was turned back. */
  reflected = 0
  private readonly through = new Set<Entity>()
  private bounces: number
  private sinceTrail = 0

  constructor(cast: Cast, o: BoltOptions, at: Vector3, direction: Vector3) {
    super(cast, at)
    this.o = o
    this.radius = (o.radius ?? 0.12) * cast.scale
    this.velocity.copy(direction).multiplyScalar(o.speed * cast.mods.speed)
    this.target = cast.target
    this.left = o.life ?? 4
    this.bounces = o.bounce ?? 0
  }

  get direction(): Vector3 {
    return dir.copy(this.velocity).normalize()
  }

  step(dt: number) {
    const { magic, o, position, velocity } = this
    const k = dt * magic.timeAt(position, this.owner)
    this.age += k
    this.left -= k
    if (this.left <= 0) return this.finish(0.3)
    if (o.homing && this.target !== null) this.steer(o.homing, k)
    if (o.gravity) velocity.y -= o.gravity * k
    if (o.accel) velocity.addScaledVector(dir.copy(velocity).normalize(), o.accel * k)
    to.copy(position).addScaledVector(velocity, k)
    const length = velocity.length() * k
    if (length < 1e-6) return
    dir.copy(velocity).normalize()

    const ward = magic.wardAcross(position, to, this.owner, this.radius)
    const body = magic.bodyAcross(position, to, this.radius, this.owner, o.land?.everyone ?? false, this.through)
    const wall = magic.wallAcross(position, dir, length, this.radius)
    const first = Math.min(ward?.t ?? 2, body?.t ?? 2, wall?.t ?? 2)
    if (first > 1) {
      position.copy(to)
      this.leaveTrail(length)
      return
    }
    if (ward && ward.t === first) {
      position.addScaledVector(dir, length * ward.t)
      if (ward.ward.take(this, ward.at, ward.normal) === 'absorbed') this.finish(0.05)
      return
    }
    if (body && body.t === first) {
      position.copy(body.at)
      this.through.add(body.entity)
      const last = this.through.size > (o.pierce ?? 0)
      const p = last ? o.land : (o.pass ?? o.land)
      if (p)
        this.cast.land(p, body.at, {
          target: body.entity,
          direction: dir.clone(),
          normal: dir.clone().negate(),
          owner: this.owner,
          strength: this.strength,
          unstoppable: o.unstoppable,
        })
      if (last) this.finish(0.05)
      return
    }
    if (!wall) return
    position.copy(wall.at).addScaledVector(wall.normal, 0.02)
    if (this.bounces > 0) {
      this.bounces--
      velocity.addScaledVector(wall.normal, -2 * velocity.dot(wall.normal)).multiplyScalar(0.85)
      if (o.pass)
        this.cast.land(o.pass, wall.at, {
          direction: dir.clone(),
          normal: wall.normal,
          owner: this.owner,
          strength: this.strength,
          unstoppable: o.unstoppable,
        })
      return
    }
    if (o.land)
      this.cast.land(o.land, wall.at, {
        direction: dir.clone(),
        normal: wall.normal,
        owner: this.owner,
        strength: this.strength,
        unstoppable: o.unstoppable,
      })
    this.finish(0.05)
  }

  override view(alpha: number) {
    super.view(alpha)
    dir.copy(this.velocity).normalize()
    for (const fx of this.effects) if (fx.frameMode === 'flight') fx.aim(dir)
  }

  /** Send it back where it came from, stronger, and now belonging to whoever turned it. */
  turnBack(by: Entity, gain = 1.35) {
    const from = this.owner
    this.owner = by
    this.target = from
    this.reflected++
    this.strength *= gain
    this.left = Math.max(this.left, 2)
    this.through.clear()
    const b = this.magic.bodyOf(from)
    if (b) dir.set(b.x, b.y + b.height * 0.6, b.z).sub(this.position)
    else dir.copy(this.velocity).negate()
    this.velocity.copy(dir.normalize().multiplyScalar(this.velocity.length() * 1.2))
    if (this.o.gravity) this.velocity.y += this.o.gravity * 0.25
  }

  private steer(degrees: number, dt: number) {
    const b = this.magic.bodyOf(this.target as Entity)
    if (!b) {
      this.target = null
      return
    }
    aim.set(b.x, b.y + b.height * 0.55, b.z).sub(this.position)
    if (aim.lengthSq() < 0.04) return
    aim.normalize()
    const speed = this.velocity.length()
    dir.copy(this.velocity).divideScalar(speed)
    const angle = Math.acos(Math.max(-1, Math.min(1, dir.dot(aim))))
    if (angle < 1e-3) return
    axis.crossVectors(dir, aim)
    if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0)
    this.velocity.applyAxisAngle(axis.normalize(), Math.min(angle, (degrees * Math.PI * dt) / 180))
  }

  private leaveTrail(length: number) {
    const { trail, trailEvery = 1 } = this.o
    if (!trail) return
    this.sinceTrail += length
    if (this.sinceTrail < trailEvery) return
    this.sinceTrail = 0
    const p = this.position
    const ground = this.magic.surfaceAt(p.x, p.z, p.y)
    this.cast.land(trail, aim.set(p.x, ground, p.z), { direction: dir.clone(), owner: this.owner, strength: this.strength })
  }
}

/** Throw one or more bolts. */
export function throwBolts(cast: Cast, o: BoltOptions): Bolt[] {
  const n = o.count ?? 1
  const out: Bolt[] = []
  for (let i = 0; i < n; i++) {
    const at = typeof o.from === 'function' ? o.from(cast, i) : o.from === 'above' ? cast.above(1.2) : cast.hand()
    const d = new Vector3()
    if (o.toward) d.subVectors(o.toward(cast, i), at)
    else if (cast.spell.aim.at === 'ground' || cast.target !== null) d.subVectors(cast.target !== null ? cast.mark() : cast.point, at)
    else d.copy(cast.direction)
    if (d.lengthSq() < 1e-6) d.copy(cast.direction)
    const far = d.length()
    d.normalize()
    if (n > 1 && o.spread) d.applyAxisAngle(axis.set(0, 1, 0), ((i / (n - 1) - 0.5) * o.spread * Math.PI) / 180)
    // Anything that falls is thrown high enough to arrive.
    if (o.gravity && !o.toward) {
      const speed = o.speed * cast.mods.speed
      d.multiplyScalar(speed)
      d.y += Math.min(speed * 0.8, (o.gravity * Math.min(far, speed * 3)) / speed / 2)
      d.normalize()
    }
    const b = new Bolt(cast, o, at, d)
    out.push(cast.magic.place(b))
    o.look?.(b)
  }
  return out
}
