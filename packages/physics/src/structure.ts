import type RAPIER from '@dimforge/rapier3d-compat'
import { type Entity, hash01 } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { boundsOf, type Cell, type ConvexSolid, measure } from './fracture.ts'
import { type Block, blocksOf } from './structure-blocks.ts'
import { type Contact, contactBetween, pieceSolid, placeSolid, shapeSolid } from './structure-geometry.ts'
import { materialStrength } from './structure-materials.ts'
import { StressSolver } from './structure-stress.ts'
import type { StructureBond, StructureMaterial, StructurePlan } from './structure-types.ts'

/**
 * Where a part is in its life.
 *   home     standing where it was built
 *   moving   loose, carried by a rigid body
 *   settled  came to rest somewhere else
 *   flying   on its way back home during a repair
 *   split    broken into smaller parts, which are nodes of their own
 *   gone     sank away, burned up, or crumbled to dust
 */
export type NodeState = 'home' | 'moving' | 'settled' | 'flying' | 'split' | 'gone'

/** One part of a structure: a whole piece from the plan, or a chunk of one. */
export interface StructureNode {
  readonly id: number
  readonly structure: Structure
  /** The piece of the plan it is or came from. */
  readonly piece: number
  /** The node it was broken from, or null for a whole piece. */
  readonly parent: StructureNode | null
  readonly material: StructureMaterial
  /** Its shape, in the coordinates of the whole piece. Every chunk of a piece shares them. */
  readonly solid: ConvexSolid
  /** Center of mass in those coordinates. */
  readonly center: Vector3
  readonly volume: number
  /** Kilograms. */
  readonly mass: number
  /** From the center of mass to the farthest corner. */
  readonly radius: number
  /** How many times it has been broken. */
  readonly depth: number
  readonly anchored: boolean
  /** Where its center of mass belongs, relative to the structure. */
  readonly home: Vector3
  /** Which slab of masonry it belongs to. Joints between slabs are weak, so slabs come away whole. */
  slab: number
  state: NodeState
  /** It is gone because it sank into the ground, rather than turning to dust. */
  sunk: boolean
  /** World position of its center of mass, and its orientation. Kept current while it is away from home. */
  readonly position: Vector3
  readonly quaternion: Quaternion
  readonly bonds: Bond[]
  /** Speed waiting to be given to it when it comes loose. */
  readonly kick: Vector3
  /** 1 is sound. Fire, frost, and water lower it. */
  sound: number
  /** Seconds of burning left. */
  burning: number
  /** 0..1, for drawing. */
  char: number
  frost: number
  /** 0..1: how hard something is tugging at it before it comes loose. */
  shake: number
  /** Whoever broke it loose, so that what it hits is credited to them. */
  source: Entity | null
  /** @internal Index in the stress solver, or -1. */
  stress: number
  /** @internal Weight resting on it from outside in newtons: as felt, and as the solver knows it. */
  load: number
  laden: number
  /** @internal A blade passed here a moment ago. Until this time its faces are smooth, so what was cut slides. */
  slick: number
  /** @internal The body that carries it, and where it sits on that body. */
  cluster: any
  readonly local: Vector3
  readonly turn: Quaternion
}

export interface Bond extends Contact {
  readonly a: StructureNode
  readonly b: StructureNode
  /** Energy to break it, in joules. */
  energy: number
  tension: number
  shear: number
  compression: number
  /** What is left of it, 1 to 0. */
  health: number
  /** How much more than its material allows this joint already carries in the intact building. Designs may be bold; they still have to stand. */
  allowance: number
  broken: boolean
  /** @internal */
  stress: number
}

/** Work shared by every copy of the same plan. */
class Blueprint {
  readonly plan: StructurePlan
  readonly solids: ConvexSolid[]
  readonly sizes: { volume: number; radius: number; center: Vector3 }[]
  readonly homes: Vector3[]
  /** The plan's bonds, plus any needed to hold up pieces the plan left hanging in the air. */
  readonly bonds: StructureBond[]
  readonly contacts: Contact[] = []
  readonly stress: StressSolver
  /** Middle of the whole thing, relative to its base, and the distance from there to its farthest corner. */
  readonly middle = new Vector3()
  readonly reach: number
  readonly min = new Vector3(Infinity, Infinity, Infinity)
  readonly max = new Vector3(-Infinity, -Infinity, -Infinity)
  ready = false
  private placed: ConvexSolid[] = []
  private grouped: ReturnType<typeof blocksOf> | null = null

