import RAPIER from '@dimforge/rapier3d-compat'
import {
  defineComponent,
  type Element,
  type Entity,
  Game,
  type GameModule,
  hash01,
  hashInt,
  hashString,
  hypot,
  type Impact,
  MemoryStorage,
  Order,
  Transform,
  tune,
} from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { Field, type FieldOptions, type Movable, type ReleaseOptions } from './destruction-fields.ts'
import { Repair, type RepairOptions } from './destruction-repair.ts'
import { boundsOf, type Cell, type ConvexSolid, clip, fracture, INNER } from './fracture.ts'
import { Layer } from './layers.ts'
import { materialOf, volumeOf } from './props.ts'
import { Body, type BodyData, type BodyPart, describe, type PhysicsService, physicsModule, type Shape } from './service.ts'
import { type Bond, Structure, type StructureNode, type StructureOptions } from './structure.ts'
import { towerPlan } from './structure-build.ts'
import { Cluster } from './structure-cluster.ts'
import { materialStrength } from './structure-materials.ts'
import type { StructureMaterial, StructurePlan } from './structure-types.ts'

declare module '@gf/core' {
  interface ServiceMap {
    destruction: DestructionService
  }
  interface GameEvents {
    /** A breakable structure exists. `entity` is what it was made from, if anything. */
    'structure:add': { structure: Structure; entity: Entity | null }
    'structure:remove': { structure: Structure }
    /** Parts came loose, reported once for each blow or stage of a collapse. `energy` is in joules. */
    'structure:break': { structure: Structure; at: Vector3; count: number; mass: number; energy: number; material: StructureMaterial }
    /** Joints are giving way under the weight above. A warning that more is about to come down. */
    'structure:strain': { structure: Structure; at: Vector3; material: StructureMaterial }
    /** Less than half of it still stands. */
    'structure:ruined': { structure: Structure; entity: Entity | null; source: Entity | null }
    'structure:repair': { structure: Structure; done: boolean }
    /** A repaired part snapped into place. */
    'structure:mend': { structure: Structure; at: Vector3; material: StructureMaterial; size: number }
    /** Something heavy landed or was struck. `speed` is how fast the two came together. */
    'debris:hit': { at: Vector3; normal: Vector3; speed: number; mass: number; size: number; material: StructureMaterial; against: string }
    /** A blade passed through the world: a disc at `at` facing `normal`, `extent` meters across its radius. Ropes part, and grass falls. */
    'world:cut': { at: Vector3; normal: Vector3; extent: number; source: Entity | null }
    /** Bits too small to track. Draw them as particles. `volume` is their total, in cubic meters. */
    'debris:bits': { at: Vector3; velocity: Vector3; count: number; volume: number; spread: number; material: StructureMaterial }
  }
}

export interface DestructionLimits {
  /** Rigid bodies in motion at once. */
  bodies: number
  /** Bodies created in one step. The rest wait for the next step, a sixtieth of a second later. */
  births: number
  /** Chunks cut in one step. */
  cells: number
  /** Pieces left lying around. The oldest small ones sink away first. */
  rubble: number
  /** Chunks of a barrel-sized object smaller than this many cubic meters are only particles. For a tower it's several times more. */
  smallest: number
  /** Solver iterations per step for finding overloaded joints. */
  solve: number
}

export const destructionLimits: Record<string, DestructionLimits> = {
  low: { bodies: 90, births: 12, cells: 22, rubble: 220, smallest: 0.003, solve: 5 },
  medium: { bodies: 160, births: 18, cells: 34, rubble: 420, smallest: 0.0016, solve: 7 },
  high: { bodies: 260, births: 26, cells: 50, rubble: 760, smallest: 0.001, solve: 9 },
  ultra: { bodies: 400, births: 40, cells: 80, rubble: 1200, smallest: 0.0006, solve: 12 },
}

const feel = tune('destruction', {
  /** Multiplies the strength of everything. */
  strength: 1,
  /** How strongly weight brings down damaged buildings. 0 leaves anything still connected standing. */
  weight: 1,
  /** How much a landing breaks up what fell. */
  crash: 1,
  /** How fast chunks scatter from a break, as a share of the blow. */
  scatter: 0.3,
  /** Multiplies the damage falling pieces do to characters. 0 turns it off. */
  hurt: 1,
})

/**
 * Lets an entity break.
 *
 * On its own, with a plan whose pieces are anchored, it's a building. Together
 * with a `Body` it's a loose object, such as a barrel or a cart, that stays a
 * single rigid body until something hits it hard enough.
 */
export interface BreakableData {
  /** Without a plan, the entity's own shape shatters as one solid. */
  plan: StructurePlan | null
  /** What a planless object is made of. */
  material: StructureMaterial
  /** Stable name, so that saves remember it. */
  id: string
  seed: number
  /** Multiplies the strength of its joints. */
  strength: number
  /** For loose objects: the speed of a blow that breaks it, in m/s. A drop from 2 meters lands at about 7. */
  toughness: number
  /** @internal */
  structure: Structure | null
}
export const Breakable = defineComponent<BreakableData>('Breakable', () => ({
  plan: null,
  material: 'wood',
  id: '',
  seed: 0,
  strength: 1,
  toughness: 9,
  structure: null,
}))

/** What a collider belongs to: one part, or a whole block of pieces. */
interface Owner {
  structure: Structure
  /** The node, or -1 for a block. */
  index: number
  /** The block, or -1 for a single part. */
  block: number
}

interface Crash {
  a: StructureNode | null
  b: StructureNode | null
  /** The loose entities involved, if either side is one. */
  ea: Entity | null
  eb: Entity | null
  at: Vector3
  /** From a to b. */
  normal: Vector3
  speed: number
  /** Infinity for things that don't move. */
  ma: number
  mb: number
  /** How fast the loose entity was going before they met. */
  was: Vector3 | null
  /** What each side is made of where they met. */
  surfaces: [string, string]
}

/** All the joints between two slabs. They open together. */
interface Seam {
  key: number
  bonds: Bond[]
  energy: number
  area: number
  /** Newtons it takes to pull it open. */
  pull: number
  /** Meters from the blow. */
  far: number
}

/** What the service keeps track of for each structure. */
interface Frailty {
  /** Standing chunks that still need collision. */
  bare: StructureNode[]
  /** Parts that were hit since support was last checked. */
  kicked: StructureNode[]
  /** The load on its joints has changed. */
  check: boolean
  quiet: boolean
  ruined: boolean
  /** It has no foundation, like a barrel or a cart. */
  loose: boolean
  /** Seconds since the last of it was gone. */
  over: number
}
const frailty = (loose: boolean, ruined = false): Frailty => ({ bare: [], kicked: [], check: false, quiet: true, ruined, loose, over: 0 })

interface SavedStructure {
  /** Pieces no longer standing. */
  out: number[]
  /** Whole pieces lying around: piece, position, orientation. */
  rubble: number[][]
}

const V0 = new Vector3()
const v1 = new Vector3()
const v2 = new Vector3()
const v3 = new Vector3()
// `pieceAt` runs inside other people's queries, so it keeps its own.
const probe = new Vector3()
const inside = new Vector3()
const facing = new Quaternion()
const q1 = new Quaternion()
const BINS = 24
/** Mass per square meter that stops about two thirds of a blast: a meter of stone. */
const COVER = 2600
const flammable = (m: StructureMaterial) => materialStrength[m].burns > 0.2

/** A loose entity as a force field sees it. */
class LooseBody implements Movable {
  readonly entity: Entity
  readonly data: BodyData
  readonly center = new Vector3()
  readonly velocity = new Vector3()
  readonly spin = new Vector3()
  readonly seat = { ring: 0, radius: 1, tilt: 0, speed: 1, since: 0 }
  mass = 1
  radius = 0.5
  field: Movable['field'] = null
  source: Entity | null = null
  thrown = 0
  constructor(entity: Entity, data: BodyData) {
    this.entity = entity
    this.data = data
    this.radius = Math.cbrt(volumeOf(data.shape)) * 0.8
  }
  get alive() {
    return this.data.rigid !== null
  }
  get body() {
    return this.data.rigid as RAPIER.RigidBody
  }
  sync(p: PhysicsService) {
    const b = this.data.rigid
    if (!b) return
    this.mass = b.mass()
    p.absolute(b.worldCom(v1), this.center)
    b.linvel(this.velocity)
    b.angvel(this.spin)
  }
  setVelocity(v: Vector3) {
    this.velocity.copy(v)
    this.data.velocity.copy(v)
    this.data.rigid?.setLinvel(v, true)
  }
  setSpin(v: Vector3) {
    this.spin.copy(v)
    this.data.rigid?.setAngvel(v, true)
  }
}

/**
 * Breaks buildings and props, moves the pieces, and puts them back.
 *
 * It listens for `world:impact`, so spells and weapons don't need to know it
 * exists. Everything happens in fixed steps from seeds, so the same blow
 * always breaks the same way.
 */
export class DestructionService {
  readonly structures = new Set<Structure>()
  /** Everything that is falling, flying, or held in the air. */
  readonly clusters: Cluster[] = []
  /** Pieces at rest away from home, oldest first. */
  readonly rubble = new Set<StructureNode>()
  readonly fields: Field[] = []
  readonly repairs: Repair[] = []
  /** Pieces on fire. */
  readonly burning = new Set<StructureNode>()
  limits: DestructionLimits
  /** Seconds of simulation so far. */
  time = 0

  /** @internal */
  readonly game: Game
  /** @internal */
  readonly physics: PhysicsService
  private readonly resting = new Set<Cluster>()
  private readonly busy = new Set<Structure>()
  private readonly owners = new Map<number, Owner>()
  /** Blocks that lost their shared collider since the last step. */
  private readonly opened: { s: Structure; k: number }[] = []
  private readonly loose = new Map<Entity, LooseBody>()
  private readonly byEntity = new Map<Entity, Structure>()
  private readonly saved = new Map<string, SavedStructure>()
  private readonly preparing: Structure[] = []
  /** What the last step's contacts did. Dealt with right before the next step. */
  private readonly touched: number[] = []
  private readonly crashes: Crash[] = []
  private readonly laden = new Set<Owner>()
  /** When something loose last knocked a part free, in seconds. */
  private readonly shoved = new WeakMap<StructureNode, number>()
  private readonly shield = new Float64Array(BINS)
  private readonly chilled = new Set<StructureNode>()
  private readonly frail = new WeakMap<Structure, Frailty>()
  private readonly struck = new Map<Entity, number>()
  /** Newtons pressing on parts, summed since the last look, and the parts known to carry something. */
  private readonly borne = new Map<StructureNode, number>()
  private readonly bearing = new Set<StructureNode>()
  private crushing: StructureNode[] = []
  private ticks = 0
  private births = 0
  private cells = 0
  private flames = 0
  private shake = 0
  private readonly shakeAt = new Vector3()

  constructor(game: Game, physics: PhysicsService, limits: DestructionLimits) {
    this.game = game
    this.physics = physics
    this.limits = limits
    this.births = limits.births
    this.cells = limits.cells
  }

  get gravity(): number {
    return -this.physics.world.gravity.y
  }

  // --- structures ---

  /** Make something breakable. Buildings get their collision from the plan. */
  add(o: StructureOptions): Structure {
    const s = new Structure({
      ...o,
      strength: (o.strength ?? 1) * feel.strength,
      seed: o.seed || (o.id ? hashString(o.id) : hashInt(Math.round(o.position.x * 8), Math.round(o.position.z * 8))),
    })
    this.structures.add(s)
    this.frail.set(s, frailty(!s.plan.pieces.some((p) => p.anchored)))
    if (s.entity !== null) this.byEntity.set(s.entity, s)
    this.enclose(s)
    if (!s.blueprint.ready) this.preparing.push(s)
    this.game.events.emit('structure:add', { structure: s, entity: s.entity })
    const saved = s.id ? this.saved.get(s.id) : undefined
    if (saved) this.applySaved(s, saved)
    return s
  }

  /** Take a structure and all its pieces out of the world. If it has an id, its damage is remembered in case it returns. */
  remove(s: Structure) {
    if (!this.structures.delete(s)) return
    if (s.id && s.active) this.saved.set(s.id, this.record(s))
    for (const r of this.repairs.slice()) if (r.structure === s) this.repairs.splice(this.repairs.indexOf(r), 1)
    this.clear(s)
    this.expose(s)
    this.forget(s)
    this.busy.delete(s)
    if (s.entity !== null) this.byEntity.delete(s.entity)
    this.game.events.emit('structure:remove', { structure: s })
  }

