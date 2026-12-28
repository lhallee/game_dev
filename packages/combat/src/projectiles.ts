import { angleDelta, clamp, DEG, defineComponent, type Entity, hypot, Player, at as place, Transform, yawOf } from '@gf/core'
import { Motor } from '@gf/movement'
import { Solid } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { type AttackRun, Reaction, rules } from './state.ts'
import type { ShotVolume } from './swings.ts'
import { isTarget } from './targeting.ts'
import { Combatant, type HitEvent, type HitSpec, hitSpec } from './types.ts'
import { bodyOf, facingOf, middle } from './util.ts'

/** Anything that flies and hits: arrows, thrown knives, bolts, stones. */
export interface ProjectileDef {
  id: string
  /** Meters per second when it leaves. */
  speed: number
  /** Downward pull in m/s². 0 flies straight. */
  gravity: number
  radius: number
  /** Seconds before it gives up. */
  life: number
  hit: HitSpec
  /** Degrees per second it can bend toward its target. */
  homing: number
  /** Bodies it passes through before stopping. */
  pierce: number
  /** Surfaces it bounces off before stopping. */
  bounce: number
  /** Seconds it stays stuck in whatever it hits. 0 vanishes at once. */
  stick: number
  /** Turns around when parried. */
  reflect: boolean
  /** What to draw. The feel layer or `@gf/procgen` knows it by this name. */
  look: string
  /** Turns end over end, like an axe, at this many degrees per second. */
  spin: number
}

export const projectiles = new Map<string, ProjectileDef>()

export function defineProjectile(init: Partial<Omit<ProjectileDef, 'hit'>> & { id: string; hit?: Partial<HitSpec> }): ProjectileDef {
  const def: ProjectileDef = {
    speed: 40,
    gravity: 6,
    radius: 0.06,
    life: 5,
    homing: 0,
    pierce: 0,
    bounce: 0,
    stick: 8,
    reflect: true,
    look: init.id,
    spin: 0,
    ...init,
    hit: hitSpec({ knockback: 2, ...init.hit, tags: ['ranged', ...(init.hit?.tags ?? [])] }),
  }
  projectiles.set(def.id, def)
  return def
}

export interface ProjectileData {
  def: ProjectileDef
  owner: Entity | null
  target: Entity | null
  velocity: Vector3
  spec: HitSpec
  age: number
  pierced: number
  bounced: number
  struck: Set<Entity>
  /** Stopped: in the world, or in a body it moves along with. */
  stuck: { in: Entity | null; offset: Vector3; turn: number; left: number } | null
}

export const Projectile = defineComponent<ProjectileData>('Projectile', () => ({
  def: undefined as unknown as ProjectileDef,
  owner: null,
  target: null,
  velocity: new Vector3(),
  spec: hitSpec(),
  age: 0,
  pierced: 0,
  bounced: 0,
  struck: new Set(),
  stuck: null,
}))

export interface FireOptions {
  from: Vector3
  /** Doesn't need to be unit length. */
  direction: Vector3
  /** Who it is meant for, if it can home. */
  target?: Entity | null
  /** Multiplies its speed. */
  speed?: number
  /** Replaces the hit in its definition. */
  spec?: HitSpec
}

declare module '@gf/core' {
  interface GameEvents {
    'combat:shot': { entity: Entity; projectile: string; owner: Entity | null; at: Vector3; velocity: Vector3 }
    /** It struck something, turned around, or ran out. `target` is null when it hit the world. */
    'combat:shotEnd': {
      entity: Entity
      projectile: string
      at: Vector3
      normal: Vector3
      target: Entity | null
      result: 'hit' | 'blocked' | 'reflected' | 'world' | 'gone'
      surface: string
    }
  }
}

const FORWARD = new Vector3(0, 0, -1)
const UP = new Vector3(0, 1, 0)
const goal = new Vector3()
const dir = new Vector3()
const spin = new Quaternion()

export class Projectiles {
  private readonly combat: Combat
  constructor(combat: Combat) {
    this.combat = combat
  }
  private get game() {
    return this.combat.game
  }