  constructor(plan: StructurePlan) {
    this.plan = plan
    const n = plan.pieces.length
    this.solids = new Array(n)
    this.sizes = new Array(n)
    this.homes = new Array(n)
    this.stress = new StressSolver(n, plan.bonds.length)
    let r = 0
    for (let i = 0; i < n; i++) {
      const p = plan.pieces[i]
      const { solid, measure: m } = shapeSolid(p)
      this.solids[i] = solid
      const center = new Vector3(m.x, m.y, m.z)
      this.sizes[i] = { volume: m.volume, radius: m.radius, center }
      const home = center.clone().applyQuaternion(turn.fromArray(p.quaternion)).add(tmp.fromArray(p.position))
      this.homes[i] = home
      this.min.min(tmp.copy(home).subScalar(m.radius))
      this.max.max(tmp.copy(home).addScalar(m.radius))
    }
    this.middle.addVectors(this.min, this.max).multiplyScalar(0.5)
    for (let i = 0; i < n; i++) r = Math.max(r, this.homes[i].distanceTo(this.middle) + this.sizes[i].radius)
    this.reach = r
    this.bonds = [...plan.bonds, ...this.hangers()]
  }

  /** Its pieces in groups that share a collider until something happens to them. */
  get blocks(): Block[] {
    return this.groups.blocks
  }
  /** The block that each piece is in. */
  get blockOf(): Uint32Array {
    return this.groups.of
  }
  private get groups() {
    this.grouped ??= blocksOf(this.plan, this.solids, this.homes)
    return this.grouped
  }

  /**
   * Some models have parts that touch nothing: a lamp on a thin wire, a sign
   * a finger's width from its wall. Tie each to its nearest neighbor that
   * stands, so it falls with the building and not before.
   */
  private hangers(): StructureBond[] {
    const { plan, homes, sizes } = this
    const next: number[][] = homes.map(() => [])
    for (const { a, b } of plan.bonds) {
      next[a].push(b)
      next[b].push(a)
    }
    const held = new Uint8Array(homes.length)
    const spread = (from: number[]) => {
      const stack = from.slice()
      for (const i of stack) held[i] = 1
      while (stack.length) for (const j of next[stack.pop() as number]) if (!held[j]) stack.push((held[j] = 1) && j)
    }
    const roots = plan.pieces.flatMap((p, i) => (p.anchored ? [i] : []))
    // With nothing on the ground there is nothing to hold it up: a cart or a barrel, say.
    if (!roots.length) return []
    spread(roots)
    const extra: StructureBond[] = []
    for (;;) {
      let best = Infinity
      let link: [number, number] | null = null
      for (let i = 0; i < homes.length; i++) {
        if (held[i]) continue
        for (let j = 0; j < homes.length; j++) {
          if (!held[j]) continue
          const d = homes[i].distanceTo(homes[j]) - sizes[i].radius - sizes[j].radius
          if (d < best) {
            best = d
            link = [j, i]
          }
        }
      }
      if (!link) return extra
      extra.push({ a: link[0], b: link[1], area: 0.05 })
      spread([link[1]])
    }
  }

