import type { GameDef } from './define.ts'
import { Kit } from './kit.ts'

/**
 * The whole game without a screen, already past the title. For tests,
 * simulations, and bots. Time passes only when you say so.
 *
 *   const kit = await headless(def)
 *   kit.game.advance(10)
 *   expect(kit.game.service('story').quests.view('lost-lamb')?.state).toBe('active')
 */
export async function headless(
  def: GameDef,
  o: {
    /** False stays at the title. */
    play?: boolean
    /** Begin at a later act, chapter, or beat of the story. */
    from?: string
  } = {},
): Promise<Kit> {
  const kit = await Kit.create(def, null)
  if (o.play !== false) await kit.newGame(o.from)
  return kit
}
