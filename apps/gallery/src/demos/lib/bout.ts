/**
 * The fight on the melee page: one hero against three foes, either played by a
 * person or performed by a script that shows what the rules can do. Nothing
 * here draws, so the whole bout also runs in Node.
 */
import { type Combat, Combatant, Fighter, type FighterData, movesets, Reaction, rangeOf, retime, type Threat } from '@gf/combat'
import { at, type Entity, type Game, Order, Player, Rng, Transform, yawOf } from '@gf/core'
import { Motor } from '@gf/movement'
import * as THREE from 'three'

/** What the hero carries, in the order of the number keys. */
export const WEAPONS = ['longsword', 'greatsword', 'dual-blades', 'spear', 'hammer', 'staff', 'unarmed', 'bow']

const base = (id: string) => {
  const m = movesets.get(id)
  if (!m) throw new Error(`No moveset "${id}"`)
  return m
}
// Enemies use the same moves as the hero, wound up slowly enough to answer.
retime(base('longsword'), 'foe-longsword', { windup: 2.6, recovery: 1.7, damage: 0.55, poise: 0.7 })
retime(base('spear'), 'foe-spear', { windup: 2.8, recovery: 1.8, damage: 0.6, poise: 0.8 })
retime(base('hammer'), 'foe-hammer', { windup: 2.2, recovery: 1.6, damage: 0.7, poise: 0.9, armor: 30 })

export interface FoeKind {
  /** A character from anim's cast. */
  who: 'guard' | 'hunter' | 'smith'
  weapon: string
  hp: number
  poise: number
  weight: number
  /** Attacks it opens with. */
  opens: string[]
  /** Health in the scripted bout, so each beat ends when it should. */
  show: number
  /** Chance of raising a guard when a blow is coming. */
  guards: number
  from: [x: number, z: number]
}
export const FOES: FoeKind[] = [
  {
    who: 'guard',
    weapon: 'foe-longsword',
    hp: 170,
    show: 152,
    poise: 55,
    weight: 1,
    opens: ['fall', 'fall', 'cleave', 'pierce'],
    guards: 0.3,
    from: [0.2, -1.2],
  },
  {
    who: 'hunter',
    weapon: 'foe-spear',
    hp: 140,
    show: 60,
    poise: 45,
    weight: 0.9,
    opens: ['probe', 'probe', 'broadside'],
    guards: 0,
    from: [-3.9, -3.3],
  },
  {
    who: 'smith',
    weapon: 'foe-hammer',
    hp: 240,
    show: 200,
    poise: 70,
    weight: 1.35,
    opens: ['swat', 'anvil', 'battering'],
    guards: 0,
    from: [3.7, -3.6],
  },
]
const HERO_AT: [number, number] = [0.4, 5.2]

export interface Foe {
  entity: Entity
  kind: FoeKind
  /** Seconds before it asks for a turn. */
  wait: number
  /** Told by the script: walk up and do this. */
  order: { move: string; within?: number } | null
  /** Holding its guard for this much longer. */
  guard: number
  seen: string
  circling: number
}

type Step = Generator<undefined, void, undefined>
type Beat = (d: Director) => Step

const v = new THREE.Vector3()

export class Bout {
  readonly game: Game
  readonly combat: Combat
  hero: Entity = -1
  readonly foes: Foe[] = []
  /** Runs while the script performs, and is null while someone plays. */
  director: Director | null = null
  /** The script performs again when it ends. */
  loop = true
  private readonly rng = new Rng(7)
  /** Seconds since the fight was decided. */
  private over = 0
  onSpawn: ((e: Entity, foe: FoeKind | null) => void) | null = null

  constructor(game: Game) {
    this.game = game
    this.combat = game.service('combat') as Combat
    game.system('fixed', Order.fixed.intent - 60, 'bout', (dt) => this.step(dt))
  }