  /** Take away every body and every piece of rubble that belongs to a structure, and stop anything still coming down. */
  private clear(s: Structure) {
    this.calm(s)
    for (const o of this.laden) if (o.structure === s) this.laden.delete(o)
    const { crashes } = this
    for (let i = crashes.length - 1; i >= 0; i--) if (crashes[i].a?.structure === s || crashes[i].b?.structure === s) crashes.splice(i, 1)
    for (const c of [...this.clusters, ...this.resting]) if (c.structure === s) this.dissolve(c)
    for (const n of this.rubble) if (n.structure === s) this.rubble.delete(n)
  }
  private forget(s: Structure) {
    for (const n of s.nodes) {
      this.burning.delete(n)
      this.chilled.delete(n)
      this.borne.delete(n)
      this.bearing.delete(n)
    }
  }

  /** The structure that belongs to an entity, or that has this id. */
  find(who: Entity | string): Structure | undefined {
    if (typeof who === 'number') return this.byEntity.get(who)
    for (const s of this.structures) if (s.id === who) return s
    return undefined
  }

  // --- what spells and weapons call ---

  /**
   * Start a force field: a singularity, tornado, gust, and so on. Move it with
   * `field.move`, and end it with `field.release({ at, speed })` to throw
   * everything it holds, or `field.stop()` to drop it.
   */
  field(o: FieldOptions): Field {
    const f = new Field(this, { seed: this.fields.length + 1, ...o })
    this.fields.push(f)
    return f
  }

  /** Tear up to `count` pieces loose around a point and hold them in the air. Returns the field that holds them. */
  grab(at: Vector3, radius: number, count: number, o: Partial<FieldOptions> = {}): Field {
    const near = this.nodesNear(at, radius)
      .filter((n) => n.position.distanceTo(at) - n.radius < radius && n.mass <= (o.maxMass ?? 2500))
      .sort((a, b) => a.position.distanceToSquared(at) - b.position.distanceToSquared(at) || a.id - b.id)
      .slice(0, count)
    const f = this.field({
      kind: 'attract',
      at,
      radius: Math.max(radius, 3) * 1.5,
      orbit: Math.max(1.2, radius * 0.5),
      pull: 0,
      hold: count,
      ...o,
    })
    for (const n of near) this.tear(n, v3.subVectors(at, n.position).setLength(3).setY(4), o.source ?? null)
    return f
  }

  /** Throw everything every singularity holds. Returns how many pieces were sent flying. */
  throwAll(direction: Vector3, speed = 38, o: Omit<ReleaseOptions, 'direction' | 'speed'> = {}): number {
    let n = 0
    for (const f of this.fields.slice())
      if (f.kind === 'attract' || f.kind === 'levitate' || f.kind === 'freeze') n += f.release({ direction, speed, ...o })
    return n
  }

  /**
   * Slice through everything a blade touches: a disc at `point`, facing
   * `normal`, `extent` meters across its radius. What was held up only by the
   * cut slides off along it.
   */
  cut(point: Vector3, normal: Vector3, extent: number, o: { slide?: number; source?: Entity | null } = {}): number {
    const { slide = 1.6, source = null } = o
    const n = normal.clone().normalize()
    this.game.events.emit('world:cut', { at: point.clone(), normal: n, extent, source })
    let made = 0
    const slope = v1.copy(n).multiplyScalar(-n.y)
    slope.y += 1
    // Downhill along the cut. A level cut slides the way the blade tips.
    const down = slope.lengthSq() > 1e-4 ? slope.normalize().negate().clone() : new Vector3(1, 0, 0).cross(n).normalize()
    for (const s of this.structures) {
      if (s.middle.distanceTo(point) > s.reach + extent) continue
      this.wake(s)
      const before = s.nodes.length
      for (let i = 0; i < before; i++) {
        const node = s.nodes[i]
        if (node.state !== 'home' && node.state !== 'moving') continue
        const side = v2.subVectors(node.position, point).dot(n)
        if (v3.copy(v2).addScaledVector(n, -side).length() > extent + node.radius) continue
        if (Math.abs(side) < node.radius) made += this.sliceNode(node, point, n)
      }
      const smooth = this.time + SLIDE
      // Whatever still spans the cut lets go of the other side.
      let split = false
      for (const b of s.bonds) {
        if (b.broken || b.a.state !== b.b.state || (b.a.state !== 'home' && b.a.state !== 'moving')) continue
        const sa = v2.subVectors(b.a.position, point).dot(n)
        const sb = v2.subVectors(b.b.position, point).dot(n)
        if (sa > 0 === sb > 0) continue
        const mid = v3.addVectors(b.a.position, b.b.position).multiplyScalar(0.5).sub(point)
        if (mid.addScaledVector(n, -mid.dot(n)).length() > extent) continue
        s.breakBond(b)
        b.a.slick = b.b.slick = smooth
        if (b.a.cluster) b.a.cluster.dirty = true
        split = true
      }
      if (split) {
        const f = this.state(s)
        for (const node of s.nodes) {
          if (node.state !== 'home' || v2.subVectors(node.position, point).dot(n) * Math.sign(n.y || 1) <= 0) continue
          node.kick.copy(down).multiplyScalar(slide)
          node.source = source
          f.kicked.push(node)
        }
        this.stir(s)
        this.game.events.emit('structure:break', {
          structure: s,
          at: point.clone(),
          count: made,
          mass: 0,
          energy: 2e4,
          material: s.nodes[0].material,
        })
      }
    }
    return made
  }

  /** Break an entity to pieces: a prop with a `Body`, or everything within reach of `at` on a building. */
  shatter(e: Entity, at?: Vector3, o: { speed?: number; source?: Entity | null } = {}): Structure | null {
    const { speed = 14, source = null } = o
    const s = this.byEntity.get(e)
    if (s) {
      const p = at ?? s.middle
      this.blast(s, { at: p, radius: Math.min(s.reach, 3), power: speed * 2, element: 'physical', source: source ?? undefined })
      return s
    }
    const body = this.game.world.get(e, Body)
    if (!body?.rigid) return null
    return this.breakBody(e, body, at ?? null, speed, source)
  }

  /** Put a structure back together: every piece flies home and joins up again. */
  repair(s: Structure, o: RepairOptions = {}): Repair | null {
    const going = this.repairs.find((r) => r.structure === s)
    if (going) return going
    if (!s.active) return null
    const r = new Repair(this, s, o)
    this.repairs.push(r)
    this.game.events.emit('structure:repair', { structure: s, done: false })
    return r
  }

  /** Break something at once, without an impact event. Other systems won't hear about it. */
  impact(i: Impact) {
    this.pushBodies(i)
    // A slab that came to rest in one piece reacts as one piece.
    for (const c of [...this.resting]) if (c.nodes.length > 1 && c.center.distanceTo(i.at) < i.radius + c.radius) this.rouse(c)
    for (const s of this.structures) if (s.middle.distanceTo(i.at) < s.reach + i.radius) this.blast(s, i)
    this.disturb(i)
  }

  /** @internal While a singularity holds something, it passes through its neighbors in the ring. */
  hush(m: Movable, on: boolean) {
    if (!(m instanceof Cluster)) return
    for (const n of m.nodes) {
      const col = m.structure.colliders[n.id]
      if (col) this.physics.setLayer(col, on ? Layer.crumb : layerOf(n))
    }
  }
  /** @internal Turn a held piece to dust that streams toward a point. Returns false for things that aren't debris. */
  consume(m: Movable, to: Vector3): boolean {
    if (!(m instanceof Cluster) || m.nodes.length > 1) return false
    const [n] = m.nodes
    const v = to.clone().sub(m.center).multiplyScalar(1.6)
    this.dissolve(m)
    this.crumble(n, v)
    return true
  }

  // --- queries ---

  /** Everything loose near a point that a field can move. */
  movables(at: Vector3, radius: number): Movable[] {
    const list: Movable[] = []
    for (const c of this.clusters) if (c.center.distanceTo(at) < radius + c.radius) list.push(c)
    for (const e of this.game.world.query(Body, Transform)) {
      const data = this.game.world.need(e, Body)
      if (data.type !== 'dynamic' || !data.rigid || this.game.world.need(e, Transform).position.distanceTo(at) > radius + 1) continue
      let l = this.loose.get(e)
      if (!l || l.data !== data) this.loose.set(e, (l = new LooseBody(e, data)))
      l.sync(this.physics)
      list.push(l)
    }
    return list
  }

  /** Parts near a point that something could pull loose: standing, lying around, or bonded to something larger in the air. */
  nodesNear(at: Vector3, radius: number): StructureNode[] {
    const out: StructureNode[] = []
    for (const s of this.structures) {
      if (s.middle.distanceTo(at) > s.reach + radius) continue
      this.wake(s)
      for (const n of s.nodes) if (n.state === 'home' && n.position.distanceTo(at) < radius + n.radius) out.push(n)
    }
    for (const n of this.rubble) if (n.position.distanceTo(at) < radius + n.radius) out.push(n)
    for (const c of this.clusters) if (c.nodes.length > 1 && c.center.distanceTo(at) < radius + c.radius) out.push(...c.nodes)
    return out
  }

  /** Bodies in motion, pieces lying around, and structures still coming down. For debugging and budgets. */
  stats() {
    return { bodies: this.clusters.length, rubble: this.rubble.size, busy: this.busy.size, structures: this.structures.size }
  }

  // --- the step ---

  /**
   * @internal Right before the solver: break what landed hard in its last step,
   * and decide what comes loose in this one.
   *
   * Every collider that debris adds or takes away changes here, because the
   * solver sorts them all in as it starts. Anywhere else, the next question to
   * physics would have to sort them in first, which costs nearly a whole step.
   */
  before(dt: number) {
    this.landed(dt)
    this.time += dt
    this.births = this.limits.births
    this.cells = this.limits.cells
    this.prepare()
    for (const f of this.fields.slice()) {
      f.step(dt)
      if (!f.alive) this.fields.splice(this.fields.indexOf(f), 1)
    }
    for (const r of this.repairs.slice()) {
      if (r.step(dt)) this.repairs.splice(this.repairs.indexOf(r), 1)
    }
    this.ticks++
    if (this.ticks % WEIGH_EVERY === 0) {
      this.bear()
      for (const c of this.clusters) if (c.nodes.length > 8) this.strain(c)
    }
    const share = Math.max(3, Math.round(this.limits.solve / Math.max(1, this.busy.size)))
    for (const s of this.busy) {
      const f = this.state(s)
      if (this.repairs.some((r) => r.structure === s)) continue
      if (s.dirty) this.resolve(s)
      else if (f.check && feel.weight > 0) {
        if ((s.stress as NonNullable<Structure['stress']>).solve(share)) this.overload(s)
      } else this.busy.delete(s)
    }
    for (const c of this.clusters.slice()) if (c.dirty && c.alive) this.regroup(c)
    let form = FORM
    for (const c of this.clusters) if (c.forming && form > 0) form -= this.form(c, form)
    for (let k = 0; k < 2 && this.crushing.length; k++) this.crush(this.crushing.shift() as StructureNode)
    this.elements(dt)
    this.separate()
  }

  /** @internal Between the solver and everyone else: note what hit what, then where things ended up. */
  stepped() {
    this.note()
    for (const c of this.clusters) c.read(this.physics)
  }

  /** Break what landed hard, and retire what came to rest. */
  private landed(dt: number) {
    const { crashes, laden } = this
    for (const { structure, block } of laden) this.open(structure, block)
    laden.clear()
    // Hardest first, so that the budget goes to the blows people notice.
    crashes.sort((a, b) => b.speed * Math.min(b.ma, b.mb, 2000) - a.speed * Math.min(a.ma, a.mb, 2000))
    for (const c of crashes) this.crash(c)
    crashes.length = 0
    this.settle(dt)
    this.hurt(dt)
    if (this.shake > 0.02)
      this.game.events.emit('camera:shake', { strength: Math.min(1.2, this.shake), seconds: 0.35, at: this.shakeAt.clone() })
    this.shake = 0
  }

  /** Work out how intact buildings carry their weight, a little at a time, so that the first hit doesn't have to. */
  private prepare() {
    let budget = 2
    while (budget-- > 0 && this.preparing.length) if (this.preparing[0].blueprint.prepare(6)) this.preparing.shift()
  }

  /** The smallest chunk of a structure worth a body of its own. A pebble matters on a barrel and vanishes under a tower. */
  private grain(s: Structure): number {
    return this.limits.smallest * Math.min(3.5, Math.max(0.25, (s.reach / 3) ** 1.3))
  }

  private state(s: Structure) {
    return this.frail.get(s) as NonNullable<ReturnType<typeof this.frail.get>>
  }

  private wake(s: Structure) {
    if (s.active) return
    s.activate()
    const i = this.preparing.indexOf(s)
    if (i >= 0) this.preparing.splice(i, 1)
  }
  private stir(s: Structure) {
    s.dirty = true
    const f = this.state(s)
    f.check = true
    this.busy.add(s)
  }

  // --- colliders and bodies ---

