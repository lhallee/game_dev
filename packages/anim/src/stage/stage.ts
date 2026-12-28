import { clamp, type Entity, type Game, hash01, hypot, Player, Transform, tune } from '@gf/core'
import { Motor, type MotorData } from '@gf/movement'
import { type RenderService, windAtCpu } from '@gf/render'
import type { Object3D } from 'three'
import { Vector3 } from 'three'
import { holdOf, holds } from '../clip/swing.ts'
import { lens } from '../look/materials.ts'
import { fillOrder } from '../look/person.ts'
import { isCreature, type LookDef, lookId, looks } from '../looks.ts'
import type { Playing } from '../play/animator.ts'
import { inHand } from '../play/carry.ts'
import { type CastLike, castCue, type WardLike } from '../play/casting.ts'
import { type MoveState, moveState } from '../play/locomotion.ts'
import type { Ending, Performer, Surroundings } from '../play/performer.ts'
import { type ToolDef, tools } from '../play/tools.ts'
import { Armory, type Arms } from './armory.ts'
import { Look, type LookData } from './look.ts'
import { buildAll, findLook, isBuilt, perform } from './make.ts'
import { Trip } from './trip.ts'

/** How much is spent on bodies, by how far away they are. Distances in meters. */
export const detail = tune('anim.detail', {
  /** Closer than this, a body gets its best model, feet on the ground, and swinging cloth. */
  near: 13,
  /** Beyond this, only the simplest model. */
  far: 30,
  /** At most this many bodies have swinging cloth at once: the nearest ones. */
  cloth: 7,
  /** Beyond these, a body is posed every 2nd, 4th, and 8th frame. */
  half: 17,
  quarter: 36,
  eighth: 70,
})
export const nerves = tune('anim.nerves', {
  /** Seconds someone stays ready to fight after the last blow. */
  ready: 5,
  /** Meters within which people notice the player passing by. */
  notice: 4.5,
  /** Brightness of the flash when a blow lands. */
  flash: 0.75,
  /** Seconds without danger until a weapon is put away. */
  calm: 3,
  /** Meters within which someone who means harm makes a person reach for their weapon. */
  danger: 26,
})

/** When a weapon is out: by itself whenever there's danger, always, or only once it's used. */
export type Bearing = 'auto' | 'ready' | 'rest'
/** Ways of getting around that need both hands. */
const HANDS_FULL = new Set(['climb', 'swim', 'glide', 'locked'])

/** One entity's body, and what is known about its state of mind. */
export interface Body {
  readonly entity: Entity
  look: LookData
  /** What it was built from, to notice changes. */
  built: string
  performer: Performer | null
  /** Set by hand, or null to follow the look. */
  ending: Ending | null
  readonly was: Vector3
  /** For entities that nothing moves by the rules of `Motor`. */
  readonly state: MoveState
  /** Seconds that have passed since it was last posed. */
  owed: number
  readonly turn: number
  fresh: boolean
  /** Of its `Transform`, when it was last posed. */
  cuts: number
  hidden: boolean
  distance: number
  /** On its way with a clip that goes somewhere. */
  trip: Trip | null
  /** What it's working with, for as long as it plays the clip that needs it. */
  tool: { def: ToolDef; playing: Playing; object: Object3D; off: () => void } | null

  /** Seconds since it last fought. */
  fought: number
  foe: Entity | null
  locked: Entity | null
  mood: string
  casting: boolean
  dead: boolean
  /** Moveset its hands are ready for. */
  arms: string
  /** How it bears its weapon, and whether it has been asked to put it away. */
  bearing: Bearing
  putAway: boolean
  /** Seconds since there was danger, and whether someone nearby means it harm. */
  calm: number
  wary: boolean
  /** Where it looks when nobody has said. */
  readonly gaze: Vector3
  gazing: number
  gazeFor: number
}

const DOWN = new Vector3(0, -1, 0)
const v = new Vector3()
const n = new Vector3()
const forward = new Vector3()

/** Neighbors this package can do without. */
interface Neighbors {
  physics?: { raycast(from: Vector3, dir: Vector3, max: number): { point: Vector3; normal: Vector3 } | null }
  land?: { heightAt(x: number, z: number): number; normalAt(x: number, z: number, out?: Vector3): Vector3 }
  magic?: { casts: Map<Entity, CastLike>; constructs: WardLike[] }
  combat?: { movesOf(e: Entity): Arms }
}

