import type { MoveInput } from '@gf/combat'
import { clamp, type Element, type Entity, hypot, lerp, Rng, Sequence, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import type { Effect, EffectOptions } from '@gf/vfx'
import { Vector3 } from 'three'
import type { MoodOptions } from '../stage/sky.ts'
import { soundsOf } from '../stage/sound.ts'
import type { Aim, CastPhase } from '../types.ts'
import type { Construct } from './construct.ts'
import { type Delivery, deliver } from './deliver.ts'
import { type Landing, land, type Payload } from './payload.ts'
import type { Magic } from './service.ts'
import type { SpellDef, SpellPhase } from './spell.ts'
import type { SpellMods } from './upgrades.ts'

const v = new Vector3()

/** An effect, a mood, a sound: anything that can be faded out. */
export interface Stoppable {
  stop(fade?: number): unknown
}

/**
 * One casting, from the first gesture to the last ember. Spell functions
 * receive it and use it for everything: where to aim, what to throw, what to
 * show, and what to do later.
 */
export class Cast {
  readonly magic: Magic
  readonly caster: Entity
  readonly spell: SpellDef
  readonly mods: SpellMods
  readonly aim: Aim
  /** Different for every casting. */
  readonly id: number
  readonly rng: Rng
  /** The element it's cast as. Upgrades can change it from the spell's own. */
  readonly element: Element
  /** Colors for its effects. */
  palette: string
  phase: CastPhase = 'gather'
  /** Seconds in this phase, and since the start. */
  time = 0
  age = 0
  /** How far it was held or built up, 0..1. 1 for spells that aren't held. */
  charge = 0
  /** Completed stages of a charge or ritual. */
  stage = 0
  /** Damage and force multiplier. */
  power = 1
  /** Size multiplier, for effects and areas alike. */
  scale = 1
  /** Where it's aimed, on the ground for ground spells. */
  readonly point = new Vector3()
  /** Unit vector from the hand to where it's aimed. */
  readonly direction = new Vector3(0, 0, -1)
  /** Where the casting began, for spells drawn from one place to another. */
  readonly start = new Vector3()
  target: Entity | null = null
  letGo = false
  private pinned = false
  /** Began by cutting short a swing that had just landed, so it gathers faster. */
  woven = false
  /** @internal A swing asked for while the hands were busy, and how long that's still worth granting. */
  swing: { input: MoveInput; left: number } | null = null
  /** Reached its release. The cost is paid. */
  released = false
  interrupted = false
  done = false
  /** Room for a spell's own notes between functions. */
  readonly notes: Record<string, any> = {}
  /** Started with this cast and still going. */
  readonly constructs = new Set<Construct>()

  /** The casting this one was copied from, or itself. Splits, echoes, and landings are copies. */
  readonly root: Cast

  private readonly held: { thing: Stoppable; until: SpellPhase | 'done' }[] = []
  private readonly pending = new Set<Sequence>()
  private readonly origin: Vector3 | null
  private readonly patches: Vector3[]

  constructor(magic: Magic, caster: Entity, spell: SpellDef, mods: SpellMods, aim: Aim, seed: number, parent?: Cast, origin?: Vector3) {
    this.magic = magic
    this.caster = caster
    this.spell = spell
    this.mods = mods
    this.aim = aim
    this.rng = new Rng(seed)
    this.id = seed
    this.element = mods.element ?? spell.element
    this.palette = magic.paletteFor(spell, this.element)
    this.origin = origin ?? null
    this.root = parent?.root ?? this
    this.patches = parent?.patches ?? []
    if (parent) {
      this.phase = parent.phase
      this.charge = parent.charge
      this.stage = parent.stage
      this.power = parent.power
      this.scale = parent.scale
      this.released = true
      this.target = parent.target
      this.point.copy(parent.point)
      this.direction.copy(parent.direction)
      this.start.copy(parent.start)
      Object.assign(this.notes, parent.notes)
    }
  }

  get game() {
    return this.magic.game
  }
  get vfx() {
    return this.magic.vfx
  }
  /** Still held open. Beams and fields without a time limit last as long as this. */
  get channeling() {
    const { root } = this
    return !root.done && (root.phase === 'channel' || root.phase === 'release')
  }
  /** Who is casting still exists and is alive. */
  get alive() {
    return this.magic.alive(this.caster)
  }

  // --- places ---

  /** The caster's feet. */
  feet(out = new Vector3()): Vector3 {
    const t = this.game.world.get(this.caster, Transform)
    return t ? out.copy(t.position) : out.copy(this.start)
  }
  chest(out = new Vector3()): Vector3 {
    return this.feet(out).setY(out.y + this.height * 0.72)
  }
  /** Where spells leave the caster. */
  hand(out = new Vector3()): Vector3 {
    if (this.origin) return out.copy(this.origin)
    const h = this.magic.handOf(this.caster, out)
    if (h) return h
    this.chest(out)
    v.copy(this.direction).setY(this.direction.y * 0.4)
    if (v.lengthSq() > 1e-6) v.normalize()
    return out.addScaledVector(v, 0.65)
  }
  /** Above the caster's head, in meters. */
  above(meters = 0.8, out = new Vector3()): Vector3 {
    return this.feet(out).setY(out.y + this.height + meters)
  }
  get height() {
    return this.game.world.get(this.caster, Motor)?.height ?? this.magic.bodyOf(this.caster)?.height ?? 1.75
  }
  /** Middle of the target's body, or the aimed point. */
  mark(out = new Vector3()): Vector3 {
    const b = this.target !== null ? this.magic.bodyOf(this.target) : null
    return b ? out.set(b.x, b.y + b.height * 0.55, b.z) : out.copy(this.point)
  }

  // --- doing ---

  /** Throw, place, or raise something. */
  deliver(d: Delivery | Delivery[]): Construct[] {
    return (Array.isArray(d) ? d : [d]).flatMap((x) => deliver(this, x))
  }
  /** Apply a payload at a point. */
  land(p: Payload, at: Vector3, o?: Parameters<typeof land>[3]): Landing {
    return land(this, p, at, o)
  }
  /** Do something later, in game time. Dropped if the casting is broken before its release. */
  after(seconds: number, fn: () => void) {
    if (seconds <= 0) {
      fn()
      return
    }
    const s: Sequence = this.magic.timeline.after(seconds, () => {
      this.pending.delete(s)
      fn()
    })
    this.pending.add(s)
  }
  /** Drive something every step for a while: `t` runs from 0 to 1. */
  during(seconds: number, fn: (t: number, dt: number) => void) {
    const s = new Sequence().during(0, seconds, fn)
    s.finally(() => this.pending.delete(s))
    this.pending.add(s)
    this.magic.timeline.play(s)
  }

  // --- showing ---

  /** Start an effect in the spell's colors and size. */
  fx(o: Omit<EffectOptions, 'at'> & { at?: Vector3 } = {}): Effect {
    return this.vfx.spawn({ palette: this.palette, scale: this.scale, seed: this.rng.int(1, 1e9), ...o, at: o.at ?? this.feet() })
  }
  /** Play a named effect in the spell's colors and size. */
  play(id: string, o: Omit<EffectOptions, 'at'> & { at?: Vector3 } = {}): Effect {
    return this.vfx.play(id, { palette: this.palette, scale: this.scale, seed: this.rng.int(1, 1e9), ...o, at: o.at ?? this.feet() })
  }
  /** Stop an effect when a phase begins, or when the casting ends or breaks. */
  until<T extends Stoppable>(thing: T, phase: SpellPhase | 'done' = 'release'): T {
    this.held.push({ thing, until: phase })
    return thing
  }
  /** Change the light, clouds, or wind for everyone. Without `stay` it lasts until a phase begins or the casting is over. */
  sky(o: MoodOptions, until: SpellPhase | 'done' = 'done'): Stoppable {
    const leave = this.magic.stage.sky.push(o, this.caster, this.element)
    const mood = { stop: () => leave() }
    return o.stay === undefined ? this.until(mood, until) : mood
  }
  /** Quiet the world for a moment, so that what comes next is heard. */
  hush(seconds: number, decibels = -14) {
    soundsOf(this.game)?.duck(decibels, seconds, ['music', 'ambience', 'effects'])
  }
  /** The held breath: the world goes quiet and its color drains away. */
  still(seconds: number, amount = 0.9) {
    this.hush(seconds, -26)
    this.magic.stage.drain(seconds, amount)
  }
  /** A looping sound that lasts until a phase begins. */
  hum(name: string, until: SpellPhase | 'done' = 'release', o: { volume?: number; pitch?: number } = {}) {
    const sound = soundsOf(this.game)?.play(name, { follow: this.caster, fadeIn: 0.15, ...o })
    if (sound) this.until(sound, until)
  }
  /** Run a cue from data. */
  cue(c: Parameters<Magic['stage']['cue']>[1]) {
    this.magic.stage.cue(this, c)
  }

  // --- copies ---

  /** A release-only copy, for splits, echoes, and what happens after landing. */
  copy(o: { power?: number; scale?: number; yaw?: number; point?: Vector3; origin?: Vector3 } = {}): Cast {
    const c = new Cast(
      this.magic,
      this.caster,
      this.spell,
      this.mods,
      this.aim,
      this.rng.int(1, 1e9),
      this,
      o.origin ?? this.origin ?? undefined,
    )
    c.palette = this.palette
    c.power *= o.power ?? 1
    c.scale *= o.scale ?? 1
    if (o.point) c.point.copy(o.point)
    if (o.yaw) {
      c.direction.applyAxisAngle(UP, o.yaw)
      const from = this.feet()
      c.point.sub(from).applyAxisAngle(UP, o.yaw).add(from)
      if (this.spell.aim.at === 'ground') c.point.y = this.magic.surfaceAt(c.point.x, c.point.z, c.point.y)
    }
    return c
  }
  /** Continue from where something landed. */
  branch(l: Landing): Cast {
    const c = this.copy({ power: l.strength, point: l.at, origin: l.at.clone().addScaledVector(l.normal, 0.3) })
    c.direction.copy(l.direction)
    c.target = l.target
    return c
  }

  /** @internal Lingering patches keep their distance, so a rain of blades doesn't leave fifty. */
  mayLinger(at: Vector3): boolean {
    if (this.patches.length >= 5 || this.patches.some((p) => p.distanceToSquared(at) < 9)) return false
    this.patches.push(at.clone())
    return true
  }

  // --- lifecycle, driven by the service ---

  /** @internal */
  _measure() {
    const { style } = this.spell
    const caster = this.magic.casterOf(this.caster)
    let share = 1
    if (style.kind === 'grow') {
      const least = style.least ?? 0.3
      share = lerp(least, 1, this.charge)
      this.scale = this.mods.size * lerp(0.35, 1, this.charge)
    } else if (style.kind === 'charge') {
      share = lerp(0.4, 1, this.stage / style.stages.length)
      this.scale = this.mods.size * lerp(0.65, 1, this.stage / style.stages.length)
    } else if (style.kind === 'ritual') {
      share = lerp(0.2, 1, this.stage / style.stages.length)
      this.scale = this.mods.size * lerp(0.5, 1, this.stage / style.stages.length)
    } else this.scale = this.mods.size
    this.power = (caster?.power ?? 1) * this.mods.power * share
  }

  /** @internal Turn what the player or AI pointed at into a place, a direction, and a target. */
  _resolve() {
    const { aim, magic, spell } = this
    if (this.pinned) return
    const reach = (spell.aim.reach ?? 0) * Math.max(1, Math.sqrt(this.mods.size))
    const from = this.chest()
    this.target = aim.target != null && magic.alive(aim.target) ? aim.target : null
    const look = this.look()
    if (this.target === null && spell.aim.at === 'target') this.target = magic.pick(this.caster, from, look, reach)
    const body = this.target !== null ? magic.bodyOf(this.target) : null
    if (body && !aim.point) v.set(body.x, body.y + body.height * 0.55, body.z)
    else if (aim.point) v.copy(aim.point)
    else v.copy(from).addScaledVector(look, reach || 20)

    if (spell.aim.at === 'self') {
      this.feet(this.point)
      this.direction.copy(look)
      return
    }
    if (spell.aim.at === 'ground' || spell.aim.at === 'line') {
      if (!aim.point && !body) {
        const seen = magic.sight(from, look, reach * 1.5, this.caster)
        if (seen) v.copy(seen)
      }
      const feet = this.feet()
      const dx = v.x - feet.x
      const dz = v.z - feet.z
      const d = hypot(dx, dz)
      const k = d > reach ? reach / d : 1
      this.point.set(feet.x + dx * k, v.y, feet.z + dz * k)
      const ground = magic.surfaceAt(this.point.x, this.point.z, v.y)
      // Aim at a roof and it lands on the roof. Aim at the air and it lands below.
      if (k < 1 || Math.abs(ground - v.y) > 0.6) this.point.y = ground
      this.direction.subVectors(this.point, this.hand())
    } else {
      this.point.copy(v)
      this.direction.subVectors(v, this.origin ?? from)
    }
    if (this.direction.lengthSq() < 1e-6) this.direction.copy(look)
    this.direction.normalize()
  }

  /** Stop following the aim. For spells that put something down before they go off. */
  pin() {
    this.pinned = true
  }

  /** Which way the caster is looking. */
  look(out = new Vector3()): Vector3 {
    if (this.aim.direction && this.aim.direction.lengthSq() > 1e-6) return out.copy(this.aim.direction).normalize()
    const m = this.game.world.get(this.caster, Motor)
    if (m) return out.copy(m.intent.look).normalize()
    const t = this.game.world.get(this.caster, Transform)
    return t ? out.set(0, 0, -1).applyQuaternion(t.quaternion) : out.set(0, 0, -1)
  }

  /** @internal */
  _enter(phase: SpellPhase) {
    const order: (SpellPhase | 'done')[] = ['gather', 'hold', 'release', 'channel', 'end', 'done']
    const now = order.indexOf(phase)
    for (let i = this.held.length - 1; i >= 0; i--) {
      if (order.indexOf(this.held[i].until) > now) continue
      this.held[i].thing.stop(0.18)
      this.held.splice(i, 1)
    }
  }
  /** @internal */
  _finish(interrupted: boolean) {
    this.done = true
    this.interrupted = interrupted
    for (const h of this.held) h.thing.stop(interrupted ? 0.12 : 0.35)
    this.held.length = 0
    if (interrupted && !this.released) for (const s of [...this.pending]) s.cancel()
  }
  /** @internal How far along the buildup is, 0..1. */
  _progress(): number {
    const { style, timing } = this.spell
    if ('stages' in style) return clamp((this.time - timing.gather) / style.stages.reduce((a, b) => a + b, 0), 0, 1)
    if (style.kind === 'grow') return clamp((this.time - timing.gather) / style.seconds, 0, 1)
    return timing.gather > 0 ? clamp(this.time / timing.gather, 0, 1) : 1
  }
}

const UP = new Vector3(0, 1, 0)
