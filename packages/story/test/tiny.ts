import {
  changeBond,
  collectContent,
  decide,
  defeat,
  defineBarks,
  defineCampaign,
  defineDialogue,
  defineEncounter,
  defineFaction,
  defineFacts,
  defineNpc,
  definePlace,
  defineQuest,
  defineScene,
  defineSchedule,
  deliver,
  giveItem,
  hasItem,
  oneOf,
  questIs,
  reach,
  Story,
  startQuest,
  talk,
} from '../src/index.ts'

// A story small enough to hold in your head: a lighthouse, its keeper, and a lamp that needs oil.

export const facts = defineFacts({
  'knows-keeper': false,
  oil: 0,
  lamp: oneOf(['dark', 'lit', 'broken']),
  charm: 0,
})
export const island = definePlace({
  id: 'island',
  name: 'The island',
  kind: 'settlement',
  at: [0, 0],
  radius: 100,
  safe: true,
  known: true,
})
export const tower = definePlace({ id: 'tower', name: 'The lighthouse', kind: 'building', within: island, at: [20, 0], radius: 6 })
export const cottage = definePlace({ id: 'cottage', name: 'The cottage', kind: 'building', within: island, at: [-20, 0], radius: 6 })
export const cove = definePlace({ id: 'cove', name: 'Wreck cove', kind: 'wild', at: [500, 0], radius: 30 })

export const islanders = defineFaction({ id: 'islanders', name: 'Islanders', values: { help: 1 } })
export const day = defineSchedule({
  id: 'keeper-day',
  day: [
    [7, 'eat', 'home'],
    [9, 'work', 'work'],
    [22, 'sleep', 'home'],
  ],
})
export const keeper = defineNpc({
  id: 'keeper',
  name: 'Oona',
  title: 'Keeper',
  faction: islanders,
  home: cottage,
  work: tower,
  schedule: day,
})

export const lampQuest = defineQuest({
  id: 'lamp',
  name: 'The Lamp',
  start: 'fetch',
  stages: {
    fetch: {
      journal: 'The lamp is out of oil. There may be some in the wreck.',
      objectives: {
        cove: reach(cove, 'Go to the cove'),
        crabs: defeat('crab', 2, 'Clear the crabs', { optional: true }),
        oil: { kind: 'collect', item: 'oil-can', count: 2, text: 'Find oil' },
      },
      next: 'return',
    },
    return: {
      journal: 'Oona needs the oil.',
      objectives: { give: deliver('oil-can', 2, keeper, 'Bring the oil to Oona') },
      next: 'light',
    },
    light: {
      journal: 'The lamp is ready.',
      objectives: { choice: decide('lamp', 'Decide about the lamp') },
      next: [{ if: facts.is('lamp', 'lit'), go: 'lit' }, 'broken'],
    },
  },
  outcomes: { lit: { journal: 'Ships can see the rocks.', rewards: giveItem('medal') }, broken: { failed: true } },
})

export const keeperTalk = defineDialogue({
  id: 'keeper-talk',
  with: keeper,
  cast: { oona: keeper },
  start: [{ if: questIs(lampQuest, 'available'), go: 'hello' }, { if: questIs(lampQuest, 'light'), go: 'lamp' }, 'busy'],
  nodes: {
    hello: [
      ['oona', 'The lamp is dark.', { mood: 'grim' }],
      ['oona', 'First time in forty years.', { interrupt: { say: 'What does it need?', go: 'need' } }],
      { go: 'need' },
    ],
    need: [
      ['oona', 'Oil. Two cans.'],
      {
        choose: [
          { say: 'I will find some.', do: startQuest(lampQuest) },
          { say: 'You are charming.', check: { stat: 'charm', atLeast: 2 }, pass: 'charmed', fail: 'unmoved' },
          { say: 'Here, take mine.', needs: hasItem('oil-can', 5), go: 'need' },
          { say: 'What happened?', once: true, then: [['oona', 'A storm took the boat.'], { go: 'need' }] },
        ],
      },
    ],
    charmed: [['oona', 'Ha!'], { do: [changeBond(keeper, 10), facts.set('knows-keeper')] }, { go: 'need' }],
    unmoved: [['oona', 'I am not.'], { go: 'need' }],
    lamp: [
      ['oona', 'Will you do it?'],
      {
        choose: [
          { say: 'Light it.', do: facts.set('lamp', 'lit') },
          { say: 'Smash it.', do: facts.set('lamp', 'broken') },
        ],
      },
    ],
    busy: [['oona', ['Well?', 'Any luck?', 'Still dark.']]],
  },
})

export const barks = defineBarks({
  id: 'keeper-barks',
  who: [keeper],
  lines: [
    { on: 'greet', say: ['Morning.', 'You again.'] },
    { on: 'greet', say: 'It shines!', if: facts.is('lamp', 'lit'), priority: 1 },
    { on: 'dusk', say: 'Good to have company.', if: facts.has('knows-keeper') },
    { on: 'dusk', say: 'At least the can is full.', if: facts.atLeast('oil', 2) },
  ],
})
export const opening = defineScene({
  id: 'opening',
  cast: { oona: keeper },
  at: tower,
  cues: [
    { fade: 'in', seconds: 1 },
    ['oona', 'Another dark night.'],
    { do: facts.add('oil') },
    { move: 'oona', to: cottage },
    { fade: 'out', seconds: 2 },
  ],
})
export const crabs = defineEncounter({ id: 'crabs', at: cove, waves: [{ spawn: { crab: 2 } }, { spawn: { crab: 1 }, when: { left: 1 } }] })
export const campaign = defineCampaign({
  id: 'lighthouse',
  name: 'The Lighthouse',
  begin: { place: island, hour: 10 },
  acts: [
    {
      id: 'act',
      chapters: [
        {
          id: 'chapter',
          beats: [
            { id: 'open', scene: opening },
            { id: 'help', until: questIs(lampQuest, 'ended') },
          ],
        },
      ],
    },
  ],
  endings: [
    { id: 'light', name: 'Light', if: facts.is('lamp', 'lit') },
    { id: 'dark', name: 'Dark' },
  ],
})

export const all = { facts, island, tower, cottage, cove, islanders, day, keeper, lampQuest, keeperTalk, barks, opening, crabs, campaign }
export const tiny = () => collectContent(all)
export const newStory = (seed: number | string = 1) => new Story({ content: tiny(), seed })
export { talk }
