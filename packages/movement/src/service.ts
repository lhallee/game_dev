import {
  angleDelta,
  approach,
  clamp,
  DEG,
  dampAngle,
  type Entity,
  type Game,
  type GameModule,
  hypot,
  Order,
  type Query,
  Transform,
  type TransformData,
  teleport,
  yawOf,
} from '@gf/core'
import { Body, Layer, type RAPIER, type StaticHandle } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import { Collide, SKIN, UP } from './collide.ts'
import { Motor, type MotorData, type MoveMode } from './motor.ts'
import { type Move, Mover, renew } from './mover.ts'
import { moves, table } from './moves/index.ts'
import { assist, movementProfile } from './profile.ts'
import { MoveState, type MoveStateData } from './state.ts'
import { GrapplePoint, Updraft, WaterVolume } from './zones.ts'

declare module '@gf/core' {
  interface ServiceMap {
    movement: MovementService
  }
}

const tmp = new Vector3()
const tmp2 = new Vector3()
const spin = new Quaternion()
const push = new Vector3()

/** The part of the land service that movement asks. */
interface Land {
  heightAt(x: number, z: number): number
  normalAt(x: number, z: number, out: Vector3): Vector3
  waterAt(x: number, z: number): number | null
}

/** A character while making room for others: who, and how far it should shift. */
interface Neighbor {
  e: Entity
  m: MotorData
  t: TransformData
  mass: number
  x: number
  z: number
}
const WISHES = ['jump', 'dodge', 'grapple'] as const
const CELL = 3
const cell = (x: number, z: number) => Math.floor(x / CELL) * 73856093 + Math.floor(z / CELL) * 19349663

/** Moves every character. Most code never needs it: write `Motor.intent` and listen for `move` events. */
export class MovementService {
  readonly game: Game
  readonly collide: Collide
  readonly moves: Record<MoveMode, Move> = moves
  /**
   * Charge for a move, for games with stamina or mana. Return false to refuse.
   * Moves cost nothing until a profile gives them a `cost` and this is set.
   */
  spend: ((entity: Entity, cost: number, move: string) => boolean) | null = null
  /** Wind for gliders. Unset means still air. `(x, z, out) => windAtCpu(environment, x, z, out)` matches what grass and smoke show. */
  windAt: ((x: number, z: number, out: Vector3) => Vector3) | null = null
  /** Height of the water surface, or null where it's dry. Defaults to the land service and any `WaterVolume`. */
  waterAt: (x: number, y: number, z: number) => number | null

  private readonly pools: Query
  private readonly mover: Mover
  private readonly bodies = new Map<Entity, { handle: StaticHandle; height: number; at: Vector3 }>()
  private readonly grid = new Map<number, Neighbor[]>()
  private readonly crowd: Neighbor[] = []
  /** The cells of the grid that have someone in them. */
  private readonly taken: Neighbor[][] = []

  constructor(game: Game) {
    this.game = game
    const physics = game.service('physics')
    this.collide = new Collide(physics)
    this.mover = new Mover(game, this, this.collide)
    this.collide.onPush = (c, touch, velocity) => this.shove(c, touch.normal, touch.point, velocity)
    this.collide.landAt = (feet, normal) => this.landUnder(feet, normal)
    this.pools = game.world.query(WaterVolume, Transform)
    this.waterAt = (x, y, z) => this.findWater(x, y, z)
  }

  get leniency() {
    return assist.leniency
  }

  stateOf(e: Entity): MoveStateData | undefined {
    return this.game.world.get(e, MoveState)
  }

  /** Move a character somewhere else at once, at rest. For respawns and fast travel. */
  place(e: Entity, x: number, y: number, z: number, yaw?: number) {
    const { world } = this.game
    const t = world.need(e, Transform)
    const m = world.need(e, Motor)
    if (yaw !== undefined) {
      m.yaw = yaw
      t.quaternion.setFromAxisAngle(UP, yaw)
    }
    teleport(t, x, y, z)
    m.velocity.set(0, 0, 0)
    m.drive = null
    m.mode = 'air'
    m.modeTime = 0
    m.grounded = false
    m.anchor = null
    Object.assign(world.need(e, MoveState), MoveState.make())
  }