  /** Find where pieces touch and how weight flows through them. Spread over many calls; `finish` does the rest at once. */
  prepare(iterations: number, bondsPerCall = 60): boolean {
    if (this.ready) return true
    const { plan, contacts, stress, placed } = this
    if (placed.length < plan.pieces.length) {
      const end = Math.min(plan.pieces.length, placed.length + bondsPerCall)
      for (let i = placed.length; i < end; i++) {
        const p = plan.pieces[i]
        const h = this.homes[i]
        placed.push(pieceSolid(p))
        stress.addNode(h.x, h.y, h.z, this.sizes[i].volume * materialStrength[p.material].density * GRAVITY, p.anchored ?? false)
      }
      return false
    }
    if (contacts.length < this.bonds.length) {
      const end = Math.min(this.bonds.length, contacts.length + bondsPerCall)
      for (let j = contacts.length; j < end; j++) {
        const { a, b, area, at, normal } = this.bonds[j]
        const c: Contact =
          at && normal
            ? { area, x: at[0], y: at[1], z: at[2], nx: normal[0], ny: normal[1], nz: normal[2] }
            : (contactBetween(placed[a], placed[b], 0.06) ?? this.between(a, b))
        c.area = area
        contacts.push(c)
        stress.addBond(a, b, area, c.x, c.y, c.z, c.nx, c.ny, c.nz, stiffness(plan.pieces[a].material, plan.pieces[b].material))
      }
      return false
    }
    if (!stress.solve(iterations, 0.02)) return false
    this.placed = []
    this.ready = true
    return true
  }

  finish() {
    while (!this.prepare(200, 1e9));
  }

  /** A stand-in for pieces that are bonded without touching, such as a lamp on a wire. */
  private between(a: number, b: number): Contact {
    const p = this.homes[a]
    const q = this.homes[b]
    const n = tmp.subVectors(q, p)
    const len = Math.max(1e-6, n.length())
    return { area: 0, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2, nx: n.x / len, ny: n.y / len, nz: n.z / len }
  }
}

/** Only the ratio between load and strength matters, so this stays fixed even if a game changes its gravity. */
const GRAVITY = 13.5
const blueprints = new WeakMap<StructurePlan, Blueprint>()
export function blueprint(plan: StructurePlan): Blueprint {
  let b = blueprints.get(plan)
  if (!b) blueprints.set(plan, (b = new Blueprint(plan)))
  return b
}

const soft: Partial<Record<StructureMaterial, number>> = { thatch: 0.1, cloth: 0.05, earth: 0.3, metal: 2, wood: 0.6 }
const stiffness = (a: StructureMaterial, b: StructureMaterial) => Math.min(soft[a] ?? 1, soft[b] ?? 1)

export interface StructureOptions {
  plan: StructurePlan
  /** World position and orientation of its base. */
  position: Vector3
  quaternion?: Quaternion
  /** Stable name for saving. Leave it out for things that needn't be remembered. */
  id?: string
  /** Which joints are weak. The same seed breaks the same way. */
  seed?: number
  /** Multiplies the strength of every joint. */
  strength?: number
  /** The entity that queries report when they hit it. */
  entity?: Entity | null
}

const tmp = new Vector3()
const turn = new Quaternion()

/**
 * Something that can come apart: parts, and the bonds that hold them together.
 * This is the bookkeeping. `DestructionService` moves the parts.
 */
export class Structure {
  readonly id: string
  readonly plan: StructurePlan
  readonly position: Vector3
  readonly quaternion: Quaternion
  readonly entity: Entity | null
  readonly seed: number
  readonly strength: number
  readonly blueprint: Blueprint
  /** Parts, starting with one per piece of the plan. Empty until something damages it. */
  readonly nodes: StructureNode[] = []
  readonly bonds: Bond[] = []
  stress: StressSolver | null = null
  /** @internal Collision for each part, by index. */
  /** Colliders of single parts, by node. Missing while a part is still in a block, and null once it has none. */
  readonly colliders: (RAPIER.Collider | null | undefined)[] = []
  /** Colliders of the blocks in `blueprint.blocks` that nothing has touched yet. */
  readonly blocks: (RAPIER.Collider | null)[] = []
  /** World position of its middle, and the distance from there to its farthest corner. */
  readonly middle = new Vector3()
  readonly reach: number
  /** Bonds have changed since support was last checked. */
  dirty = false
  /** Mass still standing, as a share of the original. */
  standing = 1
  /** Counts changes to which parts exist and what state they are in. */
  version = 0
  private readonly total: number
  private stamp = 0
  private marks = new Int32Array(64)
  private readonly inverse = new Quaternion()

