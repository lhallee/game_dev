import { Combatant, hitSpec } from '@gf/combat'
import {
  defineComponent,
  type Entity,
  Name,
  at as place,
  SequenceRunner,
  saturate,
  Transform,
  type TransformData,
  yawToDir,
} from '@gf/core'
import { Body, Layer, type Shape } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import { grown } from '../attacks/area.ts'
import type { AttackDef, StrikeDef } from '../attacks/def.ts'
import type { Strike } from '../attacks/strikes.ts'
import type { Mind } from '../brain/mind.ts'
import { type Behavior, mix, type Script } from '../brain/script.ts'
import { type Being, radiusOf } from '../crowd.ts'
import { spawnEnemy } from '../enemies/define.ts'
import type { Ai } from '../service.ts'
import type { BossDef, PartDef, PhaseDef, PhaseWhen, Staging } from './define.ts'

/** Something solid that a fight put into its arena, such as a pillar. Whatever draws the game can go by `look` and `shape`. */
export const Fixture = defineComponent('Fixture', () => ({
  look: 'pillar',
  shape: { kind: 'cylinder', halfHeight: 2, radius: 0.8 } as Shape,
  /** Height of its middle when fully risen, how far it rises, and 0..1 of the way there. */
  top: 0,
  rise: 0,
  risen: 0,
  seconds: 1,
}))

export type FightState =
  /** Nobody has come close yet. */
  | 'waiting'
  | 'intro'
  | 'fighting'
  /** The last boss fell, and its ending is playing. */
  | 'ending'
  | 'won'
  | 'lost'

export type Moment = 'intro' | 'start' | 'phase' | 'break' | 'recover' | 'enrage' | 'desperation' | 'defeat' | 'won' | 'lost' | 'reset'

declare module '@gf/core' {
  interface GameEvents {
    /**
     * Something the camera, music, story, or screen may want to mark. `id` is
     * the phase it belongs to, `seconds` is how long the moment lasts, and
     * `music` is the cue to play from here on, if it changes.
     */
    'boss:moment': { fight: BossFight; boss: Boss; entity: Entity; moment: Moment; id: string; seconds: number; music: string | null }
    'boss:part': { fight: BossFight; boss: Boss; entity: Entity; part: string; change: 'broken' | 'whole' }
    /** The arena closed, opened, or changed size. */
    'boss:arena': { fight: BossFight; at: Vector3; radius: number; locked: boolean }
    'boss:fixture': { fight: BossFight; entity: Entity; look: string; change: 'rising' | 'gone' }
  }
}

export interface FightOptions {
  /** Default: the first boss's id. */
  id?: string
  level?: number
  /** Overrides the size of the arena. */
  radius?: number
  yaw?: number
  /** Begin at once instead of waiting for a player to come close. */
  start?: boolean
  /** Play the introduction. By default, only the first time. */
  intro?: boolean
  /** Start over by itself after the players lose. Default true. */
  retry?: boolean
  /** Called for every boss entity, again after each retry. The place to add a quest marker or a model. */
  onSpawn?: (e: Entity, b: Boss) => void
}

/** Runs a script outside anyone's head: for staged moments, which carry on even when their star is dead. */
class Play {
  private sleep = 0
  private readonly script: Script
  constructor(script: Script) {
    this.script = script
  }
  step(dt: number): boolean {
    this.sleep -= dt
    if (this.sleep > 1e-6) return false
    const r = this.script.next()
    if (r.done) return true
    this.sleep = Math.max(0, this.sleep) + (r.value ?? 0)
    return false
  }
  stop() {
    this.script.return?.(undefined)
  }
}

export interface Part {
  readonly def: PartDef
  readonly entity: Entity
  /** The solid piece that moves with it, if it has one. */
  readonly solid: Entity | null
  broken: boolean
  /** Seconds until it's whole again. */
  healing: number
  /** Middle of the part in the boss's own space. Rigs may move it. */
  readonly at: Vector3
  /** Turn of the solid piece in the boss's own space. */
  readonly turn: Quaternion
}

const v = new Vector3()
const q = new Quaternion()
const UP = new Vector3(0, 1, 0)
const near: Being[] = []

/** One boss in a fight. */
export class Boss {
  readonly fight: BossFight
  readonly def: BossDef
  mind!: Mind
  readonly parts: Part[] = []
  /** Which phase it's in, counting from 0. -1 before the fight begins. */
  phase = -1
  /** Seconds in this phase. */
  inPhase = 0
  /** How often its balance has broken. */
  breaks = 0
  enraged = false
  desperate = false
  down = false
  /** Anything its rig and scripts want to keep. Starts empty after every retry. */
  state: Record<string, unknown> = {}

