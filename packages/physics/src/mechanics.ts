import RAPIER from '@dimforge/rapier3d-compat'
import { clamp, type Entity, type Game, type GameModule, hash01, type Impact, Order, Transform } from '@gf/core'
import { Quaternion, type Vector2, Vector3 } from 'three'
import type { DestructionService } from './destruction.ts'
import {
  Ball,
  type BallOptions,
  Grip,
  Hinge,
  type HingeOptions,
  type Holder,
  Joint,
  type JointHost,
  type JointOptions,
  Slider,
  type SliderOptions,
  type SpringOptions,
} from './joints.ts'
import { Cart, type CartOptions, Door, type DoorOptions } from './mechanisms.ts'
import { Ragdoll, type RagdollOptions } from './ragdoll.ts'
import { Rope, type RopeOptions } from './ropes.ts'
import { Body, type PhysicsService } from './service.ts'
import { materialStrength } from './structure-materials.ts'

declare module '@gf/core' {
  interface ServiceMap {
    mechanics: Mechanics
  }
  interface GameEvents {
    /** A joint gave way. `load` is what it carried, in newtons. */
    'joint:break': { joint: Joint; at: Vector3; load: number }
    'rope:add': { rope: Rope }
    'rope:remove': { rope: Rope }
    /** A rope was cut, burned through, or pulled apart. `rest` is the half that's no longer tied to the start. */
    'rope:part': { rope: Rope; rest: Rope; at: Vector3 }
    'door:move': { door: Door; at: Vector3; to: 'open' | 'closed' | 'forced' | 'stuck' }
    /** Something hit the water. `size` is about how wide it is, in meters. */
    'water:splash': { at: Vector3; speed: number; size: number }
  }
}

/** Water that things can fall into. `land.water` fits. */
export interface Pool {
  surfaceAt(x: number, z: number, out?: any): { height: number; normal: Vector3; flow: Vector2 } | null
  splash?(x: number, z: number, radius: number, strength: number): void
}

/** The wind that ropes and hanging things feel. `render.environment.wind` fits. */
export interface Weather {
  direction: { x: number; y: number }
  /** m/s. */
  speed: number
  gust?: number
}

export interface HangOptions extends BallOptions {
  /** What it hangs from. Leave out for the world. */
  on?: Holder
  /** Swing about this axis only, as a sign on two hooks does. */
  axis?: Vector3
  /** Square meters that catch the wind. Default 0.1. */
  sail?: number
}

const p = new Vector3()
const v = new Vector3()
const air = new Vector3()
const turn = new Quaternion()
/** Kilograms in a cubic meter of water. */
const WATER = 1000

/**
 * Things that are joined, hung, tied, and hinged. Every position is a world
 * position. What a joint holds can be an entity with a `Body`, a piece of a
 * building, or null for the world.
 */
export class Mechanics implements JointHost {
  readonly game: Game
  readonly physics: PhysicsService
  readonly joints = new Set<Joint>()
  readonly ropes = new Set<Rope>()
  readonly doors = new Set<Door>()
  readonly ragdolls = new Set<Ragdoll>()
  weather: Weather = { direction: { x: 0.8, y: 0.6 }, speed: 4, gust: 0.5 }
  /** Set it for games without `land`. */
  water: Pool | null = null
  /** Colliders whose contacts strain a joint. */
  private readonly pressing = new Map<number, Joint>()
  private readonly sails = new Map<Joint, { entity: Entity; area: number }>()
  /** How much of each thing was under water a step ago. */
  private readonly wet = new WeakMap<object, number>()
  private time = 0

  constructor(game: Game, physics: PhysicsService) {
    this.game = game
    this.physics = physics
  }

