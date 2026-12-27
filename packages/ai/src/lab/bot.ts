import { Combatant, type CombatService, type Threat } from '@gf/combat'
import { Projectile } from '@gf/combat/projectiles'
import { Fighter, Reaction } from '@gf/combat/state'
import { clamp, type Entity, type Game, Rng, Transform, yawOf } from '@gf/core'
import { Motor, requestMove } from '@gf/movement'
import { Solid } from '@gf/physics'
import { Vector3 } from 'three'
import { areaDistance } from '../attacks/area.ts'
import type { Strike } from '../attacks/strikes.ts'
import { Fixture } from '../bosses/fight.ts'
import { type Being, heightOf, radiusOf } from '../crowd.ts'
import type { Ai } from '../service.ts'
import type { Answer } from '../types.ts'

/** How well a bot plays. It only knows what a player could see: warnings, windups, and openings. */
export interface BotSkill {
  name: string
  /** Without this, it just keeps swinging. */
  defends: boolean
  /** Seconds before it acts on something it sees. */
  reaction: number
  /** How often it picks the right answer to an attack. */
  reads: number
  /** Typical error in timing a dodge, jump, or parry, in seconds. */
  timing: number
  /** How often it parries rather than blocks when both would work. */
  parries: number
  /** How often it keeps swinging when it should defend. */
  greed: number
}

export const skills = {
  /** Never defends. It should lose to anything tougher than a common enemy. */
  reckless: { name: 'reckless', defends: false, reaction: 0.3, reads: 0, timing: 0.1, parries: 0, greed: 1 },
  /** Someone on their first tries: a beat late, sometimes wrong, sometimes greedy. */
  average: { name: 'average', defends: true, reaction: 0.28, reads: 0.84, timing: 0.05, parries: 0.22, greed: 0.16 },
  /** Someone who has fought this a hundred times. */
  expert: { name: 'expert', defends: true, reaction: 0.17, reads: 0.985, timing: 0.018, parries: 0.6, greed: 0.03 },
} satisfies Record<string, BotSkill>

type Plan = Answer | 'block' | 'none'

/** Something the bot has noticed and decided about. */
interface Read {
  seen: number
  /** When it has had time to react. */
  known: number
  plan: Plan
  /** Added to the ideal moment. */
  error: number
  done: boolean
  last: number
}

/** Seconds a light swing commits it for. */
const SWING = 0.36
/** The same move by the same attacker, landing at about the same time, is one danger. */
const moveKey = (x: Threat, now: number) => `m${x.attacker}:${x.move}:${Math.round((now + x.seconds) * 4)}`
const v = new Vector3()
const w = new Vector3()

/** Plays a character the way a person would, through the same intents and buttons. */
export class Bot {
  readonly entity: Entity
  readonly skill: BotSkill
  /** Drinks left, and the share of health each gives back. */
  flasks: number
  sip: number
  /** Meters at which it starts swinging. */
  reach = 1.9
  target: Entity | null = null
  /** What it's doing, for debugging. */
  doing = ''

  private readonly game: Game
  private readonly ai: Ai
  private readonly combat: CombatService
  private readonly rng: Rng
  private readonly reads = new Map<string, Read>()
  private guardFrom = 0
  private guardUntil = 0
  private busyUntil = 0
  private drinking = 0
  private pressed = 0
  private pick = 0
  private strafe = 1
  /** How close it has come to its target on foot, for how long it hasn't come closer, and how much longer it goes around. */
  private walk = { to: -1 as Entity, closest: Number.POSITIVE_INFINITY, stalled: 0, detour: 0 }
  /** Shots someone is about to loose at it. */
  private volley: { by: Entity; from: number; until: number } | null = null
  /** It has seen someone wind up, and holds its own swings from then until then. */
  private wary = { from: 0, until: 0 }