  /** @internal */
  _stage: { left: number; play: Play | null; after: (() => void) | null } | null = null
  /** @internal */
  _broken = false
  /** @internal */
  _addsIn = 0
  /** @internal */
  _base: { behavior: Behavior; pause: readonly [number, number] } | null = null

  constructor(fight: BossFight, def: BossDef) {
    this.fight = fight
    this.def = def
  }

  get entity(): Entity {
    return this.mind.entity
  }
  get t(): TransformData {
    return this.mind.t
  }
  get at(): Vector3 {
    return this.mind.at
  }
  get current(): PhaseDef | null {
    return this.def.phases[this.phase] ?? null
  }
  /** Its balance is broken and it lies open. */
  get broken() {
    return this._broken
  }
  /** In the middle of a staged moment. Nothing can hurt it. */
  get staged() {
    return this._stage !== null
  }
  part(id: string): Part {
    const p = this.parts.find((x) => x.def.id === id)
    if (!p) throw new Error(`Boss "${this.def.id}" has no part "${id}". Parts: ${this.parts.map((x) => x.def.id).join(', ') || 'none'}`)
    return p
  }

  /** Turn a point from the boss's own space (right, up, back) into the world. */
  toWorld(p: { x: number; y: number; z: number }, out = new Vector3()): Vector3 {
    return out.set(p.x, p.y, p.z).applyAxisAngle(UP, this.mind.yaw).add(this.at)
  }

  /** Everyone standing on it right now. */
  riders(): Being[] {
    const out: Being[] = []
    for (const b of this.fight.ai.crowd.all) {
      const on = b.motor?.grounded ? b.motor.groundEntity : null
      if (on !== null && b.entity !== this.entity && this.fight.ai.belongsTo(on, this.entity)) out.push(b)
    }
    return out
  }
}

/**
 * A boss fight from the first look to the last blow: phases, broken parts,
 * the arena, and starting over when the players lose.
 */
export class BossFight {
  readonly ai: Ai
  readonly id: string
  /** Middle of the arena, on the ground. */
  readonly at: Vector3
  readonly bosses: Boss[]
  state: FightState = 'waiting'
  /** Seconds of actual fighting in this attempt. */
  time = 0
  /** How many times it has begun. */
  attempts = 0
  /** Things to happen later in this attempt. Forgotten when it ends. */
  readonly timeline = new SequenceRunner()
  /** Shared by everyone who has to stay inside. */
  readonly bounds: { at: Vector3; radius: number }

  private readonly o: FightOptions
  private readonly size: number
  private readonly undo: (() => void)[] = []
  private readonly off: (() => void)[] = []
  private shrinking: { from: number; to: number; time: number; seconds: number } | null = null
  /** Whose turn it is, with more than one boss. */
  private turn: Mind | null = null
  private gap = 0
  private alone = 0
  private ended = 0

  constructor(ai: Ai, defs: readonly BossDef[], at: Vector3, o: FightOptions = {}) {
    this.ai = ai
    this.o = o
    this.id = o.id ?? defs[0].id
    this.at = at.clone()
    this.size = o.radius ?? Math.max(...defs.map((d) => d.arena.radius))
    this.bounds = { at: this.at, radius: this.size }
    this.bosses = defs.map((d) => new Boss(this, d))
    ai.grid.prepare(this.at, this.size + 2)
    this.listen()
    this.enter()
    if (o.start) this.begin()
  }

  get radius() {
    return this.bounds.radius
  }
  get locked() {
    return (this.state === 'intro' || this.state === 'fighting') && this.bosses.some((b) => b.def.arena.lock !== false)
  }
  /** Is this one of the bosses, or a part of one? */
  has(e: Entity): boolean {
    return this.bosses.some((b) => b.mind.entity === e || this.ai.ownerOf(e) === b.mind.entity)
  }
  bossOf(e: Entity): Boss | undefined {
    const owner = this.ai.ownerOf(e)
    return this.bosses.find((b) => b.mind.entity === owner)
  }

  /** What the health bars should show. Matches `BossBar` in `@gf/ui`. */
  bars() {
    return this.bosses
      .filter((b) => this.state !== 'waiting' && b.mind.body)
      .map((b) => {
        const c = b.mind.body as NonNullable<Mind['body']>
        return {
          id: b.entity,
          name: b.def.name,
          title: b.def.title,
          hp: c.hp,
          maxHp: c.maxHp,
          phase: Math.max(1, b.phase + 1),
          phases: b.def.phases.length,
          stagger: c.staggered > 0 ? 1 : saturate(1 - c.poise / c.maxPoise),
          staggered: c.staggered > 0,
        }
      })
  }

