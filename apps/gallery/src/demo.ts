import type { Game } from '@gf/core'
import type { RenderService } from '@gf/render'
import type { RenderOptions } from '@gf/render'
import { Vector3 } from 'three'

export interface DemoContext {
  game: Game
  render: RenderService
  /** Place the camera. Positions are world coordinates. */
  look(from: [number, number, number], at: [number, number, number], fov?: number): void
  /** The current look-at target, for orbiting. */
  target: Vector3
}

export interface Demo {
  title: string
  /** What the technique does and what to look for, in one or two sentences. */
  about: string
  /** Techniques shown, by the names used in docs/TECHNIQUES.md. */
  techniques: string[]
  /** Seconds to simulate before a screenshot. */
  shotAt?: number
  render?: Partial<RenderOptions>
  setup(ctx: DemoContext): void | Promise<void>
}

export const demo = (d: Demo) => d