  fire(owner: Entity | null, id: string, o: FireOptions): Entity {
    const def = projectiles.get(id)
    if (!def) throw new Error(`No projectile named "${id}". Known: ${[...projectiles.keys()].join(', ')}`)
    const velocity = o.direction
      .clone()
      .normalize()
      .multiplyScalar(def.speed * (o.speed ?? 1))
    const { world, events } = this.game
    const t = place(o.from.x, o.from.y, o.from.z)
    t.value.quaternion.setFromUnitVectors(FORWARD, dir.copy(velocity).normalize())
    const e = world.spawn(
      t,
      Projectile({
        def,
        owner,
        target: o.target ?? null,
        velocity,
        spec: o.spec ?? def.hit,
        struck: new Set(owner === null ? [] : [owner]),
      }),
    )
    events.emit('combat:shot', { entity: e, projectile: id, owner, at: o.from.clone(), velocity: velocity.clone() })
    return e
  }

  /** Everything a `shot` in a moveset lets loose, aimed at the attack's target or where the shooter is looking. */
  volley(e: Entity, run: AttackRun, v: ShotVolume, spec: HitSpec) {
    const { world } = this.game
    const t = world.get(e, Transform)
    const def = projectiles.get(v.projectile)
    if (!t) return
    if (!def)
      throw new Error(`Move "${run.move.id}" shoots "${v.projectile}", which isn't defined. Known: ${[...projectiles.keys()].join(', ')}`)
    const yaw = facingOf(this.game, e)
    const from = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(v.forward).add(t.position)
    from.y += v.height
    const speed = def.speed * v.speed
    const aim = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    const to = run.target !== null && isTarget(this.combat, run.target) ? bodyOf(this.game, run.target) : null
    if (to) {
      middle(to.at, to.height, goal)
      // Lead a moving target and allow for the drop.
      const flight = goal.distanceTo(from) / speed
      const m = run.target === null ? undefined : world.get(run.target, Motor)
      if (m) goal.addScaledVector(m.velocity, flight * (world.has(e, Player) ? 1 : rules.enemyLead))
      goal.y += 0.5 * def.gravity * flight * flight
      aim.subVectors(goal, from).normalize()
      // Never straight behind: the body has to be able to make the shot.
      const off = angleDelta(yaw, yawOf(aim.x, aim.z))
      if (Math.abs(off) > 0.9) aim.applyAxisAngle(UP, clamp(off, -0.9, 0.9) - off)
    } else if (world.has(e, Player)) {
      const look = world.get(e, Motor)?.intent.look
      if (look && Math.abs(angleDelta(yaw, yawOf(look.x, look.z))) < 1.2) aim.copy(look)
    }
    aim.normalize()
    if (v.pitch) aim.y += Math.tan(v.pitch * DEG)
    for (let i = 0; i < v.count; i++) {
      const spread = v.count > 1 ? (i / (v.count - 1) - 0.5) * v.spread * DEG : 0
      this.fire(e, v.projectile, {
        from,
        direction: dir.copy(aim).applyAxisAngle(UP, spread).clone(),
        target: run.target,
        speed: v.speed,
        spec: {
          ...def.hit,
          damage: def.hit.damage * (spec.damage / 10),
          poise: def.hit.poise * (spec.poise / 10),
          knockback: def.hit.knockback + Math.max(0, spec.knockback - 3),
        },
      })
    }
  }

  /** @internal */
  _step(dt: number) {
    this.game.world.each([Projectile, Transform], (e, p, t) => {
      p.age += dt
      if (p.stuck) {
        this.cling(e, p, t.position, t.quaternion, dt)
        return
      }
      if (p.age > p.def.life) {
        this.finish(e, p, t.position, UP, null, 'gone', '')
        return
      }
      this.fly(e, p, t.position, t.quaternion, dt)
    })
  }

