import { hypot } from '@gf/core'
import type { Vector3 } from 'three'
import { type Being, radiusOf } from '../crowd.ts'

/** A round place that nobody inside can leave while it's locked. */
export interface Fenced {
  /** Middle, on the ground. */
  readonly at: Vector3
  readonly radius: number
  readonly locked: boolean
}

/** Share of the radius that counts as being well inside. */
export const INSIDE = 0.82

/** A soft wall: slide along it, but never through. */
export function confine(f: Fenced, b: Being) {
  const p = b.t.position
  const x = p.x - f.at.x
  const z = p.z - f.at.z
  const d = hypot(x, z)
  const most = f.radius - radiusOf(b)
  // Someone far outside was never in the fight.
  if (d <= most || d > f.radius + 8) return
  const nx = x / d
  const nz = z / d
  const back = Math.min(d - most, 0.35)
  p.x -= nx * back
  p.z -= nz * back
  const m = b.motor
  if (!m) return
  const out = m.velocity.x * nx + m.velocity.z * nz
  if (out > 0) {
    m.velocity.x -= nx * out
    m.velocity.z -= nz * out
  }
  const dv = m.drive?.velocity
  const push = dv ? dv.x * nx + dv.z * nz : 0
  if (dv && push > 0) {
    dv.x -= nx * push
    dv.z -= nz * push
  }
}

/** Keeps players in one place for a fight that has no boss. It closes once they're inside. */
export class Fence implements Fenced {
  readonly at: Vector3
  readonly radius: number
  locked = false
  private readonly gone: (f: Fence) => void

  /** @internal Use `ai.fence`. */
  constructor(at: Vector3, radius: number, gone: (f: Fence) => void) {
    this.at = at.clone()
    this.radius = radius
    this.gone = gone
  }

  /** Let everyone go. */
  open() {
    this.locked = false
    this.gone(this)
  }

  /** @internal */
  _update(players: readonly Being[]) {
    if (!this.locked)
      this.locked = players.some(
        (p) => !p.body?.dead && hypot(p.t.position.x - this.at.x, p.t.position.z - this.at.z) < this.radius * INSIDE,
      )
    if (this.locked) for (const p of players) confine(this, p)
  }
}
