import '@gf/ai/bosses/samples/the-warden'
import '@gf/ai/enemies/samples/beasts'
import { Combatant, hitSpec } from '@gf/combat'
import { Player, Transform } from '@gf/core'
import { village } from '@gf/rpg/samples/village/index'
import { noiseSource } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { defineGame, type GameDef, headless, type Kit } from '../src/index.ts'
import { type Bot, playScenario } from '../src/playtest.ts'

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

  it('keeps everyone on the ground, near the player and as far off as anyone lives', async () => {
    kit = await headless(def())
    const { game } = kit
    await settle(kit, 2)
    const p = game.world.need(kit.player!, Transform).position
    const { life } = game.service('ai')
    const away = [20, 60, 90, 120, 160, 400]
    const people = away.map((d, i) => {
      const [x, z] = [p.x + Math.cos(i) * d, p.z + Math.sin(i) * d]
      return life.settle('villager', new Vector3(x, kit.land.heightAt(x, z), z))
    })
    // Long enough to fall for hundreds of meters.
    await settle(kit, 15)
    people.forEach((e, i) => {
      const at = game.world.need(e, Transform).position
      expect(Math.abs(at.y - kit.land.heightAt(at.x, at.z)), `${away[i]} m away`).toBeLessThan(0.5)
    })
  })

  it('has bots that notice when someone falls out of the world', async () => {
    kit = await headless(def())
    const { game } = kit
    await settle(kit, 1)
    const p = game.world.need(kit.player!, Transform).position
    const e = game.service('ai').life.settle('villager', p.clone().add(new Vector3(3, 0, 0)), { name: 'Tilda' })
    game.advance(0.1)
    const below = game.world.need(e, Transform).position
    game.system('fixed', 999, 'pull', () => void below.setY(-300))
    const report = await playScenario(game, { name: 'watch', about: '', run: (bot) => bot.wait(3) })
    expect(report.findings.map((f) => f.what)).toEqual(['Tilda fell through the world'])
  })

  it('has bots that leave the time for a picture out of the slowest step', async () => {
    kit = await headless(def())
    await settle(kit, 1)
    const run = async (bot: Bot) => {
      await bot.wait(3.5)
      await bot.shot('slow')
      await bot.wait(0.2)
    }
    const onShot = () => new Promise<void>((done) => setTimeout(done, 1500))
    const { stats } = await playScenario(kit.game, { name: 'watch', about: '', run }, { onShot })
    expect(stats.worstStepMs).toBeGreaterThan(0)
    expect(stats.worstStepMs).toBeLessThan(1500)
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