  // --- running it ---

  /** Close the arena and start, with the introduction if it hasn't been seen. */
  begin() {
    if (this.state !== 'waiting') return
    const first = this.attempts++ === 0
    const intro = this.o.intro ?? first
    this.state = 'intro'
    this.arena(this.locked)
    for (const b of this.bosses) b.def.arena.setup?.(this)
    let playing = 0
    for (const b of this.bosses) {
      if (!intro || !b.def.intro) continue
      playing++
      this.stage(b, 'intro', b.def.intro, '', () => {
        if (--playing === 0) this.fight()
      })
    }
    if (playing === 0) this.fight()
  }

  private fight() {
    this.state = 'fighting'
    for (const b of this.bosses) {
      b.mind.held = false
      if (b.mind.body) b.mind.body.protected = b.def.shell === true
      this.tell(b, 'start', b.def.phases[0].id, 0, b.def.phases[0].music ?? null)
      this.advance(b)
    }
    this.watch()
  }

  /** End a staged moment early, because the player has seen it or wants to get on with it. */
  skip() {
    for (const b of this.bosses) if (b._stage) b._stage.left = 0
  }

  /** Put everything back to how it was before anyone came. */
  reset() {
    this.clear()
    for (const b of this.bosses) this.leave(b)
    this.state = 'waiting'
    this.enter()
    for (const b of this.bosses) this.tell(b, 'reset', '', 0, null)
  }

  /** Remove the fight and everything in it. */
  dispose() {
    this.clear()
    for (const b of this.bosses) this.leave(b)
    for (const f of this.off) f()
    const i = this.ai.fights.indexOf(this)
    if (i >= 0) this.ai.fights.splice(i, 1)
  }

  private enter() {
    this.time = 0
    this.alone = 0
    this.ended = 0
    this.turn = null
    this.bounds.radius = this.size
    this.shrinking = null
    const { world } = this.ai.game
    this.bosses.forEach((b, i) => {
      const [x, z] = b.def.stand ?? (this.bosses.length > 1 ? [(i - (this.bosses.length - 1) / 2) * 4, 0] : [0, 0])
      const at = new Vector3(this.at.x + x, this.at.y, this.at.z + z)
      at.y = this.ai.floorAt(at.x, at.z, this.at.y)
      const e = spawnEnemy(this.ai, b.def, at, { yaw: this.o.yaw ?? 0, level: this.o.level, bounds: this.bounds })
      b.mind = this.ai.mind(e) as Mind
      b.mind.steady = true
      b.phase = -1
      b.inPhase = 0
      b.breaks = 0
      b.enraged = b.desperate = b.down = b._broken = false
      b.state = {}
      b._stage = null
      b._base = { behavior: b.mind.behavior, pause: b.mind.temper.pause }
      b.mind.held = true
      if (b.mind.body) b.mind.body.protected = true
      for (const d of b.def.parts ?? []) b.parts.push(this.grow(b, d))
      b.def.rig?.(b, 0)
      this.pose(b)
      this.o.onSpawn?.(e, b)
      if (!world.has(e, Name)) world.add(e, Name({ name: b.def.name, title: b.def.title ?? '' }))
    })
  }

  private grow(b: Boss, d: PartDef): Part {
    const { world } = this.ai.game
    const height = d.height ?? d.radius * 2
    const at = b.toWorld({ x: d.at[0], y: d.at[1], z: d.at[2] })
    const hp = d.hp * (Number.isFinite(d.hp) ? (b.mind.body?.maxHp ?? b.def.hp) / b.def.hp : 1)
    const entity = world.spawn(
      place(at.x, at.y - height / 2, at.z),
      Name({ name: d.name ?? b.def.name, title: '' }),
      Combatant({
        team: b.mind.team,
        hp,
        maxHp: hp,
        radius: d.radius,
        height,
        weight: Number.POSITIVE_INFINITY,
        poise: 1e9,
        maxPoise: 1e9,
        protected: true,
      }),
    )
    this.ai.attach(entity, b.entity)
    let solid: Entity | null = null
    if (d.solid) {
      solid = world.spawn(place(at.x, at.y, at.z), Body({ type: 'kinematic', shape: d.solid, layer: Layer.giant, surface: 'stone' }))
      this.ai.attach(solid, b.entity)
    }
    return { def: d, entity, solid, broken: false, healing: 0, at: new Vector3(...d.at), turn: new Quaternion() }
  }

