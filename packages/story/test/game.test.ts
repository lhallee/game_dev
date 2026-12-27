import { at, Game, MemoryStorage, Player, Transform, teleport } from '@gf/core'
import { describe, expect, test } from 'vitest'
import {
  Actor,
  collectContent,
  defineFacts,
  definePlace,
  giveItem,
  hasItem,
  Interactable,
  type StoryModuleOptions,
  storyModule,
  takeItem,
} from '../src/index.ts'
import { all, facts, keeper, tiny } from './tiny.ts'

/** A real game with nothing in it but the tiny story and a player. */
const play = async (o: Partial<StoryModuleOptions> = {}, storage = new MemoryStorage()) => {
  const game = new Game({ id: 'tiny', storage })
  await game.use(storyModule({ content: tiny(), ...o }))
  const story = game.service('story')
  const player = game.world.spawn(at(0, 0, 0), Player())
  game.world.flush()
  const goTo = (x: number, z: number) => {
    teleport(game.world.need(player, Transform), x, 0, z)
    game.advance(0.05)
  }
  return { game, story, player, goTo, storage }
}
const near = (x: number, z: number, more: Parameters<typeof Interactable>[0] = {}) =>
  [at(x, 0, z), Interactable({ label: 'Open', ...more })] as const

describe('the story in a game', () => {
  test('begins with the game, puts the player in place, and follows them', async () => {
    const { game, story, player, goTo } = await play()
    expect(story.campaign.current).toBeNull()
    game.events.emit('game:start')
    game.advance(0.1)
    expect(story.campaign.current?.id).toBe('lighthouse')
    expect(story.scenes.playing).toBe('opening')
    story.scenes.skip()
    expect(story.campaign.is('help', 'active')).toBe(true)
    goTo(500, 0)
    expect(story.places.found.has('cove')).toBe(true)
    expect(story.encounters.active).toEqual(['crabs'])
    // Back to the start after a defeat, body and all.
    story.checkpoints.set('island')
    story.checkpoints.respawn()
    expect(game.world.need(player, Transform).position.x).toBe(0)
  })

  test('puts a player who arrives late where they belong', async () => {
    const a = await play()
    a.goTo(500, 0)
    a.game.saves.save('slot')
    const b = await play({}, a.storage)
    b.game.world.destroy(b.player)
    b.game.world.flush()
    b.game.saves.load('slot')
    b.game.advance(0.05)
    const late = b.game.world.spawn(at(3, 0, 4), Player())
    b.game.advance(0.05)
    expect(b.game.world.need(late, Transform).position.x).toBe(500)
    // Only once. After that they go where they like.
    teleport(b.game.world.need(late, Transform), 20, 0, 0)
    b.game.advance(0.05)
    expect(b.game.world.need(late, Transform).position.x).toBe(20)
  })

  test('leaves starting to the game when asked', async () => {
    const { game, story } = await play({ begin: false })
    game.events.emit('game:start')
    game.advance(0.1)
    expect(story.campaign.current).toBeNull()
  })

  test('counts what combat kills', async () => {
    const { game, story, goTo } = await play()
    story.quests.start('lamp')
    goTo(500, 0)
    const crab = game.world.spawn(at(501, 0, 0), Actor({ id: 'crab', encounter: 'crabs' }))
    const oona = game.world.spawn(at(490, 0, 0), Actor({ id: 'keeper' }))
    game.world.flush()
    const death = (entity: number) => game.events.emit('combat:death', { entity, killer: -1 } as never)
    death(crab)
    expect(story.quests.view('lamp').objectives.find((x) => x.id === 'crabs')?.have).toBe(1)
    expect(story.encounters.left('crabs')).toBe(2)
    death(oona)
    expect(story.people.is(keeper, 'dead')).toBe(true)
  })

  test('is saved with everything else, mid-quest', async () => {
    const a = await play()
    a.game.events.emit('game:start')
    a.game.advance(0.1)
    a.story.scenes.skip()
    a.story.quests.start('lamp')
    a.goTo(500, 0)
    a.story.apply(giveItem('oil-can'))
    a.game.saves.save('slot')

    const b = await play({}, a.storage)
    expect(b.game.saves.load('slot')).toBe(true)
    expect(b.story.quests.view('lamp').objectives.map((x) => [x.id, x.have])).toEqual([
      ['cove', 1],
      ['crabs', 0],
      ['oil', 1],
    ])
    expect(b.game.world.need(b.player, Transform).position.x).toBe(500)
    b.game.events.emit('game:start')
    b.game.advance(0.1)
    // The campaign goes on where it was instead of beginning again.
    expect(b.story.scenes.playing).toBeNull()
    expect(b.story.campaign.is('help', 'active')).toBe(true)
    b.story.apply(giveItem('oil-can'))
    expect(b.story.quests.stage('lamp')).toBe('return')

    b.game.saves.reset()
    expect([b.story.campaign.current, b.story.quests.active, b.story.items.count('oil-can')]).toEqual([null, [], 0])
  })

  test('brings older saves up to date, and refuses newer ones', async () => {
    const old = await play()
    old.story.apply(facts.add('oil', 3))
    old.game.saves.save('slot')
    const { facts: _, ...rest } = all
    const renamed = defineFacts({ 'knows-keeper': false, cans: 0, lamp: facts.specs.lamp, charm: 0 })
    const content = collectContent({ ...rest, renamed })
    const now = await play(
      {
        content,
        version: 2,
        migrate: (save, from) => {
          expect(from).toBe(1)
          const { oil, ...others } = save.facts
          return { ...save, facts: { ...others, cans: oil } }
        },
      },
      old.storage,
    )
    now.game.saves.load('slot')
    expect(now.story.facts.num('cans')).toBe(3)
    now.game.saves.save('slot')
    const older = await play({}, old.storage)
    expect(() => older.game.saves.load('slot')).toThrow(
      'This save comes from a newer version of the game (story version 2, and this one is 1).',
    )
  })
})

