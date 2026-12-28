import { describe, expect, test } from 'vitest'
import {
  type Condition,
  chance,
  collect,
  collectContent,
  commitDeed,
  completeObjective,
  defineBarks,
  defineCampaign,
  defineCodex,
  defineDeed,
  defineDialogue,
  defineEncounter,
  defineFacts,
  defineNpc,
  definePlace,
  defineQuest,
  defineRoute,
  defineRun,
  defineScene,
  deliver,
  dialogueGraph,
  during,
  extractStrings,
  formatIssues,
  formatSimulation,
  hasItem,
  hasSeen,
  hasWon,
  knowsOf,
  not,
  objectiveDone,
  oneOf,
  playScene,
  questGraph,
  questIs,
  reach,
  sayBark,
  sendSignal,
  signal,
  simulateStory,
  startFight,
  startQuest,
  startRun,
  storyMap,
  talk,
  until,
  validateContent,
} from '../src/index.ts'
import { all, campaign, facts, keeper, keeperTalk, lampQuest, tiny, tower } from './tiny.ts'

const problems = (...content: unknown[]) => validateContent(collectContent(...content)).map((i) => `${i.level} ${i.path}: ${i.message}`)
/** The tiny story with some of it replaced or added. */
const changed = (extra: object) => ({ ...all, ...extra })

test('a sound story has nothing to report', () => {
  const issues = validateContent(tiny())
  expect(formatIssues(issues)).toBe('No problems found.')
})

