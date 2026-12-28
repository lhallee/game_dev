import { beforeEach, describe, expect, test } from 'vitest'
import {
  type Content,
  collectContent,
  type DialogueView,
  defineBarks,
  defineDialogue,
  defineFacts,
  defineNpc,
  definePlace,
  during,
  giveItem,
  hasItem,
  not,
  npcIs,
  type SpokenLine,
  Story,
  startTalk,
  textKey,
  weatherIs,
} from '../src/index.ts'
import { cottage, day, facts, island, keeper, keeperTalk, newStory, tower } from './tiny.ts'

const text = (s: Story) => s.dialogue.view?.line?.text
const options = (s: Story) => s.dialogue.view?.choices.map((c) => c.text)
const say = (s: Story, words: string) => {
  const c = s.dialogue.view?.choices.find((x) => x.text === words)
  if (!c) throw new Error(`"${words}" isn't offered. Choices: ${options(s)?.join(' | ')}`)
  s.dialogue.choose(c.index)
}

const inn = definePlace({ id: 'inn', name: 'Inn', at: [0, 0], radius: 10 })
const ada = defineNpc({ id: 'ada', name: 'Ada', title: 'Innkeeper', home: inn, work: inn })
const ben = defineNpc({ id: 'ben', name: 'Ben', home: inn, work: inn })
/** A story with one dialogue in it, already open. */
const open = (nodes: Parameters<typeof defineDialogue>[0]['nodes'], more: object = {}, extra: object = {}, seed = 1) => {
  const talk = defineDialogue({ id: 'chat', with: ada, cast: { ada, ben }, nodes, ...more } as never)
  const s = new Story({ content: collectContent({ inn, ada, ben, talk, ...extra }), seed })
  s.dialogue.start(talk as never)
  return s
}

describe('a conversation', () => {
  let s: Story
  let views: (DialogueView | null)[]
  beforeEach(() => {
    s = newStory()
    views = []
    s.events.on('story:dialogue', (e) => views.push(e.view))
    s.dialogue.talkTo(keeper)
  })

  test('gives the screen everything it needs', () => {
    expect(s.dialogue.view).toMatchObject({
      dialogue: 'keeper-talk',
      node: 'hello',
      with: 'keeper',
      line: { who: 'keeper', name: 'Oona', title: 'Keeper', text: 'The lamp is dark.', mood: 'grim', camera: null },
      choices: [],
      interrupt: null,
    })
    expect(s.dialogue.view?.line?.seconds).toBeGreaterThan(1.2)
    expect(s.busy).toBe(true)
    expect(views).toHaveLength(1)
  })

  test('goes from line to line, and shows choices with the line they answer', () => {
    s.dialogue.next()
    expect(text(s)).toBe('First time in forty years.')
    s.dialogue.next()
    expect(text(s)).toBe('Oil. Two cans.')
    expect(options(s)).toEqual(['I will find some.', 'You are charming.', 'Here, take mine.', 'What happened?'])
    // Nothing happens until the player decides.
    s.dialogue.next()
    expect(text(s)).toBe('Oil. Two cans.')
    say(s, 'I will find some.')
    expect(s.dialogue.active).toBe(false)
    expect(views.at(-1)).toBeNull()
    expect(s.quests.is('lamp', 'active')).toBe(true)
  })

  test('says why a choice is closed, and refuses it', () => {
    s.dialogue.next()
    s.dialogue.next()
    const c = s.dialogue.view?.choices[2]
    expect(c).toMatchObject({ available: false, because: 'Requires 5× oil-can' })
    s.dialogue.choose(2)
    expect(text(s)).toBe('Oil. Two cans.')
    s.apply(giveItem('oil-can', 5))
    s.dialogue.leave()
    s.dialogue.start(keeperTalk, 'need')
    expect(s.dialogue.view?.choices[2]).toMatchObject({ available: true, because: null })
  })

  test('offers some choices only once, and remembers what was picked', () => {
    s.dialogue.start(keeperTalk, 'need')
    s.dialogue.leave()
    say(s, 'What happened?')
    expect(text(s)).toBe('A storm took the boat.')
    s.dialogue.next()
    expect(options(s)).not.toContain('What happened?')
    say(s, 'You are charming.')
    s.dialogue.next()
    expect(s.dialogue.view?.choices.find((c) => c.text === 'You are charming.')?.seen).toBe(true)
  })

  test('lets the player cut in', () => {
    expect(s.dialogue.cutIn()).toBeUndefined()
    expect(text(s)).toBe('The lamp is dark.')
    s.dialogue.next()
    expect(s.dialogue.view?.interrupt).toMatchObject({ text: 'What does it need?', from: 0.15, to: 1 })
    s.dialogue.cutIn()
    expect(text(s)).toBe('Oil. Two cans.')
    expect(s.dialogue.history.map((h) => h.text)).toEqual([
      'The lamp is dark.',
      'First time in forty years.',
      'What does it need?',
      'Oil. Two cans.',
    ])
  })

  test('opens where the story stands', () => {
    s.dialogue.leave()
    s.quests.start('lamp')
    s.dialogue.talkTo(keeper)
    expect(['Well?', 'Any luck?', 'Still dark.']).toContain(text(s))
    s.dialogue.next()
    s.quests.advance('lamp', 'light')
    s.dialogue.talkTo(keeper)
    expect(text(s)).toBe('Will you do it?')
    say(s, 'Light it.')
    expect(s.quests.outcome('lamp')).toBe('lit')
    expect(s.items.count('medal')).toBe(1)
  })
})

