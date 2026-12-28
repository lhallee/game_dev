import { Combatant, hitSpec } from '@gf/combat'
import { defineProjectile, Projectile } from '@gf/combat/projectiles'
import { type Entity, type Game, hashString, hypot, Transform, tune, yawToDir } from '@gf/core'
import { Caster } from '@gf/magic/types'
import { Layer, type PhysicsService } from '@gf/physics'
import type { Land } from '@gf/world'
import { Vector3 } from 'three'
import type { AttackDef, ShotDef } from './attacks/def.ts'
import { type Strike, Strikes } from './attacks/strikes.ts'
import { type BossDef, bossById, bosses } from './bosses/define.ts'
import { Fence } from './bosses/fence.ts'
import { BossFight, type FightOptions } from './bosses/fight.ts'
import { Mind, type MindSpec } from './brain/mind.ts'
import { type Being, Crowd, heightOf, radiusOf } from './crowd.ts'
import { type EnemyDef, enemyById, type SpawnOptions, spawnEnemy } from './enemies/define.ts'
import { Life } from './life/life.ts'
import { type Ability, NavGrid } from './nav/grid.ts'
import { type Door, type Hazard, PathFinder } from './nav/path.ts'
import { type Conditions, conditions } from './senses/conditions.ts'
import { Perception } from './senses/perception.ts'
import { Squads } from './squad/squad.ts'
import type { Difficulty, Noise, OpeningKind } from './types.ts'

declare module '@gf/core' {
  interface ServiceMap {
    ai: Ai
  }
}

export const aiTuning = tune('ai.pace', {
  /** Seconds between thoughts: close to a player, further out, and far away. */
  near: 0.1,
  mid: 0.25,
  far: 1,
  /** Distances in meters where each of those begins. */
  midFrom: 45,
  farFrom: 110,
  /** Beyond this, characters stop altogether until someone comes back. */
  sleepFrom: 260,
  /** Most characters thinking in one step. The rest wait for the next. */
  thinkers: 24,
  /** Cells measured and path cells searched in one step. */
  cells: 260,
  visits: 700,
})

interface Opening {
  kind: OpeningKind
  from: number
  until: number
  id: number
}

/** Loudness of footsteps in meters for each meter per second of speed. */
const FOOTFALL = 1.75
/** Looks of shots that stay in what they hit. */
const POINTED = new Set(['arrow', 'heavy-arrow', 'knife', 'javelin'])

/**
 * Everyone who isn't the player: what they perceive, what they decide, and how
 * they fight together. Reach it with `game.service('ai')`.
 */
export class Ai {
  readonly game: Game
  readonly seed: number
  /** Game seconds since the start, counted in fixed steps. */
  now = 0
  readonly minds: Mind[] = []
  readonly crowd: Crowd
  readonly grid: NavGrid
  readonly paths: PathFinder
  readonly perception: Perception
  readonly strikes: Strikes
  readonly squads: Squads
  /** Townsfolk, animals, and companions. */
  readonly life: Life
  readonly fights: BossFight[] = []
  /** Places that are closed off for a fight without a boss. */
  readonly fences = new Set<Fence>()
  readonly conditions: Conditions = conditions()
  readonly difficulty: Difficulty = { reaction: 1, aggression: 1, accuracy: 1, attackers: 1, senses: 1, skill: 1 }
  /** Layers that count as walls. */
  readonly walls = Layer.terrain | Layer.static
  /** What each step costs, for the profiler: characters that thought, cells measured, cells searched. */
  readonly load = { thoughts: 0, minds: 0 }

  private readonly byEntity = new Map<Entity, Mind>()
  private readonly openings = new Map<Entity, Opening[]>()
  private readonly owned = new Map<Entity, Strike[]>()
  private readonly owners = new Map<Entity, Entity>()
  private readonly swings = new Map<Entity, boolean>()
  private nextOpening = 1
  private attackers = 1
  /** Has it added itself to combat yet? */
  private joined = false
  private turn = 0
  private tidy = 0

  constructor(game: Game, seed: number | string = 1) {
    this.game = game
    this.seed = typeof seed === 'string' ? hashString(seed) : seed
    this.crowd = new Crowd(game)
    this.grid = new NavGrid(game)
    this.paths = new PathFinder(this.grid)
    this.perception = new Perception(this)
    this.strikes = new Strikes(game, this.crowd)
    this.squads = new Squads(this)
    this.life = new Life(this)
    this.strikes.loud = (e) => this.fightOf(e) !== undefined
    this.listen()
  }

