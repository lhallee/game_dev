import {
  defineComponent,
  type Entity,
  type Game,
  hashString,
  type Impact,
  Order,
  Player,
  Transform,
  at as transformAt,
  tune,
} from '@gf/core'
import {
  Breakable,
  blueprint,
  type DestructionService,
  Layer,
  type PhysicsService,
  type StaticHandle,
  type StructurePlan,
} from '@gf/physics'
import type { Model } from '@gf/procgen'
import { type Matrix4, Quaternion, Vector3 } from 'three'
import type { LandService } from '../module.ts'
import type { Bridge, Roads } from '../survey/index.ts'
import { type Effects, type Hearth, Hearths } from './hearths.ts'
import type { Towns } from './land.ts'
import { type TownPool, townPool } from './pool.ts'
import { gap, nearest } from './shapes.ts'
import { breakPlan, modelKey, type PropModel, propKey, type Sketch, sketch, sketchProp } from './sketch.ts'
import { lotMatrix, type Pose, placeCollider, poseOf } from './stand.ts'
import type { HouseModel, Lot, TownPlan, TownProp } from './types.ts'
import type { Crowd, TownView } from './view.ts'

const feel = tune('towns', {
  /** Meters from the camera at which buildings appear. */
  far: 1100,
  /** Meters from the camera within which a building is drawn on its own, with every detail. */
  near: 80,
  /** Meters from the camera at which fences and yards appear. */
  yards: 140,
  /** Meters of solid walls and fences around each player. */
  solid: 54,
  /** Meters around each player within which buildings are ready to break. Bigger blasts reach further ones too. */
  brittle: 32,
  /** Chimneys that smoke at once, hearths that burn, and lamps that light up their surroundings after dark. */
  smoke: 8,
  fires: 4,
  lamps: 5,
})

/** Marks the entity of a building that stands nearby. Queries that hit a wall report it. */
export const TownBuilding = defineComponent('TownBuilding', () => ({
  /** The id of its lot, as in `towns.lot(id)`. */
  lot: '',
  role: 'home',
  style: '',
}))

/** Meters per side of the squares that share instanced buildings, and of those that share yard props. */
const [QUARTER, YARD] = [192, 56]
/** Within this many meters of the camera the land has its final shape. Fences placed from further away are placed again. */
const NEAR = 50
/** Meters around the player and the camera within which bridges are built. Looking for them reads the land in detail. */
const BRIDGES = 360
/** Props as tall or long as a house, which are seen from as far. */
const LARGE = new Set(['palisade', 'rampart', 'bridge'])
/** An impact weaker than this leaves buildings alone. */
const TAP = 8

interface House {
  lot: Lot
  form: Sketch
  key: string
  /** Middle of the footprint, and how far its corners are from there. */
  x: number
  z: number
  size: number
  quarter: Quarter
  entity: Entity | null
  /** Drawn on its own instead of with its quarter. */
  own: boolean
  /** It has been damaged, so nothing else can stand in for it. */
  broken: boolean
  solids: StaticHandle[] | null
}
/** Copies of one model in one quarter. */
interface Block {
  model: HouseModel | PropModel
  houses: House[]
  walls: TownProp[]
  crowd: Crowd | null
  /** Not drawn yet. */
  stale: boolean
  /** Placed while the land there was still coarse. */
  rough: boolean
}
interface Quarter {
  x: number
  y: number
  z: number
  /** Buildings and wall sections by model. */
  sets: Map<string, Block>
}
interface Yard {
  x: number
  z: number
  props: TownProp[]
  keys: Map<string, PropModel>
  poses: (Pose | null)[]
  solids: (StaticHandle[] | null)[]
  object: ReturnType<TownView['yard']> | null
  /** Built while the land there was still coarse. */
  rough: boolean
}
interface Town {
  plan: TownPlan
  houses: House[]
  quarters: Quarter[]
  yards: Yard[]
}

