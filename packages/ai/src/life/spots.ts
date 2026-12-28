import type { Entity } from '@gf/core'
import { hypot } from '@gf/core'
import type { Vector3 } from 'three'
import type { Mind } from '../brain/mind.ts'

/** A place made for doing something: a bench, a bed, an anvil, a market stall. */
export interface Spot {
  /** Where the feet go, or the seat for `act: 'sit'`. */
  at: Vector3
  /** The way to face while using it. */
  yaw?: number
  /** What it looks like someone does here: 'sit', 'sleep', 'hammer'. Any animation clip. */
  act: string
  /** Activities it suits: `['rest', 'eat', 'socialize']`. */
  for: readonly string[]
  /** Has a roof. People go here in a storm, and when they're afraid. */
  indoors?: boolean
  /** Only for this one, such as the owner of a bed. */
  owner?: Entity
}

/** Every place where people can do something. Each holds one person at a time. */
export class Spots {
  readonly all: Spot[] = []
  private readonly taken = new Map<Spot, Mind>()

  /** Returns a function that takes it away again. */
  add(s: Spot): () => void {
    this.all.push(s)
    return () => {
      const i = this.all.indexOf(s)
      if (i >= 0) this.all.splice(i, 1)
      this.taken.delete(s)
    }
  }

  userOf(s: Spot): Mind | undefined {
    const m = this.taken.get(s)
    return m && !m.dead ? m : undefined
  }

  /** Take the closest free spot that suits an activity. Someone who already has a good one keeps it. */
  claim(me: Mind, activity: string, near: Vector3, radius: number): Spot | null {
    return this.claimAny(me, near, radius, (s) => s.for.includes(activity))
  }
  /** Take the closest free spot that passes a test. */
  claimAny(me: Mind, near: Vector3, radius: number, accept: (s: Spot) => boolean): Spot | null {
    let best: Spot | null = null
    let top = Number.POSITIVE_INFINITY
    for (const s of this.all) {
      if ((s.owner !== undefined && s.owner !== me.entity) || !accept(s)) continue
      const user = this.userOf(s)
      if (user && user !== me) continue
      const far = hypot(s.at.x - near.x, s.at.z - near.z)
      if (far > radius) continue
      const d = hypot(s.at.x - me.at.x, s.at.z - me.at.z) - (user === me ? 3 : 0) - (s.owner === me.entity ? 100 : 0)
      if (d < top) {
        top = d
        best = s
      }
    }
    if (best) {
      this.release(me)
      this.taken.set(best, me)
    }
    return best
  }

  release(me: Mind) {
    for (const [s, m] of this.taken) if (m === me) this.taken.delete(s)
  }
}