describe('checks', () => {
  test('without a roll are certain, and show the odds', () => {
    const s = newStory()
    s.dialogue.start(keeperTalk, 'need')
    expect(s.dialogue.view?.choices[1].check).toEqual({ stat: 'charm', need: 2, have: 0, chance: 0 })
    say(s, 'You are charming.')
    expect(text(s)).toBe('I am not.')
    s.facts.set('charm', 2)
    s.dialogue.next()
    expect(s.dialogue.view?.choices[1].check?.chance).toBe(1)
    say(s, 'You are charming.')
    expect(text(s)).toBe('Ha!')
    s.dialogue.next()
    expect(s.people.bond(keeper)).toBe(10)
  })

  test('with a roll add a die, and match the odds they show', () => {
    const wit = defineFacts({ wit: 3 })
    const nodes = {
      top: [['ada', 'Well?'], { choose: [{ say: 'Try', check: { stat: 'wit', atLeast: 8, roll: 10 }, pass: 'yes', fail: 'no' }] }],
      yes: [['ada', 'Yes'], { go: 'top' }],
      no: [['ada', 'No'], { go: 'top' }],
    }
    const s = open(nodes as never, {}, { wit }, 4)
    // 3 + 5 to 10 passes: six faces out of ten.
    expect(s.dialogue.view?.choices[0].check?.chance).toBeCloseTo(0.6)
    let passed = 0
    const rolls: number[] = []
    s.events.on('story:check', (e) => rolls.push(e.rolled))
    for (let i = 0; i < 1000; i++) {
      say(s, 'Try')
      if (text(s) === 'Yes') passed++
      s.dialogue.next()
    }
    expect(passed / 1000).toBeCloseTo(0.6, 1)
    expect([Math.min(...rolls), Math.max(...rolls)]).toEqual([1, 10])
  })

  test('can decide without a choice', () => {
    const s = open({
      a: [{ check: { stat: 'nerve', atLeast: 1 }, pass: 'b', fail: 'c' }],
      b: [['ada', 'brave']],
      c: [['ada', 'shy']],
    } as never)
    expect(text(s)).toBe('shy')
  })
})

