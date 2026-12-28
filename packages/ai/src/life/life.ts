import { Combatant, type PendingHit } from '@gf/combat'
import { Fighter } from '@gf/combat/state'
import { defineComponent, type Entity, Name, at as place, tune } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { areaDistance } from '../attacks/area.ts'
import type { Mind } from '../brain/mind.ts'
import { mix, type Option } from '../brain/script.ts'
import { type Being, radiusOf } from '../crowd.ts'
import type { Ai } from '../service.ts'
import type { Squad } from '../squad/squad.ts'
import { activityOf, type Chat, type Task } from './activities.ts'
import { type AnimalDef, animalById, wildLife } from './animals.ts'
import { type Companion, type CompanionOptions, careFor, companionBehavior, leaderOf, type Order, tendCompanion } from './companion.ts'
import { flat, relaxed } from './manners.ts'
import { everydayLife, type PersonDef, personById, type Show } from './people.ts'
import { type Spot, Spots } from './spots.ts'

/** Someone who lives in the world: the definition they came from, and how they sound. `voice` is empty if the definition has none. */
export const Person = defineComponent('Person', () => ({ kind: '', voice: '' }))
export const Animal = defineComponent('Animal', () => ({ kind: '', voice: '' }))

export const lifeTuning = tune('ai.life', {
  /** Meters at which magic and swings make people flinch. */
  flinch: 4.5,
  /** Meters from which people come to watch magic, and how far they stay from it. */
  watch: 26,
  ring: 9,
  /** Share of an enemy's health a companion leaves for its leader, and for how many seconds it holds back. */
  spare: 0.08,
  patience: 4,
  /** Seconds a companion stays on its knees. */
  kneel: 14,
})

export interface SettleOptions {
  yaw?: number
  name?: string
  /** Their front door: where they run when there's trouble or a storm, and no closer roof. */
  home?: Vector3
  /** What they're doing. Change it with `assign`. Default: wandering about. */
  task?: Task
  team?: string
  squad?: Squad | string
}

const IDLE: Task = { doing: 'wander', radius: 8 }
const near: Being[] = []

/**
 * Everyone who lives in the world instead of fighting over it: townsfolk,
 * animals, and companions. Reach it with `game.service('ai').life`.
 */
export class Life {
  readonly spots = new Spots()
  readonly people: Mind[] = []
  readonly animals: Mind[] = []
  readonly companions: Companion[] = []
  private readonly ai: Ai
  private readonly tasks = new Map<Entity, Task>()
  private readonly focus = new Map<Entity, { target: Entity; until: number }>()
  private readonly shows: { show: Show; until: number }[] = []
  private turn = 0
  private wait = 0
  private joined = false

  constructor(ai: Ai) {
    this.ai = ai
    this.listen()
  }

  // --- townsfolk ---

  /**
   * Someone moves in.
   *
   *   const smith = ai.life.settle('villager', at, { name: 'Bo', task: { doing: 'work', at: forge } })
   *   ai.life.assign(smith, { doing: 'sleep', at: bed })
   */
  settle(kind: string | PersonDef, at: Vector3 | readonly [x: number, y: number, z: number], o: SettleOptions = {}): Entity {
    const def = typeof kind === 'string' ? personById(kind) : kind
    const { ai } = this
    const [x, y, z] = at instanceof Vector3 ? at.toArray() : at
    this.makePeace()
    const radius = def.radius ?? 0.32
    const height = def.height ?? 1.72
    const hp = def.hp ?? 40
    const e = ai.game.world.spawn(
      place(x, y, z, o.yaw ?? 0),
      Name({ name: o.name ?? def.name }),
      Motor({ profile: def.moves ?? 'human', radius, height, bodyHeight: height, yaw: o.yaw ?? 0, speedScale: def.speed ?? 1 }),
      Combatant({
        team: o.team ?? def.team ?? 'townsfolk',
        hp,
        maxHp: hp,
        poise: 24,
        maxPoise: 24,
        radius,
        height: Math.max(height, 1.25),
      }),
      Person({ kind: def.id, voice: def.voice ?? '' }),
    )
    if (def.weapons?.length) ai.game.world.add(e, Fighter({ weapons: [...def.weapons] }))
    const life = everydayLife(def.danger)
    const { style, changes } = def
    const fights = style?.behavior.filter((x) => x.id !== 'wander' && x.id !== 'patrol' && x.id !== 'stand-guard') ?? []
    const me = ai.add(e, {
      kind: def.id,
      behavior: changes ? mix(fights, life, changes) : mix(fights, life),
      temper: { courage: 0.3, ...style?.temper, ...def.temper },
      senses: { sight: 26, ...def.senses },
      attacks: def.attacks,
      // Fighters band together when there's trouble. Everyone else is on their own.
      role: style?.role,
      leash: def.danger === 'fight' ? 40 : undefined,
    })
    me.note('person', def)
    if (o.home) me.note('house', o.home.clone())
    if (o.squad) (typeof o.squad === 'string' ? ai.squads.named(o.squad) : o.squad).add(me)
    this.people.push(me)
    if (o.task) this.assign(e, o.task)
    ai.game.events.emit('ai:spawn', { entity: e, kind: def.id, how: 'none' })
    return e
  }

