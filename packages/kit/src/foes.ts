import { bosses } from '@gf/ai'
import type { Entity, Game } from '@gf/core'
import { Actor } from '@gf/story'
import { Vector3 } from 'three'
import { groundAt } from './who.ts'

/**
 * Turns the story's requests for a fight into enemies and bosses, and tells
 * the story who they are so it can count them, reward them, and end the fight.
 */
export function bindFoes(game: Game): void {
  const { events, world } = game
  const ai = game.service('ai')
  /** Everyone sent for each fight that is still going on. */
  const sent = new Map<string, Entity[]>()

  events.on('story:spawn', (r) => {
    const at = new Vector3(r.x, groundAt(game, r.x, r.z), r.z)
    const list = sent.get(r.encounter) ?? []
    sent.set(r.encounter, list)
    const tell = (e: Entity) => {
      list.push(e)
      world.add(e, Actor({ id: r.enemy, encounter: r.encounter, level: r.level }))
    }
    if (bosses.has(r.enemy)) {
      // The story calls the fight off and starts it again after a defeat, so the boss doesn't do that by itself.
      ai.fight(r.enemy, at, { id: r.encounter, level: r.level ?? undefined, retry: false, start: true, onSpawn: tell })
    } else for (const e of ai.deploy(r)) tell(e)
  })

  const clear = (id: string) => {
    for (const e of sent.get(id) ?? []) if (world.exists(e)) world.destroy(e)
    sent.delete(id)
  }
  events.on('story:encounter', ({ encounter, change }) => {
    if (change === 'cancelled') clear(encounter)
    else if (change === 'won') sent.delete(encounter)
  })
  // A saved fight sends its current wave again.
  events.on('game:load', () => {
    for (const id of [...sent.keys()]) clear(id)
  })
}