  constructor(game: Game, entity: Entity, skill: BotSkill, o: { seed?: number; flasks?: number; sip?: number } = {}) {
    this.game = game
    this.entity = entity
    this.skill = skill
    this.ai = game.service('ai')
    this.combat = game.service('combat')
    this.rng = new Rng(o.seed ?? 1)
    this.flasks = o.flasks ?? 0
    this.sip = o.sip ?? 0.45
    // Every attack begins with a pose. Anyone paying attention stops swinging when they see it.
    game.events.on('ai:attack', (a) => {
      if (!skill.defends || a.target !== entity || !this.rng.chance(skill.reads) || this.rng.chance(skill.greed)) return
      const b = this.ai.crowd.get(a.entity)
      const at = game.world.get(entity, Transform)?.position
      if (!b || !at || Math.hypot(b.t.position.x - at.x, b.t.position.z - at.z) > radiusOf(b) + 5) return
      this.wary.from = this.ai.now + skill.reaction * clamp(this.rng.gauss(1, 0.2), 0.6, 1.8)
      this.wary.until = this.wary.from + 0.5
    })
    // More than one shot is a reason to keep the guard up.
    game.events.on('ai:aim', (a) => {
      if (!skill.defends || a.target !== entity || a.count < 2 || !this.rng.chance(skill.reads)) return
      const from = this.ai.now + a.seconds
      this.volley = { by: a.entity, from, until: from + a.count * a.every + 0.4 }
    })
  }

  /** Decide and act. Call once per fixed step, before movement. */
  step(dt: number) {
    const { world } = this.game
    const m = world.get(this.entity, Motor)
    const c = world.get(this.entity, Combatant)
    const t = world.get(this.entity, Transform)
    if (!m || !c || !t || c.dead) return
    const now = this.ai.now
    m.intent.move.set(0, 0, 0)
    m.intent.sprint = false
    m.intent.face = null
    if (now % 1 < dt) for (const [k, r] of this.reads) if (now - r.last > 1) this.reads.delete(k)
    this.look(t.position, m)

    if (this.drinking > 0) {
      const before = this.drinking
      this.drinking -= dt
      this.doing = 'drinking'
      // The healing comes partway through, so being hit early wastes it.
      if (c.hitstun > 0 || c.staggered > 0) this.drinking = 0
      else if (before > 0.35 && this.drinking <= 0.35) this.combat.heal(this.entity, c.maxHp * this.sip)
      m.intent.move.set(0, 0, 0)
      return
    }
    this.guard(now)
    if (this.skill.defends && this.defend(now, t.position)) return
    if (now < this.busyUntil) return
    if (this.drink(t.position, c.hp / c.maxHp)) return
    this.fight(now, dt, t.position)
  }

  private look(at: Vector3, m: { intent: { look: Vector3 } }) {
    const goal = this.target === null ? null : this.game.world.get(this.target, Transform)?.position
    if (goal) m.intent.look.set(goal.x - at.x, 0, goal.z - at.z).normalize()
  }

  // --- defending ---

  private read(key: string, now: number, right: Plan, others: readonly Plan[]): Read {
    let r = this.reads.get(key)
    if (!r) {
      const { rng, skill } = this
      const plan = rng.chance(skill.reads) ? right : rng.pick(others)
      r = {
        seen: now,
        known: now + skill.reaction * clamp(rng.gauss(1, 0.22), 0.55, 1.9),
        // Greed is seeing it coming and swinging anyway.
        plan: rng.chance(skill.greed) ? 'none' : plan,
        error: rng.gauss(0, skill.timing),
        done: false,
        last: now,
      }
      this.reads.set(key, r)
    }
    r.last = now
    return r
  }

  /** What it made of a swing, if it has seen it. The moment of landing shifts a little with hit stop. */
  private readOf(x: Threat, now: number): Read | undefined {
    return this.reads.get(moveKey(x, now)) ?? this.reads.get(moveKey(x, now - 0.25))
  }

  /** Answer the most pressing danger it knows about. Returns true if that takes all its attention. */
  private defend(now: number, at: Vector3): boolean {
    const me = this.ai.crowd.get(this.entity)
    if (!me) return false
    const r = radiusOf(me)
    let best: { seconds: number; act: () => boolean } | null = null
    for (const s of this.ai.strikes.active) {
      const { telegraph: g } = s
      if (!this.combat.hostile(g.source, this.entity) || s.struck.has(this.entity)) continue
      const read = this.read(`s${g.id}`, now, this.planFor(g.answer), ['none', 'dodge', 'block', 'move'])
      if (now < read.known || read.plan === 'none') continue
      // Moving areas matter if they'll sweep over where it stands. Others matter while it's inside.
      const seconds = this.ai.strikes.arrival(s, at.x, at.z, r + 0.5, 3)
      const homing = !g.locked && g.phase === 'warning' && seconds === null && this.aimsAt(s)
      if (seconds === null && !homing) continue
      const left = seconds ?? g.seconds - g.time
      if (!best || left < best.seconds) best = { seconds: left, act: () => this.answerStrike(s, read, left, at) }
    }
    for (const x of this.combat.threats(this.entity)) {
      const read = this.readOf(x, now) ?? this.read(moveKey(x, now), now, this.planForMove(x), ['none', 'dodge', 'block'])
      read.last = now
      if (now < read.known || read.plan === 'none' || read.done) continue
      if (!best || x.seconds < best.seconds) best = { seconds: x.seconds, act: () => this.answerMove(x, read, at) }
    }
    const shot = this.incomingShot(now, at)
    if (shot && (!best || shot.seconds < best.seconds)) best = shot
    if (!best && this.volley) {
      if (now > this.volley.until) this.volley = null
      else if (now > this.volley.from - 0.1) {
        const p = this.game.world.get(this.volley.by, Transform)?.position
        if (p) this.game.world.need(this.entity, Motor).intent.face = yawOf(p.x - at.x, p.z - at.z)
        this.doing = 'guarding against shots'
        this.raise(now, 0.15)
        return true
      }
    }
    return best ? best.act() : false
  }