/** Everybody on stage. */
export class Stage {
  readonly game: Game
  private drawing: RenderService | undefined
  readonly bodies = new Map<Entity, Body>()
  private readonly armory: Armory | null
  /** What each entity fights with, also for those that have no body yet. */
  private readonly owned = new Map<Entity, { kind: string; objects: (Object3D | null)[] }>()
  private readonly waiting: Body[] = []
  private readonly near: Body[] = []
  private frame = 0
  /** Milliseconds spent on the last frame, for the profiler and tests. */
  cost = 0

  /** Without an armory, nobody is given a weapon that they weren't handed. */
  constructor(game: Game, armory: Armory | null = new Armory(game)) {
    this.game = game
    this.armory = armory
    const { world } = game
    world.onAdd(Look, (e, look) => this.enter(e, look))
    world.onRemove(Look, (e) => this.leave(e))
    world.onRemove(Transform, (e) => this.owned.delete(e))
  }

  /** Undefined in tests and tools that draw nothing. */
  get render(): RenderService | undefined {
    this.drawing ??= this.game.maybe('render')
    return this.drawing
  }
  clearLens(meters: number) {
    lens.value = meters
  }
  private neighbor<K extends keyof Neighbors>(name: K): Neighbors[K] {
    return this.game.maybe(name as never) as Neighbors[K]
  }

  // --- who is here ---------------------------------------------------------------

  private enter(e: Entity, look: LookData) {
    const seed = hash01(e, 7)
    const b: Body = {
      entity: e,
      look,
      built: '',
      performer: null,
      ending: null,
      was: new Vector3(Number.NaN, 0, 0),
      state: moveState(),
      owed: 0,
      turn: e % 8,
      fresh: true,
      cuts: 0,
      hidden: false,
      distance: 0,
      trip: null,
      tool: null,
      fought: Number.POSITIVE_INFINITY,
      foe: null,
      locked: null,
      mood: 'calm',
      casting: false,
      dead: false,
      arms: '',
      bearing: 'auto',
      putAway: false,
      calm: Number.POSITIVE_INFINITY,
      wary: false,
      gaze: new Vector3(),
      gazing: 0,
      gazeFor: seed * 3,
    }
    this.bodies.set(e, b)
    this.waiting.push(b)
  }

  private leave(e: Entity) {
    const b = this.bodies.get(e)
    if (!b) return
    this.bodies.delete(e)
    const i = this.waiting.indexOf(b)
    if (i >= 0) this.waiting.splice(i, 1)
    this.strike(b)
  }

  /** Take a body off the stage. */
  private strike(b: Body) {
    b.performer?.object.removeFromParent()
    b.performer?.dispose()
    b.performer = null
    b.trip = null
  }

  /** Make the body now. */
  build(b: Body): Performer | null {
    if (!this.render) return null
    const i = this.waiting.indexOf(b)
    if (i >= 0) this.waiting.splice(i, 1)
    this.strike(b)
    b.built = this.nameOf(b.look)
    const def = findLook(b.look.id)
    if (isCreature(def) && (def.plan === 'none' || (def.drawnBy && this.game.maybe(def.drawnBy as never)))) return null
    const p = perform(def, { look: b.look.id, seed: b.entity * 7919 + 13, scale: b.look.scale, squash: b.look.squash })
    b.performer = p
    b.ending ??= isCreature(def) ? (def.death ?? null) : null
    b.fresh = true
    b.owed = 0
    p.onEvent = (name) => this.announce(b, p, name)
    this.arm(b, p)
    const t = this.game.world.get(b.entity, Transform)
    if (t) {
      p.position.copy(t.viewPosition)
      p.yaw = 2 * Math.atan2(t.viewQuaternion.y, t.viewQuaternion.w)
      p.place()
    }
    p.feel(FEELINGS[b.mood] ?? 'neutral')
    this.render.add(p.object)
    return p
  }
  private nameOf(l: LookData) {
    return `${l.id}|${l.scale}`
  }

