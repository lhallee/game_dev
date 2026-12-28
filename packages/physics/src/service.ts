import RAPIER from '@dimforge/rapier3d-compat'
import { defineComponent, type Entity, type Game, type GameModule, Order, Transform, type TransformData, tune } from '@gf/core'
import { type Quaternion, Vector3 } from 'three'
import { AnyLayer, groupsFor, Layer, queryGroups, Solid } from './layers.ts'
import { poolVectors, trim } from './lean.ts'

declare module '@gf/core' {
  interface ServiceMap {
    physics: PhysicsService
  }
}

type Vec = readonly [number, number, number]

export type Shape =
  | { kind: 'box'; half: Vec }
  | { kind: 'sphere'; radius: number }
  /** `halfHeight` is half the length of the straight part, not counting the round ends. */
  | { kind: 'capsule'; halfHeight: number; radius: number }
  | { kind: 'cylinder'; halfHeight: number; radius: number }
  | { kind: 'hull'; points: Float32Array }
  | { kind: 'mesh'; vertices: Float32Array; indices: Uint32Array }
  /**
   * A square grid of heights centered on its position. `heights` holds
   * `(cells + 1)²` values, row by row from -Z to +Z, each row from -X to +X.
   */
  | { kind: 'heightfield'; cells: number; size: number; heights: Float32Array }

export interface ColliderOptions {
  layer?: number
  friction?: number
  restitution?: number
  /** Material name for footsteps, impacts, and effects: 'stone', 'wood', 'snow'... */
  surface?: string
  /** The entity that queries should report when they hit this collider. */
  entity?: Entity
  /** Which part of that entity this is, for things made of many colliders. Queries report it as `hit.part`. */
  part?: number
  /** For one collider that stands for many parts: says which of them is at a point. */
  pick?: (point: Vector3) => { part: number; surface: string }
}

/** One of several shapes that make up a body. Queries report its place in the list as `hit.part`. */
export interface BodyPart extends ColliderOptions {
  shape: Shape
  /** Where it sits in the body. */
  position?: Vec
  quaternion?: readonly [number, number, number, number]
  /** Kilograms per cubic meter, if it differs from the body's. */
  density?: number
}

/** Gives an entity a rigid body. The body is created and removed with the component. */
export interface BodyData extends ColliderOptions {
  /** `dynamic` is moved by physics, `kinematic` by its Transform, `fixed` by nothing. */
  type: 'dynamic' | 'kinematic' | 'fixed'
  shape: Shape
  /** Several shapes that move as one, for tables, doors with frames, and buckets. Used instead of `shape`. */
  parts: BodyPart[] | null
  /** Kilograms per cubic meter. */
  density: number
  linearDamping: number
  angularDamping: number
  gravityScale: number
  /** Continuous collision, for things fast enough to skip through walls. */
  ccd: boolean
  velocity: Vector3
  angularVelocity: Vector3
  /** @internal */
  rigid: RAPIER.RigidBody | null
}

export const Body = defineComponent<BodyData>('Body', () => ({
  type: 'dynamic',
  shape: { kind: 'box', half: [0.5, 0.5, 0.5] },
  parts: null,
  density: 500,
  linearDamping: 0.02,
  angularDamping: 0.05,
  gravityScale: 1,
  ccd: false,
  velocity: new Vector3(),
  angularVelocity: new Vector3(),
  rigid: null,
}))

export interface QueryFilter {
  /** Combine with `|`: `Layer.terrain | Layer.static`. Defaults to `Solid`. */
  layers?: number
  ignore?: Entity
  /** Only what never moves: no loose bodies, and none that something else moves. Asking `accept` about each one costs several times as much. */
  still?: boolean
  /** Return false to look past a collider. */
  accept?: (entity: Entity | null, collider: RAPIER.Collider) => boolean
  /** Rays and overlaps only: make do with what was there after the last step, and miss colliders added since. Much cheaper while things are breaking. */
  stale?: boolean
}