  /** Air movement at a point: wind plus any updraft. */
  airAt(p: Vector3, out: Vector3): Vector3 {
    out.set(0, 0, 0)
    this.windAt?.(p.x, p.z, out)
    this.game.world.each([Updraft, Transform], (_e, u, t) => {
      const d = hypot(p.x - t.position.x, p.z - t.position.z) / u.radius
      const h = (p.y - t.position.y) / u.height
      if (d >= 1 || h < 0 || h >= 1) return
      // Steady across most of its width, fading at the rim and toward the top so nobody is thrown out of it.
      out.y += u.speed * (1 - d ** 4) * Math.min(1, (1 - h) * 4)
    })
    return out
  }

  /** What a grapple would catch from here, or null. The UI can use it to light up the crosshair. */
  findAnchor(e: Entity, from: Vector3, look: Vector3, range: number, assistAngle: number): Vector3 | null {
    const { physics } = this.collide
    let best: Vector3 | null = null
    let score = Math.cos(assistAngle)
    this.game.world.each([GrapplePoint, Transform], (_g, g, t) => {
      tmp.copy(t.position).sub(from)
      const d = tmp.length()
      if (d > Math.min(range * 1.2, g.range) || d < 2) return
      const aim = tmp.divideScalar(d).dot(look)
      if (aim <= score) return
      const block = physics.raycast(from, tmp, d - 0.6, { ignore: e })
      if (block) return
      score = aim
      best = t.position
    })
    if (best) return best
    const hit = physics.raycast(from, look, range, { ignore: e })
    return hit && hit.distance > 2.5 ? hit.point : null
  }

  // --- internals ---

  /** @internal Measure the water at a character. */
  wet(c: Mover) {
    const top = this.waterAt(c.feet.x, c.feet.y, c.feet.z)
    c.m.waterDepth = top === null ? 0 : Math.max(0, top - c.feet.y)
  }

  /** @internal Start riding whatever is underfoot. */
  board(c: Mover) {
    const { m, s } = c
    s.platform = m.groundEntity
    s.platformVelocity.set(0, 0, 0)
    const t = s.platform === null ? undefined : this.game.world.get(s.platform, Transform)
    const b = s.platform === null ? undefined : this.game.world.get(s.platform, Body)
    if (!t || !b || b.type === 'fixed') {
      s.platform = null
      return
    }
    if (b.rigid) {
      this.collide.physics.absolute(b.rigid.translation(), s.platformPosition)
      const q = b.rigid.rotation()
      s.platformRotation.set(q.x, q.y, q.z, q.w)
    } else {
      s.platformPosition.copy(t.position)
      s.platformRotation.copy(t.quaternion)
    }
    this.platformStep(c, t.position, t.quaternion, false)
  }

  /** @internal */
  _add(e: Entity) {
    const { world } = this.game
    if (!world.has(e, MoveState)) world.add(e, MoveState())
    const m = world.need(e, Motor)
    const t = world.get(e, Transform)
    renew(world.need(e, MoveState), movementProfile(m.profile))
    // Size comes from the profile unless the entity was given its own.
    const plain = Motor.make()
    const { body } = movementProfile(m.profile)
    if (m.radius === plain.radius) m.radius = body.radius
    if (m.height === plain.height) m.height = body.height
    m.bodyHeight = m.height
    if (t && m.yaw === 0) {
      const q = t.quaternion
      m.yaw = 2 * Math.atan2(q.y, q.w)
    }
  }
  /** @internal */
  _remove(e: Entity) {
    this.bodies.get(e)?.handle.remove()
    this.bodies.delete(e)
  }

  /** @internal */
  _step(dt: number) {
    const { world } = this.game
    this.collide.physics.refresh()
    this.separate(dt)
    world.each([Motor, Transform, MoveState], (e, m, t, s) => {
      const c = this.mover
      c.begin(e, t, m, s, movementProfile(m.profile), dt)
      this.advance(c)
      this.track(e, m, t.position)
    })
  }