  /** Bodies wait their turn, so that a crowd arriving never stops the game. */
  private construct() {
    const t0 = performance.now()
    while (this.waiting.length > 0) {
      // Copies of what is already built cost little. Something new takes a while, so only one of those.
      const ready = this.waiting.findIndex((b) => isBuilt(findLook(b.look.id)))
      const b = this.waiting[Math.max(0, ready)]
      this.build(b)
      if (ready < 0 || performance.now() - t0 > 4) return
    }
    // Simpler models for the distance can wait for a calm moment.
    if (this.frame % 20 === 0) fillOrder()
  }

  // --- service --------------------------------------------------------------------

  of(e: Entity): Performer | undefined {
    const b = this.bodies.get(e)
    return b?.performer ?? undefined
  }
  has(id: string) {
    return looks.has(id)
  }
  dress(e: Entity, look: string | LookDef, o: { scale?: number; death?: Ending } = {}): Performer | undefined {
    const { world } = this.game
    if (!world.exists(e)) return undefined
    const id = typeof look === 'string' ? look : lookId(look)
    const now = world.get(e, Look)
    const scale = o.scale ?? (now?.id === id ? now.scale : 1)
    if (now) {
      now.id = id
      now.scale = scale
    } else world.add(e, Look({ id, scale }))
    const b = this.bodies.get(e)
    if (!b) return undefined
    if (o.death) b.ending = o.death
    if (b.performer && b.built === this.nameOf(b.look)) return b.performer
    return this.build(b) ?? undefined
  }
  wield(e: Entity, kind: string, objects: (Object3D | null)[]) {
    if (objects.length === 0) objects = this.weaponsFor(e, kind)
    this.owned.set(e, { kind, objects })
    const b = this.bodies.get(e)
    if (!b) return
    b.arms = kind
    if (b.performer) this.arm(b, b.performer)
  }
  bear(e: Entity, how: Bearing) {
    const b = this.bodies.get(e)
    if (!b || b.bearing === how) return
    b.bearing = how
    b.putAway = how === 'rest'
  }
  /** Someone begins to do something. If that takes a tool, they have it in their hands until they stop. */
  busy(e: Entity, playing: Playing | null) {
    const b = this.bodies.get(e)
    const p = b?.performer
    if (!b || !p) return
    const def = playing ? tools.get(playing.clip.name) : undefined
    if (b.tool && b.tool.def === def && playing) {
      b.tool.playing = playing
      return
    }
    this.putDown(b)
    const object = def && this.holding(b, p) === 'nothing' ? this.armory?.tool(def, b.entity) : null
    if (!def || !playing || !object) return
    b.tool = { def, playing, object, off: p.attach(object, def.in ?? 'handR') }
  }
  private putDown(b: Body) {
    b.tool?.off()
    b.tool = null
  }
  private arm(b: Body, p: Performer) {
    const held = this.owned.get(b.entity)
    if (!held) return
    const { kind, objects } = held
    const def = findLook(b.look.id)
    // Nobody arrives in the middle of drawing a sword.
    if (b.fresh) p.carry(b.bearing === 'ready' || (b.bearing === 'auto' && b.calm < nerves.calm) ? 'ready' : 'rest', true)
    const other = !isCreature(def) && objects.length === 1 && objects[0] ? def.offhand : undefined
    p.wield(this.stanceOf(b.entity, kind), ...objects, ...(other ? [this.armory?.named(other) ?? null] : []))
  }
  /** What an entity fights with, if it fights. */
  private movesOf(e: Entity): Arms | null {
    const combat = this.neighbor('combat')
    if (!combat || !this.game.world.exists(e) || !('Fighter' in this.game.world.inspect(e))) return null
    return combat.movesOf(e)
  }
  /** Nobody said what goes with these moves, so make something that fits. */
  private weaponsFor(e: Entity, kind: string): (Object3D | null)[] {
    const m = this.movesOf(e)
    return m?.id === kind ? (this.armory?.take(m) ?? []) : []
  }
  /** Movesets with their own timing still hold the weapon the way the original does. */
  private stanceOf(e: Entity, kind: string): string {
    if (holds.has(kind)) return kind
    const m = this.movesOf(e)
    if (m && (m.id === kind || m.base === kind) && holds.has(m.base)) return m.base
    if (m && holds.has(m.weapon.type)) return m.weapon.type
    return kind
  }