  constructor(o: StructureOptions) {
    this.plan = o.plan
    this.id = o.id ?? ''
    this.position = o.position.clone()
    this.quaternion = o.quaternion?.clone() ?? new Quaternion()
    this.inverse.copy(this.quaternion).invert()
    this.entity = o.entity ?? null
    this.seed = o.seed ?? 1
    this.strength = o.strength ?? 1
    this.blueprint = blueprint(o.plan)
    this.reach = this.blueprint.reach
    this.toWorld(this.blueprint.middle, this.middle)
    let total = 0
    o.plan.pieces.forEach((p, i) => {
      total += this.blueprint.sizes[i].volume * materialStrength[p.material].density
    })
    this.total = total
  }

  get active(): boolean {
    return this.nodes.length > 0
  }

  toWorld(p: Vector3, out = new Vector3()): Vector3 {
    return out.copy(p).applyQuaternion(this.quaternion).add(this.position)
  }
  toLocal(p: Vector3, out = new Vector3()): Vector3 {
    return out.copy(p).sub(this.position).applyQuaternion(this.inverse)
  }
  /** World orientation of a part that is at home. */
  homeTurn(node: StructureNode, out = new Quaternion()): Quaternion {
    return out.copy(this.quaternion).multiply(turn.fromArray(this.plan.pieces[node.piece].quaternion))
  }

  /** Get ready to be damaged. Intact structures skip this and cost almost nothing. */
  activate() {
    if (this.active) return
    const { plan, blueprint: bp, seed } = this
    bp.finish()
    this.stress = bp.stress.clone()
    plan.pieces.forEach((p, i) => {
      const { volume, radius, center } = bp.sizes[i]
      const node = this.node(i, null, bp.solids[i], center, volume, radius, p.anchored ?? false)
      node.stress = i
    })
    // Walls fall in slabs because their weak joints line up. Pick random regions and weaken the joints between them.
    const span = Math.min(3.4, Math.max(1.5, bp.reach * 0.3))
    const slabs = new Map<number, number>()
    bp.homes.forEach((h, i) => {
      const r = region(h, span, seed)
      if (!slabs.has(r)) slabs.set(r, slabs.size)
      this.nodes[i].slab = slabs.get(r) as number
    })
    bp.bonds.forEach((d, j) => {
      const c = bp.contacts[j]
      const seam = this.nodes[d.a].slab === this.nodes[d.b].slab ? 1.2 : 0.42
      const vary = 0.65 + 0.7 * hash01(d.a, d.b, 7, seed)
      const bond = this.bond(this.nodes[d.a], this.nodes[d.b], c, seam * vary)
      bond.stress = j
      bond.allowance = Math.max(1, bp.stress.strain(j, bond.tension, bond.shear, bond.compression) * 2.2)
    })
    this.version++
  }

  /** Forget all damage. */
  reset() {
    this.nodes.length = 0
    this.bonds.length = 0
    this.stress = null
    this.dirty = false
    this.standing = 1
    this.version++
  }

  private node(
    piece: number,
    parent: StructureNode | null,
    solid: ConvexSolid,
    center: Vector3,
    volume: number,
    radius: number,
    anchored: boolean,
  ): StructureNode {
    const p = this.plan.pieces[piece]
    const home = center.clone().applyQuaternion(turn.fromArray(p.quaternion)).add(tmp.fromArray(p.position))
    const node: StructureNode = {
      id: this.nodes.length,
      structure: this,
      piece,
      parent,
      material: p.material,
      solid,
      center,
      volume,
      mass: volume * materialStrength[p.material].density,
      radius,
      depth: parent ? parent.depth + 1 : 0,
      anchored,
      home,
      slab: parent?.slab ?? 0,
      state: 'home',
      sunk: false,
      position: new Vector3(),
      quaternion: new Quaternion(),
      bonds: [],
      kick: new Vector3(),
      sound: parent?.sound ?? 1,
      burning: parent?.burning ?? 0,
      char: parent?.char ?? 0,
      frost: parent?.frost ?? 0,
      shake: 0,
      source: parent?.source ?? null,
      stress: -1,
      load: 0,
      laden: 0,
      slick: parent?.slick ?? 0,
      cluster: null,
      local: new Vector3(),
      turn: new Quaternion(),
    }
    this.toWorld(home, node.position)
    this.homeTurn(node, node.quaternion)
    this.nodes.push(node)
    return node
  }