  private advance(c: Mover) {
    const { m, s, p, dt, t } = c
    const i = m.intent
    m.modeTime += dt
    if (m.mode === 'locked') {
      m.yaw = i.face ?? m.yaw
      t.quaternion.setFromAxisAngle(UP, m.yaw)
      return
    }
    if (Number.isNaN(s.safe.x)) s.safe.copy(c.feet)
    s.wallTime += dt
    s.slideCooldown = Math.max(0, s.slideCooldown - dt)
    s.grappleCooldown = Math.max(0, s.grappleCooldown - dt)
    s.dashes = Math.min(p.dash.charges, s.dashes + (m.mode === 'dash' ? 0 : dt / p.dash.recharge))

    // Combat threw or lunged it: the new velocity decides whether it's still on the ground.
    if (!m.grounded && (m.mode === 'ground' || m.mode === 'slide')) c.leaveGround()

    const resting = this.resting(c)
    if (!resting) {
      this.posture(c)
      this.unstick(c)
      this.wet(c)

      if (!this.driven(c)) {
        this.offer(c, false)
        moves[m.mode].step(c)
        this.offer(c, true)
      }

      this.carry(c)
    }
    this.face(c)
    if (!resting) this.steps(c)

    for (const k of WISHES) i.requests[k] = Math.max(0, i.requests[k] - dt)
    m.control = Math.min(1, m.control + dt / 0.35)
    m.invulnerable = Math.max(0, m.invulnerable - dt)
    // Counts steady running, and holds through jumps and slides so that landing doesn't drop back to a jog.
    if (c.amount < 0.6 || (m.mode === 'ground' && c.speed < p.run.speed * 0.5)) s.running = 0
    else if (m.mode === 'ground' && c.amount > 0.8) s.running += dt
  }

  /**
   * Standing still on something that stays put. Feeling for the ground ten times
   * a second is enough then, and in a village that's nearly everyone.
   */
  private resting(c: Mover): boolean {
    const { m, s, feet } = c
    const { requests, slide } = m.intent
    const still =
      m.mode === 'ground' &&
      c.amount === 0 &&
      !m.drive &&
      !slide &&
      requests.jump + requests.dodge + requests.grapple === 0 &&
      m.velocity.lengthSq() < 1e-6 &&
      m.bodyHeight === m.height &&
      m.waterDepth === 0 &&
      s.stuck === 0 &&
      feet.distanceToSquared(s.stillAt) < 1e-8 &&
      !this.adrift(s)
    if (!still) {
      s.still = 0
      s.stillAt.copy(feet)
      return false
    }
    return ++s.still > 12 && (s.still + c.entity) % 6 !== 0
  }
  /** Has the thing underfoot moved since the last look? */
  private adrift(s: MoveStateData): boolean {
    if (s.platform === null) return false
    const t = this.game.world.get(s.platform, Transform)
    return !t?.position.equals(s.platformPosition) || !t.quaternion.equals(s.platformRotation)
  }

  /** Let the first willing move take over. */
  private offer(c: Mover, onWall: boolean) {
    for (const move of table) {
      if (move.mode !== c.m.mode && (move.onWall ?? false) === onWall && move.from.includes(c.m.mode) && move.start(c)) return
    }
  }

  /** A lunge, knockback, or pull that overrides normal movement for a moment. */
  private driven(c: Mover): boolean {
    const { m, s, p, dt } = c
    const d = m.drive
    if (!d) return false
    if (moves.dash.start(c)) {
      m.drive = null
      s.drive = null
      return false
    }
    const v = m.velocity
    if (s.drive !== d) {
      s.drive = d
      s.driveEntry = c.speed
      if (d.velocity.y > 0.5 && m.grounded) c.leaveGround()
      if (m.mode !== 'ground' && m.mode !== 'air') c.become(m.grounded ? 'ground' : 'air')
      v.y = d.velocity.y
    }
    v.x = d.velocity.x
    v.z = d.velocity.z
    if (m.grounded) {
      v.y = 0
      c.hug()
      c.walk(99)
    } else {
      if (d.gravity === 0) v.y = d.velocity.y
      c.drift(p.jump.fall * d.gravity)
    }
    d.left -= dt
    if (d.left <= 1e-6) {
      m.drive = null
      s.drive = null
      // Come out no faster than it went in or is trying to run, so a lunge from standing stops where it ends.
      const most = Math.max(s.driveEntry, p.run.sprint * c.amount, 2)
      const now = c.speed
      if (now > most) {
        v.x *= most / now
        v.z *= most / now
      }
    }
    return true
  }

  /** Stand up, crouch, or tuck, as far as the ceiling allows. */
  private posture(c: Mover) {
    const { m, s, p, dt } = c
    const low = m.mode === 'slide' || (m.mode === 'dash' && s.rolling && p.dash.style === 'roll')
    if (m.mode === 'ground') s.crouching = m.intent.slide && p.slide.on
    else if (m.mode !== 'slide') s.crouching = false
    const want = Math.min(m.height, low ? p.body.slide : s.crouching ? p.body.crouch : m.height)
    // Duck at once, so a slide started at the last moment still fits under. Whoever draws this smooths it.
    if (want <= m.bodyHeight) m.bodyHeight = want
    else {
      const next = approach(m.bodyHeight, want, 7 * dt)
      if (this.collide.fits(c.feet, m.grounded ? c.raised(next + SKIN) : c.full(next + SKIN))) m.bodyHeight = next
      else if (m.mode === 'ground') s.crouching = true
    }
  }