  private fly(e: Entity, p: ProjectileData, at: Vector3, q: Quaternion, dt: number) {
    const { def } = p
    const v = p.velocity
    if (def.homing > 0 && p.target !== null && isTarget(this.combat, p.target)) {
      const body = bodyOf(this.game, p.target)
      if (body) bend(v, middle(body.at, body.height, goal).sub(at), def.homing * DEG * dt)
    }
    v.y -= def.gravity * dt
    let left = v.length() * dt
    if (left < 1e-5) return
    dir.copy(v).normalize()
    // Everything along this step, nearest first, so a fast arrow can't skip anyone.
    const wall = this.game.service('physics').sphereCast(at, def.radius, dir, left, { layers: Solid, ignore: p.owner ?? undefined })
    if (wall) left = wall.distance
    const bodies = this.alongPath(p, at, dir, left)
    this.nearMisses(p, at, dir, left)
    for (const { o, d } of bodies) {
      const contact = at.clone().addScaledVector(dir, d)
      const hit = this.combat.strike(o, p.spec, { attacker: p.owner, at: contact, direction: dir.clone() })
      p.struck.add(o)
      if (!hit || hit.result === 'dodged') continue
      if (hit.result === 'parried' && def.reflect) {
        this.turnBack(e, p, o, hit)
        at.copy(contact)
        return
      }
      if (hit.result === 'blocked' || hit.result === 'parried') {
        at.copy(contact)
        this.finish(e, p, contact, dir.clone().negate(), o, 'blocked', 'metal')
        return
      }
      if (++p.pierced > def.pierce) {
        at.copy(contact)
        this.finish(e, p, contact, dir.clone().negate(), o, 'hit', 'flesh')
        return
      }
      this.game.events.emit('combat:shotEnd', {
        entity: e,
        projectile: def.id,
        at: contact,
        normal: dir.clone().negate(),
        target: o,
        result: 'hit',
        surface: 'flesh',
      })
    }
    at.addScaledVector(dir, left)
    if (wall) {
      if (p.bounced < def.bounce) {
        p.bounced++
        v.reflect(wall.normal).multiplyScalar(0.72)
        at.addScaledVector(wall.normal, 0.01)
      } else {
        if (wall.entity !== null) this.game.service('physics').push(wall.entity, dir.clone().multiplyScalar(1.5))
        this.game.events.emit('world:impact', {
          at: wall.point,
          radius: 0.25,
          power: 2 + p.spec.poise * 0.15,
          element: p.spec.element,
          direction: dir.clone(),
          source: p.owner ?? undefined,
        })
        this.finish(e, p, wall.point, wall.normal, null, 'world', wall.surface, wall.entity)
        return
      }
    }
    q.setFromUnitVectors(FORWARD, dir.copy(v).normalize())
    if (def.spin) q.multiply(spin.setFromAxisAngle(SIDE, -def.spin * DEG * p.age))
  }

  private alongPath(p: ProjectileData, from: Vector3, dir: Vector3, length: number) {
    const out: { o: Entity; d: number }[] = []
    goal.copy(from).addScaledVector(dir, length * 0.5)
    for (const o of this.combat.near(
      goal,
      length * 0.5 + p.def.radius + 0.05,
      (o) => !p.struck.has(o) && (p.owner === null || this.combat.canHurt(p.owner, o)),
    )) {
      const body = bodyOf(this.game, o)
      if (!body) continue
      const d = rayBody(from, dir, body.at, body.radius + p.def.radius, body.height)
      if (d !== null && d <= length) out.push({ o, d })
    }
    return out.sort((a, b) => a.d - b.d || a.o - b.o)
  }

  /** Passing through the spot someone has just dodged away from is a perfect dodge for them. */
  private nearMisses(p: ProjectileData, from: Vector3, dir: Vector3, length: number) {
    if (p.owner === null || !p.spec.dodgeable) return
    const { owner } = p
    this.game.world.each([Reaction, Combatant], (o, r) => {
      const { image } = r
      if (!image || p.struck.has(o) || !this.combat.canHurt(owner, o)) return
      const { body } = image
      const d = rayBody(from, dir, body.at, body.radius + p.def.radius, body.height)
      if (d === null || d > length) return
      p.struck.add(o)
      this.combat._nearMiss(o, owner, p.spec, from.clone().addScaledVector(dir, d), dir)
    })
  }

