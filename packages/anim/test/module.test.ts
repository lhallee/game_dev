import { Game, MemoryStorage, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { animModule, CAST, defineCharacter, Look, looks } from '../src/index.ts'

const start = () =>
  new Game({ id: 'anim-test', storage: new MemoryStorage() }).use(animModule({ looks: [{ id: 'guest', body: { age: 30 } }] }))

describe('animModule without a renderer', () => {
  it('loads, remembers, and draws nothing', async () => {
    const game = await start()
    const anim = game.service('anim')
    const e = game.world.spawn(Transform(), Motor(), Look({ id: 'traveler' }))
    game.advance(0.5)
    expect(anim.of(e)).toBeUndefined()
    expect(anim.dress(e, 'guard', { scale: 1.1 })).toBeUndefined()
    expect(game.world.get(e, Look)).toMatchObject({ id: 'guard', scale: 1.1 })
    expect(() => {
      anim.wield(e, 'longsword', new Object3D())
      anim.express(e, 'happy')
      anim.say(e, 'Hello there')
    }).not.toThrow()
    await anim.prepare(['traveler', 'wolf'])
    game.world.destroy(e)
    game.advance(0.1)
    expect(anim.of(e)).toBeUndefined()
  })

  it('knows the ready-made cast and whatever is defined later', async () => {
    const game = await start()
    const anim = game.service('anim')
    for (const name of Object.keys(CAST)) expect(anim.has(name)).toBe(true)
    expect(anim.has('guest')).toBe(true)
    expect(anim.has('nobody')).toBe(false)
    defineCharacter({ id: 'latecomer', body: { age: 40 } })
    expect(anim.has('latecomer')).toBe(true)
    looks.delete('latecomer')
  })

  it('plays its part with the clock running and nothing drawn', async () => {
    const game = await start()
    const e = game.world.spawn(Transform(), Look({ id: 'nobody-by-this-name' }))
    expect(() => game.advance(1)).not.toThrow()
    expect(game.world.exists(e)).toBe(true)
  })

  it('hears events about entities it has never seen', async () => {
    const game = await start()
    const { events } = game
    expect(() => {
      events.emit('move', { entity: 99, kind: 'jump', speed: 4, surface: 'stone', at: game.origin.clone() } as never)
      const emit = events.emit.bind(events) as (name: string, e: object) => void
      emit('combat:death', { entity: 99, killer: null })
      emit('ai:act', { entity: 99, act: 'roar', seconds: 1 })
    }).not.toThrow()
  })
})