  // --- other packages, each optional ---

  get combat() {
    return this.game.maybe('combat')
  }
  get physics(): PhysicsService | undefined {
    return this.game.maybe('physics')
  }
  get land(): Land | undefined {
    return this.game.maybe('land')
  }
  get magic() {
    return this.game.maybe('magic')
  }
  casting(e: Entity): string | null {
    return this.game.world.get(e, Caster)?.casting?.spell ?? null
  }

  // --- who has a mind ---

  mind(e: Entity): Mind | undefined {
    return this.byEntity.get(e)
  }

  /** Give an entity a mind. It needs a `Transform`; a `Motor` is added if it has none. */
  add(e: Entity, spec: MindSpec): Mind {
    this.remove(e)
    const m = new Mind(this, e, spec)
    m.being.mind = m
    this.byEntity.set(e, m)
    this.minds.push(m)
    // Spread first thoughts over a tenth of a second.
    m.nextThink = this.now + (this.minds.length % 6) / 60
    m.lastThink = this.now
    return m
  }

  remove(e: Entity) {
    const m = this.byEntity.get(e)
    if (!m) return
    m.stop('removed')
    m.squad?.remove(m)
    m.being.mind = null
    this.release(m)
    this._dropStrikes(m)
    this.byEntity.delete(e)
    this.minds.splice(this.minds.indexOf(m), 1)
  }

  /** Create an enemy from its definition. */
  spawn(kind: string | EnemyDef, at: Vector3 | readonly [x: number, y: number, z: number], o: SpawnOptions = {}): Entity {
    const def = typeof kind === 'string' ? enemyById(kind) : kind
    return spawnEnemy(this, def, at instanceof Vector3 ? at : new Vector3(...at), o)
  }

  /**
   * Create several enemies around a point, on ground that holds them. `from`
   * says which side they come from, relative to the player. Takes the same
   * request that `@gf/story` sends with `story:spawn`. A boss gets its fight
   * around that point.
   */
  deploy(r: { enemy: string; count: number; x: number; z: number; radius: number; from?: string; level?: number | null }): Entity[] {
    if (bosses.has(r.enemy)) {
      const at = new Vector3(r.x, 0, r.z)
      at.y = this.land?.heightAt(r.x, r.z) ?? this.crowd.players[0]?.t.position.y ?? 0
      return this.fight(r.enemy, at, { level: r.level ?? undefined }).bosses.map((b) => b.entity)
    }
    const def = enemyById(r.enemy)
    const out: Entity[] = []
    const player = this.crowd.players[0]
    const p = player?.t.position
    const seed = hashString(`${r.enemy}:${this.minds.length}:${Math.floor(this.now * 60)}`)
    const facing = player?.motor?.yaw ?? 0
    const base = r.from === 'ahead' ? facing : r.from === 'behind' ? facing + Math.PI : (seed % 628) / 100
    const width = r.from === 'ahead' || r.from === 'behind' ? 1.2 : Math.PI * 2
    const squad = r.count > 1 ? this.squads.create() : undefined
    for (let i = 0; i < r.count; i++) {
      const a = base + (r.count > 1 ? (i / r.count - 0.5) * width : 0)
      const far = r.from === 'edge' ? r.radius * 0.92 : r.from === 'ground' ? r.radius * 0.35 : Math.min(r.radius * 0.75, 14)
      const c = p && (r.from === 'ahead' || r.from === 'behind') ? p : { x: r.x, z: r.z }
      const spot = new Vector3(c.x - Math.sin(a) * far, 0, c.z - Math.cos(a) * far)
      spot.y = this.land?.heightAt(spot.x, spot.z) ?? p?.y ?? 0
      this.grid.prepare(spot, 3)
      const ok = this.grid.nearest(spot, { ...groundAbility, radius: def.radius }, 6) ?? spot
      if (r.from === 'above') ok.y += 7
      out.push(
        this.spawn(def, ok, {
          level: r.level ?? undefined,
          squad,
          how: r.from === 'ground' ? 'rise' : r.from === 'above' ? 'drop' : undefined,
        }),
      )
    }
    return out
  }

