import { DEG, type Entity, type Game, hypot, type TransformData } from '@gf/core'
import { Vector3 } from 'three'
import { along, type Collide, follow, Ground, type Hull, MoveReport, SKIN, Touch } from './collide.ts'
import type { MotorData, MoveEvent, MoveMode } from './motor.ts'
import type { MovementProfile } from './profile.ts'
import type { MovementService } from './service.ts'
import type { MoveStateData } from './state.ts'

/** One way of moving. Every one is a small file in `moves/`, and the order they're tried in is the table in `moves/index.ts`. */
export interface Move {
  mode: MoveMode
  /** Modes it can take over from. */
  from: readonly MoveMode[]
  /** Begins by touching a wall, so it is offered right after moving, before the contact costs any speed. */
  onWall?: boolean
  /** Begin if the moment is right. Returns true once it has set itself up. */
  start(c: Mover): boolean
  /** Advance one fixed step. Hands over to another mode with `c.become`. */
  step(c: Mover): void
  stop?(c: Mover, to: MoveMode): void
}

const UP = new Vector3(0, 1, 0)
const before = new Vector3()
const heading = new Vector3()
const tangent = new Vector3()
const back = new Vector3()

/** Steepest ground a slide can ride. Steeper than walking, so a hill too steep to climb is still fun to go down. */
const SLIDE_SLOPE = Math.cos(74 * DEG)

/** Fill up everything that is limited per airtime. */
export function renew(s: MoveStateData, p: MovementProfile) {
  s.airJumps = p.jump.airJumps
  s.airDashes = p.dash.air
  s.climbLeft = p.climb.seconds
  s.redirect = p.air.redirect
  s.lastWall.set(0, 0, 0)
}

/**
 * One character for the length of one step: its data, what it wants, and the
 * ways of travelling that moves are built from. A single instance is reused
 * for everyone.
 */
export class Mover {
  readonly game: Game
  readonly service: MovementService
  readonly collide: Collide
  readonly report = new MoveReport()
  readonly ground = new Ground()
  readonly touch = new Touch()

  entity: Entity = 0
  t!: TransformData
  m!: MotorData
  s!: MoveStateData
  p!: MovementProfile
  dt = 1 / 60
  /** Desired direction, level and unit length, and how strongly it is wanted, 0..1. */
  readonly wish = new Vector3()
  amount = 0

  private readonly slimHull: Hull = { radius: 0, height: 0, lift: SKIN }
  private readonly fullHull: Hull = { radius: 0, height: 0, lift: SKIN }
  private readonly raisedHull: Hull = { radius: 0, height: 0, lift: 0 }

  constructor(game: Game, service: MovementService, collide: Collide) {
    this.game = game
    this.service = service
    this.collide = collide
  }

  begin(e: Entity, t: TransformData, m: MotorData, s: MoveStateData, p: MovementProfile, dt: number) {
    this.entity = e
    this.t = t
    this.m = m
    this.s = s
    this.p = p
    this.dt = dt
    const w = m.intent.move
    const len = hypot(w.x, w.z)
    this.amount = Math.min(1, len)
    if (len > 1e-4) this.wish.set(w.x / len, 0, w.z / len)
    else this.wish.set(0, 0, 0)
  }

  get feet(): Vector3 {
    return this.t.position
  }
  /** Level speed. */
  get speed() {
    return hypot(this.m.velocity.x, this.m.velocity.z)
  }
  /** Cosine of the steepest slope this character stands on. */
  get walkable() {
    return Math.cos(this.p.body.slope * DEG)
  }
  /** Height of the legs, which pass over steps instead of hitting them. */
  get knee() {
    return Math.max(0.02, Math.min(this.p.body.step, this.m.bodyHeight - 2 * this.m.radius - 0.02))
  }
  get wantsSlide() {
    return this.m.intent.slide && this.p.slide.on
  }

