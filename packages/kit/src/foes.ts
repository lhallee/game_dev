import { type BossFight, bosses, type Fence } from '@gf/ai'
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
  const ai = game.maybe('ai')
  if (!ai) return
  /** Everyone sent for each fight that is still going on. */
  const sent = new Map<string, { foes: Entity[]; bosses: BossFight[]; fence: Fence | null }>()

  events.on('story:spawn', (r) => {
    const at = new Vector3(r.x, groundAt(game, r.x, r.z), r.z)
    const list = sent.get(r.encounter) ?? { foes: [], bosses: [], fence: null }
    const arena = game.service('story').content.find('encounter', r.encounter)?.arena
    sent.set(r.encounter, list)
    const tell = (e: Entity) => {
      list.foes.push(e)
      world.add(e, Actor({ id: r.enemy, encounter: r.encounter, level: r.level }))
    }
    if (bosses.has(r.enemy)) {
      // The story calls the fight off and starts it again after a defeat, so the boss doesn't do that by itself.
      // It waits until the player is inside, or the arena would close with them on the wrong side of it.
      list.bosses.push(
        ai.fight(r.enemy, at, {
          id: r.encounter,
          level: r.level ?? undefined,
          radius: arena?.radius,
          retry: false,
          onSpawn: tell,
        }),
      )
    } else for (const e of ai.deploy(r)) tell(e)
    if (arena?.lock && !list.bosses.length) list.fence ??= ai.fence(at, arena.radius)
  })

  const clear = (id: string) => {
    const list = sent.get(id)
    sent.delete(id)
    // A boss takes its limbs, its helpers, and whatever it raised out of the ground along.
    for (const f of list?.bosses ?? []) f.dispose()
    list?.fence?.open()
    for (const e of list?.foes ?? []) if (world.exists(e)) world.destroy(e)
  }
  events.on('story:encounter', ({ encounter, change }) => {
    if (change === 'cancelled') clear(encounter)
    else if (change === 'won') {
      sent.get(encounter)?.fence?.open()
      sent.delete(encounter)
    }
  })
  // A saved fight sends its current wave again.
  events.on('game:load', () => {
    for (const id of [...sent.keys()]) clear(id)
  })
}