  private leave(b: Boss) {
    const { world } = this.ai.game
    b._stage?.play?.stop()
    b._stage = null
    for (const p of b.parts) {
      if (world.exists(p.entity)) world.destroy(p.entity)
      if (p.solid !== null && world.exists(p.solid)) world.destroy(p.solid)
    }
    b.parts.length = 0
    for (const m of this.ai.minionsOf(b.mind)) world.destroy(m.entity)
    this.ai.strikes.clear(b.entity)
    this.ai.remove(b.entity)
    if (world.exists(b.entity)) world.destroy(b.entity)
  }

  private clear() {
    this.timeline.clear()
    this.pulls.length = 0
    for (const b of this.bosses) this.ai.strikes.clear(b.entity)
    for (const fn of this.undo.splice(0)) fn()
  }

  /** @internal After movement and before anything can hit: move parts with their boss. */
  _pose(dt: number) {
    if (this.state === 'won') return
    for (const b of this.bosses) {
      if (b.parts.length === 0 && !b.def.rig) continue
      if (!this.ai.game.world.exists(b.entity)) continue
      b.def.rig?.(b, dt)
      this.pose(b)
    }
  }
  private pose(b: Boss) {
    const { world } = this.ai.game
    q.setFromAxisAngle(UP, b.mind.yaw)
    for (const p of b.parts) {
      const t = world.get(p.entity, Transform)
      const c = world.get(p.entity, Combatant)
      if (!t || !c) continue
      b.toWorld(p.at, v)
      t.position.set(v.x, v.y - c.height / 2, v.z)
      const { open = 'always' } = p.def
      const reachable = open === 'always' || (open === 'broken' ? b.broken : open(b))
      c.protected = p.broken || b.down || b.staged || this.state !== 'fighting' || !reachable
      const s = p.solid === null ? undefined : world.get(p.solid, Transform)
      if (s) {
        s.position.copy(v)
        s.quaternion.copy(q).multiply(p.turn)
      }
    }
  }

  /** @internal */
  _update(dt: number) {
    const { world } = this.ai.game
    this.timeline.update(dt)
    this.gap = Math.max(0, this.gap - dt)
    this.shrink(dt)
    this.raiseFixtures(dt)
    for (const b of this.bosses) this.playStage(b, dt)

    if (this.state === 'won') {
      for (const b of this.bosses) {
        if (b.parts.length === 0 || world.exists(b.entity)) continue
        for (const { solid } of b.parts) if (solid !== null && world.exists(solid)) world.destroy(solid)
        b.parts.length = 0
      }
      return
    }
    if (this.state === 'waiting') {
      if (this.ai.crowd.players.some((p) => !p.body?.dead && this.distance(p) < this.radius * 0.82)) this.begin()
      return
    }
    for (let i = this.pulls.length - 1; i >= 0; i--) {
      const w = this.pulls[i]
      if ((w.left -= dt) <= 0) this.pulls.splice(i, 1)
      else for (const p of this.ai.crowd.players) this.drag(p, w, dt)
    }
    if (this.locked) {
      for (const p of this.ai.crowd.players) this.confine(p)
      // A lunge at someone by the wall must not carry a boss through it.
      for (const b of this.bosses) if (!b.down) this.confine(b.mind.being)
    }
    if (this.state === 'lost') {
      this.ended += dt
      if (this.ended > 2.2 && this.o.retry !== false) this.reset()
      return
    }
    if (this.state !== 'fighting') return
    this.time += dt

    for (const b of this.bosses) {
      if (b.down || !world.exists(b.entity)) continue
      if (!b.staged) this.advance(b)
      b.inPhase += dt
      this.mend(b, dt)
      this.helpers(b, dt)
      const { enrage, desperation } = b.def
      if (enrage && !b.enraged && this.time > enrage.after) {
        b.enraged = true
        b.mind.haste *= enrage.haste
        b.mind.power *= enrage.damage
        this.tell(b, 'enrage', b.current?.id ?? '', 0, null)
      }
      if (desperation && !b.desperate && !b.staged && !b.broken && b.mind.health <= desperation.hp && b.mind.free) {
        b.desperate = true
        this.tell(b, 'desperation', b.current?.id ?? '', 0, null)
        b.mind.play('desperation', (me) => me.attack(desperation.attack), 2)
      }
      if (b._broken && (b.mind.body?.staggered ?? 0) <= 0) this.recover(b)
    }
    if (this.time % 0.25 < dt) this.watch()

    // Lost once nobody is left standing inside for a moment.
    const standing = this.ai.crowd.players.some((p) => !p.body?.dead && this.distance(p) < this.radius + 12)
    this.alone = standing ? 0 : this.alone + dt
    if (this.alone > 1) this.lose()
  }

