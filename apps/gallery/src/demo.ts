import type { Game } from '@gf/core'
import type { RenderOptions, RenderService } from '@gf/render'
import type { Vector3 } from 'three'
import type { TechniqueId } from './techniques.ts'

export interface DemoContext {
  game: Game
  render: RenderService
  /** Place the camera. Positions are world coordinates. */
  look(from: [number, number, number], at: [number, number, number], fov?: number): void
  /** The current look-at target, for orbiting. */
  target: Vector3
  /**
   * What the files named in the address with `&with=` export. Characters,
   * props, and other things that register themselves only need to be loaded.
   */
  brought: Record<string, unknown>
}

export interface Demo {
  title: string
  /** What the technique does and what to look for, in one or two sentences. */
  about: string
  /** Techniques this page demonstrates. */
  techniques: TechniqueId[]
  /** Seconds to simulate before a screenshot. */
  shotAt?: number
  render?: Partial<RenderOptions>
  setup(ctx: DemoContext): void | Promise<void>
}

export const demo = (d: Demo) => d