  /** Give an intact structure its collision. */
  private enclose(s: Structure) {
    const { pieces } = s.plan
    // Small things break all at once, so sharing would only be extra work.
    if (pieces.length <= 12) for (let i = 0; i < pieces.length; i++) this.addHome(s, i)
    else for (let k = 0; k < s.blueprint.blocks.length; k++) this.addBlock(s, k)
  }
  /** Take all of it away. */
  private expose(s: Structure) {
    for (const c of [...s.colliders, ...s.blocks]) if (c) this.dropCollider(c)
    s.colliders.length = 0
    s.blocks.length = 0
  }

  private addBlock(s: Structure, k: number) {
    const b = s.blueprint.blocks[k]
    const { material } = s.plan.pieces[b.pieces[0]]
    const m = materialStrength[material]
    const { collider } = this.physics.addStatic({ kind: 'mesh', vertices: b.vertices, indices: b.indices }, s.position, s.quaternion, {
      surface: material,
      entity: s.entity ?? undefined,
      friction: m.friction,
      restitution: m.restitution,
      pick: (at) => {
        const part = this.pieceAt(s, k, at)
        return { part, surface: s.plan.pieces[part].material }
      },
    })
    s.blocks[k] = collider
    this.owners.set(collider.handle, { structure: s, index: -1, block: k })
  }
  /** The piece of a block that is closest to a point. */
  private pieceAt(s: Structure, k: number, at: Vector3): number {
    s.toLocal(at, probe)
    const { blocks, solids } = s.blueprint
    let best = blocks[k].pieces[0]
    let least = Infinity
    for (const i of blocks[k].pieces) {
      const { position, quaternion } = s.plan.pieces[i]
      inside
        .set(probe.x - position[0], probe.y - position[1], probe.z - position[2])
        .applyQuaternion(facing.fromArray(quaternion).conjugate())
      let d = -Infinity
      for (const f of solids[i].faces) d = Math.max(d, inside.x * f.nx + inside.y * f.ny + inside.z * f.nz - f.d)
      if (d >= least) continue
      least = d
      best = i
    }
    return best
  }
  /** A block is about to lose a piece or carry a load, so from now on each of its pieces stands for itself. */
  private open(s: Structure, k: number) {
    const c = s.blocks[k]
    if (!c) return
    this.dropCollider(c)
    s.blocks[k] = null
    this.opened.push({ s, k })
  }
  /** Give the pieces of opened blocks their own colliders. Waits until the step's breaking is done, to leave out those that went. */
  private separate() {
    for (const { s, k } of this.opened) {
      // It may have been removed or mended since.
      if (!this.structures.has(s) || s.blocks[k] !== null) continue
      for (const i of s.blueprint.blocks[k].pieces)
        if (s.colliders[i] === undefined && (s.nodes[i]?.state ?? 'home') === 'home') this.addHome(s, i)
    }
    this.opened.length = 0
  }

  private addHome(s: Structure, index: number) {
    const n = s.nodes[index]
    const piece = s.plan.pieces[n ? n.piece : index]
    let shape: Shape = piece.shape
    if (n) {
      if (n.parent) shape = { kind: 'hull', points: nodePoints(n, 0) }
      v1.copy(n.position)
      q1.copy(n.quaternion)
      if (!n.parent) s.toWorld(v2.fromArray(piece.position), v1)
    } else {
      s.toWorld(v2.fromArray(piece.position), v1)
      q1.copy(s.quaternion).multiply(q2.fromArray(piece.quaternion))
    }
    const m = materialStrength[piece.material]
    const h = this.physics.addStatic(shape, v1, q1, {
      surface: piece.material,
      entity: s.entity ?? undefined,
      part: index,
      friction: m.friction,
      restitution: m.restitution,
    })
    s.colliders[index] = h.collider
    this.owners.set(h.collider.handle, { structure: s, index, block: -1 })
  }

  private dropCollider(c: RAPIER.Collider) {
    this.owners.delete(c.handle)
    this.physics.removeCollider(c, true)
  }

  /** Take away a part's collision. If it was lying in a pile, it no longer is. */
  private bare(n: StructureNode) {
    const s = n.structure
    if (!n.parent) this.open(s, s.blueprint.blockOf[n.piece])
    const c = s.colliders[n.id]
    if (c) this.dropCollider(c)
    s.colliders[n.id] = null
    this.rubble.delete(n)
  }

  /** Make one rigid body out of parts that are bonded together. They keep whatever `kick` they were given. */
  private launch(nodes: StructureNode[], frame: Quaternion, velocity: Vector3, spin: Vector3): Cluster {
    const s = nodes[0].structure
    const middle = new Vector3()
    let mass = 0
    let momentum = 0
    for (const n of nodes) {
      middle.addScaledVector(n.position, n.mass)
      mass += n.mass
      momentum += n.kick.length() * n.mass
    }
    middle.divideScalar(mass)
    const p = this.physics.local(middle)
    const fast = velocity.length() + momentum / mass > 18
    const large = nodes.length > FORM
    const desc = (large ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic())
      .setTranslation(p.x, p.y, p.z)
      .setRotation(frame)
      .setLinearDamping(0.02)
      .setAngularDamping(0.25)
    // Enough to keep a fast chunk from skipping through the ground, and far cheaper than full continuous collision.
    if (fast) desc.setSoftCcdPrediction(0.8)
    const body = this.physics.world.createRigidBody(desc)
    const c = new Cluster(s, body, nodes, middle, frame)
    c.source = nodes.find((n) => n.source !== null)?.source ?? null
    if (large) c.forming = { nodes: nodes.slice(), velocity: new Vector3(), spin: new Vector3() }
    else for (const n of nodes) this.addPart(c, n)
    this.clusters.push(c)
    // Blows push each part where it is, so an uneven hit also spins the whole.
    c.setVelocity(velocity)
    c.setSpin(spin)
    if (momentum > 0) {
      const total = v1.set(0, 0, 0)
      const twist = v2.set(0, 0, 0)
      let inertia = 0
      for (const n of nodes) {
        total.addScaledVector(n.kick, n.mass / mass)
        const arm = v3.subVectors(n.position, middle)
        inertia += n.mass * (arm.lengthSq() + n.radius * n.radius * 0.25)
        twist.addScaledVector(arm.cross(n.kick), n.mass)
        n.kick.set(0, 0, 0)
      }
      c.setVelocity(total.add(velocity))
      twist.divideScalar(Math.max(1e-3, inertia)).clampLength(0, 9)
      // A lone block always gets some tumble; nothing flies perfectly level.
      if (nodes.length === 1) {
        const n = nodes[0]
        const k = Math.min(9, c.velocity.length() * 0.35)
        twist.add(
          v3
            .set(hash01(n.id, 1, 21, s.seed) - 0.5, hash01(n.id, 2, 21, s.seed) - 0.5, hash01(n.id, 3, 21, s.seed) - 0.5)
            .multiplyScalar(k * 2),
        )
      }
      c.setSpin(twist.add(spin))
    }
    return c
  }

  /** Move some more of a large group's collision over to its body. When all of it is there, let go. */
  private form(c: Cluster, most: number): number {
    const f = c.forming as NonNullable<Cluster['forming']>
    let done = 0
    while (f.nodes.length && done < most) {
      const n = f.nodes.pop() as StructureNode
      if (n.cluster !== c || n.state !== 'moving') continue
      this.addPart(c, n)
      done++
    }
    if (f.nodes.length) return done
    c.forming = null
    c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    c.setVelocity(f.velocity)
    c.setSpin(f.spin)
    return done
  }

  private addPart(c: Cluster, n: StructureNode) {
    this.bare(n)
    const m = materialStrength[n.material]
    const piece = n.structure.plan.pieces[n.piece]
    const at = v1.copy(n.local)
    let desc: RAPIER.ColliderDesc
    if (!n.parent && piece.shape.kind === 'box') {
      const [x, y, z] = piece.shape.half
      desc = RAPIER.ColliderDesc.cuboid(Math.max(0.004, x - SKIN), Math.max(0.004, y - SKIN), Math.max(0.004, z - SKIN))
    } else if (n.volume < CRUMB) {
      // Nobody can tell a small chunk from a box, and boxes are much cheaper to collide.
      const { min, max } = boundsOf(n.solid)
      const size = v2.set(max[0] - min[0], max[1] - min[1], max[2] - min[2])
      size.multiplyScalar(0.5 * Math.min(1, Math.cbrt((n.volume * 1.35) / Math.max(1e-9, size.x * size.y * size.z))))
      desc = RAPIER.ColliderDesc.cuboid(Math.max(0.01, size.x), Math.max(0.01, size.y), Math.max(0.01, size.z))
      at.add(
        v3
          .set((max[0] + min[0]) / 2, (max[1] + min[1]) / 2, (max[2] + min[2]) / 2)
          .sub(n.center)
          .applyQuaternion(n.turn),
      )
    } else desc = describe({ kind: 'hull', points: nodePoints(n, SKIN) })
    desc.setTranslation(at.x, at.y, at.z).setRotation(n.turn).setMass(n.mass)
    desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(Math.max(40, n.mass * 45))
    const s = n.structure
    const slick = n.slick > this.time
    if (slick) desc.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
    const col = this.physics.addCollider(
      desc,
      {
        layer: layerOf(n),
        friction: slick ? 0.01 : m.friction,
        restitution: m.restitution,
        surface: n.material,
        entity: s.entity ?? undefined,
        part: n.id,
      },
      c.body,
    )
    s.colliders[n.id] = col
    this.owners.set(col.handle, { structure: s, index: n.id, block: -1 })
  }

  /** Forget a body. Its parts must be moved on by the caller. */
  private dissolve(c: Cluster) {
    if (!c.alive) return
    c.alive = false
    c.field?.drop(c)
    for (const n of c.nodes) {
      const col = c.structure.colliders[n.id]
      if (col) this.owners.delete(col.handle)
      c.structure.colliders[n.id] = null
      n.cluster = null
    }
    this.physics.removeBody(c.body)
    if (!this.resting.delete(c)) this.clusters.splice(this.clusters.indexOf(c), 1)
  }

  /** Take one part off the body that carries it. */
  private unhitch(n: StructureNode) {
    const c = n.cluster as Cluster | null
    this.rubble.delete(n)
    if (c && c.nodes.length === 1) this.dissolve(c)
    else {
      // A large group that is still forming leaves its fixed collision for last.
      this.bare(n)
      if (!c) return
      c.nodes.splice(c.nodes.indexOf(n), 1)
      c.dirty = true
      c.weigh()
      n.cluster = null
    }
  }

  /** Is there room for another body? Makes room by crumbling something small if it can. */
  private room(volume: number): boolean {
    if (this.clusters.length < this.limits.bodies) return true
    let victim: Cluster | null = null
    let low = volume * 0.7
    for (const c of this.clusters) {
      if (c.field || c.age < 0.5 || c.nodes.length > 1) continue
      const n = c.nodes[0]
      if (n.volume < low) {
        low = n.volume
        victim = c
      }
    }
    if (victim) {
      const n = victim.nodes[0]
      const v = victim.velocity.clone()
      this.dissolve(victim)
      this.crumble(n, v)
      return true
    }
    // A large piece must never be left hanging in the air for lack of budget.
    return volume > 0.12 && this.clusters.length + 1 <= this.limits.bodies * 1.25
  }

  /** Turn a part to dust. */
  private crumble(n: StructureNode, velocity: Vector3) {
    if (n.state === 'gone') return
    this.bare(n)
    n.state = 'gone'
    n.structure.version++
    this.burning.delete(n)
    this.game.events.emit('debris:bits', {
      at: n.position.clone(),
      velocity: velocity.clone(),
      count: Math.min(14, 3 + Math.round(n.volume * 400)),
      volume: n.volume,
      spread: n.radius,
      material: n.material,
    })
  }

  // --- coming apart ---

  /** Let go of everything that nothing holds up. */
  private resolve(s: Structure) {
    s.dirty = false
    const f = this.state(s)
    const groups = s.unsupported()
    let waiting = false
    let count = 0
    let mass = 0
    let energy = 0
    const at = new Vector3()
    let material: StructureMaterial = 'stone'
    if (groups.length) {
      const rank = groups.map((g) => {
        let kick = 0
        let m = 0
        let volume = 0
        for (const n of g) {
          kick = Math.max(kick, n.kick.lengthSq())
          m += n.mass
          volume += n.volume
        }
        return { g, kick, m, volume }
      })
      rank.sort((a, b) => b.kick - a.kick || b.m - a.m || a.g[0].id - b.g[0].id)
      let heaviest = 0
      for (const { g, m, volume } of rank) {
        if (g.length === 1 && volume < this.grain(s)) {
          this.drop(s, g)
          this.crumble(g[0], g[0].kick)
          continue
        }
        if (this.births <= 0) {
          waiting = true
          break
        }
        if (!this.room(volume)) {
          if (volume > 0.12) {
            waiting = true
            continue
          }
          for (const n of g) {
            this.drop(s, [n])
            this.crumble(n, n.kick)
          }
          continue
        }
        this.births--
        this.drop(s, g)
        const c = this.launch(g, s.quaternion, V0, V0)
        c.age = 0
        count += g.length
        mass += m
        energy += 0.5 * m * c.velocity.lengthSq()
        at.addScaledVector(c.center, m)
        if (m > heaviest) {
          heaviest = m
          material = g[0].material
        }
      }
    }
    if (count) {
      s.version++
      this.game.events.emit('structure:break', { structure: s, at: at.divideScalar(mass), count, mass, energy, material })
      if (mass > 1500) this.addShake(Math.min(0.5, mass / 40000), at)
    }
    if (waiting) {
      s.dirty = true
      return
    }
    for (const n of f.kicked) if (n.state === 'home') n.kick.set(0, 0, 0)
    f.kicked.length = 0
    for (const n of f.bare) if (n.state === 'home' && !s.colliders[n.id]) this.addHome(s, n.id)
    f.bare.length = 0
    if (s.measureStanding() < 0.5 && !f.ruined && !f.loose) {
      f.ruined = true
      this.game.events.emit('structure:ruined', {
        structure: s,
        entity: s.entity,
        source: s.nodes.find((n) => n.source !== null)?.source ?? null,
      })
    }
  }