  /** Give someone something else to do. Null lets them drift about where they are. */
  assign(e: Entity, task: Task | null) {
    const me = this.ai.mind(e)
    const old = this.tasks.get(e)
    if (!task) this.tasks.delete(e)
    else {
      if (
        old &&
        old.doing === task.doing &&
        old.radius === task.radius &&
        old.acts === task.acts &&
        (old.at === task.at || (old.at && task.at && old.at.equals(task.at)))
      )
        return
      this.tasks.set(e, task)
      if (task.at) me?.home.copy(task.at)
    }
    if (me?.doing === 'task') me.stop('something else to do')
  }
  taskOf(e: Entity): Task {
    return this.tasks.get(e) ?? IDLE
  }

  // --- animals ---

  /** Let animals loose. More than one form a herd that grazes, looks up, and runs together. */
  release(
    kind: string | AnimalDef,
    at: Vector3 | readonly [x: number, y: number, z: number],
    o: { count?: number; radius?: number; yaw?: number } = {},
  ): Entity[] {
    const def = typeof kind === 'string' ? animalById(kind) : kind
    const { ai } = this
    const { world, events } = ai.game
    const middle = at instanceof Vector3 ? at : new Vector3(...at)
    const count = o.count ?? 1
    const spread = o.radius ?? (def.herd ?? 4) * Math.sqrt(count) * 0.7
    const herd = count > 1 ? ai.squads.create() : null
    const out: Entity[] = []
    ai.grid.prepare(middle, spread)
    for (let i = 0; i < count; i++) {
      // The golden angle spreads any number evenly over a disc.
      const a = i * 2.39996
      const r = count > 1 ? spread * Math.sqrt((i + 0.5) / count) : 0
      const spot = new Vector3(middle.x + Math.cos(a) * r, middle.y, middle.z + Math.sin(a) * r)
      if (!def.flies) spot.y = ai.floorAt(spot.x, spot.z, middle.y)
      const e = world.spawn(
        place(spot.x, spot.y, spot.z, o.yaw ?? a),
        Name({ name: def.name }),
        Motor({
          profile: def.moves ?? 'beast',
          radius: def.radius,
          height: def.height,
          bodyHeight: def.height,
          yaw: o.yaw ?? a,
          speedScale: def.speed ?? 1,
        }),
        Combatant({
          team: 'wildlife',
          hp: def.hp,
          maxHp: def.hp,
          poise: 20,
          maxPoise: 20,
          radius: def.radius,
          height: Math.max(def.height, 1.25),
          weight: Math.max(0.3, (def.radius / 0.35) ** 2),
        }),
        Animal({ kind: def.id, voice: def.voice ?? '' }),
      )
      const own = wildLife(def)
      const fights: Option[] = (def.defends?.style.behavior ?? [])
        .filter((x) => !['wander', 'patrol', 'go-home', 'leash', 'investigate', 'search', 'stand-guard'].includes(x.id))
        .map((x) => ({ ...x, when: (me: Mind) => me.recall('cornered') !== undefined && (x.when?.(me) ?? true) }))
      const me = ai.add(e, {
        kind: def.id,
        behavior: def.changes ? mix(fights, own, def.changes) : mix(fights, own),
        temper: { courage: 1, ...def.defends?.style.temper },
        senses: { sight: def.wary * 1.4, fov: 290, smell: def.wary * 0.6, notice: 0.7, search: 5, ...def.senses },
        attacks: def.defends?.attacks,
        ability: { radius: def.radius },
        roam: def.roam,
        fears: def.fears ?? ['*'],
      })
      me.legs.landed = def.flies === true
      me.legs.altitude = 0.4
      herd?.add(me)
      this.animals.push(me)
      events.emit('ai:spawn', { entity: e, kind: def.id, how: 'none' })
      out.push(e)
    }
    return out
  }

