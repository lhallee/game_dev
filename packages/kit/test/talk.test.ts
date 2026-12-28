import { collectContent, defineCampaign, definePlace, defineScene } from '@gf/story'
import { noiseSource } from '@gf/world'
import { describe, expect, it } from 'vitest'
import { defineGame, headless } from '../src/index.ts'

const field = definePlace({ id: 'talk-field', name: 'The Field', at: [0, 0], radius: 8 })
const opening = defineScene({
  id: 'talk-opening',
  cast: {},
  cues: [{ title: 'Morning', subtitle: 'Of the first day', seconds: 2 }, { wait: 4 }, { title: 'Noon', seconds: 6 }, { wait: 1 }],
})
const campaign = defineCampaign({
  id: 'talk-main',
  name: 'Cards',
  begin: { place: field },
  acts: [
    {
      id: 'one',
      name: 'One',
      chapters: [
        { id: 'first', name: 'First', beats: [{ id: 'opening', scene: opening }] },
        {
          id: 'second',
          name: 'Second',
          card: { title: 'The Second Chapter' },
          beats: [{ id: 'wait', until: { not: { all: [] } } as never }],
        },
      ],
    },
  ],
  endings: [{ id: 'talk-end', name: 'The End' }],
})

const last = defineScene({ id: 'talk-last', cast: {}, cues: [{ wait: 1 }, { fade: 'out', seconds: 1 }, { wait: 1.2 }] })
const short = defineCampaign({
  id: 'talk-short',
  name: 'Short',
  begin: { place: field },
  acts: [{ id: 'one', name: 'One', chapters: [{ id: 'only', name: 'Only', beats: [{ id: 'opening', scene: opening }] }] }],
  endings: [{ id: 'talk-end', name: 'The End', scene: last }],
})

describe('the last scene', () => {
  it('goes from black to the ending’s own screen, without a look at the game in between', async () => {
    const kit = await headless(
      defineGame({
        id: 'curtain',
        title: 'Curtain',
        world: { land: noiseSource({ preset: 'plains', seed: 1 }), start: 'talk-field', towns: false, plants: false },
        content: collectContent({ field, opening, last, short }),
        without: ['magic', 'rpg', 'ai', 'audio', 'destruction', 'footprints'],
      }),
    )
    const { game } = kit
    const { screens, hud } = game.service('ui')
    const seesPlay = () => screens.hudVisible.value && hud.shown.value
    const top = () => screens.top.value?.def.id
    let ended = false
    game.events.on('story:scene', ({ scene, change }) => {
      if (scene === last.id && change === 'start') ended = true
    })
    const seen = new Set<string>()
    for (let i = 0; i < 400 && top() !== 'victory'; i++) {
      game.advance(0.1)
      await new Promise((r) => setTimeout(r))
      if (ended) seen.add(`${top() ?? 'no screen'}${seesPlay() ? ', and the game' : ''}`)
    }
    expect([...seen]).toEqual(['cutscene', 'no screen', 'victory'])
    expect(kit.state).toBe('over')

    await kit.newGame()
    expect(hud.shown.value).toBe(true)
    game.dispose()
  })
})

describe('title cards', () => {
  it('stay as long as their scene says, and a chapter waits until the scene is over', async () => {
    const kit = await headless(
      defineGame({
        id: 'cards',
        title: 'Cards',
        world: { land: noiseSource({ preset: 'plains', seed: 1 }), start: 'talk-field', towns: false, plants: false },
        content: collectContent({ field, opening, campaign }),
        without: ['magic', 'rpg', 'ai', 'audio', 'destruction', 'footprints'],
      }),
    )
    const { game } = kit
    const { screens } = game.service('ui')
    const card = () => screens.list.value.find((s) => s.def.id === 'chapter' && !s.leaving)?.props.title
    const seen: [number, string | undefined][] = []
    for (let i = 0; i < 150; i++) {
      if (seen.at(-1)?.[1] !== card() || !seen.length) seen.push([i / 10, card() as string | undefined])
      game.advance(0.1)
      // Screens tell whoever opened them that they closed, and that takes a moment.
      await Promise.resolve()
    }
    const titles = seen.map(([, title]) => title).filter(Boolean)
    expect(titles).toEqual(['Morning', 'Noon', 'The Second Chapter'])
    const start = (title: string) => seen.findIndex(([, t]) => t === title)
    const lasted = (title: string) => (seen[start(title) + 1]?.[0] ?? Number.POSITIVE_INFINITY) - seen[start(title)][0]
    expect(lasted('Morning')).toBeCloseTo(2, 0)
    expect(seen[start('The Second Chapter')][0]).toBeGreaterThan(5.5)
    game.dispose()
  })
})