  /** Clear the ring and begin again. */
  reset(mode: 'show' | 'play') {
    const { world } = this.game
    this.director?.end()
    this.director = null
    for (const f of this.foes) if (world.exists(f.entity)) world.destroy(f.entity)
    this.foes.length = 0
    if (world.exists(this.hero)) world.destroy(this.hero)
    const hp = mode === 'show' ? 100 : 160
    this.hero = world.spawn(
      at(HERO_AT[0], 0, HERO_AT[1], 0),
      Motor({ yaw: 0, profile: 'hero' }),
      Combatant({ team: 'heroes', hp, maxHp: hp, poise: 45, maxPoise: 45 }),
      Fighter({ weapons: [...WEAPONS] }),
      Player(),
    )
    this.onSpawn?.(this.hero, null)
    for (const k of FOES) this.enter(k, mode === 'show' ? k.show : k.hp)
    this.over = 0
    if (mode === 'show') this.director = new Director(this, show)
  }

  private enter(kind: FoeKind, hp: number) {
    const [x, z] = kind.from
    const yaw = yawOf(HERO_AT[0] - x, HERO_AT[1] - z)
    const { poise, weight } = kind
    const entity = this.game.world.spawn(
      at(x, 0, z, yaw),
      Motor({ yaw, profile: 'hero' }),
      Combatant({ team: 'foes', hp, maxHp: hp, poise, maxPoise: poise, weight }),
      Fighter({ weapons: [kind.weapon] }),
    )
    this.foes.push({ entity, kind, wait: this.rng.range(0.8, 2), order: null, guard: 0, seen: '', circling: this.rng.sign() })
    this.onSpawn?.(entity, kind)
  }

  part(e: Entity) {
    const { world } = this.game
    return {
      at: world.need(e, Transform).position,
      motor: world.need(e, Motor),
      body: world.need(e, Combatant),
      fighter: world.need(e, Fighter),
      reaction: world.need(e, Reaction),
    }
  }
  alive(e: Entity) {
    return this.game.world.exists(e) && !this.game.world.need(e, Combatant).dead
  }
  /** Meters between two bodies. */
  gap(a: Entity, b: Entity) {
    const [p, q] = [this.part(a), this.part(b)]
    return Math.max(0, Math.hypot(p.at.x - q.at.x, p.at.z - q.at.z) - p.body.radius - q.body.radius)
  }

  private step(dt: number) {
    if (this.hero < 0) return
    this.director?.step(dt)
    for (const f of this.foes) if (this.alive(f.entity)) this.think(f, dt)
    const done = !this.alive(this.hero) || this.foes.every((f) => !this.alive(f.entity))
    if (!done || this.director) return
    this.over += dt
    if (this.over > 4) this.reset('play')
  }

  private think(f: Foe, dt: number) {
    const { combat } = this
    const e = f.entity
    const { motor, fighter, at: here } = this.part(e)
    if (!this.alive(this.hero)) {
      motor.intent.move.set(0, 0, 0)
      return
    }
    const hero = this.part(this.hero)
    const away = this.gap(e, this.hero)
    motor.intent.face = yawOf(hero.at.x - here.x, hero.at.z - here.z)
    motor.intent.move.set(0, 0, 0)
    f.guard = Math.max(0, f.guard - dt)
    if (!fighter.attack) combat.guard(e, f.guard > 0)
    if (fighter.attack || !combat.canAct(e)) return
    const toward = v.set(hero.at.x - here.x, 0, hero.at.z - here.z).normalize()

    if (this.director) {
      if (!f.order) return
      const reach = f.order.within ?? rangeOf(combat.movesOf(e).moves[f.order.move]).max * 0.72
      if (away > reach) motor.intent.move.copy(toward).multiplyScalar(0.75)
      else if (combat.attack(e, f.order.move, this.hero)) f.order = null
      return
    }

    // Left to itself: watch, circle, wait for a turn, then commit.
    const threat = combat.threats(e)[0] as Threat | undefined
    const id = threat ? `${threat.attacker}:${threat.move}:${this.part(threat.attacker).fighter.attack?.step}` : ''
    if (id && id !== f.seen && this.rng.chance(f.kind.guards)) f.guard = this.rng.range(0.4, 0.8)
    f.seen = id
    if (f.guard > 0) return
    f.wait -= dt
    const ready = f.wait <= 0 && combat.requestAttack(e, this.hero)
    if (ready) {
      const usable = f.kind.opens.filter((m) => rangeOf(combat.movesOf(e).moves[m]).max * 0.8 >= away)
      if (usable.length && combat.attack(e, this.rng.pick(usable), this.hero)) f.wait = this.rng.range(1, 2.4)
      else motor.intent.move.copy(toward).multiplyScalar(0.85)
      return
    }
    const spot = combat.crowd.place(e, this.hero, 3.3, new THREE.Vector3())
    const move = motor.intent.move.set(spot.x - here.x, 0, spot.z - here.z)
    if (move.length() < 0.5) move.set(toward.z * f.circling, 0, -toward.x * f.circling).multiplyScalar(0.28)
    else move.clampLength(0, 0.55)
    // Give ground to someone pressing in.
    if (away < 1.4) move.addScaledVector(toward, -0.5)
  }
}