  /** Where everyone is afraid to be for a while. For anything the AI can't know about, such as an earthquake. */
  frighten(at: Vector3, radius: number, seconds = 5) {
    for (const me of this.people) if (flat(me.at, at) < radius && me.body?.protected !== true) this.scare(me, at, seconds)
    for (const me of this.animals)
      if (flat(me.at, at) < radius * 1.6) {
        me.note('spooked', at.clone(), 2)
        me.nextThink = Math.min(me.nextThink, me.now + me.rng.range(0.02, 0.2))
      }
  }
  private scare(me: Mind, at: Vector3, seconds: number) {
    me.asleep = false
    me.note('danger', at.clone(), seconds)
    me.nextThink = Math.min(me.nextThink, me.now + me.rng.range(0.03, 0.3))
  }

  // --- companions ---

  /**
   * Let someone travel with a leader. Works for townsfolk, and for anything
   * made with `ai.spawn`, which then changes sides.
   *
   *   const hound = ai.life.recruit(ai.spawn('ridge-wolf', at), player)
   */
  recruit(e: Entity, leader: Entity, o: CompanionOptions = {}): Companion {
    const { ai } = this
    const { world } = ai.game
    const old = ai.mind(e)
    if (!old) throw new Error(`Entity ${e} can't be a companion: it has no mind. Create it with ai.spawn() or ai.life.settle()`)
    this.dismiss(e)
    const motor = world.need(e, Motor)
    if (o.moves) motor.profile = o.moves
    else if (motor.profile === 'human') motor.profile = 'hero'
    const team = world.get(leader, Combatant)?.team ?? 'heroes'
    if (old.body) {
      old.body.team = team
      if (o.falls !== 'die') old.body.floor = 1
    }
    const person = old.recall<PersonDef>('person')
    old.squad?.remove(old)
    const me = ai.add(e, { ...old.spec, leash: undefined, fears: undefined, hunts: undefined, role: undefined })
    if (person) me.note('person', person)
    drop(this.people, old)
    drop(this.animals, old)
    const c: Companion = {
      me,
      leader,
      o: {
        distance: o.distance ?? 2.4,
        stance: o.stance ?? (me.attacks.length > 0 || me.spec.behavior.some((x) => x.id === 'attack') ? 'help' : 'hide'),
        power: o.power ?? 0.5,
        moves: motor.profile,
        falls: o.falls ?? 'kneel',
      },
      order: { do: 'follow' },
      place: this.companions.filter((x) => x.leader === leader).length,
      heading: ai.crowd.get(leader)?.motor?.yaw ?? 0,
      down: 0,
      spared: new Map(),
    }
    me.power = c.o.power
    me.behavior = companionBehavior(c, me.behavior)
    me.prefers = (p) => careFor(c, p.entity)
    this.companions.push(c)
    return c
  }
  companion(e: Entity): Companion | undefined {
    return this.companions.find((c) => c.me.entity === e)
  }
  /** Part ways. They stay where they are, with the options they had before. */
  dismiss(e: Entity) {
    const i = this.companions.findIndex((c) => c.me.entity === e)
    if (i < 0) return
    const [c] = this.companions.splice(i, 1)
    c.me.stop('dismissed')
    c.me.power = 1
    c.me.prefers = null
    c.me.behavior = c.me.spec.behavior
    if (!c.me.body) return
    c.me.body.floor = 0
    if (c.down > 0) c.me.body.protected = false
  }
  /** Tell a companion what to do: `{ do: 'stay', at }`, `{ do: 'attack', target }`, or `{ do: 'follow' }`. */
  order(e: Entity, order: Order) {
    const c = this.companion(e)
    if (!c) return
    c.order = order
    const { me } = c
    if (order.do === 'attack') {
      const at = this.ai.crowd.get(order.target)?.t.position
      if (at) this.ai.perception.tell(me, order.target, at)
      me.say('attack', order.target)
    } else {
      if (order.do === 'follow') this.ai.perception.reset(me)
      me.say(order.do, c.leader)
    }
    me.nextThink = Math.min(me.nextThink, me.now)
  }
  /** Whoever this one has been hitting lately. */
  focusOf(e: Entity): Entity | null {
    const f = this.focus.get(e)
    return f && f.until > this.ai.now ? f.target : null
  }