  /** Send it back where it came from, faster and angrier. */
  private turnBack(e: Entity, p: ProjectileData, by: Entity, hit: HitEvent) {
    const from = p.owner
    const body = from === null ? null : bodyOf(this.game, from)
    const speed = p.velocity.length() * 1.3
    if (body && from !== null && isTarget(this.combat, from)) {
      middle(body.at, body.height, goal)
      const flight = goal.distanceTo(hit.at) / speed
      goal.y += 0.5 * p.def.gravity * flight * flight
      p.velocity.subVectors(goal, hit.at).setLength(speed)
    } else p.velocity.negate().setLength(speed)
    p.owner = by
    p.target = from
    p.age = 0
    p.struck = new Set([by])
    p.spec = { ...p.spec, damage: p.spec.damage * 1.6, poise: p.spec.poise * 2 }
    this.game.events.emit('combat:shotEnd', {
      entity: e,
      projectile: p.def.id,
      at: hit.at,
      normal: p.velocity.clone().normalize(),
      target: by,
      result: 'reflected',
      surface: 'metal',
    })
  }

  private finish(
    e: Entity,
    p: ProjectileData,
    at: Vector3,
    normal: Vector3,
    target: Entity | null,
    result: 'hit' | 'blocked' | 'world' | 'gone',
    surface: string,
    thing: Entity | null = null,
  ) {
    const { world, events } = this.game
    events.emit('combat:shotEnd', { entity: e, projectile: p.def.id, at: at.clone(), normal: normal.clone(), target, result, surface })
    const host = target ?? thing
    const t = host === null ? undefined : world.get(host, Transform)
    if (p.def.stick <= 0 || result === 'gone' || result === 'blocked') {
      world.destroy(e)
      return
    }
    const turn = host === null ? 0 : facingOf(this.game, host)
    const offset = t ? at.clone().sub(t.position).applyAxisAngle(UP, -turn) : at.clone()
    p.stuck = { in: t ? host : null, offset, turn, left: p.def.stick }
    // However it was tumbling, it goes in point first.
    if (p.def.spin) world.get(e, Transform)?.quaternion.setFromUnitVectors(FORWARD, dir.copy(p.velocity).normalize())
  }

  /** Ride along with whatever it's stuck in. */
  private cling(e: Entity, p: ProjectileData, at: Vector3, q: Quaternion, dt: number) {
    const s = p.stuck
    if (!s) return
    s.left -= dt
    const { world } = this.game
    if (s.left <= 0 || (s.in !== null && !world.exists(s.in))) {
      world.destroy(e)
      return
    }
    const t = s.in === null ? undefined : world.get(s.in, Transform)
    if (!t || s.in === null) return
    const turn = facingOf(this.game, s.in)
    q.premultiply(spin.setFromAxisAngle(UP, turn - s.turn))
    s.turn = turn
    at.copy(s.offset).applyAxisAngle(UP, turn).add(t.position)
  }
}

const SIDE = new Vector3(1, 0, 0)

/** Rotate a velocity toward a direction by at most `most` radians, keeping its speed. */
function bend(v: Vector3, to: Vector3, most: number) {
  const speed = v.length()
  if (speed < 1e-4 || to.lengthSq() < 1e-6) return
  const angle = v.angleTo(to)
  if (angle < 1e-4) return
  const axis = new Vector3().crossVectors(v, to)
  if (axis.lengthSq() < 1e-10) return
  v.applyAxisAngle(axis.normalize(), Math.min(angle, most))
}

/** Distance along a ray to an upright cylinder standing on `at`, or null. Starting inside counts as 0. */
function rayBody(from: Vector3, dir: Vector3, at: Vector3, radius: number, height: number): number | null {
  const ox = from.x - at.x
  const oz = from.z - at.z
  const inY = (d: number) => {
    const y = from.y + dir.y * d
    return y >= at.y - 0.05 && y <= at.y + height + 0.05
  }
  const c = ox * ox + oz * oz - radius * radius
  if (c <= 0 && inY(0)) return 0
  const a = dir.x * dir.x + dir.z * dir.z
  const caps: number[] = []
  if (a > 1e-8) {
    const b = ox * dir.x + oz * dir.z
    const h = b * b - a * c
    if (h >= 0) {
      const d = (-b - Math.sqrt(h)) / a
      if (d >= 0 && inY(d)) caps.push(d)
    }
  }
  // Coming down on the head, or up at the feet.
  for (const y of [at.y, at.y + height]) {
    if (Math.abs(dir.y) < 1e-8) continue
    const d = (y - from.y) / dir.y
    if (d >= 0 && hypot(ox + dir.x * d, oz + dir.z * d) <= radius) caps.push(d)
  }
  return caps.length ? Math.min(...caps) : null
}