  /** Get out of anything that moved into the character. As a last resort, go back to the last clear spot. */
  private unstick(c: Mover) {
    const { m, s, dt } = c
    if (m.mode === 'mantle') return
    // Below the terrain there is nothing to land on. Check now and then, and come back up.
    if (!m.grounded && m.velocity.y < -2 && ++s.sinking % 12 === 0) {
      const y = this.collide.buried(c.feet.x, c.feet.y + 0.3, c.feet.z)
      if (y !== null) {
        c.feet.y = y + SKIN
        m.velocity.y = 0
      }
    }
    const left = this.collide.resolve(c.feet, m.grounded ? c.raised() : c.full(), m.velocity)
    if (left < 0.03) {
      s.stuck = 0
      return
    }
    s.stuck += dt
    if (s.stuck > 0.4 && !Number.isNaN(s.safe.x)) {
      c.feet.copy(s.safe)
      m.velocity.set(0, 0, 0)
      s.stuck = 0
    }
  }

  /** Follow the moving thing underfoot, by exactly as much as it moves this step. */
  private carry(c: Mover) {
    const { m, s } = c
    if (!m.grounded) return
    if (s.platform !== m.groundEntity) this.board(c)
    if (s.platform === null) return
    const t = this.game.world.get(s.platform, Transform)
    if (!t) {
      s.platform = null
      return
    }
    this.platformStep(c, t.position, t.quaternion, true)
  }

  private platformStep(c: Mover, position: Vector3, rotation: Quaternion, move: boolean) {
    const { s, m, dt, feet } = c
    spin.copy(s.platformRotation).invert().premultiply(rotation)
    tmp.copy(feet).sub(s.platformPosition).applyQuaternion(spin).add(position).sub(feet)
    s.platformVelocity.copy(tmp).divideScalar(dt)
    if (!move) return
    const distance = tmp.length()
    if (distance > 1e-6 && distance < 5) {
      const own = c.ground.collider ?? undefined
      tmp2.copy(tmp).divideScalar(distance)
      const blocked = this.collide.sweep(feet, c.raised(), tmp2, distance, c.touch, own)
      feet.addScaledVector(tmp2, blocked ? c.touch.distance : distance)
      m.yaw += 2 * Math.atan2(spin.y, spin.w)
    }
    s.platformPosition.copy(position)
    s.platformRotation.copy(rotation)
  }

  private face(c: Mover) {
    const { m, p, dt, t } = c
    const v = m.velocity
    let want = m.yaw
    let rate = p.run.turn
    if (m.mode === 'climb') want = yawOf(-m.wallNormal.x, -m.wallNormal.z)
    else if (m.mode === 'mantle' && c.s.ledge) want = yawOf(c.s.ledge.direction.x, c.s.ledge.direction.z)
    else if (m.intent.face !== null && m.mode !== 'wallrun' && m.mode !== 'glide') {
      want = m.intent.face
      rate *= 1.4
    } else if (m.mode === 'wallrun' || m.mode === 'slide' || m.mode === 'glide' || m.mode === 'dash') {
      if (c.speed > 0.5) want = yawOf(v.x, v.z)
      rate = 18
    } else if (c.amount > 0.1) {
      // Lean toward the stick, so a turn reads the moment it's asked for.
      const speed = Math.max(c.speed, 0.01)
      want = p.run.heading > 0 ? yawOf(v.x, v.z) : yawOf(v.x / speed + c.wish.x * 1.5, v.z / speed + c.wish.z * 1.5)
      if (m.mode === 'air' || m.mode === 'grapple') rate *= 0.7
    }
    const { yaw } = m
    m.yaw = dampAngle(yaw, want, rate * Math.max(0.15, m.control), dt)
    if (p.run.spin > 0) {
      const most = p.run.spin * DEG * dt
      m.yaw = yaw + clamp(angleDelta(yaw, m.yaw), -most, most)
    }
    m.yaw = angleDelta(0, m.yaw)
    t.quaternion.setFromAxisAngle(UP, m.yaw)
  }