  private bond(a: StructureNode, b: StructureNode, c: Contact, strength: number): Bond {
    const p = materialStrength[a.material]
    const q = materialStrength[b.material]
    const k = strength * this.strength
    const bond: Bond = {
      ...c,
      a,
      b,
      energy: Math.min(p.joint, q.joint) * c.area * k,
      tension: Math.min(p.tension, q.tension) * k,
      shear: Math.min(p.shear, q.shear) * k,
      compression: Math.min(p.compression, q.compression) * k,
      health: 1,
      allowance: 1,
      broken: false,
      stress: -1,
    }
    a.bonds.push(bond)
    b.bonds.push(bond)
    this.bonds.push(bond)
    return bond
  }

  /** The relative speed that snaps a bond in one blow. */
  breakSpeed(b: Bond): number {
    const k = b.health * Math.min(b.a.sound, b.b.sound)
    return Math.sqrt((2 * b.energy * k) / Math.max(0.5, Math.min(b.a.mass, b.b.mass)))
  }

  /** The speed of a blow that breaks a part in pieces. */
  shatterSpeed(n: StructureNode): number {
    const s = materialStrength[n.material]
    return (
      s.shatter *
      Math.sqrt(0.5 / Math.max(0.12, n.radius * 1.4)) *
      (0.35 + 0.65 * n.sound) *
      (0.85 + 0.3 * hash01(n.id, n.piece, 3, this.seed))
    )
  }

  breakBond(b: Bond) {
    if (b.broken) return
    b.broken = true
    b.health = 0
    if (b.stress >= 0) this.stress?.removeBond(b.stress)
    this.dirty = true
  }

  /** Wear a bond down. Returns true if that broke it. */
  damageBond(b: Bond, amount: number): boolean {
    if (b.broken) return false
    b.health -= amount
    if (b.health > 0.02) return false
    this.breakBond(b)
    return true
  }

  /** Take a part out of the standing structure. Its bonds to other loose parts stay. */
  detach(n: StructureNode) {
    if (n.stress >= 0) {
      this.stress?.removeNode(n.stress)
      n.stress = -1
    }
  }

  /** A whole piece is back in its place, as good as new. It joins up with every neighbor that is also there. */
  mend(piece: number) {
    const n = this.nodes[piece]
    for (const m of this.nodes) if (m.piece === piece && m !== n) m.state = 'gone'
    n.state = 'home'
    n.sunk = false
    this.toWorld(n.home, n.position)
    this.homeTurn(n, n.quaternion)
    n.kick.set(0, 0, 0)
    n.sound = 1
    n.burning = n.char = n.frost = n.shake = n.load = n.laden = 0
    n.stress = this.stress?.addNode(n.home.x, n.home.y, n.home.z, n.mass * GRAVITY, n.anchored) ?? -1
    for (const b of n.bonds) {
      const m = b.a === n ? b.b : b.a
      if (m.state !== 'home' || m.depth > 0) continue
      b.broken = false
      b.health = 1
      b.stress =
        this.stress?.addBond(b.a.stress, b.b.stress, b.area, b.x, b.y, b.z, b.nx, b.ny, b.nz, stiffness(b.a.material, b.b.material)) ?? -1
    }
    this.version++
  }

