import { DEG, type Entity, type Game, hypot, saturate, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { Attacks } from './attacks.ts'
import { Crowd } from './crowd.ts'
import type { CancelInto, GuardStyle, MoveInput, Moveset } from './moves.ts'
import { type FireOptions, Projectiles } from './projectiles.ts'
import { Reactions } from './reactions.ts'
import { Relations } from './relations.ts'
import { Fighter, Reaction, rules } from './state.ts'
import { buildStatus, clearStatus } from './status.ts'
import {
  Combatant,
  type CombatantData,
  type CombatService,
  type HitEvent,
  type HitResult,
  type HitSpec,
  type PendingHit,
  type Strike,
  type Threat,
} from './types.ts'
import { bodyOf, facingOf, flat, middle, nearest } from './util.ts'

const PLAIN_GUARD: GuardStyle = { angle: 80, chip: 0.12, strength: 100, parry: 10 }
const FRAME = 1 / 60

const toward = new Vector3()
const point = new Vector3()

/** The rules of every fight. Install it with `combatModule`, and reach it with `game.service('combat')`. */
export class Combat implements CombatService {
  readonly game: Game
  readonly relations = new Relations()
  readonly modifiers: ((hit: PendingHit) => void)[] = []
  readonly crowd: Crowd
  readonly attacks: Attacks
  readonly reactions: Reactions
  readonly projectiles: Projectiles

  constructor(game: Game) {
    this.game = game
    this.crowd = new Crowd(this)
    this.reactions = new Reactions(this)
    this.attacks = new Attacks(this)
    this.projectiles = new Projectiles(this)
  }

  // --- who ---

  hostile(a: Entity, b: Entity): boolean {
    const x = this.game.world.get(a, Combatant)
    const y = this.game.world.get(b, Combatant)
    return x !== undefined && y !== undefined && a !== b && this.relations.hostile(x.team, y.team)
  }

  /** Would a blow from one land on the other? Also true for breakable objects, which nobody is hostile to. */
  canHurt(attacker: Entity, target: Entity): boolean {
    const x = this.game.world.get(attacker, Combatant)
    const y = this.game.world.get(target, Combatant)
    if (!y) return false
    // Traps and turrets that aren't combatants themselves hurt everyone.
    return !x || this.relations.hurts(x.team, y.team)
  }

  /** Living, targetable combatants whose bodies are within `radius` of a point, nearest first. */
  near(at: Vector3, radius: number, accept?: (e: Entity) => boolean): Entity[] {
    const found: { e: Entity; d: number }[] = []
    this.game.world.each([Combatant, Transform], (e, c, t) => {
      if (c.dead || c.protected || Math.abs(t.position.x - at.x) > radius + 4 || Math.abs(t.position.z - at.z) > radius + 4) return
      const body = bodyOf(this.game, e)
      if (!body) return
      const d = nearest(body, at, point)
      if (d <= radius && (!accept || accept(e))) found.push({ e, d })
    })
    return found.sort((a, b) => a.d - b.d || a.e - b.e).map((f) => f.e)
  }

  // --- blows ---

  strike(target: Entity, spec: HitSpec, from: Strike): HitEvent | null {
    const { world } = this.game
    const c = world.exists(target) ? world.get(target, Combatant) : undefined
    const { attacker } = from
    if (!c || c.dead || c.protected) return null
    if (attacker !== null && attacker !== target && !this.canHurt(attacker, target)) return null
    const r = world.need(target, Reaction)
    if (r.safe > 0) return null

    const hit: HitEvent = {
      target,
      attacker,
      spec,
      result: 'hit',
      damage: 0,
      at: from.at.clone(),
      direction: from.direction.clone(),
      critical: false,
    }

    const m = world.get(target, Motor)
    if (this.attacks.untouchable(target)) return this.report(hit, 'immune')
    if (m && m.invulnerable > 0) {
      if (r.sinceDodge > 1) return this.report(hit, 'immune')
      if (spec.dodgeable) {
        this.report(hit, 'dodged')
        if (r.sinceDodge <= rules.perfectDodge && !r.perfect && attacker !== null) this.perfectDodge(target, attacker)
        return hit
      }
    }

    const pending: PendingHit = {
      target,
      strike: from,
      spec,
      damage: spec.damage,
      poise: spec.poise,
      critical: this.isOpen(target, c, from),
    }
    const covered = c.guarding && this.covers(target, from)
    pending.guarded = covered && spec.blockable
    if (covered && spec.parryable && c.guardTime < r.parryWindow - 1e-6) return this.parry(hit, c)

    for (const change of this.modifiers) change(pending)
    const affinity = c.affinity[spec.element] ?? 1
    if (affinity === 0) return this.report(hit, 'immune')
    let damage = pending.damage * affinity
    if (damage < 0) {
      this.heal(target, -damage, attacker)
      return this.report(hit, 'immune')
    }
    if (covered && spec.blockable) return this.block(hit, c, damage, pending.poise)

    hit.critical = pending.critical
    if (hit.critical) damage *= rules.critical
    hit.damage = damage
    this.wound(c, attacker, damage)
    this.report(hit, c.hp <= 0 ? 'killed' : 'hit')
    if (c.hp <= 0) this.die(target, c, hit)
    else {
      for (const s of spec.status) this.addStatus(target, s.name, s.amount, attacker)
      this.reactions.answer(hit, pending.poise)
    }
    return hit
  }

  strikeArea(
    at: Vector3,
    radius: number,
    spec: HitSpec,
    o: { attacker: Entity | null; falloff?: number; direction?: Vector3; cover?: boolean },
  ): HitEvent[] {
    const { attacker, falloff = 0, direction, cover = false } = o
    const out: HitEvent[] = []
    for (const e of this.near(at, radius, (e) => e !== attacker && (attacker === null || this.canHurt(attacker, e)))) {
      const body = bodyOf(this.game, e)
      if (!body) continue
      if (cover && !this.exposed(at, middle(body.at, body.height), e)) continue
      const contact = new Vector3()
      const k = 1 - falloff * saturate(nearest(body, at, contact) / Math.max(radius, 1e-6))
      if (k <= 0.02) continue
      const away =
        direction?.clone() ??
        flat({ x: body.at.x - at.x, z: body.at.z - at.z }) ??
        new Vector3(0, 0, -1).applyAxisAngle(UP, facingOf(this.game, e) + Math.PI)
      const scaled =
        k > 0.999
          ? spec
          : { ...spec, damage: spec.damage * k, poise: spec.poise * k, knockback: spec.knockback * k, launch: spec.launch * k }
      const hit = this.strike(e, scaled, { attacker, at: contact, direction: away })
      if (hit) out.push(hit)
    }
    return out
  }

  /** Nothing solid between a blast and a body. */
  private exposed(at: Vector3, to: Vector3, e: Entity) {
    point.copy(at)
    point.y += 0.35
    return this.game.service('physics').clear(point.clone(), to, { layers: Layer.terrain | Layer.static, ignore: e })
  }

  private wound(c: CombatantData, attacker: Entity | null, damage: number) {
    c.hp = Math.max(Math.min(c.floor, c.hp), c.hp - damage)
    if (c.hp < 1e-6) c.hp = 0
    if (attacker !== null) c.lastAttacker = attacker
  }

  private report(hit: HitEvent, result: HitResult): HitEvent {
    hit.result = result
    if (result !== 'dodged' && result !== 'immune') this.game.world.need(hit.target, Reaction).sinceHit = 0
    this.game.events.emit('combat:hit', hit)
    return hit
  }

  /** Struck from behind, or with its balance broken. */
  private isOpen(target: Entity, c: CombatantData, from: Strike): boolean {
    if (from.attacker === null || from.attacker === target) return false
    if (c.staggered > 0) return true
    const to = this.sourceOf(target, from)
    if (!to || c.team === 'object') return false
    const yaw = facingOf(this.game, target)
    return -Math.sin(yaw) * to.x - Math.cos(yaw) * to.z < -Math.cos(rules.backAngle * DEG)
  }

  private covers(target: Entity, from: Strike): boolean {
    const to = this.sourceOf(target, from)
    if (!to) return true
    const yaw = facingOf(this.game, target)
    return -Math.sin(yaw) * to.x - Math.cos(yaw) * to.z >= Math.cos(this.guardOf(target).angle * DEG)
  }

  /** Level direction from a target to whoever is hitting it. Up close that is where they stand, not which way the blade moves. */
  private sourceOf(target: Entity, from: Strike): Vector3 | null {
    const { world } = this.game
    const b = world.get(target, Transform)
    const a = from.attacker === null ? undefined : world.get(from.attacker, Transform)
    if (a && b) {
      toward.subVectors(a.position, b.position)
      const d = hypot(toward.x, toward.z)
      if (d > 0.05 && d < 6) return flat(toward, toward)
    }
    return flat({ x: -from.direction.x, z: -from.direction.z }, toward)
  }

  private die(target: Entity, c: CombatantData, hit: HitEvent) {
    c.dead = true
    c.hitstun = 0
    c.staggered = 0
    this.guard(target, false)
    this.attacks.end(target, true)
    this.reactions.fall(hit)
    this.game.events.emit('combat:death', { entity: target, killer: hit.attacker, spec: hit.spec })
  }

  // --- defense ---

  guardOf(e: Entity): GuardStyle {
    return this.attacks.moveset(e)?.guard ?? PLAIN_GUARD
  }

  guard(e: Entity, up: boolean) {
    const { world, events } = this.game
    const c = world.get(e, Combatant)
    const r = world.get(e, Reaction)
    if (!c || !r || c.guarding === up) return
    if (up && (!this.steady(e) || !this.attacks.cancel(e, 'guard'))) return
    c.guarding = up
    c.guardTime = 0
    if (up) r.parryWindow = this.guardOf(e).parry * FRAME * (r.sinceGuard < rules.guardSpam ? 0.5 : 1)
    else r.sinceGuard = 0
    events.emit('combat:guard', { entity: e, up })
  }

  private parry(hit: HitEvent, c: CombatantData): HitEvent {
    const { world } = this.game
    const { target, attacker, spec } = hit
    c.guardStrength = Math.min(1, c.guardStrength + 0.25)
    const r = world.need(target, Reaction)
    r.blockstun = 0
    this.report(hit, 'parried')
    // Arrows and spells are turned aside by whoever owns them. Only a weapon in hand pulls its owner off balance.
    if (attacker !== null && spec.tags.includes('melee')) {
      const f = world.get(target, Fighter)
      if (this.reactions.deflect(attacker, target, hit.direction) && f) f.riposte = { target: attacker, left: rules.riposteTime }
    }
    return hit
  }

  private block(hit: HitEvent, c: CombatantData, damage: number, poise: number): HitEvent {
    const style = this.guardOf(hit.target)
    // A block never kills, however tired the arm behind it.
    hit.damage = Math.min(damage * style.chip, Math.max(0, c.hp - 1))
    this.wound(c, hit.attacker, hit.damage)
    c.guardStrength -= poise / style.strength
    this.report(hit, 'blocked')
    if (c.guardStrength > 1e-6) {
      this.reactions.brace(hit, poise)
      return hit
    }
    c.guardStrength = 0
    this.guard(hit.target, false)
    this.reactions.stagger(hit.target, hit.attacker, rules.guardBreakTime, 'guardbreak', hit.direction)
    return hit
  }

  /** @internal A blow landed where someone stood a moment ago. It doesn't get closer than that. */
  _nearMiss(target: Entity, attacker: Entity, spec: HitSpec, at: Vector3, direction: Vector3) {
    this.report(
      { target, attacker, spec, result: 'dodged', damage: 0, at: at.clone(), direction: direction.clone(), critical: false },
      'dodged',
    )
    this.perfectDodge(target, attacker)
  }

  private perfectDodge(e: Entity, attacker: Entity) {
    const { world, events } = this.game
    const r = world.need(e, Reaction)
    r.perfect = true
    r.image = null
    const f = world.get(e, Fighter)
    if (f) f.counter = { target: attacker, left: rules.counterTime }
    events.emit('combat:perfectDodge', { entity: e, attacker })
  }

  // --- acting ---

  /** On its feet and in control of its body, whether or not it's busy attacking. */
  steady(e: Entity): boolean {
    const { world } = this.game
    const c = world.get(e, Combatant)
    if (c && (c.dead || c.hitstun > 0 || c.staggered > 0)) return false
    const r = world.get(e, Reaction)
    return !r || (r.kind !== 'airborne' && r.kind !== 'down' && r.kind !== 'rising' && r.blockstun <= 0)
  }

  canAct(e: Entity): boolean {
    const r = this.game.world.get(e, Reaction)
    return this.steady(e) && !(r && r.frozen > 0) && this.attacks.linkable(e)
  }

  attack(e: Entity, move: string, target: Entity | null = null): boolean {
    return this.canAct(e) && this.attacks.begin(e, move, target)
  }
  movesOf(e: Entity): Moveset {
    const set = this.attacks.moveset(e)
    if (!set) throw new Error(`Entity ${e} has no Fighter component, so it has no moveset`)
    return set
  }
  press(e: Entity, input: MoveInput) {
    this.attacks.press(e, input)
  }
  hold(e: Entity, input: MoveInput, down: boolean) {
    const f = this.game.world.get(e, Fighter)
    if (f) f.holding[input] = down
  }
  cancel(e: Entity, into: CancelInto): boolean {
    return this.steady(e) && this.attacks.cancel(e, into)
  }
  switchWeapon(e: Entity, index: number) {
    const f = this.game.world.get(e, Fighter)
    if (f && index !== f.weapon && index >= 0 && index < f.weapons.length) f.switchTo = index
  }
  threats(e: Entity): Threat[] {
    return this.attacks.threats(e)
  }
  requestAttack(e: Entity, target: Entity, o?: { ranged?: boolean }): boolean {
    return this.crowd.request(e, target, o)
  }
  releaseAttack(e: Entity) {
    this.crowd.release(e)
  }
  fire(owner: Entity | null, projectile: string, o: FireOptions): Entity {
    return this.projectiles.fire(owner, projectile, o)
  }
  lockOn(e: Entity, target: Entity | null) {
    const f = this.game.world.get(e, Fighter)
    if (!f || f.lockOn === target) return
    f.lockOn = target
    this.game.events.emit('combat:lockOn', { entity: e, target })
  }

  // --- condition ---

  heal(e: Entity, amount: number, source: Entity | null = null) {
    const c = this.game.world.get(e, Combatant)
    if (!c || c.dead || amount <= 0) return
    const healed = Math.min(amount, c.maxHp - c.hp)
    c.hp += healed
    if (healed > 0) this.game.events.emit('combat:heal', { entity: e, amount: healed, source })
  }

  restore(e: Entity) {
    const { world, events } = this.game
    const c = world.get(e, Combatant)
    if (!c) return
    this.guard(e, false)
    this.attacks.end(e, true)
    const f = world.get(e, Fighter)
    if (f) {
      f.queued = f.chain = f.counter = f.riposte = null
      f.airMoves = 0
    }
    for (const status of [...c.status.keys()]) clearStatus(this.game, e, status)
    const healed = c.maxHp - c.hp
    c.hp = c.maxHp
    c.poise = c.maxPoise
    c.staggered = c.hitstun = 0
    c.dead = false
    const r = world.get(e, Reaction)
    if (r) Object.assign(r, Reaction.make())
    if (healed > 0) events.emit('combat:heal', { entity: e, amount: healed, source: null })
  }

  addStatus(e: Entity, status: string, amount: number, _source: Entity | null = null) {
    buildStatus(this.game, e, status, amount)
  }

  freeze(e: Entity, seconds: number) {
    const r = this.game.world.get(e, Reaction)
    const frames = Math.round(seconds / FRAME)
    if (!r || frames <= r.frozen) return
    r.frozen = frames
    this.game.events.emit('combat:freeze', { entity: e, seconds: frames * FRAME })
  }

  stagger(e: Entity, seconds: number, by: Entity | null = null) {
    this.reactions.stagger(e, by, seconds, 'stagger', this.game.world.get(e, Reaction)?.direction ?? new Vector3(0, 0, 1))
  }
}

const UP = new Vector3(0, 1, 0)