  /** Take parts out of the standing structure's books. */
  private drop(s: Structure, group: StructureNode[]) {
    for (const n of group) {
      s.detach(n)
      n.shake = 0
      for (const b of n.bonds)
        if (b.stress >= 0) {
          s.stress?.removeBond(b.stress)
          b.stress = -1
        }
    }
    s.version++
  }

  /** The weight has been worked out. Break the joints that carry too much of it, worst first. */
  private overload(s: Structure) {
    const f = this.state(s)
    const stress = s.stress as NonNullable<Structure['stress']>
    const over: { b: Bond; k: number; crushed: boolean }[] = []
    for (const b of s.bonds) {
      if (b.broken || b.stress < 0) continue
      const limit = b.allowance * (0.25 + 0.75 * b.health) * Math.min(b.a.sound, b.b.sound)
      const k = (stress.strain(b.stress, b.tension, b.shear, b.compression) * feel.weight) / limit
      if (k > 1) over.push({ b, k, crushed: stress.crushing })
    }
    if (f.quiet) {
      // A ruin from a save has already finished falling.
      f.quiet = false
      if (f.ruined) for (const { b, k } of over) b.allowance *= k * 1.2
      if (f.ruined) over.length = 0
    }
    if (!over.length) {
      f.check = false
      return
    }
    over.sort((a, b) => b.k - a.k || a.b.stress - b.b.stress)
    const wave = Math.min(over.length, Math.max(3, Math.ceil(over.length * 0.2)))
    let bursts = 0
    for (let i = 0; i < wave; i++) {
      const { b, crushed } = over[i]
      s.toWorld(v1.set(b.x, b.y, b.z), v2)
      if (i === 0) this.game.events.emit('structure:strain', { structure: s, at: v2.clone(), material: b.a.material })
      s.breakBond(b)
      // Joints that are pulled open just crack. Stones that are pressed too hard burst, and the hole beside them grows.
      if (!crushed || bursts >= 5) continue
      const n = b.a.depth <= b.b.depth && b.a.volume > b.b.volume * 0.4 ? b.a : b.b
      if (n.state !== 'home' || n.depth > 1 || n.volume < this.grain(s) * 10 || this.cells < 8 || materialStrength[n.material].burns > 0.5)
        continue
      bursts++
      const at = v2.clone()
      for (const p of this.breakPart(n, at, 1.4, 0)) {
        this.squeeze(p, s)
        f.kicked.push(p)
      }
    }
    f.check = true
  }

  /** @internal Pull one part free of whatever holds it. */
  tear(n: StructureNode, velocity: Vector3, source: Entity | null) {
    const s = n.structure
    n.source = source ?? n.source
    n.shake = 0
    if (n.state === 'settled' && !this.rouse(n.cluster as Cluster)) return
    for (const b of n.bonds) s.breakBond(b)
    if (n.state === 'home') {
      n.kick.copy(velocity)
      this.state(s).kicked.push(n)
      this.stir(s)
    } else if (n.cluster) {
      const c = n.cluster as Cluster
      if (c.nodes.length === 1) c.setVelocity(velocity)
      else {
        n.kick.copy(velocity)
        c.dirty = true
      }
    }
  }

  /** Something at rest is free to move again. Returns false if there is no room for another body right now. */
  private rouse(c: Cluster): boolean {
    if (!c.resting) return true
    if (this.births <= 0 || !this.room(1)) return false
    this.births--
    c.resting = false
    c.awake = true
    c.still = 0
    c.age = 0
    this.resting.delete(c)
    this.clusters.push(c)
    c.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    for (const n of c.nodes) {
      n.state = 'moving'
      this.rubble.delete(n)
      const col = c.structure.colliders[n.id]
      if (col) this.physics.setLayer(col, layerOf(n))
    }
    c.structure.version++
    this.unsettle(c)
    return true
  }

  /** Something in a pile moved, so whatever lay on top of it has to fall. */
  private unsettle(from: Cluster) {
    let left = 6
    for (const c of [...this.resting]) {
      if (left <= 0) return
      if (c === from || c.center.y < from.center.y || c.center.distanceTo(from.center) > from.radius + c.radius * 0.8) continue
      if (this.rouse(c)) left--
    }
  }

  /** Bonds inside a flying cluster changed. Divide it into what still holds together. */
  private regroup(c: Cluster) {
    const s = c.structure
    c.dirty = false
    const groups = s.groups(c.nodes)
    if (groups.length < 2) {
      for (const n of c.nodes) n.kick.set(0, 0, 0)
      return
    }
    const mass = (g: StructureNode[]) => g.reduce((m, n) => m + n.mass, 0)
    groups.sort((a, b) => mass(b) - mass(a) || a[0].id - b[0].id)
    const stay = groups[0]
    let left = false
    for (const g of groups.slice(1)) {
      let volume = 0
      for (const n of g) volume += n.volume
      const tiny = g.length === 1 && volume < this.grain(s)
      if (!tiny && (this.births <= 0 || !this.room(volume))) {
        // Not enough budget this step: it stays on a little longer.
        stay.push(...g)
        left = true
        continue
      }
      const middle = v1.set(0, 0, 0)
      for (const n of g) middle.addScaledVector(n.position, n.mass)
      const v = c.velocityAt(middle.divideScalar(mass(g)), new Vector3())
      // What cracks off in a landing carries on falling. Only the part that hit the ground was stopped by it.
      if (c.struck && !g.includes(c.struck)) v.lerp(c.velocityBefore(middle, v2), 0.7)
      for (const n of g) this.bare(n)
      if (tiny) {
        g[0].cluster = null
        this.crumble(g[0], v)
        continue
      }
      this.births--
      const part = this.launch(g, g[0].quaternion.clone(), v, c.spin)
      part.source = c.source
      part.thrown = c.thrown
    }
    const carried = c.struck !== null && !stay.includes(c.struck)
    if (carried) {
      c.setVelocity(v2.copy(c.velocity).lerp(c.before, 0.7))
      c.setSpin(v2.copy(c.spin).lerp(c.spinBefore, 0.7))
    }
    if (!left) c.struck = null
    c.nodes = stay
    const old = v1.copy(c.center)
    c.weigh()
    // Removing weight moves the balance point, which was already moving with the spin.
    if (c.center.distanceToSquared(old) > 1e-8) c.setVelocity(v2.crossVectors(c.spin, v3.subVectors(c.center, old)).add(c.velocity).clone())
    for (const n of stay) n.kick.set(0, 0, 0)
    c.dirty = left
    s.version++
  }

  // --- blows ---

  /** An impact, as felt by the parts that stand or fly within its reach. Returns those it moved or cracked. */
  private blast(s: Structure, i: Impact): StructureNode[] {
    this.wake(s)
    const near: { n: StructureNode; d: number }[] = []
    const { at, radius: R } = i
    for (const n of s.nodes) {
      if (n.state !== 'home' && n.state !== 'moving') continue
      const d = Math.max(0, n.position.distanceTo(at) - n.radius * 0.6)
      if (d < R) near.push({ n, d })
    }
    if (!near.length) return []
    near.sort((a, b) => a.d - b.d || a.n.id - b.n.id)
    const { shield } = this
    shield.fill(0)
    const hit: StructureNode[] = []
    const f = this.state(s)
    const jolt = (n: StructureNode, reach: number) => {
      const away = v1.subVectors(n.position, at)
      const far = Math.max(0.25, away.length())
      away.divideScalar(far)
      if (i.element === 'void') away.negate()
      if (i.direction) away.multiplyScalar(0.45).add(v2.copy(i.direction).normalize())
      else away.y += 0.22
      // A stone in a wall can't leave sideways through its neighbors. It goes out through the face.
      if (n.state === 'home' && wayOut(n, v2)) {
        let way = v2.dot(away)
        if (Math.abs(way) < 0.25 && !i.direction) way = v2.dot(v3.subVectors(n.position, s.middle).setY(0))
        away.multiplyScalar(0.55).addScaledVector(v2, way < 0 ? -0.9 : 0.9)
      }
      away.x += (hash01(n.id, 1, 31, s.seed) - 0.5) * 0.35
      away.y += (hash01(n.id, 2, 31, s.seed) - 0.5) * 0.3
      away.z += (hash01(n.id, 3, 31, s.seed) - 0.5) * 0.35
      // Big pieces are slower to move, which is what makes them look big.
      const speed = i.power * reach * Math.min(1.1, (350 / n.mass) ** 0.22) * grip(n, i.element)
      return { speed, push: away.normalize().multiplyScalar(speed) }
    }
    for (const { n, d } of near) {
      const bin = binOf(v1.subVectors(n.position, at))
      const reach = (1 - (d / R) ** 2.5) * Math.exp(-shield[bin] / COVER)
      const far = Math.max(0.8, n.position.distanceTo(at))
      shield[bin] += n.mass / (((4 * Math.PI) / BINS) * far * far)
      if (reach < 0.02) continue
      this.touch(n, i.element, reach, i.power)
      const { speed, push } = jolt(n, reach)
      if (speed < 0.7) continue
      n.source = i.source ?? n.source
      const limit = s.shatterSpeed(n)
      const splits = i.element === 'lightning' && n.material === 'wood' && d < R * 0.7
      if ((speed > limit || splits) && n.volume > this.grain(s) * 6 && this.cells > 3) {
        const force = Math.max(1, speed / limit)
        const parts = this.breakPart(n, at, force, force > 1.8 ? 0 : 0.12)
        for (const p of parts) {
          p.source = n.source
          const dp = Math.max(0, p.position.distanceTo(at) - p.radius * 0.6)
          const rp = dp < R ? reach * ((1 - (dp / R) ** 2.5) / Math.max(0.05, 1 - (d / R) ** 2.5)) : 0
          p.kick.copy(jolt(p, Math.min(1, rp)).push)
          hit.push(p)
        }
        continue
      }
      n.kick.copy(push)
      hit.push(n)
    }
    this.sever(s, hit)
    let stood = false
    for (const n of hit) {
      if (n.state === 'home') {
        f.kicked.push(n)
        stood = true
      } else if (n.cluster) (n.cluster as Cluster).dirty = true
    }
    // Parts already in the air react at once.
    const moved = new Set<Cluster>()
    for (const n of hit) if (n.cluster) moved.add(n.cluster)
    for (const c of moved) {
      const total = new Vector3()
      for (const n of c.nodes) total.addScaledVector(n.kick, n.mass / c.mass)
      c.setVelocity(v1.copy(c.velocity).add(total))
      // The whole takes the average. What a part got beyond that shows if it breaks away.
      for (const n of c.nodes) n.kick.sub(total)
      c.source = i.source ?? c.source
    }
    if (stood) this.stir(s)
    return hit
  }

  /** Break every bond that the kicks of these parts would tear, and wear down the rest. */
  private sever(s: Structure, hit: StructureNode[]) {
    const mark = new Set(hit)
    for (const n of hit) {
      for (const b of n.bonds) {
        if (b.broken) continue
        const m = b.a === n ? b.b : b.a
        if (mark.has(m) && m.id < n.id) continue
        const jerk = v1.subVectors(n.kick, m.kick).length()
        const blow = Math.max(jerk, 0.6 * Math.max(n.kick.length(), m.kick.length()))
        const k = blow / s.breakSpeed(b)
        if (k >= 1) s.breakBond(b)
        else s.damageBond(b, k * k * 0.6)
      }
    }
  }

  private cellsOf(n: StructureNode, at: Vector3, force: number, most: number): Cell[] {
    const m = materialStrength[n.material]
    const size = Math.min(2.6, Math.max(0.7, n.radius / 0.42))
    const count = Math.max(2, Math.min(most, Math.round(m.pieces * Math.min(2.2, force ** 0.7) * size)))
    v3.subVectors(at, n.position).applyQuaternion(q1.copy(n.quaternion).invert()).add(n.center)
    return fracture(n.solid, { pattern: m.pattern, count, seed: hashInt(n.structure.seed, n.id, n.depth), at: v3 })
  }