export interface Hit {
  point: Vector3
  /** Points away from the surface that was hit. */
  normal: Vector3
  /** Meters travelled before touching. */
  distance: number
  entity: Entity | null
  layer: number
  surface: string
  collider: RAPIER.Collider
  /** The part of the entity that was hit, if it has parts. -1 otherwise. */
  part: number
}

export interface StaticHandle {
  collider: RAPIER.Collider
  remove(): void
}

export interface Tag {
  entity: Entity | null
  layer: number
  surface: string
  part: number
  pick?: ColliderOptions['pick']
}

/** A square of terrain that is solid right now: its middle, and half its width. */
interface Field {
  x: number
  z: number
  half: number
}

/** Two colliders pressed together harder than either one's force threshold. */
export type ContactListener = (a: number, b: number, force: number) => void

const settings = tune('physics', { gravity: 13.5, substeps: 1 })
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }
const UP = new Vector3(0, 1, 0)
const STILL = { x: 0, y: 0, z: 0 }
const flagsOf = (f: QueryFilter) => (f.still ? RAPIER.QueryFilterFlags.ONLY_FIXED : undefined)
const within = (f: Field, x: number, z: number) => Math.abs(x - f.x) <= f.half && Math.abs(z - f.z) <= f.half

/**
 * Collision and rigid bodies. Every position in this API is an absolute world
 * position. The service keeps its own origin because the solver works in
 * 32-bit floats, which are too coarse far from zero.
 */
export class PhysicsService {
  readonly world: RAPIER.World
  private readonly game: Game
  private readonly tags = new Map<number, Tag>()
  private readonly origin = new Vector3()
  private readonly shapes = new Map<string, RAPIER.Shape>()
  /** New or moved colliders are invisible to queries until the next step. */
  private stale = false
  private readonly queue = new RAPIER.EventQueue(true)
  private readonly contactListeners = new Set<ContactListener>()
  private readonly stepListeners = new Set<() => void>()
  private readonly builders = new Set<(at: Vector3, radius: number) => void>()
  private readonly fields = new Set<Field>()
  /** Loose things whose ground isn't solid right now. */
  private readonly waiting = new Set<RAPIER.RigidBody>()

  constructor(game: Game) {
    this.game = game
    this.world = new RAPIER.World({ x: 0, y: -settings.gravity, z: 0 })
    this.world.timestep = game.time.fixedDt
    this.origin.copy(game.origin)
    trim(this.world)
  }

  // --- queries ---

  raycast(from: Vector3, dir: Vector3, maxDistance: number, filter: QueryFilter = {}): Hit | null {
    if (!filter.stale) this.refresh()
    const ray = new RAPIER.Ray(this.local(from), dir)
    const h = this.world.castRayAndGetNormal(
      ray,
      maxDistance,
      true,
      flagsOf(filter),
      queryGroups(filter.layers ?? Solid),
      undefined,
      undefined,
      this.predicate(filter),
    )
    if (!h) return null
    const d = h.timeOfImpact
    return this.hit(h.collider, d, new Vector3(from.x + dir.x * d, from.y + dir.y * d, from.z + dir.z * d), h.normal)
  }

  /** Is the straight line between two points free of obstacles? */
  clear(a: Vector3, b: Vector3, filter: QueryFilter = {}): boolean {
    const d = scratch.subVectors(b, a)
    const len = d.length()
    return len < 1e-4 || !this.raycast(a, d.divideScalar(len).clone(), len, filter)
  }

  sphereCast(from: Vector3, radius: number, dir: Vector3, maxDistance: number, filter: QueryFilter = {}): Hit | null {
    return this.shapeCast(
      this.shape(`s${radius}`, () => new RAPIER.Ball(radius)),
      from,
      IDENTITY,
      dir,
      maxDistance,
      filter,
    )
  }