describe('what is said', () => {
  test('varies without repeating itself back to back, and uses everything', () => {
    const words = ['one', 'two', 'three']
    const s = open({ a: [['ada', words], { go: 'a' }] } as never)
    const heard = [text(s)]
    for (let i = 0; i < 90; i++) {
      s.dialogue.next()
      heard.push(text(s))
    }
    for (let i = 1; i < heard.length; i++) expect(heard[i]).not.toBe(heard[i - 1])
    // Everything comes up before anything comes up again.
    for (let i = 0; i + 3 <= 90; i += 3) expect(new Set(heard.slice(i, i + 3)).size).toBe(3)
  })

  test('can be said once, or only under a condition', () => {
    const f = defineFacts({ rude: false })
    const s = open(
      {
        a: [
          ['ada', 'First time?', { once: true }],
          ['ada', 'Mind your manners.', { if: f.has('rude') }],
          ['ada', 'What will it be?', { do: f.set('rude') }],
        ],
      } as never,
      {},
      { f },
    )
    expect(text(s)).toBe('First time?')
    s.dialogue.next()
    expect(text(s)).toBe('What will it be?')
    s.dialogue.next()
    s.dialogue.talkTo(ada)
    expect(text(s)).toBe('Mind your manners.')
  })

  test('branches, picks at random, calls other dialogues, and comes back', () => {
    const weather = defineDialogue({
      id: 'weather',
      cast: { ada },
      nodes: { a: [['ada', 'Cold.'], { go: 'b' }], b: [['ada', 'Very cold.'], { end: true }, ['ada', 'Never said.']] },
    })
    const s = open(
      {
        a: [
          { if: weatherIs('snow'), then: [['ada', 'Snow!']], else: [['ada', 'No snow.']] },
          { call: weather },
          {
            pick: [
              [['ada', 'x']],
              [
                ['ben', 'y'],
                ['ben', 'z'],
              ],
            ],
          },
          { end: true },
          ['ada', 'Never said.'],
        ],
      } as never,
      {},
      { weather },
    )
    const heard: string[] = []
    while (s.dialogue.active) {
      heard.push(text(s) as string)
      s.dialogue.next()
    }
    expect(heard.slice(0, 3)).toEqual(['No snow.', 'Cold.', 'Very cold.'])
    expect([['x'], ['y', 'z']]).toContainEqual(heard.slice(3))
  })

  test('fills in names and facts', () => {
    const f = defineFacts({ nights: 3 })
    const talk = defineDialogue({
      id: 'chat',
      with: ada,
      cast: { ada },
      nodes: { a: [['ada', '{player}, that’s {nights} nights at {inn}. Ask {ben}. {what}?']] },
    })
    const s = new Story({ content: collectContent({ inn, ada, ben, f, talk }), playerName: 'Wren' })
    s.dialogue.talkTo(ada)
    expect(text(s)).toBe('Wren, that’s 3 nights at Inn. Ask Ben. {what}?')
  })

  test('comes from the translation when there is one', () => {
    const s = newStory()
    s.strings.add('de', { [textKey('keeper-talk', 'The lamp is dark.')]: 'Die Lampe ist aus.', 'person.keeper.title': 'Wärterin' })
    s.strings.language = 'de'
    s.dialogue.talkTo(keeper)
    expect(s.dialogue.view?.line).toMatchObject({ text: 'Die Lampe ist aus.', name: 'Oona', title: 'Wärterin' })
    s.dialogue.next()
    expect(text(s)).toBe('First time in forty years.')
  })
})

describe('time in a conversation', () => {
  const nodes = {
    ask: [
      ['ada', 'Quick, left or right?'],
      {
        choose: [
          { say: 'Left', go: 'left' },
          { say: 'Right', go: 'right' },
        ],
        seconds: 3,
        silence: 'slow',
      },
    ],
    left: [['ada', 'left']],
    right: [['ada', 'right']],
    slow: [['ada', 'Too slow.']],
  }
  test('runs out on timed choices', () => {
    const s = open(nodes as never)
    expect(s.dialogue.view?.timeLeft).toBe(3)
    s.update(2)
    expect(s.dialogue.view?.timeLeft).toBeCloseTo(1)
    s.update(1.1)
    expect(text(s)).toBe('Too slow.')
    expect(open(nodes as never).dialogue.view?.choices).toHaveLength(2)
  })

  test('moves lines along by itself when asked to', () => {
    const s = open({
      a: [
        ['ada', 'One.'],
        ['ada', 'Two.', { seconds: 5 }],
      ],
    } as never)
    s.update(60)
    expect(text(s)).toBe('One.')
    s.dialogue.auto = true
    s.update(0.1)
    expect(text(s)).toBe('Two.')
    for (let i = 0; i < 49; i++) s.update(0.1)
    expect(text(s)).toBe('Two.')
    for (let i = 0; i < 3; i++) s.update(0.1)
    expect(s.dialogue.active).toBe(false)
  })
})

describe('leaving', () => {
  test('ends it, or gets a reaction', () => {
    const s = open(
      {
        a: [
          ['ada', 'So then I said'],
          ['ada', 'and she said'],
        ],
        b: [['ada', 'Fine, go.']],
      } as never,
      { interrupted: { left: 'b' } },
    )
    s.dialogue.leave()
    expect(text(s)).toBe('Fine, go.')
    s.dialogue.next()
    expect(s.dialogue.active).toBe(false)
    s.dialogue.talkTo(ada)
    s.dialogue.leave('attacked')
    expect(s.dialogue.active).toBe(false)
  })
})

