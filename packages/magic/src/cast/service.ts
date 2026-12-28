import { Combatant, Fighter, type HitEvent, hitSpec, type PendingHit, Projectile } from '@gf/combat'
import {
  clamp,
  type Element,
  type Entity,
  type Game,
  hashInt,
  type Impact,
  SequenceRunner,
  Transform,
  teleport,
  tune,
  yawOf,
} from '@gf/core'
import { Motor } from '@gf/movement'
import { Layer } from '@gf/physics'
import { VfxService } from '@gf/vfx'
import { effectLibrary } from '@gf/vfx/library/index'
import { type Object3D, Vector3 } from 'three'
import { GroundContact } from '../elements/contact.ts'
import { ElementGrid } from '../elements/grid.ts'
import { GroundMemory } from '../elements/memory.ts'
import { type CellChannel, defineReaction } from '../elements/table.ts'
import { RootBridge } from '../stage/bridge.ts'
import type { Grown } from '../stage/roots.ts'
import { schoolOf } from '../stage/schools.ts'
import { Stage } from '../stage/stage.ts'
import { GreatTree } from '../stage/tree.ts'
import { type Aim, Caster, type CasterData, type MagicService } from '../types.ts'
import { Cast } from './cast.ts'
import type { Construct } from './construct.ts'
import type { ImbueOptions, MendOptions } from './deliver.ts'
import { Field } from './field.ts'
import { Forces } from './forces.ts'
import { cutTrees, type Grove, TreeFire, toppleTrees } from './grove.ts'
import type { Landing } from './payload.ts'
import { SlowTime } from './slow.ts'
import type { SpellDef } from './spell.ts'
import { combineUpgrades, plainMods, type SpellMods } from './upgrades.ts'
import { Ward } from './ward.ts'
import { type BodyShape, Surroundings } from './world.ts'

/** Seconds a swing pressed during a casting stays worth granting. */
const SWING_FRESH = 0.35

export const feel = tune('magic.cast', {
  /** Seconds a held spell stays at full strength before it goes off by itself. */
  overhold: 6,
  /** Share of the cooldown paid when a casting is broken, and the most that can be, in seconds. */
  brokenShare: 0.25,
  brokenMost: 2,
  /** Seconds between echoes. */
  echoGap: 0.7,
  echoPower: 0.5,
  /** Degrees between split copies. */
  splitAngle: 14,
  /** Share of the recovery after which the next spell may begin. */
  chainAt: 0.45,
  /** Most root bridges standing at once, and most great trees. */
  bridges: 3,
  trees: 2,
  /** Casting out of a swing that just landed gathers this many times faster. */
  weave: 1.7,
})

const to = new Vector3()

/** A pool that spells can spend from besides mana: souls, ammo, favor. */
export interface Resource {
  has(e: Entity, amount: number): boolean
  spend(e: Entity, amount: number): void
}

interface Imbue extends Pick<ImbueOptions, 'payload'> {
  cast: Cast
  hits: number
  left: number
}

/**
 * Casts spells, runs everything they leave behind, and keeps the elements
 * burning, freezing, and growing. Reach it with `game.service('magic')`.
 */
export class Magic extends Surroundings implements MagicService {
  readonly elements: ElementGrid
  readonly memory: GroundMemory
  readonly contact: GroundContact
  /** Every spell that can be cast, by id. */
  readonly book = new Map<string, SpellDef>()
  readonly constructs: Construct[] = []
  readonly casts = new Map<Entity, Cast>()
  /** Sequences in step with the rules, not the display. */
  readonly timeline = new SequenceRunner()
  readonly vfx: VfxService
  readonly stage: Stage
  readonly forces: Forces
  readonly slow: SlowTime
  readonly resources = new Map<string, Resource>()
  /** Weapons carrying a spell, by who holds them. */
  readonly imbued = new Map<Entity, Imbue>()
  private ownTrees: Grove | null | undefined
  private readonly treeFire = new TreeFire(this)
  private readonly prepared = new Set<SpellDef>()
  /** What spells grew that still stands, oldest first: root bridges and great trees. Fire and blades take them. */
  readonly grown: Grown[] = []
  /**
   * Trees that spells can cut, burn, and bring back: the game's plants, or
   * whatever a game puts here. Null leaves trees alone.
   */
  get trees(): Grove | null {
    return this.ownTrees === undefined ? ((this.game.maybe('plants') as Grove | undefined) ?? null) : this.ownTrees
  }
  set trees(grove: Grove | null) {
    this.ownTrees = grove
  }
  /** Where a caster's hand is, for characters with a skeleton. Return null to estimate it. */
  handOf: (e: Entity, out: Vector3) => Vector3 | null = () => null
  /** The visible model of someone, for afterimages. Return null if there isn't one. */
  modelOf: (e: Entity) => Object3D | null = () => null
  private readonly aims = new Map<Entity, Aim>()
  private readonly bound = new Map<Entity, { left: number; by: Entity }>()
  private readonly broken = new Map<Entity, number>()
  private casting = 0
  private readonly ownVfx: boolean