  /** Break a part where it is. */
  private breakPart(n: StructureNode, at: Vector3, force: number, hold: number): StructureNode[] {
    const s = n.structure
    const cells = this.cellsOf(n, at, force, Math.min(this.cells, 22))
    this.cells -= cells.length
    const c = n.cluster as Cluster | null
    this.bare(n)
    const { nodes, lost, lostVolume } = s.split(n, cells, { hold, smallest: this.grain(s) })
    this.burning.delete(n)
    if (n.burning > 0) for (const p of nodes) this.burning.add(p)
    if (lost.length)
      this.game.events.emit('debris:bits', {
        at: n.position.clone(),
        velocity: n.kick.clone(),
        count: lost.length * 2 + 2,
        volume: lostVolume,
        spread: n.radius,
        material: n.material,
      })
    if (c) {
      c.nodes.splice(c.nodes.indexOf(n), 1, ...nodes)
      for (const p of nodes) {
        const back = q1.copy(c.quaternion).invert()
        p.local.subVectors(p.position, c.position).applyQuaternion(back)
        p.turn.multiplyQuaternions(back, p.quaternion)
        p.cluster = c
        this.addPart(c, p)
      }
      c.dirty = true
    } else this.state(s).bare.push(...nodes)
    return nodes
  }

  private sliceNode(n: StructureNode, point: Vector3, normal: Vector3): number {
    const back = q1.copy(n.quaternion).invert()
    const ln = v2.copy(normal).applyQuaternion(back)
    const lp = v3.subVectors(point, n.position).applyQuaternion(back).add(n.center)
    const d = lp.dot(ln)
    const low = clip(n.solid, ln.x, ln.y, ln.z, d, INNER)
    const high = clip(n.solid, -ln.x, -ln.y, -ln.z, -d, INNER)
    if (!low || !high || low === n.solid || high === n.solid) return 0
    const c = n.cluster as Cluster | null
    n.slick = this.time + SLIDE
    this.bare(n)
    const { nodes } = n.structure.split(
      n,
      [low, high].map((solid: ConvexSolid) => ({ solid, neighbors: [] })),
      { hold: 1, smallest: this.grain(n.structure) * 0.3 },
    )
    if (c) {
      c.nodes.splice(c.nodes.indexOf(n), 1, ...nodes)
      for (const p of nodes) {
        const inv = q1.copy(c.quaternion).invert()
        p.local.subVectors(p.position, c.position).applyQuaternion(inv)
        p.turn.multiplyQuaternions(inv, p.quaternion)
        p.cluster = c
        this.addPart(c, p)
      }
      c.dirty = true
    } else this.state(n.structure).bare.push(...nodes)
    return 1
  }

  /** What an element does to a material, apart from the blow itself. */
  private touch(n: StructureNode, element: Element, reach: number, power: number) {
    const m = materialStrength[n.material]
    switch (element) {
      case 'fire':
        n.char = Math.min(1, n.char + reach * 0.5)
        if (m.burns > 0 && reach * m.burns > 0.12) this.ignite(n, 5 + 9 * reach)
        break
      case 'lightning':
        if (m.burns > 0.5 && hash01(n.id, 5, 77, n.structure.seed) < 0.35 * reach) this.ignite(n, 6)
        break
      case 'frost':
        n.frost = Math.max(n.frost, Math.min(1, reach * (0.5 + power * 0.04)))
        n.burning = 0
        n.sound = Math.min(n.sound, 1 - m.freezes * n.frost)
        this.chilled.add(n)
        break
      case 'water':
        n.burning = 0
        n.sound *= 1 - 0.5 * m.soaks * reach
        break
    }
  }

  /** Set a piece on fire. It spreads to what it touches and eats away at the joints. */
  ignite(n: StructureNode, seconds = 10) {
    if (n.state === 'gone' || n.state === 'split' || !flammable(n.material) || n.char >= 0.98) return
    n.burning = Math.max(n.burning, seconds * (0.7 + 0.6 * hash01(n.id, 6, 78, n.structure.seed)))
    this.burning.add(n)
  }

  private elements(dt: number) {
    for (const n of this.chilled) {
      n.frost -= dt / 14
      if (n.frost > 0) continue
      n.frost = 0
      this.chilled.delete(n)
      if (n.char < 0.1) n.sound = 1
    }
    this.flames += dt
    if (this.flames < 0.25) return
    const t = this.flames
    this.flames = 0
    for (const n of this.burning) {
      if (n.state === 'gone' || n.state === 'split' || n.burning <= 0) {
        this.burning.delete(n)
        continue
      }
      n.burning -= t
      const thin = Math.min(3, 0.35 / Math.max(0.05, n.volume ** (1 / 3)))
      n.char = Math.min(1, n.char + t * 0.09 * thin)
      n.sound = Math.max(0.1, n.sound - t * 0.075 * thin)
      const roll = (k: number) => hash01(n.id, Math.round(this.time * 4), k, n.structure.seed)
      if (n.burning <= 0 && n.char < 0.95 && roll(1) < 0.8) n.burning = 4
      for (const b of n.bonds) {
        if (b.broken) continue
        const m = b.a === n ? b.b : b.a
        // Fire climbs faster than it crawls.
        const up = m.home.y > n.home.y + 0.1 ? 0.3 : 0.12
        if (m.burning <= 0 && flammable(m.material) && roll(2 + m.id) < up * t * materialStrength[m.material].burns * 2) this.ignite(m)
      }
      if (n.char >= 1 && (n.material === 'thatch' || n.material === 'cloth' || n.volume < 0.02)) {
        const s = n.structure
        for (const b of n.bonds) s.breakBond(b)
        if (n.state === 'home') {
          this.drop(s, [n])
          this.stir(s)
        } else this.unhitch(n)
        this.crumble(n, V0)
      } else if (n.state === 'home') {
        const f = this.state(n.structure)
        f.check = true
        this.busy.add(n.structure)
        if (n.structure.stress) n.structure.stress.settled = false
      }
    }
  }

  /** Impacts also stir up what is already lying around. */
  private disturb(i: Impact) {
    for (const n of [...this.rubble]) {
      const d = Math.max(0, n.position.distanceTo(i.at) - n.radius)
      if (d >= i.radius) continue
      const reach = 1 - (d / i.radius) ** 2
      const speed = i.power * reach * Math.min(1, (350 / n.mass) ** 0.22) * grip(n, i.element) * 0.8
      this.touch(n, i.element, reach, i.power)
      if (speed < 1.5 || n.state !== 'settled') continue
      const c = n.cluster as Cluster
      if (c.nodes.length > 1 || !this.rouse(c)) continue
      c.source = i.source ?? null
      const away = v1.subVectors(n.position, i.at)
      away.y = Math.abs(away.y) + away.length() * 0.35
      if (i.element === 'void') away.negate()
      if (i.direction) away.normalize().multiplyScalar(0.5).add(i.direction)
      c.setVelocity(away.setLength(speed))
    }
  }

  /** Push loose entities, and break the ones that can't take it. */
  private pushBodies(i: Impact) {
    const { world } = this.game
    for (const e of this.physics.overlapSphere(i.at, i.radius, { layers: Layer.dynamic })) {
      const data = world.get(e, Body)
      const b = data?.rigid
      if (!data || !b?.isDynamic()) continue
      const p = this.physics.absolute(b.worldCom(v1), new Vector3())
      const away = p.clone().sub(i.at)
      const d = away.length()
      const m = b.mass()
      const reach = Math.max(0, 1 - (d / (i.radius * 1.1)) ** 2)
      let speed = i.power * reach * Math.min(1, (350 / m) ** 0.22)
      if (i.element === 'wind') speed *= Math.min(1.1, 0.35 + 30 / m)
      if (i.element === 'void') away.negate()
      if (i.direction) away.normalize().multiplyScalar(0.4).add(v2.copy(i.direction).normalize())
      else away.normalize().setY(away.y + 0.35)
      const breakable = world.get(e, Breakable)
      if (breakable && speed > breakable.toughness) {
        this.breakBody(e, data, i.at, speed, i.source ?? null)
        continue
      }
      away.setLength(speed)
      this.physics.push(e, away)
      b.applyTorqueImpulse(v2.set(away.z, away.x * 0.3, -away.x).multiplyScalar(m * 0.05 * Math.cbrt(m / 500)), true)
    }
  }

  /** Swap an entity's body for the pieces it was made of, and break them. */
  private breakBody(e: Entity, data: BodyData, at: Vector3 | null, speed: number, source: Entity | null): Structure | null {
    const { world } = this.game
    const t = world.get(e, Transform)
    const b = data.rigid
    if (!t || !b) return null
    const info = world.get(e, Breakable)
    let plan = info?.plan ?? null
    if (!plan) {
      if (data.shape.kind === 'mesh' || data.shape.kind === 'heightfield') return null
      const material = info?.material ?? materialOf(data.surface ?? '')
      plan = data.parts ? loosely(data.parts, (p) => materialOf(p.surface ?? '', material)) : solo(data.shape, material)
    }
    const velocity = new Vector3().copy(b.linvel() as Vector3)
    const spin = new Vector3().copy(b.angvel() as Vector3)
    const center = this.physics.absolute(b.worldCom(v1), new Vector3())
    const l = this.loose.get(e)
    l?.field?.drop(l)
    this.loose.delete(e)
    // Take the old body away first, so the pieces don't start out inside it.
    this.physics.removeBody(b)
    data.rigid = null
    const s = new Structure({
      plan,
      position: t.position,
      quaternion: t.quaternion,
      seed: info?.seed || hashInt(e, 17),
      strength: (info?.strength ?? 1) * feel.strength,
    })
    this.structures.add(s)
    this.frail.set(s, frailty(true, true))
    s.activate()
    this.game.events.emit('structure:add', { structure: s, entity: e })
    for (const n of s.nodes) n.source = source
    this.drop(s, s.nodes)
    const c = this.launch(s.nodes.slice(), t.quaternion.clone(), velocity, spin)
    c.source = source
    const p = at ? at.clone() : center.clone()
    if (s.nodes.length === 1) this.smash(s.nodes[0], p, Math.max(1.1, speed / s.shatterSpeed(s.nodes[0])), v3.set(0, 1, 0), speed)
    else {
      for (const n of s.nodes) {
        const away = v1.subVectors(n.position, p)
        const k = speed * Math.max(0.35, 1 - away.length() / (s.reach * 2.5))
        n.kick.copy(away.setLength(k * 0.5)).y += k * 0.15
      }
      const hit = s.nodes.slice()
      for (const n of hit) if (n.kick.length() * 1.4 > s.shatterSpeed(n) && this.cells > 4) this.breakPart(n, p, 1.2, 0.2)
      this.sever(
        s,
        s.nodes.filter((n) => n.state === 'moving'),
      )
      c.dirty = true
    }
    this.game.events.emit('structure:break', {
      structure: s,
      at: center,
      count: s.nodes.length,
      mass: c.mass,
      energy: 0.5 * c.mass * speed * speed,
      material: s.nodes[0].material,
    })
    world.destroy(e)
    return s
  }

  // --- landing ---

  /** @internal */
  heard(a: number, b: number, force: number) {
    this.touched.push(a, b, force)
  }

  /** Turn the solver's contacts into blows, using the speeds from before they happened. */
  private note() {
    const { touched, crashes, laden, physics } = this
    if (!touched.length) return
    const order: number[] = []
    for (let i = 0; i < touched.length; i += 3) {
      const a = this.owners.get(touched[i])
      const b = this.owners.get(touched[i + 1])
      const na = a?.structure.nodes[a.index]
      const nb = b?.structure.nodes[b.index]
      // Landings are blows, not weight. Cap what one contact can add.
      const f = Math.min(touched[i + 2], 6e5)
      if (na) this.borne.set(na, (this.borne.get(na) ?? 0) + f)
      if (nb) this.borne.set(nb, (this.borne.get(nb) ?? 0) + f)
      // Most of these are heavy things at rest. Leave them out before the costly part.
      const quick = (n: StructureNode | undefined) => {
        const c = n?.cluster as Cluster | null | undefined
        return c ? c.velocityAt((n as StructureNode).position, v1).lengthSq() : 0
      }
      // A load has to rest on single pieces to count.
      for (const o of [a, b]) if (o && o.block >= 0 && o.structure.active) laden.add(o)
      if (a && b && quick(na) < 1 && quick(nb) < 1) continue
      order.push(i)
    }
    if (order.length > 40) order.sort((x, y) => touched[y + 2] - touched[x + 2] || x - y).length = 40
    for (const i of order) {
      const ca = physics.world.getCollider(touched[i])
      const cb = physics.world.getCollider(touched[i + 1])
      if (!ca || !cb) continue
      const a = this.owners.get(touched[i])
      const b = this.owners.get(touched[i + 1])
      const at = new Vector3()
      const normal = new Vector3(0, 1, 0)
      if (!this.meeting(ca, cb, at, normal)) continue
      const node = (o: Owner | undefined) => o?.structure.nodes[o.block < 0 ? o.index : this.pieceAt(o.structure, o.block, at)] ?? null
      let na = node(a)
      let nb = node(b)
      const ta = physics.tagOf(ca)
      const tb = physics.tagOf(cb)
      const ea = a ? null : (ta?.entity ?? null)
      const eb = b ? null : (tb?.entity ?? null)
      const va = this.speedAt(na, ea, at, new Vector3())
      const vb = this.speedAt(nb, eb, at, v2)
      const was = ea !== null && b ? va.clone() : eb !== null && a ? vb.clone() : null
      const closing = Math.abs(va.sub(vb).dot(normal))
      if (closing < 1.6) continue
      // The parts of an intact building have no nodes until something strikes it.
      if (closing > 4)
        for (const o of [a, b])
          if (o && !o.structure.active) {
            this.wake(o.structure)
            if (o === a) na = node(a)
            else nb = node(b)
          }
      crashes.push({
        a: na,
        b: nb,
        ea,
        eb,
        at,
        normal,
        speed: closing,
        ma: this.massOf(na, ea),
        mb: this.massOf(nb, eb),
        was,
        surfaces: [ta?.surface ?? 'stone', tb?.surface ?? 'stone'],
      })
    }
    touched.length = 0
  }