describe('who has something to say', () => {
  test('is settled by priority and conditions', () => {
    const usual = defineDialogue({ id: 'usual', with: ada, cast: { ada }, nodes: { a: [['ada', 'usual']] } })
    const night = defineDialogue({
      id: 'night',
      with: ada,
      cast: { ada },
      priority: 5,
      if: during(20, 6),
      nodes: { a: [['ada', 'night']] },
    })
    const meeting = defineDialogue({
      id: 'meeting',
      with: ada,
      cast: { ada },
      priority: 9,
      start: [{ if: not(npcIs(ada, 'met')), go: 'a' }],
      nodes: { a: [['ada', 'meeting']] },
    })
    const s = new Story({ content: collectContent({ inn, ada, ben, usual, night, meeting }) })
    const next = () => {
      s.dialogue.talkTo(ada)
      const t = text(s)
      s.dialogue.next()
      return t
    }
    expect(next()).toBe('meeting')
    expect(next()).toBe('usual')
    s.clock.set(1, 21)
    expect(next()).toBe('night')
    expect(s.dialogue.talkTo(ben)).toBe(false)
  })

  test('waits its turn when one talk starts another', () => {
    const second = defineDialogue({ id: 'second', cast: { ben }, nodes: { a: [['ben', 'My turn.']] } })
    const s = open(
      {
        a: [
          ['ada', 'First.', { do: startTalk(second) }],
          ['ada', 'Still me.'],
        ],
      } as never,
      {},
      { second },
    )
    s.dialogue.next()
    expect(text(s)).toBe('Still me.')
    s.dialogue.next()
    expect(text(s)).toBe('My turn.')
  })

  test('is told when a dialogue goes around in circles', () => {
    expect(() => open({ a: [{ go: 'b' }], b: [{ go: 'a' }] } as never)).toThrow('goes around in circles near')
  })
})

describe('saving in the middle', () => {
  const again = (s: Story, content: Content = s.content) => {
    const copy = new Story({ content })
    copy.load(JSON.parse(JSON.stringify(s.save())))
    return copy
  }
  test('picks up at the same line with the same choices', () => {
    const s = newStory()
    s.dialogue.start(keeperTalk, 'need')
    say(s, 'What happened?')
    const b = again(s)
    expect(b.dialogue.view).toEqual(s.dialogue.view)
    b.dialogue.next()
    expect(text(b)).toBe('Oil. Two cans.')
    const c = again(b)
    say(c, 'I will find some.')
    expect(c.quests.is('lamp', 'active')).toBe(true)
  })

  test('keeps interruptions, time limits, and nested steps', () => {
    const s = newStory()
    s.dialogue.talkTo(keeper)
    s.dialogue.next()
    const b = again(s)
    b.dialogue.cutIn()
    expect(text(b)).toBe('Oil. Two cans.')

    const t = open({
      a: [
        ['ada', 'Hm.'],
        {
          choose: [
            {
              say: 'Go on',
              then: [
                {
                  if: not(hasItem('x')),
                  then: [
                    ['ada', 'deep'],
                    ['ada', 'deeper'],
                  ],
                },
                ['ada', 'back'],
              ],
            },
          ],
          seconds: 9,
        },
        ['ada', 'end'],
      ],
    } as never)
    t.update(4)
    const u = again(t)
    expect(u.dialogue.view?.timeLeft).toBeCloseTo(5)
    say(u, 'Go on')
    const v = again(u)
    const rest: unknown[] = []
    while (v.dialogue.active) {
      rest.push(text(v))
      v.dialogue.next()
    }
    expect(rest).toEqual(['deep', 'deeper', 'back', 'end'])
  })

  test('survives the writing having changed', () => {
    const s = newStory()
    s.dialogue.start(keeperTalk, 'need')
    const rewritten = defineDialogue({
      id: 'keeper-talk',
      with: keeper,
      cast: { oona: keeper },
      nodes: { other: [['oona', 'New words.']] },
    })
    const b = again(s, collectContent({ facts, keeper, day, island, cottage, tower, rewritten }))
    expect(b.dialogue.active).toBe(false)
    b.dialogue.talkTo(keeper)
    expect(text(b)).toBe('New words.')
  })
})