  constructor(game: Game, o: { grid?: ElementGrid } = {}) {
    super(game)
    this.elements = o.grid ?? new ElementGrid(game.maybe('render')?.ground)
    this.memory = new GroundMemory(this.elements, () => game.time.elapsed)
    this.contact = new GroundContact(game, this.elements)
    const vfx = game.maybe('vfx')
    this.ownVfx = !vfx
    this.vfx = vfx ?? new VfxService(game)
    if (!vfx) {
      // Spells can play named effects, so without the module they still need the names.
      this.vfx.define(...effectLibrary)
      if (game.maybe('render')) console.warn('Spells will be invisible: install vfxModule() before magicModule().')
    }
    this.stage = new Stage(this)
    this.forces = new Forces(this)
    this.slow = new SlowTime(this)
  }

  get combat() {
    return this.game.maybe('combat')
  }
  /** Breakable buildings and force fields, when that module is installed. */
  get destruction() {
    return this.game.maybe('destruction')
  }

  // --- the book ---

  define(...spells: SpellDef[]) {
    for (const s of spells) {
      schoolOf(s.school)
      this.book.set(s.id, s)
    }
  }
  /**
   * Build what the book's spells need, so none of them stutters the first time
   * it's cast. `magicModule` does this while the game loads. After adding spells
   * later with `define`, call it again behind a loading screen.
   */
  async prepare() {
    if (!this.game.maybe('render')) return
    for (const s of this.book.values()) {
      if (this.prepared.has(s)) continue
      this.prepared.add(s)
      await s.prepare?.(this)
    }
  }
  spell(id: string): SpellDef {
    const s = this.book.get(id)
    if (!s)
      throw new Error(
        `No spell named "${id}". Add it with magicModule({ spells: [...] }) or magic.define(...). Known: ${[...this.book.keys()].join(', ')}`,
      )
    return s
  }
  /** Let spells spend something besides mana. Spells refer to it by name in `cost.other`. */
  resource(name: string, r: Resource) {
    this.resources.set(name, r)
  }
  /** Add chemistry. Same as `defineReaction`. */
  react = defineReaction

  casterOf(e: Entity): CasterData | undefined {
    return this.game.world.exists(e) ? this.game.world.get(e, Caster) : undefined
  }
  /** What upgrades do to a spell for this caster. */
  modsOf(e: Entity, spell: SpellDef): SpellMods {
    const owned = this.casterOf(e)?.upgrades
    if (!owned?.size) return plainMods()
    return combineUpgrades([...(owned.get('*') ?? []), ...(owned.get(spell.id) ?? [])], spell)
  }
  paletteFor(_spell: SpellDef, element: Element): string {
    return element
  }

  // --- MagicService ---

  cast(e: Entity, id: string, aim: Aim = {}): boolean {
    const spell = this.spell(id)
    if (!this.canCast(e, id)) return false
    const caster = this.casterOf(e) as CasterData
    const woven = this.game.world.get(e, Fighter)?.attack?.connected === 'hit'
    this.combat?.cancel?.(e, 'cast')
    const last = this.casts.get(e)
    if (last) this.end(last, false)
    const c = new Cast(this, e, spell, this.modsOf(e, spell), { ...aim }, hashInt(++this.casting, e, 17))
    if (woven) {
      c.woven = true
      c.mods.haste *= feel.weave
    }
    this.aims.set(e, c.aim)
    caster.casting = { spell: id, phase: 'gather', time: 0, aim: c.aim }
    this.casts.set(e, c)
    c._measure()
    c._resolve()
    c.start.copy(spell.aim.at === 'line' ? c.point : c.feet())
    this.enter(c, 'gather')
    this.stage.begin(c)
    spell.on?.gather?.(c)
    if (spell.timing.gather === 0) this.advance(c, 0)
    return true
  }

  release(e: Entity) {
    const c = this.casts.get(e)
    if (c) c.letGo = true
  }

  interrupt(e: Entity) {
    const c = this.casts.get(e)
    if (!c) return
    if (c.phase === 'recover') return
    if (!c.released) {
      const cd = (c.spell.cost.cooldown ?? 0) * feel.brokenShare
      if (cd > 0) this.addCooldown(e, c.spell, Math.min(feel.brokenMost, cd))
      this.broken.set(e, 0.35)
      this.stage.broken(c)
    }
    this.end(c, true)
  }

