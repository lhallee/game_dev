import { Combatant, type CombatantData, type PendingHit } from '@gf/combat'
import { Reaction, type ReactionData, rules } from '@gf/combat/state'
import {
  angleDelta,
  clamp,
  type Entity,
  type Game,
  hashInt,
  hypot,
  Rng,
  Transform,
  type TransformData,
  teleport,
  yawOf,
  yawToDir,
} from '@gf/core'
import { drive, Motor, type MotorData, requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import type { AttackDef, Step } from '../attacks/def.ts'
import { perform, performStep } from '../attacks/perform.ts'
import { type Being, heightOf, radiusOf } from '../crowd.ts'
import type { Ability } from '../nav/grid.ts'
import { Legs, type Pace } from '../nav/legs.ts'
import type { Awareness, Percept, SensesDef } from '../senses/types.ts'
import { senses as makeSenses } from '../senses/types.ts'
import type { Ai } from '../service.ts'
import type { Squad } from '../squad/squad.ts'
import type { Mood, OpeningKind } from '../types.ts'
import type { Behavior, Option, Script } from './script.ts'

/** How a character fights in a group. */
export type Role = 'front' | 'flanker' | 'ranged' | 'support' | 'leader'

/** What kind of fighter someone is. Every number is before difficulty. */
export interface Temper {
  /** Seconds to react to something it sees. */
  reflex: number
  /** Chance to answer an attack with each defense, 0..1. */
  block: number
  parry: number
  dodge: number
  /** Chance to notice and use an opening, 0..1. */
  punish: number
  /** Seconds between its own attacks. */
  pause: readonly [min: number, max: number]
  /** How much it takes to make it run, 0..1. At 1 it never does. */
  courage: number
  /** Meters it likes to keep while waiting for its turn. */
  spacing: number
  /** Hits in a row it takes before it shrugs one off and breaks free. Infinity for never. */
  patience: number
}

export const temper = (o: Partial<Temper> = {}): Temper => ({
  reflex: 0.28,
  block: 0,
  parry: 0,
  dodge: 0,
  punish: 0.3,
  pause: [1.1, 2.4],
  courage: 0.6,
  spacing: 4.5,
  patience: Number.POSITIVE_INFINITY,
  ...o,
})

/** Everything that makes one character's mind different from another's. */
export interface MindSpec {
  /** What it is, for debugging and events: 'bristleback', 'villager'. */
  kind?: string
  behavior: Behavior
  senses?: Partial<SensesDef>
  temper?: Partial<Temper>
  attacks?: readonly AttackDef[]
  ability?: Partial<Ability>
  role?: Role
  /** Meters it wanders from home when nothing is going on. */
  roam?: number
  /** Meters from home at which it gives up a chase. */
  leash?: number
  /** Teams that make it run rather than fight, and teams it hunts for food. */
  fears?: readonly string[]
  hunts?: readonly string[]
}

/** An attack on its way to this character. */
export interface Threat {
  from: Entity
  kind: 'melee' | 'ranged' | 'magic' | 'area'
  /** When the character has had time to react. */
  noticed: number
  lands: number
  /** One dice roll per attack, so a chance to block isn't rolled again at every thought. */
  roll: number
}

export interface TraceEntry {
  time: number
  what: string
  why: string
}

const TRACE = 32
const v = new Vector3()

/**
 * One character's mind. Options and scripts receive it as `me`: what it knows,
 * what it can do, and what it remembers.
 */
export class Mind {
  readonly ai: Ai
  readonly game: Game
  readonly entity: Entity
  readonly kind: string
  readonly spec: MindSpec
  readonly being: Being
  readonly t: TransformData
  readonly motor: MotorData
  /** Health and balance. Missing for characters that can't be hurt. */
  readonly body: CombatantData | undefined
  readonly rng: Rng
  readonly senses: SensesDef
  readonly temper: Temper
  readonly legs: Legs
  readonly aware: Awareness
  /** Where it belongs, and which way it faces there. */
  readonly home = new Vector3()
  homeYaw = 0
  behavior: Behavior
  attacks: AttackDef[]
  role: Role
  squad: Squad | null = null
  /** Stays within this circle, for arenas and pens. */
  bounds: { at: Vector3; radius: number } | null = null
  /** The attack it means to use next, and since when. */
  plan: { attack: AttackDef; since: number } | null = null
  /** Set while something else controls it, such as a cutscene. It keeps sensing but does nothing. */
  held = false
  /** Speeds up warnings and pauses. Boss phases raise it. */
  haste = 1
  /** Multiplies the damage it deals. */
  power = 1
  /** Close enough to a player to matter. Set by the service. */
  near = true
  /** @internal */
  nextThink = 0
  /** @internal */
  lastThink = 0
  threat: Threat | null = null
  readonly trace: TraceEntry[] = []
  /** The attack being performed. */
  attacking: AttackDef | null = null
  /** Whether the current attack has connected. */
  connected = false
  /** What's left of the current attack's armor. */
  armor = 0
  /** Blows never interrupt it. Only losing its balance does. True for bosses. */
  steady = false
  /** Sees nothing and hears only what's loud. */
  asleep = false
  /** Adds to how much it wants to go for someone it knows about. For companions and bodyguards. */
  prefers: ((p: Percept) => number) | null = null
  private hits = 0
  private hitAt = Number.NEGATIVE_INFINITY

  private reaction: ReactionData | undefined
  private current: { option: Option; script: Script; score: number; since: number } | null = null
  private running: Script | null = null
  private sleep = 0
  private readonly ready = new Map<string, number>()
  private readonly memory = new Map<string, { value: unknown; time: number; until: number }>()
  private readonly recent: string[] = []

  constructor(ai: Ai, entity: Entity, spec: MindSpec) {
    this.ai = ai
    this.game = ai.game
    this.entity = entity
    this.spec = spec
    this.kind = spec.kind ?? 'character'
    const { world } = ai.game
    this.t = world.need(entity, Transform)
    this.motor = world.get(entity, Motor) ?? world.add(entity, Motor())
    this.body = world.get(entity, Combatant)
    this.being = ai.crowd.get(entity) as Being
    this.rng = new Rng(hashInt(ai.seed, entity, 77))
    this.senses = makeSenses(spec.senses)
    this.temper = temper(spec.temper)
    this.behavior = spec.behavior
    this.attacks = [...(spec.attacks ?? [])]
    this.role = spec.role ?? 'front'
    this.home.copy(this.t.position)
    this.homeYaw = this.motor.yaw
    this.aware = { mood: 'calm', moodTime: 0, target: null, others: new Map(), lead: null, wary: 0, called: false }
    this.legs = new Legs(this, spec.ability)
  }

  // --- what it knows ---

  /** Game seconds. */
  get now() {
    return this.ai.now
  }
  get at(): Vector3 {
    return this.t.position
  }
  get yaw() {
    return this.motor.yaw
  }
  get team() {
    return this.body?.team ?? 'neutral'
  }
  /** Health left, 0..1. */
  get health() {
    return this.body ? this.body.hp / this.body.maxHp : 1
  }
  get mood(): Mood {
    return this.aware.mood
  }
  get target(): Percept | null {
    return this.aware.target
  }
  /** The entity it's fighting, if any. It's allowed to get close to this one. */
  get prey(): Entity | null {
    return this.aware.target?.entity ?? null
  }
  get dead() {
    return this.body?.dead === true
  }
  /** Knocked about: staggered, thrown, or otherwise not in charge of itself. */
  get helpless() {
    const b = this.body
    if (!b) return false
    if (b.dead || b.staggered > 0 || b.hitstun > 0) return true
    this.reaction ??= this.game.world.get(this.entity, Reaction)
    const kind = this.reaction?.kind
    return kind === 'airborne' || kind === 'down' || kind === 'rising'
  }
  /** Able to start something new. */
  get free() {
    return !this.helpless && (this.ai.combat?.canAct(this.entity) ?? true)
  }
  /** The option it's carrying out. */
  get doing(): string {
    return this.current?.option.id ?? 'nothing'
  }

  /** Where someone is, as far as it knows. */
  whereIs(e: Entity): Vector3 | null {
    const p = this.aware.others.get(e)
    if (p && !p.visible && p.error > 0) return p.at
    return this.ai.crowd.get(e)?.t.position ?? null
  }

  /** Meters between its own edge and a point, or someone's edge. */
  gap(to: Vector3 | Entity | Percept): number {
    let at: Vector3
    let r = 0
    if (typeof to === 'number' || 'entity' in to) {
      const e = typeof to === 'number' ? to : to.entity
      const b = this.ai.crowd.get(e)
      if (!b) return Number.POSITIVE_INFINITY
      at = typeof to !== 'number' && !to.visible ? to.at : b.t.position
      r = radiusOf(b)
    } else at = to
    return Math.max(0, hypot(at.x - this.at.x, at.z - this.at.z) - radiusOf(this.being) - r)
  }

  /** Degrees between where it faces and a point. */
  offFront(to: { x: number; z: number }): number {
    return (Math.abs(angleDelta(this.motor.yaw, yawOf(to.x - this.at.x, to.z - this.at.z))) * 180) / Math.PI
  }

  /** Is there a clear line from its eyes to someone? */
  canSee(e: Entity): boolean {
    return this.ai.perception.sightline(this, e)
  }

  /** The attack coming at it, once it has had time to notice. */
  incoming(kind?: Threat['kind']): Threat | null {
    const t = this.threat
    if (!t || this.now < t.noticed || this.now > t.lands + 0.15 || (kind && t.kind !== kind)) return null
    return t
  }

  /** Has its target left itself open? Notices after its reflexes catch up. */
  opening(kind?: OpeningKind): boolean {
    const p = this.target
    if (!p?.visible) return false
    return this.ai.isOpen(p.entity, this.now - this.reflex, kind)
  }

  // --- dials, after difficulty ---

  get reflex() {
    return this.temper.reflex * this.ai.difficulty.reaction
  }
  skill(chance: number) {
    return clamp(chance * this.ai.difficulty.skill, 0, 0.97)
  }

  /** Willingness to keep fighting, 0..1, from its health, its courage, and how its friends are doing. */
  get nerve() {
    const { courage } = this.temper
    if (courage >= 1) return 1
    const morale = this.squad?.morale ?? 1
    // Seeing the leader fall shakes everyone for a few seconds.
    const shock = this.recall('leader-fell') ? 0.6 : 1
    return clamp(courage * (0.35 + 0.65 * this.health) * (0.4 + 0.6 * morale) * 1.35 * shock, 0, 1)
  }

  // --- memory ---

  /** Remember something, for a while or for good. */
  note(key: string, value: unknown = true, seconds = Number.POSITIVE_INFINITY) {
    this.memory.set(key, { value, time: this.now, until: this.now + seconds })
  }
  recall<T = unknown>(key: string): T | undefined {
    const m = this.memory.get(key)
    if (!m) return undefined
    if (m.until < this.now) {
      this.memory.delete(key)
      return undefined
    }
    return m.value as T
  }
  /** Seconds since it noted something. Infinity if it never did. */
  since(key: string): number {
    const m = this.memory.get(key)
    return m ? this.now - m.time : Number.POSITIVE_INFINITY
  }
  forget(key: string) {
    this.memory.delete(key)
  }

  // --- things to do in a script ---

  *wait(seconds: number): Script {
    if (seconds > 0) yield seconds
  }

  /** Walk to a point. Returns false if it can't get there or time runs out. */
  *goTo(to: Vector3 | (() => Vector3 | null), o: { pace?: Pace; within?: number; seconds?: number } = {}): Script {
    const end = this.now + (o.seconds ?? 30)
    const get = typeof to === 'function' ? to : () => to
    for (;;) {
      const at = get()
      if (!at || this.now > end) break
      this.legs.to(at, o)
      if (this.legs.arrived) {
        this.legs.stand()
        return true
      }
      if (this.legs.failed) break
      yield
    }
    this.legs.stand()
    return false
  }

  /** Close in until its edge is within `meters` of the target's. */
  *closeTo(meters: number, o: { pace?: Pace; seconds?: number } = {}): Script {
    const end = this.now + (o.seconds ?? 5)
    while (this.target && this.now < end) {
      if (this.gap(this.target) <= meters && Math.abs(this.target.at.y - this.at.y) < 2.5) {
        this.legs.stand()
        return true
      }
      this.legs.lookAt(null)
      this.legs.to(this.target.at, { pace: o.pace ?? 'run', within: radiusOf(this.being) + 0.2 })
      if (this.legs.failed) break
      yield
    }
    this.legs.stand()
    return false
  }

  /** Step away from the target while watching it. */
  *backOff(meters: number, o: { pace?: Pace; seconds?: number } = {}): Script {
    const end = this.now + (o.seconds ?? 2.5)
    while (this.target && this.now < end && this.gap(this.target) < meters) {
      this.legs.lookAt(this.target.entity)
      this.legs.away(this.target.at, o.pace ?? 'walk')
      yield
    }
    this.legs.stand()
    return true
  }

  /** Turn toward something for a moment. */
  *face(what: Vector3 | Entity, seconds = 0.35): Script {
    this.legs.stand()
    this.legs.lookAt(what)
    yield seconds
    return true
  }

  /** Perform one of its attacks by id, or a move from its moveset. Returns whether it connected. */
  *attack(id: string): Script {
    const a = this.attacks.find((x) => x.id === id)
    if (a) return yield* perform(this, a)
    return yield* performStep(this, { do: 'move', move: id }, null)
  }
  /** Perform a single step, such as `step.leap()`. */
  *do(step: Step): Script {
    return yield* performStep(this, step, null)
  }

  /** Hold up a guard, facing the target. */
  *guard(seconds: number): Script {
    const { combat } = this.ai
    if (!combat) return false
    try {
      combat.guard(this.entity, true)
      const end = this.now + seconds
      while (this.now < end) {
        if (this.target) this.legs.lookAt(this.target.entity)
        yield
      }
    } finally {
      combat.guard(this.entity, false)
    }
    return true
  }

  /** Dodge in a world direction. */
  *dodge(x: number, z: number): Script {
    const len = hypot(x, z) || 1
    this.legs.drift(x / len, z / len, 'sprint')
    this.motor.intent.move.set(x / len, 0, z / len)
    requestMove(this.motor, 'dodge', 0.12)
    yield
    // Hold the direction until the dodge has taken over.
    this.motor.intent.move.set(x / len, 0, z / len)
    yield 0.3
    this.legs.stand()
    return true
  }

  /** Move in a straight line for a moment, whatever the legs think: hops, lunges, and recoils. */
  *glide(x: number, z: number, meters: number, seconds: number): Script {
    this.legs.stand()
    const len = hypot(x, z) || 1
    const speed = meters / seconds
    // Stop short of ledges and walls.
    const { grid } = this.ai
    let clear = 0
    for (let d = 0.4; d <= meters; d += 0.4) {
      if (!grid.stands(this.at.x + (x / len) * d, this.at.z + (z / len) * d, this.at.y, this.legs.ability, 0.8, 0.8)) break
      clear = d
    }
    if (clear < 0.4) return false
    drive(this.motor, v.set((x / len) * speed, 0, (z / len) * speed), Math.min(seconds, clear / speed))
    yield seconds
    return true
  }

  /** Say or shout something. The same line isn't repeated within a few seconds. */
  say(line: string, to: Entity | null = null) {
    if (this.since(`said:${line}`) < 4) return
    this.note(`said:${line}`)
    this.game.events.emit('ai:bark', { entity: this.entity, line, to })
  }

  /** Show something other than standing and walking: 'sit', 'roar', 'sleep'. Null goes back to normal. */
  pose(act: string | null, seconds = Number.POSITIVE_INFINITY) {
    this.game.events.emit('ai:act', { entity: this.entity, act, seconds })
  }

  /** Put it somewhere else at once. */
  warp(to: Vector3, yaw = this.motor.yaw) {
    const m = this.motor
    const movement = this.game.maybe('movement')
    if (movement) movement.place(this.entity, to.x, to.y, to.z, yaw)
    else {
      m.yaw = yaw
      this.t.quaternion.setFromAxisAngle(UP, yaw)
      teleport(this.t, to.x, to.y, to.z)
      m.velocity.set(0, 0, 0)
      m.drive = null
    }
  }

  /** The unit vector it faces. */
  front(out = new Vector3()) {
    return yawToDir(this.motor.yaw, out)
  }

  // --- choosing an attack ---

  /** Can this attack be used from here, right now? */
  fits(a: AttackDef, slack = 0): boolean {
    const p = this.target
    if (!p) return false
    const d = this.gap(p)
    if (d < a.range[0] - slack || d > a.range[1] + slack) return false
    if (this.offFront(p.at) > (a.arc ?? 70)) return false
    if ((a.sight ?? a.range[1] > 6) && !p.visible) return false
    return Math.abs(p.at.y - this.at.y) < 2.6 + a.range[1] * 0.5 || this.legs.ability.fly
  }

  /** Off cooldown and allowed. */
  usable(a: AttackDef): boolean {
    if (a.hidden || (a.once && this.recall(`used:${a.id}`))) return false
    if ((this.ready.get(`attack:${a.id}`) ?? 0) > this.now) return false
    return !a.when || a.when(this)
  }

  /**
   * Pick what to do next. Attacks that already fit are favored, the last one
   * is unlikely to repeat, and a third time in a row never happens.
   */
  choose(accept: (a: AttackDef) => boolean = () => true): AttackDef | null {
    const p = this.target
    if (!p) return null
    const d = this.gap(p)
    const last = this.recent[this.recent.length - 1]
    const before = this.recent[this.recent.length - 2]
    const options: { a: AttackDef; w: number }[] = []
    for (const a of this.attacks) {
      if (!this.usable(a) || !accept(a)) continue
      let w = this.ai.weightOf(this, a)
      if (a.id === last) w *= a.id === before ? 0 : 0.35
      // Walking a little for the right attack is fine. Crossing the field for it isn't.
      const off = d < a.range[0] ? a.range[0] - d : Math.max(0, d - a.range[1])
      w *= off === 0 ? 1.6 : 1 / (1 + off * 0.35)
      if (w > 0) options.push({ a, w })
    }
    // Rather repeat itself than stand there.
    if (options.length === 0) {
      const again = this.attacks.filter((a) => this.usable(a) && accept(a) && this.ai.weightOf(this, a) > 0)
      return again.length > 0 ? this.rng.pick(again) : null
    }
    return this.rng.weighted(options, (o) => o.w).a
  }

  /** @internal An attack began: start its cooldown and remember it. */
  _used(a: AttackDef) {
    const c = a.cooldown ?? 0
    const seconds = typeof c === 'number' ? c * this.rng.range(0.85, 1.2) : this.rng.range(c[0], c[1])
    this.ready.set(`attack:${a.id}`, this.now + seconds / this.haste)
    this.note(`used:${a.id}`)
    this.recent.push(a.id)
    if (this.recent.length > 4) this.recent.shift()
  }
  /** Make an attack available again, or keep it back for a while. */
  setCooldown(attack: string, seconds: number) {
    this.ready.set(`attack:${attack}`, this.now + seconds)
  }

  /** @internal A blow is about to land. Shrugs it off if it has the armor for it, or has had enough. */
  _brace(h: PendingHit) {
    const c = this.body
    if (!c || c.staggered > 0) return
    // Just under what makes anyone flinch.
    const most = c.maxPoise * rules.flinchShare * 0.95
    if (h.poise <= most) return
    if (this.steady) {
      // Balance suffers in full, all the same.
      c.poise -= h.poise - most
      h.poise = most
      return
    }
    if (this.recall('fed-up') !== true) {
      if (!this.attacking || this.armor <= 0) return
      this.armor -= h.poise
      if (this.armor < 0) return
    }
    // It still costs balance, so enough of it breaks through in the end.
    c.poise = Math.max(1, c.poise - Math.max(0, h.poise * 0.5 - most))
    h.poise = most
  }
  /** @internal Count hits in a row. */
  _struck() {
    this.hits = this.now - this.hitAt < 1.1 ? this.hits + 1 : 1
    this.hitAt = this.now
    if (this.hits < this.temper.patience || this.since('broke-away') < 3) return
    this.hits = 0
    this.note('broke-away')
    this.note('fed-up', true, 0.9)
  }

  // --- running ---

  /** Drop whatever it's doing. */
  stop(why = 'stopped') {
    const c = this.current
    if (!c) return
    this.current = null
    this.sleep = 0
    // Closing the script runs its `finally` blocks. One that ended itself, by dying for example, is closed when it next yields.
    if (this.running !== c.script) c.script.return?.(undefined)
    this.cool(c.option)
    this.log(`stopped ${c.option.id}`, why)
    this.nextThink = Math.min(this.nextThink, this.now)
  }

  /** Do this right now, ahead of any choice. Nothing below `urgency` can interrupt it. */
  play(id: string, run: (me: Mind) => Script, urgency = 3) {
    this.stop(`told to ${id}`)
    this.begin({ id, score: 100, urgency, run }, 100, 'told to')
  }

  /** @internal Look around and decide. */
  _think() {
    const dt = Math.min(3, this.now - this.lastThink)
    this.lastThink = this.now
    this.ai.perception.sense(this, dt)
    if (this.held || this.helpless || this.legs.leaping) return
    const cur = this.current
    const locked = cur !== null && cur.option.loose !== true
    let best: Option | null = null
    let top = 0
    for (const o of this.behavior) {
      if (o === cur?.option) continue
      if (locked && (o.urgency ?? 0) <= (cur?.option.urgency ?? 0)) continue
      const wait = this.ready.get(o.id)
      if (wait !== undefined && wait > this.now) continue
      if (o.when && !o.when(this)) continue
      const s = typeof o.score === 'function' ? o.score(this) : o.score
      if (s > top) {
        top = s
        best = o
      }
    }
    if (!best) return
    if (cur && !locked) {
      const still = !cur.option.when || cur.option.when(this)
      const s = still ? (typeof cur.option.score === 'function' ? cur.option.score(this) : cur.option.score) : 0
      // Changing its mind takes a real reason.
      if (top <= s * 1.08 + 0.2) return
    }
    if (cur) this.stop(`better: ${best.id}`)
    this.begin(best, top, 'chosen')
  }

  private begin(option: Option, score: number, why: string) {
    this.current = { option, script: option.run(this), score, since: this.now }
    this.sleep = 0
    this.log(option.id, `${why}, score ${score.toFixed(0)}`)
  }

  private cool(o: Option) {
    if (o.cooldown === undefined) return
    const s = typeof o.cooldown === 'number' ? o.cooldown : this.rng.range(o.cooldown[0], o.cooldown[1])
    this.ready.set(o.id, this.now + s)
  }

  /** @internal Carry on with the current script and move. Every fixed step. */
  _act(dt: number) {
    if (this.helpless) {
      if (this.current && (this.current.option.urgency ?? 0) < 4) this.stop(this.dead ? 'died' : 'knocked about')
      this.motor.intent.move.set(0, 0, 0)
      this.legs.stand()
      return
    }
    const c = this.current
    if (c && !this.held) {
      this.sleep -= dt
      if (this.sleep <= 1e-6) {
        let r: IteratorResult<number | undefined, boolean | undefined | void>
        this.running = c.script
        try {
          r = c.script.next()
        } catch (error) {
          this.current = null
          throw new Error(`${this.kind} (entity ${this.entity}) failed while doing "${c.option.id}": ${(error as Error).message}`, {
            cause: error,
          })
        } finally {
          this.running = null
        }
        if (this.current !== c) {
          if (!r.done) c.script.return?.(undefined)
        } else {
          if (r.done) {
            this.current = null
            this.cool(c.option)
            this.log(`finished ${c.option.id}`, r.value === false ? 'it failed' : '')
            this.nextThink = this.now
          } else this.sleep = Math.max(0, this.sleep) + (r.value ?? 0)
        }
      }
    } else if (!c && !this.legs.standing && !this.held) this.legs.stand()
    this.legs._update(dt)
  }

  private log(what: string, why: string) {
    this.trace.push({ time: this.now, what, why })
    if (this.trace.length > TRACE) this.trace.shift()
  }

  /** Why is it doing this? Everything it's weighing, in words. For the debug overlay and for agents. */
  explain(): string {
    const out: string[] = []
    const p = this.target
    out.push(`${this.kind} #${this.entity}: ${this.doing}${this.attacking ? ` (${this.attacking.id})` : ''}, ${this.mood}`)
    if (p)
      out.push(
        `target #${p.entity} at ${this.gap(p).toFixed(1)} m, ${p.visible ? 'in sight' : `last known ${(this.now - p.time).toFixed(1)} s ago`}`,
      )
    if (this.plan) out.push(`plans ${this.plan.attack.id} for ${(this.now - this.plan.since).toFixed(1)} s`)
    if (this.legs.stuck > 0) out.push(`stuck for ${this.legs.stuck.toFixed(1)} s`)
    for (const o of this.behavior) {
      const wait = (this.ready.get(o.id) ?? 0) - this.now
      const state =
        wait > 0
          ? `resting ${wait.toFixed(1)} s`
          : o.when && !o.when(this)
            ? 'not possible'
            : (typeof o.score === 'function' ? o.score(this) : o.score).toFixed(0)
      out.push(`  ${o === this.current?.option ? '>' : ' '} ${o.id}: ${state}`)
    }
    out.push('lately:')
    for (const t of this.trace.slice(-8)) out.push(`  ${t.time.toFixed(1)} s ${t.what}${t.why ? ` (${t.why})` : ''}`)
    return out.join('\n')
  }

  /** Height of its eyes above its feet. */
  get eyes() {
    return heightOf(this.being) * 0.92
  }
}

const UP = new Vector3(0, 1, 0)
