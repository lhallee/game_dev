import type { Entity } from '@gf/core'
import type { Effect } from '@gf/vfx'
import { Vector3 } from 'three'
import type { Cast } from './cast.ts'
import type { Magic } from './service.ts'

/**
 * Something a spell leaves in play: a bolt in flight, a storm, a ward. The
 * service steps every one at a fixed rate and forgets it when it's done.
 */
export abstract class Construct {
  abstract readonly kind: string
  readonly cast: Cast
  readonly magic: Magic
  /** Who it belongs to. A reflection changes this. */
  owner: Entity
  readonly position = new Vector3()
  /** Position one step ago, so drawing can blend between steps. */
  readonly before = new Vector3()
  /** Blended position for this frame. */
  readonly seen = new Vector3()
  age = 0
  done = false
  /** Multiplies its damage and force. Reflections raise it. */
  strength = 1
  /** These follow it and end with it. */
  readonly effects: Effect[] = []
  private readonly endings: (() => void)[] = []

  constructor(cast: Cast, at: Vector3) {
    this.cast = cast
    this.magic = cast.magic
    this.owner = cast.caster
    this.position.copy(at)
    this.before.copy(at)
    this.seen.copy(at)
  }

  /** Advance one fixed step. */
  abstract step(dt: number): void

  /** Place its effects. Runs every frame, between steps. */
  view(alpha: number) {
    this.seen.lerpVectors(this.before, this.position, alpha)
    for (const fx of this.effects) fx.move(this.seen)
  }

  /** Give it an effect that follows it. */
  wear(fx: Effect): Effect {
    this.effects.push(fx)
    return fx
  }
  onEnd(fn: () => void): this {
    this.endings.push(fn)
    return this
  }
  /** End now. Its effects dissolve over `fade` seconds. */
  finish(fade = 0.25) {
    if (this.done) return
    this.done = true
    for (const fx of this.effects) fx.stop(fade)
    this.cast.constructs.delete(this)
    for (const fn of this.endings) fn()
  }
}