/**
 * Towns around the player, as the `towns` service: buildings, fences, and
 * yards to look at and bump into, smoke from the chimneys, and light after
 * dark. The plans come from the land: see `withTowns`.
 */
export class TownField {
  readonly stats = { towns: 0, buildings: 0, loading: 0 }
  private readonly game: Game
  private readonly land: LandService
  private readonly source: Towns
  private readonly view: TownView | null
  private readonly physics: PhysicsService | null
  private readonly pool: TownPool
  private readonly towns = new Map<string, Town>()
  private readonly houses = new Map<string, House>()
  /** Lots that have been damaged, near or far. */
  private readonly broken = new Set<string>()
  private readonly models = new Map<string, Model>()
  private readonly making = new Set<string>()
  /** How each model comes apart, and for which ones the work that takes has been started and finished. */
  private readonly plans = new Map<string, StructurePlan>()
  private readonly begun = new WeakSet<StructurePlan>()
  private readonly foreseen = new WeakSet<StructurePlan>()
  /** Models that could not be made. */
  private readonly lost = new Set<string>()
  private readonly tracked = new Set<Vector3 | Entity>()
  private readonly offs: (() => void)[] = []
  private hearths: Hearths | null = null
  /** Where towns were last asked for, and whether the answer is still on its way. */
  private asked: Vector3[] = []
  private heard = -1
  private asking = 0
  private wanted = 0
  private nextBreakable = 0
  private nextGlow = 0

  constructor(game: Game, land: LandService, source: Towns, view: TownView | null) {
    this.game = game
    this.land = land
    this.source = source
    this.view = view
    this.physics = game.maybe('physics') ?? null
    this.pool = townPool()
    this.offs.push(
      game.system('update', Order.update.world + 2, 'towns', () => this.update(2)),
      // After the ground is solid and before anyone moves.
      game.system('fixed', Order.fixed.intent - 9, 'towns:solid', () => this.solidify(160)),
      // Before anything else hears of it, so that what was scenery a moment ago can break.
      game.events.tap((name, payload) => name === 'world:impact' && this.brace(payload as Impact)),
      game.events.on('structure:break', ({ structure: s }) => {
        const h = s.id.startsWith('town:') ? this.houses.get(s.id.slice(5)) : undefined
        if (!h || h.broken) return
        h.broken = true
        this.broken.add(h.lot.id)
      }),
      game.events.on('structure:repair', ({ structure: s, done }) => {
        const h = done && s.id.startsWith('town:') ? this.houses.get(s.id.slice(5)) : undefined
        if (!h || s.active) return
        h.broken = false
        this.broken.delete(h.lot.id)
      }),
    )
    const remember = (ids: readonly string[]) => {
      this.broken.clear()
      for (const id of ids) this.broken.add(id)
      for (const h of this.houses.values()) h.broken = this.broken.has(h.lot.id)
    }
    game.saves.register({ key: 'towns', version: 1, save: () => [...this.broken], load: remember, reset: () => remember([]) })
  }

  // --- for games ---

  /** How much of what's around has been built, 0..1. For loading screens. */
  get progress(): number {
    if (this.asking || !this.asked.length) return 0
    return this.wanted === 0 ? 1 : 1 - Math.min(1, this.stats.loading / this.wanted)
  }

  /** Build everything around the camera and the players without waiting for frames. For loading screens, after `land.settled()`. */
  async settled(): Promise<void> {
    const start = performance.now()
    for (;;) {
      this.nextBreakable = 0
      this.update(60)
      this.solidify(Number.POSITIVE_INFINITY)
      if (!this.asking && this.stats.loading === 0) return
      if (performance.now() - start > 120_000) {
        console.warn(`Towns: still waiting for ${this.stats.loading} buildings and yards. Showing what there is.`)
        return
      }
      await new Promise((r) => setTimeout(r, 2))
    }
  }

