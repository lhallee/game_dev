import { hashInt, saturate } from '@gf/core'
import { type Cluster, type DestructionService, flightPose, type Structure, type StructureNode } from '@gf/physics'
import { Quaternion, Vector3 } from 'three'
import type * as THREE from 'three/webgpu'
import type { ChunkPool, Slice } from './chunks.ts'
import { type Block, capChunk, type PartedMesh } from './cut.ts'
import type { Wardrobe } from './dress.ts'
import { FIRST } from './material.ts'
import type { PoseTable } from './poses.ts'

/** What every structure's drawing shares. */
export interface Workshop {
  readonly destruction: DestructionService
  readonly poses: PoseTable
  readonly wardrobe: Wardrobe
  /** Chunks are placed relative to this point. */
  readonly anchor: Vector3
  /** Fresh breaks, and chunks of anything that uses the shared model material. */
  readonly pool: ChunkPool
  readonly block: Block
  /** Milliseconds left this frame for cutting meshes. */
  budget: number
}

/** A mesh that chunks are cut from. */
export interface Source {
  mesh: PartedMesh
  pool: ChunkPool
  block: Block
}

/** One part as it's drawn. */
interface Shown {
  node: StructureNode
  slot: number
  /** Vertices of its own. Whole pieces have none; they're part of the structure's mesh. */
  slices: Slice[] | null
  /** It hasn't been drawn yet, so there's no path from where it was. */
  fresh: boolean
  /** It has been drawn where it came to rest, so there's nothing left to do. */
  still: boolean
  /** How far it leans from where physics has it: three meters, then three radians. */
  lean: Float32Array
  leaning: boolean
  /** 0..1. Glows after the flames are gone. */
  heat: number
}

/** Leaning and shaking stay within this many meters. Beyond it, a wall should break and not bend. */
const LEAN = 0.11
const SINK_SECONDS = 2.2

const P = new Vector3()
const Q = new Quaternion()
const t = new Vector3()
const r = new Quaternion()
const inv = new Quaternion()
const move = new Vector3()
const spin = new Vector3()
const small = new Quaternion()

/** Draws one structure: whole while it stands, and as pieces and chunks once it's damaged. */
export class Skin {
  readonly structure: Structure
  /** Its own meshes, at every level of detail. */
  readonly meshes: THREE.Mesh[]
  readonly sources: Source[]
  /** The meshes were made for this and leave with it. */
  readonly owned: boolean
  /** First slot of its pieces, or -1 while it's intact. */
  private first = -1
  private version = -1
  private original: StructureNode | null = null
  private readonly shown = new Map<number, Shown>()
  private readonly sinking: { part: Shown; from: Vector3; turn: Quaternion; age: number }[] = []
  /** Chunks that still need a shape, by the part they came from. That part stays visible until they have one. */
  private readonly waiting = new Map<Shown | null, StructureNode[]>()
  private lively = false
  private readonly back = new Quaternion()

  constructor(structure: Structure, meshes: THREE.Mesh[], sources: Source[], owned: boolean) {
    this.structure = structure
    this.meshes = meshes
    this.sources = sources
    this.owned = owned
    this.back.copy(structure.quaternion).invert()
    for (const m of meshes) m.userData[FIRST] = -1
  }

  get idle(): boolean {
    return this.first < 0 && !this.structure.active
  }

  update(w: Workshop, dt: number, alpha: number, time: number) {
    const s = this.structure
    if (this.first >= 0 && (!s.active || s.nodes[0] !== this.original)) this.release(w)
    if (!s.active) return
    if (this.first < 0) this.engage(w)
    const changed = s.version !== this.version
    if (changed) this.rescan(w)
    if (this.waiting.size) this.cutChunks(w)
    const unsettled = s.stress !== null && !s.stress.settled
    if (changed || this.lively || unsettled) this.pose(w, dt, alpha, time)
    if (this.sinking.length) this.sink(w, dt)
  }

  /** The first damage: give every piece a slot of its own. */
  private engage(w: Workshop) {
    const s = this.structure
    this.original = s.nodes[0]
    this.first = w.poses.take(s.plan.pieces.length)
    this.version = -1
    for (const m of this.meshes) {
      m.userData[FIRST] = this.first
      // Its pieces are about to leave the bounds the renderer knows.
      m.frustumCulled = false
    }
  }

  /** Whole again, or gone. */
  release(w: Workshop) {
    for (const p of this.shown.values()) this.discard(w, p)
    for (const { part } of this.sinking) this.discard(w, part)
    this.shown.clear()
    this.waiting.clear()
    this.sinking.length = 0
    if (this.first >= 0) w.poses.give(this.first, this.structure.plan.pieces.length)
    this.first = -1
    this.original = null
    this.lively = false
    for (const m of this.meshes) {
      m.userData[FIRST] = -1
      m.frustumCulled = true
    }
  }

  private discard(w: Workshop, p: Shown) {
    if (!p.slices) w.poses.hide(p.slot)
    else {
      for (const s of p.slices) s.pool.free(s)
      w.poses.give(p.slot, 1)
    }
  }