/** Presses the hero's buttons, one beat at a time. */
export class Director {
  readonly bout: Bout
  /** Seconds of game time since the script began. */
  time = 0
  /** What the camera should watch besides the hero. */
  focus: Entity | null = null
  /** Name of the current beat, for captions. */
  caption = ''
  done = false
  private readonly script: Step
  private readonly taps = new Map<string, number>()
  private readonly held = new Set<string>()
  private readonly way = new THREE.Vector3()
  private toward: Entity | null = null
  private strength = 0

  constructor(bout: Bout, beats: Beat) {
    this.bout = bout
    this.script = beats(this)
  }

  get hero() {
    return this.bout.part(this.bout.hero)
  }
  get attack(): FighterData['attack'] {
    return this.hero.fighter.attack
  }
  foe(i: number): Foe {
    return this.bout.foes[i]
  }

  step(dt: number) {
    const { input } = this.bout.game
    this.time += dt
    if (!this.done && this.script.next().done) this.done = true
    for (const [action, left] of this.taps) {
      if (left <= 0) {
        input.release(action)
        this.taps.delete(action)
      } else this.taps.set(action, left - 1)
    }
    const { at: here, motor } = this.hero
    if (this.toward !== null && this.bout.game.world.exists(this.toward)) {
      const there = this.bout.part(this.toward).at
      this.way
        .set(there.x - here.x, 0, there.z - here.z)
        .normalize()
        .multiplyScalar(this.strength)
    }
    // The stick is read relative to the camera.
    const yaw = this.bout.game.maybe('camera')?.yaw ?? 0
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)]
    input.setMove(this.way.x * cos - this.way.z * sin, -this.way.x * sin - this.way.z * cos)
    if (this.focus !== null && !this.attack && motor.mode === 'ground' && this.strength === 0) {
      const f = this.bout.game.world.exists(this.focus) ? this.bout.part(this.focus).at : null
      if (f) motor.intent.face = yawOf(f.x - here.x, f.z - here.z)
    }
    if (this.done && this.bout.loop) this.bout.reset('show')
  }
  end() {
    const { input } = this.bout.game
    for (const a of [...this.taps.keys(), ...this.held]) input.release(a)
    input.setMove(null)
    this.done = true
  }

  // --- what a script can do ---

  tap(action: string) {
    this.bout.game.input.release(action)
    this.bout.game.input.press(action)
    this.taps.set(action, 3)
  }
  hold(action: string) {
    this.held.add(action)
    this.bout.game.input.press(action)
  }
  drop(action: string) {
    this.held.delete(action)
    this.bout.game.input.release(action)
  }
  /** Push the stick toward someone, away from them, or not at all. */
  push(e: Entity | null, strength = 1) {
    this.toward = e
    this.strength = e === null ? 0 : strength
    if (e === null) this.way.set(0, 0, 0)
  }
  /** Push the stick in a fixed direction. */
  steer(x: number, z: number) {
    this.toward = null
    this.strength = Math.hypot(x, z)
    this.way.set(x, 0, z)
  }
  *wait(seconds: number): Step {
    const end = this.time + seconds - 1e-6
    while (this.time < end) yield
  }
  /** Wait for something, but never forever. */
  *until(ok: () => boolean, limit = 2.5): Step {
    const end = this.time + limit
    while (!ok() && this.time < end) yield
  }
  /** Tap a button and wait for the attack it starts. */
  *strike(action: string): Step {
    const before = this.attack
    this.tap(action)
    yield
    yield* this.until(() => this.attack !== null && this.attack !== before, 0.8)
  }
  /** Wait until the current attack can lead into another. */
  *link(early = 5): Step {
    yield* this.until(() => !this.attack || this.attack.frame >= this.attack.move.link - early)
  }
  *finish(): Step {
    yield* this.until(() => this.attack === null)
  }
  /** Light attacks in a row. */
  *chain(...actions: string[]): Step {
    for (const a of actions) {
      yield* this.link()
      yield* this.strike(a)
    }
  }
  /** Wait for a blow that is about to land. */
  *incoming(within: number): Step {
    const { combat, hero } = this.bout
    yield* this.until(() => combat.threats(hero).some((t) => t.seconds <= within && t.seconds > 0), 4)
  }
}