  /** Enemies that `me` called up and that are still alive. */
  minionsOf(me: Mind): Mind[] {
    return this.minds.filter((m) => m.recall<Entity>('summoner') === me.entity && !m.dead)
  }
  /** Create an enemy that fights for `me`. */
  summon(me: Mind, kind: string, at: Vector3): Entity {
    const spot = this.grid.nearest(at, groundAbility, 6) ?? at
    const e = this.spawn(kind, spot, { team: me.team, squad: me.squad ?? undefined, how: 'rise', bounds: me.bounds ?? undefined })
    const m = this.mind(e)
    m?.note('summoner', me.entity)
    if (m && me.target) this.perception.tell(m, me.target.entity, me.target.at)
    return e
  }

  /** Why is it doing what it's doing? */
  explain(e: Entity): string {
    return this.mind(e)?.explain() ?? `Entity ${e} has no mind`
  }

  // --- relations ---

  hostile(a: Being, b: Being): boolean {
    if (!a.body || !b.body) return false
    const { combat } = this
    if (combat) return combat.hostile(a.entity, b.entity)
    return a.body.team !== b.body.team && a.body.team !== 'neutral' && b.body.team !== 'neutral'
  }
  /** How many others are already after someone, so a group spreads out over several targets. */
  attention(e: Entity, except: Mind): number {
    let n = 0
    for (const m of this.minds)
      if (m !== except && m.team === except.team && m.aware.target?.entity === e && m.mood === 'alert' && ++n >= 4) break
    return n
  }
  /** Mark an entity as part of another: the legs of a giant, a rider on a horse. */
  attach(part: Entity, owner: Entity) {
    this.owners.set(part, owner)
  }
  belongsTo(part: Entity | null, owner: Entity): boolean {
    return part !== null && (part === owner || this.owners.get(part) === owner)
  }
  ownerOf(part: Entity): Entity {
    return this.owners.get(part) ?? part
  }
  /** Is the AI itself holding this character in place, asleep or seated? */
  owns(e: Entity): boolean {
    return this.byEntity.get(e)?.recall('seated') === true
  }

  // --- taking turns ---

  /**
   * May this character begin this attack now? Asking claims a turn when one is
   * free, so whoever gets it moves in while the others circle.
   */
  turnOpen(me: Mind, a: AttackDef): boolean {
    const target = me.prey
    if (target === null) return false
    const fight = this.fightOf(me.entity)
    if (fight) return fight.turnOpen(me)
    if (a.turn === false || !this.combat) return true
    return this.combat.requestAttack(me.entity, target, { ranged: isRanged(a) })
  }
  /** Give its turn to someone else. */
  release(me: Mind) {
    this.combat?.releaseAttack(me.entity)
    this.fightOf(me.entity)?.release(me)
  }
  /** How often an attack should be picked right now. Boss phases change this. */
  weightOf(me: Mind, a: AttackDef): number {
    const f = this.fightOf(me.entity)
    return f ? f.weightOf(me, a) : (a.weight ?? 1)
  }

  // --- bosses ---

  /**
   * Set up a boss fight. It waits for a player to come close, plays its
   * introduction, and starts over by itself if they die.
   *
   *   ai.fight('the-orrery', [0, 0, 0])
   *   ai.fight(['sun-twin', 'moon-twin'], at)
   */
  fight(
    boss: string | BossDef | readonly (string | BossDef)[],
    at: Vector3 | readonly [x: number, y: number, z: number],
    o: FightOptions = {},
  ): BossFight {
    const list = (Array.isArray(boss) ? boss : [boss]) as (string | BossDef)[]
    const f = new BossFight(
      this,
      list.map((b) => (typeof b === 'string' ? bossById(b) : b)),
      at instanceof Vector3 ? at : new Vector3(...at),
      o,
    )
    this.fights.push(f)
    return f
  }
  /**
   * Keep players in one place for a fight without a boss: once someone is
   * inside, nobody gets out until you call `open()`. Boss fights do this by
   * themselves.
   */
  fence(at: Vector3, radius: number): Fence {
    const f = new Fence(at, radius, (gone) => this.fences.delete(gone))
    this.fences.add(f)
    return f
  }
  fightOf(e: Entity): BossFight | undefined {
    return this.fights.find((f) => f.has(e))
  }

  // --- openings ---

