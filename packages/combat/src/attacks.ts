import { angleDelta, approachAngle, DEG, type Entity, ease, lerp, Transform, yawOf, yawToDir } from '@gf/core'
import { Motor, type MotorData, requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import type { Combat } from './combat.ts'
import {
  type Branch,
  brakes,
  type CancelInto,
  FRAME,
  type Move,
  type MoveInput,
  type Moveset,
  movesetById,
  rangeOf,
  type Situation,
} from './moves.ts'
import { type AttackRun, Fighter, type FighterData, Reaction, rules } from './state.ts'
import { bladeAt } from './swings.ts'
import { assist, isTarget, keepRoom, pickTarget, planLunge, reachOf } from './targeting.ts'
import { type AttackPhase, Combatant, type Threat } from './types.ts'
import { facingOf } from './util.ts'

const EPS = 1e-6
const forward = new Vector3()
const going = new Vector3()
const UP = new Vector3(0, 1, 0)
const DOWN = new Vector3(0, -1, 0)

/** Seconds a request to dodge, jump, or slide waits for a committed attack to allow it. */
const PATIENCE = 0.28

interface Pick {
  move: Move
  moveset: Moveset
  step: number
  target: Entity | null
  /** Asked for by pulling the stick back, which says which move and not which way. */
  back?: boolean
}

export const lengthOf = (m: Move) => m.windup + m.active + m.recovery

/** Runs attacks: which move a press becomes, how it advances frame by frame, and when it may be cut short. */
export class Attacks {
  private readonly combat: Combat
  constructor(combat: Combat) {
    this.combat = combat
  }
  private get game() {
    return this.combat.game
  }

  moveset(e: Entity): Moveset | undefined {
    const f = this.game.world.get(e, Fighter)
    return f && movesetById(f.weapons[f.weapon] ?? 'unarmed')
  }

  // --- asking ---

  press(e: Entity, input: MoveInput) {
    const f = this.game.world.get(e, Fighter)
    if (f) f.queued = { input, left: rules.buffer }
  }

  /** Free to begin another attack: idle, or far enough through the current one. */
  linkable(e: Entity): boolean {
    const run = this.game.world.get(e, Fighter)?.attack
    return !run || run.frame >= run.move.link - EPS
  }

  begin(e: Entity, id: string, target: Entity | null): boolean {
    const f = this.game.world.get(e, Fighter)
    const set = this.moveset(e)
    if (!f || !set) return false
    const move = set.moves[id]
    if (!move) throw new Error(`"${set.id}" has no move "${id}". Its moves: ${Object.keys(set.moves).join(', ')}`)
    this.start(e, f, { move, moveset: set, step: 0, target }, null)
    return true
  }

  cancel(e: Entity, into: CancelInto): boolean {
    const run = this.game.world.get(e, Fighter)?.attack
    if (!run) return true
    if (!allows(run, into)) return false
    this.end(e, true)
    return true
  }

  /** Shrug off a blow if the move has armor left for it. */
  absorb(e: Entity, poise: number): boolean {
    const run = this.game.world.get(e, Fighter)?.attack
    if (!run || run.armor <= 0 || run.phase === 'recovery') return false
    run.armor -= poise
    return run.armor >= 0
  }

  untouchable(e: Entity): boolean {
    const run = this.game.world.get(e, Fighter)?.attack
    const safe = run?.move.invulnerable
    return !!run && !!safe && run.frame >= safe[0] - EPS && run.frame < safe[1] - EPS
  }

  threats(e: Entity): Threat[] {
    const { world } = this.game
    const me = world.get(e, Transform)
    const body = world.get(e, Combatant)
    const out: Threat[] = []
    if (!me || !body) return out
    world.each([Fighter, Transform], (o, f, t) => {
      const run = f.attack
      if (!run || run.phase === 'recovery' || o === e || !this.combat.hostile(o, e)) return
      const { move } = run
      const reach = reachOf(move)
      const dx = me.position.x - t.position.x
      const dz = me.position.z - t.position.z
      const d = Math.hypot(dx, dz)
      if (d > reach + body.radius + 0.5) return
      // Aimed elsewhere, and not something that sweeps all the way around.
      const around = move.volumes.some((v) => v.kind === 'burst' || (v.kind === 'arc' && Math.abs(v.to - v.from) > 270))
      if (!around && run.target !== e && d > 0.8 && Math.abs(angleDelta(facingOf(this.game, o), yawOf(dx, dz))) > 1.4) return
      const left = Math.max(0, move.windup - run.frame)
      out.push({
        attacker: o,
        move: move.id,
        seconds: (left / f.tempo) * FRAME,
        lasts: ((move.windup + move.active - Math.max(run.frame, move.windup)) / f.tempo) * FRAME,
        reach,
        blockable: move.hit.blockable,
        parryable: move.hit.parryable,
        dodgeable: move.hit.dodgeable,
      })
    })
    return out.sort((a, b) => a.seconds - b.seconds || a.attacker - b.attacker)
  }

  // --- choosing ---

  /** What a press means right now. Null means it has no meaning yet, so it keeps waiting. */
  private resolve(e: Entity, f: FighterData, m: MotorData | undefined, input: MoveInput): Pick | null {
    const set = movesetById(f.weapons[f.switchTo ?? f.weapon])
    const names = this.branches(e, f, m, input)
    const past = f.attack ? { move: f.attack.move, moveset: f.attack.moveset, step: f.attack.step, air: f.attack.fromAir } : f.chain
    const air = m ? !m.grounded : false
    const follows = past !== null && past.air === air

    const onward = (): Pick | null => {
      if (!past || !follows) return null
      if (past.moveset !== set) return this.takeOver(set, past.step + 1, air)
      for (const n of names) {
        const id = past.move.next[n]
        if (id) return { move: set.moves[id], moveset: set, step: past.step + 1, target: null, back: n.endsWith(':back') }
      }
      return null
    }

    for (const { situation, target } of this.openings(e, f, m)) {
      const special = situation === 'riposte' || situation === 'finisher'
      if (f.attack && follows && !special) return onward()
      if (situation === 'ground' || situation === 'air' || situation === 'sprint') {
        const next = onward()
        if (next) return next
      }
      for (const n of names) {
        const id = set.starts[situation]?.[n]
        if (id) return { move: set.moves[id], moveset: set, step: 0, target, back: n.endsWith(':back') }
      }
    }
    return null
  }

  /** A weapon drawn in the middle of a chain carries on at the same place in its own. */
  private takeOver(set: Moveset, step: number, air: boolean): Pick | null {
    let id = set.starts[air ? 'air' : 'ground']?.light
    for (let i = 0; i < step && id; i++) id = set.moves[id].next.light ?? id
    return id ? { move: set.moves[id], moveset: set, step, target: null } : null
  }

  /**
   * The names a press goes by, most specific first: pushing the stick toward
   * or away from an opponent can change the move. Pushing it toward someone
   * else means turning to hit them, not backing off.
   */
  private branches(e: Entity, f: FighterData, m: MotorData | undefined, input: MoveInput): Branch[] {
    if (!m || Math.hypot(m.intent.move.x, m.intent.move.z) < 0.5) return [input]
    const stick = yawOf(m.intent.move.x, m.intent.move.z)
    const foe = this.opponent(e, f, m)
    const off = Math.abs(angleDelta(foe?.bearing ?? m.yaw, stick))
    if (off < 0.85) return [`${input}:forward`, input]
    if (off <= 2.3 || (!foe?.locked && this.someone(e, stick, 0.6, 4.5) !== null)) return [input]
    return [`${input}:back`, input]
  }

  /** Who this fighter is squared up to, and which way they are. */
  private opponent(e: Entity, f: FighterData, m: MotorData): { bearing: number; locked: boolean } | null {
    const locked = f.lockOn !== null && isTarget(this.combat, f.lockOn)
    const o = locked ? f.lockOn : (f.attack?.target ?? this.someone(e, m.yaw, 1.3, 5))
    const from = this.game.world.get(e, Transform)?.position
    const to = o === null || !this.game.world.exists(o) ? undefined : this.game.world.get(o, Transform)?.position
    return from && to ? { bearing: yawOf(to.x - from.x, to.z - from.z), locked } : null
  }

  /** The nearest enemy within some angle of a heading. */
  private someone(e: Entity, heading: number, angle: number, range: number): Entity | null {
    const from = this.game.world.get(e, Transform)?.position
    if (!from) return null
    const found = this.combat.near(from, range, (o) => {
      if (!this.combat.hostile(e, o)) return false
      const p = this.game.world.need(o, Transform).position
      return Math.abs(angleDelta(heading, yawOf(p.x - from.x, p.z - from.z))) < angle
    })
    return found[0] ?? null
  }

  /** What this moment allows, best first. */
  private openings(e: Entity, f: FighterData, m: MotorData | undefined): { situation: Situation; target: Entity | null }[] {
    const out: { situation: Situation; target: Entity | null }[] = []
    const add = (situation: Situation, target: Entity | null = null) => out.push({ situation, target })
    if (f.riposte && this.within(e, f.riposte.target, 3.4)) add('riposte', f.riposte.target)
    const down = this.reeling(e, m)
    if (down !== null) add('finisher', down)
    if (!m) {
      add('ground')
      return out
    }
    if (!m.grounded) {
      if (f.sinceWall < 0.35) add('wall')
      add('air')
      return out
    }
    if (m.mode === 'slide') add('slide')
    if (m.mode === 'dash' || f.sinceDash < 0.22) add('dash')
    if (m.intent.sprint && Math.hypot(m.velocity.x, m.velocity.z) > 6) add('sprint')
    add('ground')
    return out
  }

  private within(e: Entity, o: Entity, distance: number) {
    const a = this.game.world.get(e, Transform)
    const b = this.game.world.get(o, Transform)
    return !!a && !!b && isTarget(this.combat, o) && a.position.distanceTo(b.position) <= distance
  }

  /** Someone in front with their balance broken. */
  private reeling(e: Entity, m: MotorData | undefined): Entity | null {
    const { world } = this.game
    const t = world.get(e, Transform)
    if (!t || (m && !m.grounded)) return null
    const heading =
      m && Math.hypot(m.intent.move.x, m.intent.move.z) > 0.3 ? yawOf(m.intent.move.x, m.intent.move.z) : facingOf(this.game, e)
    const [o] = this.combat.near(t.position, 2.6, (o) => {
      if (!this.combat.hostile(e, o) || world.get(o, Reaction)?.kind !== 'stagger') return false
      const p = world.need(o, Transform).position
      return Math.abs(angleDelta(heading, yawOf(p.x - t.position.x, p.z - t.position.z))) < 1.3
    })
    return o ?? null
  }

  // --- starting and ending ---

  private start(e: Entity, f: FighterData, pick: Pick, input: MoveInput | null) {
    const { world, events } = this.game
    const { move, moveset } = pick
    const m = world.get(e, Motor)
    const t = world.get(e, Transform)
    if (f.attack) this.end(e, false)
    if (f.switchTo !== null) this.change(e, f)
    f.queued = null
    f.chain = null

    const pushed = m && Math.hypot(m.intent.move.x, m.intent.move.z) > 0.3
    const aim = pushed && !pick.back ? yawOf(m.intent.move.x, m.intent.move.z) : null
    const countering = f.counter !== null
    const dodged = this.counterOn(e, f, aim)
    f.counter = null
    const target = pick.target ?? dodged ?? pickTarget(this.combat, e, rangeOf(move).max, aim)
    const air = m ? !m.grounded : false
    const carry = m ? new Vector3(m.velocity.x, 0, m.velocity.z) : new Vector3()
    const there = target === null ? undefined : world.get(target, Transform)
    if (t && there) {
      // Speed that leads away from the target is dropped, or a counter out of a dodge backward would never arrive.
      forward.set(there.position.x - t.position.x, 0, there.position.z - t.position.z).normalize()
      carry.addScaledVector(forward, Math.max(0, -carry.dot(forward)))
    }
    if (move.tags.includes('riposte')) f.riposte = null

    const run: AttackRun = {
      move,
      moveset,
      input,
      frame: 0,
      phase: 'windup',
      live: false,
      paused: false,
      target,
      aim,
      struck: move.volumes.map(() => new Set()),
      props: new Set(),
      clanged: false,
      fired: new Set(),
      quaked: false,
      connected: 'none',
      charging: false,
      charged: 0,
      level: -1,
      heading: facingOf(this.game, e),
      distance: 0,
      went: 0,
      chase: dodged === null ? 0 : assist.counterChase,
      carry,
      lift: air && m ? this.hop(f, m, t?.position.y ?? 0, target) : 0,
      gravity: air ? lerp(1, move.gravity, this.float(f)) : move.gravity,
      air,
      fromAir: air,
      fellFrom: t?.position.y ?? 0,
      landed: false,
      armor: move.armor,
      last: { at: t?.position.clone() ?? new Vector3(), yaw: facingOf(this.game, e) },
      power: countering ? rules.counterDamage : 1,
      drive: null,
      step: pick.step,
    }
    f.attack = run
    run.distance = planLunge(this.combat, e, run)
    const k = FRAME / f.tempo
    events.emit('combat:attack', {
      entity: e,
      move: move.id,
      anim: move.anim || `${moveset.id}/${move.id}`,
      timing: { windup: move.windup * k, active: move.active * k, recovery: move.recovery * k },
      target,
      weapon: moveset.id,
      volumes: move.volumes,
    })
    events.emit('combat:phase', { entity: e, move: move.id, phase: 'windup' })
  }

  /** A dodge carries you well away, so a counter goes back to whoever was dodged, unless the stick says otherwise. */
  private counterOn(e: Entity, f: FighterData, aim: number | null): Entity | null {
    const o = f.counter?.target
    const from = this.game.world.get(e, Transform)?.position
    if (o === undefined || !from || !this.within(e, o, 7.5)) return null
    const to = this.game.world.need(o, Transform).position
    return aim === null || Math.abs(angleDelta(aim, yawOf(to.x - from.x, to.z - from.z))) < 1.6 ? o : null
  }

  /** How much an attack in the air can still hold someone up, 1 to 0. */
  private float(f: FighterData) {
    return Math.max(0, 1 - rules.airFatigue * f.airMoves)
  }

  /** Attacks in the air hang for a moment, each one a little less, and drift to the height of whoever they're meant for. */
  private hop(f: FighterData, m: MotorData, y: number, target: Entity | null): number {
    let up = lerp(m.velocity.y, Math.max(m.velocity.y * 0.35, rules.airHop), this.float(f))
    const goal = target === null ? undefined : this.game.world.get(target, Transform)
    if (goal && target !== null && this.game.world.get(target, Reaction)?.kind === 'airborne')
      up += Math.max(-3, Math.min(3, (goal.position.y - y) * 3))
    return up
  }

  end(e: Entity, cancelled: boolean, connected?: AttackRun['connected']) {
    const { world, events } = this.game
    const f = world.get(e, Fighter)
    const run = f?.attack
    if (!f || !run) return
    if (connected) run.connected = connected
    // Swinging at nothing tires you out of the air twice as fast as landing hits.
    if (run.fromAir) f.airMoves += run.connected === 'hit' ? 0.5 : 1
    f.attack = null
    const c = world.get(e, Combatant)
    const helpless = c !== undefined && (c.dead || c.hitstun > 0 || c.staggered > 0)
    f.chain = helpless ? null : { move: run.move, moveset: run.moveset, left: rules.comboMemory, step: run.step, air: run.fromAir }
    const m = world.get(e, Motor)
    if (m) {
      if (run.drive && m.drive === run.drive) m.drive = null
      if (!helpless) m.control = 1
    }
    events.emit('combat:attackEnd', { entity: e, move: run.move.id, cancelled })
  }

  private change(e: Entity, f: FighterData) {
    if (f.switchTo === null) return
    f.weapon = f.switchTo
    f.switchTo = null
    this.game.events.emit('combat:weapon', { entity: e, weapon: f.weapons[f.weapon] })
  }

  // --- each fixed step ---

  /** @internal */
  _ability(dt: number) {
    const { world } = this.game
    world.each([Fighter], (e, f) => {
      if (world.get(e, Reaction)?.still || world.get(e, Combatant)?.dead) return
      const m = world.get(e, Motor)
      if (m) this.watch(f, m)
      if (f.attack && f.attack.frame >= lengthOf(f.attack.move) - EPS) this.end(e, false)
      if (this.combat.steady(e)) {
        if (f.switchTo !== null && !f.attack && !f.chain) this.change(e, f)
        if (m) this.leave(e, f, m)
        if (f.queued) this.follow(e, f, m)
      }
      if (f.attack) this.play(e, f, f.attack, m, dt)
    })
  }

  /** Notice where the body has been, and hold on to movement requests a committed attack can't grant yet. */
  private watch(f: FighterData, m: MotorData) {
    if (m.mode === 'dash') f.sinceDash = 0
    if (m.mode === 'wallrun' || m.mode === 'climb') f.sinceWall = 0
    if (m.grounded) f.airMoves = 0
    if (m.intent.slide && !f.slideHeld) f.waiting.slide = PATIENCE
    f.slideHeld = m.intent.slide
    if (!f.attack) return
    for (const k of ['dodge', 'jump'] as const) {
      if (m.intent.requests[k] <= 0) continue
      m.intent.requests[k] = 0
      f.waiting[k] = PATIENCE
    }
  }

  /** Grant movement that was asked for, as soon as the attack allows it or is over. */
  private leave(e: Entity, f: FighterData, m: MotorData) {
    const w = f.waiting
    for (const k of ['dodge', 'jump'] as const) {
      if (w[k] <= 0 || !this.cancel(e, k)) continue
      requestMove(m, k, 0.1)
      w[k] = 0
      return
    }
    const run = f.attack
    if (!run) return
    if (w.slide > 0 && this.cancel(e, 'slide')) {
      w.slide = 0
      return
    }
    if (run.fromAir && m.grounded && run.phase === 'recovery' && !run.move.plunge) this.end(e, false)
    else if (!f.queued && Math.hypot(m.intent.move.x, m.intent.move.z) > 0.3 && allows(run, 'move')) this.end(e, false)
  }

  private follow(e: Entity, f: FighterData, m: MotorData | undefined) {
    if (!f.queued) return
    if (f.attack && !this.linkable(e) && !allows(f.attack, 'attack')) return
    const { input } = f.queued
    const pick = this.resolve(e, f, m, input)
    if (!pick) return
    this.combat.guard(e, false)
    this.start(e, f, pick, input)
  }

  private play(e: Entity, f: FighterData, run: AttackRun, m: MotorData | undefined, dt: number) {
    const { move } = run
    run.live = true
    run.paused = false
    if (move.charge && this.charge(e, f, run)) return
    if (move.plunge && m) this.fall(run, m, e)

    const phase = phaseOf(run, f.tempo)
    if (phase !== run.phase) {
      run.phase = phase
      this.game.events.emit('combat:phase', { entity: e, move: move.id, phase })
      // Keep the button down on a launcher to follow the target up.
      if (phase === 'active' && move.rise > 0 && m && run.input !== null && f.holding[run.input]) {
        run.lift = move.rise
        run.air = true
        run.drive = null
      }
    }
    this.turn(e, run, m, dt)
    if (m) this.travel(e, run, f, m, dt)
  }

  /** Hold the pose while the button is down. Returns true if letting go turned it into another move. */
  private charge(e: Entity, f: FighterData, run: AttackRun): boolean {
    const c = run.move.charge
    if (!c || run.input === null || run.phase !== 'windup') return false
    const held = f.holding[run.input]
    const announce = () => this.game.events.emit('combat:charge', { entity: e, move: run.move.id, level: run.level, holding: run.charging })
    if (!run.charging) {
      if (!held || run.charged > 0 || run.frame < c.at - EPS) return false
      run.charging = true
      announce()
    }
    if (held && run.charged < c.max - EPS) {
      run.paused = true
      run.charged += f.tempo
      const level = c.levels.findLastIndex((l) => run.charged >= l.after - EPS)
      if (level !== run.level) {
        run.level = level
        announce()
      }
      return false
    }
    run.charging = false
    announce()
    const into = c.levels[run.level]?.move
    if (!into) return false
    this.start(e, f, { move: run.moveset.moves[into], moveset: run.moveset, step: run.step, target: run.target }, null)
    if (f.attack) this.play(e, f, f.attack, this.game.world.get(e, Motor), this.game.time.fixedDt)
    return true
  }

  /** Stay in the falling frames until the ground arrives, then play the last one. */
  private fall(run: AttackRun, m: MotorData, e: Entity) {
    const { move } = run
    const y = this.game.world.get(e, Transform)?.position.y ?? 0
    const last = move.windup + move.active - 1
    if (run.frame < move.windup - EPS) {
      run.fellFrom = y
      return
    }
    if (run.landed || run.frame > last + EPS) return
    if (m.grounded) {
      run.landed = true
      run.frame = last
      const p = move.plunge
      if (p) run.power *= Math.min(p.most, 1 + p.perMeter * Math.max(0, run.fellFrom - y))
    } else if (run.frame + 1 > last - EPS) {
      run.frame = Math.max(move.windup, last - 1)
      run.paused = true
    }
  }

  private turn(e: Entity, run: AttackRun, m: MotorData | undefined, dt: number) {
    const { world } = this.game
    const now = facingOf(this.game, e)
    let want = run.aim
    const from = world.get(e, Transform)
    const to = run.target !== null && isTarget(this.combat, run.target) ? world.get(run.target, Transform) : undefined
    if (from && to) {
      const dx = to.position.x - from.position.x
      const dz = to.position.z - from.position.z
      if (Math.hypot(dx, dz) > 0.1) want = yawOf(dx, dz)
    }
    let yaw = now
    // Tracking stops just before the swing, so a late step aside always works.
    if (run.phase === 'windup' && run.frame < run.move.windup * 0.8) {
      const rate = run.input !== null ? Math.max(run.move.turn, assist.snap) : run.move.turn
      if (want !== null) yaw = approachAngle(now, want, rate * DEG * dt)
      // A player goes straight for the target while the body is still coming around. Everyone else goes where they face.
      run.heading = run.input !== null && want !== null ? want : yaw
      // Backward leaps don't measure anything.
      if (to && run.distance >= 0) run.distance = run.went + planLunge(this.combat, e, run)
    }
    if (m) {
      m.yaw = yaw
      m.intent.face = yaw
    } else if (from && yaw !== now) from.quaternion.setFromAxisAngle(UP, yaw)
  }

  /** Carry the attacker through the lunge, the leftover momentum, and the hang time. */
  private travel(e: Entity, run: AttackRun, f: FighterData, m: MotorData, dt: number) {
    const { move } = run
    m.control = Math.min(m.control, move.control)
    const air = !m.grounded || (run.air && run.drive === null)
    // Slides and dashes keep moving by their own rules.
    if (move.momentum >= 1 && !move.lunge && !move.plunge && !air) return
    if (m.mode !== 'slide') m.intent.slide = false

    const { lunge } = move
    let speed = 0
    if (lunge && !run.paused && run.distance !== run.went) {
      const [a, b] = lunge.frames
      const at = (frame: number) => ease('quadOut', (frame - a) / (b - a))
      const done = at(run.frame)
      // A share of what is left, so changing the distance on the way still arrives on time.
      const next = done < 1 ? ((run.distance - run.went) * (at(run.frame + f.tempo) - done)) / (1 - done) : 0
      run.went += next
      speed = next / dt
    }
    run.carry.multiplyScalar(Math.exp(-brakes(move) * dt))
    yawToDir(run.heading, forward)
    going.copy(run.carry).addScaledVector(forward, speed)
    going.x += m.intent.move.x * move.control * 4
    going.z += m.intent.move.z * move.control * 4
    const at = this.game.world.get(e, Transform)?.position
    if (at && !air) keepRoom(this.combat, run, at, going, dt)

    if (air && !run.air) run.lift = Math.min(0, m.velocity.y)
    const leaving = air && m.grounded
    run.air = air
    if (air) {
      if (move.plunge && run.phase === 'windup') run.lift += (1.2 - run.lift) * Math.min(1, dt * 14)
      else if (move.plunge && !run.landed) run.lift = -move.plunge.speed
      else if (!leaving) run.lift -= rules.airGravity * run.gravity * dt
      going.y = run.lift
    } else going.y = 0

    if (!run.drive || leaving) run.drive = { velocity: going.clone(), left: 1, gravity: 1 }
    run.drive.velocity.copy(going)
    run.drive.gravity = air ? 0 : 1
    run.drive.left = dt * 2
    m.drive = run.drive
  }

  /** @internal Last thing in the step: attacks that had their turn move on. */
  _tick(dt: number) {
    const { world } = this.game
    world.each([Fighter], (e, f) => {
      if (world.get(e, Reaction)?.still) return
      const run = f.attack
      if (run?.live) {
        this.quake(e, f, run)
        const t = world.get(e, Transform)
        if (t) run.last.at.copy(t.position)
        run.last.yaw = facingOf(this.game, e)
        if (!run.paused) run.frame += f.tempo
        run.live = false
      }
      if (f.queued) {
        f.queued.left -= dt
        // A button still held keeps asking.
        if (f.queued.left <= 0 && !f.holding[f.queued.input]) f.queued = null
      }
      if (f.chain && (f.chain.left -= dt) <= 0) f.chain = null
      if (f.riposte && (f.riposte.left -= dt) <= 0) f.riposte = null
      if (f.counter && (f.counter.left -= dt) <= 0) f.counter = null
      f.sinceDash += dt
      f.sinceWall += dt
      f.waiting.dodge -= dt
      f.waiting.jump -= dt
      f.waiting.slide -= dt
    })
  }

  /** Heavy weapons shake the ground where they come down. */
  private quake(e: Entity, f: FighterData, run: AttackRun) {
    const { move } = run
    if (!move.quake || run.quaked || run.paused || run.frame + f.tempo < move.windup + move.active - EPS) return
    if (move.plunge && !run.landed) return
    run.quaked = true
    const { world, events } = this.game
    const t = world.get(e, Transform)
    if (!t) return
    const blade = { base: new Vector3(), tip: t.position.clone() }
    const v = move.volumes.findLast((v) => v.kind === 'arc' || v.kind === 'thrust')
    if (v && (v.kind === 'arc' || v.kind === 'thrust') && !move.plunge) bladeAt(v, 1, t.position, facingOf(this.game, e), blade)
    blade.tip.y = t.position.y + 1
    const ground = this.game.service('physics').raycast(blade.tip, DOWN, 2.5, { ignore: e })
    if (!ground) return
    const level = move.charge?.levels[run.level]
    const k = Math.sqrt(run.power) * Math.sqrt(level?.damage ?? 1)
    events.emit('world:impact', {
      at: ground.point,
      radius: move.quake.radius * k,
      power: move.quake.power * k,
      element: move.hit.element,
      source: e,
    })
  }
}

const allows = (run: AttackRun, into: CancelInto) =>
  run.move.cancels.some(
    (c) =>
      c.into.includes(into) &&
      run.frame >= c.from - EPS &&
      (c.to === undefined || run.frame < c.to - EPS) &&
      (!c.on || (c.on === 'hit' ? run.connected === 'hit' : run.connected === 'none')),
  )

/** The phase that this step's slice of frames belongs to. */
function phaseOf(run: AttackRun, tempo: number): AttackPhase {
  const { windup, active } = run.move
  if (run.frame + (run.paused ? EPS * 2 : tempo) <= windup + EPS) return 'windup'
  return run.frame < windup + active - EPS ? 'active' : 'recovery'
}