  // --- what options ask ---

  sociable = (me: Mind) => me.recall<PersonDef>('person')?.sociable ?? 0.5
  hardy = (me: Mind) => me.recall<PersonDef>('person')?.hardy ?? 0.55

  /** A player who has come over and isn't just running past. */
  visitor(me: Mind): Entity | null {
    for (const b of this.ai.crowd.players) {
      const v = b.motor?.velocity
      if (b.body?.dead || me.gap(b.entity) > 3.4 || (v && Math.hypot(v.x, v.z) > 4.5)) continue
      if (me.offFront(b.t.position) < 110 && me.canSee(b.entity)) return b.entity
    }
    return null
  }

  /** Someone nearby who also feels like talking. If there is one, both now have a chat to go to. */
  findCompany(me: Mind, middle: Vector3, radius: number): boolean {
    const free = (m: Mind) => relaxed(m) && !m.dead && m.recall('chat') === undefined && m.recall('chatted') === undefined
    if (!free(me) || !me.rng.chance(0.35 + 0.65 * this.sociable(me))) return false
    let best: Mind | null = null
    let close = radius
    for (const o of this.people) {
      if (o === me || o.team !== me.team || !free(o) || flat(o.at, middle) > radius || Math.abs(o.at.y - me.at.y) > 2) continue
      if (!activityOf(this.taskOf(o.entity).doing).social) continue
      const d = flat(o.at, me.at)
      if (d < close) {
        close = d
        best = o
      }
    }
    if (!best) return false
    const chat: Chat = { who: [me, best], speaker: me.rng.chance(0.5) ? me : best, ready: new Set(), until: me.now + me.rng.range(14, 34) }
    me.note('chat', chat, 60)
    best.note('chat', chat, 60)
    return true
  }

  playmate(me: Mind, at: Vector3, radius: number): Mind | null {
    const others = this.people.filter(
      (o) => o !== me && !o.dead && relaxed(o) && this.taskOf(o.entity).doing === 'play' && flat(o.at, at) < radius,
    )
    return others.length > 0 ? me.rng.pick(others) : null
  }

  /** The nearest free place under a roof. */
  roof(me: Mind): Spot | null {
    return this.spots.claimAny(me, me.at, 120, (s) => s.indoors === true)
  }

  /** Somewhere to hide that doesn't lead past the danger. */
  refuge(me: Mind, from: Vector3): Vector3 | null {
    let best: Vector3 | null = null
    let top = 90
    const consider = (at: Vector3) => {
      const d = flat(me.at, at)
      // Whoever is chasing would get there first.
      if (d < top && flat(from, at) > Math.max(9, d * 0.85)) {
        top = d
        best = at
      }
    }
    for (const s of this.spots.all) if (s.indoors) consider(s.at)
    const house = me.recall<Vector3>('house')
    if (house) consider(house)
    return best
  }