  private playStage(b: Boss, dt: number) {
    const s = b._stage
    if (!s) return
    s.left -= dt
    if (s.play?.step(dt)) s.play = null
    if (s.left > 0) return
    s.play?.stop()
    b._stage = null
    b.mind.held = false
    b.mind.legs.stand()
    if (b.mind.body && !b.down) b.mind.body.protected = b.def.shell === true
    s.after?.()
  }

  private stage(b: Boss, moment: Moment, s: Staging, id: string, after: (() => void) | null, music: string | null = null) {
    b.mind.stop(moment)
    b.mind.held = true
    b.mind.legs.stand()
    if (b.mind.body) b.mind.body.protected = true
    b._stage = { left: s.seconds, play: s.run ? new Play(s.run(b.mind, this, b)) : null, after }
    this.tell(b, moment, id, s.seconds, music)
  }

  private tell(b: Boss, moment: Moment, id: string, seconds: number, music: string | null) {
    this.ai.game.events.emit('boss:moment', { fight: this, boss: b, entity: b.entity, moment, id, seconds, music })
  }
  private arena(locked: boolean) {
    this.ai.game.events.emit('boss:arena', { fight: this, at: this.at, radius: this.radius, locked })
  }

  // --- phases ---

  /** Move on to the next phase if its time has come. One at a time and in order, so none is ever skipped. */
  private advance(b: Boss) {
    const { phases } = b.def
    const next = b.phase + 1
    if (next >= phases.length) return
    if (next === 0) {
      this.startPhase(b, 0)
      return
    }
    // A phase also begins when a later one would.
    let due = false
    for (let i = next; i < phases.length && !due; i++) due = this.isDue(b, phases[i].when)
    if (due && !b.broken && b.mind.motor.grounded !== false) this.startPhase(b, next)
  }

  private isDue(b: Boss, w: PhaseWhen | undefined): boolean {
    if (!w) return false
    if (w.hp !== undefined && b.mind.health <= w.hp + 1e-6) return true
    if (w.time !== undefined && b.inPhase >= w.time) return true
    if (w.broken !== undefined && [w.broken].flat().every((id) => b.part(id).broken)) return true
    if (w.fact !== undefined && this.ai.conditions.fact(w.fact)) return true
    if (w.alone && this.bosses.every((o) => o === b || o.down)) return true
    return w.test?.(this, b) ?? false
  }

  private startPhase(b: Boss, i: number) {
    const p = b.def.phases[i]
    const { mind } = b
    b.phase = i
    b.inPhase = 0
    b._addsIn = p.adds?.first ?? 2
    mind.haste = (p.haste ?? 1) * (b.enraged ? (b.def.enrage?.haste ?? 1) : 1)
    if (b._base) {
      mind.behavior = p.changes ? mix(b._base.behavior, p.changes) : b._base.behavior
      Object.assign(mind.temper, b.def.style.temper, b.def.temper, p.temper)
    }
    const c = mind.body
    if (c) {
      // No blow can take it past the next phase before that phase has begun.
      let floor = 0
      for (let k = i + 1; k < b.def.phases.length; k++) floor = Math.max(floor, b.def.phases[k].when?.hp ?? 0)
      c.floor = floor * c.maxHp
      if (i > 0) c.poise = c.maxPoise
    }
    if (i === 0) return
    this.ai.strikes.clear(b.entity)
    mind.stop('next phase')
    if (p.enter) this.stage(b, 'phase', p.enter, p.id, null, p.music ?? null)
    else this.tell(b, 'phase', p.id, 0, p.music ?? null)
  }

  /** How often an attack should be picked right now. */
  weightOf(me: Mind, a: AttackDef): number {
    const p = this.bossOf(me.entity)?.current
    return p?.attacks ? (p.attacks[a.id] ?? 0) : (a.weight ?? 1)
  }

  /** Bosses fighting together take turns, with a short breath in between. One on its own never waits. */
  turnOpen(me: Mind): boolean {
    if (this.bosses.filter((b) => !b.down).length < 2) return true
    if (this.turn === me) return true
    if (this.turn !== null || this.gap > 0) return false
    this.turn = me
    return true
  }
  release(me: Mind) {
    if (this.turn !== me) return
    this.turn = null
    this.gap = 0.35
  }