  /** Sweep an upright capsule. `center` is its middle. */
  capsuleCast(
    center: Vector3,
    halfHeight: number,
    radius: number,
    dir: Vector3,
    maxDistance: number,
    filter: QueryFilter = {},
  ): Hit | null {
    const s = this.shape(`c${halfHeight},${radius}`, () => new RAPIER.Capsule(halfHeight, radius))
    return this.shapeCast(s, center, IDENTITY, dir, maxDistance, filter)
  }

  overlapSphere(center: Vector3, radius: number, filter: QueryFilter = {}): Entity[] {
    return this.overlap(
      this.shape(`s${radius}`, () => new RAPIER.Ball(radius)),
      center,
      IDENTITY,
      filter,
    )
  }
  overlapCapsule(center: Vector3, halfHeight: number, radius: number, rotation: Quaternion | null, filter: QueryFilter = {}): Entity[] {
    return this.overlap(
      this.shape(`c${halfHeight},${radius}`, () => new RAPIER.Capsule(halfHeight, radius)),
      center,
      rotation ?? IDENTITY,
      filter,
    )
  }
  overlapBox(center: Vector3, half: Vec, rotation: Quaternion | null, filter: QueryFilter = {}): Entity[] {
    return this.overlap(
      this.shape(`b${half}`, () => new RAPIER.Cuboid(...half)),
      center,
      rotation ?? IDENTITY,
      filter,
    )
  }

  /** Would an upright capsule fit here without touching anything solid? */
  capsuleFits(center: Vector3, halfHeight: number, radius: number, filter: QueryFilter = {}): boolean {
    this.refresh()
    const s = this.shape(`c${halfHeight},${radius}`, () => new RAPIER.Capsule(halfHeight, radius))
    return !this.world.intersectionWithShape(
      this.local(center),
      IDENTITY,
      s,
      flagsOf(filter),
      queryGroups(filter.layers ?? Solid),
      undefined,
      undefined,
      this.predicate(filter),
    )
  }

  // --- static colliders ---

  /** Add collision that never moves: terrain tiles, building walls, rocks. */
  addStatic(shape: Shape, position: Vector3, rotation: Quaternion | null = null, o: ColliderOptions = {}): StaticHandle {
    const desc = describe(shape)
    const p = this.local(position)
    desc.setTranslation(p.x, p.y, p.z)
    if (rotation) desc.setRotation(rotation)
    const collider = this.create(desc, { layer: Layer.static, ...o })
    const field = shape.kind === 'heightfield' && o.layer === Layer.terrain ? { x: position.x, z: position.z, half: shape.size / 2 } : null
    if (field) {
      this.fields.add(field)
      this.resume(field)
    }
    // The land changes all the time as people move about, and everyone can ask it for its height.
    const news =
      (o.layer ?? Layer.static) !== Layer.terrain && this.builders.size > 0 ? { at: position.clone(), radius: reachOf(shape) } : null
    const tell = () => {
      if (news) for (const fn of this.builders) fn(news.at, news.radius)
    }
    tell()
    return {
      collider,
      remove: () => {
        if (!this.tags.delete(collider.handle)) return
        if (field) {
          this.fields.delete(field)
          this.suspend(field)
        }
        this.world.removeCollider(collider, false)
        this.stale = true
        tell()
      },
    }
  }
  /**
   * Hear when something that never moves is put up or taken away: a wall, a
   * rock, a tree. Anyone who keeps a map of the way around things needs this.
   * Terrain isn't reported. Returns a function that stops listening.
   */
  onStatic(fn: (at: Vector3, radius: number) => void): () => void {
    this.builders.add(fn)
    return () => this.builders.delete(fn)
  }

  /** Is there terrain to stand on at this place right now? A land that loads as players move is solid only around them. */
  hasTerrain(x: number, z: number): boolean {
    for (const f of this.fields) if (within(f, x, z)) return true
    return false
  }

  // --- for modules that manage their own rigid bodies ---