  /** Someone is vulnerable for a while. Skilled enemies notice, and the boss lab counts these. */
  open(e: Entity, kind: OpeningKind, seconds: number) {
    let list = this.openings.get(e)
    if (!list) this.openings.set(e, (list = []))
    for (let i = list.length - 1; i >= 0; i--) if (list[i].until < this.now || list[i].kind === kind) list.splice(i, 1)
    list.push({ kind, from: this.now, until: this.now + seconds, id: this.nextOpening++ })
  }
  /** The opening someone has given that began before `before`, if it's still there. */
  openingOf(e: Entity, before = this.now, kind?: OpeningKind): Opening | null {
    for (const o of this.openings.get(e) ?? []) if (o.from <= before && o.until > this.now && (!kind || o.kind === kind)) return o
    return null
  }
  isOpen(e: Entity, before = this.now, kind?: OpeningKind) {
    return this.openingOf(e, before, kind) !== null
  }

  // --- the world ---

  /** Make a sound that characters can hear. */
  noise(n: Noise) {
    this.perception.hear(n)
  }

  /** Make ground dangerous or slow for a while, so that characters go around it. Returns a function that removes it. */
  addHazard(h: { at: Vector3; radius: number; cost?: number; seconds?: number; team?: string }): () => void {
    const hazard: Hazard = {
      at: h.at,
      radius: h.radius,
      cost: h.cost ?? 12,
      until: h.seconds === undefined ? Number.POSITIVE_INFINITY : this.now + h.seconds,
      team: h.team,
    }
    this.paths.hazards.push(hazard)
    return () => {
      const i = this.paths.hazards.indexOf(hazard)
      if (i >= 0) this.paths.hazards.splice(i, 1)
    }
  }
  /** Let characters use a doorway. They open it when they get there. */
  addDoor(d: Door): () => void {
    this.paths.doors.push(d)
    if (d.entity !== null) this.grid.passable.add(d.entity)
    this.grid.invalidate(d.at, d.radius + 1)
    return () => {
      const i = this.paths.doors.indexOf(d)
      if (i >= 0) this.paths.doors.splice(i, 1)
      if (d.entity !== null) this.grid.passable.delete(d.entity)
      this.grid.invalidate(d.at, d.radius + 1)
    }
  }
  /** Tell the AI that the ground or something standing on it changed: a wall fell, a river froze, a bridge went up. */
  worldChanged(at: Vector3, radius: number) {
    this.grid.invalidate(at, radius)
  }

  /** Height of the ground at a point, near `y`. */
  floorAt(x: number, z: number, y: number): number {
    const known = this.grid.floor(x, z, y, 2.5, 6)
    if (known !== null) return known
    if (this.land) return this.land.heightAt(x, z)
    const hit = this.physics?.raycast(new Vector3(x, y + 2, z), new Vector3(0, -1, 0), 12, { layers: this.walls })
    return hit ? hit.point.y : y
  }
  inBounds(me: Mind, x: number, z: number): boolean {
    const b = me.bounds
    return !b || hypot(x - b.at.x, z - b.at.z) <= b.radius - radiusOf(me.being) * 0.5
  }
  /** Pull a point back inside a character's bounds. */
  clampTo(me: Mind, p: Vector3): Vector3 {
    const b = me.bounds
    if (!b) return p
    const x = p.x - b.at.x
    const z = p.z - b.at.z
    const d = hypot(x, z)
    const most = Math.max(0.5, b.radius - radiusOf(me.being) - 0.6)
    if (d > most) p.set(b.at.x + (x / d) * most, p.y, b.at.z + (z / d) * most)
    return p
  }

  /** Loose one shot from a character at its target, leading it as well as difficulty allows. `turn` is an offset in radians. */
  fire(me: Mind, s: ShotDef, turn = 0): Entity | null {
    const { combat } = this
    const p = me.target
    if (!combat || !p) return null
    const from = new Vector3(me.at.x, me.at.y + (s.from ?? heightOf(me.being) * 0.75), me.at.z)
    from.addScaledVector(yawToDir(me.motor.yaw), radiusOf(me.being) + 0.25)
    const b = this.crowd.get(p.entity)
    const goal = p.at.clone()
    goal.y += b ? heightOf(b) * 0.55 : 1
    // Lead a moving target. Perfect aim would never miss someone running straight, so accuracy scales it.
    const flight = from.distanceTo(goal) / s.speed
    const aim = Math.min(1, 0.85 * this.difficulty.accuracy)
    goal.addScaledVector(p.velocity, flight * aim * me.rng.range(0.75, 1.1))
    const g = s.gravity ?? 0
    goal.y += 0.5 * g * flight * flight
    const wide = (0.05 * from.distanceTo(goal)) / Math.max(0.25, this.difficulty.accuracy)
    goal.x += me.rng.gauss(0, wide * 0.4)
    goal.z += me.rng.gauss(0, wide * 0.4)
    const direction = goal.sub(from).normalize()
    if (turn !== 0) direction.applyAxisAngle(UP, turn)
    const spec = hitSpec({
      knockback: 3,
      poise: 12,
      ...s.hit,
      tags: ['ranged', `attack:${me.attacking?.id ?? 'shot'}`, ...(s.hit.tags ?? [])],
    })
    const id = this.projectileOf(s)
    if (me.attacking) this.shotFrom.set(id, me.attacking.id)
    if (s.sound) this.game.events.emit('sound', { name: s.sound, at: from.clone() })
    return combat.fire(me.entity, id, { from, direction, target: p.entity, spec })
  }

