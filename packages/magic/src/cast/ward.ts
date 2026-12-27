import { tune } from '@gf/core'
import { Vector3 } from 'three'
import type { Beam } from './beam.ts'
import type { Bolt } from './bolt.ts'
import type { Cast } from './cast.ts'
import { Construct } from './construct.ts'
import type { Payload } from './payload.ts'

const feel = tune('magic.ward', {
  /** Extra time after the window closes in which a hit still counts, to cover reaction and frame delay. */
  grace: 0.03,
  /** Damage multiplier for whatever is turned back. */
  gain: 1.35,
})

export interface WardOptions {
  /** Meters from the caster. */
  radius: number
  /** Degrees it covers in front. 360 is a full dome. */
  arc?: number
  seconds: number
  /** Raised this recently, it turns attacks back instead of soaking them up. */
  perfect?: number
  /** Damage it can soak up before it shatters. */
  strength: number
  /** Stays where it was raised instead of following the caster. */
  fixed?: boolean
  /** Runs when something is turned back or soaked up. */
  onReflect?: (ward: Ward, at: Vector3) => void
  onAbsorb?: (ward: Ward, at: Vector3, amount: number) => void
  /** Applied around the caster if it shatters. */
  shatter?: Payload
  look?: (ward: Ward) => void
}

const rel = new Vector3()
const toward = new Vector3()

/** A shield against magic. Raised at the last moment, it sends attacks back. */
export class Ward extends Construct {
  readonly kind = 'ward'
  readonly o: WardOptions
  readonly radius: number
  readonly facing = new Vector3(0, 0, -1)
  /** Damage it can still soak up. */
  left: number
  private readonly most: number
  private seconds: number
  /** Beams first caught in the perfect window stay mirrored for as long as they last. */
  private readonly mirrored = new Set<Beam>()

  constructor(cast: Cast, o: WardOptions) {
    super(cast, cast.chest())
    this.o = o
    this.radius = o.radius * cast.scale
    this.left = this.most = o.strength * cast.power
    this.seconds = o.seconds * cast.mods.seconds
    this.facing.copy(cast.direction)
  }

  override view(alpha: number) {
    super.view(alpha)
    for (const fx of this.effects) fx.aim(this.facing)
  }

  /** Attacks landing now are turned back. */
  get perfect() {
    return this.age <= (this.o.perfect ?? 0) + feel.grace
  }
  /** What's left of it, 0..1. */
  get health() {
    return Math.max(0, this.left / this.most)
  }

  step(dt: number) {
    this.age += dt
    if (this.age >= this.seconds || !this.cast.alive) return this.finish(0.25)
    if (this.o.fixed) return
    this.cast.chest(this.position)
    if (this.cast.phase !== 'recover' || (this.o.arc ?? 360) < 360) {
      this.cast.look(this.facing)
    }
  }

  /**
   * Where a path from `a` to `b` meets it, or null. Only what comes from
   * outside is stopped. `radius` is the size of what's flying: something as
   * wide as a house touches the ward long before its middle gets there. `at` is
   * on the ward's surface.
   */
  crossing(a: Vector3, b: Vector3, radius = 0): { t: number; at: Vector3; normal: Vector3 } | null {
    rel.subVectors(a, this.position)
    toward.subVectors(b, a)
    const near = rel.lengthSq()
    if (near <= this.radius * this.radius) return null
    const reach = this.radius + radius
    const c = near - reach * reach
    const A = toward.lengthSq()
    const B = rel.dot(toward)
    const D = B * B - A * c
    if (A < 1e-12 || B >= 0 || D < 0) return null
    // Already touching and still coming counts as meeting it now.
    const t = c <= 0 ? 0 : (-B - Math.sqrt(D)) / A
    if (t < 0 || t > 1) return null
    const normal = new Vector3().copy(rel).addScaledVector(toward, t).normalize()
    const at = new Vector3().copy(this.position).addScaledVector(normal, this.radius)
    const arc = this.o.arc ?? 360
    if (arc < 360) {
      const flat = Math.hypot(this.facing.x, this.facing.z) * Math.hypot(normal.x, normal.z)
      const cos = flat < 1e-6 ? 1 : (this.facing.x * normal.x + this.facing.z * normal.z) / flat
      if (cos < Math.cos((arc * Math.PI) / 360)) return null
    }
    return { t, at, normal }
  }

  /** Does it stand between someone and a blow coming from `direction`? `from` is whoever is swinging. */
  shelters(b: { x: number; y: number; z: number; height: number }, direction: Vector3, from: { x: number; z: number } | null): boolean {
    const p = this.position
    if (Math.hypot(b.x - p.x, b.y + b.height * 0.5 - p.y, b.z - p.z) > this.radius) return false
    // Someone already inside isn't stopped by it.
    if (from && Math.hypot(from.x - p.x, from.z - p.z) < this.radius * 0.6) return false
    const arc = this.o.arc ?? 360
    if (arc >= 360) return true
    const x = from ? from.x - p.x : -direction.x
    const z = from ? from.z - p.z : -direction.z
    const flat = Math.hypot(this.facing.x, this.facing.z) * Math.hypot(x, z)
    return flat < 1e-6 || (this.facing.x * x + this.facing.z * z) / flat >= Math.cos((arc * Math.PI) / 360)
  }

  /** Meet a bolt. What can't be stopped goes straight through and breaks the ward, unless it was raised just in time. */
  take(b: Bolt, at: Vector3, normal: Vector3): 'reflected' | 'absorbed' | 'broken' {
    if (this.perfect) {
      b.turnBack(this.owner, feel.gain)
      b.position.copy(at).addScaledVector(normal, b.radius + 0.05)
      this.turn(at)
      return 'reflected'
    }
    if (b.o.unstoppable) {
      this.soak(this.left, at)
      return 'broken'
    }
    this.soak((b.o.land?.hit?.damage ?? 10) * b.cast.power * b.strength, at)
    return 'absorbed'
  }

  /** Meet a beam. Returns the direction it's sent back in, or null if it's only being soaked up. */
  takeBeam(b: Beam, at: Vector3, _normal: Vector3, seconds: number): Vector3 | null {
    if (this.perfect && !this.mirrored.has(b)) {
      this.mirrored.add(b)
      b.onEnd(() => this.mirrored.delete(b))
      this.turn(at)
    }
    if (this.mirrored.has(b)) {
      const from = this.magic.bodyOf(b.owner)
      return from ? new Vector3(from.x, from.y + from.height * 0.6, from.z).sub(at).normalize() : b.direction.clone().negate()
    }
    if (seconds > 0) this.soak((b.o.hit?.hit?.damage ?? 5) * b.cast.power * b.strength, at)
    return null
  }

  /** Meet a blow aimed at someone inside. Returns the share that gets through. */
  takeBlow(damage: number, at: Vector3): number {
    if (this.perfect) {
      this.turn(at)
      return 0
    }
    const over = damage - this.left
    this.soak(damage, at)
    return over > 0 ? over / damage : 0
  }

  /** Announce that something was turned back. */
  turn(at: Vector3) {
    this.magic.game.events.emit('magic:reflect', { entity: this.owner, at: at.clone() })
    this.o.onReflect?.(this, at)
  }

  private soak(amount: number, at: Vector3) {
    this.left -= amount
    this.o.onAbsorb?.(this, at, amount)
    if (this.left > 0) return
    if (this.o.shatter) this.cast.land(this.o.shatter, this.position)
    this.finish(0.1)
  }
}