  /** Where someone stands who has just stepped out of a building, facing the street. Works before the town has loaded. */
  async standAt(lotId: string): Promise<{ position: Vector3; yaw: number } | null> {
    const lot = await this.source.lot(lotId)
    if (!lot) return null
    const [dx, dz] = [lot.way.x - lot.door.x, lot.way.z - lot.door.z]
    const d = gap(dx, dz)
    const k = d > 0 ? Math.min(0.5, d / 2) / d : 0
    const [x, z] = [lot.door.x + dx * k, lot.door.z + dz * k]
    const y = this.land.heightAt(x, z)
    return { position: new Vector3(x, Number.isNaN(y) ? lot.y : y, z), yaw: lot.yaw }
  }

  /** The plan a building belongs to, and its entity while it stands nearby. */
  building(lotId: string): { lot: Lot; entity: Entity | null } | null {
    const h = this.houses.get(lotId)
    return h ? { lot: h.lot, entity: h.entity } : null
  }

  /** Keep walls solid around something other than a player. Returns a function that stops. */
  track(target: Vector3 | Entity): () => void {
    this.tracked.add(target)
    return () => this.tracked.delete(target)
  }

  // --- what's around ---

  /** Where the players and everyone tracked are. The list is used again, so don't keep it. */
  private points(): readonly Vector3[] {
    const { world } = this.game
    const { bodies } = this
    bodies.length = 0
    world.each([Player, Transform], (_e, _p, t) => bodies.push(t.position))
    for (const t of this.tracked) {
      const at = t instanceof Vector3 ? t : world.get(t, Transform)?.position
      if (at) bodies.push(at)
    }
    return bodies
  }
  private readonly bodies: Vector3[] = []

  private ask(eyes: readonly Vector3[]) {
    const { version } = this.source
    const still = eyes.length <= this.asked.length && eyes.every((e) => this.asked.some((a) => gap(a.x - e.x, a.z - e.z) < 60))
    if (this.asking || (still && version === this.heard)) return
    // A town that was added may have taken another's place.
    const changed = version !== this.heard
    this.heard = version
    this.asked = eyes.map((e) => e.clone())
    this.asking++
    const reach = this.view ? feel.far * this.view.reach : feel.solid * 2 + 60
    const { roads } = this.land.source as { roads?: Roads }
    const over = Math.min(reach, BRIDGES)
    Promise.all([
      Promise.all(eyes.map((e) => this.source.near(e.x - reach, e.z - reach, e.x + reach, e.z + reach))),
      Promise.all(eyes.map((e) => roads?.bridges(e.x - over, e.z - over, e.x + over, e.z + over) ?? [])),
    ]).then(
      ([towns, bridges]) => {
        this.asking--
        const plans = new Map([...towns.flat(), ...bridges.flat().map(bridgePlan)].map((p) => [p.site.id, p]))
        for (const [id, t] of this.towns) {
          const { bounds: b } = t.plan
          // Those just behind stay a little longer, for when someone turns back.
          if (
            !plans.has(id) &&
            (changed ||
              this.asked.every((e) => gap(Math.max(b[0] - e.x, 0, e.x - b[2]), Math.max(b[1] - e.z, 0, e.z - b[3])) > reach + 200))
          )
            this.leave(id, t)
        }
        for (const [id, plan] of plans) if (!this.towns.has(id)) this.arrive(id, plan)
      },
      (e) => {
        this.asking--
        // The land will have the same trouble, and say so. Try again after moving on.
        console.warn('Towns could not be looked up here.', e)
      },
    )
  }