  /** In a locked room, a boss never loses sight of anyone for long. */
  private watch() {
    for (const b of this.bosses) {
      if (b.down || b.staged) continue
      for (const p of this.ai.crowd.players) {
        if (p.body?.dead || this.distance(p) > this.radius + 6) continue
        const known = b.mind.aware.others.get(p.entity)
        if (known?.visible && b.mind.mood === 'alert') continue
        b.mind.note('noticed')
        this.ai.perception.tell(b.mind, p.entity, p.t.position)
      }
    }
  }

  // --- balance and parts ---

  private breakBalance(b: Boss) {
    const c = b.mind.body
    if (!c || b.down) return
    const d = b.def.break
    c.staggered = Math.max(c.staggered, d?.seconds ?? 4.5)
    if (b._broken) return
    b._broken = true
    b.mind.held = true
    b.breaks++
    this.ai.strikes.clear(b.entity)
    this.ai.open(b.entity, 'stagger', c.staggered)
    this.tell(b, 'break', b.current?.id ?? '', c.staggered, null)
  }
  private recover(b: Boss) {
    const c = b.mind.body
    const d = b.def.break
    b._broken = false
    b.mind.held = false
    if (c) c.maxPoise = c.poise = c.maxPoise * (d?.grow ?? 1.15)
    this.tell(b, 'recover', b.current?.id ?? '', 0, null)
    if (d?.next) {
      const id = d.next
      b.mind.play('get-up', (me) => me.attack(id), 2)
    }
  }

  private partOf(e: Entity): [Boss, Part] | null {
    for (const b of this.bosses) for (const p of b.parts) if (p.entity === e) return [b, p]
    return null
  }

  /** Break a part, as if its health had run out. */
  breakPart(b: Boss, id: string) {
    const p = b.part(id)
    if (p.broken) return
    p.broken = true
    p.healing = p.def.heals ?? Number.POSITIVE_INFINITY
    this.ai.game.events.emit('boss:part', { fight: this, boss: b, entity: p.entity, part: id, change: 'broken' })
    p.def.onBreak?.(b.mind, this, b)
    if (p.def.topples) {
      this.ai.combat?.stagger(b.entity, p.def.topples)
      const c = b.mind.body
      if (c) c.staggered = p.def.topples
    }
  }
  /** Make a part whole again. */
  mendPart(b: Boss, id: string) {
    const p = b.part(id)
    if (!p.broken) return
    p.broken = false
    const c = this.ai.game.world.get(p.entity, Combatant)
    if (c) {
      c.hp = c.maxHp
      c.dead = false
    }
    this.ai.game.events.emit('boss:part', { fight: this, boss: b, entity: p.entity, part: id, change: 'whole' })
  }
  private mend(b: Boss, dt: number) {
    for (const p of b.parts) if (p.broken && (p.healing -= dt) <= 0) this.mendPart(b, p.def.id)
  }

  private helpers(b: Boss, dt: number) {
    const adds = b.current?.adds
    if (!adds || b.staged || b.broken) return
    b._addsIn -= dt
    if (b._addsIn > 0) return
    b._addsIn = adds.every
    const { rng } = b.mind
    for (const kind of adds.kinds) {
      if (this.ai.minionsOf(b.mind).length >= adds.most) return
      const a = rng.range(0, Math.PI * 2)
      this.ai.summon(
        b.mind,
        kind,
        new Vector3(this.at.x + Math.cos(a) * this.radius * 0.8, this.at.y, this.at.z + Math.sin(a) * this.radius * 0.8),
      )
    }
  }

  // --- the arena ---

  /** Clean this up when the attempt ends, however it ends. */
  onEnd(undo: () => void) {
    this.undo.push(undo)
  }