  /** Shots described inside attacks become ordinary projectiles the first time they're used. */
  private projectileOf(s: ShotDef): string {
    let id = this.shots.get(s)
    if (id === undefined) {
      id = `ai-shot-${this.shots.size + 1}-${s.look ?? 'bolt'}`
      this.shots.set(s, id)
      this.bursts.set(id, s)
      defineProjectile({
        id,
        speed: s.speed,
        gravity: s.gravity ?? 0,
        radius: s.radius ?? 0.12,
        homing: s.homing ?? 0,
        life: s.seconds ?? 5,
        look: s.look ?? 'bolt',
        stick: s.stick ?? (POINTED.has(s.look ?? '') ? 8 : 0),
      })
    }
    return id
  }
  private readonly shots = new Map<ShotDef, string>()
  private readonly bursts = new Map<string, ShotDef>()
  /** Which attack each kind of shot belongs to. */
  private readonly shotFrom = new Map<string, string>()

  // --- used by attacks ---

  /** @internal */
  _ownStrike(me: Mind, s: Strike) {
    const list = this.owned.get(me.entity)
    if (list) list.push(s)
    else this.owned.set(me.entity, [s])
  }
  /** @internal Call off whatever an attacker had announced but not yet delivered. */
  _dropStrikes(me: Mind) {
    const list = this.owned.get(me.entity)
    if (!list) return
    for (const s of list) this.strikes.cancel(s)
    list.length = 0
  }

  // --- running ---

  /** @internal */
  _step(dt: number) {
    this.now += dt
    this.crowd._update()
    this.perception._update(this.now)
    const { minds, combat } = this
    if (combat && !this.joined) {
      this.joined = true
      combat.modifiers.push((h) => {
        const { attacker } = h.strike
        const m = attacker === null || h.spec.tags.includes('through') ? undefined : this.byEntity.get(attacker)
        if (m) h.damage *= m.power
        const friend = attacker === null || !m ? undefined : this.life.companion(attacker)
        if (friend) this.life._soften(friend, h)
        // A warned area already hurts as much as it says, and turning your back to run out of one shouldn't cost extra.
        if (h.spec.tags.includes('strike')) h.critical = false
        // A leg has no back. It's open when its owner is.
        const owner = this.ownerOf(h.target)
        if (owner !== h.target) h.critical = (this.crowd.get(owner)?.body?.staggered ?? 0) > 0
        this.byEntity.get(h.target)?._brace(h)
      })
    }
    if (combat && this.difficulty.attackers !== this.attackers) {
      this.attackers = this.difficulty.attackers
      combat.crowd.attackers = this.attackers
    }
    let budget = aiTuning.thinkers
    let thoughts = 0
    // Start from a different character each time, so nobody is always last in line.
    const n = minds.length
    const start = n > 0 ? this.turn % n : 0
    for (let i = 0; i < n; i++) {
      const m = minds[(start + i) % n]
      if (!m || m.nextThink > this.now) continue
      if (budget-- <= 0) {
        this.turn = (start + i) % n
        break
      }
      const d = this.distanceToPlayer(m.at)
      m.near = d < aiTuning.midFrom
      const every = m.near ? aiTuning.near : d < aiTuning.farFrom ? aiTuning.mid : aiTuning.far
      m.nextThink = this.now + every
      if (d > aiTuning.sleepFrom && !this.fightOf(m.entity)) {
        m.note('asleep', true, every * 1.5)
        m.motor.intent.move.set(0, 0, 0)
        continue
      }
      thoughts++
      m._think()
    }
    for (const m of [...minds]) {
      if (!m.near && m.recall('asleep') !== undefined) continue
      // A turn runs out unless it's used. Attacks made of warnings aren't swings, so say so here.
      if (m.attacking && m.prey !== null && combat && m.attacking.turn !== false && combat.crowd.holds(m.entity))
        combat.requestAttack(m.entity, m.prey)
      m._act(dt)
    }
    this.load.thoughts = thoughts
    this.load.minds = n
  }