  private arrive(id: string, plan: TownPlan) {
    const quarters = new Map<string, Quarter>()
    const yards = new Map<string, Yard>()
    const quarterAt = (x: number, z: number, y: number) => {
      const [i, j] = [Math.floor(x / QUARTER), Math.floor(z / QUARTER)]
      let q = quarters.get(`${i},${j}`)
      if (!q) quarters.set(`${i},${j}`, (q = { x: (i + 0.5) * QUARTER, y, z: (j + 0.5) * QUARTER, sets: new Map() }))
      return q
    }
    const setOf = (q: Quarter, key: string, model: HouseModel | PropModel) => {
      let s = q.sets.get(key)
      if (!s) q.sets.set(key, (s = { crowd: null, model, houses: [], walls: [], stale: true, rough: false }))
      return s
    }
    const town: Town = { plan, houses: [], quarters: [], yards: [] }
    for (const lot of plan.lots) {
      const form = sketch(lot.model)
      const key = modelKey(lot.model)
      const [cx, cz] = [(lot.box[0] + lot.box[2]) / 2, (lot.box[1] + lot.box[3]) / 2]
      const [sin, cos] = [Math.sin(lot.yaw), Math.cos(lot.yaw)]
      const h: House = {
        lot,
        form,
        key,
        x: lot.x + cx * cos + cz * sin,
        z: lot.z - cx * sin + cz * cos,
        size: gap(lot.width, lot.depth) / 2,
        quarter: quarterAt(lot.x, lot.z, lot.y),
        entity: null,
        own: false,
        broken: this.broken.has(lot.id),
        solids: null,
      }
      setOf(h.quarter, key, lot.model).houses.push(h)
      town.houses.push(h)
      this.houses.set(lot.id, h)
    }
    for (const p of plan.props) {
      const key = `prop:${propKey(p)}`
      if (LARGE.has(p.prop)) setOf(quarterAt(p.x, p.z, p.y ?? plan.lots[0]?.y ?? 0), key, p).walls.push(p)
      const [i, j] = [Math.floor(p.x / YARD), Math.floor(p.z / YARD)]
      let y = yards.get(`${i},${j}`)
      if (!y)
        yards.set(
          `${i},${j}`,
          (y = { x: (i + 0.5) * YARD, z: (j + 0.5) * YARD, props: [], keys: new Map(), poses: [], solids: [], object: null, rough: false }),
        )
      y.props.push(p)
      y.keys.set(key, p)
    }
    town.quarters.push(...quarters.values())
    town.yards.push(...yards.values())
    this.towns.set(id, town)
  }

  private leave(id: string, t: Town) {
    for (const h of t.houses) {
      // The crowd it would go back to is leaving too.
      h.own = false
      this.retire(h)
      this.soften(h)
      this.houses.delete(h.lot.id)
    }
    for (const q of t.quarters) for (const s of q.sets.values()) s.crowd?.dispose()
    for (const y of t.yards) this.clearYard(y)
    this.towns.delete(id)
    // Models nobody else uses go too.
    const used = new Set<string>()
    for (const o of this.towns.values()) {
      for (const h of o.houses) used.add(h.key)
      for (const y of o.yards) for (const k of y.keys.keys()) used.add(k)
    }
    for (const [key, m] of this.models)
      if (!used.has(key)) {
        this.models.delete(key)
        this.plans.delete(key)
        m.geometry.dispose()
        for (const l of m.lods) l.geometry.dispose()
      }
  }

  // --- every frame ---

