import type { Entity } from '@gf/core'
import { hypot } from '@gf/core'
import type { FieldKind, Field as StoneField } from '@gf/physics'
import { Vector3 } from 'three'
import type { Cast } from './cast.ts'
import { Construct } from './construct.ts'
import type { Payload } from './payload.ts'

/** Steady forces on whatever is inside, in m/s². People, crates, and rubble all feel them. */
export interface FieldForce {
  /** Toward the center. Negative pushes away. */
  pull?: number
  /** Around the center. */
  swirl?: number
  /** Upward. Gravity is 13.5, so more than that lifts. */
  lift?: number
  /** Speed at which everything settles while floating, per second. */
  drag?: number
}

/** How a field handles buildings, rubble, and anything loose. Needs the destruction module. */
export interface StoneForce {
  /** `attract` takes things apart and keeps them in orbit, `vortex` is a tornado, and so on. */
  kind: FieldKind
  /** Acceleration in m/s² to attract, repel, or levitate, or wind speed in m/s for a gust or vortex. 60 strips roofs and 120 takes walls. */
  strength: number
  /** Reach in meters, if it differs from the field's. */
  radius?: number
  /** Meters above the ground that everything gathers around. */
  lift?: number
  /** Pieces it tears out of standing buildings each second. */
  pull?: number
  orbit?: number
  spin?: number
  /** Most things held at once. */
  hold?: number
  /** Heaviest thing it can move, in kilograms. */
  maxMass?: number
}

export interface FieldOptions {
  radius: number
  /** Meters up from the ground. Defaults to twice the radius. */
  height?: number
  /** Leave out to last as long as the spell is channeled. */
  seconds?: number
  /** Seconds between applications of `payload`. */
  every?: number
  payload?: Payload
  /** Applied once to each body, as soon as it's inside. */
  touch?: Payload
  /** Seconds it takes to reach its full radius. */
  spread?: number
  force?: FieldForce
  stones?: StoneForce
  /** Time runs at this speed inside, for everyone but the caster's side. 0.2 is five times slower. */
  slow?: number
  /** Slows allies as well. */
  slowsAll?: boolean
  /** Moves toward the aimed point at this speed, in m/s. */
  follow?: number
  /** Stays on the caster. */
  worn?: boolean
  /** Also acts on the caster's own side. */
  everyone?: boolean
  at?: (cast: Cast) => Vector3
  /** Runs once for each body that comes inside. */
  onEnter?: (field: Field, e: Entity) => void
  onLeave?: (field: Field, e: Entity) => void
  onStep?: (field: Field, dt: number) => void
  look?: (field: Field) => void
}

const go = new Vector3()
const heart = new Vector3()

/** A place where a spell stays. */
export class Field extends Construct {
  readonly kind = 'field'
  readonly o: FieldOptions
  radius: number
  height: number
  /** Seconds left, or Infinity while channeled. */
  left: number
  readonly inside = new Set<Entity>()
  private readonly touched = new Set<Entity>()
  readonly velocity = new Vector3()
  /** The spell that made it, which may keep steering it. */
  readonly source: Cast
  /** Its grip on buildings and rubble, when there is one. */
  stones: StoneField | null = null
  private readonly full: number
  private wait: number

  constructor(cast: Cast, o: FieldOptions) {
    super(cast, o.at ? o.at(cast) : o.worn || cast.spell.aim.at === 'self' ? cast.feet() : cast.point)
    this.o = o
    this.source = cast
    this.full = o.radius * cast.scale
    this.radius = o.spread ? 0.01 : this.full
    this.height = (o.height ?? o.radius * 2) * cast.scale
    this.left = o.seconds === undefined ? Number.POSITIVE_INFINITY : o.seconds * cast.mods.seconds
    this.wait = 0
    if (o.stones) this.grip(o.stones)
  }

  /** Middle of what holds the stones. */
  get heart(): Vector3 {
    return heart.copy(this.position).setY(this.position.y + (this.o.stones?.lift ?? 0) * this.cast.scale)
  }