  /** Something to look at. Whoever sees it and has time comes closer and watches for a while. */
  show(at: Vector3, entity: Entity | null, o: { distance?: number; reach?: number; seconds?: number } = {}) {
    const { now } = this.ai
    const seconds = o.seconds ?? 7
    let known = this.shows.find((s) => s.until > now && (entity !== null ? s.show.entity === entity : flat(s.show.at, at) < 6))
    if (!known) this.shows.push((known = { show: { at: at.clone(), entity, distance: o.distance ?? lifeTuning.ring }, until: 0 }))
    known.until = now + seconds
    known.show.at.copy(at)
    for (const me of this.people) {
      if (me.dead || flat(me.at, at) > (o.reach ?? lifeTuning.watch)) continue
      if (me.recall('marvel') !== known.show && (!relaxed(me) || (entity !== null && !me.canSee(entity)))) continue
      me.note('marvel', known.show, seconds + me.rng.range(0, 3))
    }
  }

  /** Everyone on good terms with `by` jumps at something sudden close to them. */
  private flinch(at: Vector3, radius: number, by: Entity) {
    const source = this.ai.crowd.get(by)
    for (const me of this.people) {
      if (me.entity === by || flat(me.at, at) > radius || (source && this.ai.hostile(me.being, source))) continue
      me.note('startled', at.clone(), 0.6)
      me.nextThink = Math.min(me.nextThink, me.now + me.reflex)
    }
  }

  // --- running ---

  /** Townsfolk and heroes are friends unless a game says otherwise. */
  private makePeace() {
    const { combat } = this.ai
    if (this.joined || !combat) return
    this.joined = true
    combat.relations.set('townsfolk', 'heroes', false)
  }

  /** @internal A companion is about to hurt someone. Leave the last blow to its leader for a while. */
  _soften(c: Companion, h: PendingHit) {
    const body = this.ai.crowd.get(h.target)?.body
    if (!body) return
    const l = leaderOf(c)
    if (!l || l.body?.dead || flat(l.t.position, c.me.at) > 25) return
    const least = body.maxHp * lifeTuning.spare
    if (body.hp - h.damage > least) return
    const since = c.spared.get(h.target)
    if (since === undefined) c.spared.set(h.target, this.ai.now)
    else if (this.ai.now - since > lifeTuning.patience) return
    h.damage = Math.max(0, body.hp - least)
  }

  /** @internal */
  _update(dt: number) {
    for (let i = this.companions.length - 1; i >= 0; i--) {
      const c = this.companions[i]
      if (c.me.dead) this.companions.splice(i, 1)
      else tendCompanion(c, dt)
    }
    this.wait -= dt
    if (this.wait > 0) return
    this.wait += 0.05
    // A few at a time: each person decides where to look about twice a second.
    const { people } = this
    for (let n = Math.ceil(people.length / 10); n > 0; n--) this.lookAround(people[this.turn++ % people.length])
    if (this.companions.length > 0) this.lookAround(this.companions[this.turn % this.companions.length].me)
    while (this.shows.length > 0 && this.shows[0].until < this.ai.now) this.shows.shift()
  }

  /** Heads turn toward whoever is talking, or whoever comes by. */
  private lookAround(me: Mind | undefined) {
    if (!me?.near || me.asleep) return
    if (me.recall('looking') !== undefined) return
    const { ai } = this
    let best: Entity | null = null
    let top = 0.3
    ai.crowd.near(me.at.x, me.at.z, 7, near)
    for (const b of near) {
      if (b.entity === me.entity || b.body?.dead || (!b.mind && !b.player)) continue
      const chat = b.mind?.recall<Chat>('chat')
      const talks = chat !== undefined && chat.speaker === b.mind && chat.ready.size === 2
      const v = b.motor?.velocity
      const moves = v ? Math.min(1, Math.hypot(v.x, v.z) / 5) : 0
      const interest = ((talks ? 1 : 0) + (b.player ? 0.7 : 0.1) + moves * 0.5) * (1 - flat(b.t.position, me.at) / 8)
      if (interest > top && me.offFront(b.t.position) < 75) {
        top = interest
        best = b.entity
      }
    }
    me.legs.glance = best
    // Look for a moment, then look away. Staring is unsettling.
    me.note('looking', true, best !== null ? me.rng.range(1, 2.6) : me.rng.range(0.3, 1))
    if (best !== null && me.rng.chance(0.35)) me.note('looking', true, me.rng.range(2.5, 5))
  }