  /** Add a collider to a body, or to the world if `parent` is left out, and register what it is. */
  addCollider(desc: RAPIER.ColliderDesc, o: ColliderOptions = {}, parent?: RAPIER.RigidBody): RAPIER.Collider {
    return this.create(desc, o, parent)
  }
  removeCollider(c: RAPIER.Collider, wake = true) {
    this.tags.delete(c.handle)
    this.world.removeCollider(c, wake)
    this.stale = true
  }
  /** Change what a collider counts as, and so what it touches. */
  setLayer(c: RAPIER.Collider, layer: number) {
    const tag = this.tags.get(c.handle)
    if (!tag || tag.layer === layer) return
    tag.layer = layer
    c.setCollisionGroups(groupsFor(layer))
    c.setSolverGroups(groupsFor(layer))
  }
  /** Remove a body created directly on `world`, and forget its colliders. */
  removeBody(r: RAPIER.RigidBody) {
    this.waiting.delete(r)
    for (let i = 0; i < r.numColliders(); i++) this.tags.delete(r.collider(i).handle)
    this.world.removeRigidBody(r)
    this.stale = true
  }

  /**
   * Hear about hard contacts. A collider takes part once it has the
   * `CONTACT_FORCE_EVENTS` flag and a force threshold. Runs in the middle of a
   * step: take notes, and change the world later. Returns a function that stops listening.
   */
  onContact(fn: ContactListener): () => void {
    this.contactListeners.add(fn)
    return () => this.contactListeners.delete(fn)
  }
  /** Run after every solver step, before entities receive their new positions. */
  onStep(fn: () => void): () => void {
    this.stepListeners.add(fn)
    return () => this.stepListeners.delete(fn)
  }

  // --- forces ---

  /** Push everything dynamic away from a point. `impulse` is meters per second for a body at the center. */
  explode(center: Vector3, radius: number, impulse: number, o: { upward?: number; layers?: number } = {}): Entity[] {
    const { upward = 0.35, layers = Layer.dynamic | Layer.debris } = o
    const hit = this.overlapSphere(center, radius, { layers })
    for (const e of hit) {
      const b = this.game.world.get(e, Body)?.rigid
      if (!b?.isDynamic()) continue
      const d = this.absolute(b.translation()).sub(center)
      const dist = Math.max(0.2, d.length())
      const k = Math.max(0, 1 - dist / radius) ** 0.7 * impulse * b.mass()
      d.divideScalar(dist)
      d.y += upward
      d.normalize().multiplyScalar(k)
      b.applyImpulse(d, true)
      const spin = scratch.set(d.z, d.x * 0.3, -d.x).multiplyScalar(0.18)
      b.applyTorqueImpulse(spin, true)
    }
    return hit
  }

  /** Change an entity's velocity by `dv`, whatever its mass. */
  push(e: Entity, dv: Vector3) {
    const b = this.game.world.get(e, Body)?.rigid
    if (b?.isDynamic()) b.applyImpulse(scratch.copy(dv).multiplyScalar(b.mass()), true)
  }

  setVelocity(e: Entity, v: Vector3) {
    this.game.world.get(e, Body)?.rigid?.setLinvel(v, true)
  }

  // --- coordinates, for modules that talk to Rapier directly ---

  local(p: { x: number; y: number; z: number }, out = new Vector3()): Vector3 {
    return out.set(p.x - this.origin.x, p.y - this.origin.y, p.z - this.origin.z)
  }
  absolute(p: { x: number; y: number; z: number }, out = new Vector3()): Vector3 {
    return out.set(p.x + this.origin.x, p.y + this.origin.y, p.z + this.origin.z)
  }

  // --- internals ---