  // --- which parts exist ---

  private rescan(w: Workshop) {
    const { nodes, version } = this.structure
    this.version = version
    // Clearing a map that's already empty makes a new one inside.
    if (this.waiting.size) this.waiting.clear()
    for (const n of nodes) {
      const p = this.shown.get(n.id)
      if (n.state === 'split') continue
      if (n.state === 'gone') {
        if (!p) continue
        this.shown.delete(n.id)
        if (n.sunk) this.sinking.push({ part: p, from: n.position.clone(), turn: n.quaternion.clone(), age: 0 })
        else this.discard(w, p)
        continue
      }
      if (p) {
        // Look again at everything that may have changed hands. Anything at rest settles back down after one frame.
        p.still = false
        continue
      }
      if (!n.parent) {
        this.shown.set(n.id, part(n, this.first + n.piece, null))
        this.lively = true
        continue
      }
      let host: Shown | null = null
      for (let up: StructureNode | null = n.parent; up && !host; up = up.parent) host = this.shown.get(up.id) ?? null
      const list = this.waiting.get(host)
      if (list) list.push(n)
      else this.waiting.set(host, [n])
    }
    // Whatever broke and left nothing worth waiting for is gone now.
    for (const [id, p] of this.shown)
      if (p.node.state === 'split' && !this.waiting.has(p)) {
        this.discard(w, p)
        this.shown.delete(id)
      }
  }

  // --- making chunks ---

  private cutChunks(w: Workshop) {
    for (const [host, nodes] of this.waiting) {
      if (w.budget <= 0) return
      const start = performance.now()
      for (const n of nodes) this.cut(w, n)
      if (host) {
        const { heat } = host
        for (const n of nodes) (this.shown.get(n.id) as Shown).heat = heat
        this.discard(w, host)
        this.shown.delete(host.node.id)
      }
      this.waiting.delete(host)
      w.budget -= performance.now() - start
    }
  }

  private cut(w: Workshop, n: StructureNode) {
    const { plan, seed, blueprint } = this.structure
    const piece = plan.pieces[n.piece]
    P.fromArray(piece.position)
    Q.fromArray(piece.quaternion)
    const slices: Slice[] = []
    const slot = w.poses.take(1)
    w.block.count = 0
    let bare = true
    for (const { mesh, pool, block } of this.sources) {
      if (mesh.triangles(n.piece)) bare = false
      if (block !== w.block) block.count = 0
      mesh.cut(n.piece, n.solid, n.center, { position: P, quaternion: Q }, block)
      if (block !== w.block) {
        const s = pool.add(block, slot)
        if (s) slices.push(s)
      }
    }
    tint[0] = tint[1] = tint[2] = 255
    this.sources[0]?.mesh.tint(n.piece, tint)
    const id = hashInt(seed, n.id, n.piece)
    capChunk(n.solid, n.center, w.wardrobe.inside(n.material, blueprint.solids[n.piece], tint, id), id, w.block, bare)
    const s = w.pool.add(w.block, slot)
    if (s) slices.push(s)
    this.shown.set(n.id, part(n, slot, slices))
    this.lively = true
  }

  // --- where they are ---

  private pose(w: Workshop, dt: number, alpha: number, time: number) {
    const s = this.structure
    let lively = this.waiting.size > 0
    const settling = s.stress !== null && !s.stress.settled
    const ease = 1 - Math.exp(-dt * 7)
    for (const p of this.shown.values()) {
      const n = p.node
      let near: StructureNode = n
      if (n.state === 'split') {
        // Its chunks aren't cut yet. Ride along with the largest.
        const kids = this.waiting.get(p)
        if (!kids) continue
        near = kids.reduce((a, b) => (b.volume > a.volume ? b : a))
      }
      const { state } = near
      if (state === 'flying') continue
      const home = state === 'home'
      let bending = false
      if (settling || p.leaning) {
        if (home) s.sag(n, move, spin)
        else {
          move.set(0, 0, 0)
          spin.set(0, 0, 0)
        }
        bending = lean(p, ease)
      }
      const shaking = home && n.shake > 0.01
      if (n.burning > 0 || p.heat > 0 || n.frost > 0 || !p.still) lively = this.shade(w, p, dt) || lively
      if (p.still && !bending && !shaking) continue
      const c = near.cluster as Cluster | null
      if (state === 'moving' && c) {
        r.slerpQuaternions(c.lastQuaternion, c.quaternion, c.awake ? alpha : 1)
        P.lerpVectors(c.lastPosition, c.position, c.awake ? alpha : 1).add(t.copy(near.local).applyQuaternion(r))
        Q.multiplyQuaternions(r, near.turn)
        lively = true
      } else {
        P.copy(near.position)
        Q.copy(near.quaternion)
      }
      if (near !== n) P.add(t.subVectors(n.center, near.center).applyQuaternion(Q))
      if (p.leaning) {
        const { lean } = p
        P.add(t.fromArray(lean).applyQuaternion(s.quaternion))
        // Turn about the structure's own axes.
        r.copy(s.quaternion)
          .multiply(small.set(lean[3] / 2, lean[4] / 2, lean[5] / 2, 1).normalize())
          .multiply(this.back)
        Q.premultiply(r)
      }
      if (shaking) {
        // A tug that hasn't won yet: it rattles in its socket.
        const k = 0.02 * n.shake
        const at = time * 43 + n.id * 1.7
        P.x += Math.sin(at) * k
        P.y += Math.sin(at * 1.31 + 2) * k
        P.z += Math.sin(at * 0.83 + 4) * k
        lively = true
      }
      this.put(w, p, 1)
      p.still = state !== 'moving' && !bending && !shaking
      if (!p.still) lively = true
    }
    for (const rep of w.destruction.repairs) if (rep.structure === s) lively = this.fly(w, rep.flights, dt, alpha) || lively
    this.lively = lively
  }

