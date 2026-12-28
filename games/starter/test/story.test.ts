import { Transform } from '@gf/core'
import { headless, type Kit } from '@gf/kit'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import game from '../src/game.ts'

/** Plays the story from beginning to end without a screen, in seconds instead of minutes. */
describe('The Quiet Bell', () => {
  let kit: Kit
  // Loading takes a few seconds, and much longer when the machine is busy.
  beforeAll(async () => {
    kit = await headless(game)
  }, 120_000)
  afterAll(() => kit.game.dispose())

  const story = () => kit.game.service('story')
  const settle = async (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.5) {
      kit.game.advance(0.5)
      await new Promise((r) => setTimeout(r))
    }
  }
  const go = async (place: string) => {
    const { x, z } = story().places.positionOf(place)
    await kit.land.load(x, z, 40)
    kit.game.service('movement').place(kit.player!, x + 3, kit.land.heightAt(x + 3, z), z)
    await settle(1)
  }

  it('opens with a scene, and then the village is there', async () => {
    expect(story().scenes.playing).toBeTruthy()
    story().scenes.skip()
    await settle(1)
    const at = kit.game.world.need(kit.player!, Transform).position
    expect(Math.abs(at.y - kit.land.heightAt(at.x, at.z))).toBeLessThan(0.3)
    expect(kit.cast.entity('edda')).toBeDefined()
  })

  it('sends the player to Edda, and Edda sends them up the hill', async () => {
    expect(story().quests.markers()[0]?.objective).toBe('edda')
    story().dialogue.talkTo('edda')
    for (let i = 0; i < 20 && !story().dialogue.view?.choices.length; i++) story().dialogue.next()
    story().dialogue.choose(0)
    for (let i = 0; i < 20 && story().dialogue.view; i++) story().dialogue.next()
    expect(story().quests.view('quiet-bell')?.stage).toBe('climb')
  })

  it('meets wolves on the road and the Warden on the hill', async () => {
    await go('old-road')
    await settle(1)
    expect(story().encounters.active).toContain('road-wolves')
    await go('bell-hill')
    await settle(2)
    expect(story().encounters.active).toContain('warden-fight')
  })
})