  /** Announce each footfall. */
  private steps(c: Mover) {
    const { m, s } = c
    const at = Math.floor(s.stride)
    if (at === s.lastStep) return
    s.lastStep = at
    const surface = m.mode === 'swim' ? 'water' : m.mode === 'climb' || m.mode === 'wallrun' ? s.wallSurface : m.groundSurface
    c.emit('step', m.mode === 'climb' ? Math.abs(m.velocity.y) : c.speed, m.waterDepth > 0.08 && m.mode === 'ground' ? 'water' : surface)
  }

  /** Characters make room for each other softly, and never into a wall. */
  private separate(dt: number) {
    const { world } = this.game
    const { grid, crowd, taken } = this
    for (let i = 0; i < taken.length; i++) taken[i].length = 0
    taken.length = 0
    if (grid.size > 4096) grid.clear()
    let count = 0
    world.each([Motor, Transform], (e, m, t) => {
      if (!m.bumps || m.mode === 'locked' || m.mode === 'mantle' || m.mode === 'dash') return
      const k = (crowd[count] ??= { e, m, t, mass: 1, x: 0, z: 0 })
      count++
      k.e = e
      k.m = m
      k.t = t
      k.mass = movementProfile(m.profile).body.mass
      k.x = k.z = 0
      const c = cell(t.position.x, t.position.z)
      let list = grid.get(c)
      if (!list) grid.set(c, (list = []))
      if (list.push(k) === 1) taken.push(list)
    })
    if (count < 2) return
    for (let round = 0; round < 6; round++) {
      let any = false
      for (let i = 0; i < count; i++) {
        const a = crowd[i]
        const pa = a.t.position
        for (let gx = -1; gx <= 1; gx++) {
          for (let gz = -1; gz <= 1; gz++) {
            const near = grid.get(cell(pa.x + gx * CELL, pa.z + gz * CELL))
            if (!near) continue
            for (let q = 0; q < near.length; q++) {
              const b = near[q]
              if (b.e <= a.e) continue
              const pb = b.t.position
              if (pa.y > pb.y + b.m.bodyHeight || pb.y > pa.y + a.m.bodyHeight) continue
              const dx = pa.x + a.x - pb.x - b.x
              const dz = pa.z + a.z - pb.z - b.z
              const gap = a.m.radius + b.m.radius
              const d = hypot(dx, dz)
              if (d >= gap) continue
              any = true
              // Exactly on top of each other: part ways in a fixed direction.
              const nx = d > 1e-3 ? dx / d : 1
              const nz = d > 1e-3 ? dz / d : 0
              const share = b.mass / (a.mass + b.mass)
              const push = (gap - d) * 0.6
              a.x += nx * push * share
              a.z += nz * push * share
              b.x -= nx * push * (1 - share)
              b.z -= nz * push * (1 - share)
              if (round > 0) continue
              // Walking into someone heavier stops you. Walking into someone lighter moves them.
              const closing = (a.m.velocity.x - b.m.velocity.x) * nx + (a.m.velocity.z - b.m.velocity.z) * nz
              if (closing >= 0) continue
              a.m.velocity.x -= nx * closing * share * 0.9
              a.m.velocity.z -= nz * closing * share * 0.9
              b.m.velocity.x += nx * closing * (1 - share) * 0.9
              b.m.velocity.z += nz * closing * (1 - share) * 0.9
            }
          }
        }
      }
      if (!any) break
    }
    for (let i = 0; i < count; i++) {
      const k = crowd[i]
      const far = hypot(k.x, k.z)
      if (far < 1e-4) continue
      const c = this.mover
      c.begin(k.e, k.t, k.m, world.need(k.e, MoveState), movementProfile(k.m.profile), dt)
      push.set(k.x / far, 0, k.z / far)
      const distance = Math.min(far, 7 * dt)
      this.shift(c, push, distance)
    }
  }

  /** Move sideways without touching velocity, going along a wall if there is one. */
  private shift(c: Mover, direction: Vector3, distance: number) {
    const hull = c.m.grounded ? c.raised() : c.full()
    const blocked = this.collide.sweep(c.feet, hull, direction, distance, c.touch)
    c.feet.addScaledVector(direction, blocked ? c.touch.distance : distance)
    if (!blocked) return
    const left = distance - c.touch.distance
    const n = c.touch.normal.setY(0).normalize()
    tmp.copy(direction).addScaledVector(n, -direction.dot(n))
    const along = tmp.length()
    if (along * left < 1e-4) return
    tmp.divideScalar(along)
    const again = this.collide.sweep(c.feet, hull, tmp, along * left, c.touch)
    c.feet.addScaledVector(tmp, again ? c.touch.distance : along * left)
  }