  private fly(
    w: Workshop,
    flights: { node: StructureNode; t: number; last: number; returning: boolean }[],
    dt: number,
    alpha: number,
  ): boolean {
    let any = false
    for (const f of flights) {
      if (f.node.state !== 'flying') continue
      const p = this.shown.get(f.node.id)
      if (!p) continue
      any = true
      const k = f.last + (f.t - f.last) * alpha
      flightPose(f as Parameters<typeof flightPose>[0], k, P, Q)
      this.put(w, p, f.returning ? smooth(k / 0.4) : 1)
      p.lean.fill(0)
      p.leaning = p.still = false
      this.shade(w, p, dt)
    }
    return any
  }

  /** Write a part's place, given its center and orientation in the world. */
  private put(w: Workshop, p: Shown, scale: number) {
    const s = this.structure
    if (p.slices) {
      P.sub(w.anchor)
      r.copy(Q)
    } else {
      // Vertices of a whole piece are where they were built, so work out how far it has turned and moved from there.
      const { home, piece } = p.node
      r.copy(this.back).multiply(Q).multiply(inv.fromArray(s.plan.pieces[piece].quaternion).conjugate())
      P.sub(s.position).applyQuaternion(this.back).sub(t.copy(home).applyQuaternion(r).multiplyScalar(scale))
    }
    w.poses.move(p.slot, P, scale, r)
    if (p.fresh) w.poses.settle(p.slot)
    p.fresh = false
  }

  /** Soot, embers, and rime. Returns true while they're changing. */
  private shade(w: Workshop, p: Shown, dt: number): boolean {
    const n = p.node
    p.heat = n.burning > 0 ? Math.min(1, p.heat + dt * 0.8) : Math.max(0, p.heat - dt * 0.16)
    w.poses.look(p.slot, n.char, n.frost, p.heat, 0)
    return n.burning > 0 || p.heat > 0 || n.frost > 0
  }

  private sink(w: Workshop, dt: number) {
    let n = 0
    for (const k of this.sinking) {
      k.age += dt
      if (k.age >= SINK_SECONDS) {
        this.discard(w, k.part)
        continue
      }
      P.copy(k.from)
      P.y -= (k.age / SINK_SECONDS) ** 1.6 * k.part.node.radius * 1.5
      Q.copy(k.turn)
      this.put(w, k.part, 1)
      this.sinking[n++] = k
    }
    this.sinking.length = n
  }

  /** The point that chunks are placed from has moved. */
  moved() {
    if (this.first < 0) return
    for (const p of this.shown.values()) {
      p.still = false
      p.fresh = true
    }
    this.lively = true
  }
}

const tint = [255, 255, 255]
const smooth = (x: number) => {
  const k = saturate(x)
  return k * k * (3 - 2 * k)
}

const part = (node: StructureNode, slot: number, slices: Slice[] | null): Shown => ({
  node,
  slot,
  slices,
  fresh: true,
  still: false,
  lean: new Float32Array(6),
  leaning: false,
  heat: 0,
})

/** Ease a part's lean toward `move` and `spin`, squeezed into a range that looks strained and not broken. Returns false once it's there. */
function lean(p: Shown, ease: number): boolean {
  const { lean: l } = p
  const m = move.length()
  if (m > 0) move.multiplyScalar((LEAN * (1 - Math.exp(-m / LEAN))) / m)
  const a = spin.length()
  if (a > 0) spin.multiplyScalar((0.07 * (1 - Math.exp(-a / 0.07))) / a)
  let most = 0
  let left = 0
  for (let i = 0; i < 6; i++) {
    const to = i < 3 ? move.getComponent(i) : spin.getComponent(i - 3)
    left = Math.max(left, Math.abs(to - l[i]))
    l[i] += (to - l[i]) * ease
    most = Math.max(most, Math.abs(l[i]))
  }
  const was = p.leaning
  p.leaning = most > 2e-4
  if (!p.leaning) l.fill(0)
  return left > 1e-4 && (was || p.leaning)
}