describe('barks', () => {
  const setup = () => {
    const s = newStory()
    s.clock.set(1, 10)
    s.people._update()
    return s
  }
  test('suit the moment, and leave some quiet in between', () => {
    const s = setup()
    const lines: SpokenLine[] = []
    s.events.on('story:line', (e) => e.how === 'bark' && lines.push(e.line))
    expect(['Morning.', 'You again.']).toContain(s.barks.say(keeper, 'greet')?.text)
    expect(s.barks.say(keeper, 'greet')).toBeNull()
    s.update(13)
    expect(s.barks.say(keeper, 'greet')).not.toBeNull()
    expect(s.barks.say(keeper, 'rain', true)).toBeNull()
    s.facts.set('lamp', 'lit')
    expect(s.barks.say(keeper, 'greet', true)?.text).toBe('It shines!')
    expect(lines).toHaveLength(3)
    // Remarks in passing don't belong in the record of what was said.
    expect(s.dialogue.history).toHaveLength(0)
  })

  test('stop when the person is asleep', () => {
    const s = setup()
    s.clock.set(1, 23)
    s.people._update()
    expect(s.barks.say(keeper, 'greet')).toBeNull()
  })

  test('can belong to a role, a faction, or anyone', () => {
    const guard = defineNpc({ id: 'guard', name: 'Guard', role: 'guard', faction: 'watch' })
    const cook = defineNpc({ id: 'cook', name: 'Cook', role: 'cook' })
    const a = defineBarks({ id: 'a', who: { role: 'guard' }, lines: [{ on: 'idle', say: 'Quiet night.' }] })
    const b = defineBarks({ id: 'b', who: { faction: 'watch' }, lines: [{ on: 'fight', say: 'To arms!' }] })
    const c = defineBarks({ id: 'c', who: 'anyone', lines: [{ on: 'rain', say: 'Rain again.' }] })
    const s = new Story({ content: collectContent({ guard, cook, a, b, c }) })
    expect(['idle', 'fight', 'rain'].map((on) => s.barks.say(guard, on, true)?.text)).toEqual(['Quiet night.', 'To arms!', 'Rain again.'])
    expect(['idle', 'fight', 'rain'].map((on) => s.barks.say(cook, on, true)?.text)).toEqual([undefined, undefined, 'Rain again.'])
  })
})

describe('passersby', () => {
  const lines = defineBarks({
    id: 'street',
    who: { role: 'townsfolk' },
    lines: [
      { on: 'greet', say: 'Morning.' },
      { on: 'greet', if: { fact: 'lamp', is: 'lit' }, priority: 1, say: 'The lamp is lit!' },
    ],
  })
  const child = defineBarks({ id: 'kids', who: { role: 'child' }, lines: [{ on: 'play', say: 'You’re it!' }] })
  const own = defineBarks({ id: 'own', who: [keeper], lines: [{ on: 'idle', say: 'My inn.' }] })
  const boy = { id: 'house-3/2', name: '', roles: ['townsfolk', 'child'] }
  const woman = { id: 'house-3/0', name: '', roles: ['townsfolk', 'grown'], voice: 'elder' }

  test('say what was written for their kind, without being in the story', () => {
    const facts = defineFacts({ lamp: 'dark' })
    const s = new Story({ content: collectContent({ inn, keeper, lines, child, own, facts }) })
    const said: SpokenLine[] = []
    s.events.on('story:line', (e) => said.push(e.line))
    expect([s.barks.has(boy, 'greet'), s.barks.has(boy, 'play'), s.barks.has(woman, 'play'), s.barks.has(woman, 'idle')]).toEqual([
      true,
      true,
      false,
      false,
    ])
    expect(s.barks.say(woman, 'greet')).toMatchObject({ who: 'house-3/0', name: '', title: '', text: 'Morning.', voice: 'elder' })
    // Each of them has their own pause.
    expect(s.barks.say(woman, 'greet')).toBeNull()
    expect(s.barks.say(boy, 'greet')?.text).toBe('Morning.')
    s.facts.set('lamp', 'lit')
    expect(s.barks.say(woman, 'greet', true)?.text).toBe('The lamp is lit!')
    expect(said).toHaveLength(3)
  })
})

describe('people talking among themselves', () => {
  const gossip = defineDialogue({
    id: 'gossip',
    ambient: true,
    cooldown: 5,
    cast: { ada, ben },
    nodes: {
      a: [
        ['ada', 'Heard the news?'],
        ['ben', 'No.'],
        ['ada', 'Me neither.'],
      ],
    },
  })
  test('are overheard when the player is near, without stopping play', () => {
    const s = new Story({ content: collectContent({ inn, ada, ben, gossip }) })
    const heard: string[] = []
    s.events.on('story:line', (e) => heard.push(`${e.how} ${e.line.name}: ${e.line.text}`))
    s.places.movePlayer(300, 0)
    s.update(0.1)
    expect(s.barks.ambient).toBeNull()
    s.places.movePlayer(3, 0)
    s.update(0.1)
    expect(s.barks.ambient).toBe('gossip')
    expect(s.busy).toBe(false)
    for (let i = 0; i < 100; i++) s.update(0.1)
    expect(heard).toEqual(['bark Ada: Heard the news?', 'bark Ben: No.', 'bark Ada: Me neither.'])
    s.clock.advance(6)
    s.update(0.1)
    expect(s.barks.ambient).toBe('gossip')
  })
})