  /** @internal */
  _create(e: Entity, body: BodyData, t: TransformData) {
    const desc =
      body.type === 'dynamic'
        ? RAPIER.RigidBodyDesc.dynamic()
        : body.type === 'kinematic'
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.fixed()
    const p = this.local(t.position)
    desc.setTranslation(p.x, p.y, p.z).setRotation(t.quaternion)
    desc.setLinearDamping(body.linearDamping).setAngularDamping(body.angularDamping)
    desc.setGravityScale(body.gravityScale).setCcdEnabled(body.ccd)
    const rigid = this.world.createRigidBody(desc)
    rigid.setLinvel(body.velocity, true)
    rigid.setAngvel(body.angularVelocity, true)
    const parts: BodyPart[] = body.parts ?? [body]
    parts.forEach((p, i) => {
      const shape = describe(p.shape)
      if (body.parts && p.position) shape.setTranslation(...p.position)
      if (body.parts && p.quaternion) shape.setRotation({ x: p.quaternion[0], y: p.quaternion[1], z: p.quaternion[2], w: p.quaternion[3] })
      if (body.type === 'dynamic') shape.setDensity(p.density ?? body.density)
      this.create(
        shape,
        { layer: body.type === 'dynamic' ? Layer.dynamic : Layer.static, ...body, ...p, entity: e, part: body.parts ? i : -1 },
        rigid,
      )
    })
    body.rigid = rigid
  }

  /** @internal */
  _remove(body: BodyData) {
    const r = body.rigid
    if (!r) return
    this.waiting.delete(r)
    for (let i = 0; i < r.numColliders(); i++) this.tags.delete(r.collider(i).handle)
    this.world.removeRigidBody(r)
    body.rigid = null
    this.stale = true
  }

  /** @internal */
  _step(dt: number) {
    const { world } = this.game
    world.each([Body, Transform], (_e, b, t) => {
      if (b.type === 'kinematic' && b.rigid) {
        b.rigid.setNextKinematicTranslation(this.local(t.position, scratch))
        b.rigid.setNextKinematicRotation(t.quaternion)
      }
    })
    this.world.gravity.y = -settings.gravity
    const n = Math.max(1, Math.round(settings.substeps))
    this.world.timestep = dt / n
    for (let i = 0; i < n; i++) {
      this.world.step(this.queue)
      if (this.contactListeners.size)
        this.queue.drainContactForceEvents((e) => {
          for (const fn of this.contactListeners) fn(e.collider1(), e.collider2(), e.totalForceMagnitude())
        })
      for (const fn of this.stepListeners) fn()
    }
    this.stale = false
    // The land sits in another package, so ask for it by name.
    const land = this.game.maybe('land' as never) as { heightAt(x: number, z: number): number } | undefined
    world.each([Body, Transform], (_e, b, t) => {
      if (b.type !== 'dynamic' || !b.rigid || b.rigid.isSleeping() || !b.rigid.isEnabled()) return
      this.absolute(b.rigid.translation(), t.position)
      if (land && !this.hasTerrain(t.position.x, t.position.z)) this.settle(b.rigid, t.position, land.heightAt(t.position.x, t.position.z))
      const q = b.rigid.rotation()
      t.quaternion.set(q.x, q.y, q.z, q.w)
      b.velocity.copy(b.rigid.linvel() as Vector3)
      b.angularVelocity.copy(b.rigid.angvel() as Vector3)
    })
  }

  // Land is solid only near players. What lies on it further out stays put until someone comes, instead of falling out of the world.

  private suspend(f: Field) {
    this.world.forEachRigidBody((b) => {
      if (!b.isDynamic() || !b.isEnabled()) return
      const { x, z } = this.absolute(b.translation(), scratch)
      if (!within(f, x, z) || this.hasTerrain(x, z)) return
      const v = b.linvel()
      if (b.isSleeping() || v.x * v.x + v.y * v.y + v.z * v.z < 0.25) this.wait(b)
    })
  }
  private wait(b: RAPIER.RigidBody) {
    b.setEnabled(false)
    this.waiting.add(b)
  }
  private resume(f: Field) {
    for (const b of this.waiting) {
      const { x, z } = this.absolute(b.translation(), scratch)
      if (!within(f, x, z)) continue
      b.setEnabled(true)
      this.waiting.delete(b)
    }
  }
  /** Lay something down where it reaches land that isn't solid. */
  private settle(b: RAPIER.RigidBody, at: Vector3, ground: number) {
    // Written so that an unknown height leaves it alone.
    if (!(at.y - ground < 6)) return
    // How far it reaches below its middle, feeling under each of its parts.
    let under = 0
    const from = b.translation().y - 6
    for (let i = 0; i < b.numColliders(); i++) {
      const c = b.collider(i)
      const { x, z } = c.translation()
      const d = c.castRay(new RAPIER.Ray({ x, y: from, z }, UP), 6, true)
      if (d >= 0) under = Math.max(under, 6 - d)
    }
    if (at.y - under > ground) return
    at.y = ground + under
    b.setTranslation(this.local(at, scratch), false)
    b.setLinvel(STILL, false)
    b.setAngvel(STILL, false)
    this.wait(b)
  }

