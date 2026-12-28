import { Game } from '@gf/core'
import { renderModule } from '@gf/render'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pretendGpu } from '../../render/test/pretend-gpu.ts'
import { landModule } from '../src/module.ts'
import type { LandSource } from '../src/source.ts'
import { hills } from './terrain-lands.ts'

/** A game with land and a camera above it, drawn by a GPU that isn't there. */
async function stage(source: LandSource) {
  const game = new Game({ id: 'test' })
  await game.use(renderModule({ canvas: pretendGpu().canvas, quality: 'low' }), landModule({ source, viewDistance: 12_000 }))
  const land = game.service('land')
  const eye = game.service('render').view.position.set(4100, 150, 2300)
  /** Tiles that have reached the GPU. */
  const sent = () => [...land.store.tree.all()].filter((n) => n.slot >= 0).length
  return { game, land, eye, sent }
}

describe('a loading screen', () => {
  afterEach(() => void vi.restoreAllMocks())

  it('ends once the view is complete, and the rest follows', async () => {
    const { game, land, eye, sent } = await stage(hills)
    await land.settled()
    const atFirst = sent()
    expect(land.progress).toBe(1)
    expect(land.store.tree.finest(eye.x, eye.z)?.slot).toBeGreaterThanOrEqual(0)
    expect(land.store.resolutionAt(eye.x, eye.z)).toBe(0.5)

    await land.settled({ everything: true })
    expect(sent()).toBeGreaterThan(atFirst * 1.3)
    game.tick(1 / 60)
    expect(land.view?.drawn.length).toBeGreaterThan(20)
  })

  it('gives up when nothing has come for a while, but never while something still does', async () => {
    const now = performance.now.bind(performance)
    let skipped = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now() + skipped)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const held: (() => void)[] = []
    const { land } = await stage({
      ...hills,
      tile: async (...a) => {
        await new Promise<void>((r) => held.push(r))
        return hills.tile(...a)
      },
    })
    const wait = land.settled()
    const moment = () => new Promise((r) => setTimeout(r, 30))
    // One tile every twenty seconds is slow, but it's something.
    for (let i = 0; i < 4; i++) {
      await moment()
      skipped += 20_000
      held.shift()?.()
    }
    await moment()
    expect(warn).not.toHaveBeenCalled()
    skipped += 31_000
    await wait
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/no new tiles for 30 seconds/))
  })
})