describe('mistakes are found before anyone plays', () => {
  test('remarks for a moment that never comes', () => {
    const remarks = defineBarks({
      id: 'remarks',
      who: 'anyone',
      lines: [
        { on: 'greet', say: 'Morning.' },
        { on: 'victroy', say: 'We won!' },
        { on: 'high-tide', say: 'Up it comes.' },
        { on: 'low-tide', say: 'Out it goes.' },
      ],
    })
    const tide = defineScene({ id: 'tide', cast: {}, cues: [{ do: sayBark(keeper, 'high-tide') }] })
    const found = problems(changed({ remarks, tide })).filter((p) => p.includes('bark set'))
    expect(found).toEqual([
      'warning bark set remarks > line 2: Nobody speaks up on "victroy" by themselves. Did you mean "victory"?',
      `warning bark set remarks > line 4: Nobody speaks up on "low-tide" by themselves. Trigger it with \`sayBark\`, or if code does, say so with content.fromCode('moment', 'low-tide').`,
    ])
  })

  test('misspelled ids, with a guess at what was meant', () => {
    const talkTo = defineDialogue({
      id: 'extra',
      with: 'keper',
      cast: { oona: keeper },
      nodes: {
        a: [
          ['oona', 'Hm.', { do: [startQuest('lmap'), facts.set('knows-keeper')] }],
          { if: questIs('lamp', 'fetching'), then: [['oona', 'Well?']] },
          { if: hasSeen('keeper-talk/hallo'), then: [] },
        ],
      },
    })
    expect(problems(changed({ talkTo }))).toEqual([
      'error dialogue extra: No person has the id "keper". Did you mean "keeper"?',
      expect.stringMatching(/^error dialogue extra > a > .*: No quest has the id "lmap"\. Did you mean "lamp"\?$/),
      expect.stringMatching(
        /^error dialogue extra > a > .*: No quest state, stage, or outcome has the id "lamp\/fetching"\. Did you mean "lamp\/fetch"\?$/,
      ),
      expect.stringMatching(
        /^error dialogue extra > a > .*: No dialogue or node has the id "keeper-talk\/hallo"\. Did you mean "keeper-talk\/hello"\?$/,
      ),
    ])
  })

  test('two things with one id', () => {
    const twin = definePlace({ id: 'tower', name: 'Another tower', at: [0, 0], radius: 5 })
    expect(problems(changed({ twin }))).toEqual([
      'error place tower: Two place definitions use the id "tower". Only the first counts. Rename one.',
    ])
  })

  test('dialogue nobody can reach', () => {
    const a = defineDialogue({ id: 'lost', cast: { oona: keeper }, nodes: { x: [['oona', 'Hello?']] } })
    const b = defineDialogue({
      id: 'maze',
      with: keeper,
      cast: { oona: keeper },
      nodes: {
        door: [
          {
            choose: [
              { say: 'In', go: 'hall' },
              { say: 'Up', if: hasSeen('maze', 'attic'), go: 'attic' },
            ],
          },
        ],
        hall: [['oona', 'The hall.']],
        attic: [['oona', 'The attic.']],
        cellar: [['oona', 'The cellar.']],
      },
    })
    const found = problems(changed({ a, b }))
    expect(found).toEqual([
      expect.stringMatching(
        /^warning dialogue maze > door > .*: This can never be true: seen maze\/attic\. Players can never get to that part\.$/,
      ),
      'warning dialogue lost: Nothing opens this dialogue. Give it `with: someone`, make it `ambient`, or start it with `startTalk(...)`.',
      'warning dialogue maze > attic: Players can never get here, because every way in depends on something that can’t happen.',
      'warning dialogue maze > cellar: Nothing leads to this node.',
    ])
  })

  test('conditions that can never hold', () => {
    const lost = defineQuest({
      id: 'lost',
      name: 'Lost',
      start: 'a',
      stages: { a: { journal: '', objectives: { x: talk(keeper, '') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const book = defineFacts({ tide: oneOf(['low', 'high']), rope: 0 })
    const ghost = defineDeed({ id: 'ghost', name: 'You laid a ghost', tags: { help: 1 }, fame: 1 })
    const brawl = defineEncounter({ id: 'brawl', at: tower, trigger: 'manual', waves: [{ spawn: { crab: 1 } }] })
    const wants = [
      book.is('tide', 'high'),
      [book.atLeast('rope', 3), book.below('rope', 2)],
      during(4, 4),
      knowsOf(keeper, ghost),
      hasWon(brawl),
      objectiveDone(lost, 'a', 'x'),
      not(facts.isNot('lamp', 'flooded' as never)),
    ]
    const talkTo = defineDialogue({
      id: 'extra',
      with: keeper,
      cast: { oona: keeper },
      nodes: { a: [...wants.map((w) => ({ if: w, then: [['oona', '...']] as const })), ['oona', 'Bye.', { do: book.add('rope') }]] },
    } as never)
    const found = validateContent(collectContent(changed({ lost, book, ghost, brawl, talkTo })))
    const never = found.filter((i) => i.message.startsWith('This can never')).map((i) => i.message)
    expect(never).toEqual([
      `This can never be true: tide is high. Nothing sets "tide" that way. If code does, say so with content.fromCode('fact', 'tide').`,
      'This can never be true: rope is at least 3 and not (rope is at least 2). Its parts contradict each other.',
      'This can never be true: between 4:00 and 4:00.',
      'This can never be true: "keeper" has heard: "ghost". The player can never do that.',
      'This can never be true: won "brawl". Nothing starts that fight.',
      'This can never be true: objective lost/a/x is done. The quest never gets there, or the objective can’t be finished.',
      "This can never be true: not (lamp isn't flooded). The opposite always holds.",
    ])
  })

  test('quests that never start, never end, or ask for the impossible', () => {
    const base = { name: '', outcomes: { ok: {}, bad: { failed: true } } } as const
    const shy = defineQuest({
      ...base,
      id: 'shy',
      start: 'a',
      stages: { a: { journal: '', objectives: { x: talk(keeper, '') }, next: 'ok' } },
    } as never)
    const stuck = defineQuest({
      ...base,
      id: 'stuck',
      auto: true,
      start: 'a',
      stages: {
        a: {
          journal: '',
          objectives: { x: talk(keeper, ''), bell: signal('bell', 1, ''), later: until(questIs('shy', 'done'), '') },
          next: 'b',
        },
        b: { journal: '', objectives: { y: talk(keeper, '') }, next: 'ok' },
      },
    } as never)
    expect(problems(changed({ shy, stuck }))).toEqual([
      expect.stringMatching(/^error quest stuck > stage a > later: This can never be true: "shy" is done\. The quest never gets there\.$/),
      'error quest shy: Nothing starts this quest. Add `do: startQuest(...)` to a dialogue choice, or set `auto: true`.',
      "error quest stuck > stage a > bell: This objective can never be finished. Nothing sends the signal \"bell\". If code does, say so with content.fromCode('signal', 'bell').",
      'error quest stuck > stage a > later: This objective can never be finished. What it waits for can never happen.',
      'error quest stuck: This quest can never end.',
      'warning quest stuck > stage b: The quest never gets to this stage.',
    ])
    // Saying what code does clears it up.
    const told = collectContent(
      changed({
        stuck: defineQuest({
          ...base,
          id: 'stuck',
          auto: true,
          start: 'a',
          stages: { a: { journal: '', objectives: { bell: signal('bell', 1, '') }, next: 'ok' } },
          outcomes: { ok: {} },
        } as never),
      }),
    )
    expect(validateContent(told)).toHaveLength(2)
    expect(validateContent(told.fromCode('signal', 'bell'))).toEqual([])
  })

  test('nothing is blamed for what an effect elsewhere completes', () => {
    const q = defineQuest({
      id: 'q',
      name: '',
      auto: true,
      start: 'a',
      stages: { a: { journal: '', objectives: { bell: signal('bell', 1, '') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const talkTo = defineDialogue({
      id: 'extra',
      with: keeper,
      cast: { oona: keeper },
      nodes: { a: [['oona', 'I rang it.', { do: completeObjective(q, 'a', 'bell') }]] },
    })
    expect(problems(changed({ q, talkTo }))).toEqual([])
  })

  test('things nobody will ever come across', () => {
    const scene = defineScene({ id: 'unseen', cast: {}, cues: [{ wait: 1 }] })
    const reachesScene = defineScene({ id: 'nested', cast: {}, cues: [{ wait: 1 }, { do: playScene('deeper') }] })
    const deeper = defineScene({ id: 'deeper', cast: {}, cues: [{ wait: 1 }] })
    const page = defineCodex({ id: 'page', title: 'Page', category: 'A', text: 'x' })
    const deed = defineDeed({ id: 'dance', name: 'You danced', tags: { help: 1 }, fame: 0.1 })
    const route = defineRoute({
      id: 'path',
      name: 'Path',
      path: [
        [0, 0],
        [10, 0],
      ],
    })
    const dive = defineRun({ id: 'dive', name: 'Dive', length: 2, rooms: { a: { kind: 'fight', spawn: { crab: 1 } } } })
    const book = defineFacts({ idle: 0 })
    const found = problems(changed({ scene, reachesScene, deeper, page, deed, route, dive, book })).map((p) => p.split('. ')[0])
    expect(found.sort()).toEqual([
      'warning codex entry page: Nothing unlocks this entry',
      'warning deed dance: The player can never do this',
      'warning facts > idle: Nothing uses this fact.',
      'warning route path: Nobody travels this route',
      'warning run dive: Nothing begins this run',
      // Only played by a scene that never plays.
      'warning scene deeper: Nothing plays this scene.',
      'warning scene nested: Nothing plays this scene.',
      'warning scene unseen: Nothing plays this scene.',
    ])
    const talkTo = defineDialogue({
      id: 'extra',
      with: keeper,
      cast: { oona: keeper },
      nodes: { a: [['oona', 'Go.', { do: [playScene('nested'), startRun(dive), commitDeed(deed)] }]] },
    })
    expect(problems(changed({ reachesScene, deeper, dive, deed, talkTo }))).toEqual([])
  })

  test('trouble in the shape of a campaign or a run', () => {
    const bent = defineCampaign({
      id: 'bent',
      name: 'Bent',
      acts: [{ id: 'one', chapters: [{ id: 'one', need: 3, beats: [{ id: 'x', scene: 'openning' }] }] }],
      endings: [
        { id: 'first', name: 'First' },
        { id: 'second', name: 'Second', if: facts.is('lamp', 'lit') },
      ],
    })
    const dive = defineRun({
      id: 'dive',
      name: '',
      length: 3,
      rooms: { a: { kind: 'fight', spawn: { crab: 1 }, depth: [1, 2] }, b: { kind: 'rest', most: 1 } },
      fixed: { 9: 'a' },
    })
    const found = problems({ ...all, campaign: bent, dive }).filter((x) => /campaign|run/.test(x))
    expect(found).toEqual([
      'error campaign bent > act one > chapter one: Another part of this campaign is also called "one". Give each its own id.',
      'error campaign bent > act one > chapter one: This needs 3 parts finished but only has 1 (1 required).',
      'error campaign bent > ending first: This ending always fits, so the ones after it can never happen. Move it to the end.',
      'error run dive: Nothing is certain to be available at depth 3, so a run could get stuck there. Add a room without `if` or `most` that covers it.',
      'error campaign bent > act one > chapter one > beat x: No scene has the id "openning". Did you mean "opening"?',
      "warning campaign bent > act one > chapter one: `need` only matters with order: 'free'.",
      'warning campaign bent > endings: The last ending has a condition. If no ending fits, the story stops without one. Leave the last one open.',
      expect.stringContaining('run dive: Nothing begins this run.'),
    ])
  })

  test('requirements that rule each other out', () => {
    const says = (c: Condition) =>
      problems(
        changed({ x: defineDialogue({ id: 'x', with: keeper, cast: { oona: keeper }, nodes: { a: [{ if: c, then: [['oona', '!']] }] } }) }),
      ).length
    expect([facts.has('oil'), not(facts.has('oil'))].map(says)).toEqual([0, 0])
    expect(says([facts.has('oil'), not(facts.has('oil'))])).toBe(1)
    expect(says([facts.is('lamp', 'lit'), facts.is('lamp', 'dark')])).toBe(1)
    expect(says([during(6, 9), not(during(6, 9))])).toBe(1)
    expect(says([chance(0.5), not(chance(0.5))])).toBe(0)
  })

  test('small slips', () => {
    const c = defineDialogue({ id: 'slip', with: keeper, cast: { oona: keeper }, nodes: { a: [['oona', 'You owe {oill}.'], { go: 'a' }] } })
    expect(problems(changed({ c })).at(-1)).toMatch(/"\{oill\}" isn't a fact, a name, or \{player\}, so players will see it as written\.$/)
  })
})

describe('translations', () => {
  test('are extracted with stable keys and checked for gaps', () => {
    const strings = extractStrings(tiny())
    expect(strings['quest.lamp.name']).toBe('The Lamp')
    expect(strings['person.keeper.title']).toBe('Keeper')
    expect(Object.values(strings)).toContain('The lamp is dark.')
    const de = Object.fromEntries(Object.keys(strings).map((k) => [k, 'x']))
    expect(validateContent(tiny(), { languages: { de } })).toEqual([])
    delete de['quest.lamp.name']
    de['quest.old.name'] = 'Alt'
    expect(formatIssues(validateContent(tiny(), { languages: { de } }))).toBe(
      [
        'de',
        '  warning  quest.lamp.name: Not translated: "The Lamp"',
        '  warning  quest.old.name: Nothing uses this translation anymore. The original text has probably changed.',
        '',
        '0 errors and 2 warnings.',
      ].join('\n'),
    )
  })
})

describe('diagrams', () => {
  test('show a dialogue, a quest, and a whole story', () => {
    const d = dialogueGraph(keeperTalk)
    expect(d.split('\n')[0]).toBe('flowchart TD')
    expect(d).toContain('n_need["need<br/>Oil. Two cans."]')
    expect(d).toMatch(/n_need -->\|"You are charming\..*"\| n_charmed/)
    const q = questGraph(lampQuest)
    expect(q).toContain('n_fetch["fetch<br/>- Go to the cove<br/>- Clear the crabs (optional)<br/>- Find oil"]')
    expect(q).toContain('n_light -->|"lamp is lit"| n_lit')
    expect(q).toContain('n_broken(["broken (failed)"])')
    const map = storyMap(tiny())
    expect(map.match(/```mermaid/g)).toHaveLength(3)
    // Every node a line points to has been declared.
    for (const graph of map
      .split('```mermaid\n')
      .slice(1)
      .map((g) => g.split('\n```')[0])) {
      const declared = new Set([...graph.matchAll(/^\s*(\w+)[[({]/gm)].map((m) => m[1]))
      declared.add('start')
      for (const [, from, to] of graph.matchAll(/^\s*(\w+) -.*?->(?:\|"[^"]*"\|)? (\w+)$/gm))
        for (const n of [from, to]) expect(declared, `${n} in\n${graph}`).toContain(n)
    }
  })
})

describe('the simulator', () => {
  test('plays a sound story to all its endings', () => {
    const r = simulateStory(tiny(), { runs: 6 })
    expect(r.playthroughs).toBe(18)
    expect(r.deadEnds).toEqual([])
    expect(r.errors).toEqual([])
    expect(r.unfinished).toBe(0)
    expect(r.endings.light).toBeGreaterThan(0)
    expect(r.endings.dark).toBeGreaterThan(0)
    expect(r.unseen.outcomes).toEqual([])
    expect(formatSimulation(r)).toContain('No dead ends found.')
  })

  test('plays on real ground, where places have a latitude and a longitude', () => {
    const at = [
      { lat: 62.1, lon: 7.2 },
      { lat: 62.11, lon: 7.22 },
    ]
    const [home, peak] = at.map((at, i) => definePlace({ id: ['home', 'peak'][i], name: 'P', at, radius: 30 }))
    const climb = defineQuest({
      id: 'climb',
      name: 'Climb',
      start: 'a',
      stages: { a: { journal: 'A', objectives: { x: reach(peak, 'Go up') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const campaign = defineCampaign({
      id: 'c',
      name: 'C',
      begin: { place: home },
      acts: [
        {
          id: 'a1',
          name: 'A',
          chapters: [{ id: 'c1', name: 'C', beats: [{ id: 'up', enter: startQuest(climb), until: questIs(climb, 'done') }] }],
        },
      ],
      endings: [{ id: 'top', name: 'Top', if: questIs(climb, 'done') }],
    })
    const r = simulateStory(collectContent({ home, peak, climb, campaign }), { runs: 3 })
    expect(r.errors).toEqual([])
    expect(r.endings.top).toBe(9)
  })

  test('gives the same answer every time', () => {
    expect(simulateStory(tiny(), { runs: 3 })).toEqual(simulateStory(tiny(), { runs: 3 }))
  })

  test('finds a fight that can be won before the quest asks for it to be watched', () => {
    // The quest listens for a signal that only the end of the fight sends, and nobody can win it twice.
    const field = definePlace({ id: 'field', name: 'Field', at: [0, 0], radius: 10 })
    const lair = definePlace({ id: 'lair', name: 'Lair', at: [200, 0], radius: 10 })
    const beast = defineEncounter({ id: 'beast', at: lair, waves: [{ spawn: { beast: 1 } }], rewards: sendSignal('roar') })
    const hunt = defineQuest({
      id: 'hunt',
      name: 'Hunt',
      start: 'a',
      stages: {
        a: { journal: 'A', objectives: { x: reach(field, 'Go back to the field') }, next: 'b' },
        b: { journal: 'B', objectives: { x: signal('roar', 1, 'Hear it') }, next: 'ok' },
      },
      outcomes: { ok: {} },
    })
    const campaign = defineCampaign({
      id: 'c',
      name: 'C',
      begin: { place: lair },
      acts: [
        {
          id: 'a1',
          name: 'A',
          chapters: [{ id: 'c1', name: 'C', beats: [{ id: 'go', enter: startQuest(hunt), until: questIs(hunt, 'done') }] }],
        },
      ],
      endings: [{ id: 'end', name: 'End', if: questIs(hunt, 'done') }],
    })
    const r = simulateStory(collectContent({ field, lair, beast, hunt, campaign }), { runs: 6 })
    expect(r.deadEnds.length).toBeGreaterThan(0)
  })

  // The validator can't see this one: every step is possible on its own, but one choice closes the only way on.
  const trap = () => {
    const ford = definePlace({ id: 'ford', name: 'Ford', at: [0, 0], radius: 20 })
    const pim = defineNpc({ id: 'pim', name: 'Pim', home: ford })
    const f = defineFacts({ insulted: false })
    const q = defineQuest({
      id: 'crossing',
      name: 'The crossing',
      auto: true,
      start: 'pay',
      stages: {
        pay: {
          journal: 'Pim wants a coin.',
          objectives: { coin: collect('coin', 1, 'Get a coin'), pim: deliver('coin', 1, pim, 'Pay Pim') },
          next: 'ok',
        },
      },
      outcomes: { ok: {} },
    })
    const chat = defineDialogue({
      id: 'pim-talk',
      with: pim,
      if: not(f.has('insulted')),
      cast: { pim },
      nodes: {
        a: [
          ['pim', 'A coin to cross.'],
          { choose: [{ say: 'Here.', needs: hasItem('coin') }, { say: 'Thief!', do: f.set('insulted') }, { say: 'Later.' }] },
        ],
      },
    })
    const tale = defineCampaign({
      id: 'tale',
      name: 'Tale',
      acts: [{ id: 'act', chapters: [{ id: 'ch', beats: [{ id: 'cross', until: questIs(q, 'done') }] }] }],
      endings: [{ id: 'over', name: 'Over' }],
    })
    return { content: collectContent({ ford, pim, f, q, chat, tale }) }
  }
  test('finds a dead end, and says how the player got there', () => {
    const { content } = trap()
    expect(validateContent(content)).toEqual([])
    const r = simulateStory(content, { runs: 10 })
    expect(r.endings.over).toBeGreaterThan(0)
    expect(r.deadEnds).toHaveLength(1)
    const [end] = r.deadEnds
    expect(end.waitingFor).toEqual(['beat "cross" waits for "crossing" is done', 'quest "crossing", stage "pay": Pay Pim'])
    // What was tried in vain afterward is left out, so what broke it stands out.
    expect(end.trace).toContain('say "Thief!"')
    expect(end.trace.length).toBeLessThan(6)
    expect(end.triedAfter).toBeGreaterThan(0)
    expect(end.times + r.endings.over + r.unfinished).toBe(r.playthroughs)
    expect(formatSimulation(r)).toMatch(
      /Dead ends\n.*\n.*\n.*\n {4}last actions: .*say "Thief!".*\n {4}then \d+ other things were tried, and nothing helped/,
    )
  })

  test('reports crashes with what led to them', () => {
    const { content } = trap()
    const r = simulateStory(content, {
      runs: 3,
      setup: (s) =>
        s.events.on('story:fact', () => {
          throw new Error('Boom')
        }),
    })
    expect(r.errors).toEqual([{ message: 'Boom', trace: expect.arrayContaining(['say "Thief!"']) }])
  })

  test('plays runs, journeys, and fights too', () => {
    const start = definePlace({ id: 'start', name: 'Start', at: [0, 0], radius: 20 })
    const end = definePlace({ id: 'end', name: 'End', at: [30_000, 0], radius: 50 })
    const road = defineRoute({ id: 'road', name: 'Road', path: [start, end] })
    const dive = defineRun({
      id: 'dive',
      name: 'Dive',
      length: 4,
      rooms: { a: { kind: 'fight', spawn: { bat: 3 } }, b: { kind: 'rest' }, c: { kind: 'boss', spawn: { wyrm: 1 } } },
      fixed: { 4: 'c' },
    })
    const guard = defineEncounter({ id: 'guard', at: end, waves: [{ spawn: { ogre: 1 } }] })
    const tale = defineCampaign({
      id: 'tale',
      name: 'Tale',
      begin: { place: start },
      acts: [
        {
          id: 'act',
          chapters: [
            {
              id: 'ch',
              beats: [
                { id: 'walk', route: road },
                { id: 'fight', encounter: guard },
                { id: 'dive', run: dive },
              ],
            },
          ],
        },
      ],
      endings: [{ id: 'over', name: 'Over' }],
    })
    const r = simulateStory(collectContent({ start, end, road, dive, guard, tale }), { runs: 4 })
    expect(formatSimulation(r)).toContain('over: 12 (100%)')
  })
})

test('campaign ids stay typed', () => {
  expect(campaign.endings[0].id).toBe('light')
  // @ts-expect-error a person isn't a place
  startFight(keeper)
})