/**
 * The performance: a dash in and a full chain, a parry and its answer, a
 * perfect dodge and counter, a launcher into an air combo, and a last blow.
 * Every beat waits for what really happens, so it survives changes to the rules.
 */
function* show(d: Director): Step {
  const { bout } = d
  const [sword, spear, hammer] = [d.foe(0), d.foe(1), d.foe(2)]
  const close = (f: Foe, gap: number) => d.until(() => bout.gap(bout.hero, f.entity) < gap)
  d.focus = sword.entity
  yield* d.wait(0.5)

  d.caption = 'Dash slash into the light chain'
  d.push(sword.entity)
  yield* d.wait(0.1)
  d.tap('dodge')
  yield* d.until(() => d.hero.motor.mode === 'dash', 0.5)
  yield* d.wait(0.05)
  yield* d.strike('attack')
  yield* d.chain('attack', 'attack', 'attack')
  yield* d.link(0)
  d.push(null)

  d.caption = 'Parry and riposte'
  d.focus = spear.entity
  spear.order = { move: 'probe' }
  yield* d.incoming(0.06)
  d.hold('guard')
  yield* d.wait(0.24)
  d.drop('guard')
  d.push(spear.entity, 0.6)
  yield* d.wait(0.06)
  yield* d.strike('attack')
  d.push(null)
  yield* d.finish()

  d.caption = 'Perfect dodge and counter'
  d.focus = hammer.entity
  hammer.order = { move: 'anvil', within: 1.0 }
  yield* d.incoming(0.08)
  const away = d.hero.at.clone().sub(bout.part(hammer.entity).at).setY(0).normalize()
  d.steer(away.z * 0.75 + away.x * 0.6, -away.x * 0.75 + away.z * 0.6)
  d.tap('dodge')
  yield* d.wait(0.26)
  d.push(hammer.entity)
  yield* d.strike('attack')
  yield* d.chain('attack', 'heavy')
  yield* d.finish()
  d.push(null)

  d.caption = 'Launcher and air combo'
  d.focus = sword.entity
  d.push(sword.entity)
  yield* close(sword, 1.2)
  d.push(sword.entity, -1)
  yield* d.strike('heavy')
  yield* d.until(() => d.attack?.connected === 'hit', 0.6)
  // Up after them.
  d.push(sword.entity)
  d.tap('jump')
  yield* d.until(() => !d.hero.motor.grounded, 0.5)
  yield* d.wait(0.1)
  yield* d.strike('attack')
  yield* d.chain('attack', 'attack')
  yield* d.finish()
  d.push(null)

  d.caption = 'Full charge, stagger, finisher'
  d.focus = hammer.entity
  yield* d.until(() => d.hero.motor.grounded && bout.part(hammer.entity).reaction.kind === 'none')
  if (bout.gap(bout.hero, hammer.entity) < 4) {
    // Make room.
    d.push(hammer.entity, -1)
    yield
    yield
    d.tap('dodge')
    yield* d.wait(0.2)
    d.push(null)
    yield* d.wait(0.3)
  }
  // Wind up while they walk in, and let go before their hammer comes down.
  d.push(hammer.entity, 0.6)
  yield
  yield
  d.hold('heavy')
  yield* d.wait(0.3)
  hammer.order = { move: 'anvil', within: 1.1 }
  yield* d.until(() => (d.attack?.level ?? -1) >= 1, 1.6)
  yield* d.until(() => bout.gap(bout.hero, hammer.entity) < 1.5, 0.6)
  d.drop('heavy')
  yield* d.finish()
  d.push(hammer.entity)
  yield* d.wait(0.12)
  yield* d.strike('heavy')
  yield* d.finish()
  d.push(null)
  yield* d.wait(1.8)
}
