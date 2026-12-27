import '@gf/ai/bosses/samples/the-warden'
import '@gf/ai/enemies/samples/beasts'
import { Combatant, hitSpec } from '@gf/combat'
import { Player, Transform } from '@gf/core'
import { village } from '@gf/rpg/samples/village/index'
import { noiseSource } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { defineGame, type GameDef, headless, type Kit } from '../src/index.ts'

const def = (more: Partial<GameDef> = {}): GameDef =>
  defineGame({
    id: 'kit-test',
    title: 'Low Water',
    world: { land: noiseSource({ seed: 3 }), hour: 8 },
    hero: { spells: ['storm-needle', 'still-mirror'], ultimate: 'hollow-star', weapons: ['longsword', 'spear'] },
    content: village,
    ...more,
  })
let kit: Kit
afterEach(() => kit?.game.dispose())

/** Let promises that don't wait for time run. */
const settle = async (k: Kit, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.25) {
    k.game.advance(0.25)
    await new Promise((r) => setTimeout(r))
  }
}

describe('a whole game without a screen', () => {
  it('begins the story with the player standing on the ground', async () => {
    kit = await headless(def())
    const { game } = kit
    expect(kit.state).toBe('playing')
    game.advance(1)
    const p = game.world.need(kit.player!, Transform).position
    expect(Math.abs(p.y - kit.land.heightAt(p.x, p.z))).toBeLessThan(0.3)
    expect(game.service('story').campaign.now().length).toBeGreaterThan(0)
  })

  it('brings the player back to the last checkpoint after a defeat', async () => {
    kit = await headless(def())
    const { game } = kit
    await settle(kit, 1)
    const { menus, screens } = game.service('ui')
    const c = game.world.need(kit.player!, Combatant)
    const at = game.world.need(kit.player!, Transform).position.clone()
    game.service('combat').strike(kit.player!, hitSpec({ damage: 9999, blockable: false, dodgeable: false }), {
      attacker: null,
      at,
      direction: new Vector3(0, 0, 1),
    })
    expect(c.dead).toBe(true)
    await settle(kit, 6)
    expect(kit.state).toBe('fallen')
    expect(screens.isOpen('death')).toBe(true)
    menus.death.actions.choose('retry')
    await settle(kit, 2)
    expect(kit.state).toBe('playing')
    expect(c.dead).toBe(false)
    expect(c.hp).toBe(c.maxHp)
  })

  it('continues a saved game where it was left', async () => {
    kit = await headless(def())
    const { game } = kit
    await settle(kit, 1)
    const at = game.world.need(kit.player!, Transform).position.clone()
    game.service('movement').place(kit.player!, at.x + 6, at.y + 1, at.z + 4, 1)
    await settle(kit, 1)
    const there = game.world.need(kit.player!, Transform).position.clone()
    const meta = kit.saves.save('one')
    expect(meta?.slot).toBe('one')
    await kit.toTitle()
    expect(kit.state).toBe('title')
    expect(kit.player).toBeUndefined()
    expect(await kit.load('one')).toBe(true)
    await settle(kit, 0.5)
    const now = game.world.need(kit.player!, Transform).position
    expect(now.distanceTo(there)).toBeLessThan(0.5)
  })

  it('makes one player, however often a game begins', async () => {
    kit = await headless(def())
    await kit.newGame()
    await kit.newGame()
    let n = 0
    kit.game.world.each([Player], () => n++)
    expect(n).toBe(1)
  })
})