  /** Where two colliders met, and which way is from the first to the second. False if they no longer touch. */
  private meeting(a: RAPIER.Collider, b: RAPIER.Collider, at: Vector3, normal: Vector3): boolean {
    let least = Infinity
    this.physics.world.contactPair(a, b, (m, flipped) => {
      if (least === -Infinity) return
      if (m.numSolverContacts() > 0) {
        least = -Infinity
        m.solverContactPoint(0, at)
      } else {
        // A mesh keeps only what each of its triangles touched. Take the deepest.
        let k = -1
        for (let i = 0; i < m.numContacts(); i++) {
          const d = m.contactDist(i)
          if (d >= least) continue
          least = d
          k = i
        }
        if (k < 0) return
        // Measure from whichever side stands still, because the other has moved on since.
        const [one, two] = flipped ? [b, a] : [a, b]
        const still = two.parent() ? one : two
        if (still === one) m.localContactPoint1(k, at)
        else m.localContactPoint2(k, at)
        at.applyQuaternion(q1.copy(still.rotation() as Quaternion)).add(still.translation() as Vector3)
      }
      m.normal(normal)
      if (flipped) normal.negate()
    })
    if (least === Infinity) return false
    this.physics.absolute(at, at)
    return true
  }

  /**
   * Weight that rests on parts from outside: a tower top on its own stump, or
   * a slab on rubble. Standing parts pass it on to the solver. A stone that
   * carries more than it can bear bursts, and what lay on it comes down
   * further. That is what grinds a tower down instead of leaving it perched.
   */
  private bear() {
    const { borne, bearing } = this
    for (const n of bearing) if (!borne.has(n)) borne.set(n, 0)
    // The solver has to finish with the last change before it gets another.
    const ready = new Map<Structure, boolean>()
    const crushed: StructureNode[] = []
    for (const [n, sum] of borne) {
      const force = sum / WEIGH_EVERY
      // Follow slowly, so that a bounce doesn't count as a load.
      n.load += (force - n.load) * 0.5
      if (n.load < n.mass || n.state === 'split' || n.state === 'gone') {
        if (n.stress >= 0 && n.laden) this.unload(n)
        n.load = 0
        bearing.delete(n)
        continue
      }
      bearing.add(n)
      const m = materialStrength[n.material]
      if (n.slick > this.time) continue
      if (n.load > 0.26 * m.compression * n.volume ** (2 / 3) * n.sound * (0.7 + 0.6 * hash01(n.id, 9, 71, n.structure.seed))) {
        crushed.push(n)
        continue
      }
      if (n.stress < 0) continue
      const s = n.structure
      if (!ready.has(s)) ready.set(s, (s.stress?.settled ?? false) && !s.dirty)
      if (!ready.get(s) || Math.abs(n.load - n.laden) < n.mass * 6 + n.laden * 0.15) continue
      n.laden = n.load
      s.stress?.setLoad(n.stress, n.mass * 13.5 + n.laden)
      this.state(s).check = true
      this.busy.add(s)
    }
    borne.clear()
    crushed.sort((a, b) => b.load / b.volume - a.load / a.volume || a.id - b.id)
    this.crushing = crushed.slice(0, WEIGH_EVERY * 2)
  }

  private unload(n: StructureNode) {
    n.laden = 0
    const s = n.structure
    if (!s.stress?.settled || s.dirty) return
    s.stress.setLoad(n.stress, n.mass * 13.5)
    this.state(s).check = true
    this.busy.add(s)
  }

  /** A part gives way under the weight on it. */
  private crush(n: StructureNode) {
    if (n.state === 'split' || n.state === 'gone' || n.state === 'flying') return
    const s = n.structure
    n.load = 0
    this.bearing.delete(n)
    const small = n.volume < this.grain(s) * 24 || n.depth > 2 || this.cells < 6
    if (n.state === 'home') {
      if (small) {
        for (const b of n.bonds) s.breakBond(b)
        this.drop(s, [n])
        this.crumble(n, V0)
      } else {
        const f = this.state(s)
        for (const p of this.breakPart(n, n.position, 1.5, 0)) {
          this.squeeze(p, s)
          f.kicked.push(p)
        }
      }
      this.stir(s)
      return
    }
    const c = n.cluster as Cluster | null
    if (!c) return
    if (!small && this.rouse(c) && n.cluster === c && !c.forming) {
      this.smash(n, n.position.clone(), 1.5, v3.subVectors(n.position, s.middle).setY(0).normalize(), 5)
      return
    }
    if (n.cluster !== c) return
    const v = c.velocity.clone()
    if (c.resting) this.unsettle(c)
    for (const b of n.bonds) s.breakBond(b)
    this.unhitch(n)
    this.crumble(n, v)
  }

  /** Chunks of a crushed stone are pressed out sideways. */
  private squeeze(p: StructureNode, s: Structure) {
    p.kick
      .subVectors(p.position, s.middle)
      .setY(0)
      .setLength(1.2 + 2.6 * hash01(p.id, 8, 51, s.seed))
  }

  private speedAt(n: StructureNode | null, e: Entity | null, at: Vector3, to: Vector3): Vector3 {
    const c = n?.cluster as Cluster | null | undefined
    if (c) return c.velocityAt(at, to)
    const b = e !== null ? this.game.world.get(e, Body) : undefined
    // `Body.velocity` still holds the value from before this step.
    return b?.type === 'dynamic' ? to.copy(b.velocity) : to.set(0, 0, 0)
  }
  private massOf(n: StructureNode | null, e: Entity | null): number {
    if (n?.cluster) return (n.cluster as Cluster).mass
    const b = e !== null ? this.game.world.get(e, Body) : undefined
    return b?.type === 'dynamic' && b.rigid ? b.rigid.mass() : Infinity
  }

  private crash(x: Crash) {
    const { a, b, at, normal } = x
    // The same landing presses on for several steps. Only its first moment counts.
    for (const n of [a, b]) {
      const c = n?.cluster as Cluster | null | undefined
      if (!c) continue
      if (this.time - c.hitAt < 0.12 && x.speed < c.hitSpeed * 0.75) return
    }
    const loud = Math.min(x.ma, x.mb)
    for (const [n, e, mine, other, sign] of [
      [a, x.ea, x.ma, x.mb, -1],
      [b, x.eb, x.mb, x.ma, 1],
    ] as const) {
      const share = other === Infinity ? 1 : mine === Infinity ? other / (other + 400) : Math.min(1.2, (2 * other) / (mine + other))
      const speed = x.speed * share * feel.crash
      if (n && (n.state === 'split' || n.state === 'gone')) continue
      const c = n?.cluster as Cluster | null | undefined
      if (n && c) {
        if (this.time - c.hitAt > 0.12) c.hitSpeed = 0
        c.hitAt = this.time
        c.hitSpeed = Math.max(c.hitSpeed, x.speed)
        if (c.nodes.length > 1) this.shock(c, n, at, speed)
        const limit = n.structure.shatterSpeed(n)
        // The weight behind a stone crushes it at speeds it would survive on its own.
        const crush = speed * Math.min(2.4, Math.max(1, Math.sqrt((c.mass * 0.15) / n.mass)))
        if (crush > limit && n.depth < 3 && n.volume > this.grain(n.structure) * 16)
          this.smash(n, at, crush / limit, v3.copy(normal).multiplyScalar(sign), speed)
      } else if (n && n.state === 'home' && other !== Infinity) {
        const thrown = (n === a ? b : a)?.cluster as Cluster | null | undefined
        const loose = n === a ? x.eb : x.ea
        if (loose !== null) this.ram(n, loose, x, other)
        else this.knock(n, at, v1.copy(normal).multiplyScalar(sign).clone(), x.speed * feel.crash, other, thrown)
      } else if (e !== null && mine !== Infinity) {
        const info = this.game.world.get(e, Breakable)
        const data = this.game.world.get(e, Body)
        if (info && data?.rigid && speed > info.toughness) {
          const from = n === a ? b : a
          this.breakBody(e, data, at, speed, (from?.cluster as Cluster | null)?.source ?? null)
        }
      }
    }
    if (loud === Infinity || loud < 3) return
    const energy = 0.5 * loud * x.speed * x.speed
    const main = a?.cluster ? a : b?.cluster ? b : (a ?? b)
    // Between two loose things, or one and the ground, the lighter makes the noise.
    const first = main ? main === a : x.ma <= x.mb
    const [own, against] = first ? x.surfaces : [x.surfaces[1], x.surfaces[0]]
    const loose = first ? x.ea : x.eb
    const info = loose !== null ? this.game.world.get(loose, Breakable) : undefined
    const material = main?.material ?? info?.material ?? materialOf(own)
    if (energy > 40 && (main || !/flesh|skin/.test(own)))
      this.game.events.emit('debris:hit', {
        at: at.clone(),
        normal: v3
          .copy(normal)
          .multiplyScalar(first ? -1 : 1)
          .clone(),
        speed: x.speed,
        mass: loud,
        size: main ? main.radius : 0.5 * Math.cbrt(loud / materialStrength[material].density),
        material,
        against,
      })
    if (energy > 6000) this.addShake(Math.min(0.8, (energy / 4e5) ** 0.6), at)
  }

  /** Debris struck a part that is still standing. */
  private knock(n: StructureNode, at: Vector3, direction: Vector3, speed: number, mass: number, by: Cluster | null | undefined) {
    const s = n.structure
    let links = 0
    for (const b of n.bonds) if (!b.broken) links++
    // Neighbors share the blow, so a stone deep in a wall is harder to move than one on top.
    const jolt = (speed * mass) / (mass + n.mass * (1 + 0.7 * links))
    if (jolt < 1.2) return
    n.source = by?.source ?? n.source
    const limit = s.shatterSpeed(n)
    const crush = jolt * Math.min(2.4, Math.max(1, Math.sqrt((mass * 0.1) / n.mass)))
    const hit: StructureNode[] = []
    if (crush > limit && n.depth < 2 && n.volume > this.grain(s) * 12 && this.cells > 3) {
      for (const p of this.breakPart(n, at, crush / limit, 0.3)) {
        const reach = Math.max(0.15, 1 - p.position.distanceTo(at) / (n.radius * 2.2))
        p.kick.copy(direction).multiplyScalar(jolt * reach)
        hit.push(p)
      }
    } else {
      n.kick.copy(direction).multiplyScalar(jolt)
      hit.push(n)
    }
    this.sever(s, hit)
    if (s.dirty) {
      this.state(s).kicked.push(...hit)
      this.stir(s)
    } else for (const p of hit) p.kick.set(0, 0, 0)
  }

  /** A loose thing ran into a building: a thrown rock, a cannonball, a cart. It strikes everything within its own width. */
  private ram(n: StructureNode, e: Entity, x: Crash, mass: number) {
    const s = n.structure
    const data = this.game.world.get(e, Body)
    if (!data?.rigid || !x.was) return
    const press = (keep: number) => {
      data.velocity.copy(x.was as Vector3).multiplyScalar(keep)
      data.rigid?.setLinvel(data.velocity, true)
    }
    // Parts that came free leave a few at a time. Those still waiting have had their share of the push.
    const waits = (h: StructureNode) => this.time - (this.shoved.get(h) ?? -9) < 0.4
    if (waits(n)) {
      press(1)
      return
    }
    const speed = x.was.length()
    const power = x.speed * feel.crash * Math.min(2, (mass / 250) ** 0.35)
    if (power < 4) return
    const hit = this.blast(s, {
      at: x.at,
      radius: Math.cbrt(volumeOf(data.shape)) * 0.62 + 0.6,
      power,
      element: 'physical',
      direction: x.was.clone().normalize(),
      source: this.loose.get(e)?.source ?? undefined,
    })
    // Weight breaks more, but nothing leaves faster than what struck it.
    for (const h of hit) if (!h.cluster) h.kick.multiplyScalar(Math.min(1, speed / power))
    // What gives way doesn't stop a heavy thing. It goes on, less the push it gave to whatever came free.
    const struck = new Set(hit)
    const free = hit.filter((h) => !h.bonds.some((b) => !b.broken && !struck.has(b.a === h ? b.b : b.a)))
    if (!free.length) return
    let push = 0
    for (const h of free) {
      if (!waits(h)) push += h.mass * h.kick.length()
      this.shoved.set(h, this.time)
    }
    press(Math.max(0, 1 - push / (mass * speed)))
  }