describe('using things', () => {
  test('picks what the player looks at, within reach', async () => {
    const { game, story, player } = await play()
    const ahead = game.world.spawn(...near(0, -2, { label: 'Ahead' }))
    const beside = game.world.spawn(...near(1.5, 0, { label: 'Beside' }))
    game.world.spawn(...near(0, -9, { label: 'Far' }))
    game.advance(0.05)
    expect(story.interaction.focus).toMatchObject({ entity: ahead, label: 'Ahead', blocked: null, y: 1 })
    // A camera can say where the player looks.
    story.look = () => ({ x: 1, y: 0, z: 0 })
    game.advance(0.05)
    expect(story.interaction.focus?.entity).toBe(beside)
    story.look = () => ({ x: 0, y: 0, z: 1 })
    game.advance(0.05)
    expect(story.interaction.focus).toBeNull()
    expect(player).not.toBe(ahead)
  })

  test('with a tap, on terms, and only once', async () => {
    const { game, story, storage } = await play()
    const chest = near(0, -1.5, { needs: hasItem('key'), do: [takeItem('key'), giveItem('pearl')], once: true, key: 'chest' })
    game.world.spawn(...chest)
    game.advance(0.05)
    const tap = () => {
      game.input.press('interact')
      game.advance(0.05)
      game.input.release('interact')
      game.advance(0.05)
    }
    const refused: string[] = []
    game.events.on('story:refused', (e) => refused.push(e.because))
    expect(story.interaction.focus?.blocked).toBe('Requires key')
    tap()
    expect([refused, story.items.count('pearl')]).toEqual([['Requires key'], 0])
    story.apply(giveItem('key', 2))
    tap()
    tap()
    expect([story.items.count('pearl'), story.items.count('key'), story.interaction.focus]).toEqual([1, 1, null])
    // It stays open in a save.
    game.saves.save('slot')
    const b = await play({}, storage)
    b.game.world.spawn(...chest)
    b.game.saves.load('slot')
    b.game.advance(0.05)
    expect(b.story.interaction.focus).toBeNull()
  })

  test('by holding, which starts over when let go', async () => {
    const { game, story } = await play()
    game.world.spawn(...near(0, -1.5, { hold: 1, do: giveItem('pearl') }))
    game.advance(0.05)
    expect(story.interaction.focus?.needsHold).toBe(true)
    game.input.press('interact')
    game.advance(0.5)
    expect(story.interaction.focus?.held).toBeGreaterThan(0.4)
    game.input.release('interact')
    game.advance(0.5)
    expect(story.interaction.focus?.held).toBe(0)
    game.input.press('interact')
    game.advance(3)
    // One hold, one pearl, however long the button stays down.
    expect(story.items.count('pearl')).toBe(1)
  })

  test('by talking to people, who get a prompt by themselves', async () => {
    const { game, story, goTo } = await play()
    game.world.spawn(at(0, 0, -2), Actor({ id: 'keeper' }))
    game.advance(0.05)
    expect(story.interaction.focus?.label).toBe('Talk to Oona')
    game.input.press('interact')
    game.advance(0.05)
    expect(story.dialogue.view?.line?.text).toBe('The lamp is dark.')
    expect(story.interaction.focus).toBeNull()
    expect(story.people.is(keeper, 'met')).toBe(true)
    goTo(0, 0)
  })
})

test('places by latitude need a world, and say so', async () => {
  const abbey = definePlace({ id: 'abbey', name: 'Abbey', at: { lat: 48, lon: 9 }, radius: 20 })
  const game = new Game({ id: 'far', storage: new MemoryStorage() })
  await game.use(storyModule({ content: collectContent({ abbey }) }))
  game.world.spawn(at(0, 0, 0), Player())
  expect(() => game.advance(0.05)).toThrow('Install the world module before the story, or pass `project` to storyModule.')
})
