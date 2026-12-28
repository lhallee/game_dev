import { type Entity, Game, Player, Transform } from '@gf/core'
import { Motor, movementModule, PlayerControl } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { Bodies } from '../src/bodies.ts'

let game: Game | undefined
afterEach(() => {
  game?.dispose()
  game = undefined
})

/** A hero and two others on flat ground, all facing north. */
async function trio() {
  game = new Game({ id: 'bodies' })
  await game.use(physicsModule(), movementModule())
  const { world } = game
  game.service('physics').addStatic({ kind: 'box', half: [30, 1, 30] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain })
  const stand = (x: number, z: number) => {
    const e = world.spawn(Transform(), Motor())
    game?.service('movement').place(e, x, 0, z, 0)
    return e
  }
  const [hero, smith, miller] = [stand(0, 0), stand(1.6, 0), stand(-1.6, 0)]
  world.add(hero, Player({ slot: 0 }))
  world.add(hero, PlayerControl())
  const yaw = (e: Entity) => world.need(e, Motor).yaw
  return { game, world, bodies: new Bodies(game), hero, smith, miller, yaw }
}

describe('two people who talk', () => {
  it('turn to each other and stay that way for the whole conversation', async () => {
    const { game, world, bodies, hero, smith, yaw } = await trio()
    // Every line of a conversation says again who is talking.
    for (let line = 0; line < 4; line++) {
      bodies.attend([hero, smith])
      game.advance(0.7)
    }
    // Yaw turns left from north, so the smith to the east of the hero looks west.
    expect(yaw(hero)).toBeCloseTo(-Math.PI / 2, 1)
    expect(yaw(smith)).toBeCloseTo(Math.PI / 2, 1)
    expect(world.need(hero, PlayerControl).enabled).toBe(false)
    bodies.attend(null)
    expect(world.need(hero, PlayerControl).enabled).toBe(true)
    expect(world.need(smith, Motor).intent.face).toBeNull()
  })

  it('let go of whoever is no longer part of it', async () => {
    const { game, world, bodies, hero, smith, miller, yaw } = await trio()
    bodies.attend([hero, smith])
    game.advance(0.5)
    bodies.attend([hero, miller])
    game.advance(1)
    expect(world.need(smith, Motor).intent.face).toBeNull()
    expect(yaw(hero)).toBeCloseTo(Math.PI / 2, 1)
    expect(world.need(hero, PlayerControl).enabled).toBe(false)
  })
})