  private update(budget: number) {
    const bodies = this.points()
    const eye = this.view?.eye ?? null
    this.ask(eye ? [eye, ...bodies] : bodies)
    if (!this.towns.size) {
      this.stats.towns = this.stats.buildings = this.stats.loading = this.wanted = 0
      this.hearths?.clear()
      return
    }
    const until = performance.now() + budget
    const time = () => performance.now() < until
    const wants = new Map<string, { distance: number; make: () => Promise<Model> }>()
    /** The model if it's here. If not, asks for it. */
    const model = (key: string, m: HouseModel | PropModel, distance: number) => {
      const have = this.models.get(key)
      if (have || !this.view) return have ?? null
      const w = wants.get(key)
      if (!w) wants.set(key, { distance, make: () => ('style' in m ? this.pool.house(m) : this.pool.prop(m)) })
      else w.distance = Math.min(w.distance, distance)
      return null
    }
    let [wanted, waiting, buildings] = [0, 0, 0]
    const reach = this.view?.reach ?? 1

    for (const t of this.towns.values()) {
      for (const h of t.houses) {
        const slack = h.entity === null ? 1 : 1.12
        const far = eye ? gap(h.x - eye.x, h.z - eye.z) : Infinity
        const close = far < feel.near * reach * slack || nearest(bodies, h.x, h.z) < feel.solid * slack
        if (!close && !h.broken) {
          if (h.entity !== null && !this.structure(h)?.active) this.retire(h)
          continue
        }
        if (h.broken && far > feel.far * reach && !close) continue
        this.enter(h)
        buildings++
        if (this.view && !h.own && !this.lost.has(h.key)) {
          wanted++
          const m = model(h.key, h.lot.model, far * 0.5)
          if (!m || !time() || !this.standAlone(h)) waiting++
        }
        if (h.broken && !this.structure(h) && !this.shatterable(h)) waiting++
      }
      if (!this.view || !eye) continue
      for (const q of t.quarters) {
        const d = gap(Math.max(0, Math.abs(q.x - eye.x) - QUARTER / 2), Math.max(0, Math.abs(q.z - eye.z) - QUARTER / 2))
        const seen = d < feel.far * reach
        for (const [key, s] of q.sets) {
          // Walls stood on land that was still coarse, if they were far away.
          if (seen && (s.stale || (s.rough && d < NEAR)) && !this.lost.has(key)) {
            wanted++
            if (!model(key, s.model, d) || !time() || !this.regroup(q, key)) waiting++
            else s.rough = s.walls.length > 0 && d >= NEAR
          }
          if (!s.crowd) continue
          s.crowd.group.visible = seen
          if (seen) s.crowd.look(Math.max(d, 1))
        }
      }
      for (const y of t.yards) {
        const d = gap(y.x - eye.x, y.z - eye.z)
        if (d > feel.yards * reach * (y.object ? 1.3 : 1)) {
          if (y.object) this.clearYard(y, false)
          continue
        }
        if (y.object && !(y.rough && d < NEAR)) continue
        wanted++
        let ready = true
        for (const [key, m] of y.keys) if (!model(key, m, d + 20) && !this.lost.has(key)) ready = false
        if (!ready || !time() || !this.furnish(y, d)) waiting++
      }
    }
    this.fetch(wants)
    waiting += this.readyToBreak(bodies, time)
    if (this.view) this.glow(this.view)
    this.stats.towns = this.towns.size
    this.stats.buildings = buildings
    this.stats.loading = waiting
    // Remember the most there was to do, so that progress runs from nothing to all of it.
    this.wanted = waiting === 0 ? 0 : Math.max(this.wanted, waiting, wanted)
  }

  private fetch(wants: Map<string, { distance: number; make: () => Promise<Model> }>) {
    const queue = [...wants].filter(([key]) => !this.making.has(key) && !this.lost.has(key)).sort((a, b) => a[1].distance - b[1].distance)
    for (const [key, { make }] of queue) {
      if (this.making.size >= 4) return
      this.making.add(key)
      make()
        .then(async (m) => {
          await this.view?.compile(m)
          this.models.set(key, m)
        })
        .catch((e) => {
          this.lost.add(key)
          console.error(`Towns will do without a model that could not be made: ${key}`, e)
        })
        .finally(() => this.making.delete(key))
    }
  }