  private aimsAt(s: Strike) {
    return s.target === this.entity
  }
  private planFor(a: Answer): Plan {
    if (a === 'parry') return this.rng.chance(this.skill.parries) ? 'parry' : this.rng.chance(0.6) ? 'block' : 'dodge'
    return a
  }
  private planForMove(x: Threat): Plan {
    const { rng, skill } = this
    if (x.parryable && rng.chance(skill.parries)) return 'parry'
    if (x.dodgeable && rng.chance(x.blockable ? 0.5 : 1)) return 'dodge'
    return x.blockable ? 'block' : 'dodge'
  }

  private answerStrike(s: Strike, read: Read, left: number, at: Vector3): boolean {
    const g = s.telegraph
    const me = this.ai.crowd.get(this.entity)
    const depth = this.wayOut(s, at, me ? radiusOf(me) : 0.35)
    const m = this.game.world.need(this.entity, Motor)
    const speed = 7
    this.doing = `${read.plan} ${g.attack}`
    switch (read.plan) {
      case 'interrupt':
        return false
      case 'cover': {
        const hide = this.coverFrom(g.source, at)
        if (!hide) return this.dodgeWhen(left + read.error < 0.1, v, read)
        w.subVectors(hide, at)
        if (Math.hypot(w.x, w.z) > 0.35) this.go(w, true)
        return true
      }
      case 'jump': {
        if (!m.grounded) return true
        if (left + read.error < 0.17) {
          requestMove(m, 'jump')
          m.intent.jumpHeld = true
          return true
        }
        return left < 0.5
      }
      case 'parry':
        return this.guardAt(left, read, 0.075, 0.22)
      case 'block':
        return this.guardAt(left, read, 0.3, 0.45)
      case 'dodge':
        // Walk out if there's time, and dodge if there isn't.
        if (depth > 0 && left > depth / speed + 0.35) {
          this.go(v, true)
          return true
        }
        return this.dodgeWhen(left + read.error < 0.11, depth > 0 ? v : this.sideways(g.source, at), read)
      default: {
        // Roll through a wall that's sweeping around, against its turn.
        if (s.def.spin) {
          const x = at.x - g.at.x
          const z = at.z - g.at.z
          return this.dodgeWhen(left + read.error < 0.12, w.set(-z * s.def.spin, 0, x * s.def.spin), read)
        }
        if (depth <= -0.1 && (g.phase === 'live' || g.locked)) return false
        const need = (depth + 0.3) / speed
        // Skilled players finish what they're doing first.
        if (left > need + 0.3 + (1 - this.skill.reads) * 1.2) return false
        if (depth > 0 && left < need - 0.08) return this.dodgeWhen(left + read.error < 0.11, v, read)
        if (depth <= 0) this.go(this.sideways(g.source, at), true)
        else this.go(v, true)
        return true
      }
    }
  }

