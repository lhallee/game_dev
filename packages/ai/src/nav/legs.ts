import { angleDelta, clamp, damp, type Entity, hashInt, tune, yawOf, yawToDir } from '@gf/core'
import { launch, type MotorData, type MovementProfile, movementProfile, requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'
import { type Being, heightOf, radiusOf } from '../crowd.ts'
import { Compass, DX, DZ, POINTS } from './compass.ts'
import { type Ability, ability, CELL } from './grid.ts'
import type { PathRequest } from './path.ts'

/** How fast to go. The words scale with the character's own speeds; a number is meters per second. */
export type Pace = 'stroll' | 'walk' | 'run' | 'sprint' | number

export const legTuning = tune('ai.legs', {
  /** Room kept between characters who aren't fighting each other, beyond their bodies. */
  space: 0.45,
  /** Seconds between new steering decisions, near a player and far from one. */
  near: 0.066,
  far: 0.2,
  /** How quickly the heading follows a new decision, per second. */
  turn: 11,
  /** Seconds without progress before trying something else. */
  patience: 0.9,
})

/** What a character can climb, jump, and cross, worked out from how it moves. */
export function abilityOf(m: MotorData, extra: Partial<Ability> = {}): Ability {
  const p = profileOf(m)
  if (!p) return ability({ radius: m.radius, ...extra })
  const up = Math.max(p.jump.on ? p.jump.height * 0.85 : 0, p.mantle.on ? p.mantle.reach * 0.9 : 0)
  const air = p.jump.on ? Math.sqrt((2 * p.jump.height) / p.jump.gravity) + Math.sqrt((2 * p.jump.height) / p.jump.fall) : 0
  return ability({
    radius: m.radius,
    step: p.body.step,
    slope: p.body.slope,
    jump: up,
    leap: air * p.run.sprint * 0.75,
    drop: 3.2,
    swim: p.swim.on,
    fly: p.fly.on,
    ...extra,
  })
}
const profileOf = (m: MotorData): MovementProfile | null => {
  try {
    return movementProfile(m.profile)
  } catch {
    return null
  }
}

interface Link {
  to: Vector3
  time: number
  length: number
}

const compass = new Compass()
const nearby: Being[] = []
const v = new Vector3()
const w = new Vector3()

/**
 * Carries out where the mind wants to go. Scripts give one order at a time
 * and may repeat or change it every step; legs find the way, keep a polite
 * distance from others, and never step off a cliff.
 */
export class Legs {
  readonly ability: Ability
  /** The last order has been fulfilled. */
  arrived = true
  /** Gave up on the last order: there's no way there, or something is in the way. */
  failed = false
  /** Seconds without getting anywhere. */
  stuck = 0
  /** For flyers: how high to stay above the ground or the goal. */
  altitude = 3
  /** For flyers: hop about on the ground instead. */
  landed = false
  /** Turn just the head toward something, without changing course. */
  glance: Vector3 | Entity | null = null
  /** Keep walking even where danger is marked. For charging through fire on purpose. */
  brave = false
  path: PathRequest | null = null
  /** The next path point to walk to. */
  step = 0
  /** Where it's heading, for debug drawing. */
  readonly heading = new Vector3()

  private readonly me: Mind
  private order: 'stand' | 'to' | 'circle' | 'away' | 'drift' = 'stand'
  private readonly at = new Vector3()
  private pace: Pace = 'run'
  private within = 0.5
  private radius = 3
  private side: 1 | -1 = 1
  private readonly chosen = new Vector3()
  private speed = 0
  private wait = 0
  private sincePath = 9
  private pathVersion = -1
  /** The path has stopped making sense, whatever the goal does. */
  private replan = false
  /** After jumps that went wrong, it keeps its feet on the ground until then. */
  private groundedUntil = 0
  private missed = 0
  private readonly pathGoal = new Vector3()
  private gaze: Vector3 | null = null
  private gazeEntity: Entity | null = null
  private link: Link | null = null
  private readonly mark = new Vector3()
  private markTime = 0
  private detour = 0
  private detourSide: 1 | -1 = 1
  private readonly profile: MovementProfile | null

  constructor(me: Mind, extra: Partial<Ability> = {}) {
    this.me = me
    this.profile = profileOf(me.motor)
    this.ability = abilityOf(me.motor, extra)
    this.mark.copy(me.at)
    // Spread decisions out so a whole crowd doesn't think on the same step.
    this.wait = (hashInt(me.entity) % 8) / 60
  }

  // --- orders ---

  /** Stop and stay. */
  stand() {
    if (this.order === 'stand') return
    this.order = 'stand'
    this.arrived = true
    this.reset()
  }

  /** Go to a point. Call it again as the goal moves. */
  to(at: Vector3, o: { pace?: Pace; within?: number } = {}) {
    const fresh = this.order !== 'to' || this.at.distanceToSquared(at) > 9
    this.order = 'to'
    this.at.copy(at)
    this.pace = o.pace ?? 'run'
    this.within = o.within ?? 0.5
    if (fresh) {
      this.arrived = false
      this.reset()
    }
    if (this.distance() <= this.within) this.arrived = true
    else if (this.arrived && this.distance() > this.within + 0.3) this.arrived = false
  }

  /** Move around a point at a distance. `side` 1 goes to its left as it faces the point. */
  circle(at: Vector3, radius: number, side: 1 | -1, pace: Pace = 'walk') {
    if (this.order !== 'circle') this.reset()
    this.order = 'circle'
    this.at.copy(at)
    this.radius = radius
    this.side = side
    this.pace = pace
    this.arrived = false
  }
  /** Which way it really circles. It turns around when something is in the way. */
  get turningSide(): 1 | -1 {
    return this.side
  }

  /** Get away from a point, by whichever way is open. */
  away(from: Vector3, pace: Pace = 'sprint') {
    if (this.order !== 'away') this.reset()
    this.order = 'away'
    this.at.copy(from)
    this.pace = pace
    this.arrived = false
  }

  /** Move in a direction, for a dodge or a shuffle. */
  drift(x: number, z: number, pace: Pace = 'walk') {
    if (this.order !== 'drift') this.reset()
    this.order = 'drift'
    this.at.set(x, 0, z)
    this.pace = pace
    this.arrived = false
  }

  /** Keep looking at something while moving. Null looks where it's going. */
  lookAt(what: Vector3 | Entity | null) {
    this.gazeEntity = typeof what === 'number' ? what : null
    this.gaze = what !== null && typeof what !== 'number' ? (this.gaze ?? new Vector3()).copy(what) : null
  }

  get moving() {
    return this.speed > 0.3
  }
  get flying() {
    return this.ability.fly && !this.landed
  }
  get standing() {
    return this.order === 'stand'
  }
  /** In the middle of a jump it chose to make. */
  get leaping() {
    return this.link !== null
  }

  /** Straight-line distance to the goal along the ground. */
  distance(): number {
    const p = this.me.at
    const flat = Math.hypot(this.at.x - p.x, this.at.z - p.z)
    // Directly above or below is not there yet.
    return this.flying ? flat : Math.max(flat, Math.abs(this.at.y - p.y) > 2.2 ? Math.abs(this.at.y - p.y) : 0)
  }

  /** Meters per second for a pace. */
  speedOf(pace: Pace): number {
    if (typeof pace === 'number') return pace
    const p = this.profile
    const fly = this.flying && p?.fly.on === true
    const run = p ? (fly ? p.fly.speed : p.run.speed) : 4
    const sprint = p ? (fly ? p.fly.sprint : p.run.sprint) : 6
    if (pace === 'sprint') return sprint
    if (pace === 'run') return run
    if (pace === 'walk') return Math.min(run * 0.6, 2.6)
    return Math.min(run * 0.4, 1.35)
  }

  // --- every step ---

  /** @internal */
  _update(dt: number) {
    const m = this.me.motor
    if (m.mode === 'locked') return
    const { intent } = m
    if (this.ability.fly) intent.fly = !this.landed
    if (this.link) {
      this.followLink(dt)
      this.face()
      return
    }
    if (this.order === 'stand') {
      this.speed = damp(this.speed, 0, 14, dt)
      if (this.speed < 0.2) this.speed = 0
      this.heading.multiplyScalar(this.speed > 0 ? 1 : 0)
      this.write()
      this.face()
      return
    }
    this.wait -= dt
    this.sincePath += dt
    this.detour -= dt
    if (this.wait <= 0) {
      this.wait += Math.max(dt, this.me.near ? legTuning.near : legTuning.far)
      this.decide()
      if (this.link) return
    }
    const k = 1 - Math.exp(-legTuning.turn * dt)
    this.heading.lerp(this.chosen, k)
    const want = this.arrived ? 0 : this.speedOf(this.pace) * this.slowdown() * Math.min(1, this.chosen.length())
    this.speed = damp(this.speed, want, 12, dt)
    this.guardEdges()
    this.write()
    this.face()
    this.watchProgress(dt)
  }

  /** Ease into the goal instead of overshooting it. */
  private slowdown(): number {
    if (this.order !== 'to' || (this.path && this.step < this.path.points.length - 1)) return 1
    const d = this.distance() - this.within
    return clamp(0.25 + d / 1.2, 0.25, 1)
  }

  private write() {
    const { intent } = this.me.motor
    const p = this.profile
    const fly = this.flying && p?.fly.on === true
    const run = p ? (fly ? p.fly.speed : p.run.speed) : 4
    const sprint = p ? (fly ? p.fly.sprint : p.run.sprint) : 6
    intent.sprint = this.speed > run * 1.02
    const share = clamp(this.speed / (intent.sprint ? sprint : run), 0, 1)
    const len = this.heading.length()
    if (len < 1e-3 || share < 0.02) intent.move.set(0, 0, 0)
    else intent.move.copy(this.heading).multiplyScalar(share / Math.max(1, len))
  }

  private face() {
    const me = this.me
    const { intent } = me.motor
    let at = this.gaze
    if (this.gazeEntity !== null) at = me.whereIs(this.gazeEntity)
    if (!at) {
      intent.face = null
      if (this.peek(intent.look)) return
      if (this.speed > 0.3) intent.look.copy(this.heading).normalize()
      else if (this.peeking) yawToDir(me.motor.yaw, intent.look)
      this.peeking = false
      return
    }
    v.set(at.x - me.at.x, 0, at.z - me.at.z)
    if (v.lengthSq() < 1e-4) return
    intent.face = yawOf(v.x, v.z)
    v.y = at.y - me.at.y
    intent.look.copy(v).normalize()
  }

  /** Point the head at whatever it's glancing at, if a neck can turn that far. */
  private peek(look: Vector3): boolean {
    const me = this.me
    const g = this.glance
    if (g === null) return false
    if (typeof g === 'number') {
      const b = me.ai.crowd.get(g)
      if (!b) return false
      v.copy(b.t.position)
      v.y += heightOf(b) * 0.92
    } else v.copy(g)
    if (me.offFront(v) > 80) return false
    v.x -= me.at.x
    v.y -= me.at.y + me.eyes
    v.z -= me.at.z
    if (v.lengthSq() < 0.04) return false
    look.copy(v).normalize()
    this.peeking = true
    return true
  }
  private peeking = false

  private reset() {
    this.stuck = 0
    this.failed = false
    this.detour = 0
    this.mark.copy(this.me.at)
    this.markTime = 0
    this.wait = Math.min(this.wait, 0.02)
    this.dropPath()
  }
  private dropPath() {
    if (this.path) this.path.cancelled = true
    this.path = null
    this.step = 0
  }

  // --- choosing a direction ---

  private decide() {
    if (this.flying) {
      this.decideFlying()
      return
    }
    const me = this.me
    const { at } = me
    const { ai } = me
    const half = 9
    ai.grid.request(at.x - half, at.z - half, at.x + half, at.z + half, at.y)

    compass.clear()
    const dx = this.at.x - at.x
    const dz = this.at.z - at.z
    const d = Math.hypot(dx, dz) || 1e-6
    switch (this.order) {
      case 'to': {
        const next = this.wayPoint()
        if (this.link) return
        this.openDoors(next)
        const nx = next.x - at.x
        const nz = next.z - at.z
        const nd = Math.hypot(nx, nz) || 1e-6
        compass.want(nx / nd, nz / nd, 1, 0.65)
        break
      }
      case 'circle': {
        const off = clamp((d - this.radius) / 1.5, -1, 1)
        // Along the circle, and back toward its radius.
        const tx = (-dz / d) * this.side
        const tz = (dx / d) * this.side
        const pull = Math.abs(off)
        compass.want(tx, tz, 1 - pull * 0.6, 0.7)
        if (pull > 0.05) compass.want((dx / d) * Math.sign(off), (dz / d) * Math.sign(off), pull, 0.5)
        break
      }
      case 'away':
        compass.want(-dx / d, -dz / d, 1, 0.1)
        if (this.heading.lengthSq() > 0.01) compass.want(this.heading.x, this.heading.z, 0.35, 0.4)
        break
      case 'drift': {
        const len = Math.hypot(this.at.x, this.at.z) || 1
        compass.want(this.at.x / len, this.at.z / len, 1, 0.6)
        break
      }
    }
    if (this.detour > 0) {
      // Slide along whatever is in the way.
      compass.want((-dz / d) * this.detourSide, (dx / d) * this.detourSide, 1.4, 0.6)
    }
    this.feelGround()
    this.keepSpace()
    this.fearDanger()
    this.stayInside()
    const good = compass.pick(this.chosen)
    if (good < 0.06) {
      this.chosen.set(0, 0, 0)
    } else if (this.order === 'circle') {
      // Mostly moving back the way it came means the way around is blocked.
      const along = this.chosen.x * ((-dz / d) * this.side) + this.chosen.z * ((dx / d) * this.side)
      if (along < -0.2 || good < 0.2) this.side = this.side === 1 ? -1 : 1
    }
  }

  /** The point to walk to right now: the goal itself, or the next corner on the way. */
  private wayPoint(): Vector3 {
    const me = this.me
    const { grid, paths } = me.ai
    const { at } = me
    const far = this.distance()
    // Near and in the open, no planning is needed.
    if (far < 26 && paths.straight(at, this.at, this.ability, me.now, me.team)) {
      this.dropPath()
      return this.at
    }
    let goal = this.at
    if (far > 30) {
      // Plan long trips in stretches, as the ground ahead becomes known.
      const k = 26 / Math.hypot(this.at.x - at.x, this.at.z - at.z)
      goal = w.set(at.x + (this.at.x - at.x) * k, at.y, at.z + (this.at.z - at.z) * k)
    }
    const p = this.path
    const settled = !p || p.state === 'done' || p.state === 'failed'
    if (settled) {
      const moved = this.pathGoal.distanceTo(goal)
      const stale =
        !p ||
        this.replan ||
        p.state === 'failed' ||
        moved > Math.max(1.2, far * 0.15) ||
        (this.pathVersion !== grid.version && !this.stillGood())
      // An answer to the same question may be on its way. Asking again would cancel it, and far ones take a while.
      const asked = this.pending !== null && this.pending.to.distanceTo(goal) < Math.max(1.2, far * 0.15)
      if (stale && !asked && this.sincePath > (p?.state === 'failed' ? 1.2 : 0.35)) {
        this.sincePath = 0
        this.replan = false
        this.pathGoal.copy(goal)
        // Keep walking the old path until the new one is ready.
        if (this.pending) this.pending.cancelled = true
        this.pending = paths.request(at, goal, me.now < this.groundedUntil ? { ...this.ability, jump: 0, leap: 0 } : this.ability)
      }
    }
    if (this.pending && (this.pending.state === 'done' || this.pending.state === 'failed')) {
      this.path = this.pending
      this.pending = null
      this.pathVersion = grid.version
      this.step = 1
      if (this.path.state === 'failed' || (this.path.partial && far <= 30 && this.path.points.length < 2)) this.failed = true
    }
    const path = this.path
    if (path?.state !== 'done' || path.points.length < 2) return this.at
    const pts = path.points
    while (this.step < pts.length - 1) {
      const here = pts[this.step]
      const next = pts[this.step + 1]
      const d = Math.hypot(here.at.x - at.x, here.at.z - at.z)
      const near = Math.max(0.35, this.ability.radius)
      if (next.kind === 'jump' || next.kind === 'drop') {
        // Line up before jumping.
        if (d > near * 0.8 || Math.abs(here.at.y - at.y) > 1) break
        this.step++
        this.beginLink(next.at)
        return next.at
      }
      if (d < near || (d < 5 && paths.straight(at, next.at, this.ability, me.now, me.team))) this.step++
      else break
    }
    const cur = pts[Math.min(this.step, pts.length - 1)]
    if ((cur.kind === 'jump' || cur.kind === 'drop') && this.step === 1 && Math.hypot(pts[0].at.x - at.x, pts[0].at.z - at.z) < 0.6) {
      this.step++
      this.beginLink(cur.at)
      return cur.at
    }
    if (this.step >= pts.length - 1 && Math.hypot(cur.at.x - at.x, cur.at.z - at.z) < 0.5) {
      // As near as it gets.
      if (path.partial && far <= 30) this.failed = true
      this.sincePath = Math.max(this.sincePath, 1)
      this.replan = true
    }
    return cur.at
  }
  private pending: PathRequest | null = null

  private stillGood(): boolean {
    const { paths, grid } = this.me.ai
    const pts = this.path?.points
    if (!pts) return false
    for (let i = Math.max(1, this.step); i < pts.length; i++) {
      if (pts[i].kind === 'jump' || pts[i].kind === 'drop') continue
      const a = i === this.step ? this.me.at : pts[i - 1].at
      if (!paths.straight(a, pts[i].at, this.ability)) return false
    }
    this.pathVersion = grid.version
    return true
  }

  private openDoors(toward: Vector3) {
    if (!this.ability.doors) return
    const { at, ai } = this.me
    for (const door of ai.paths.doors) {
      const d = Math.hypot(door.at.x - at.x, door.at.z - at.z)
      if (d > door.radius + 1.2 || Math.abs(door.at.y - at.y) > 2.5 || door.isOpen()) continue
      const ahead = (door.at.x - at.x) * (toward.x - at.x) + (door.at.z - at.z) * (toward.z - at.z)
      if (ahead > 0 || d < door.radius) door.open(this.me.entity)
    }
  }

  // --- reasons not to go somewhere ---

  /** Walls, cliffs, and deep water, from the measured ground. */
  private feelGround() {
    const { at } = this.me
    const near = this.ability.radius + 0.35
    const step = clamp(this.speed * 0.3, 0.4, 1.8)
    for (let i = 0; i < POINTS; i++) {
      // Two short probes tell a slope from a wall, which one long one can't.
      const y = this.floorAt(at.x + DX[i] * near, at.z + DZ[i] * near, at.y, near)
      if (Number.isNaN(y)) compass.block(i, 1)
      else if (Number.isNaN(this.floorAt(at.x + DX[i] * (near + step), at.z + DZ[i] * (near + step), y, step))) compass.block(i, 0.65)
    }
  }

  /** Height of ground it can walk to from `y` within `run` meters, or NaN. Where nothing has been measured yet, ask the land itself. */
  private floorAt(x: number, z: number, y: number, run: number): number {
    const { ai } = this.me
    const a = this.ability
    const reach = a.step + run * 0.5
    const tile = ai.grid.tileAt(x, z)
    if (tile) {
      const k = ai.grid.find(tile, x, z, y, reach, reach)
      return k >= 0 && ai.grid.allows(tile, k, a) ? tile.heights[k] : Number.NaN
    }
    const land = ai.land
    if (!land) return y
    const h = land.heightAt(x, z)
    if (Math.abs(h - y) > reach + 0.3) return Number.NaN
    const water = land.waterAt(x, z)
    return a.swim || water === null || water - h < 0.75 ? h : Number.NaN
  }
  private firm(x: number, z: number): boolean {
    const { at } = this.me
    return !Number.isNaN(this.floorAt(x, z, at.y, Math.hypot(x - at.x, z - at.z)))
  }

  private keepSpace() {
    const me = this.me
    const { at } = me
    const mine = this.ability.radius
    const quarry = me.prey
    me.ai.crowd.near(at.x, at.z, mine + 3.2, nearby)
    for (const b of nearby) {
      if (b.entity === me.entity || b.body?.dead) continue
      const p = b.t.position
      if (Math.abs(p.y - at.y) > 2.5) continue
      const x = p.x - at.x
      const z = p.z - at.z
      const d = Math.hypot(x, z) || 1e-3
      const touch = mine + radiusOf(b)
      const foe = b.entity === quarry
      const space = touch + (foe ? 0.15 : legTuning.space)
      if (d < space) {
        const k = clamp((space - d) / Math.max(0.15, space - touch * 0.8), 0, 1)
        compass.avoid(x / d, z / d, 0.55 + 0.45 * k, 0.8)
        // Step apart when already too close.
        if (!foe) compass.want(-x / d, -z / d, k * 0.9, 0.2)
        continue
      }
      // Pass moving people instead of walking into them. Everyone keeps to the same side, so they don't dance.
      const vel = b.motor?.velocity
      const rx = (vel?.x ?? 0) - this.heading.x * this.speed
      const rz = (vel?.z ?? 0) - this.heading.z * this.speed
      const rr = rx * rx + rz * rz
      if (rr < 0.3 || foe) continue
      const t = -(x * rx + z * rz) / rr
      if (t <= 0 || t > 1.4) continue
      const cx = x + rx * t
      const cz = z + rz * t
      const miss = Math.hypot(cx, cz)
      if (miss > space) continue
      const strength = (1 - t / 1.4) * (1 - miss / space) * 0.9
      compass.avoid(x / d, z / d, strength, 2)
      compass.want(-z / d, x / d, strength * 0.8, 0.6)
    }
  }

  /** Fire, traps, and marked attacks. */
  private fearDanger() {
    if (this.brave) return
    const me = this.me
    const { at, ai } = me
    const { hazards } = ai.paths
    for (const h of hazards) {
      if (h.team !== undefined && h.team === me.team) continue
      const x = h.at.x - at.x
      const z = h.at.z - at.z
      const d = Math.hypot(x, z)
      if (d > h.radius + 3 || Math.abs(h.at.y - at.y) > 5) continue
      if (d < h.radius) {
        // Already in it: straight out is the only good idea.
        compass.want(-x / (d || 1), -z / (d || 1), 1.6, 0.4)
        compass.avoid(x / (d || 1), z / (d || 1), 0.9, 1)
      } else {
        const width = h.radius / d
        const k = clamp(1 - (d - h.radius) / 2.2, 0, 1)
        for (let i = 0; i < POINTS; i++) {
          const dot = (DX[i] * x + DZ[i] * z) / d
          if (dot > Math.sqrt(Math.max(0, 1 - width * width)) - 0.1) compass.block(i, k * 0.95)
        }
      }
    }
  }

  private stayInside() {
    const b = this.me.bounds
    if (!b) return
    const { at } = this.me
    const x = at.x - b.at.x
    const z = at.z - b.at.z
    const d = Math.hypot(x, z)
    const room = b.radius - this.ability.radius - d
    if (room > 2.5 || d < 1e-3) return
    compass.avoid(x / d, z / d, clamp(1.15 - room / 2.5, 0, 1), 0.6)
    if (room < 0.3) compass.want(-x / d, -z / d, 1.2, 0.2)
  }

  /** The last word before moving: never carry on over an edge, whatever the plan says. */
  private guardEdges() {
    const me = this.me
    const m = me.motor
    if (this.flying || !m.grounded || this.speed < 0.1) return
    const len = this.heading.length()
    if (len < 0.05) return
    const ahead = this.ability.radius * 0.6 + CELL * 0.5 + this.speed * 0.16
    const x = this.heading.x / len
    const z = this.heading.z / len
    if (this.firm(me.at.x + x * ahead, me.at.z + z * ahead)) return
    // Standing somewhere that counts as blocked, such as against a wall. Leaving it is fine.
    if (!this.firm(me.at.x, me.at.z) && !this.steep(x, z, ahead)) return
    // Slide along the edge if one side is open.
    for (const s of [1, -1]) {
      const sx = x * 0.35 - z * s * 0.94
      const sz = z * 0.35 + x * s * 0.94
      if (!this.firm(me.at.x + sx * ahead, me.at.z + sz * ahead)) continue
      this.heading.set(sx, 0, sz).multiplyScalar(len)
      this.speed *= 0.8
      return
    }
    this.speed = 0
    this.heading.set(0, 0, 0)
  }

  /** Does the ground fall away in this direction? */
  private steep(x: number, z: number, ahead: number): boolean {
    const { at, ai } = this.me
    const tile = ai.grid.tileAt(at.x + x * ahead, at.z + z * ahead)
    if (!tile) return false
    return ai.grid.find(tile, at.x + x * ahead, at.z + z * ahead, at.y, 1.2, this.ability.step + ahead) < 0
  }

  // --- jumping ---

  private beginLink(to: Vector3) {
    const me = this.me
    const m = me.motor
    if (!m.grounded || m.control < 0.7) return
    const p = this.profile
    const up = p?.jump.gravity ?? 20
    const down = p?.jump.fall ?? 26
    const rise = to.y - me.at.y
    const flat = Math.hypot(to.x - me.at.x, to.z - me.at.z)
    const top = Math.max(rise, 0) + 0.45 + flat * 0.09
    const vy = Math.sqrt(2 * up * top)
    const seconds = vy / up + Math.sqrt((2 * (top - rise)) / down)
    launch(m, v.set((to.x - me.at.x) / seconds, vy, (to.z - me.at.z) / seconds), 0)
    this.link = { to: to.clone(), time: 0, length: seconds }
  }

  private followLink(dt: number) {
    const l = this.link as Link
    const m = this.me.motor
    l.time += dt
    const x = l.to.x - this.me.at.x
    const z = l.to.z - this.me.at.z
    const d = Math.hypot(x, z)
    const run = this.profile?.air.speed ?? 3
    const left = Math.max(0.05, l.length - l.time)
    // Steer gently toward the landing spot, no faster than the jump needs.
    m.intent.move.set(x, 0, z).multiplyScalar(d < 0.1 ? 0 : Math.min(1, d / left / run) / d)
    m.intent.sprint = false
    if ((l.time > 0.15 && m.grounded) || l.time > l.length + 1.5) {
      this.link = null
      if (d > 1.3 || Math.abs(l.to.y - this.me.at.y) > 1) {
        // Fell short. Think again, and after a second failure look for a way that doesn't need jumping.
        this.dropPath()
        this.replan = true
        this.sincePath = 9
        if (++this.missed >= 2) {
          this.missed = 0
          this.groundedUntil = this.me.now + 12
        }
      } else this.missed = 0
      this.speed = 0
      this.wait = 0
      this.mark.copy(this.me.at)
    }
  }

  // --- getting unstuck ---

  private watchProgress(dt: number) {
    this.markTime += dt
    if (this.markTime < 0.5) return
    const me = this.me
    const moved = Math.hypot(me.at.x - this.mark.x, me.at.z - this.mark.z)
    const wanted = this.speedOf(this.pace) * this.markTime
    this.mark.copy(me.at)
    const slow = !this.arrived && moved < wanted * 0.18 && me.motor.control > 0.6
    this.markTime = 0
    if (!slow) {
      this.stuck = Math.max(0, this.stuck - 1)
      return
    }
    const before = this.stuck
    this.stuck += 0.5
    const p = legTuning.patience
    if (before < p && this.stuck >= p) {
      this.detour = 0.7
      this.detourSide = me.rng.sign() as 1 | -1
      this.replan = true
      this.sincePath = 9
    } else if (before < p * 2 && this.stuck >= p * 2) {
      if (this.profile?.jump.on) requestMove(me.motor, 'jump')
      this.detour = 0.9
      this.detourSide = this.detourSide === 1 ? -1 : 1
    } else if (before < p * 4 && this.stuck >= p * 4) {
      this.failed = true
      this.rescue()
    } else if (this.stuck > p * 6) this.stuck = p
  }

  /** Wedged somewhere it can't leave. If nobody is looking, put it back where it can walk. */
  private rescue() {
    const me = this.me
    const { grid } = me.ai
    if (this.ability.fly || grid.stands(me.at.x, me.at.z, me.at.y, this.ability, 0.6, 0.6)) return
    const spot = grid.nearest(me.at, this.ability, 5)
    if (spot && !me.ai.conditions.seen(me.at)) me.warp(spot)
  }

  // --- flight ---

  private decideFlying() {
    const me = this.me
    const { at, ai } = me
    compass.clear()
    const dx = this.at.x - at.x
    const dz = this.at.z - at.z
    const d = Math.hypot(dx, dz) || 1e-6
    let level = this.at.y
    switch (this.order) {
      case 'to':
        compass.want(dx / d, dz / d, 1, 0.6)
        break
      case 'circle': {
        const off = clamp((d - this.radius) / 3, -1, 1)
        compass.want((-dz / d) * this.side, (dx / d) * this.side, 1 - Math.abs(off) * 0.6, 0.7)
        if (Math.abs(off) > 0.05) compass.want((dx / d) * Math.sign(off), (dz / d) * Math.sign(off), Math.abs(off), 0.5)
        break
      }
      case 'away':
        compass.want(-dx / d, -dz / d, 1, 0.1)
        break
      case 'drift': {
        const len = Math.hypot(this.at.x, this.at.z) || 1
        compass.want(this.at.x / len, this.at.z / len, 1, 0.6)
        level = at.y - this.altitude
        break
      }
    }
    this.keepSpace()
    this.stayInside()
    compass.pick(this.chosen)
    // Rise over whatever is ahead.
    let climb = 0
    const { physics } = ai
    if (physics && this.chosen.lengthSq() > 0) {
      const look = 2 + this.speed * 0.6
      v.set(at.x, at.y + 0.5, at.z)
      const hit = physics.raycast(v, w.copy(this.chosen).normalize(), look, { layers: ai.walls })
      if (hit) climb = 1 - hit.distance / look
    }
    const ground = ai.land?.heightAt(at.x, at.z) ?? level
    const goal = Math.max(level + this.altitude, ground + Math.min(1.2, this.altitude))
    const lift = clamp((goal - at.y) / 2.5, -1, 1)
    this.chosen.y = clamp(lift + climb * 1.5, -1, 1)
    if (this.chosen.length() > 1) this.chosen.normalize()
    if (this.arrived && Math.abs(goal - at.y) > 0.6) this.arrived = false
  }
}

/** How far a character is from facing a point, in degrees. */
export const offFacing = (yaw: number, from: Vector3, to: { x: number; z: number }) =>
  Math.abs(angleDelta(yaw, yawOf(to.x - from.x, to.z - from.z))) * (180 / Math.PI)
