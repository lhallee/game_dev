import { openShop } from '@gf/rpg'
import { defineBarks, defineDialogue, questIs } from '@gf/story'
import { bram, edda } from './people.ts'
import { facts, quietBell } from './quests.ts'

// A line is [who, what, { how }]. 'you' is the player.

export const eddaTalk = defineDialogue({
  id: 'edda-talk',
  with: edda,
  cast: { edda },
  // The conversation opens at the first entry that fits.
  start: [
    { if: questIs(quietBell, 'ask'), go: 'welcome' },
    { if: questIs(quietBell, 'return'), go: 'clapper' },
    { if: questIs(quietBell, 'choose'), go: 'choice' },
    { if: questIs(quietBell, 'rung'), go: 'rung' },
    { if: questIs(quietBell, 'kept'), go: 'kept' },
    'waiting',
  ],
  nodes: {
    welcome: [
      ['edda', 'You’re up early. Or late. Hard to say, since autumn.', { mood: 'tired', camera: 'close' }],
      ['edda', 'There’s a bell on that hill. Thirty years I rang it, and one morning it wouldn’t ring.'],
      {
        choose: [
          { say: 'I’ll go up and look.' },
          {
            say: 'What does it matter? It’s a bell.',
            then: [
              [
                'edda',
                'That’s what I said, the first week. By the third I was putting my boots on before dawn, to stand here.',
                { mood: 'wry' },
              ],
            ],
          },
          { say: 'Why did nobody go up?', then: [['edda', 'Two did. They came back very polite, and wouldn’t say.', { mood: 'worried' }]] },
        ],
      },
      ['edda', 'Take the old road. Mind the wolves. They were never brave until it went quiet.', { mood: 'worried' }],
    ],
    waiting: [['edda', ['East, along the old road, and then up. Always up.', 'If you see it, don’t shout. It doesn’t like shouting.']]],
    clapper: [
      ['edda', 'Wrapped in cloth. So it wasn’t broken.', { mood: 'surprised', camera: 'close' }],
      ['you', 'Something up there didn’t want to be woken.'],
      ['edda', 'Well. You carried it down. I think that makes it your say.', { mood: 'warm' }],
      { go: 'choice' },
    ],
    choice: [
      {
        choose: [
          { say: 'Ring it. People should know what morning sounds like.', do: facts.set('bell', 'rung'), go: 'rung' },
          { say: 'Leave it. The valley has slept well, hasn’t it?', do: facts.set('bell', 'kept'), go: 'kept' },
        ],
      },
    ],
    rung: [['edda', 'Then stand back. It’s been saving up.', { mood: 'happy' }]],
    kept: [['edda', 'It has, now you say it. I’ll find something else to be early for.', { mood: 'warm' }]],
  },
})

export const bramTalk = defineDialogue({
  id: 'bram-talk',
  with: bram,
  cast: { bram },
  start: ['hello'],
  nodes: {
    hello: [
      ['bram', ['Mind the coals.', 'If it’s bent, I’ll straighten it. If it’s broken, I’ll charge you.']],
      { choose: [{ say: 'What have you got?', do: openShop('forge-shop') }, { say: 'Only passing.' }] },
    ],
  },
})

/** Things people say to nobody in particular. */
export const chatter = defineBarks({
  id: 'village-chatter',
  who: [edda, bram],
  lines: [{ on: 'greet', say: ['Quiet, isn’t it.', 'I keep waking at the wrong hour.', 'Did you hear that? No. Me neither.'] }],
})

/** Everyone else in the streets. They have homes and work, but no part in the story. */
export const streetTalk = defineBarks({
  id: 'street-talk',
  who: { role: 'townsfolk' },
  lines: [
    {
      on: 'greet',
      say: ['Morning. I think.', 'You’ll want Edda. Everyone does, lately.', 'Mind the goats.', 'If you’re selling clocks, you’re late.'],
    },
    {
      on: 'greet',
      if: questIs(quietBell, 'rung'),
      priority: 1,
      say: ['Did you hear it? Of course you did.', 'I slept the whole night. The whole night!'],
    },
    {
      on: 'greet',
      if: questIs(quietBell, 'kept'),
      priority: 1,
      say: ['They say you found it. I say nothing.', 'We’ll manage. We have a rooster.'],
    },
    {
      on: 'chat',
      say: ['…so I said, that’s not noon, that’s only Tuesday.', 'I’ve had supper twice today.', 'And the goat was inside the whole time.'],
    },
    { on: 'idle', say: ['Now where did I put it…', 'Nearly noon. Or nearly not.'] },
    { on: 'marvel', say: ['Oh!', 'Did you see that?', 'Do that again.'] },
    { on: 'startled', say: ['Whoa!', 'Easy, there.'] },
    { on: 'scared', say: ['Inside! Get inside!', 'Not here! Not here!'] },
    { on: 'excuse', say: ['Pardon.', 'After you.'] },
    { on: 'rain', say: ['There goes the washing.', 'Good for the beans, at least.'] },
    { on: 'fog', say: ['I couldn’t find my own gate this morning.'] },
  ],
})
export const childTalk = defineBarks({
  id: 'child-talk',
  who: { role: 'child' },
  lines: [
    { on: 'greet', say: ['Are you here about the bell?', 'I can whistle louder than it ever rang.'] },
    { on: 'play', say: ['You’re it!', 'Not fair!', 'Can’t catch me!'] },
  ],
})