  async prepare(ids: string[]) {
    if (!this.render) return
    const shown: Performer[] = []
    for (const id of new Set(ids)) {
      const def = findLook(id)
      if (isCreature(def) && def.plan === 'none') continue
      buildAll(def)
      shown.push(perform(def))
      // Let the loading screen move between two of these.
      await new Promise((done) => setTimeout(done))
    }
    for (const p of shown) p.update(1 / 60)
    await this.render.warm(shown.map((p) => p.object))
    for (const p of shown) p.dispose()
  }

  private announce(b: Body, p: Performer, name: string) {
    if (b.distance > 40 || b.hidden) return
    const foot = name.startsWith('step-') ? name.slice(5) : null
    if (foot) p.socket(foot === 'left' ? 'footL' : foot === 'right' ? 'footR' : foot, v)
    else p.socket('handR', v)
    this.game.events.emit('anim:moment', { entity: b.entity, name, at: v.clone() })
  }

  // --- each frame --------------------------------------------------------------------

  private readonly around: Surroundings = {}
  private readonly wind = (x: number, z: number, out: { x: number; z: number }) => {
    windAtCpu((this.drawing as RenderService).environment, x, z, n)
    out.x = n.x
    out.z = n.z
  }
  private readonly ray = (x: number, y: number, z: number, out: { y: number; nx: number; ny: number; nz: number }) => {
    const hit = this.neighbor('physics')?.raycast(n.set(x, y, z), DOWN, 1.6)
    if (!hit) return this.terrain(x, y, z, out)
    out.y = hit.point.y
    out.nx = hit.normal.x
    out.ny = hit.normal.y
    out.nz = hit.normal.z
    return true
  }
  private readonly terrain = (x: number, y: number, z: number, out: { y: number; nx: number; ny: number; nz: number }) => {
    const land = this.neighbor('land')
    const h = land?.heightAt(x, z)
    // Indoors and on bridges, the land is somewhere below the floor.
    if (h === undefined || !Number.isFinite(h) || Math.abs(h - y) > 1.6) return false
    land?.normalAt(x, z, n)
    out.y = h
    out.nx = n.x
    out.ny = n.y
    out.nz = n.z
    return true
  }

  update(dt: number) {
    const { render } = this
    if (!render) return
    const t0 = performance.now()
    this.construct()
    this.frame++
    const { world } = this.game
    const eye = render.view.position
    forward.set(0, 0, -1).applyQuaternion(render.view.quaternion)
    // Half the diagonal of the picture, as a slope.
    const wide = Math.tan((render.view.fov * Math.PI) / 360) * hypot(1, render.camera.aspect || 1.78)

    // Swinging cloth goes to the nearest few.
    this.near.length = 0
    for (const b of this.bodies.values()) {
      const t = world.get(b.entity, Transform)
      if (!t) continue
      b.distance = b.look.hidden ? Number.POSITIVE_INFINITY : t.viewPosition.distanceTo(eye) / Math.max(0.6, b.look.scale)
      if (b.distance < detail.near) this.near.push(b)
    }
    this.near.sort((a, b) => a.distance - b.distance)
    const cut = this.near.length > detail.cloth ? this.near[detail.cloth].distance : Number.POSITIVE_INFINITY

    for (const b of this.bodies.values()) {
      if (b.built && b.built !== this.nameOf(b.look)) this.build(b)
      const p = b.performer
      const t = world.get(b.entity, Transform)
      if (!p || !t) continue
      const m = world.get(b.entity, Motor)
      const at = t.viewPosition
      const step = b.was.distanceTo(at)
      const speed = m ? m.velocity.length() : b.state.velocity.length()
      if (b.fresh || !(step < 2.5 + speed * dt * 3)) {
        b.fresh = false
        b.was.copy(at)
        p.position.copy(at)
        p.yaw = 2 * Math.atan2(t.viewQuaternion.y, t.viewQuaternion.w)
        p.teleported()
      } else if (b.cuts !== t.cuts) p.teleported(true)
      b.cuts = t.cuts
      if (!m) this.follow(b, at, dt)
      b.was.copy(at)
      p.position.copy(at)
      p.yaw = 2 * Math.atan2(t.viewQuaternion.y, t.viewQuaternion.w)

      const { hidden } = b.look
      p.object.visible = !hidden && p.shown > 0.001
      p.crowded =
        b.distance < 4 &&
        v
          .copy(at)
          .setY(at.y + p.height * 0.62)
          .distanceTo(eye) <
          lens.value * 1.1
      const player = world.has(b.entity, Player)
      if (hidden !== b.hidden) {
        b.hidden = hidden
        if (!hidden) p.teleported()
      }
      // Spells and trails still start at an unseen player's hands.
      if (hidden && !player) continue

      const level = hidden || b.distance >= cut ? 1 : b.distance < detail.near ? 0 : b.distance < detail.far ? 1 : 2
      p.setLevel(level)
      p.squash = b.look.squash
      b.owed += dt
      let every = b.distance < detail.half || player ? 1 : b.distance < detail.quarter ? 2 : b.distance < detail.eighth ? 4 : 8
      if (!hidden && b.distance > 7) {
        v.subVectors(at, eye)
        const along = v.dot(forward)
        const off = Math.sqrt(Math.max(0, v.lengthSq() - along * along))
        const r = p.height * 1.2
        if (along < -r || off > along * wide + r * 1.8) every = Math.min(8, every * 4)
      }
      if (every > 1 && (this.frame + b.turn) % every !== 0) {
        p.place()
        continue
      }
      this.think(b, p, m, b.owed)
      const { around } = this
      around.state = m ?? b.state
      around.ground = level === 0 ? this.ray : level === 1 ? this.terrain : null
      around.wind = this.wind
      p.update(b.owed, around)
      if (p.trip === (b.trip?.playing ?? null)) b.trip?.posed(b.owed)
      else b.trip = p.trip && new Trip(p.trip, p.stride, t.position, m?.yaw ?? p.yaw)
      b.owed = 0
    }
    this.cost = performance.now() - t0
  }

