import type { Entity, Game } from '@gf/core'
import type { RenderService } from '@gf/render'
import type { VfxService } from '@gf/vfx'
import type { Object3D } from 'three'
import type { Boss, BossFight } from '../bosses/fight.ts'

export interface BodyContext {
  game: Game
  render: RenderService
  vfx: VfxService
}

/** A boss on screen. It reads what the boss is doing and never decides anything. */
export interface BossBody {
  /** Added to the world for you. */
  object: Object3D
  /** Runs every frame, before effects are drawn. Place `object` here: smoothed positions are in `Transform.viewPosition`. */
  update(dt: number, boss: Boss): void
  /** `phase`, `break`, `defeat`, and the rest, as they happen. */
  moment?(moment: string, seconds: number, boss: Boss): void
  /** What it's visibly doing now. See `ai:act`. */
  act?(act: string | null, seconds: number): void
  /** After its last scene, go to pieces. Runs after `update`. `k` goes from 0 to 1, and at 1 nothing is left. */
  crumble?(k: number): void
  dispose?(): void
}

export type BodyMaker = (ctx: BodyContext, boss: Boss, fight: BossFight) => BossBody
/** Something a fight raised from the ground. `risen` runs 0..1, and its position already follows. */
export type FixtureMaker = (ctx: BodyContext, entity: Entity) => { object: Object3D; gone?(): void }

/** Models for bosses, by the `look` in their definition. */
export const bossBodies = new Map<string, BodyMaker>()
/** Models for fixtures, by their `look`. */
export const fixtureLooks = new Map<string, FixtureMaker>()

/** Draw every boss with this `look` using this model. */
export function defineBossBody(look: string, make: BodyMaker) {
  bossBodies.set(look, make)
}
export function defineFixtureLook(look: string, make: FixtureMaker) {
  fixtureLooks.set(look, make)
}