  /** @internal Right after movement: bosses pose their parts, so blows meet them where they are drawn. */
  _pose(dt: number) {
    for (const f of this.fights) f._pose(dt)
  }

  /** @internal After movement: warnings land, squads regroup, the ground is measured. */
  _settle(dt: number) {
    this.strikes._update(dt)
    for (const f of [...this.fights]) f._update(dt)
    for (const f of this.fences) f._update(this.crowd.players)
    this.squads._update(dt)
    this.life._update(dt)
    this.grid._update(aiTuning.cells)
    this.paths._update(aiTuning.visits, this.now)
    this.tidy -= dt
    if (this.tidy > 0) return
    this.tidy = 5
    if (this.grid.size > 60) {
      this.grid.forget((x, z) => {
        for (const b of this.crowd.all)
          if ((b.player || b.mind?.near) && Math.abs(b.t.position.x - x) < 60 && Math.abs(b.t.position.z - z) < 60) return true
        return false
      })
    }
    for (const [e, list] of this.openings) if (list.every((o) => o.until < this.now)) this.openings.delete(e)
    for (const e of [...this.owners.keys()]) if (!this.game.world.exists(e)) this.owners.delete(e)
  }

  private distanceToPlayer(at: Vector3): number {
    const { players } = this.crowd
    if (players.length === 0) return 0
    let best = Number.POSITIVE_INFINITY
    for (const p of players) best = Math.min(best, hypot(p.t.position.x - at.x, p.t.position.z - at.z))
    return best
  }

  // --- what the rest of the game reports ---

