import { Game, MemoryStorage } from '@gf/core'
import { cameraModule, type MoveEvent, movementModule, playerModule } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { describe, expect, it } from 'vitest'
import { buildPlayground, LINE, LineBot, START } from '../src/demos/lib/playground.ts'

describe('the training ground', () => {
  it('can be run in one unbroken line that uses every move', async () => {
    const game = new Game({ id: 'line', storage: new MemoryStorage() })
    await game.use(physicsModule(), movementModule(), cameraModule(), playerModule())
    const { player } = buildPlayground(game)
    const seen = new Set<MoveEvent['kind']>()
    game.events.on('move', (e) => void (e.entity === player && seen.add(e.kind)))
    const bot = new LineBot(game, player)
    let seconds = 0
    while (!bot.done && seconds < 60) {
      game.advance(0.1)
      seconds += 0.1
    }
    expect(bot.log.map((l) => l.name)).toEqual(LINE.map((l) => l.name))
    expect(seconds).toBeLessThan(45)
    for (const kind of ['slide', 'jump', 'airjump', 'mantle', 'wallrun', 'climb', 'grapple', 'release', 'glide', 'land'] as const) {
      expect(seen).toContain(kind)
    }
    const speed = Object.fromEntries(bot.log.map((l) => [l.name, l.speed]))
    expect(speed['slide down']).toBeGreaterThan(14)
    expect(speed.vault).toBeGreaterThan(14)
    expect(speed.swing).toBeGreaterThan(20)
    expect(speed['slide the hill']).toBeGreaterThan(16)
    game.dispose()
  })

  it('starts on top of the tower', () => {
    expect(START[1]).toBeGreaterThan(8)
  })
})
