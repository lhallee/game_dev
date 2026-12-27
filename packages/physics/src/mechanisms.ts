import { clamp, type Entity } from '@gf/core'
import { Vector3 } from 'three'
import type { Hinge, Holder } from './joints.ts'
import type { Mechanics } from './mechanics.ts'

export interface DoorOptions {
  /** Any point on the line it turns about, in the world. */
  at: Vector3
  /** That line's direction. Default up. */
  axis?: Vector3
  /** What it's mounted on. Leave out for the world. */
  on?: Holder
  /** How far it opens each way, in radians. Default [-1.9, 1.9]. Use [0, 1.9] for a door that opens one way. */
  swing?: [number, number]
  /** Newtons that burst the latch, or 2.5 times that when it's locked. Default 5000: 28 kg at 3 m/s. */
  latch?: number
  /** Newtons that tear it off its hinges. Default 45000. */
  strength?: number
  locked?: boolean
  /** How eagerly it swings. 12 is a heavy gate and 40 a light door. Default 26. */
  stiffness?: number
}

export type DoorState = 'closed' | 'opening' | 'open' | 'closing' | 'loose'

/** Play in the latch, in radians. */
const PLAY = 0.004
const v = new Vector3()
const w = new Vector3()

/**
 * A door that physics swings. It opens when asked, stops at whatever is in the
 * way, can be pushed once it's open, and bursts when something rams it.
 */
export class Door {
  readonly entity: Entity
  readonly hinge: Hinge
  readonly swing: [number, number]
  state: DoorState = 'closed'
  locked: boolean
  private readonly mechanics: Mechanics
  private readonly latch: number
  private readonly stiffness: number
  private goal = 0
  private since = 0

  constructor(mechanics: Mechanics, entity: Entity, hinge: Hinge, o: DoorOptions) {
    this.mechanics = mechanics
    this.entity = entity
    this.hinge = hinge
    this.swing = o.swing ?? [-1.9, 1.9]
    this.locked = o.locked ?? false
    this.latch = o.latch ?? 5000
    this.stiffness = o.stiffness ?? 26
    this.shut()
  }

  private get at(): Vector3 {
    return this.hinge.a.at(new Vector3())
  }
  /** How far open it is, 0..1. */
  get ajar(): number {
    const { angle } = this.hinge
    return clamp(angle / (angle < 0 ? this.swing[0] || -1 : this.swing[1] || 1), 0, 1)
  }

  private tell(to: 'open' | 'closed' | 'forced' | 'stuck') {
    this.mechanics.game.events.emit('door:move', { door: this, at: this.at, to })
  }
  private shut() {
    this.state = 'closed'
    this.hinge.limit(-PLAY, PLAY)
    this.hinge.drive(0, 400)
  }

  /** Open it, away from whoever stands at `from`. Returns false if it's locked. */
  open(from?: Vector3): boolean {
    if (this.state === 'open' || this.state === 'opening') return true
    if (this.locked && this.state === 'closed') {
      this.tell('stuck')
      return false
    }
    this.unlatch(from)
    this.state = 'opening'
    this.hinge.drive(this.goal, this.stiffness)
    this.tell('open')
    return true
  }
  /** Free it, and pick the side that's away from a point. */
  private unlatch(from?: Vector3) {
    const [low, high] = this.swing
    let side = high >= -low ? 1 : -1
    if (from && low < 0 && high > 0) {
      const { a, b } = this.hinge
      const hinge = a.at(v)
      const middle = this.mechanics.physics.absolute(b.rigid.worldCom(), w)
      const away = new Vector3().subVectors(middle, from)
      // Which way its middle moves as the angle grows.
      const ahead = this.hinge.axis(new Vector3()).cross(middle.sub(hinge))
      side = ahead.dot(away) > 0 ? 1 : -1
    }
    this.goal = (side > 0 ? high : low) * 0.88
    this.since = 0
    this.hinge.limit(low, high)
  }
  close() {
    if (this.state === 'closed' || this.state === 'closing') return
    this.state = 'closing'
    this.since = 0
    this.hinge.drive(0, this.stiffness * 1.3)
  }
  toggle(from?: Vector3): boolean {
    if (this.state === 'open' || this.state === 'opening' || (this.state === 'loose' && this.ajar > 0.2)) {
      this.close()
      return true
    }
    return this.open(from)
  }
  /** Break the latch and send it flying open, away from `from`. `speed` is in radians per second. */
  force(speed = 9, from?: Vector3) {
    this.locked = false
    this.unlatch(from)
    this.state = 'loose'
    this.hinge.loose()
    this.hinge.b.rigid.setAngvel(this.hinge.axis(v).multiplyScalar(Math.sign(this.goal || 1) * speed), true)
    this.tell('forced')
  }

  /** @internal */
  step() {
    const { hinge } = this
    this.since += this.mechanics.game.time.fixedDt
    if (this.state === 'closed') {
      if (hinge.load < this.latch * (this.locked ? 2.5 : 1)) return
      // The latch took the blow, so pass it on to the door: away from what rammed it, or the way a blast pushed it.
      const { rigid, velocity } = hinge.b
      const middle = this.mechanics.physics.absolute(rigid.worldCom(), new Vector3())
      const reach = Math.max(0.2, middle.distanceTo(hinge.a.at(v)))
      const from = hinge.rammed ? hinge.pressedFrom : middle.sub(velocity)
      this.force(clamp((0.75 * hinge.load * this.mechanics.game.time.fixedDt) / (rigid.mass() * reach), 2, 13), from.clone())
      return
    }
    if (this.state === 'opening' && (Math.abs(hinge.angle - this.goal) < 0.06 || this.since > 2.5)) {
      this.state = 'open'
      // Rests where it stopped, and gives way to a push.
      hinge.drive(hinge.angle, 2, 3)
    } else if (this.state === 'closing' && Math.abs(hinge.angle) < 0.03 && Math.abs(hinge.speed) < 1.4) {
      this.shut()
      this.tell('closed')
    } else if (this.state === 'closing' && this.since > 4) {
      // Something is in the way.
      this.state = 'open'
      hinge.loose()
    }
  }
}

export interface CartOptions {
  /** Each needs a `Body` that is round about the axle. */
  wheels: { wheel: Entity; at: Vector3 }[]
  /** Direction of the axles, in the world. */
  axle: Vector3
  /** Share of their speed that the wheels lose each second. Default 0.25. */
  drag?: number
  /** Newtons that snap an axle. Default unbreakable. */
  strength?: number
}

/** Something on wheels. They're held by ordinary hinges, so one that's knocked off rolls away. */
export class Cart {
  readonly chassis: Entity
  readonly wheels: Hinge[]

  constructor(mechanics: Mechanics, chassis: Entity, o: CartOptions) {
    this.chassis = chassis
    this.wheels = o.wheels.map(({ wheel, at }) =>
      mechanics.hinge(chassis, wheel, { at, axis: o.axle, drag: o.drag ?? 0.25, strength: o.strength }),
    )
  }

  /** Turn the wheels at a steady speed, in radians per second. */
  drive(speed: number, grip = 6) {
    for (const h of this.wheels) if (!h.broken) h.spin(speed, grip)
  }
  /** 0 rolls freely and 1 locks the wheels. */
  brake(amount: number) {
    for (const h of this.wheels) {
      if (h.broken) continue
      if (amount > 0) h.spin(0, 40 * amount)
      else h.loose()
    }
  }
}
