import { type Combat, Combatant, combatModule, Fighter } from '@gf/combat'
import { at, type Entity, Game, MemoryStorage, Transform } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { destructionModule, Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { spellbook } from '../src/book/index.ts'
import { Caster, magicModule } from '../src/index.ts'

export { PlainCombat, type TestWorld, testWorld, until } from '../src/testing.ts'

/** Open ground with everything real except the picture: physics, buildings that break, movement, and combat. */
export async function realWorld() {
  const game = new Game({ id: 'magic-real', storage: new MemoryStorage() })
  await game.use(
    physicsModule(),
    destructionModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
    magicModule({ climate: { windX: 0, windZ: 0, dryness: 0.4 } }),
  )
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [150, 1, 150] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  const magic = game.service('magic')
  const spawn = (x: number, z: number, team: string, hp = 5000): Entity =>
    game.world.spawn(
      at(x, 0, z),
      Motor(),
      Combatant({ team, hp, maxHp: hp }),
      Fighter({ weapons: ['longsword'] }),
      Caster({ spells: spellbook.map((s) => s.id), mana: 1e4, maxMana: 1e4 }),
    )
  const hero = spawn(0, 0, 'hero')
  game.advance(0.3)
  return {
    game,
    magic,
    hero,
    spawn,
    combat: game.service('combat') as Combat,
    c: (e: Entity) => game.world.need(e, Combatant),
    pos: (e: Entity) => game.world.need(e, Transform).position as Vector3,
  }
}
export type RealWorld = Awaited<ReturnType<typeof realWorld>>
