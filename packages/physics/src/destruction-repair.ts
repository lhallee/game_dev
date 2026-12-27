import { hash01 } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import type { DestructionService } from './destruction.ts'
import type { Structure, StructureNode } from './structure.ts'

export interface RepairOptions {
  /** How long the whole thing takes. */
  seconds?: number
  /** Which pieces go first. */
  order?: 'bottom' | 'nearest' | 'random'
}

export interface Flight {
  node: StructureNode
  delay: number
  seconds: number
  from: Vector3
  fromTurn: Quaternion
  to: Vector3
  toTurn: Quaternion
  /** Highest point of its path above a straight line. */
  arc: number
  /** 0 to 1 along the way, now and one step ago. */
  t: number
  last: number
  /** It had sunk away, so it grows back out of the ground on the way. */
  returning: boolean
}

const q = new Quaternion()
const axis = new Vector3()

/**
 * Puts a structure back together. Pieces lift off, sweep home from the ground
 * up, and snap into place. Hitting the building while this runs breaks the
 * spell, and everything still in the air falls again.
 */
export class Repair {
  readonly structure: Structure
  readonly flights: Flight[] = []
  /** 0..1 */
  progress = 0
  private readonly owner: DestructionService
  private readonly waiting = new Map<number, number>()
  private readonly total: number

  constructor(owner: DestructionService, s: Structure, o: RepairOptions) {
    this.owner = owner
    this.structure = s
    const { seconds = 4, order = 'bottom' } = o
    this.total = seconds
    const top = Math.max(0.1, s.blueprint.max.y)
    let farthest = 0.1
    owner.calm(s)
    // Chunks that still stand in a broken piece fly the last few centimeters too, so that the piece can become whole.
    const parts = s.nodes.filter((n) => n.state !== 'split' && (n.state !== 'home' || n.depth > 0))
    for (const n of parts) farthest = Math.max(farthest, n.position.distanceTo(s.position))
    for (const n of parts) {
      const gone = n.state === 'gone'
      owner.carry(n)
      const h = (k: number) => hash01(n.id, k, 61, s.seed)
      const rank =
        order === 'bottom' ? Math.max(0, n.home.y) / top : order === 'nearest' ? n.position.distanceTo(s.position) / farthest : h(0)
      const from = n.position.clone()
      if (gone) from.y -= n.radius
      const to = s.toWorld(n.home)
      const f: Flight = {
        node: n,
        delay: seconds * (0.58 * rank + 0.1 * h(1)),
        seconds: seconds * (0.24 + 0.08 * h(2)),
        from,
        fromTurn: n.quaternion.clone(),
        to,
        toTurn: s.homeTurn(n),
        arc: 0.6 + from.distanceTo(to) * (0.12 + 0.16 * h(3)),
        t: 0,
        last: 0,
        returning: gone,
      }
      this.flights.push(f)
      this.waiting.set(n.piece, (this.waiting.get(n.piece) ?? 0) + 1)
    }
    s.version++
  }

  /** @internal Returns true when finished. */
  step(dt: number): boolean {
    const s = this.structure
    this.progress = Math.min(1, this.progress + dt / this.total)
    // Something hit it: the spell is broken.
    if (s.dirty) {
      this.owner.dropAll(this.flights.filter((f) => (this.waiting.get(f.node.piece) as number) > 0).map((f) => f.node))
      return true
    }
    let flying = 0
    for (const f of this.flights) {
      f.last = f.t
      if (f.t >= 1) continue
      flying++
      f.delay -= dt
      if (f.delay > 0) continue
      f.t = Math.min(1, f.t + dt / f.seconds)
      flightPose(f, f.t, f.node.position, f.node.quaternion)
      if (f.t < 1) continue
      const left = (this.waiting.get(f.node.piece) as number) - 1
      this.waiting.set(f.node.piece, left)
      if (left === 0) this.owner.mended(s, f.node.piece)
      this.owner.game.events.emit('structure:mend', { structure: s, at: f.to.clone(), material: f.node.material, size: f.node.radius })
    }
    if (flying) return false
    this.owner.restored(s)
    return true
  }
}

/** Where a returning piece is at `t`, 0..1. It leaves slowly, hurries, and lands with a snap. */
export function flightPose(f: Flight, t: number, position: Vector3, quaternion: Quaternion) {
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
  position.lerpVectors(f.from, f.to, e)
  position.y += Math.sin(Math.PI * Math.min(1, e)) * f.arc
  quaternion.slerpQuaternions(f.fromTurn, f.toTurn, e)
  // An extra tumble that has died away by the time it arrives.
  axis.set(hash01(f.node.id, 1, 62) - 0.5, hash01(f.node.id, 2, 62) - 0.5, hash01(f.node.id, 3, 62) - 0.5).normalize()
  quaternion.multiply(q.setFromAxisAngle(axis, Math.sin(Math.PI * e) * 1.6))
}