  /** Before each step of movement: some clips take their body along. */
  carry(dt: number) {
    const { world } = this.game
    for (const { trip, entity } of this.bodies.values()) {
      const t = trip && world.get(entity, Transform)
      if (t) trip.step(dt, t, world.get(entity, Motor))
    }
  }

  /** Work out how something moves from where it has been. */
  private follow(b: Body, at: Vector3, dt: number) {
    const { state } = b
    if (dt <= 0) return
    v.subVectors(at, b.was).multiplyScalar(1 / dt)
    state.velocity.lerp(v, 1 - 0.5 ** (dt / 0.06))
    state.modeTime += dt
  }

  // --- a mind of its own ------------------------------------------------------------------

  private think(b: Body, p: Performer, m: MotorData | undefined, dt: number) {
    b.fought += dt
    if ((this.frame + b.turn * 5) % 24 < Math.max(1, dt * 60)) this.check(b, p)
    const armed = b.arms !== '' && b.arms !== 'unarmed'
    p.alert =
      !b.dead && (b.fought < nerves.ready || b.wary || b.locked !== null || (armed && (b.mood === 'alert' || b.mood === 'searching')))
    if (armed && !b.dead) this.reachFor(b, p, m, dt)
    if (b.tool) {
      if (b.tool.playing.ended) this.putDown(b)
      else b.tool.object.visible = p.shown > 0.5 && !p.crowded
    }
    if (b.casting) this.cast(b, p)
    if (b.distance < detail.far) this.watch(b, p, m, dt)
  }

  /** Weapons come out when there is danger and go back when it has passed. */
  private reachFor(b: Body, p: Performer, m: MotorData | undefined, dt: number) {
    b.calm = p.alert ? 0 : b.calm + dt
    if (m && HANDS_FULL.has(m.mode) && b.fought > 1) return p.carry('stowed', true)
    if (b.bearing === 'ready' || (b.bearing === 'auto' && p.alert)) p.carry('ready')
    else if (b.putAway || p.carrying === 'stowed' || (b.bearing === 'auto' && b.calm > nerves.calm && !b.casting)) p.carry('rest')
    if (p.carrying === 'rest') b.putAway = false
  }

  /** Slow checks: enemies close by, weapons changing hands, and the dead getting up. */
  private check(b: Body, p: Performer) {
    b.wary = false
    if (b.arms !== '' && b.arms !== 'unarmed')
      for (const o of this.bodies.values()) {
        if (o.foe !== b.entity || o.dead || o.was.distanceTo(b.was) > nerves.danger) continue
        if (o.fought < nerves.ready || o.mood === 'alert') {
          b.wary = true
          break
        }
      }
    const c = this.condition(b.entity)
    if (b.dead && c && !c.dead) {
      b.dead = false
      b.fought = Number.POSITIVE_INFINITY
      p.revive()
    }
    // Nobody has given it a weapon, but the rules say it has one.
    const moves = this.armory && this.movesOf(b.entity)
    if (moves && b.arms !== moves.id && this.owned.get(b.entity)?.kind !== moves.id) this.wield(b.entity, moves.id, [])
  }
  condition(e: Entity): { dead: boolean; hitstun: number; staggered: number; height: number } | undefined {
    return this.game.world.inspect(e).Combatant as { dead: boolean; hitstun: number; staggered: number; height: number } | undefined
  }