  /** The shortest open way out of a marked area, into `v`. Returns how far it is, or 0 when already outside. */
  private wayOut(s: Strike, at: Vector3, r: number): number {
    const g = s.telegraph
    const inside = -areaDistance(g.area, g.at, g.yaw, at.x, at.z)
    v.set(0, 0, 0)
    if (inside < -r - 0.05) return 0
    const physics = this.game.maybe('physics')
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      const x = Math.sin(a)
      const z = Math.cos(a)
      for (let d = 0.4; d < Math.min(best, 9); d += 0.4) {
        if (areaDistance(g.area, g.at, g.yaw, at.x + x * d, at.z + z * d) < r + 0.05) continue
        const wall = physics?.raycast(w.set(at.x, at.y + 0.9, at.z), new Vector3(x, 0, z), d + 0.3, { layers: Solid })
        if (!wall) {
          best = d
          v.set(x, 0, z)
        }
        break
      }
    }
    return best === Number.POSITIVE_INFINITY ? Math.max(0, inside) + r : best
  }

  private answerMove(x: Threat, read: Read, at: Vector3): boolean {
    this.doing = `${read.plan} ${x.move}`
    if (read.plan === 'parry') return this.guardAt(x.seconds, read, 0.07, 0.2)
    if (read.plan === 'block') return this.guardAt(x.seconds, read, 0.28, x.lasts + 0.3)
    return this.dodgeWhen(x.seconds + read.error < 0.1, this.sideways(x.attacker, at), read)
  }

  private incomingShot(now: number, at: Vector3): { seconds: number; act: () => boolean } | null {
    let best: { seconds: number; act: () => boolean } | null = null
    const { world } = this.game
    for (const e of world.query(Projectile)) {
      const s = world.get(e, Projectile)
      const t = world.get(e, Transform)
      if (!s || !t || s.stuck || s.owner === null) continue
      const x = at.x - t.position.x
      const z = at.z - t.position.z
      const d = Math.hypot(x, z)
      const speed = Math.hypot(s.velocity.x, s.velocity.z)
      if (d > 14 || speed < 1 || !this.combat.hostile(s.owner, this.entity)) continue
      if ((s.velocity.x * x + s.velocity.z * z) / (speed * d || 1) < 0.93) continue
      const owner = s.owner
      const seconds = Math.max(0, d - 0.5) / speed
      const read = this.read(`p${e}`, now, this.rng.chance(this.skill.parries) ? 'parry' : 'dodge', ['none', 'block'])
      if (now < read.known || read.plan === 'none' || read.done) continue
      if (best && best.seconds <= seconds) continue
      best = {
        seconds,
        act: () => {
          this.doing = `${read.plan} a shot`
          if (read.plan === 'parry') return this.guardAt(seconds, read, 0.07, 0.2)
          if (read.plan === 'block') return this.guardAt(seconds, read, 0.25, 0.3)
          return this.dodgeWhen(seconds + read.error < 0.1, this.sideways(owner, at), read)
        },
      }
    }
    return best
  }

  /** Raise the guard `early` seconds before a blow lands and hold it for `hold`. */
  private guardAt(left: number, read: Read, early: number, hold: number): boolean {
    if (read.done) return this.ai.now < this.guardUntil
    this.faceTarget()
    if (left + read.error > early) return left < 0.45
    read.done = true
    this.raise(this.ai.now, hold)
    return true
  }

  private raise(now: number, hold: number) {
    if (now >= this.guardUntil) this.guardFrom = now
    this.guardUntil = now + hold
    this.guard(now)
  }
  /** Works like the player's button: a fresh press cuts a swing short if it can, and a held one waits for it to end. */
  private guard(now: number) {
    if (now >= this.guardUntil) this.combat.guard(this.entity, false)
    else if (now === this.guardFrom || !this.game.world.get(this.entity, Fighter)?.attack) this.combat.guard(this.entity, true)
  }

  private dodgeWhen(ready: boolean, direction: { x: number; z: number }, read: Read): boolean {
    if (read.done) return this.ai.now < this.busyUntil
    if (!ready) return false
    const m = this.game.world.need(this.entity, Motor)
    const len = Math.hypot(direction.x, direction.z) || 1
    m.intent.move.set(direction.x / len, 0, direction.z / len)
    requestMove(m, 'dodge')
    read.done = true
    this.busyUntil = this.ai.now + 0.2
    return true
  }

  private sideways(from: Entity, at: Vector3): Vector3 {
    const p = this.game.world.get(from, Transform)?.position
    if (!p) return w.set(1, 0, 0)
    const x = at.x - p.x
    const z = at.z - p.z
    const d = Math.hypot(x, z) || 1
    return w.set(-z / d + (x / d) * 0.3, 0, x / d + (z / d) * 0.3)
  }

  private coverFrom(source: Entity, at: Vector3): Vector3 | null {
    const p = this.game.world.get(source, Transform)?.position
    if (!p) return null
    let best: Vector3 | null = null
    let near = Number.POSITIVE_INFINITY
    this.game.world.each([Fixture, Transform], (_e, f, t) => {
      if (f.risen < 0.8) return
      const x = t.position.x - p.x
      const z = t.position.z - p.z
      const d = Math.hypot(x, z)
      if (d < 0.5) return
      const r = 'radius' in f.shape ? f.shape.radius : 1
      const hide = new Vector3(t.position.x + (x / d) * (r + 0.7), at.y, t.position.z + (z / d) * (r + 0.7))
      const far = Math.hypot(hide.x - at.x, hide.z - at.z)
      if (far < near) {
        near = far
        best = hide
      }
    })
    return best
  }

  // --- everything else ---

  private drink(at: Vector3, health: number): boolean {
    if (this.flasks <= 0 || health > 0.42 || !this.combat.canAct(this.entity)) return false
    const threatened = this.skill.defends && (this.ai.strikes.active.length > 0 || this.nearest(at) < 3.5)
    if (threatened) {
      // Make some room first, unless there's hardly any health left to lose.
      if (health > 0.2 || this.rng.chance(0.96)) {
        if (this.target !== null && this.nearest(at) < 6) {
          const p = this.game.world.get(this.target, Transform)?.position
          if (p) this.go(w.set(at.x - p.x, 0, at.z - p.z), true)
          this.doing = 'making room'
          return true
        }
        return false
      }
    }
    this.flasks--
    this.drinking = 0.95
    this.game.events.emit('ai:opening', { entity: this.entity, kind: 'heal', seconds: 0.95 })
    return true
  }
  private nearest(at: Vector3) {
    let d = Number.POSITIVE_INFINITY
    for (const b of this.ai.crowd.all)
      if (b.body && !b.body.dead && this.combat.hostile(b.entity, this.entity))
        d = Math.min(d, Math.hypot(b.t.position.x - at.x, b.t.position.z - at.z) - radiusOf(b))
    return d
  }

  /** Go for whoever is open, or whoever is nearest. */
  private choose(at: Vector3) {
    let best: Entity | null = null
    let score = Number.POSITIVE_INFINITY
    for (const b of this.ai.crowd.all) {
      const c = b.body
      if (!c || c.dead || c.protected || !this.combat.hostile(this.entity, b.entity)) continue
      const p = b.t.position
      let d = Math.hypot(p.x - at.x, p.z - at.z) - radiusOf(b)
      if (p.y - at.y > 2.4 || this.below(b, at)) d += 30
      if (b.entity === this.target) d -= 1.5
      // Anyone who plays for a minute learns to go for whoever keeps sending more.
      if (b.mind?.role === 'support') d -= 6
      if (c.staggered > 0) d -= 6
      const owner = this.ai.ownerOf(b.entity)
      if (owner !== b.entity) {
        if ((this.ai.crowd.get(owner)?.body?.staggered ?? 0) > 0) d -= 8
        // Weak points glow. Nobody has to be told to hit them.
        if (this.hurts(b.entity)) d -= 4
      }
      if (d < score) {
        score = d
        best = b.entity
      }
    }
    this.target = best
  }
  /** Too far below its feet for a blade to reach, as when it stands on a giant's back and wants a leg. */
  private below(b: Being, at: Vector3) {
    return at.y - b.t.position.y > heightOf(b) + 0.3
  }
  /** Whether this is a part that hurts the boss more than the rest of it. */
  private hurts(part: Entity) {
    for (const f of this.ai.fights)
      for (const b of f.bosses) for (const p of b.parts) if (p.entity === part) return (p.def.share ?? 0.6) > 1
    return false
  }
  /** Walk toward something, and around whatever turns out to be in the way. */
  private approach(to: Entity, gap: number, x: number, z: number, dt: number) {
    const { walk } = this
    if (walk.to !== to) Object.assign(walk, { to, closest: Number.POSITIVE_INFINITY, stalled: 0, detour: 0 })
    if (gap < walk.closest - 0.25) {
      walk.closest = gap
      walk.stalled = 0
    } else walk.stalled += dt
    if (walk.stalled > 0.6) {
      walk.detour = 0.7
      walk.stalled = 0
      walk.closest = gap
      this.strafe *= -1
    }
    walk.detour -= dt
    const s = walk.detour > 0 ? this.strafe : 0
    this.go(w.set(x * (s ? 0.25 : 1) - z * s, 0, z * (s ? 0.25 : 1) + x * s), gap > 4)
  }

  private fight(now: number, dt: number, at: Vector3) {
    const { world } = this.game
    if (now >= this.pick) {
      this.pick = now + 0.3
      this.choose(at)
      if (this.rng.chance(0.1)) this.strafe *= -1
    }
    const e = this.target
    const b = e === null ? undefined : this.ai.crowd.get(e)
    if (e === null || !b?.body || b.body.dead) {
      this.doing = 'nothing to fight'
      return
    }
    const p = b.t.position
    const x = p.x - at.x
    const z = p.z - at.z
    const gap = Math.hypot(x, z) - radiusOf(b) - 0.35
    const m = world.need(this.entity, Motor)
    const f = world.get(this.entity, Fighter)
    const r = world.get(this.entity, Reaction)
    if (this.below(b, at)) {
      // Get down: off the side of whoever it's standing on, or over the edge toward them.
      this.doing = 'getting down'
      const perch = this.ai.ownerOf(e)
      const q = perch === e ? null : world.get(perch, Transform)?.position
      if (f?.attack) return
      if (q) this.go(Math.hypot(at.x - q.x, at.z - q.z) > 0.2 ? w.set(at.x - q.x, 0, at.z - q.z) : w.set(1, 0, 0), false)
      else this.go(w.set(x, 0, z), false)
      return
    }
    if (gap > this.reach) {
      const wait = this.skill.defends && this.marked(now, at, x, z)
      this.doing = wait ? 'waiting at the edge' : 'closing in'
      if (!f?.attack && !wait) this.approach(e, gap, x, z, dt)
      return
    }
    this.doing = 'attacking'
    m.intent.face = yawOf(x, z)
    if (gap < 0.05 && !f?.attack) this.go(w.set(-x, 0, -z), false)
    this.pressed -= dt
    if (this.pressed > 0 || !this.combat.canAct(this.entity) || (r?.blockstun ?? 0) > 0) return
    if (p.y - at.y > 1.9 + heightOf(b) * 0.2) {
      if (m.grounded && this.rng.chance(0.03)) requestMove(m, 'jump')
      return
    }
    // Someone careful doesn't start a swing they can't finish.
    if (now >= this.wary.from && now < this.wary.until) return
    if (this.skill.defends && this.soonest(now, at) < SWING) return
    const open = b.body.staggered > 0.9 || (this.ai.openingOf(this.ai.ownerOf(e), now, 'stagger') !== null && this.skill.defends)
    this.guardUntil = 0
    this.combat.press(this.entity, open && this.rng.chance(0.6) ? 'heavy' : 'light')
    this.pressed = 0.05
  }

  /** Whether the next step in a direction leads onto ground it knows is about to be struck. */
  private marked(now: number, at: Vector3, x: number, z: number): boolean {
    const d = Math.hypot(x, z) || 1
    for (const s of this.ai.strikes.active) {
      const g = s.telegraph
      const read = this.reads.get(`s${g.id}`)
      if (g.answer !== 'move' || s.def.spin || !read || now < read.known || read.plan === 'none') continue
      const left = this.ai.strikes.arrival(s, at.x + (x / d) * 1.2, at.z + (z / d) * 1.2, 0.8, 1)
      if (left !== null && (g.phase === 'warning' || g.active - g.live < 0.8)) return true
    }
    return false
  }

  /** Seconds until the next blow it has noticed and means to do something about. */
  private soonest(now: number, at: Vector3): number {
    const minds = (r: Read | undefined) => r !== undefined && now >= r.known && r.plan !== 'none'
    let s = Number.POSITIVE_INFINITY
    for (const x of this.combat.threats(this.entity)) if (minds(this.readOf(x, now))) s = Math.min(s, x.seconds)
    for (const k of this.ai.strikes.active) {
      if (!minds(this.reads.get(`s${k.telegraph.id}`))) continue
      const left = this.ai.strikes.arrival(k, at.x, at.z, 0.9, 1.2)
      if (left !== null) s = Math.min(s, left)
    }
    return s
  }

  private faceTarget() {
    const p = this.target === null ? null : this.game.world.get(this.target, Transform)?.position
    const at = this.game.world.get(this.entity, Transform)?.position
    if (p && at) this.game.world.need(this.entity, Motor).intent.face = yawOf(p.x - at.x, p.z - at.z)
  }

  private go(d: { x: number; z: number }, sprint: boolean) {
    const m = this.game.world.need(this.entity, Motor)
    const len = Math.hypot(d.x, d.z)
    if (len < 1e-3) return
    m.intent.move.set(d.x / len, 0, d.z / len)
    m.intent.sprint = sprint
  }
}