  canCast(e: Entity, id: string): boolean {
    return this.why(e, id) === null
  }
  /** Why a spell can't be cast right now, for the UI to show. Null means it can. */
  why(e: Entity, id: string): 'unknown' | 'dead' | 'busy' | 'casting' | 'cooldown' | 'mana' | 'health' | 'airborne' | string | null {
    const spell = this.spell(id)
    const caster = this.casterOf(e)
    if (!caster?.spells.includes(id)) return 'unknown'
    if (!this.alive(e)) return 'dead'
    const now = this.casts.get(e)
    if (now && !this.chains(now)) return 'casting'
    if (this.broken.has(e) || this.bound.has(e) || this.forces.holding(e)) return 'busy'
    if (this.combat && this.game.world.get(e, Combatant) && !this.combat.canAct(e) && !this.canBreakOff(e)) return 'busy'
    const mods = this.modsOf(e, spell)
    if (this.chargesLeft(e, spell, mods) < 1) return 'cooldown'
    if (caster.mana < (spell.cost.mana ?? 0) * mods.cost) return 'mana'
    if (spell.cost.health && (this.game.world.get(e, Combatant)?.hp ?? Number.POSITIVE_INFINITY) <= spell.cost.health * mods.cost)
      return 'health'
    for (const [name, amount] of Object.entries(spell.cost.other ?? {}))
      if (!this.resources.get(name)?.has(e, amount * mods.cost)) return name
    if (spell.moving?.air === false) {
      const m = this.game.world.get(e, Motor)
      if (m && !m.grounded) return 'airborne'
    }
    return null
  }

  /** Far enough through the recovery that something else may begin. */
  private chains(c: Cast): boolean {
    return c.phase === 'recover' && c.time >= (c.spell.timing.recover ?? 0.25) * feel.chainAt
  }

  /** In the middle of an attack that a spell may cut short. This is what chains swords into spells. */
  private canBreakOff(e: Entity): boolean {
    const c = this.game.world.get(e, Combatant)
    const run = this.game.world.get(e, Fighter)?.attack
    if (!run || !c || c.dead || c.staggered > 0 || c.hitstun > 0) return false
    return run.move.cancels.some(
      (w) =>
        w.into.includes('cast') &&
        run.frame >= w.from &&
        (w.to === undefined || run.frame < w.to) &&
        (!w.on || (w.on === 'hit' ? run.connected === 'hit' : run.connected === 'none')),
    )
  }

  aim(e: Entity, aim: Aim) {
    const c = this.casts.get(e)
    const into = c?.aim ?? this.aims.get(e)
    if (!into) {
      this.aims.set(e, { ...aim })
      return
    }
    into.point = aim.point
    into.direction = aim.direction
    into.target = aim.target
  }

  /** Where a spell would land if it were cast now, for previews. The result is reused by the next call. */
  landing(e: Entity, spell: SpellDef): { point: Vector3; feet: Vector3; target: BodyShape | null } | null {
    const aim = this.aims.get(e)
    if (!aim || !this.alive(e)) return null
    if (this.probe?.spell !== spell || this.probe.caster !== e) this.probe = new Cast(this, e, spell, this.modsOf(e, spell), {}, 0)
    const p = this.probe
    Object.assign(p.aim, { point: aim.point, direction: aim.direction, target: aim.target })
    p._resolve()
    return { point: p.point, feet: p.feet(), target: p.target !== null ? this.bodyOf(p.target) : null }
  }
  private probe: Cast | null = null

  // --- cooldowns ---

  /** Casts of a spell ready right now. Fractions are progress toward the next one. */
  chargesLeft(e: Entity, spell: SpellDef, mods = this.modsOf(e, spell)): number {
    const most = spell.cost.charges ?? 1
    const each = (spell.cost.cooldown ?? 0) * mods.cooldown
    const left = this.casterOf(e)?.cooldowns.get(spell.id) ?? 0
    return each <= 0 ? most : Math.max(0, most - left / each)
  }
  private addCooldown(e: Entity, spell: SpellDef, seconds: number) {
    const map = this.casterOf(e)?.cooldowns
    if (map && seconds > 0) map.set(spell.id, (map.get(spell.id) ?? 0) + seconds)
  }

  // --- acting on the world, for payloads and spell functions ---

  place<T extends Construct>(c: T): T {
    this.constructs.push(c)
    c.cast.constructs.add(c)
    if (c instanceof Field && c.o.slow) this.slow.add(c)
    return c
  }

