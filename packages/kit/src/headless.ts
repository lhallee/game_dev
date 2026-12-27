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
export async function headless(def: GameDef, o: { play?: boolean } = {}): Promise<Kit> {
  const kit = await Kit.create(def, null)
  if (o.play !== false) await kit.newGame()
  return kit
}
