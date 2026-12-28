import { Combatant } from '@gf/combat'
import { defineComponent, type Entity, type Game, Player, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Actor } from '@gf/story'
import { type Quaternion, Vector3 } from 'three'

/** Find whoever the story calls by this id. 'you' is the player. */
export function entityOf(game: Game, id: string): Entity | undefined {
  if (id === 'you') return game.world.first(Player, Transform)
  let found: Entity | undefined
  for (const kind of [Actor, Townsperson])
    game.world.each([kind, Transform], (e, a) => {
      if (found === undefined && a.id === id) found = e
    })
  return found
}

/** One of the many people of a town who aren't in the story, by the id of the resident. */
export const Townsperson = defineComponent('Townsperson', () => ({ id: '' }))

export const heightOf = (game: Game, e: Entity) => game.world.get(e, Combatant)?.height ?? game.world.get(e, Motor)?.height ?? 1.75

/** Someone's position and size right now, smoothed for drawing. */
export interface Standing {
  at: Vector3
  turn: Quaternion
  /** Meters from the ground to the top of their head as they stand, stoop, or sit. */
  height: number
}
export function standing(game: Game, e: Entity): Standing | null {
  const t = game.world.get(e, Transform)
  if (!t) return null
  const eyes = game.maybe('anim')?.of(e)?.socket('eyes', v).y
  // Eyes are a tenth of the body below the crown. Without a body to look at, go by the size it fights with.
  const height = eyes === undefined || !(eyes - t.viewPosition.y > 0.3) ? heightOf(game, e) : (eyes - t.viewPosition.y) / 0.91
  return { at: t.viewPosition, turn: t.viewQuaternion, height }
}
const v = new Vector3()

/** Ground height at a point, or a fallback where there is no land yet. */
export function groundAt(game: Game, x: number, z: number, fallback = 0): number {
  const y = game.maybe('land')?.heightAt(x, z)
  return y === undefined || !Number.isFinite(y) ? fallback : y
}