  paint(
    x: number,
    z: number,
    radius: number,
    add: Partial<Record<CellChannel, number>> & { push?: 'out' | [number, number] },
    by: Entity | null = null,
  ) {
    this.contact.claim(x, z, radius, by)
    if (this.elements.field.covers(x, z)) this.elements.add(x, z, radius, add)
    else this.memory.paint(x, z, radius, add)
    if ((add.heat ?? 0) <= 0.3) return
    const at = new Vector3(x, this.surfaceAt(x, z, 1e4), z)
    this.game.events.emit('magic:fire', { at, radius, strength: add.heat as number })
    for (const g of this.grown) if (g.near(at) < radius + 1.4) g.burn()
  }
  gust(at: Vector3, radius: number, direction: Vector3, strength: number, by: Entity | null = null) {
    this.contact.claim(at.x, at.z, radius, by)
    this.elements.gust(at.x, at.z, radius, direction.x, direction.z, strength)
  }
  shock(at: Vector3, strength: number, reach: number, by: Entity | null = null): number {
    this.contact.claim(at.x, at.z, reach, by)
    return this.elements.shock(at.x, at.z, clamp(strength, 0, 1), reach)
  }
  impact(i: Impact) {
    this.game.events.emit('world:impact', i)
    this.game.maybe('physics')?.explode(i.at, i.radius * 1.3, i.power * 0.55)
  }
  /**
   * Slice through everything standing along a flat disc: buildings, trees,
   * ropes, whatever listens for `world:cut`. Returns how many parts were cut.
   */
  slice(at: Vector3, normal: Vector3, extent: number, by: Entity, slide = 2): number {
    let n = 0
    if (this.destruction) n = this.destruction.cut(at, normal, extent, { slide, source: by })
    else this.game.events.emit('world:cut', { at: at.clone(), normal: normal.clone(), extent, source: by })
    const b = this.bodyOf(by)
    const from = b ? new Vector3(b.x, b.y, b.z) : at
    for (const g of this.grown) if (g.cut?.(at, normal, extent, from)) n++
    return n + cutTrees(this, at, normal, extent, from)
  }
  /** Tear down trees around a point. About 12 fells a sapling, and 60 an old oak. */
  topple(at: Vector3, radius: number, force: number, toward: { x: number; z: number } | null = null, most = 4): number {
    return toppleTrees(this, at, radius, force, toward, most)
  }
  /** Life surges: whatever was cut down here comes back, and anything listening for `magic:grow` adds more. */
  grow(at: Vector3, radius: number, strength: number, by: Entity) {
    this.trees?.regrow(at.x, at.z, radius)
    this.game.events.emit('magic:grow', { by, at: at.clone(), radius, strength })
  }
  /** Grow a walkway of roots from one place to another. The oldest falls when there are too many. */
  bridge(cast: Cast, from: Vector3, to: Vector3): RootBridge {
    const b = new RootBridge(this, cast.caster, from, to, cast.rng.int(1, 1e6), cast.mods.size)
    this.grown.push(b)
    this.thin((g) => g instanceof RootBridge, feel.bridges)
    return b
  }
  /**
   * Raise a tree the size of a cathedral. It takes `takes` seconds, blocks the
   * way like a tower, and stands until fire or a blade takes it. Trees smaller
   * than half size don't count toward the limit.
   */
  tree(by: Entity, at: Vector3, o: { seed?: number; scale?: number; takes?: number } = {}): GreatTree {
    const t = new GreatTree(this, by, at, o.seed ?? 1, o.scale, o.takes)
    this.grown.push(t)
    this.thin((g) => g instanceof GreatTree && g.scale >= 0.5, feel.trees)
    this.thin((g) => g instanceof GreatTree && g.scale < 0.5, feel.trees * 9)
    return t
  }
  /** Let the oldest go when there are too many of a kind. */
  private thin(kind: (g: Grown) => boolean, most: number) {
    const all = this.grown.filter((g) => !g.done && kind(g))
    for (const g of all.slice(0, Math.max(0, all.length - most))) g.remove()
  }
  crater(at: Vector3, radius: number, depth: number) {
    const land = this.game.maybe('land') as { deform?(x: number, z: number, r: number, d: number, o?: object): void } | undefined
    if (!land?.deform) return
    land.deform(at.x, at.z, radius, depth, { rim: 0.35 })
    this.elements.relearn(at.x, at.z, radius * 1.4)
  }
  healAround(source: Entity, at: Vector3, radius: number, amount: number) {
    const combat = this.combat
    if (!combat) return
    for (const b of this.bodies) {
      if (Math.hypot(b.x - at.x, b.z - at.z) > radius + b.radius || this.hostile(source, b.entity)) continue
      combat.heal(b.entity, amount, source)
    }
  }

  /** Leave a patch of a spell's element behind. */
  linger(cast: Cast, l: Landing, radius: number) {
    const f = this.place(
      new Field(cast.copy({ power: 0.25, scale: 1 / Math.max(0.01, cast.scale) }), {
        radius,
        height: 2.5,
        seconds: cast.mods.linger,
        every: 0.8,
        at: () => l.at,
        payload: {
          hit: { damage: 6, poise: 0, knockback: 0, hitStop: 0, shake: 0, blockable: false, parryable: false, tags: ['linger'] },
          mark: 0.45,
        },
      }),
    )
    this.stage.linger(f)
  }

  /** Hold someone where they stand. */
  bind(e: Entity, seconds: number, by: Entity) {
    const poise = this.game.world.get(e, Combatant)?.maxPoise ?? 40
    // Something ten times harder to stagger tears free ten times sooner.
    const left = seconds * clamp(60 / Math.max(1, poise), 0.15, 1)
    this.bound.set(e, { left: Math.max(left, this.bound.get(e)?.left ?? 0), by })
    this.interrupt(e)
  }
  /** Seconds someone stays held, or 0. */
  boundFor(e: Entity) {
    return this.bound.get(e)?.left ?? 0
  }