  private grip(s: StoneForce) {
    const { cast } = this
    this.stones =
      this.magic.destruction?.field({
        kind: s.kind,
        at: this.heart.clone(),
        radius: (s.radius ?? this.o.radius) * cast.scale,
        strength: s.strength * cast.mods.power ** 0.5,
        pull: s.pull === undefined ? undefined : s.pull * cast.scale,
        orbit: s.orbit === undefined ? undefined : s.orbit * cast.scale,
        spin: s.spin,
        hold: s.hold,
        maxMass: s.maxMass,
        element: cast.element,
        source: this.owner,
        seed: cast.rng.int(1, 1e6),
      }) ?? null
  }

  step(dt: number) {
    const { cast, magic, o, position } = this
    this.age += dt
    this.left -= dt
    if (this.left <= 0 || (o.seconds === undefined && !cast.channeling)) return this.finish(0.5)
    if (o.worn) cast.feet(position)
    else if (o.follow) this.travel(o.follow * cast.mods.speed, dt)
    // Fast at first, then slower, like a ring on water.
    if (o.spread) this.radius = this.full * (1 - (1 - Math.min(1, this.age / o.spread)) ** 2.2)
    if (o.worn || o.follow) this.stones?.move(this.heart)
    this.census()
    if (o.force) magic.forces.add(this)
    o.onStep?.(this, dt)
    if (!o.payload) return
    this.wait -= dt
    if (this.wait > 0) return
    this.wait += o.every ?? 0.5
    cast.land({ radius: this.radius / cast.scale, ...o.payload }, position, { owner: this.owner, strength: this.strength, direction: UP })
  }

  /** Is a point inside? */
  holds(p: { x: number; y: number; z: number }): boolean {
    const d = this.position
    return hypot(p.x - d.x, p.z - d.z) < this.radius && p.y > d.y - 2 && p.y < d.y + this.height
  }

  override finish(fade = 0.5) {
    if (this.done) return
    if (this.o.onLeave) for (const e of this.inside) this.o.onLeave(this, e)
    this.inside.clear()
    this.stones?.stop()
    super.finish(fade)
  }

  private travel(speed: number, dt: number) {
    const { magic, position, velocity } = this
    // A steered field answers to the latest aim, even after the casting itself is over.
    const to = magic.aimOf(this.source)
    go.subVectors(to, position).setY(0)
    const far = go.length()
    if (far > 0.05) go.multiplyScalar(Math.min(speed, far * 2) / far)
    velocity.lerp(go, 1 - Math.exp(-dt * 2.2))
    position.addScaledVector(velocity, dt)
    position.y = magic.surfaceAt(position.x, position.z, position.y + 1)
  }

  private census() {
    const { inside, magic, o } = this
    for (const e of inside) {
      const b = magic.bodyOf(e)
      if (b && this.holds(b)) continue
      inside.delete(e)
      o.onLeave?.(this, e)
    }
    for (const b of magic.bodies) {
      if (inside.has(b.entity) || !this.holds(b)) continue
      if (b.entity === this.owner && !o.everyone) continue
      if (!o.everyone && !magic.hostile(this.owner, b.entity)) continue
      inside.add(b.entity)
      if (o.touch && !this.touched.has(b.entity)) {
        this.touched.add(b.entity)
        go.set(b.x - this.position.x, 0, b.z - this.position.z)
        if (go.lengthSq() < 1e-6) go.set(0, 0, -1)
        this.cast.land(o.touch, new Vector3(b.x, b.y + b.height * 0.5, b.z), {
          target: b.entity,
          direction: go.normalize(),
          owner: this.owner,
          strength: this.strength,
        })
      }
      o.onEnter?.(this, b.entity)
    }
  }
}

const UP = new Vector3(0, 1, 0)