  /** Loose objects give way: light ones right away, heavy ones slowly, and very heavy ones not at all. */
  private shove(collider: RAPIER.Collider, normal: Vector3, point: Vector3, velocity: Vector3): number {
    const body = collider.parent()
    if (!body) return 0
    const { p, dt } = this.mover
    this.collide.physics.local(point, tmp2)
    // Push at the middle of its height, so crates slide instead of tipping.
    tmp2.y = body.worldCom().y
    const v = body.velocityAtPoint(tmp2)
    const away = -(v.x * normal.x + v.y * normal.y + v.z * normal.z)
    const gap = -velocity.dot(normal) - away
    if (gap <= 0) return Math.max(0, away)
    const mass = body.mass()
    const { push: strength, mass: own } = p.body
    const bump = ((own * mass) / (own + mass)) * gap
    const j = Math.min(bump, strength * 14 * dt + bump * Math.min(1, strength / mass))
    body.applyImpulseAtPoint(tmp.copy(normal).setY(0).multiplyScalar(-j), tmp2, true)
    return Math.max(0, away + j / mass)
  }

  /** Keep a collider on each character, so attacks, projectiles, and loose objects can find it. */
  private track(e: Entity, m: MotorData, feet: Vector3) {
    const b = this.bodies.get(e)
    const height = Math.round(Math.max(m.bodyHeight, m.radius * 2 + 0.02) * 20) / 20
    if (!b || b.height !== height) {
      b?.handle.remove()
      const half = Math.max(0.01, height / 2 - m.radius)
      tmp.copy(feet).setY(feet.y + height / 2)
      const handle = this.collide.physics.addStatic({ kind: 'capsule', halfHeight: half, radius: m.radius }, tmp, null, {
        layer: Layer.character,
        surface: 'flesh',
        entity: e,
        friction: 0.2,
      })
      this.bodies.set(e, { handle, height, at: new Vector3(Number.NaN, 0, 0) })
    } else {
      this.collide.physics.local(feet, tmp)
      tmp.y += height / 2
      if (tmp.equals(b.at)) return
      b.at.copy(tmp)
      b.handle.collider.setTranslation(tmp)
    }
  }

  private findWater(x: number, y: number, z: number): number | null {
    const { world } = this.game
    let best = Number.NaN
    for (let i = 0; i < this.pools.entities.length; i++) {
      const w = world.need(this.pools.entities[i], WaterVolume)
      const { position } = world.need(this.pools.entities[i], Transform)
      const top = position.y + w.depth
      if (Math.abs(x - position.x) > w.halfX || Math.abs(z - position.z) > w.halfZ) continue
      if (y > top || y < position.y - 1 || top <= best) continue
      best = top
    }
    if (!Number.isNaN(best)) return best
    return this.land?.waterAt(x, z) ?? null
  }

  private landUnder(feet: Vector3, normal: Vector3): number | null {
    const { land } = this
    if (!land || this.collide.physics.hasTerrain(feet.x, feet.z)) return null
    const y = land.heightAt(feet.x, feet.z)
    if (Number.isNaN(y)) {
      // Not even its shape is known yet. Wait here.
      normal.set(0, 1, 0)
      return feet.y
    }
    land.normalAt(feet.x, feet.z, normal)
    return y
  }
  /** The land package sits beside this one, so ask for it by name without depending on it. */
  private get land(): Land | undefined {
    return (this.game as unknown as { maybe(n: string): unknown }).maybe('land') as Land | undefined
  }
}

/** Throw a character straight down, for plunging attacks. The landing reports its speed through the `move` event. */
export function plunge(m: MotorData, speed = 32) {
  if (m.grounded) return
  m.drive = null
  if (m.mode !== 'air') {
    m.mode = 'air'
    m.modeTime = 0
  }
  m.velocity.set(m.velocity.x * 0.25, -speed, m.velocity.z * 0.25)
}

/** Installs movement for every entity with a `Motor` and a `Transform`. */
export function movementModule(): GameModule {
  return {
    name: 'movement',
    needs: ['physics'],
    init(game) {
      const s = new MovementService(game)
      game.provide('movement', s)
      game.world.onAdd(Motor, (e) => s._add(e))
      game.world.onRemove(Motor, (e) => s._remove(e))
      game.system('fixed', Order.fixed.movement, 'movement:step', (dt) => s._step(dt))
    },
  }
}