  /**
   * Groups of parts that nothing holds up anymore. Each group is still bonded
   * together, so it falls as one.
   */
  unsupported(): StructureNode[][] {
    const { nodes } = this
    if (this.marks.length < nodes.length) this.marks = new Int32Array(nodes.length * 2)
    const { marks } = this
    const held = ++this.stamp
    const stack: StructureNode[] = []
    const spread = (stamp: number, group?: StructureNode[]) => {
      while (stack.length) {
        const n = stack.pop() as StructureNode
        group?.push(n)
        for (const b of n.bonds) {
          if (b.broken) continue
          const m = b.a === n ? b.b : b.a
          if (m.state !== 'home' || marks[m.id] >= held) continue
          marks[m.id] = stamp
          stack.push(m)
        }
      }
    }
    for (const n of nodes)
      if (n.anchored && n.state === 'home') {
        marks[n.id] = held
        stack.push(n)
      }
    spread(held)
    const groups: StructureNode[][] = []
    for (const n of nodes) {
      if (n.state !== 'home' || marks[n.id] >= held) continue
      const stamp = ++this.stamp
      marks[n.id] = stamp
      stack.push(n)
      const group: StructureNode[] = []
      spread(stamp, group)
      groups.push(group)
    }
    return groups
  }

  /** Split a set of loose parts into the groups that are still bonded to each other. */
  groups(of: StructureNode[]): StructureNode[][] {
    if (this.marks.length < this.nodes.length) this.marks = new Int32Array(this.nodes.length * 2)
    const { marks } = this
    const todo = ++this.stamp
    for (const n of of) marks[n.id] = todo
    const out: StructureNode[][] = []
    const stack: StructureNode[] = []
    for (const first of of) {
      if (marks[first.id] !== todo) continue
      const stamp = ++this.stamp
      marks[first.id] = stamp
      stack.push(first)
      const group: StructureNode[] = []
      while (stack.length) {
        const n = stack.pop() as StructureNode
        group.push(n)
        for (const b of n.bonds) {
          if (b.broken) continue
          const m = b.a === n ? b.b : b.a
          if (marks[m.id] !== todo) continue
          marks[m.id] = stamp
          stack.push(m)
        }
      }
      out.push(group)
    }
    return out
  }

  /**
   * Replace a part with smaller ones. With `hold`, they stay bonded to each
   * other and to whatever the part was attached to, so only what is hit hard
   * enough falls out. Slivers below `smallest` cubic meters aren't worth
   * tracking; they come back as `lost` for the dust.
   */
  split(
    node: StructureNode,
    cells: Cell[],
    o: { hold: number; smallest: number },
  ): { nodes: StructureNode[]; lost: Vector3[]; lostVolume: number } {
    const made: (StructureNode | null)[] = []
    const lost: Vector3[] = []
    let lostVolume = 0
    const home = node.state === 'home'
    for (const c of cells) {
      const m = measure(c.solid)
      const center = new Vector3(m.x, m.y, m.z)
      if (m.volume < o.smallest) {
        lost.push(tmp.subVectors(center, node.center).applyQuaternion(node.quaternion).add(node.position).clone())
        lostVolume += m.volume
        made.push(null)
        continue
      }
      let low = Infinity
      if (node.anchored) for (const f of c.solid.faces) for (let i = 1; i < f.loop.length; i += 3) low = Math.min(low, f.loop[i])
      const n = this.node(node.piece, node, c.solid, center, m.volume, m.radius, false)
      if (!home) {
        n.position.subVectors(center, node.center).applyQuaternion(node.quaternion).add(node.position)
        n.quaternion.copy(node.quaternion)
      }
      n.state = node.state
      made.push(n)
    }
    if (node.anchored && home) this.ground(node, made)
    if (o.hold > 0) {
      const piece = this.plan.pieces[node.piece]
      const place = (s: ConvexSolid) => placeSolid(s, tmp.fromArray(piece.position), turn.fromArray(piece.quaternion))
      const placed = made.map((n) => (n ? place(n.solid) : null))
      made.forEach((n, i) => {
        if (!n) return
        for (const { cell, area } of cells[i].neighbors) {
          const m = made[cell]
          if (!m || cell < i) continue
          const c = contactBetween(placed[i] as ConvexSolid, placed[cell] as ConvexSolid, 0.004)
          if (c) this.bond(n, m, { ...c, area }, o.hold * (0.6 + 0.8 * hash01(n.id, m.id, 11, this.seed)))
        }
      })
      for (const b of node.bonds) {
        if (b.broken) continue
        const other = b.a === node ? b.b : b.a
        if (other.state !== node.state) continue
        const there = this.placedSolid(other)
        const k =
          (b.energy /
            Math.max(1e-9, b.area * Math.min(materialStrength[b.a.material].joint, materialStrength[b.b.material].joint) * this.strength)) *
          b.health
        made.forEach((n, i) => {
          if (!n) return
          const c = contactBetween(placed[i] as ConvexSolid, there, 0.06)
          if (c && c.area > 1e-4) this.bond(n, other, c, k).allowance = b.allowance
        })
      }
    }
    for (const b of node.bonds) this.breakBond(b)
    this.detach(node)
    node.state = 'split'
    if (home && this.stress) {
      for (const n of made) {
        if (!n) continue
        n.stress = this.stress.addNode(n.home.x, n.home.y, n.home.z, n.mass * GRAVITY, n.anchored)
        for (const b of n.bonds) {
          const m = b.a === n ? b.b : b.a
          if (b.stress < 0 && m.stress >= 0)
            b.stress = this.stress.addBond(
              b.a.stress,
              b.b.stress,
              b.area,
              b.x,
              b.y,
              b.z,
              b.nx,
              b.ny,
              b.nz,
              stiffness(b.a.material, b.b.material),
            )
        }
      }
    }
    this.dirty = true
    this.version++
    return { nodes: made.filter((n) => n !== null), lost, lostVolume }
  }

