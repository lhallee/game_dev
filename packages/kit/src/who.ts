import { Combatant } from '@gf/combat'
import { type Entity, type Game, Player, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Actor } from '@gf/story'
import type { Quaternion, Vector3 } from 'three'

/** Find whoever the story calls by this id. 'you' is the player. */
export function entityOf(game: Game, id: string): Entity | undefined {
  if (id === 'you') return game.world.first(Player, Transform)
  let found: Entity | undefined
  game.world.each([Actor, Transform], (e, a) => {
    if (found === undefined && a.id === id) found = e
  })
  return found
}

export const heightOf = (game: Game, e: Entity) => game.world.get(e, Combatant)?.height ?? game.world.get(e, Motor)?.height ?? 1.75

/** Someone's position and size right now, smoothed for drawing. */
export interface Standing {
  at: Vector3
  turn: Quaternion
  height: number
}
export function standing(game: Game, e: Entity): Standing | null {
  const t = game.world.get(e, Transform)
  return t ? { at: t.viewPosition, turn: t.viewQuaternion, height: heightOf(game, e) } : null
}

/** Ground height at a point, or a fallback where there is no land yet. */
export function groundAt(game: Game, x: number, z: number, fallback = 0): number {
  const y = game.maybe('land')?.heightAt(x, z)
  return y === undefined || !Number.isFinite(y) ? fallback : y
}
