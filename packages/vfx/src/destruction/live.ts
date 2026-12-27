import { at, type Entity, type Game } from '@gf/core'
import { Body, type BodyOfOptions, Breakable, type BreakableData, bodyOf } from '@gf/physics'
import type { Model } from '@gf/procgen'
import { View } from '@gf/render'
import type { Quaternion, Vector3Tuple } from 'three'

/** A component with its values, such as `Floats({ lift: 1.2 })`. */
type Part = Parameters<Game['world']['spawn']>[number]

export interface LiveOptions extends BodyOfOptions {
  /** Where its origin goes. Models stand on theirs. */
  at: Vector3Tuple
  yaw?: number
  /** Its full orientation, instead of `yaw`. */
  turn?: Quaternion
  /** False for things that never break, or settings for how it does. */
  breaks?: false | Partial<BreakableData>
  /** Draw simpler versions far away. Off by default, since loose things are small and near. */
  lods?: boolean
  /** More components, such as `Floats()` for whatever may end up in water. */
  with?: Part[]
}

/**
 * Bring a generated model to life. It has weight, falls, rolls, can be knocked
 * about and caught by spells, and breaks along the seams it was built with.
 *
 *   liveProp(game, props.make('barrel', { seed: 3 }), { at: [2, 0, -4], load: 40, with: [Floats()] })
 *
 * Needs the physics and procgen modules, and `destructionModule` to break.
 */
export function liveProp(game: Game, model: Model, o: LiveOptions): Entity {
  const place = at(...o.at, o.yaw ?? 0)
  if (o.turn) for (const q of [place.value.quaternion, place.value.prevQuaternion, place.value.viewQuaternion]) q.copy(o.turn)
  const object = game.service('surfaces').mesh(model, { lods: o.lods ?? false })
  const parts: Part[] = [place, Body(bodyOf(model, o)), View({ object }), ...(o.with ?? [])]
  if (o.breaks !== false) parts.push(Breakable({ plan: model.plan, toughness: 9, ...o.breaks }))
  return game.world.spawn(...parts)
}