  /** Move someone in an instant, stopping short of walls. Returns where they end up. */
  blink(e: Entity, direction: Vector3, distance: number, safe: number): Vector3 {
    const t = this.game.world.get(e, Transform)
    const m = this.game.world.get(e, Motor)
    if (!t) return new Vector3()
    const d = direction.clone()
    if (m?.grounded) d.y = Math.max(0, d.y)
    if (d.lengthSq() < 1e-6) d.set(0, 0, -1)
    d.normalize()
    const physics = this.game.maybe('physics')
    const r = m?.radius ?? 0.35
    const half = Math.max(0.05, (m?.height ?? 1.75) / 2 - r)
    const mid = new Vector3().copy(t.position)
    mid.y += half + r + 0.12
    let far = distance
    if (physics) {
      const h = physics.capsuleCast(mid, half, r * 0.9, d, distance, { layers: Layer.terrain | Layer.static })
      if (h) far = Math.max(0, h.distance - 0.1)
    }
    const to = t.position.clone().addScaledVector(d, far)
    const ground = this.surfaceAt(to.x, to.z, to.y + 0.5)
    if (to.y < ground || (m?.grounded && to.y - ground < 1.2)) to.y = ground + 0.02
    teleport(t, to.x, to.y, to.z)
    if (m) {
      const speed = Math.max(9, Math.hypot(m.velocity.x, m.velocity.z))
      m.velocity.x = d.x * speed
      m.velocity.z = d.z * speed
      if (!m.grounded) m.velocity.y = Math.max(m.velocity.y, d.y * speed)
      m.drive = null
      m.invulnerable = Math.max(m.invulnerable, safe)
    }
    return to
  }

  /** Put a spell into someone's weapon. */
  imbue(cast: Cast, o: ImbueOptions) {
    this.imbued.set(cast.caster, { cast: cast.copy(), hits: o.hits, left: o.seconds * cast.mods.seconds, payload: o.payload })
    this.game.events.emit('magic:imbue', { entity: cast.caster, element: cast.element, seconds: o.seconds * cast.mods.seconds })
  }

  /** Put things back the way they were: ground, buildings, and people. */
  mend(cast: Cast, at: Vector3, o: MendOptions) {
    const radius = o.radius * cast.scale
    for (const s of this.destruction?.structures ?? []) {
      const p = s.position
      if (Math.hypot(p.x - at.x, p.z - at.z) < radius + 4) this.destruction?.repair(s, { seconds: o.seconds * 0.85 })
    }
    cast.during(o.seconds, (t, dt) => {
      const r = radius * Math.min(1, t * 1.6)
      const k = (dt / o.seconds) * 3
      this.elements.add(at.x, at.z, r, { char: -k, heat: -k * 2, press: -k, growth: k * 0.12 }, 0.7)
    })
    cast.after(o.seconds * 0.5, () => this.trees?.regrow(at.x, at.z, radius))
    if (o.heal) {
      const steps = 6
      for (let i = 0; i < steps; i++)
        cast.after((o.seconds * i) / steps, () => this.healAround(cast.caster, at, radius, ((o.heal as number) * cast.power) / steps))
    }
    this.game.events.emit('magic:mend', { entity: cast.caster, at: at.clone(), radius, seconds: o.seconds })
  }

  /** The ward that something `radius` wide would meet first on its way from `a` to `b`. The caster's own side passes freely. */
  wardAcross(a: Vector3, b: Vector3, owner: Entity, radius = 0): { ward: Ward; t: number; at: Vector3; normal: Vector3 } | null {
    let best: { ward: Ward; t: number; at: Vector3; normal: Vector3 } | null = null
    for (const c of this.constructs) {
      if (!(c instanceof Ward) || c.done || c.owner === owner || !this.hostile(c.owner, owner)) continue
      const h = c.crossing(a, b, radius)
      if (h && (!best || h.t < best.t)) best = { ward: c, ...h }
    }
    return best
  }

  /** How fast time runs at a place, for something belonging to `owner`. */
  timeAt(p: Vector3, owner: Entity): number {
    return this.slow.at(p, owner)
  }
  carry(e: Entity, v: Vector3) {
    this.forces.carry(e, v)
  }

  /** Where a caster is pointing now, even after the casting ended. For storms and anything else that's steered. */
  aimOf(cast: Cast): Vector3 {
    if (!cast.done && this.casts.get(cast.caster) === cast) return cast.point
    const a = this.aims.get(cast.caster)
    if (a && a !== cast.aim) Object.assign(cast.aim, { point: a.point, direction: a.direction, target: a.target })
    if (this.alive(cast.caster)) cast._resolve()
    return cast.point
  }

  // --- the clock ---

