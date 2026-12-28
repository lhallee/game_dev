import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { GroundField } from '@gf/render'
import { Vector3 } from 'three'
import type * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { strobes, watchLight } from '../../vfx/test/flashes.ts'
import { drawn } from '../../vfx/test/stage.ts'
import { spellbook } from '../src/book/index.ts'
import { Caster, castTime, magicModule } from '../src/index.ts'

/** Cast every spell on a stage with a pretend screen, and list the ones that flash like a strobe. */
async function strobing(calm: boolean): Promise<string[]> {
  const { game, vfx, scene } = await drawn()
  const render = game.service('render')
  const ground = new GroundField(render.environment)
  ground._update(0, 0, game.origin)
  Object.assign(render, { ground, add: (m: THREE.Object3D) => scene.add(m), remove: (m: THREE.Object3D) => scene.remove(m) })
  render.fx.flashes = !calm
  await game.use(
    physicsModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
    magicModule({ ground: () => ({ height: 0, fuel: 0.2, water: false }) }),
  )
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [150, 1, 150] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'grass' })
  const magic = game.service('magic')
  const spawn = (x: number, z: number, team: string) =>
    game.world.spawn(
      at(x, 0, z),
      Motor(),
      Combatant({ team, hp: 1e6, maxHp: 1e6 }),
      Fighter({ weapons: ['longsword'] }),
      Caster({ spells: spellbook.map((s) => s.id), mana: 1e6, maxMana: 1e6 }),
    )
  const hero = spawn(0, 0, 'hero')
  spawn(0, -14, 'foe')
  spawn(3, -13, 'foe')
  const out: string[] = []
  for (const s of spellbook) {
    game.advance(0.2)
    vfx.clear()
    if (!magic.cast(hero, s.id, { point: new Vector3(0, 0, -14), direction: new Vector3(0, 0, -1) })) {
      out.push(`${s.id} can't be cast: ${magic.why(hero, s.id)}`)
      continue
    }
    const before = watchLight(game, vfx, castTime(s))
    magic.release(hero)
    const after = watchLight(game, vfx, 3)
    if (strobes(before) || strobes(after)) out.push(`${s.id} ${JSON.stringify(before)} ${JSON.stringify(after)}`)
    magic.interrupt(hero)
  }
  game.dispose()
  return out
}

describe('for players who asked for fewer flashes', { timeout: 120_000 }, () => {
  it('no spell makes light jump up and down more than three times a second', async () => {
    expect((await strobing(false)).length).toBeGreaterThan(2)
    expect(await strobing(true)).toEqual([])
  })
})