  /** Draw a quarter's buildings of one model again, without those that are drawn on their own. */
  private regroup(q: Quarter, key: string): boolean {
    const [s, m] = [q.sets.get(key), this.models.get(key)]
    if (!s || !m || !this.view) return false
    const matrices: Matrix4[] = []
    const add = (at: Matrix4) => {
      at.elements[12] -= q.x
      at.elements[13] -= q.y
      at.elements[14] -= q.z
      matrices.push(at)
    }
    for (const h of s.houses) if (!h.own) add(lotMatrix(h.lot))
    for (const w of s.walls) {
      const pose = poseOf(w, (x, z) => this.land.heightAt(x, z))
      if (!pose) return false
      add(pose.matrix)
    }
    s.crowd ??= this.view.crowd(m, s.walls.length ? 0 : 1, q.x, q.y, q.z)
    s.crowd.fill(matrices)
    s.stale = false
    return true
  }

  private furnish(y: Yard, distance: number): boolean {
    if (!this.view) return false
    const sets = new Map<string, { model: Model; matrices: Matrix4[] }>()
    const ground = this.land.heightAt(y.x, y.z)
    if (Number.isNaN(ground)) return false
    for (const [i, p] of y.props.entries()) {
      const pose = poseOf(p, (x, z) => this.land.heightAt(x, z))
      if (!pose) return false
      y.poses[i] = pose
      const key = `prop:${propKey(p)}`
      const model = this.models.get(key)
      if (!model || LARGE.has(p.prop)) continue
      let s = sets.get(key)
      if (!s) sets.set(key, (s = { model, matrices: [] }))
      const at = pose.matrix.clone()
      at.elements[12] -= y.x
      at.elements[13] -= ground
      at.elements[14] -= y.z
      s.matrices.push(at)
    }
    if (y.object) this.view.drop(y.object)
    y.object = this.view.yard([...sets.values()], y.x, ground, y.z)
    y.rough = distance >= NEAR
    return true
  }
  private clearYard(y: Yard, solids = true) {
    if (y.object) this.view?.drop(y.object)
    y.object = null
    if (!solids) return
    for (const s of y.solids) for (const h of s ?? []) h.remove()
    y.solids.length = 0
  }

  /** Someone's near enough to touch it. */
  private enter(h: House): Entity {
    const { lot } = h
    h.entity ??= this.game.world.spawn(
      transformAt(lot.x, lot.y, lot.z, lot.yaw),
      TownBuilding({ lot: lot.id, role: lot.role, style: lot.model.style }),
    )
    return h.entity
  }
  /** Draw it on its own from now on, if its model is here. */
  private standAlone(h: House): boolean {
    const m = this.models.get(h.key)
    if (!m || !this.view) return false
    if (!h.own) {
      h.own = true
      this.view.attach(this.enter(h), m)
      this.regroup(h.quarter, h.key)
    }
    return true
  }
  /** Back into the crowd. */
  private retire(h: House) {
    if (h.entity === null) return
    if (h.own) {
      h.own = false
      this.regroup(h.quarter, h.key)
    }
    this.game.world.destroy(h.entity)
    h.entity = null
    // Its walls named an entity that's gone.
    this.soften(h)
  }

  // --- solid walls ---

  private soften(h: House) {
    for (const s of h.solids ?? []) s.remove()
    h.solids = null
  }