  private listen() {
    const { events, world } = this.ai.game
    world.onRemove(Motor, (e) => {
      const me = this.ai.mind(e)
      if (me) {
        this.spots.release(me)
        drop(this.people, me)
        drop(this.animals, me)
      }
      this.tasks.delete(e)
      this.focus.delete(e)
      const i = this.companions.findIndex((c) => c.me.entity === e || c.leader === e)
      if (i >= 0) this.companions.splice(i, 1)
    })
    events.on('magic:cast', (c) => {
      if (c.phase !== 'release' && c.phase !== 'channel') return
      const b = this.ai.crowd.get(c.entity)
      if (!b || this.people.length === 0) return
      this.flinch(b.t.position, lifeTuning.flinch, c.entity)
      this.show(b.t.position, c.entity)
    })
    events.on('combat:attack', (a) => {
      const b = this.ai.crowd.get(a.entity)
      if (b) this.flinch(b.t.position, 3 + radiusOf(b), a.entity)
    })
    events.on('world:impact', (i) => {
      if (i.power < 4) return
      this.frighten(i.at, i.radius + 4 + Math.min(8, i.power * 0.25))
      if (i.power >= 12) this.show(i.at, null, { distance: 18, reach: 50, seconds: 6 })
    })
    events.on('ai:telegraph', (t) => {
      for (const me of this.people) if (areaDistance(t.area, t.at, t.yaw, me.at.x, me.at.z) < 4) this.scare(me, t.at, t.seconds + 1.5)
    })
    events.on('combat:hit', (h) => {
      if (h.attacker !== null && h.result !== 'immune')
        this.focus.set(this.ai.ownerOf(h.attacker), { target: this.ai.ownerOf(h.target), until: this.ai.now + 2.5 })
      const c = this.companion(h.target)
      if (c && c.o.falls === 'kneel' && c.down <= 0 && c.me.body && c.me.body.hp <= 1) {
        c.down = this.ai.now + lifeTuning.kneel
        c.me.body.protected = true
        c.me.nextThink = this.ai.now
      }
      const me = this.ai.mind(h.target)
      if (!me || h.result === 'killed' || h.attacker === null) return
      const from = this.ai.crowd.get(h.attacker)?.t.position
      if (!from) return
      if (this.people.includes(me)) this.scare(me, from, 8)
      else if (this.animals.includes(me)) {
        me.note('spooked', from.clone(), 2)
        // With someone right on top of it, one that can fight back does.
        if (me.attacks.length > 0 && me.gap(from) < 3) me.note('cornered', true, 7)
      }
    })
    events.on('combat:death', (d) => {
      const dead = this.ai.mind(d.entity)
      if (!dead) return
      this.spots.release(dead)
      if (this.people.includes(dead) && d.killer !== null) {
        const from = this.ai.crowd.get(d.killer)?.t.position ?? dead.at
        for (const me of this.people) if (me !== dead && flat(me.at, dead.at) < 18 && me.canSee(d.entity)) this.scare(me, from, 12)
      }
      drop(this.people, dead)
      drop(this.animals, dead)
      const hunter = d.killer === null ? undefined : this.ai.mind(this.ai.ownerOf(d.killer))
      if (hunter?.spec.hunts?.includes(dead.team)) {
        const meal = dead.at.clone()
        for (const m of hunter.squad?.members ?? [hunter]) m.note('meal', meal, 40)
      }
    })
  }
}

function drop<T>(list: T[], item: T) {
  const i = list.indexOf(item)
  if (i >= 0) list.splice(i, 1)
}