  private listen() {
    const { events, world } = this.game
    // Houses and trees turn solid as players come near, which can be after someone measured the ground they stand on.
    this.physics?.onStatic((at, radius) => this.grid.invalidate(at, radius + 0.5))
    world.onRemove(Transform, (e) => {
      this.remove(e)
      this.openings.delete(e)
      this.swings.delete(e)
      this.owned.delete(e)
    })
    events.on('ai:noise', (n) => this.noise(n))
    events.on('ai:opening', (o) => this.open(o.entity, o.kind, o.seconds))

    events.on('move', (m) => {
      const b = this.crowd.get(m.entity)
      if (!b) return
      const quiet = heightOf(b) < 1.4 ? 0.35 : 1
      const loudness =
        m.kind === 'step'
          ? m.speed * FOOTFALL * quiet
          : m.kind === 'land'
            ? 4 + m.speed
            : m.kind === 'slide' || m.kind === 'splash'
              ? 10
              : m.kind === 'dash'
                ? 8
                : 0
      if (loudness > 1) this.noise({ at: m.at, loudness, kind: m.kind === 'step' ? 'step' : 'land', source: m.entity })
    })
    events.on('world:impact', (i) => {
      this.noise({ at: i.at, loudness: 14 + i.power * 1.8 + i.radius * 2, kind: 'impact', source: i.source ?? null })
      if (i.power >= 10) {
        // Rubble needs a moment to fall before the ground can be measured again.
        const at = i.at.clone()
        this.game.timeline.after(0.15, () => this.worldChanged(at, i.radius + 1))
        this.game.timeline.after(1.5, () => this.worldChanged(at, i.radius + 1))
      } else if (i.element === 'frost' || i.element === 'fire') this.game.timeline.after(0.3, () => this.worldChanged(i.at, i.radius + 1))
    })
    events.on('magic:cast', (c) => {
      const b = this.crowd.get(c.entity)
      if (!b) return
      if (c.phase === 'gather') this.open(c.entity, 'cast', 1.2)
      if (c.phase === 'release' || c.phase === 'channel') {
        this.noise({ at: b.t.position, loudness: 34, kind: 'magic', source: c.entity })
        this.warnOf(c.entity, c.aim.target ?? null, 'magic', 0.35)
      }
    })

    events.on('combat:attack', (a) => {
      this.swings.set(a.entity, false)
      this.warnOf(a.entity, a.target, 'melee', a.timing.windup)
    })
    events.on('combat:phase', (p) => {
      if (p.phase === 'recovery' && this.swings.get(p.entity) === false) this.open(p.entity, 'whiff', 0.5)
    })
    events.on('combat:hit', (h) => {
      const attacker = h.attacker === null ? null : this.ownerOf(h.attacker)
      if (attacker !== null && (h.result === 'hit' || h.result === 'killed' || h.result === 'blocked')) {
        this.swings.set(attacker, true)
        const m = this.byEntity.get(attacker)
        if (m && h.result !== 'blocked') m.connected = true
      }
      this.noise({ at: h.at, loudness: 22, kind: 'fight', source: attacker })
      const target = this.ownerOf(h.target)
      const m = this.byEntity.get(target)
      if (!m || h.result === 'killed') return
      if (h.result === 'hit') m._struck()
      else if (h.result === 'blocked') m.note('blocked')
      const share = m.body ? h.damage / m.body.maxHp : 0
      this.perception.hurt(m, attacker, share)
      if (m.squad && attacker !== null)
        for (const o of m.squad.members) if (o !== m && o.mood !== 'alert' && o.gap(m.at) < 20) this.perception.tell(o, attacker, h.at)
    })
    events.on('combat:shotEnd', (x) => {
      const s = this.bursts.get(x.projectile)
      if (!s?.burst || x.result === 'reflected' || x.result === 'gone') return
      const owner = world.get(x.entity, Projectile)?.owner ?? null
      this.combat?.strikeArea(
        x.at,
        s.burst,
        hitSpec({
          knockback: 5,
          poise: 15,
          parryable: false,
          ...s.hit,
          tags: ['blast', `attack:${this.shotFrom.get(x.projectile) ?? 'shot'}`, ...(s.hit.tags ?? [])],
        }),
        {
          attacker: owner,
          falloff: 0.4,
        },
      )
      events.emit('world:impact', { at: x.at, radius: s.burst, power: 6, element: s.hit.element ?? 'fire', source: owner ?? undefined })
    })
    events.on('combat:stagger', (s) => {
      const c = world.get(s.entity, Combatant)
      this.open(s.entity, 'stagger', c?.staggered ?? 1.2)
    })
    events.on('combat:death', (d) => {
      const m = this.byEntity.get(d.entity)
      const b = this.crowd.get(d.entity)
      if (b) this.perception.fallen.push({ at: b.t.position.clone(), team: b.body?.team ?? '', time: this.now, seen: new Set() })
      if (!m) return
      this.release(m)
      m.stop('died')
      m.squad?._fell(m)
    })
  }

  /** Someone is about to be hit. Whoever sees it coming may do something about it. */
  private warnOf(attacker: Entity, target: Entity | null, kind: 'melee' | 'magic', seconds: number) {
    const a = this.crowd.get(attacker)
    if (!a) return
    const p = a.t.position
    for (const m of this.minds) {
      if (m.entity === attacker || m.dead || !m.body) continue
      const d = hypot(m.at.x - p.x, m.at.z - p.z)
      const aimed = target === m.entity
      // Without a named target, assume it's meant for whoever stands in front.
      if (!aimed && (d > (kind === 'melee' ? 4.5 : 20) || !facing(a, m.at))) continue
      if (d > 30 || !this.hostile(a, m.being)) continue
      const seen = m.aware.others.get(attacker)
      if (!seen?.visible) continue
      const noticed = this.now + m.reflex * m.rng.range(0.8, 1.3)
      m.threat = { from: attacker, kind, noticed, lands: this.now + seconds, roll: m.rng.float() }
      m.nextThink = Math.min(m.nextThink, noticed)
    }
  }

  dispose() {
    for (const m of [...this.minds]) this.remove(m.entity)
    this.strikes.clear()
  }
}

const UP = new Vector3(0, 1, 0)
const groundAbility: Ability = { radius: 0.35, step: 0.45, slope: 46, jump: 0, leap: 0, drop: 1, swim: false, fly: false, doors: true }
export const isRanged = (a: AttackDef) => a.range[1] > 7
const facing = (b: Being, at: Vector3) => {
  const yaw = b.motor?.yaw ?? 0
  const x = at.x - b.t.position.x
  const z = at.z - b.t.position.z
  const d = hypot(x, z) || 1
  return (-Math.sin(yaw) * x - Math.cos(yaw) * z) / d > 0.5
}