  /** @internal */
  _shift(d: { dx: number; dy: number; dz: number }) {
    this.origin.x += d.dx
    this.origin.y += d.dy
    this.origin.z += d.dz
    const move = (p: { x: number; y: number; z: number }) => ({ x: p.x - d.dx, y: p.y - d.dy, z: p.z - d.dz })
    this.world.forEachRigidBody((b) => b.setTranslation(move(b.translation()), false))
    this.world.forEachCollider((c) => {
      if (!c.parent()) c.setTranslation(move(c.translation()))
    })
    this.stale = true
  }

  private create(desc: RAPIER.ColliderDesc, o: ColliderOptions, parent?: RAPIER.RigidBody): RAPIER.Collider {
    const layer = o.layer ?? Layer.static
    desc.setCollisionGroups(groupsFor(layer)).setSolverGroups(groupsFor(layer))
    desc.setFriction(o.friction ?? 0.7).setRestitution(o.restitution ?? 0.05)
    if (layer === Layer.trigger) desc.setSensor(true)
    const c = this.world.createCollider(desc, parent)
    this.tags.set(c.handle, { entity: o.entity ?? null, layer, surface: o.surface ?? 'stone', part: o.part ?? -1, pick: o.pick })
    this.stale = true
    return c
  }

  private predicate(f: QueryFilter) {
    if (f.ignore === undefined && !f.accept) return undefined
    return (c: RAPIER.Collider) => {
      const e = this.tags.get(c.handle)?.entity ?? null
      if (f.ignore !== undefined && e === f.ignore) return false
      return f.accept ? f.accept(e, c) : true
    }
  }

  private shapeCast(shape: RAPIER.Shape, from: Vector3, rot: RAPIER.Rotation, dir: Vector3, max: number, f: QueryFilter): Hit | null {
    this.refresh()
    const h = this.world.castShape(
      this.local(from),
      rot,
      dir,
      shape,
      0,
      max,
      true,
      flagsOf(f),
      queryGroups(f.layers ?? Solid),
      undefined,
      undefined,
      this.predicate(f),
    )
    return h ? this.hit(h.collider, h.time_of_impact, this.absolute(h.witness1), h.normal1) : null
  }

  private overlap(shape: RAPIER.Shape, at: Vector3, rot: RAPIER.Rotation, f: QueryFilter): Entity[] {
    if (!f.stale) this.refresh()
    const found = new Set<Entity>()
    this.world.intersectionsWithShape(
      this.local(at),
      rot,
      shape,
      (c) => {
        const e = this.tags.get(c.handle)?.entity
        if (e != null) found.add(e)
        return true
      },
      flagsOf(f),
      queryGroups(f.layers ?? AnyLayer),
      undefined,
      undefined,
      this.predicate(f),
    )
    return [...found]
  }

  private hit(c: RAPIER.Collider, distance: number, point: Vector3, normal: { x: number; y: number; z: number }): Hit {
    const tag = this.tags.get(c.handle)
    const picked = tag?.pick?.(point)
    return {
      point,
      normal: new Vector3(normal.x, normal.y, normal.z),
      distance,
      entity: tag?.entity ?? null,
      layer: tag?.layer ?? Layer.static,
      surface: picked?.surface ?? tag?.surface ?? 'stone',
      collider: c,
      part: picked?.part ?? tag?.part ?? -1,
    }
  }