  /** @internal Abilities: castings advance, and spells shape how people move. */
  _abilities(dt: number) {
    this._census()
    this.game.world.each([Caster], (e, c) => {
      if (!this.casts.has(e)) c.mana = Math.min(c.maxMana, c.mana + c.regen * dt)
      else c.mana = Math.min(c.maxMana, c.mana + c.regen * dt * 0.35)
      for (const [id, left] of c.cooldowns) {
        if (left - dt <= 0) c.cooldowns.delete(id)
        else c.cooldowns.set(id, left - dt)
      }
    })
    for (const [e, left] of this.broken) {
      if (left - dt <= 0) this.broken.delete(e)
      else this.broken.set(e, left - dt)
    }
    for (const c of [...this.casts.values()]) this.advance(c, dt)
    this.timeline.update(dt)
    for (const [e, b] of this.bound) {
      b.left -= dt
      const m = this.game.world.exists(e) ? this.game.world.get(e, Motor) : undefined
      if (b.left <= 0 || !m || !this.alive(e)) {
        this.bound.delete(e)
        continue
      }
      m.intent.move.set(0, 0, 0)
      m.intent.requests.jump = m.intent.requests.dodge = m.intent.requests.grapple = 0
      m.velocity.x *= 0.6
      m.velocity.z *= 0.6
    }
    for (const [e, i] of this.imbued) {
      i.left -= dt
      if (i.left > 0 && i.hits > 0 && this.alive(e)) continue
      this.imbued.delete(e)
      this.game.events.emit('magic:imbue', { entity: e, element: i.cast.element, seconds: 0 })
    }
    this.contact.before()
    this.slow.before()
  }

  /**
   * @internal Hands that are casting can't swing. A swing asked for meanwhile
   * waits, and comes out when another spell could. This chains spells into swords.
   */
  _swings(dt: number) {
    for (const c of [...this.casts.values()]) {
      const f = this.game.world.get(c.caster, Fighter)
      if (!f) continue
      if (f.queued) c.swing = { input: f.queued.input, left: SWING_FRESH }
      else if (c.swing && !f.holding[c.swing.input]) c.swing.left -= dt
      f.queued = null
      if (!c.swing || c.swing.left <= 0 || !this.chains(c)) continue
      f.queued = c.swing
      this.end(c, false)
    }
  }

  /** @internal After everyone moved. */
  _moved() {
    this.slow.after()
    this.contact.after()
    this.slow.beforePhysics()
  }

  /** @internal Everything in flight moves and hits. */
  _contact(dt: number) {
    this.slow.afterPhysics()
    this._census()
    // A step may add more, which start moving next time.
    const n = this.constructs.length
    for (let i = 0; i < n; i++) {
      const c = this.constructs[i]
      if (c.done) continue
      c.before.copy(c.position)
      c.step(dt)
    }
    let kept = 0
    for (const c of this.constructs) if (!c.done) this.constructs[kept++] = c
    this.constructs.length = kept
    this.forces.step(dt)
    for (let i = this.grown.length - 1; i >= 0; i--) {
      this.grown[i].step(dt)
      if (this.grown[i].done) this.grown.splice(i, 1)
    }
  }

  /** @internal The elements react, and people standing in them feel it. */
  _elements(dt: number) {
    const f = this.elements.field
    if (!this.game.maybe('render')) {
      // Nothing draws the ground here, so nothing else keeps it centered.
      const at = this.center()
      // Its update also packs every cell for the screen, and there is none. Only call it when the window has to move.
      const moved = at && !(Math.round(at.x / f.cell) * f.cell === f.center.x && Math.round(at.z / f.cell) * f.cell === f.center.y)
      if (moved) f._update(at.x, at.z, this.game.origin)
    }
    this.elements.update()
    this.memory.update()
    this.contact.update(dt)
    this.treeFire.update(dt)
  }

  /** What the simulation stays centered on when there's no renderer: whoever is casting, or anyone at all. */
  center(): Vector3 | null {
    const t = this.game.world.first(Caster, Transform) ?? this.game.world.first(Transform)
    return t === undefined || t === null ? null : ((this.game.world.get(t as Entity, Transform)?.position as Vector3) ?? null)
  }

  /** @internal */
  _view(dt: number) {
    const alpha = this.game.time.alpha
    for (const c of this.constructs) c.view(alpha)
    this.stage.update(dt)
    if (this.ownVfx) this.vfx._update(dt)
  }

  /** @internal A blow is about to land on someone who may be standing behind a ward. */
  _guard(h: PendingHit) {
    const { tags } = h.spec
    if (h.damage <= 0 || tags.includes('unstoppable') || tags.includes('cost') || tags.includes('ground')) return
    const b = this.bodyOf(h.target)
    if (!b) return
    const from = h.strike.attacker !== null && tags.includes('melee') ? this.bodyOf(h.strike.attacker) : null
    for (const c of this.constructs) {
      if (!(c instanceof Ward) || c.done || !c.shelters(b, h.strike.direction, from)) continue
      if (this.hostile(c.owner, h.target) || (h.strike.attacker !== null && !this.hostile(c.owner, h.strike.attacker))) continue
      const share = c.takeBlow(h.damage, h.strike.at)
      h.damage *= share
      h.poise *= share
      // Someone who swings at a ward raised just in time is thrown off balance.
      if (share === 0 && c.perfect && from && h.strike.attacker !== null) this.combat?.stagger?.(h.strike.attacker, 1.1, c.owner)
      return
    }
  }