  /**
   * Walls and fences near the players, up to a number of new ones per step.
   * They turn solid long before anyone gets there, so ten looks a second are
   * enough, unless there's more to do or someone was put down somewhere else.
   */
  private solidify(most: number) {
    const { physics } = this
    if (!physics || !this.towns.size) return
    const bodies = this.points()
    const { looked } = this
    const calm = bodies.length === looked.length && bodies.every((b, i) => gap(b.x - looked[i].x, b.z - looked[i].z) < 2)
    if (calm && ++this.sinceLook < 6) return
    this.sinceLook = 0
    looked.length = bodies.length
    for (let i = 0; i < bodies.length; i++) (looked[i] ??= new Vector3()).copy(bodies[i])
    let left = most
    for (const t of this.towns.values()) {
      for (const h of t.houses) {
        const d = nearest(bodies, h.x, h.z) - h.size
        if (h.solids) {
          if (d > feel.solid * 1.15) this.soften(h)
          continue
        }
        // Nobody walks through a wall because of a budget.
        if (d > feel.solid || h.entity === null || (left <= 0 && d > 10) || this.structure(h)) continue
        const at = { position: new Vector3(h.lot.x, h.lot.y, h.lot.z), quaternion: new Quaternion().setFromAxisAngle(UP, h.lot.yaw) }
        h.solids = this.enclose(h.form, at, h.entity)
        left -= h.solids.length
      }
      for (const y of t.yards) {
        const near = nearest(bodies, y.x, y.z) - YARD * 0.71
        if (near > feel.solid * 1.2) {
          if (y.solids.length) {
            for (const s of y.solids) for (const o of s ?? []) o.remove()
            y.solids.length = 0
          }
          continue
        }
        for (let i = 0; i < y.props.length; i++) {
          if (y.solids[i]) continue
          const p = y.props[i]
          const d = nearest(bodies, p.x, p.z)
          if (d > feel.solid * 0.7 || (left <= 0 && d > 8)) continue
          const pose = poseOf(p, (x, z) => this.land.heightAt(x, z))
          if (!pose) continue
          y.solids[i] = this.enclose(sketchProp(p), pose)
          left -= (y.solids[i] as StaticHandle[]).length
        }
      }
    }
    if (left <= 0) this.sinceLook = 6
  }
  private readonly looked: Vector3[] = []
  private sinceLook = 6
  private enclose(form: Sketch, at: { position: Vector3; quaternion: Quaternion; stretch?: number }, entity?: Entity): StaticHandle[] {
    return form.colliders.map((c) => {
      const { shape, position, quaternion, surface } = placeCollider(c, at)
      return (this.physics as PhysicsService).addStatic(shape, position, quaternion, { layer: Layer.static, surface, entity })
    })
  }

  // --- breaking ---

  private get destruction(): DestructionService | null {
    return this.game.maybe('destruction') ?? null
  }
  private structure(h: House) {
    return h.entity === null ? undefined : this.game.world.get(h.entity, Breakable)?.structure
  }

  /** Let a building come apart. It needs the full model for that, so it says no while that's still being made. */
  private shatterable(h: House): boolean {
    const { destruction: d } = this
    if (!d) return true
    if (this.view && !this.standAlone(h)) return false
    const plan = this.view ? this.models.get(h.key)?.plan : (this.plans.get(h.key) ?? breakPlan(h.lot.model))
    if (!plan) return false
    this.plans.set(h.key, plan)
    const entity = this.enter(h)
    this.soften(h)
    const id = `town:${h.lot.id}`
    const seed = hashString(h.lot.id)
    const { position, quaternion } = this.game.world.need(entity, Transform)
    const structure = d.add({ plan, position, quaternion, id, seed, entity })
    this.game.world.add(entity, Breakable({ plan, id, seed, structure }))
    return true
  }

  /**
   * Get the nearest buildings ready to break, a little per frame. The first of
   * its kind takes far longer than the rest, so that begins as soon as there's
   * one in sight. Returns how many are left.
   */
  private readyToBreak(bodies: readonly Vector3[], time: () => boolean): number {
    if (!this.destruction || !this.view) return 0
    const kinds = new Map<StructurePlan, number>()
    let [left, least] = [0, Infinity]
    let nearest: House | null = null
    for (const t of this.towns.values())
      for (const h of t.houses) {
        if (h.entity === null) continue
        let d = Infinity
        for (const b of bodies) d = Math.min(d, gap(b.x - h.x, b.z - h.z) - h.size)
        const s = this.structure(h)
        if (s) {
          if (d > feel.brittle * 1.4 && !s.active && !h.broken) this.game.world.remove(h.entity, Breakable)
          continue
        }
        const plan = this.models.get(h.key)?.plan
        if (!plan || d > feel.near * 1.5) continue
        if (!this.foreseen.has(plan)) kinds.set(plan, Math.min(d, kinds.get(plan) ?? Infinity))
        else if (h.own && d <= feel.brittle) {
          left++
          if (d >= least) continue
          least = d
          nearest = h
        }
      }
    const [first] = [...kinds].sort((a, b) => a[1] - b[1])
    if (first) while (!this.foresee(first[0]) && time());
    const now = performance.now()
    if (nearest && now >= this.nextBreakable) {
      this.nextBreakable = now + 250
      if (this.shatterable(nearest)) left--
    }
    return left + kinds.size
  }
  /** Work out some more of how a model comes apart. True when that's all known. */
  private foresee(plan: StructurePlan): boolean {
    const b = blueprint(plan)
    if (!this.begun.has(plan)) this.begun.add(plan)
    // Reading the blocks makes them.
    else if (b.blocks.length >= 0 && b.prepare(6)) this.foreseen.add(plan)
    return this.foreseen.has(plan)
  }