  /** The weak joints inside a cluster, gathered into whole seams between its slabs. */
  private seams(c: Cluster, at: Vector3): Seam[] {
    const found = new Map<number, Seam>()
    for (const n of c.nodes)
      for (const b of n.bonds) {
        if (b.broken || b.a !== n || b.a.slab === b.b.slab) continue
        const key = Math.min(b.a.slab, b.b.slab) * 8192 + Math.max(b.a.slab, b.b.slab)
        let m = found.get(key)
        if (!m) found.set(key, (m = { key, bonds: [], energy: 0, area: 0, pull: 0, far: Infinity }))
        m.bonds.push(b)
        const k = b.health * Math.min(b.a.sound, b.b.sound)
        m.energy += b.energy * k
        m.area += b.area
        m.pull += b.tension * k * b.area
        m.far = Math.min(m.far, v1.addVectors(b.a.position, b.b.position).multiplyScalar(0.5).distanceTo(at))
      }
    return [...found.values()]
  }

  /**
   * A landing cracks what fell. Close to the blow single joints snap. The rest
   * of the energy runs along the seams between slabs, nearest and weakest
   * first, until it's spent. So a whole tower breaks its back in a short drop,
   * while one block just thuds.
   */
  private shock(c: Cluster, n: StructureNode, at: Vector3, speed: number) {
    const s = c.structure
    const reach = 1.3 + speed * 0.16
    let broke = false
    for (const n of c.nodes) {
      if (n.position.distanceTo(at) > reach * 2 + n.radius) continue
      for (const b of n.bonds) {
        if (b.broken || b.a !== n) continue
        const mid = v1.addVectors(b.a.position, b.b.position).multiplyScalar(0.5)
        const k = (speed * Math.max(0.2, 1 - mid.distanceTo(at) / (reach * 2))) / s.breakSpeed(b)
        if (k >= 1) {
          s.breakBond(b)
          broke = true
        } else if (k > 0.25 && s.damageBond(b, k * k * 0.5)) broke = true
      }
    }
    if (c.nodes.length > 3 && c.shocked !== this.ticks) {
      c.shocked = this.ticks
      let energy = 0.5 * c.mass * speed * speed * 0.45
      const rank = (m: Seam) => (m.energy / Math.max(1e-3, m.area)) * (1 + (2 * m.far) / Math.max(1, c.radius))
      for (const m of this.seams(c, at).sort((a, b) => rank(a) - rank(b) || a.key - b.key)) {
        if (energy < m.energy) {
          for (const b of m.bonds) s.damageBond(b, Math.min(0.6, energy / m.energy))
          break
        }
        energy -= m.energy
        for (const b of m.bonds) s.breakBond(b)
        broke = true
      }
    }
    if (!broke) return
    c.dirty = true
    c.struck = n
  }

  /**
   * Masonry can't hold itself together once it leans. As a tower top tips over,
   * it cracks into slabs before it reaches the ground.
   */
  private strain(c: Cluster) {
    if (!c.awake || c.field) return
    const s = c.structure
    const up = v1.set(0, 1, 0).applyQuaternion(c.quaternion)
    const from = v2.set(0, 1, 0).applyQuaternion(s.quaternion)
    const lean = Math.sqrt(Math.max(0, 1 - up.dot(from) ** 2))
    if (lean < 0.05) return
    // Stress in a leaning column grows with its height and its lean.
    let volume = 0
    for (const n of c.nodes) volume += n.volume
    const demand = (c.mass / Math.max(1e-3, volume)) * this.gravity * c.radius * lean * 1.5
    let left = Math.ceil(c.nodes.length * 0.3)
    let at: Vector3 | null = null
    for (const m of this.seams(c, c.center).sort((a, b) => a.pull / a.area - b.pull / b.area || a.key - b.key)) {
      if (left <= 0 || (m.pull / m.area) * (0.6 + 0.8 * hash01(m.key, c.nodes.length, 13, s.seed)) > demand) break
      left -= m.bonds.length
      at ??= m.bonds[0].a.position.clone()
      for (const b of m.bonds) s.breakBond(b)
    }
    if (!at) return
    c.dirty = true
    this.game.events.emit('structure:strain', { structure: s, at, material: c.nodes[0].material })
  }

  /** Break a flying part into chunks that scatter from where it struck. `normal` points away from what it hit. */
  private smash(n: StructureNode, at: Vector3, force: number, normal: Vector3, speed: number) {
    const most = Math.min(this.cells, this.births, 14)
    if (most < 2) return
    const s = n.structure
    const c = n.cluster as Cluster
    const out = normal.clone()
    const cells = this.cellsOf(n, at, force, most)
    this.cells -= cells.length
    const burning = n.burning > 0
    if (c.resting) this.unsettle(c)
    this.bare(n)
    const { nodes, lost, lostVolume } = s.split(n, cells, { hold: 0, smallest: this.grain(s) })
    this.burning.delete(n)
    const v = new Vector3()
    const scatter = Math.min(9, speed * feel.scatter)
    const dust = c.velocityAt(n.position, new Vector3())
    if (c.nodes.length > 1) {
      c.nodes.splice(c.nodes.indexOf(n), 1)
      c.dirty = true
      c.weigh()
    }
    const keep = { spin: c.spin.clone(), source: c.source, thrown: c.thrown, field: c.field }
    const from = nodes.map((p) => c.velocityAt(p.position, new Vector3()))
    n.cluster = null
    const alone = c.nodes.length === 1 && c.nodes[0] === n
    if (alone) this.dissolve(c)
    nodes.forEach((p, k) => {
      if (burning) this.burning.add(p)
      v.subVectors(p.position, at)
      v.addScaledVector(out, -v.dot(out))
      if (v.lengthSq() < 1e-6) v.set(hash01(p.id, 1, 41, s.seed) - 0.5, 0, hash01(p.id, 2, 41, s.seed) - 0.5)
      // Small chunks fly far and large ones barely move.
      const light = Math.min(1.6, (0.12 / Math.max(0.02, p.radius)) ** 0.5 + 0.3)
      v.setLength(scatter * light * (0.35 + 0.9 * hash01(p.id, 3, 41, s.seed)))
      v.addScaledVector(out, scatter * light * 0.5 * hash01(p.id, 4, 41, s.seed)).add(from[k])
      const spin = v1
        .set(hash01(p.id, 5, 41, s.seed) - 0.5, hash01(p.id, 6, 41, s.seed) - 0.5, hash01(p.id, 7, 41, s.seed) - 0.5)
        .multiplyScalar(scatter * light * 2.4)
      if ((k > 0 || !alone) && (this.births <= 0 || !this.room(p.volume))) {
        this.crumble(p, v)
        return
      }
      this.births--
      const made = this.launch([p], p.quaternion.clone(), v, spin.add(keep.spin))
      made.source = keep.source
      made.thrown = keep.thrown
    })
    s.version++
    this.game.events.emit('debris:bits', {
      at: at.clone(),
      velocity: dust.addScaledVector(out, scatter * 0.6),
      count: 6 + lost.length * 2,
      volume: lostVolume + n.volume * 0.02,
      spread: n.radius * 0.7,
      material: n.material,
    })
  }

  // --- retiring ---

  private settle(dt: number) {
    const ground = (s: Structure) => s.position.y - 60
    for (const c of this.clusters.slice()) {
      if (!c.alive) continue
      c.age += dt
      if (c.thrown > 0) c.thrown -= dt
      if (c.center.y < ground(c.structure)) {
        const { nodes } = c
        this.dissolve(c)
        for (const n of nodes) n.state = 'gone'
        c.structure.version++
        continue
      }
      if (c.field || c.forming) continue
      const calm = !c.awake || (c.velocity.lengthSq() < 0.04 && c.spin.lengthSq() < 0.12)
      c.still = calm ? c.still + dt : Math.max(0, c.still - dt * 3)
      if (c.still > (c.mass < 60 ? 0.25 : 0.6)) this.rest(c)
    }
    // The oldest small pieces go first. Slabs stay; they are what makes a ruin look like one.
    while (this.rubble.size > this.limits.rubble) {
      let least = Infinity
      let gone: StructureNode | null = null
      let look = 48
      for (const n of this.rubble) {
        if (look-- <= 0) break
        const worth = n.volume * ((n.cluster as Cluster).nodes.length > 1 ? 20 : 1)
        if (worth < least) {
          least = worth
          gone = n
        }
      }
      if (!gone) break
      this.unhitch(gone)
      gone.state = 'gone'
      gone.sunk = true
      gone.structure.version++
    }
    // Broken barrels and crates leave the books once nothing of them is left.
    if (this.ticks % 60) return
    for (const s of this.structures) {
      const f = this.state(s)
      if (!f.loose || !s.active) continue
      f.over = s.nodes.some((n) => n.state !== 'gone' && n.state !== 'split') ? 0 : f.over + 60 * dt
      if (f.over > 3) this.remove(s)
    }
  }

  /** Something stopped moving. Fix its body in place, so the solver can skip it. */
  private rest(c: Cluster) {
    c.resting = true
    c.awake = false
    c.body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    c.velocity.set(0, 0, 0)
    c.spin.set(0, 0, 0)
    this.clusters.splice(this.clusters.indexOf(c), 1)
    this.resting.add(c)
    for (const n of c.nodes) {
      n.state = 'settled'
      n.kick.set(0, 0, 0)
      this.rubble.add(n)
      // Large pieces can be climbed on. Small ones never get in anyone's way.
      const col = c.structure.colliders[n.id]
      if (col && n.volume > 0.1 && !this.occupied(n)) this.physics.setLayer(col, Layer.static)
    }
    c.structure.version++
  }

  private occupied(n: StructureNode): boolean {
    if (this.physics.overlapSphere(n.position, n.radius + 0.3, { layers: Layer.character, stale: true }).length) return true
    return this.fighters().some((e) => {
      const t = this.game.world.get(e, Transform)
      return (
        t !== undefined &&
        v1
          .copy(t.position)
          .setY(t.position.y + 0.9)
          .distanceTo(n.position) <
          n.radius + 1
      )
    })
  }

  private combat():
    | {
        near(at: Vector3, radius: number): Entity[]
        hostile(a: Entity, b: Entity): boolean
        strike(e: Entity, spec: object, from: object): unknown
      }
    | undefined {
    return this.game.maybe('combat' as never) as never
  }
  private fighters(): Entity[] {
    const c = this.clusters[0]
    return c ? (this.combat()?.near(c.center, 60) ?? []) : []
  }

  /** Heavy, fast pieces hurt whoever they hit. */
  private hurt(dt: number) {
    for (const [e, t] of this.struck) {
      if (t > dt) this.struck.set(e, t - dt)
      else this.struck.delete(e)
    }
    const combat = this.combat()
    if (!combat || feel.hurt <= 0) return
    for (const c of this.clusters) {
      const speed = c.velocity.length()
      const force = c.mass * speed
      if (speed < 3.5 || force < 90) continue
      for (const e of combat.near(c.center, c.radius + 0.6)) {
        if (this.struck.has(e) || e === c.source) continue
        // Rubble someone threw only hurts their enemies. Falling rubble has no friends.
        if (c.thrown > 0 && c.source !== null && !combat.hostile(c.source, e)) continue
        this.struck.set(e, 0.5)
        const damage = Math.min(90, 4 + 0.35 * speed * Math.min(14, c.mass ** 0.42)) * feel.hurt * (c.thrown > 0 ? 1 : 0.6)
        combat.strike(
          e,
          {
            damage,
            element: 'physical',
            poise: Math.min(80, damage * 1.6),
            knockback: Math.min(12, speed * 0.35),
            launch: force > 2500 ? 3 : 0,
            hitStop: Math.min(0.1, 0.02 + damage * 0.001),
            shake: Math.min(0.6, damage * 0.01),
            blockable: c.mass < 80,
            parryable: false,
            dodgeable: true,
            status: [],
            tags: ['debris'],
          },
          { attacker: c.source, at: c.center.clone(), direction: c.velocity.clone().normalize() },
        )
      }
    }
  }

  private addShake(k: number, at: Vector3) {
    if (k <= this.shake) return
    this.shake = k
    this.shakeAt.copy(at)
  }