  /** The whole body, for moving through the air. */
  full(height = this.m.bodyHeight): Hull {
    this.fullHull.radius = this.m.radius
    this.fullHull.height = Math.max(height, this.m.radius * 2 + SKIN)
    return this.fullHull
  }
  /** A slightly thinner body, for asking whether a space is open while already touching a wall. */
  slim(height = this.m.bodyHeight): Hull {
    this.slimHull.radius = this.m.radius * 0.75
    this.slimHull.height = Math.max(height, this.slimHull.radius * 2 + SKIN + 0.02)
    return this.slimHull
  }
  /** The body above the knees, for moving over ground. */
  raised(height = this.m.bodyHeight): Hull {
    this.raisedHull.radius = this.m.radius
    this.raisedHull.height = Math.max(height, this.m.radius * 2 + 0.04)
    this.raisedHull.lift = this.knee
    return this.raisedHull
  }

  /** May it act? Attacks and stagger lower control, and bigger moves need more of it. */
  can(control: number) {
    return this.m.control >= control
  }
  /** Is a one-shot request waiting? */
  asked(what: 'jump' | 'dodge' | 'grapple') {
    return this.m.intent.requests[what] > 0
  }
  /** Use up a request. */
  answer(what: 'jump' | 'dodge' | 'grapple') {
    this.m.intent.requests[what] = 0
  }
  /** Pay for a move. Free unless the game charges stamina. */
  pay(cost: number, move: string) {
    return cost <= 0 || !this.service.spend || this.service.spend(this.entity, cost, move)
  }

  emit(kind: MoveEvent['kind'], speed: number, surface = this.m.groundSurface) {
    this.game.events.emit('move', { entity: this.entity, kind, speed, surface, at: this.feet.clone() })
  }

  become(mode: MoveMode) {
    const { m } = this
    if (m.mode === mode) return
    const from = m.mode
    this.service.moves[from].stop?.(this, mode)
    m.mode = mode
    m.modeTime = 0
    m.grounded = mode === 'ground' || mode === 'slide'
  }

  /** Give back everything that is limited per airtime. */
  refresh() {
    renew(this.s, this.p)
  }

  /**
   * Travel over the ground at the current velocity, climbing steps, hugging
   * slopes, and leaving the lip of a ramp when going fast. Returns false if it
   * is in the air afterward.
   */
  walk(unstick: number, sliding = false): boolean {
    const { m, s, dt, feet, collide, ground } = this
    const walkable = sliding ? SLIDE_SLOPE : this.walkable
    const v = m.velocity
    const speed = v.length()
    const level = hypot(v.x, v.z)
    before.copy(v)
    back.copy(feet)
    if (speed > 1e-4) collide.move(feet, v, dt, this.raised(), true, walkable, this.report)
    else this.report.wall = this.report.edge = false

    const snap = this.p.body.step * 0.9
    // At a wall too tall to step onto, only what is right underfoot counts as ground.
    let found = collide.ground(feet, m.radius * (this.report.edge ? 0.3 : 1), this.knee, snap, walkable, ground)
    if (!found && ground.leaning && before.dot(ground.steep) < -0.01) {
      // Walked onto a face too steep to stand on. On foot, that's a wall: go along it instead.
      feet.copy(back)
      v.copy(before).addScaledVector(ground.steep, -before.dot(ground.steep))
      const wall = heading.copy(ground.steep)
      collide.move(feet, v, dt, this.raised(), true, walkable, this.report)
      found = collide.ground(feet, m.radius, this.knee, snap, walkable, ground)
      if (!found) {
        feet.copy(back)
        v.set(0, 0, 0)
        found = collide.ground(feet, m.radius, this.knee, snap, walkable, ground)
      }
      if (!this.report.wall) {
        this.report.wall = true
        this.report.wallNormal.copy(wall)
        this.report.wallCollider = ground.collider
      }
    }

    let kept = level > 1e-4 ? Math.min(1, hypot(v.x, v.z) / level) : 1
    if (this.report.wall) {
      this.touchWall(before)
      // Brushing along a wall shouldn't cost speed. Running into one should.
      if (kept > 0.8) kept = 1
    }
    v.y *= kept

    if (!found) {
      this.leaveGround()
      return false
    }
    if (v.dot(ground.normal) > unstick && ground.y < feet.y - 0.004) {
      this.leaveGround()
      return false
    }
    const rise = ground.y - feet.y
    if (rise > 0.001 && collide.sweep(feet, this.raised(), UP, rise, this.touch) && rise - this.touch.distance > 0.04) {
      // The step leads under a ceiling too low to follow.
      feet.copy(back)
      v.set(0, 0, 0)
      return true
    }
    feet.y = ground.y
    if (ground.leaning && v.dot(ground.steep) < 0) v.addScaledVector(ground.steep, -v.dot(ground.steep))

    const now = hypot(v.x, v.z)
    if (now > 1e-4) {
      heading.set(v.x / now, 0, v.z / now)
      along(heading, ground.normal, v).multiplyScalar(speed * kept)
    } else v.set(0, 0, 0)
    this.stand(ground)
    s.safe.copy(feet)
    return true
  }