  /** A blow is about to land. Whatever it reaches has to be able to feel it. */
  private brace(i: Impact) {
    if (i.power < TAP || !this.destruction) return
    for (const t of this.towns.values()) {
      const { bounds: b } = t.plan
      if (i.at.x + i.radius < b[0] || i.at.x - i.radius > b[2] || i.at.z + i.radius < b[1] || i.at.z - i.radius > b[3]) continue
      for (const h of t.houses)
        if (!this.structure(h) && gap(h.x - i.at.x, h.z - i.at.z) < h.size + i.radius && i.at.y - i.radius < h.lot.y + h.form.height)
          this.shatterable(h)
    }
  }

  // --- smoke, fire, and light ---

  /** What's near enough to be seen smoking or shining. */
  private *lit(eye: Vector3): Generator<Hearth> {
    for (const t of this.towns.values()) {
      for (const h of t.houses)
        if (!h.broken && gap(h.x - eye.x, h.z - eye.z) < 250) {
          const { id, x, y, z, yaw } = h.lot
          const quaternion = new Quaternion().setFromAxisAngle(UP, yaw)
          yield { id, position: new Vector3(x, y, z), quaternion, anchors: h.form.anchors, walls: h.lot.box }
        }
      for (const y of t.yards) {
        if (!y.object || gap(y.x - eye.x, y.z - eye.z) > 110) continue
        for (const [i, p] of y.props.entries()) {
          const [pose, { anchors }] = [y.poses[i], sketchProp(p)]
          if (pose && anchors.length)
            yield { id: `${p.prop}@${p.x},${p.z}`, position: pose.position, quaternion: pose.quaternion, anchors, walls: null }
        }
      }
    }
  }
  private glow({ eye, dark }: TownView) {
    const now = performance.now()
    if (now < this.nextGlow) return
    this.nextGlow = now + 400
    const vfx = this.game.maybe('vfx' as never) as Effects | undefined
    if (vfx) this.hearths ??= new Hearths(vfx)
    this.hearths?.update(eye, dark, this.lit(eye), feel)
  }

  dispose() {
    for (const off of this.offs) off()
    this.hearths?.clear()
    for (const [id, t] of [...this.towns]) this.leave(id, t)
  }
}

const UP = new Vector3(0, 1, 0)

/** A bridge stands on its own, like a town of one thing. */
function bridgePlan(b: Bridge): TownPlan {
  // Bridges of about the same length share a model.
  const span = Math.ceil(b.length * 2) / 2
  const r = span / 2
  return {
    site: { id: `bridge:${b.id}`, x: b.x, z: b.z, radius: r, style: [] },
    bounds: [b.x - r, b.z - r, b.x + r, b.z + r],
    radius: r,
    housed: 1,
    square: null,
    streets: [],
    lots: [],
    props: [{ prop: 'bridge', variant: b.kind, x: b.x, y: b.y, z: b.z, yaw: b.yaw, seed: hashString(b.id) % 3, span }],
    gardens: [],
    fields: [],
    walls: [],
    green: null,
  }
}