  /** The chunks along the bottom of a grounded piece are the ones still touching the ground. */
  private ground(node: StructureNode, made: (StructureNode | null)[]) {
    const lows = made.map((n) => (n ? boundsOf(this.placedSolid(n)).min[1] : Infinity))
    const base = boundsOf(this.placedSolid(node)).min[1]
    made.forEach((n, i) => {
      if (n && lows[i] < base + 0.06) (n as { anchored: boolean }).anchored = true
    })
  }

  /** A part's solid where it was built, in the structure's coordinates. */
  placedSolid(n: StructureNode): ConvexSolid {
    const p = this.plan.pieces[n.piece]
    return placeSolid(n.solid, tmp.fromArray(p.position), turn.fromArray(p.quaternion))
  }

  /** Recount how much is still standing. */
  measureStanding(): number {
    let m = 0
    for (const n of this.nodes) if (n.state === 'home') m += n.mass
    this.standing = this.active ? m / Math.max(1e-6, this.total) : 1
    return this.standing
  }

  /** How far gravity has pushed a standing part from where it was built, beyond what the intact building does. */
  sag(n: StructureNode, move: Vector3, spin: Vector3) {
    const s = this.stress
    if (!s || n.stress < 0) {
      move.set(0, 0, 0)
      spin.set(0, 0, 0)
      return
    }
    const i = n.stress * 6
    const { u } = s
    move.set(u[i], u[i + 1], u[i + 2])
    spin.set(u[i + 3], u[i + 4], u[i + 5])
    if (n.depth === 0) {
      const w = this.blueprint.stress.u
      const j = n.piece * 6
      move.x -= w[j]
      move.y -= w[j + 1]
      move.z -= w[j + 2]
      spin.x -= w[j + 3]
      spin.y -= w[j + 4]
      spin.z -= w[j + 5]
    }
  }
}

/** Which of a set of scattered random regions a point falls in. */
function region(p: Vector3, size: number, seed: number): number {
  const ix = Math.floor(p.x / size)
  const iy = Math.floor(p.y / size)
  const iz = Math.floor(p.z / size)
  let best = Infinity
  let id = 0
  for (let x = ix - 1; x <= ix + 1; x++)
    for (let y = iy - 1; y <= iy + 1; y++)
      for (let z = iz - 1; z <= iz + 1; z++) {
        const h = hash01(x, y, z, seed)
        const dx = (x + hash01(x, y, z, seed + 1)) * size - p.x
        const dy = (y + hash01(x, y, z, seed + 2)) * size - p.y
        const dz = (z + hash01(x, y, z, seed + 3)) * size - p.z
        const d = dx * dx + dy * dy + dz * dz
        if (d < best) {
          best = d
          id = h
        }
      }
  return id
}
