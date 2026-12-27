import { type Entity, Player, Transform } from '@gf/core'
import { launch, Motor, type MotorData } from '@gf/movement'
import { Body, Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import { blockstunOf, Reaction, type ReactionData, type ReactionKind, rules, stunOf } from './state.ts'
import { Combatant, type CombatantData, type HitEvent, hitSpec } from './types.ts'
import { bodyOf, flat, middle } from './util.ts'

type Shown = 'flinch' | 'stagger' | 'airborne' | 'down' | 'rising' | 'wallsplat' | 'guardbreak' | 'parried'

const step = new Vector3()

/** How bodies answer blows: flinching, staggering, flying into walls and each other, falling down, and getting up. */
export class Reactions {
  private readonly combat: Combat
  constructor(combat: Combat) {
    this.combat = combat
  }
  private get game() {
    return this.combat.game
  }

  /** A blow landed and its target lives. */
  answer(hit: HitEvent, poise: number) {
    const { target, attacker, spec, direction } = hit
    const { world } = this.game
    const c = world.need(target, Combatant)
    const r = world.need(target, Reaction)
    const m = world.get(target, Motor)
    r.direction.copy(direction)

    const armored = this.combat.attacks.absorb(target, poise)
    const open = c.staggered > 0
    if (!open) c.poise -= armored ? poise * 0.5 : poise
    const broken = !open && c.poise <= 0
    const flying = r.kind === 'airborne'
    const felt = r.resolve <= 0 && poise >= c.maxPoise * rules.flinchShare
    const flinches = broken || (!armored && (open || flying || r.kind === 'down' || felt))
    if (!flinches) return

    this.combat.attacks.end(target, true)
    this.combat.guard(target, false)
    if (broken) {
      c.staggered = this.briefly(target, rules.staggerTime)
      this.game.events.emit('combat:stagger', { entity: target, attacker })
    }

    const away = spec.knockback / c.weight
    const lift = spec.launch / c.weight
    if (!m) this.knock(target, direction, away, lift)
    if (m && flying) this.juggle(hit, c, r, m, away, lift)
    else if (m && (lift > 4 || away >= rules.throwSpeed)) this.hurl(target, attacker, direction, away, Math.max(lift, away * 0.38))
    else {
      if (m) this.shove(r, direction, away)
      if (r.kind === 'down') return
      if (c.staggered > 0) {
        // Hits on someone already reeling don't restart the pose.
        if (broken) this.become(target, r, 'stagger', c.staggered)
        else this.show(target, 'flinch', stunOf(poise), direction)
      } else {
        c.hitstun = Math.max(c.hitstun, stunOf(poise))
        this.become(target, r, 'flinch', c.hitstun)
      }
    }
  }

  /** Barrels and crates have no feet to stagger on. They just get shoved. */
  private knock(target: Entity, direction: Vector3, away: number, lift: number) {
    if (this.game.world.get(target, Body)?.type !== 'dynamic') return
    const d = flat(direction) ?? new Vector3()
    this.game.service('physics').push(target, d.multiplyScalar(away).setY(Math.max(lift, away * 0.25)))
  }

  /** Keep a body in the air. Each hit lifts a little less, and after enough of them it drops. */
  private juggle(hit: HitEvent, c: CombatantData, r: ReactionData, m: MotorData, away: number, lift: number) {
    r.juggle++
    let up = lift > 0 ? lift : rules.juggleLift * rules.juggleFade ** (r.juggle - 1)
    if (hit.spec.launch < 0) up = hit.spec.launch
    else if (r.juggle > rules.juggleMax) up = -8
    const pushed = Math.max(away * (up < 0 ? 0.6 : 0.32), 0)
    this.toss(
      m,
      step
        .copy(hit.direction)
        .setY(0)
        .multiplyScalar(pushed)
        .setY(up / Math.sqrt(c.weight)),
      up > 0 ? rules.juggleGravity : 1,
    )
    this.throwBy(r, hit.attacker, hit.target)
    this.become(hit.target, r, 'airborne', Number.POSITIVE_INFINITY)
  }

  /** Send a body flying. It hurts whatever it runs into. */
  hurl(target: Entity, by: Entity | null, direction: Vector3, away: number, up: number) {
    const r = this.game.world.need(target, Reaction)
    const m = this.game.world.get(target, Motor)
    if (!m) return
    const d = flat(direction) ?? new Vector3()
    r.push = null
    r.juggle = 0
    this.toss(m, d.multiplyScalar(away).setY(Math.max(up, 2.2)), rules.juggleGravity)
    this.throwBy(r, by, target)
    this.become(target, r, 'airborne', Number.POSITIVE_INFINITY)
  }

  private throwBy(r: ReactionData, by: Entity | null, self: Entity) {
    const struck = new Set<Entity>([self])
    if (by !== null) struck.add(by)
    r.thrown = { by, struck }
  }

  private toss(m: MotorData, v: Vector3, gravity: number) {
    launch(m, v, 1)
    // A drive carries the body on a floatier arc than a jump, so there is time to follow it up.
    m.drive = { velocity: v.clone(), left: 3, gravity }
  }

  private shove(r: ReactionData, direction: Vector3, speed: number) {
    const d = flat(direction)
    if (!d || speed < 0.2) return
    const length = 0.16 + Math.min(0.14, speed * 0.018)
    r.push = { velocity: d.multiplyScalar(speed * 1.5), left: length, length, drive: null }
  }

  /** Hold behind a guard for a moment after blocking. */
  brace(hit: HitEvent, poise: number) {
    const r = this.game.world.need(hit.target, Reaction)
    const c = this.game.world.need(hit.target, Combatant)
    r.blockstun = Math.max(r.blockstun, blockstunOf(poise))
    r.direction.copy(hit.direction)
    this.shove(r, hit.direction, (hit.spec.knockback * 0.6) / c.weight)
  }

  /** A weapon was parried. Returns true if that broke its owner's balance. */
  deflect(attacker: Entity, by: Entity, direction: Vector3): boolean {
    const c = this.game.world.get(attacker, Combatant)
    const r = this.game.world.get(attacker, Reaction)
    if (!c || !r || c.dead) return false
    this.combat.attacks.end(attacker, true, 'parried')
    const back = direction.clone().negate()
    r.direction.copy(back)
    this.shove(r, back, 2.4 / c.weight)
    c.poise -= rules.parryPoise
    // Being parried counts as being hit, or a boss would have its balance back before the next one.
    r.sinceHit = 0
    if (c.poise <= 0) {
      this.stagger(attacker, by, rules.parryStagger, 'parried', back)
      return true
    }
    c.hitstun = Math.max(c.hitstun, rules.parryRecoil)
    r.kind = 'flinch'
    r.time = 0
    this.show(attacker, 'parried', c.hitstun, back)
    return false
  }

  /** Break someone's balance for a while. */
  stagger(e: Entity, by: Entity | null, seconds: number, shown: 'stagger' | 'guardbreak' | 'parried', direction: Vector3) {
    const { world, events } = this.game
    const c = world.get(e, Combatant)
    const r = world.get(e, Reaction)
    if (!c || !r || c.dead) return
    this.combat.attacks.end(e, true, shown === 'parried' ? 'parried' : undefined)
    this.combat.guard(e, false)
    c.poise = 0
    c.staggered = this.briefly(e, seconds)
    events.emit('combat:stagger', { entity: e, attacker: by })
    if (r.kind === 'airborne' || r.kind === 'down') return
    r.kind = 'stagger'
    r.time = 0
    this.show(e, shown, c.staggered, direction)
  }

  /** The last blow. Bodies are thrown a little harder by it, so a kill looks like one. */
  fall(hit: HitEvent) {
    const { target, attacker, spec, direction } = hit
    const { world } = this.game
    const r = world.need(target, Reaction)
    const c = world.need(target, Combatant)
    r.direction.copy(direction)
    if (!world.has(target, Motor) || c.weight > 50) return
    const away = Math.max(4, spec.knockback * 1.25) / c.weight
    const up = Math.max(spec.launch, away * 0.4) / Math.sqrt(c.weight)
    if (spec.launch < 0) this.hurl(target, attacker, direction, away * 0.4, 2.2)
    else this.hurl(target, attacker, direction, away, up)
  }

  /** Players are never held as long as enemies can be. */
  private briefly(e: Entity, seconds: number) {
    return this.game.world.has(e, Player) ? Math.min(seconds, rules.helplessMax * 0.85) : seconds
  }

  private become(e: Entity, r: ReactionData, kind: Exclude<ReactionKind, 'none'>, seconds: number) {
    r.kind = kind
    r.time = 0
    this.show(e, kind, seconds, r.direction)
  }

  private show(entity: Entity, kind: Shown, seconds: number, direction: Vector3) {
    this.game.events.emit('combat:reaction', { entity, kind, direction: direction.clone(), seconds })
  }

  // --- each fixed step ---

  /** @internal First thing in the step: is anyone held still by hit stop? */
  _hold() {
    this.game.world.each([Reaction], (_e, r) => {
      r.still = r.frozen > 0
      if (r.still) r.frozen--
    })
  }

  /** @internal Just before characters move: apply knockback, and take away control. */
  _before(dt: number) {
    const { world } = this.game
    world.each([Reaction, Motor], (e, r, m) => {
      if (r.still) {
        // The motor leaves a locked character exactly as it is, momentum and all.
        r.held = { mode: m.mode, time: m.modeTime }
        m.mode = 'locked'
        m.intent.face = m.yaw
        return
      }
      const c = world.get(e, Combatant)
      if (r.kind === 'down' && r.time >= rules.techAfter && c && !c.dead && (m.intent.requests.dodge > 0 || m.intent.requests.jump > 0))
        this.spring(r, c, m)
      if (r.push) {
        const p = r.push
        const k = Math.max(0, p.left / p.length)
        step.copy(p.velocity).multiplyScalar(k)
        if (!p.drive) p.drive = { velocity: step.clone(), left: 1, gravity: 1 }
        p.drive.velocity.copy(step)
        p.drive.left = dt * 2
        m.drive = p.drive
        p.left -= dt
        if (p.left <= 0) {
          p.drive.left = dt * 0.5
          r.push = null
          r.skid = null
        }
      }
      if (
        c &&
        (c.dead || c.hitstun > 0 || c.staggered > 0 || r.blockstun > 0 || r.kind === 'airborne' || r.kind === 'down' || r.kind === 'rising')
      ) {
        m.control = 0
        m.intent.face = m.yaw
        m.intent.slide = false
        // Without control the motor's brakes don't work, so skid to a stop here.
        if (m.grounded && !m.drive) {
          r.skid ??= { velocity: new Vector3(), left: 1, gravity: 1 }
          r.skid.velocity
            .copy(m.velocity)
            .multiplyScalar(Math.exp(-11 * dt))
            .setY(0)
          r.skid.left = dt * 1.5
          m.drive = r.skid
        }
      } else if (c?.guarding) {
        m.intent.move.multiplyScalar(0.55)
        m.intent.sprint = false
      }
      r.before.copy(m.drive ? m.drive.velocity : m.velocity)
      if (m.drive && m.drive.gravity !== 0) r.before.y = m.velocity.y
      r.wasGrounded = m.grounded
    })
  }

  /** @internal Just after characters moved. */
  _after() {
    this.game.world.each([Reaction, Motor], (_e, r, m) => {
      if (!r.held) return
      m.mode = r.held.mode
      m.modeTime = r.held.time
      r.held = null
    })
  }

  /** @internal Land, hit walls, and bowl into others. */
  _contact(dt: number) {
    const { world } = this.game
    world.each([Reaction, Motor, Transform, Combatant], (e, r, m, t, c) => {
      if (r.still) return
      const moved = step.subVectors(t.position, t.prevPosition).divideScalar(dt)
      const speed = Math.hypot(r.before.x, r.before.z)
      if ((r.thrown || r.push) && speed > rules.splatSpeed) {
        const lost = speed - (moved.x * r.before.x + moved.z * r.before.z) / speed
        if (lost > rules.splatSpeed) this.splat(e, r, m, c, t.position, lost)
      }
      if (r.thrown && speed + Math.max(0, -r.before.y) > 5) this.bowl(e, r, c, t.position)
      // Pushed off an edge: from here on it's a fall someone caused.
      if (r.push && !m.grounded && r.wasGrounded) {
        this.throwBy(r, c.lastAttacker, e)
        r.push = null
        this.become(e, r, 'airborne', Number.POSITIVE_INFINITY)
      }
      if (r.kind === 'airborne' && m.grounded && r.time > 0.04) this.land(e, r, c, m, t.position)
    })
  }

  private splat(e: Entity, r: ReactionData, m: MotorData, c: CombatantData, at: Vector3, lost: number) {
    const { events } = this.game
    const d = flat(r.before)
    if (!d) return
    const chest = middle(at, c.height)
    const wall = this.game
      .service('physics')
      .raycast(chest, d, m.radius + 0.9, { layers: Layer.terrain | Layer.static | Layer.dynamic, ignore: e })
    const by = r.thrown?.by ?? c.lastAttacker
    const contact = wall?.point ?? chest.clone().addScaledVector(d, c.radius)
    r.push = null
    r.before.set(0, 0, 0)
    events.emit('world:impact', {
      at: contact,
      radius: 0.7 + lost * 0.05,
      power: Math.min(24, lost * 1.3),
      element: 'physical',
      direction: d.clone(),
      source: e,
    })
    if (!c.dead) {
      this.combat.strike(
        e,
        hitSpec({
          damage: rules.wallDamage * lost,
          poise: lost * 2,
          knockback: 0,
          hitStop: 0.07,
          shake: 0.25,
          blockable: false,
          parryable: false,
          dodgeable: false,
          tags: ['wall'],
        }),
        { attacker: by, at: contact, direction: d },
      )
    }
    if (c.dead) return
    // Pinned for a beat, then dropped. This is the moment to follow up.
    launch(m, new Vector3(-d.x * 1.2, 1.5, -d.z * 1.2), 1)
    c.hitstun = Math.max(c.hitstun, this.briefly(e, 0.75))
    r.kind = 'airborne'
    r.time = 0
    this.show(e, 'wallsplat', c.hitstun, d)
  }

  /** A flying body knocks down whoever it meets. */
  private bowl(e: Entity, r: ReactionData, c: CombatantData, at: Vector3) {
    const thrown = r.thrown
    if (!thrown) return
    const speed = Math.hypot(r.before.x, r.before.y * 0.5, r.before.z)
    const near = this.combat.near(middle(at, c.height), c.radius + 0.25, (o) => !thrown.struck.has(o))
    for (const o of near) {
      thrown.struck.add(o)
      const body = bodyOf(this.game, o)
      if (!body) continue
      const d = flat({ x: body.at.x - at.x, z: body.at.z - at.z }) ?? flat(r.before) ?? new Vector3(0, 0, 1)
      const contact = middle(at, c.height).lerp(middle(body.at, body.height), 0.5)
      const spec = hitSpec({
        damage: rules.bodyDamage * speed,
        poise: speed * 3.2,
        knockback: speed * 0.6,
        launch: speed > 8 ? 4.5 : 0,
        hitStop: 0.04,
        shake: 0.12,
        tags: ['body'],
      })
      const hit = this.combat.strike(o, spec, { attacker: thrown.by, at: contact, direction: d })
      if (!hit || hit.result === 'dodged') continue
      if (!c.dead)
        this.combat.strike(
          e,
          { ...spec, damage: spec.damage * 0.5, poise: 0, knockback: 0, launch: 0 },
          { attacker: thrown.by, at: contact, direction: d.clone().negate() },
        )
      const m = this.game.world.get(e, Motor)
      if (m?.drive) m.drive.velocity.multiplyScalar(0.55)
      m?.velocity.multiplyScalar(0.55)
    }
  }

  private land(e: Entity, r: ReactionData, c: CombatantData, m: MotorData, at: Vector3) {
    const fall = -r.before.y
    const by = r.thrown?.by ?? null
    if (m.drive) m.drive = null
    m.velocity.multiplyScalar(0.35)
    r.thrown = null
    r.juggle = 0
    if (fall > 9) {
      this.game.events.emit('world:impact', { at: at.clone(), radius: 1, power: Math.min(16, fall * 0.7), element: 'physical', source: e })
    }
    if (!c.dead && fall > rules.fallFrom && by !== null) {
      const spec = hitSpec({
        damage: (fall - rules.fallFrom) * rules.fallDamage,
        poise: 0,
        knockback: 0,
        hitStop: 0.05,
        shake: 0.2,
        blockable: false,
        parryable: false,
        dodgeable: false,
        tags: ['fall'],
      })
      this.combat.strike(e, spec, { attacker: by, at: at.clone(), direction: new Vector3(0, -1, 0) })
    }
    this.become(e, r, 'down', rules.downTime)
  }

  /** @internal Last thing in the step: every clock that belongs to a body. */
  _tick(dt: number) {
    const { world } = this.game
    world.each([Reaction, Combatant], (e, r, c) => {
      if (r.still) return
      r.time += dt
      r.sinceHit += dt
      r.sinceDodge += dt
      if (r.image && (r.image.left -= dt) <= 1e-6) r.image = null
      r.sinceGuard += dt
      r.blockstun = Math.max(0, r.blockstun - dt)
      r.safe = Math.max(0, r.safe - dt)
      if (c.guarding) c.guardTime += dt
      if (c.dead) return

      const staggered = c.staggered > 0
      c.hitstun = down(c.hitstun, dt)
      c.staggered = down(c.staggered, dt)
      r.resolve = Math.max(0, r.resolve - dt)
      if (staggered && c.staggered === 0) {
        c.poise = c.maxPoise
        this.resolve(e, r)
      }
      if (r.sinceHit > rules.poiseDelay && c.staggered === 0) c.poise = Math.min(c.maxPoise, c.poise + c.maxPoise * rules.poiseRefill * dt)
      if (r.sinceHit > rules.guardDelay) c.guardStrength = Math.min(1, c.guardStrength + rules.guardRefill * dt * (c.guarding ? 0.5 : 1))

      if (r.kind === 'down' && r.time >= rules.downTime - 1e-6) this.rise(e, r)
      else if (r.kind === 'rising' && r.time >= rules.riseTime - 1e-6) r.kind = 'none'
      else if ((r.kind === 'flinch' || r.kind === 'stagger') && c.hitstun === 0 && c.staggered === 0) r.kind = 'none'

      const helpless = c.hitstun > 0 || c.staggered > 0 || r.kind === 'airborne' || r.kind === 'down' || r.kind === 'rising'
      r.helpless = helpless ? r.helpless + dt : 0
      if (world.has(e, Player)) {
        if (r.helpless > rules.helplessMax) this.release(e, r, c)
      } else if (r.helpless > rules.resolveAfter && r.kind === 'flinch' && c.staggered === 0) {
        c.hitstun = 0
        r.kind = 'none'
        r.helpless = 0
        this.resolve(e, r)
      }
    })
  }

  private resolve(e: Entity, r: ReactionData) {
    if (this.game.world.has(e, Player)) return
    r.resolve = rules.resolveTime
    this.game.events.emit('combat:resolve', { entity: e, seconds: rules.resolveTime })
  }

  private rise(e: Entity, r: ReactionData) {
    r.safe = rules.riseSafety
    this.become(e, r, 'rising', rules.riseTime)
  }

  /** Up at once, straight into the dodge or jump that was asked for. */
  private spring(r: ReactionData, c: CombatantData, m: MotorData) {
    r.kind = 'none'
    r.safe = rules.riseTime
    r.push = null
    c.hitstun = 0
    m.drive = null
    m.control = 1
  }

  /** Give a player their body back, with a moment to use it. */
  release(e: Entity, r: ReactionData, c: CombatantData) {
    if (c.staggered > 0) c.poise = c.maxPoise
    c.hitstun = 0
    c.staggered = 0
    r.kind = 'none'
    r.thrown = null
    r.push = null
    r.juggle = 0
    r.helpless = 0
    r.safe = rules.riseSafety
    const m = this.game.world.get(e, Motor)
    if (m) {
      m.drive = null
      m.control = 1
    }
  }
}

const down = (x: number, dt: number) => (x - dt <= 1e-6 ? 0 : x - dt)