  private grip(holder: Holder, at: Vector3): Grip {
    return new Grip(this, holder, at)
  }
  private keep<T extends Joint>(j: T): T {
    this.joints.add(j)
    if (j.strength < Number.POSITIVE_INFINITY)
      for (const { data, rigid } of [j.a, j.b]) {
        if (!data || !rigid.isDynamic()) continue
        for (let i = 0; i < rigid.numColliders(); i++) {
          const c = rigid.collider(i)
          c.setActiveEvents(c.activeEvents() | RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          c.setContactForceEventThreshold(Math.min(c.contactForceEventThreshold() || Number.POSITIVE_INFINITY, j.strength * 0.1))
          this.pressing.set(c.handle, j)
        }
      }
    return j
  }
  /** @internal Something pressed hard on a collider that belongs to a joint. */
  pressed(a: number, b: number, force: number) {
    for (const c of [a, b]) {
      const j = this.pressing.get(c)
      if (!j) continue
      j.pressed += force
      const other = this.physics.world.getCollider(c === a ? b : a)
      if (other) this.physics.absolute(other.translation(p), j.pressedFrom)
    }
  }

  // --- joining ---

  /** Lets `b` turn about an axis through `at`: wheels, seesaws, levers. */
  hinge(a: Holder, b: Entity, o: HingeOptions): Hinge {
    return this.keep(new Hinge(this, this.grip(a, o.at), this.grip(b, o.at), o))
  }
  /** Lets `b` turn every way around `at`. */
  ball(a: Holder, b: Entity, o: BallOptions): Ball {
    return this.keep(new Ball(this, this.grip(a, o.at), this.grip(b, o.at), o))
  }
  /** Lets `b` slide along an axis: a portcullis, a lift. */
  slider(a: Holder, b: Entity, o: SliderOptions): Slider {
    return this.keep(new Slider(this, this.grip(a, o.at), this.grip(b, o.at), o))
  }
  /** Fixes `b` in place until something pulls it off. */
  weld(a: Holder, b: Entity, o: JointOptions): Joint {
    const ga = this.grip(a, o.at)
    const gb = this.grip(b, o.at)
    const inverse = (g: Grip) => g.turn(new Quaternion()).conjugate()
    return this.keep(new Joint(this, 'weld', ga, gb, RAPIER.JointData.fixed(ga.local, inverse(ga), gb.local, inverse(gb)), o))
  }
  /** A spring from `at` on `a` to `to` on `b`. */
  spring(a: Holder, b: Entity, o: SpringOptions): Joint {
    const ga = this.grip(a, o.at)
    const gb = this.grip(b, o.to)
    return this.keep(
      new Joint(
        this,
        'spring',
        ga,
        gb,
        RAPIER.JointData.spring(o.length ?? o.at.distanceTo(o.to), o.stiffness ?? 800, o.damping ?? 20, ga.local, gb.local),
        o,
      ),
    )
  }
  /** Hang something by a point on it, so that it swings in the wind: a lantern, a sign, a cage. */
  hang(entity: Entity, o: HangOptions): Joint {
    const from = o.on ?? null
    const j = o.axis
      ? this.hinge(from, entity, { ...o, axis: o.axis, limits: undefined, drag: o.drag ?? 0.7 })
      : this.ball(from, entity, { drag: 0.7, ...o })
    this.sails.set(j, { entity, area: o.sail ?? 0.1 })
    return j
  }
  remove(j: Joint) {
    if (!this.joints.delete(j)) return
    this.sails.delete(j)
    for (const [c, owner] of this.pressing) if (owner === j) this.pressing.delete(c)
    j.dispose()
  }

  /** Tie a rope or a chain between two things, or let one hang. */
  rope(o: RopeOptions): Rope {
    const r = new Rope(this, o)
    this.ropes.add(r)
    this.game.events.emit('rope:add', { rope: r })
    return r
  }
  /** Part a rope at the place nearest to a point. Returns the half that no longer hangs from its start. */
  cutRope(r: Rope, at: Vector3): Rope {
    const { t } = r.nearest(at)
    const where = r.at(t, new Vector3())
    const rest = r.cut(t)
    this.ropes.add(rest)
    this.game.events.emit('rope:add', { rope: rest })
    this.game.events.emit('rope:part', { rope: r, rest, at: where })
    return rest
  }
  removeRope(r: Rope) {
    if (!this.ropes.delete(r)) return
    r.dispose()
    this.game.events.emit('rope:remove', { rope: r })
  }

  /** Make an entity with a `Body` into a door. */
  door(entity: Entity, o: DoorOptions): Door {
    const d = new Door(
      this,
      entity,
      this.hinge(o.on ?? null, entity, {
        at: o.at,
        axis: o.axis ?? UP,
        limits: o.swing ?? [-1.9, 1.9],
        strength: o.strength ?? 45_000,
        drag: 1.4,
      }),
      o,
    )
    this.doors.add(d)
    return d
  }
  /** Put wheels on something. */
  cart(chassis: Entity, o: CartOptions): Cart {
    return new Cart(this, chassis, o)
  }

  /** Let a character go limp. */
  ragdoll(o: RagdollOptions): Ragdoll {
    const r = new Ragdoll(this, o)
    this.ragdolls.add(r)
    return r
  }
  removeRagdoll(r: Ragdoll) {
    if (this.ragdolls.delete(r)) r.dispose()
  }

  /** What's at a point that something could hang from: a piece of a building, or null, which is the world. */
  holderAt(at: Vector3, reach = 0.4): Holder {
    const { destruction } = this
    let best: Holder = null
    let low = reach
    for (const s of destruction?.structures ?? []) {
      if (s.middle.distanceTo(at) > s.reach + reach) continue
      s.toLocal(at, p)
      s.plan.pieces.forEach((piece, i) => {
        // Distance to the box or planes around it, in its own space.
        v.copy(p).sub(air.fromArray(piece.position)).applyQuaternion(turn.fromArray(piece.quaternion).conjugate())
        let d = Number.NEGATIVE_INFINITY
        for (const f of s.blueprint.solids[i].faces) d = Math.max(d, v.x * f.nx + v.y * f.ny + v.z * f.nz - f.d)
        if (d >= low || (s.active && (s.nodes[i].state === 'gone' || s.nodes[i].state === 'split'))) return
        low = d
        best = { structure: s, piece: i }
      })
    }
    return best
  }

  private get destruction(): DestructionService | undefined {
    return this.game.maybe('destruction')
  }

  /** Air velocity at a point: weather with its gusts, and any whirlwind that magic has raised. */
  breeze = (at: Vector3, out: Vector3): Vector3 => {
    const { direction: d, speed, gust = 0.5 } = this.weather
    const { time: t } = this
    const phase = at.x * 0.11 + at.z * 0.07
    const puff = 1 + gust * (0.6 * Math.sin(t * 0.9 - phase) + 0.4 * Math.sin(t * 2.3 - phase * 2.7 + 1.3))
    // Near the ground, air moves at a fraction of the speed that weather is measured at.
    out.set(d.x, 0, d.y).multiplyScalar(speed * 0.45 * puff)
    for (const f of this.destruction?.fields ?? []) out.add(f.wind(at, gusts))
    return out
  }

  // --- each step ---

  /** @internal Before the solver runs. */
  before(dt: number) {
    this.time += dt
    for (const j of this.joints) {
      if (j.alive) j.follow()
      else this.remove(j)
    }
    for (const r of this.ropes) r.follow()
    for (const { entity, area } of this.sails.values()) this.blow(entity, area, dt)
    this.swim(dt)
    const whirling = this.destruction?.fields.some((f) => f.kind === 'vortex' || f.kind === 'gust')
    if (whirling) for (const r of this.ragdolls) r.drift(this.breeze, dt)
  }

  /** @internal After it. */
  after(dt: number) {
    const g = -this.physics.world.gravity.y
    for (const j of this.joints) {
      if (!j.strained(g, dt)) continue
      const at = j.a.at(new Vector3())
      const { load } = j
      this.remove(j)
      this.game.events.emit('joint:break', { joint: j, at, load })
    }
    for (const r of [...this.ropes]) {
      if (r.strained(g, dt)) this.cutRope(r, r.at(0.2 + 0.6 * hash01(this.time, r.length, 5), new Vector3()))
      if (r.burning > 0) this.char(r, dt)
      r.step(dt, g, this.breeze)
    }
    for (const d of this.doors) {
      if (this.joints.has(d.hinge)) d.step()
      else this.doors.delete(d)
    }
    for (const r of this.ragdolls) r.step(dt)
  }

  private blow(e: Entity, area: number, dt: number) {
    const b = this.game.world.get(e, Body)?.rigid
    const t = this.game.world.get(e, Transform)
    if (!b?.isDynamic() || !t) return
    this.breeze(t.position, air).sub(b.linvel(v) as Vector3)
    const speed = air.length()
    if (speed < 0.6) return
    b.applyImpulse(air.multiplyScalar(Math.min(0.6 * 1.2 * area * speed * dt, (b.mass() * 0.2) / Math.max(1, speed))), true)
  }

  private char(r: Rope, dt: number) {
    r.burning += dt
    // Thick ropes last longer.
    if (r.burning < 1.2 + r.radius * 90) return
    r.burning = 0
    this.cutRope(r, r.at(0.25 + 0.5 * hash01(r.length, this.time, 3), new Vector3()))
  }

  // --- water ---

  private get pool(): Pool | null {
    return this.water ?? (this.game.maybe('land' as never) as { water?: Pool } | undefined)?.water ?? null
  }

  /** Rubble and bodies in water: wood floats, stone sinks slowly, and everything slows down. Entities have `Floats` for that. */
  private swim(dt: number) {
    const { pool } = this
    if (!pool) return
    const g = -this.physics.world.gravity.y
    for (const c of this.destruction?.clusters ?? []) {
      if (!c.awake || c.resting || c.forming || c.field) continue
      const s = pool.surfaceAt(c.center.x, c.center.z)
      const under = s ? clamp((s.height - c.center.y + c.radius * 0.6) / (1.2 * c.radius), 0, 1) : 0
      this.enter(c, under, c.center, c.velocity.y, c.radius, s?.height ?? 0)
      if (!s || under <= 0) continue
      let volume = 0
      for (const n of c.nodes) volume += n.mass / materialStrength[n.material].density
      const lift = Math.min(2.2, (WATER * volume) / Math.max(1e-6, c.mass))
      const keep = Math.exp(-dt * under * (1.3 + c.velocity.length() * 0.35))
      v.copy(c.velocity)
      v.x = s.flow.x + (v.x - s.flow.x) * keep
      v.z = s.flow.y + (v.z - s.flow.y) * keep
      v.y = v.y * keep + g * lift * under * dt
      c.setVelocity(v)
      c.setSpin(p.copy(c.spin).multiplyScalar(Math.exp(-dt * under * 2)))
    }
    for (const r of this.ragdolls) {
      if (r.frozen) continue
      for (const l of r.limbs.values()) {
        r.center(l, p)
        const s = pool.surfaceAt(p.x, p.z)
        const under = s ? clamp((s.height - p.y + 0.12) / 0.24, 0, 1) : 0
        const b = l.body
        if (!b) continue
        const now = b.linvel(v) as Vector3
        this.enter(l, under, p, now.y, 0.3, s?.height ?? 0)
        if (!s || under <= 0) continue
        const m = b.mass()
        b.applyImpulse(v.set((s.flow.x - now.x) * 2, g * 1.03 - now.y * 2, (s.flow.y - now.z) * 2).multiplyScalar(m * under * dt), true)
      }
    }
    this.game.world.each([Body, Transform], (_e, b, t) => {
      if (b.type !== 'dynamic' || !b.rigid || b.rigid.isSleeping()) return
      const s = pool.surfaceAt(t.position.x, t.position.z)
      const size = Math.cbrt(b.rigid.mass() / Math.max(1, b.density))
      this.enter(b, s ? clamp((s.height - t.position.y + size / 2) / size, 0, 1) : 0, t.position, b.velocity.y, size, s?.height ?? 0)
    })
  }

  /** Notice when something goes under. */
  private enter(thing: object, under: number, at: Vector3, fall: number, size: number, level: number) {
    const was = this.wet.get(thing) ?? 0
    if (under === was) return
    this.wet.set(thing, under)
    if (was > 0.02 || under <= 0.02 || fall > -1.4) return
    this.pool?.splash?.(at.x, at.z, size * 0.8, clamp(-fall / 9, 0.1, 1))
    this.game.events.emit('water:splash', { at: new Vector3(at.x, level, at.z), speed: -fall, size })
  }

  // --- what happens to the world ---

  /** @internal */
  impact(i: Impact) {
    // A copy, because halves of what's cut join the set.
    for (const r of [...this.ropes]) {
      const { distance } = r.nearest(i.at)
      if (distance > i.radius) continue
      const k = 1 - distance / i.radius
      r.push(i.at, i.radius, (away, near) => {
        if (i.direction) return v.copy(i.direction).multiplyScalar(i.power * near * 0.5)
        return v.copy(away).setLength(i.power * near * 0.5)
      })
      if (i.element === 'fire' && r.kind === 'rope' && k * i.power > 3) r.burning = Math.max(r.burning, 0.01)
      // Iron takes several times what hemp does.
      if (k * i.power > (r.kind === 'chain' ? 46 : 17)) this.cutRope(r, i.at)
    }
    for (const d of this.ragdolls) d.blast(i.at, i.radius, i.power * 0.6, i.direction)
  }

  /** @internal A blade passed through. */
  slash(at: Vector3, normal: Vector3, extent: number) {
    for (const r of [...this.ropes]) {
      if (r.kind === 'chain' && r.radius > 0.03) continue
      const { points } = r
      for (let i = 0; i < r.count - 1; i++) {
        p.fromArray(points, i * 3).sub(at)
        v.fromArray(points, i * 3 + 3).sub(at)
        const a = p.dot(normal)
        const b = v.dot(normal)
        if (a > 0 === b > 0) continue
        p.lerp(v, a / (a - b))
        if (p.length() > extent) continue
        this.cutRope(r, p.add(at).clone())
        break
      }
    }
  }

  dispose() {
    for (const r of [...this.ropes]) this.removeRope(r)
    for (const j of [...this.joints]) this.remove(j)
    for (const r of [...this.ragdolls]) this.removeRagdoll(r)
  }
}

const UP = new Vector3(0, 1, 0)
const gusts = new Vector3()

/** Hinges, ropes, doors, carts, and ragdolls. Install after `physicsModule`, and after `destructionModule` if you use it. */
export function mechanicsModule(): GameModule {
  return {
    name: 'mechanics',
    needs: ['physics'],
    init(game) {
      const m = new Mechanics(game, game.service('physics'))
      game.provide('mechanics', m)
      m.physics.onContact((a, b, force) => m.pressed(a, b, force))
      game.events.on('world:impact', (i) => m.impact(i))
      game.events.on('world:cut', (c) => m.slash(c.at, c.normal, c.extent))
      game.system('fixed', Order.fixed.physics - 10, 'mechanics:before', (dt) => m.before(dt))
      game.system('fixed', Order.fixed.physics + 10, 'mechanics:after', (dt) => m.after(dt))
    },
  }
}