  /** Fly freely under gravity, sliding off whatever is hit. Lands when it can. Returns true if it landed. */
  drift(gravity: number): boolean {
    const { m, s, p, dt, feet, collide } = this
    const v = m.velocity
    const fastest = -Math.max(p.jump.maxFall, -v.y)
    // Half of gravity before the move and half after makes jump heights exact at any step length.
    v.y = Math.max(v.y - gravity * dt * 0.5, fastest)
    before.copy(v)
    collide.move(feet, v, dt, this.full(), false, this.walkable, this.report)
    v.y = Math.max(v.y - gravity * dt * 0.5, fastest)
    s.fallSpeed = Math.max(s.fallSpeed, -before.y)
    if (this.report.wall) this.touchWall(before)
    if (!this.report.floor && v.y > 0.5) return false
    // Having touched a floor, look a little farther for it: the fall speed is already gone, so missing it would waste the landing.
    const reach = this.report.floor ? 0.08 : SKIN + 0.01
    if (!collide.ground(feet, m.radius, this.knee, reach, this.walkable, this.ground)) return false
    this.land(before)
    return true
  }

  /** Remember a wall that was just hit, for jumping off it or climbing it. */
  touchWall(velocity: Vector3) {
    const { s, report } = this
    if (Math.abs(report.wallNormal.y) > 0.5) return
    s.wallTime = 0
    s.wallNormal.copy(report.wallNormal).setY(0).normalize()
    s.wallVelocity.copy(velocity)
    s.wallSurface = this.collide.surfaceOf(report.wallCollider)
    s.wallLoose = report.wallCollider?.parent()?.isDynamic() ?? false
  }

  /** Come down on `this.ground`. `arriving` is the velocity just before contact. */
  land(arriving: Vector3) {
    const { m, s, p, feet, ground } = this
    const v = m.velocity
    feet.y = ground.y
    this.stand(ground)
    this.service.board(this)
    const impact = Math.max(0, -arriving.y + s.platformVelocity.y)
    v.x -= s.platformVelocity.x
    v.z -= s.platformVelocity.z

    // Going down a slope turns falling into speed. Going up one costs a little, but never most of it.
    const level = hypot(v.x, v.z)
    if (level > 0.05) {
      heading.set(v.x / level, 0, v.z / level)
      along(heading, ground.normal, tangent)
      const down = level * hypot(tangent.x, tangent.z) - impact * tangent.y
      const limit = this.wantsSlide ? Number.POSITIVE_INFINITY : Math.max(level, p.run.sprint)
      v.copy(tangent).multiplyScalar(Math.max(level * 0.9, Math.min(down, limit)))
    } else v.set(0, 0, 0)

    s.landing = impact
    s.fallSpeed = 0
    s.airTime = 0
    s.jumping = false
    this.refresh()
    this.emit('land', impact)
    if (this.service.moves.slide.start(this)) this.become('slide')
    else this.become('ground')
  }

  /** Step off into the air, keeping all momentum and that of a moving platform. */
  leaveGround() {
    const { m, s } = this
    m.velocity.add(s.platformVelocity)
    s.platform = null
    s.platformVelocity.set(0, 0, 0)
    s.airTime = 0
    s.fallSpeed = 0
    s.jumping = false
    m.groundEntity = null
    this.become('air')
    m.grounded = false
  }

  /** Bend the velocity to follow the ground without losing speed. */
  hug() {
    follow(this.m.velocity, this.m.groundNormal)
  }

  private stand(g: Ground) {
    const { m } = this
    m.groundNormal.copy(g.normal)
    // Nothing solid underfoot means it walks on land that only has a shape so far.
    m.groundSurface = g.collider ? this.collide.surfaceOf(g.collider) : 'ground'
    m.groundEntity = this.collide.entityOf(g.collider)
  }
}