export interface WaveOptions {
  /** Meters from side to side. */
  width: number
  /** How far it travels. */
  length: number
  speed: number
  height?: number
  /** Meters behind the front that still count as being in it. */
  depth?: number
  /** To each body it reaches, once. */
  hit?: Payload
  /** To the ground under the front, every meter. */
  trail?: Payload
  /** Carries bodies along at this share of its speed. */
  carry?: number
  /** Where it starts. Defaults to in front of the caster. */
  from?: (cast: Cast) => Vector3
  onStep?: (wave: Wave, dt: number) => void
  look?: (wave: Wave) => void
}

/** A front that sweeps forward: water, ice, wind, a cutting edge. */
export class Wave extends Construct {
  readonly kind = 'wave'
  readonly o: WaveOptions
  readonly direction = new Vector3()
  readonly side = new Vector3()
  readonly width: number
  readonly height: number
  /** Meters travelled. */
  gone = 0
  readonly length: number
  readonly speed: number
  readonly struck = new Set<Entity>()
  private painted = 0

  constructor(cast: Cast, o: WaveOptions) {
    super(cast, o.from ? o.from(cast) : cast.feet())
    this.o = o
    this.width = o.width * cast.scale
    this.length = o.length * Math.sqrt(cast.scale)
    this.height = (o.height ?? 2) * cast.scale
    this.speed = o.speed * cast.mods.speed
    this.direction.copy(cast.direction).setY(0)
    if (this.direction.lengthSq() < 1e-6) this.direction.set(0, 0, -1)
    this.direction.normalize()
    this.side.set(-this.direction.z, 0, this.direction.x)
  }

  /** How far along it is, 0..1. */
  get progress() {
    return this.gone / this.length
  }

  step(dt: number) {
    const { cast, magic, o, position, direction, side } = this
    this.age += dt
    const d = this.speed * dt
    this.gone += d
    position.addScaledVector(direction, d)
    position.y = magic.surfaceAt(position.x, position.z, position.y + 1.5)
    const depth = Math.max(o.depth ?? 1.2, d * 1.5)
    for (const b of magic.bodies) {
      const rx = b.x - position.x
      const rz = b.z - position.z
      const ahead = rx * direction.x + rz * direction.z
      if (ahead > b.radius || ahead < -depth - b.radius) continue
      if (Math.abs(rx * side.x + rz * side.z) > this.width / 2 + b.radius) continue
      if (b.y > position.y + this.height || b.y + b.height < position.y - 1.5) continue
      if (!magic.hostile(this.owner, b.entity)) continue
      if (o.carry)
        magic.carry(
          b.entity,
          go
            .copy(direction)
            .multiplyScalar(this.speed * o.carry)
            .setY(1.2),
        )
      if (this.struck.has(b.entity)) continue
      this.struck.add(b.entity)
      if (o.hit)
        cast.land(o.hit, new Vector3(b.x, b.y + b.height * 0.5, b.z), {
          target: b.entity,
          direction: direction.clone(),
          owner: this.owner,
          strength: this.strength,
        })
    }
    if (o.trail) {
      const step = Math.max(1, (o.trail.markRadius ?? o.trail.radius ?? 1) * cast.scale)
      while (this.painted < this.gone) {
        const back = this.gone - this.painted
        const n = Math.max(1, Math.round(this.width / step))
        for (let i = 0; i < n; i++) {
          const s = ((i + 0.5) / n - 0.5) * this.width
          const p = new Vector3().copy(position).addScaledVector(direction, -back).addScaledVector(side, s)
          p.y = magic.surfaceAt(p.x, p.z, p.y + 1)
          cast.land(o.trail, p, { direction: direction.clone(), owner: this.owner, strength: this.strength })
        }
        this.painted += step
      }
    }
    o.onStep?.(this, dt)
    if (this.gone >= this.length) this.finish(0.4)
  }

  override view(alpha: number) {
    super.view(alpha)
    for (const fx of this.effects) fx.aim(this.direction)
  }
}