  /** @internal Arrows and thrown things meet wards too. Runs just before they move. */
  _shots(dt: number) {
    if (!this.constructs.some((c) => c instanceof Ward)) return
    this.game.world.each([Projectile, Transform], (e, p, t) => {
      if (p.stuck || p.owner === null) return
      to.copy(t.position).addScaledVector(p.velocity, dt * 1.1)
      const w = this.wardAcross(t.position, to, p.owner)
      if (!w) return
      if (w.ward.perfect && p.def.reflect) {
        const from = this.bodyOf(p.owner)
        const speed = p.velocity.length() * 1.25
        if (from) {
          to.set(from.x, from.y + from.height * 0.6, from.z).sub(w.at)
          const flight = to.length() / speed
          to.y += 0.5 * p.def.gravity * flight * flight
          p.velocity.copy(to).setLength(speed)
        } else p.velocity.negate()
        p.target = p.owner
        p.owner = w.ward.owner
        p.struck = new Set([p.owner])
        p.age = 0
        p.spec = { ...p.spec, damage: p.spec.damage * 1.35 }
        t.position.copy(w.at).addScaledVector(w.normal, 0.05)
        w.ward.turn(w.at)
      } else {
        w.ward.takeBlow(p.spec.damage, w.at)
        this.game.world.destroy(e)
      }
    })
  }

  /** @internal */
  _hit(h: HitEvent) {
    const c = this.casts.get(h.target)
    if (c && !c.released && h.damage > 0 && (h.result === 'hit' || h.result === 'killed')) {
      const rule = c.spell.interrupt ?? 'stagger'
      if (h.result === 'killed' || (rule !== 'never' && (h.spec.tags.includes('interrupt') || (rule === 'hit' && h.spec.poise >= 8))))
        this.interrupt(h.target)
    }
    const i = h.attacker !== null ? this.imbued.get(h.attacker) : undefined
    if (i && i.hits > 0 && h.spec.tags.includes('melee') && (h.result === 'hit' || h.result === 'killed')) {
      i.hits--
      i.cast.land(i.payload, h.at, { target: h.result === 'killed' ? null : h.target, direction: h.direction })
    }
  }
  /** @internal */
  _staggered(e: Entity) {
    const c = this.casts.get(e)
    if (c && c.spell.interrupt !== 'never') this.interrupt(e)
  }
  /** @internal */
  _dodged(e: Entity) {
    const c = this.casts.get(e)
    if (!c || c.released || c.spell.moving?.dodgeCancels === false) return
    // Backing out on purpose costs nothing.
    this.end(c, true)
  }
  /** @internal */
  _gone(e: Entity) {
    const c = this.casts.get(e)
    if (c) this.end(c, true)
    this.aims.delete(e)
    this.bound.delete(e)
    this.imbued.delete(e)
    this.broken.delete(e)
    for (const x of this.constructs) if (x.owner === e && x instanceof Ward) x.finish()
  }

  /** Let go of everything at once, for scene changes and tests. */
  clear() {
    for (const c of [...this.casts.values()]) this.end(c, true)
    for (const c of this.constructs) c.finish(0)
    this.constructs.length = 0
    this.timeline.clear()
    for (const g of this.grown) g.remove()
    this.grown.length = 0
    this.bound.clear()
    this.imbued.clear()
    this.broken.clear()
    this.stage.clear()
    this.treeFire.clear()
  }

  // --- a casting's life ---

  private advance(c: Cast, dt: number) {
    const { spell } = c
    const state = this.casterOf(c.caster)
    if (!state || !this.alive(c.caster)) return this.end(c, true)
    c.age += dt
    c.time += c.phase === 'gather' ? dt * c.mods.haste : dt
    const { style, timing } = spell
    if (c.phase !== 'recover') this.pose(c)

    if (c.phase === 'gather') {
      c._resolve()
      const built = c.time - timing.gather
      let ready = built >= 0
      if (ready && style.kind === 'grow') {
        c.charge = clamp(built / style.seconds, 0, 1)
        ready = c.letGo || built > style.seconds + feel.overhold
      } else if (ready && 'stages' in style) {
        const was = c.stage
        let sum = 0
        let n = 0
        for (const s of style.stages) {
          sum += s
          if (built >= sum) n++
        }
        c.stage = n
        c.charge = clamp(built / sum, 0, 1)
        for (let k = was + 1; k <= n; k++) {
          this.stage.rung(c, k)
          spell.on?.stage?.(c, k)
        }
        const full = n === style.stages.length
        if (style.kind === 'ritual') {
          if (c.letGo && n === 0) return this.end(c, true)
          ready = full || c.letGo
        } else ready = c.letGo || built > sum + feel.overhold
      } else c.charge = 1
      c._measure()
      if (ready) {
        if (style.kind === 'instant' || style.kind === 'channel') c.charge = 1
        this.enter(c, 'hold')
        spell.on?.hold?.(c)
      }
    }
    if (c.phase === 'hold') {
      c._resolve()
      if (c.time >= (timing.hold ?? 0)) this.go(c, state)
      if (c.done) return
    }
    if (c.phase === 'channel' && style.kind === 'channel') {
      c._resolve()
      const need = (spell.cost.manaPerSecond ?? 0) * c.mods.cost * dt
      state.mana -= need
      if (c.letGo || c.time >= style.seconds * c.mods.seconds || state.mana <= 0) {
        state.mana = Math.max(0, state.mana)
        this.enter(c, 'recover')
      } else spell.on?.channel?.(c, dt)
    }
    spell.on?.tick?.(c, dt)
    if (c.phase === 'recover' && c.time >= (timing.recover ?? 0.25)) this.end(c, false)
  }