  /** Raise something solid out of the ground: cover, a wall, a perch. With `hp`, it can be broken. */
  raise(o: {
    shape: Shape
    x: number
    z: number
    height: number
    seconds?: number
    look?: string
    hp?: number
    surface?: string
    turn?: number
  }): Entity {
    const { world, events } = this.ai.game
    const ground = this.ai.floorAt(o.x, o.z, this.at.y)
    const seconds = o.seconds ?? 1
    const top = ground + o.height / 2
    const e = world.spawn(
      place(o.x, top - o.height, o.z, o.turn ?? 0),
      Body({ type: 'kinematic', shape: o.shape, surface: o.surface ?? 'stone' }),
      Fixture({ look: o.look ?? 'pillar', shape: o.shape, top, rise: o.height, risen: 0, seconds }),
    )
    const size = o.shape.kind === 'box' ? Math.hypot(o.shape.half[0], o.shape.half[2]) : 'radius' in o.shape ? o.shape.radius : 1
    if (o.hp)
      world.add(e, Combatant({ team: 'object', hp: o.hp, maxHp: o.hp, radius: size, height: o.height, weight: Number.POSITIVE_INFINITY }))
    this.fixtures.add(e)
    events.emit('boss:fixture', { fight: this, entity: e, look: o.look ?? 'pillar', change: 'rising' })
    const at = new Vector3(o.x, ground, o.z)
    this.timeline.after(seconds + 0.05, () => this.ai.worldChanged(at, size + 1))
    this.onEnd(() => this.fell(e))
    return e
  }
  /** Take down something that was raised. */
  fell(e: Entity) {
    const { world, events } = this.ai.game
    if (!this.fixtures.delete(e) || !world.exists(e)) return
    const f = world.need(e, Fixture)
    const at = world.need(e, Transform).position.clone()
    events.emit('boss:fixture', { fight: this, entity: e, look: f.look, change: 'gone' })
    world.destroy(e)
    this.ai.worldChanged(at.setY(this.at.y), 3)
  }
  /** Everything raised and still standing. */
  readonly fixtures = new Set<Entity>()

  private raiseFixtures(dt: number) {
    const { world } = this.ai.game
    for (const e of this.fixtures) {
      const f = world.get(e, Fixture)
      const t = world.get(e, Transform)
      if (!f || !t || f.risen >= 1) continue
      f.risen = Math.min(1, f.risen + dt / f.seconds)
      // Quick out of the ground, then slowing to a stop.
      t.position.y = f.top - f.rise * (1 - f.risen) ** 2
    }
  }

  /** Make a piece of ground dangerous for a while. It's announced like any other strike. */
  zone(b: Boss, def: StrikeDef, x: number, z: number, yaw = 0): Strike {
    const at = new Vector3(x, this.ai.floorAt(x, z, this.at.y), z)
    return this.ai.strikes.warn(b.entity, { detached: true, ...def }, { attack: 'arena', at, yaw })
  }

  /** Change the size of the arena over some seconds. Whoever is outside gets pushed in. */
  shrinkTo(radius: number, seconds = 2) {
    this.shrinking = { from: this.radius, to: radius, time: 0, seconds }
    this.ai.game.events.emit('boss:arena', { fight: this, at: this.at, radius, locked: this.locked })
  }
  private shrink(dt: number) {
    const s = this.shrinking
    if (!s) return
    s.time += dt
    const k = Math.min(1, s.time / s.seconds)
    this.bounds.radius = s.from + (s.to - s.from) * k * k * (3 - 2 * k)
    if (k >= 1) this.shrinking = null
  }

  /** Draw players toward a point, or push them away with a negative speed, in meters per second. Strong legs still win. */
  pull(at: Vector3, speed: number, seconds: number, radius = 40) {
    this.pulls.push({ at: at.clone(), speed, left: seconds, radius })
  }
  private readonly pulls: { at: Vector3; speed: number; left: number; radius: number }[] = []
  private drag(p: Being, w: { at: Vector3; speed: number; radius: number }, dt: number) {
    if (p.body?.dead || (p.motor?.invulnerable ?? 0) > 0) return
    const x = w.at.x - p.t.position.x
    const z = w.at.z - p.t.position.z
    const d = Math.hypot(x, z)
    if (d > w.radius || d < 1) return
    p.t.position.x += (x / d) * w.speed * dt
    p.t.position.z += (z / d) * w.speed * dt
  }

  private distance(b: Being) {
    return Math.hypot(b.t.position.x - this.at.x, b.t.position.z - this.at.z)
  }

  /** A soft wall around the arena: slide along it, but never through. */
  private confine(b: Being) {
    const p = b.t.position
    const x = p.x - this.at.x
    const z = p.z - this.at.z
    const d = Math.hypot(x, z)
    const most = this.radius - radiusOf(b)
    // Someone far outside was never in the fight.
    if (d <= most || d > this.radius + 8) return
    const nx = x / d
    const nz = z / d
    const back = Math.min(d - most, 0.35)
    p.x -= nx * back
    p.z -= nz * back
    const m = b.motor
    if (!m) return
    const out = m.velocity.x * nx + m.velocity.z * nz
    if (out > 0) {
      m.velocity.x -= nx * out
      m.velocity.z -= nz * out
    }
    const dv = m.drive?.velocity
    const push = dv ? dv.x * nx + dv.z * nz : 0
    if (dv && push > 0) {
      dv.x -= nx * push
      dv.z -= nz * push
    }
  }

