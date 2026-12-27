import type { Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { Cast } from './cast.ts'
import { Construct } from './construct.ts'
import type { Payload } from './payload.ts'

export interface BeamOptions {
  /** Meters. */
  length: number
  /** Radius in meters. */
  width: number
  /** Leave out to last as long as the spell is channeled. */
  seconds?: number
  /** Seconds between hits on the same body. */
  every?: number
  /** Applied to everyone it crosses, each time. */
  hit?: Payload
  /** Applied where it ends, each time. */
  land?: Payload
  /** How fast it can swing, in degrees per second. */
  turn?: number
  /** Goes through walls and everything else. */
  through?: boolean
  from?: (cast: Cast) => Vector3
  /** Where it points. Leave out to follow the aim. */
  toward?: (cast: Cast) => Vector3
  look?: (beam: Beam) => void
}

const want = new Vector3()
const end = new Vector3()

/** A straight line of force that lasts. */
export class Beam extends Construct {
  readonly kind = 'beam'
  readonly o: BeamOptions
  readonly direction = new Vector3()
  /** Where it stops. */
  readonly end = new Vector3()
  readonly radius: number
  /** Turned back by a ward: from here, along this, belonging to whoever holds the ward. */
  mirror: { at: Vector3; direction: Vector3; end: Vector3; owner: Entity } | null = null
  private wait = 0
  private left: number

  constructor(cast: Cast, o: BeamOptions) {
    super(cast, o.from ? o.from(cast) : cast.hand())
    this.o = o
    this.radius = o.width * cast.scale
    this.left = o.seconds === undefined ? Number.POSITIVE_INFINITY : o.seconds * cast.mods.seconds
    this.direction.copy(cast.direction)
    if (o.toward) this.direction.subVectors(o.toward(cast), this.position).normalize()
    this.end.copy(this.position).addScaledVector(this.direction, o.length * cast.scale)
  }

  step(dt: number) {
    const { cast, o, magic, direction, position } = this
    this.age += dt
    this.left -= dt
    if (this.left <= 0 || (o.seconds === undefined && !cast.channeling)) return this.finish(0.2)
    position.copy(o.from ? o.from(cast) : cast.hand())
    if (o.toward) want.subVectors(o.toward(cast), position)
    else want.copy(cast.direction)
    if (want.lengthSq() > 1e-6) turnToward(direction, want.normalize(), ((o.turn ?? 240) * Math.PI * dt) / 180)

    const length = o.length * cast.scale
    end.copy(position).addScaledVector(direction, length)
    const wall = o.through ? null : magic.wallAcross(position, direction, length, 0.05)
    if (wall) end.copy(wall.at)
    const ward = magic.wardAcross(position, end, this.owner)
    if (ward) end.copy(ward.at)
    this.end.copy(end)

    this.wait -= dt
    const due = this.wait <= 0
    const every = o.every ?? 0.15
    if (due) this.wait += every
    this.mirror = null
    if (ward) {
      const back = ward.ward.takeBeam(this, ward.at, ward.normal, due ? every : 0)
      if (back) {
        const wall2 = magic.wallAcross(ward.at, back, length, 0.05)
        const stop = wall2 ? wall2.at.clone() : ward.at.clone().addScaledVector(back, length)
        this.mirror = { at: ward.at.clone(), direction: back, end: stop, owner: ward.ward.owner }
        if (due) this.burn(ward.at, stop, back, ward.ward.owner, 1.35)
      }
    }
    if (!due) return
    this.burn(position, this.end, direction, this.owner, 1)
    if (o.land && (wall || !ward))
      cast.land(o.land, this.end, { direction: direction.clone(), normal: wall?.normal, owner: this.owner, strength: this.strength })
  }

  private burn(a: Vector3, b: Vector3, d: Vector3, owner: Entity, gain: number) {
    const { hit } = this.o
    if (!hit) return
    for (const h of this.magic.bodiesAlong(a, b, this.radius, owner, hit.everyone ?? false))
      this.cast.land(hit, h.at, { target: h.entity, direction: d.clone(), owner, strength: this.strength * gain })
  }

  override view(alpha: number) {
    super.view(alpha)
    for (const fx of this.effects) {
      fx.aim(this.direction)
      fx.target = (fx.target ?? new Vector3()).copy(this.end)
    }
  }
}

/** Rotate one unit vector toward another by at most `most` radians. */
export function turnToward(d: Vector3, want: Vector3, most: number) {
  const angle = Math.acos(Math.max(-1, Math.min(1, d.dot(want))))
  if (angle <= most || angle < 1e-4) {
    d.copy(want)
    return
  }
  const axis = new Vector3().crossVectors(d, want)
  if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0)
  d.applyAxisAngle(axis.normalize(), most).normalize()
}