  /** The moment it goes off. */
  private go(c: Cast, state: CasterData) {
    const { spell, mods } = c
    const mana = (spell.cost.mana ?? 0) * mods.cost
    if (state.mana + 1e-6 < mana) return this.end(c, true)
    state.mana -= mana
    if (spell.cost.health && this.combat) {
      const at = c.chest()
      this.combat.strike(
        c.caster,
        hitSpec({
          damage: spell.cost.health * mods.cost,
          element: 'void',
          poise: 0,
          knockback: 0,
          hitStop: 0,
          shake: 0,
          blockable: false,
          parryable: false,
          dodgeable: false,
          tags: ['cost'],
        }),
        {
          attacker: null,
          at,
          direction: new Vector3(0, 1, 0),
        },
      )
    }
    for (const [name, amount] of Object.entries(spell.cost.other ?? {})) this.resources.get(name)?.spend(c.caster, amount * mods.cost)
    this.addCooldown(c.caster, spell, (spell.cost.cooldown ?? 0) * mods.cooldown)
    c._resolve()
    c._measure()
    c.released = true
    this.enter(c, 'release')
    this.fire(c)
    for (let i = 1; i <= mods.echo; i++) c.after(feel.echoGap * i, () => this.fire(c.copy({ power: feel.echoPower ** i })))
    this.enter(c, spell.style.kind === 'channel' ? 'channel' : 'recover')
  }

  /** Send out what the spell sends, once per copy. */
  private fire(c: Cast) {
    const n = Math.max(1, Math.round(c.mods.count))
    for (let i = 0; i < n; i++) {
      const yaw = ((i - (n - 1) / 2) * feel.splitAngle * Math.PI) / 180
      const one = n === 1 ? c : c.copy({ yaw })
      if (i === 0 || n > 1) this.stage.release(one, i)
      c.spell.on?.release?.(one)
      if (c.spell.deliver) one.deliver(c.spell.deliver)
    }
  }

  private enter(c: Cast, phase: Cast['phase']) {
    const was = c.phase
    c.phase = phase
    c.time = 0
    const state = this.casterOf(c.caster)
    if (state?.casting) {
      state.casting.phase = phase
      state.casting.time = 0
    }
    c._enter(phase === 'recover' ? 'end' : phase)
    if (phase !== was || phase === 'gather')
      this.game.events.emit('magic:cast', {
        entity: c.caster,
        spell: c.spell.id,
        phase,
        aim: { point: c.point.clone(), direction: c.direction.clone(), target: c.target },
      })
    this.stage.enter(c, phase)
  }

  private end(c: Cast, interrupted: boolean) {
    if (c.done) return
    c._finish(interrupted)
    c.spell.on?.end?.(c)
    this.casts.delete(c.caster)
    const state = this.casterOf(c.caster)
    if (state) state.casting = null
    this.game.events.emit('magic:end', { entity: c.caster, spell: c.spell.id, interrupted: interrupted && !c.released })
  }

  /** The caster slows down, turns to face the aim, and may leave the ground. */
  private pose(c: Cast) {
    const m = this.game.world.get(c.caster, Motor)
    const state = this.casterOf(c.caster)
    if (state?.casting) state.casting.time = c.time
    if (!m) return
    const { speed = 0.75, face = true, hover = 0 } = c.spell.moving ?? {}
    // Slides, wall runs, and jumps keep their speed: only walking and running slow down.
    if (m.grounded && m.mode === 'ground' && speed < 1) {
      m.intent.move.multiplyScalar(speed)
      if (speed < 0.9) m.intent.sprint = false
    }
    if (face && (c.direction.x !== 0 || c.direction.z !== 0)) m.intent.face = yawOf(c.direction.x, c.direction.z)
    if (hover > 0) {
      m.drive = {
        velocity: new Vector3(m.intent.move.x * 2, hover * Math.max(0.1, 1 - c.age / 1.6), m.intent.move.z * 2),
        left: 0.06,
        gravity: 0,
      }
      m.grounded = false
    }
  }
}