  // --- how it ends ---

  private lose() {
    this.state = 'lost'
    this.ended = 0
    for (const b of this.bosses) {
      this.ai.strikes.clear(b.entity)
      if (!b.down) {
        b.mind.stop('won')
        b.mind.held = true
        if (b.mind.body) b.mind.body.protected = true
      }
      this.tell(b, 'lost', b.current?.id ?? '', 0, null)
    }
    this.arena(false)
  }

  private fallen(b: Boss) {
    if (b.down) return
    b.down = true
    b._broken = false
    this.release(b.mind)
    this.ai.strikes.clear(b.entity)
    const last = this.bosses.every((o) => o.down)
    if (last) {
      this.state = 'ending'
      this.timeline.clear()
      for (const o of this.bosses)
        for (const m of this.ai.minionsOf(o.mind))
          if (m.body)
            this.ai.combat?.strike(
              m.entity,
              hitSpec({ damage: 1e6, blockable: false, parryable: false, dodgeable: false, knockback: 0, poise: 0, tags: ['through'] }),
              { attacker: null, at: m.at.clone(), direction: m.front() },
            )
    }
    const d = b.def.defeat
    const done = () => {
      if (last) this.win(b)
    }
    if (!d) {
      this.tell(b, 'defeat', '', 0, null)
      done()
      return
    }
    b._stage = { left: d.seconds, play: d.run ? new Play(d.run(b.mind, this, b)) : null, after: done }
    this.tell(b, 'defeat', '', d.seconds, null)
  }

  private win(b: Boss) {
    this.state = 'won'
    this.clear()
    const { world } = this.ai.game
    // Nothing is left to hit. Its bulk stays solid as long as the body lies there, and its model goes on asking where that is.
    for (const o of this.bosses) for (const p of o.parts) if (world.exists(p.entity)) world.destroy(p.entity)
    this.arena(false)
    this.tell(b, 'won', '', 0, null)
  }

  private listen() {
    const { events } = this.ai.game
    this.off.push(
      events.on('combat:stagger', ({ entity }) => {
        const b = this.bosses.find((x) => x.mind?.entity === entity)
        if (b && this.state === 'fighting') this.breakBalance(b)
      }),
      events.on('combat:hit', (h) => {
        if (h.result !== 'hit' && h.result !== 'killed') return
        const found = this.partOf(h.target)
        if (!found) return
        const [b, p] = found
        const share = p.def.share ?? 0.6
        const poise = (p.def.poise ?? 1) * h.spec.poise
        if ((share <= 0 && poise <= 0) || b.down) return
        // Pass it on. The tag tells stats and effects that this blow has already been counted once.
        const spec = hitSpec({
          ...h.spec,
          damage: h.damage * share,
          poise,
          knockback: 0,
          launch: 0,
          hitStop: 0,
          shake: 0,
          blockable: false,
          parryable: false,
          dodgeable: false,
          status: h.spec.status,
          tags: [...h.spec.tags, 'through'],
        })
        const c = b.mind.body
        const hidden = c?.protected === true
        if (c && b.def.shell) c.protected = false
        this.ai.combat?.strike(b.entity, spec, { attacker: h.attacker, at: h.at, direction: h.direction })
        if (c) c.protected = hidden
      }),
      events.on('combat:death', ({ entity }) => {
        const b = this.bosses.find((x) => x.mind?.entity === entity)
        if (b) return this.fallen(b)
        const found = this.partOf(entity)
        if (found) this.breakPart(found[0], found[1].def.id)
        else if (this.fixtures.has(entity)) {
          const at = this.ai.game.world.get(entity, Transform)?.position.clone()
          this.fell(entity)
          if (at) events.emit('world:impact', { at, radius: 2, power: 10, element: 'earth' })
        }
      }),
    )
  }

  /** Where a strike would reach at its largest, for scripts that need to place things safely. */
  static full(def: StrikeDef) {
    return grown(def.area, (def.grow ?? 0) * (def.active ?? 0))
  }
  /** Living players inside the arena. */
  players(): Being[] {
    near.length = 0
    for (const p of this.ai.crowd.players) if (!p.body?.dead && this.distance(p) < this.radius + 2) near.push(p)
    return near
  }
  /** A point in the arena: `angle` in degrees from north, `far` as a share of its radius. */
  spot(angle: number, far: number, out = new Vector3()): Vector3 {
    yawToDir((-angle * Math.PI) / 180, v)
    return out.set(this.at.x + v.x * far * this.radius, this.at.y, this.at.z + v.z * far * this.radius)
  }
}
