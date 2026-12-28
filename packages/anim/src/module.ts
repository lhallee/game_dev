import { type Entity, type Game, type GameModule, Order } from '@gf/core'
import type { Object3D, Vector3 } from 'three'
import './cast.ts'
import './clips/index.ts'
import './creature/presets.ts'
import { type LookDef, lookId } from './looks.ts'
import type { Ending, Performer } from './play/performer.ts'
import { bind } from './stage/bind.ts'
import { Stage } from './stage/stage.ts'

export interface AnimService {
  /** The performer drawing this entity, or undefined if it has no body (yet, or running without a renderer). */
  of(e: Entity): Performer | undefined
  /** Change or give a body. Accepts an id from the registry (CAST names are registered) or a definition. */
  dress(
    e: Entity,
    look: string | LookDef,
    o?: { scale?: number /** How the body goes when it dies. Default: what the look says, or 'fall'. */; death?: Ending },
  ): Performer | undefined
  /**
   * Take a weapon in hand: `kind` is a moveset id. Remembers it if the body
   * doesn't exist yet. Without objects, a fighter gets something that fits its
   * moves; pass null for a hand that should stay empty.
   */
  wield(e: Entity, kind: string, ...objects: (Object3D | null)[]): void
  /** Turn to a face: how the story's moods look. */
  express(e: Entity, mood: string, seconds?: number): void
  /** Move the mouth along with a line. */
  say(e: Entity, text: string, seconds?: number): void
  /** Build meshes and shaders ahead of time, for loading screens. */
  prepare(looks: string[]): Promise<void>
  has(id: string): boolean
  /**
   * Thin out bodies that are nearer to the camera than this many meters. Good
   * while playing, where the camera may be squeezed against someone's back.
   * 0, the default, keeps them whole.
   */
  clearLens(meters: number): void
}

declare module '@gf/core' {
  interface ServiceMap {
    anim: AnimService
  }
  interface GameEvents {
    /** Something a clip marks as it plays: 'step-left', 'hit', 'release', 'clap'. In step with the picture, so good for dust and sound. */
    'anim:moment': { entity: Entity; name: string; at: Vector3 }
  }
}

export interface AnimOptions {
  /** Looks to register, besides the ones already defined. */
  looks?: LookDef[]
  /** Give fighters a weapon that fits their moveset when nothing else has. Default true. */
  arms?: boolean
}

/**
 * Bodies for everyone. Give an entity a `Look`, and it is drawn, walks with
 * its `Motor`, fights with its moves, and answers what happens to it.
 *
 *   await game.use(..., animModule())
 *   world.spawn(at(0, 0, 0), Motor(), Look({ id: 'traveler' }))
 *   game.service('anim').of(e)?.act('wave')
 *
 * Without a renderer it still loads and remembers, and draws nothing.
 */
export function animModule(o: AnimOptions = {}): GameModule {
  let stage: Stage | null = null
  return {
    name: 'anim',
    init(game: Game) {
      for (const def of o.looks ?? []) lookId(def)
      const s = new Stage(game, { arms: o.arms })
      stage = s
      const service: AnimService = {
        of: (e) => s.of(e),
        dress: (e, look, options) => s.dress(e, look, options),
        wield: (e, kind, ...objects) => s.wield(e, kind, objects),
        express: (e, mood, seconds) => s.of(e)?.express(mood, seconds),
        say: (e, text, seconds) => s.of(e)?.say(text, seconds),
        prepare: (ids) => s.prepare(ids),
        has: (id) => s.has(id),
        clearLens: (meters) => s.clearLens(meters),
      }
      game.provide('anim', service)
      bind(game, s)
      game.system('fixed', Order.fixed.movement - 1, 'anim:trips', (dt) => s.carry(dt))
      game.system('update', Order.update.anim, 'anim', (dt) => s.update(dt))
    },
    dispose() {
      stage?.dispose()
      stage = null
    },
  }
}
