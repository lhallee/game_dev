import { at, type Element, type Impact, Transform } from '@gf/core'
import type { MoveEvent } from '@gf/movement/motor'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { headless, type Stage } from './stage.ts'

/** Names of effects as they're played. */
function watch({ vfx }: Stage) {
  const played: string[] = []
  const play = vfx.play.bind(vfx)
  vfx.play = (id, o) => {
    played.push(id)
    return play(id, o)
  }
  return played
}
const impact = (element: Element, radius: number, power: number, x = 0): Impact => ({ at: new Vector3(x, 0, 0), radius, power, element })

describe('reactions to impacts', () => {
  it('picks an effect for the element, and a grander one for a bigger blast', async () => {
    const s = await headless()
    const played = watch(s)
    s.game.events.emit('world:impact', impact('frost', 1.5, 6))
    s.game.events.emit('world:impact', impact('frost', 6, 30, 40))
    s.game.events.emit('world:impact', impact('fire', 5, 30, 80))
    s.game.events.emit('world:impact', impact('physical', 0.4, 0.5, 120))
    s.game.advance(1 / 60)
    expect(played).toEqual(['impact-frost', 'frost-nova', 'explosion'])
  })
  it('stays out of the way when a spell drew its own', async () => {
    const s = await headless()
    const { vfx, game } = s
    vfx.play('meteor', { at: new Vector3(0, 0, 0) })
    vfx.spawn({ at: new Vector3(50, 20, 0), target: new Vector3(60, 0, 0), seconds: 1 }).beam({ along: 'target', radius: 0.4 })
    game.advance(1 / 60)
    const played = watch(s)
    game.events.emit('world:impact', impact('fire', 5, 30, 1))
    game.events.emit('world:impact', impact('light', 2, 9, 60))
    game.advance(1 / 60)
    expect(played).toEqual([])
    // Somewhere else, it still reacts. Two at one place in one frame both count.
    game.events.emit('world:impact', impact('light', 2, 9, 200))
    game.events.emit('world:impact', impact('void', 2, 9, 200))
    game.advance(1 / 60)
    expect(played).toEqual(['impact-light', 'impact-void'])
  })
  it('can be turned off', async () => {
    for (const reactions of [false, { impacts: false }]) {
      const s = await headless({ reactions })
      const played = watch(s)
      s.game.events.emit('world:impact', impact('fire', 5, 30))
      s.game.advance(1 / 60)
      expect(played).toEqual([])
    }
  })
})

describe('reactions to movement', () => {
  const moved = (entity: number, o: Partial<MoveEvent>): MoveEvent =>
    ({ entity, kind: 'step', speed: 0, surface: 'grass', at: new Vector3(), ...o }) as MoveEvent

  it('kicks up more the harder someone lands', async () => {
    const s = await headless()
    const played = watch(s)
    const e = s.game.world.spawn(at(0, 0, 0))
    for (const speed of [2, 8, 22]) s.game.events.emit('move', moved(e, { kind: 'land', speed }))
    s.game.events.emit('move', moved(e, { kind: 'airjump' }))
    expect(played).toEqual(['dust-land', 'ground-slam', 'air-jump'])
  })
  it('keeps slide dust going while they slide, and ends it when they do anything else', async () => {
    const { game, vfx } = await headless()
    const e = game.world.spawn(at(0, 0, 0))
    const glide = (seconds: number, speed: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        const p = game.world.get(e, Transform)!.position
        p.x += speed / 60
        game.tick(1 / 60, { draw: false })
      }
    }
    const start = () => game.events.emit('move', moved(e, { kind: 'slide', speed: 9 }))
    start()
    glide(1, 9)
    expect(vfx.active).toHaveLength(1)
    expect(vfx.active[0].position.x).toBeGreaterThan(7)
    glide(0.8, 0.5)
    expect(vfx.active).toHaveLength(0)
    start()
    glide(0.2, 9)
    game.events.emit('move', moved(e, { kind: 'jump', surface: 'none' as any }))
    glide(0.5, 9)
    expect(vfx.active).toHaveLength(0)
  })
})