  // --- repair ---

  /** @internal Take a part out of physics so that a repair can carry it. */
  carry(n: StructureNode) {
    // A chunk still standing in a broken wall leaves the books of what carries what.
    if (n.state === 'home') this.drop(n.structure, [n])
    this.unhitch(n)
    this.burning.delete(n)
    n.burning = 0
    n.sunk = false
    n.state = 'flying'
  }
  /** @internal Whatever was still coming down stops. */
  calm(s: Structure) {
    const f = this.state(s)
    s.dirty = false
    f.check = false
    f.kicked.length = 0
    f.bare.length = 0
    this.busy.delete(s)
    this.crushing = this.crushing.filter((n) => n.structure !== s)
    for (const n of s.nodes) {
      this.borne.delete(n)
      this.bearing.delete(n)
    }
  }
  /** @internal A whole piece is back in place. */
  mended(s: Structure, piece: number) {
    s.mend(piece)
    if (!s.colliders[piece]) this.addHome(s, piece)
  }
  /** @internal Everything is home: forget it was ever broken. */
  restored(s: Structure) {
    this.expose(s)
    this.forget(s)
    s.reset()
    this.frail.set(s, frailty(false))
    this.busy.delete(s)
    this.enclose(s)
    if (s.id) this.saved.delete(s.id)
    this.game.events.emit('structure:repair', { structure: s, done: true })
  }
  /** @internal A repair was interrupted: let these parts fall from where they are. */
  dropAll(nodes: StructureNode[]) {
    for (const n of nodes.sort((a, b) => b.volume - a.volume || a.id - b.id)) {
      n.kick.set(0, 0, 0)
      if (this.room(n.volume)) this.launch([n], n.quaternion.clone(), V0, V0)
      else this.crumble(n, V0)
    }
  }

  // --- saving ---

  private record(s: Structure): SavedStructure {
    const out: number[] = []
    const rubble: number[][] = []
    for (let i = 0; i < s.plan.pieces.length; i++) {
      const n = s.nodes[i]
      if (n.state === 'home') continue
      out.push(i)
      if (n.state === 'settled' || n.state === 'moving') {
        const p = s.toLocal(n.position)
        const q = q1.copy(s.quaternion).invert().multiply(n.quaternion)
        rubble.push([
          i,
          ...[p.x, p.y, p.z].map((v) => Math.round(v * 1000) / 1000),
          ...[q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1e4) / 1e4),
        ])
      }
    }
    return { out, rubble }
  }

  private applySaved(s: Structure, saved: SavedStructure) {
    if (!saved.out.length) return
    this.wake(s)
    const lying = new Map(saved.rubble.map((r) => [r[0], r]))
    for (const i of saved.out) {
      const n = s.nodes[i]
      if (n?.state !== 'home') continue
      for (const b of n.bonds) s.breakBond(b)
      this.drop(s, [n])
      this.bare(n)
      const r = lying.get(i)
      if (!r) {
        n.state = 'gone'
        continue
      }
      s.toWorld(v1.set(r[1], r[2], r[3]), n.position)
      n.quaternion.copy(s.quaternion).multiply(q1.set(r[4], r[5], r[6], r[7]).normalize())
      this.rest(this.launch([n], n.quaternion.clone(), V0, V0))
    }
    const f = this.state(s)
    f.ruined = s.measureStanding() < 0.5
    s.version++
    this.separate()
  }

  save(): Record<string, SavedStructure> {
    const data = Object.fromEntries(this.saved)
    for (const s of this.structures) if (s.id && s.active) data[s.id] = this.record(s)
    return data
  }
  load(data: Record<string, SavedStructure>) {
    this.reset()
    for (const [id, d] of Object.entries(data)) this.saved.set(id, d)
    for (const s of this.structures) {
      const d = this.saved.get(s.id)
      if (d) this.applySaved(s, d)
    }
  }
  /** Everything whole again, at once. */
  reset() {
    for (const f of this.fields.slice()) f.stop()
    this.fields.length = 0
    this.repairs.length = 0
    this.saved.clear()
    this.burning.clear()
    this.chilled.clear()
    for (const s of [...this.structures]) {
      if (!s.active) continue
      const temporary = this.state(s).loose
      this.clear(s)
      if (temporary) this.remove(s)
      else this.restored(s)
    }
  }
}

/** Colliders of broken pieces are this much smaller than they look, in meters, so that neighbors don't begin by pushing each other apart. */
const SKIN = 0.006
/** Loose things lighter than this, in kilograms, can't damage a structure by hitting it. */
const HEFT = 15
/** Chunks below this many cubic meters collide as boxes, and pass through each other. */
const CRUMB = 0.02
const layerOf = (n: StructureNode) => (n.volume < CRUMB ? Layer.crumb : Layer.debris)
/** Seconds for which fresh cuts stay smooth. */
const SLIDE = 3.5
/** Steps between looks at how loads have shifted. */
const WEIGH_EVERY = 6
/** Parts of a large group that get their moving collision in one step. */
const FORM = 90
const q2 = new Quaternion()

/** Corners of a part around its center of mass. */
function nodePoints(n: StructureNode, inset: number): Float32Array {
  const pts: number[] = []
  const { x: cx, y: cy, z: cz } = n.center
  for (const { loop: l } of n.solid.faces)
    for (let i = 0; i < l.length; i += 3) {
      const x = l[i] - cx
      const y = l[i + 1] - cy
      const z = l[i + 2] - cz
      let seen = false
      for (let j = 0; j < pts.length; j += 3)
        if (Math.abs(pts[j] - x) < 1e-4 && Math.abs(pts[j + 1] - y) < 1e-4 && Math.abs(pts[j + 2] - z) < 1e-4) {
          seen = true
          break
        }
      if (!seen) pts.push(x, y, z)
    }
  if (inset > 0)
    for (let j = 0; j < pts.length; j += 3) {
      const len = hypot(pts[j], pts[j + 1], pts[j + 2])
      const k = Math.max(0.6, 1 - (inset * 1.5) / Math.max(1e-6, len))
      pts[j] *= k
      pts[j + 1] *= k
      pts[j + 2] *= k
    }
  return new Float32Array(pts)
}

/** The direction in which a part has no neighbors, if there is one: through the face of a wall, or up from a floor. */
function wayOut(n: StructureNode, out: Vector3): boolean {
  let best = -1
  let least = Infinity
  let total = 0
  for (let k = 0; k < 3; k++) {
    axes[k].set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(n.quaternion)
    covered[k] = 0
  }
  const { quaternion } = n.structure
  for (const b of n.bonds) {
    if (b.broken) continue
    out.set(b.nx, b.ny, b.nz).applyQuaternion(quaternion)
    for (let k = 0; k < 3; k++) covered[k] += b.area * out.dot(axes[k]) ** 2
  }
  for (let k = 0; k < 3; k++) {
    total += covered[k]
    if (covered[k] < least) {
      least = covered[k]
      best = k
    }
  }
  if (total <= 0 || least > total * 0.12) return false
  out.copy(axes[best])
  return true
}
const axes = [new Vector3(), new Vector3(), new Vector3()]
const covered = [0, 0, 0]

/** How well an element takes hold of a part. Wind needs something broad and light. */
function grip(n: StructureNode, element: Element): number {
  if (element === 'wind') return Math.min(1.15, Math.max(0.03, (n.radius * n.radius * 24) / n.mass))
  return { frost: 0.7, light: 0.8, nature: 0.8, water: 0.8 }[element as 'frost'] ?? 1
}

/** Which way something lies, as one of 24 directions. */
function binOf(d: Vector3): number {
  const ax = Math.abs(d.x)
  const ay = Math.abs(d.y)
  const az = Math.abs(d.z)
  const [axis, major, u, v] = ax >= ay && ax >= az ? [0, d.x, d.y, d.z] : ay >= az ? [1, d.y, d.x, d.z] : [2, d.z, d.x, d.y]
  return axis * 8 + (major > 0 ? 4 : 0) + (u > 0 ? 2 : 0) + (v > 0 ? 1 : 0)
}

/** A plan for something made of one solid. */
function solo(shape: Shape, material: StructureMaterial): StructurePlan {
  return { pieces: [{ shape, position: [0, 0, 0], quaternion: [0, 0, 0, 1], volume: volumeOf(shape), material }], bonds: [] }
}

/** Shapes that were only ever held together by being one body. */
function loosely(parts: BodyPart[], material: (p: BodyPart) => StructureMaterial): StructurePlan {
  const pieces = parts.map((p) => ({
    shape: p.shape,
    position: [...(p.position ?? [0, 0, 0])] as [number, number, number],
    quaternion: [...(p.quaternion ?? [0, 0, 0, 1])] as [number, number, number, number],
    volume: volumeOf(p.shape),
    material: material(p),
  }))
  return { pieces, bonds: [] }
}

export interface DestructionOptions {
  /** Budgets. By default they follow the graphics quality. */
  quality?: 'low' | 'medium' | 'high' | 'ultra'
  limits?: Partial<DestructionLimits>
  /** Break a tower out of sight while loading, so that the first real hit doesn't stall. By default this happens only in browsers. */
  rehearse?: boolean
}

let rehearsed: Promise<void> | undefined
/**
 * Browsers compile code when it first runs, and breaking a building runs a lot
 * of it at once. So do it once in a world of its own, before anybody is watching.
 */
const rehearse = () => {
  rehearsed ??= (async () => {
    const game = new Game({ id: 'rehearsal', storage: new MemoryStorage() })
    await game.use(physicsModule(), destructionModule({ quality: 'low', rehearse: false }))
    game.service('physics').addStatic({ kind: 'box', half: [40, 1, 40] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain })
    const d = game.service('destruction')
    d.add({ plan: towerPlan({ height: 3.4, radius: 1.3, top: 'roof' }), position: new Vector3(), seed: 1 })
    game.advance(0.1)
    d.impact({ at: new Vector3(1, 1, 0), radius: 2.2, power: 45, element: 'physical' })
    game.advance(0.8)
    game.dispose()
  })()
  return rehearsed
}

/** Breakable buildings and props. Needs `physicsModule`. Drawing is separate: see `destructionViewModule` in `@gf/vfx`. */
export function destructionModule(o: DestructionOptions = {}): GameModule {
  return {
    name: 'destruction',
    needs: ['physics'],
    async init(game) {
      if (o.rehearse ?? typeof document !== 'undefined') await rehearse()
      const physics = game.service('physics')
      const quality = o.quality ?? (game.maybe('render' as never) as { quality?: { name?: string } } | undefined)?.quality?.name ?? 'high'
      const d = new DestructionService(game, physics, { ...(destructionLimits[quality] ?? destructionLimits.high), ...o.limits })
      game.provide('destruction', d)
      const { world, events } = game
      const build = (e: Entity) => {
        const b = world.get(e, Breakable)
        const t = world.get(e, Transform)
        if (!b?.plan || !t || b.structure || world.has(e, Body)) return
        if (!b.plan.pieces.some((p) => p.anchored))
          throw new Error(
            `Breakable entity ${e} has no anchored pieces and no Body. Mark the pieces that rest on the ground as anchored, or add a Body if it should move.`,
          )
        b.structure = d.add({
          plan: b.plan,
          position: t.position,
          quaternion: t.quaternion,
          id: b.id,
          seed: b.seed,
          strength: b.strength,
          entity: e,
        })
      }
      // Components arrive one at a time, so wait until the whole entity exists.
      const fresh = new Set<Entity>()
      world.onAdd(Breakable, (e) => fresh.add(e))
      world.onAdd(Body, (e) => fresh.add(e))
      world.onRemove(Breakable, (_e, b) => b.structure && d.remove(b.structure))
      game.system('fixed', Order.fixed.physics - 20, 'destruction:begin', () => {
        for (const e of fresh) {
          if (!world.exists(e)) {
            fresh.delete(e)
            continue
          }
          const body = world.get(e, Body)
          if (body && !body.rigid) continue
          fresh.delete(e)
          if (!body) {
            build(e)
            continue
          }
          const { rigid } = body
          if (!rigid || body.type !== 'dynamic') continue
          // A thrown rock breaks a wall whether or not it can break itself. Lighter things only bounce off.
          if (rigid.mass() < HEFT && !world.has(e, Breakable)) continue
          for (let i = 0; i < rigid.numColliders(); i++) {
            rigid.collider(i).setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
            rigid.collider(i).setContactForceEventThreshold(rigid.mass() * 60)
          }
        }
      })
      game.system('fixed', Order.fixed.physics - 10, 'destruction', (dt) => d.before(dt))
      physics.onContact((a, b, force) => d.heard(a, b, force))
      physics.onStep(() => d.stepped())
      events.on('world:impact', (i) => d.impact(i))
      game.saves.register({ key: 'destruction', version: 1, save: () => d.save(), load: (data) => d.load(data), reset: () => d.reset() })
    },
  }
}
