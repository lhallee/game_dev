import '@gf/ai/bosses/samples'
import '@gf/ai/enemies/samples'
import { Combatant } from '@gf/combat'
import { Transform } from '@gf/core'
import { village } from '@gf/rpg/samples/village/index'
import { complete, runCommand } from '@gf/ui/dev/commands'
import { noiseSource } from '@gf/world'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineGame, headless, type Kit } from '../src/index.ts'

let kit: Kit
beforeAll(async () => {
  kit = await headless(
    defineGame({
      id: 'console',
      title: 'Console',
      world: { land: noiseSource({ preset: 'plains', seed: 3 }), hour: 8, towns: false },
      content: village,
      without: ['plants', 'destruction'],
    }),
  )
}, 60_000)
afterAll(() => kit?.game.dispose())

const run = async (line: string) => (await runCommand(kit.game.service('ui'), line)).text
const me = () => kit.game.world.need(kit.player!, Transform).position

describe('the developer console', () => {
  it('moves the player, and says where they are', async () => {
    const { places } = kit.game.service('story')
    const far = kit.game.service('story').content.all('place')[2]
    expect(await run(`go ${far.id}`)).toBe(`You are at ${far.id}`)
    const at = places.standAt(far.id)
    expect(Math.hypot(me().x - at.x, me().z - at.z)).toBeLessThan(1)
    expect(await run('where')).toContain(`at: [${Math.round(at.x)}, ${Math.round(at.z)}]`)
    await run('go 120 -40')
    expect([Math.round(me().x), Math.round(me().z)]).toEqual([120, -40])
  })

  it('answers a misspelled name with a suggestion', async () => {
    expect(await run('spawn raidr')).toContain('Did you mean "raider"')
    expect(await run('go')).toContain('Say which place')
  })

  it('puts enemies in front of the player and takes them away', async () => {
    await run('spawn raider 3')
    kit.game.advance(0.1)
    const combat = kit.game.service('combat')
    const foes = () => combat.near(me(), 60, (e) => combat.hostile(kit.player!, e) && !kit.game.world.need(e, Combatant).dead)
    expect(foes()).toHaveLength(3)
    const forward = kit.ahead(1).sub(me())
    for (const e of foes()) {
      const p = kit.game.world.need(e, Transform).position
      expect((p.x - me().x) * forward.x + (p.z - me().z) * forward.z).toBeGreaterThan(5)
    }
    expect(await run('win')).toBe('Struck 3')
    expect(foes()).toHaveLength(0)
  })

  it('wins a boss fight at once, whatever phase it is in', async () => {
    await run('fight the-warden')
    kit.game.advance(1)
    const [fight] = kit.game.service('ai').fights
    expect(fight.state).not.toBe('won')
    expect(await run('win')).toBe('Struck 1')
    kit.game.advance(6)
    expect(fight.state).toBe('won')
    fight.dispose()
  })

  it('changes the hour, the bag, and the level', async () => {
    expect(await run('hour 21.5')).toBe('Day 1, 21:30')
    const { hero } = kit.game.service('rpg')
    const item = kit.game.service('story').content.all('item')[0].id
    const had = hero.count(item)
    await run(`give ${item} 2`)
    expect(hero.count(item)).toBe(had + 2)
    expect(await run('level 4')).toContain('Level 4')
  })

  it('offers names for Tab', () => {
    const ui = kit.game.service('ui')
    expect(complete(ui, 'spawn raider')).toContain('raider-archer')
    expect(complete(ui, 'fight pale')).toEqual(['pale-fencer'])
  })
})

describe('traveling', () => {
  it('takes as long as the walk, and leaves people where the clock says they are', async () => {
    const { clock, content } = kit.game.service('story')
    await run('go 0 0')
    clock.set(2, 9)
    const far = content.all('place').find((p) => Math.hypot(kit.spot(p.id).x, kit.spot(p.id).z) > 200)!
    const before = clock.total
    expect(await kit.travel(far.id)).toBe(true)
    const walked = Math.hypot(me().x, me().z) / 4500
    expect(clock.total - before).toBeCloseTo(walked, 1)
    expect(kit.state).toBe('playing')
  })

  it('begins again in the middle of the story, as if someone had played up to there', async () => {
    const story = kit.game.service('story')
    const beats = story.content.all('campaign')[0].acts.flatMap((a) => a.chapters.flatMap((c) => c.beats.map((b) => b.id)))
    const goal = beats[Math.floor(beats.length * 0.6)]
    expect(await run(`jump ${goal}`)).not.toContain('went wrong')
    expect(kit.state).toBe('playing')
    expect(story.campaign.is(goal, 'active')).toBe(true)
    expect(story.campaign.is(beats[0], 'done')).toBe(true)
    // Standing where that part begins, not where the story does.
    const { player } = story.places
    expect(Math.hypot(me().x - player.x, me().z - player.z)).toBeLessThan(1)
    expect(await run('story')).toContain(`${goal}: active`)
    expect(await run('jump nowhere')).toContain('nowhere')
  }, 60_000)
})