  /** What its hands are full with. */
  private holding(b: Body, p: Performer) {
    const hold = holdOf(b.arms === '' ? 'unarmed' : this.stanceOf(b.entity, b.arms))
    if (hold.grip === 'fists' || !inHand(p.carrying, hold)) return 'nothing'
    return hold.grip === 'pole' ? 'staff' : 'weapon'
  }

  private cast(b: Body, p: Performer) {
    const magic = this.neighbor('magic')
    const c = magic?.casts.get(b.entity)
    const ward = magic?.constructs.find((x) => x.kind === 'ward' && x.owner === b.entity && !x.done && !x.o?.fixed)
    const cue = castCue(c, ward, this.holding(b, p))
    p.cast(cue)
    if (!cue) {
      b.casting = false
      p.aimAt(null)
      return
    }
    // The chest turns to the target once the magic has somewhere to go.
    p.aimAt(c && c.phase !== 'recover' ? c.direction : null)
  }

  /** Eyes go to whoever matters. */
  private watch(b: Body, p: Performer, m: MotorData | undefined, dt: number) {
    const { world } = this.game
    const player = world.has(b.entity, Player)
    const target = b.locked ?? (b.fought < 3 || b.mood === 'alert' ? b.foe : null)
    if (target !== null && this.head(target, b.gaze)) {
      p.glance(b.gaze, 1)
      return
    }
    if (player && m) {
      // The hero looks a little toward where the camera points.
      const l = m.intent.look
      const ahead = -l.x * Math.sin(p.yaw) - l.z * Math.cos(p.yaw)
      if (ahead < -0.1) p.glance(null)
      else {
        b.gaze.copy(l).multiplyScalar(8).add(p.position)
        b.gaze.y += p.height * 0.92
        p.glance(b.gaze, 0.4)
      }
      return
    }
    // People look up at someone passing close by, then go back to their own business.
    b.gazeFor -= dt
    if (b.gazing > 0) {
      b.gazing -= dt
      const who = world.first(Player, Transform)
      if (who === undefined || b.gazing <= 0 || !this.head(who, b.gaze) || !this.before(p, b.gaze, -0.1)) {
        b.gazing = 0
        b.gazeFor = 3 + 5 * hash01(b.entity, this.frame)
        p.glance(null)
      } else p.glance(b.gaze, 0.85)
      return
    }
    if (b.gazeFor > 0 || b.dead) return
    b.gazeFor = 0.4
    const who = world.first(Player, Transform)
    if (who === undefined || who === b.entity || !this.head(who, b.gaze)) return
    if (b.gaze.distanceTo(p.position) < nerves.notice + p.height && this.before(p, b.gaze, 0.25))
      b.gazing = 1.6 + 2.6 * hash01(b.entity, this.frame, 3)
  }
  private before(p: Performer, at: Vector3, limit: number) {
    v.subVectors(at, p.position).setY(0).normalize()
    return -v.x * Math.sin(p.yaw) - v.z * Math.cos(p.yaw) > limit
  }
  /** Where someone's eyes are. */
  head(e: Entity, out: Vector3): boolean {
    const p = this.of(e)
    if (p) {
      p.socket('eyes', out)
      return true
    }
    const t = this.game.world.get(e, Transform)
    if (!t) return false
    out.copy(t.viewPosition)
    out.y += clamp((this.game.world.get(e, Motor)?.height ?? this.condition(e)?.height ?? 1.75) * 0.92, 0.1, 12)
    return true
  }

  dispose() {
    for (const b of [...this.bodies.values()]) this.strike(b)
    this.bodies.clear()
    this.waiting.length = 0
  }
}

/** Faces for the moods of the AI. */
export const FEELINGS: Record<string, string> = { calm: 'neutral', suspicious: 'wary', searching: 'wary', alert: 'focused' }