  private shape(key: string, make: () => RAPIER.Shape): RAPIER.Shape {
    let s = this.shapes.get(key)
    if (!s) {
      if (this.shapes.size > 256) this.shapes.clear()
      this.shapes.set(key, (s = make()))
    }
    return s
  }

  /** What a collider was registered as. For modules that run their own Rapier queries. */
  tagOf(c: RAPIER.Collider): Readonly<Tag> | undefined {
    return this.tags.get(c.handle)
  }

  /** Make queries see colliders added, moved, or removed since the last step. Every query here does it already. */
  refresh() {
    if (!this.stale) return
    this.stale = false
    const dt = this.world.timestep
    this.world.timestep = BLINK
    this.world.step()
    this.world.timestep = dt
  }
}

const scratch = new Vector3()

/** Meters from a shape's middle to its furthest point. */
function reachOf(s: Shape): number {
  if (s.kind === 'box') return Math.hypot(...s.half)
  if (s.kind === 'sphere') return s.radius
  if (s.kind === 'capsule' || s.kind === 'cylinder') return s.halfHeight + s.radius
  if (s.kind === 'heightfield') return s.size
  const p = s.kind === 'hull' ? s.points : s.vertices
  let far = 0
  for (let i = 0; i < p.length; i += 3) far = Math.max(far, p[i] ** 2 + p[i + 1] ** 2 + p[i + 2] ** 2)
  return Math.sqrt(far)
}

/**
 * Rapier only updates its search tree when it steps. The step can't be zero
 * seconds long: that drops untouched colliders out of the tree until the next
 * step, and characters lose the ground under their feet.
 */
const BLINK = 1e-5

/** The Rapier description of a shape. */
export function describe(s: Shape): RAPIER.ColliderDesc {
  const C = RAPIER.ColliderDesc
  switch (s.kind) {
    case 'box':
      return C.cuboid(...s.half)
    case 'sphere':
      return C.ball(s.radius)
    case 'capsule':
      return C.capsule(s.halfHeight, s.radius)
    case 'cylinder':
      return C.cylinder(s.halfHeight, s.radius)
    case 'hull': {
      const d = C.convexHull(s.points)
      if (!d) throw new Error('Convex hull is degenerate: its points lie on a line or plane')
      return d
    }
    case 'mesh':
      return C.trimesh(s.vertices, s.indices)
    case 'heightfield': {
      // Rapier stores heights column by column, with columns along X.
      const n = s.cells + 1
      const h = new Float32Array(n * n)
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) h[x * n + z] = s.heights[z * n + x]
      return C.heightfield(s.cells, s.cells, h, { x: s.size, y: 1, z: s.size })
    }
  }
}

/** The volume of a shape in cubic meters, close enough for mass and debris budgets. */
/** Loaded once for every game on the page. Overlapping loads would each create a separate solver, and mixing those corrupts memory. */
let loading: Promise<void> | undefined
const loadRapier = () => (loading ??= RAPIER.init().then(poolVectors))

export function physicsModule(): GameModule {
  return {
    name: 'physics',
    async init(game) {
      await loadRapier()
      const p = new PhysicsService(game)
      game.provide('physics', p)
      // A body needs a place, whichever component arrives first.
      game.world.onAdd(Body, (e, b) => {
        const t = game.world.get(e, Transform)
        if (t && !b.rigid) p._create(e, b, t)
      })
      game.world.onAdd(Transform, (e, t) => {
        const b = game.world.get(e, Body)
        if (b && !b.rigid) p._create(e, b, t)
      })
      game.world.onRemove(Body, (_e, b) => p._remove(b))
      game.events.on('origin:shift', (d) => p._shift(d))
      game.system('fixed', Order.fixed.physics, 'physics:step', (dt) => p._step(dt))
    },
    dispose: (game) => game.service('physics').world.free(),
  }
}

export { RAPIER, UP }
