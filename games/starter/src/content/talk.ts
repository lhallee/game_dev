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
