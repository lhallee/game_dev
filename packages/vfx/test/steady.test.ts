import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { strobes, watchLight } from './flashes.ts'
import { drawn } from './stage.ts'

describe('for players who asked for fewer flashes', { timeout: 30_000 }, () => {
  it('no effect makes light jump up and down more than three times a second', async () => {
    const { game, vfx } = await drawn()
    const strobing = () =>
      [...vfx.library.keys()].filter((id) => {
        vfx.clear()
        vfx.play(id, { at: new Vector3(), target: new Vector3(4, 1, 0) })
        return strobes(watchLight(game, vfx, 2))
      })
    expect(strobing()).toEqual(expect.arrayContaining(['shocked', 'lightning-strike']))
    game.service('render').fx.flashes = false
    expect(vfx.steady).toBe(true)
    expect(strobing()).toEqual([])
  })

  it('the sky brightens at a quarter of the speed', async () => {
    const { game, vfx } = await drawn()
    const { environment, fx } = game.service('render')
    const steepest = () => {
      vfx.clear()
      for (let i = 0; i < 30; i++) game.tick(1 / 60)
      vfx.spawn({ at: new Vector3(), seconds: 1 }).mood({
        stops: 2,
        amount: [
          [0, 1],
          [1, 0],
        ],
        life: 1,
        enter: 0,
      })
      let [was, most] = [environment.exposureBias, 0]
      for (let i = 0; i < 60; i++) {
        game.tick(1 / 60)
        most = Math.max(most, environment.exposureBias - was)
        was = environment.exposureBias
      }
      return most
    }
    const usual = steepest()
    fx.flashes = false
    expect(steepest()).toBeLessThan(usual / 4)
  })
})
