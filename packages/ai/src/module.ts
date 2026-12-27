import { type GameModule, Order } from '@gf/core'
import { Ai } from './service.ts'

export interface AiOptions {
  /** Every choice anyone makes follows from this. */
  seed?: number | string
}

/**
 * Installs minds: perception, behavior, groups, bosses, and townsfolk. Works
 * with whatever else is installed. Without combat nobody fights, and without
 * land or physics the ground is flat.
 */
export function aiModule(o: AiOptions = {}): GameModule {
  return {
    name: 'ai',
    init(game) {
      const ai = new Ai(game, o.seed)
      game.provide('ai', ai)
      const { fixed } = Order
      game.system('fixed', fixed.intent + 10, 'ai:think', (dt) => ai._step(dt))
      game.system('fixed', fixed.movement + 10, 'ai:pose', (dt) => ai._pose(dt))
      game.system('fixed', fixed.contact + 10, 'ai:settle', (dt) => ai._settle(dt))
    },
  }
}
