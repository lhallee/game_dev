import { openShop } from '@gf/rpg'
import {
  all,
  any,
  changeBond,
  defineBarks,
  defineDialogue,
  during,
  giveItem,
  not,
  npcIs,
  objectiveDone,
  questIs,
  startQuest,
  takeItem,
  weatherIs,
} from '@gf/story'
import { facts } from './facts.ts'
import { coin, sluiceKey } from './items.ts'
import { corin, isla, maren, tobin } from './people.ts'
import { lowWater, mintForIsla } from './quests.ts'

// A line is [who, what, { how }]. 'you' is the player and 'narrator' is always available.

export const marenTalk = defineDialogue({
  id: 'maren-talk',
  with: maren,
  cast: { maren },
  // The first entry that fits is where the conversation opens.
  start: [
    { if: facts.not('met-maren'), go: 'welcome' },
    { if: questIs(lowWater, 'available'), go: 'offer' },
    { if: questIs(lowWater, 'carry'), go: 'thanks' },
    { if: questIs(lowWater, 'agreement'), go: 'neighbors' },
    { if: questIs(lowWater, 'freed'), go: 'uneasy' },
    { if: questIs(lowWater, 'walked-away'), go: 'silence' },
    'waiting',
  ],
  nodes: {
    welcome: [
      ['maren', 'You picked a strange week to visit.', { mood: 'tired', camera: 'close' }],
      ['maren', 'Listen. Hear that? No, you wouldn’t. The mill stopped this morning.', { gesture: 'look-away' }],
      { do: facts.set('met-maren') },
      {
        choose: [
          { say: 'Why did it stop?', go: 'offer' },
          {
            say: 'How long has it been running?',
            then: [
              ['maren', 'Sixty years. I was there when the wheel went in. I was in the way, mostly.', { mood: 'warm' }],
              { go: 'offer' },
            ],
          },
          { say: 'That sounds like your problem.', tone: 'cold', do: changeBond(maren, -10), go: 'cold' },
        ],
      },
    ],
    offer: [
      ['maren', 'The river’s falling. A hand’s width every night, and it hasn’t been dry enough for that.'],
      [
        'maren',
        'Somebody here must have noticed something. They won’t say it to me, because then I’d have to do something about it.',
        { mood: 'wry' },
      ],
      {
        choose: [
          {
            say: 'I’ll ask around.',
            do: startQuest(lowWater),
            then: [['maren', 'Start with Tobin. He’s up before the birds and he complains about both.']],
          },
          {
            say: 'What’s it worth to you?',
            once: true,
            then: [['maren', 'Eighty coins and a dry bed. It would be more if we were grinding flour.'], { go: 'offer' }],
          },
          { say: 'Not today.', then: [['maren', 'It’ll be lower tomorrow.']] },
        ],
      },
    ],
    cold: [['maren', 'It will be yours too, if you eat bread.', { mood: 'cold' }]],
    waiting: [
      ['maren', ['Any word from upstream?', 'I keep listening for the wheel.', 'It dropped again last night.']],
      {
        if: facts.atLeast('clues', 2),
        then: [['maren', 'Tobin and Isla agreed on something? Now I’m worried.', { once: true, mood: 'wry' }]],
      },
    ],
    thanks: [
      ['maren', 'A key. To a dam I’d have burned down a week ago.', { mood: 'surprised', camera: 'close' }],
      ['maren', 'Half a river. I’d have sworn nobody could sell that to either side.', { mood: 'warm' }],
    ],
    neighbors: [
      [
        'maren',
        [
          'The wheel sounds different at half speed. I’m starting to like it.',
          'Corin’s people sent cheese. It’s terrible. I wrote back to say it was lovely.',
        ],
      ],
    ],
    uneasy: [
      ['maren', 'The mill’s turning. Everyone is very pleased.'],
      ['maren', 'I went up to see the camp. They left the kettles.', { mood: 'grim', once: true }],
    ],
    silence: [['maren', 'We’ve sold the millstones. You’ll excuse me.', { mood: 'cold' }]],
  },
})

export const tobinTalk = defineDialogue({
  id: 'tobin-talk',
  with: tobin,
  cast: { tobin },
  start: [{ if: questIs(lowWater, 'ask'), go: 'river' }, { if: questIs(lowWater, 'agreement'), go: 'after' }, 'hello'],
  nodes: {
    hello: [
      [
        'tobin',
        [
          'If it’s bent I’ll straighten it. If it’s broken I’ll charge you.',
          'Mind the coals.',
          'Buying or talking? Talking’s free, so be quick.',
        ],
      ],
      { choose: [{ say: 'What have you got?', if: npcIs(tobin, 'work'), do: openShop('forge-shop') }, { say: 'Only passing.' }] },
    ],
    river: [
      ['tobin', 'The river? I quench in it. Course I noticed.', { gesture: 'wipe-hands' }],
      [
        'tobin',
        'There was sawdust in the water. Fresh. Three mornings running.',
        { interrupt: { say: 'Sawdust? From where?', go: 'sawdust' } },
      ],
      ['tobin', 'I told myself it was driftwood. You can believe a lot of things before breakfast.'],
      { do: facts.add('clues') },
    ],
    sawdust: [
      ['tobin', 'From a saw, I’d think.', { mood: 'wry' }],
      ['tobin', 'Somebody is building, up past Alder Gorge. Building something big.'],
      { do: [facts.add('clues'), changeBond(tobin, 5)] },
    ],
    after: [['tobin', 'Sold Corin forty pounds of nails. Best enemies we ever had.', { mood: 'warm' }]],
  },
})

export const islaTalk = defineDialogue({
  id: 'isla-talk',
  with: isla,
  cast: { isla },
  start: [
    { if: all(questIs(lowWater, 'active'), not(objectiveDone(lowWater, 'ask', 'isla')), facts.below('clues', 3)), go: 'river' },
    { if: questIs(mintForIsla, 'available'), go: 'errand' },
    { if: questIs(mintForIsla, 'bring'), go: 'delivered' },
    'hello',
  ],
  nodes: {
    hello: [['isla', ['Step over the thyme, please. Over it.', 'You smell of road. That isn’t an insult.']]],
    river: [
      ['isla', 'The frogs left first. They always know.', { mood: 'thoughtful' }],
      {
        choose: [
          // A check succeeds outright when the stat is high enough. Add `roll` to leave it to chance.
          { say: 'You know more than frogs do.', check: { stat: 'insight', atLeast: 3 }, pass: 'confides', fail: 'closes-up' },
          { say: 'Thank you. That helps.', go: 'closes-up' },
        ],
      },
    ],
    confides: [
      ['isla', 'My sister married into the uplands. Their wells failed in spring.', { mood: 'sad', camera: 'close' }],
      ['isla', 'If someone has stopped the river, they are not doing it to be cruel. Remember that when you get there.'],
      { do: [facts.add('clues'), facts.set('corin-listened')] },
    ],
    'closes-up': [['isla', 'Follow the water. What’s left of it.'], { do: facts.add('clues') }],
    errand: [
      ['isla', 'Are you walking by the river? The mint won’t last if this keeps up.'],
      { choose: [{ say: 'I’ll bring you some.', do: startQuest(mintForIsla) }, { say: 'I’m going the other way.' }] },
    ],
    delivered: [['isla', 'Still wet. Good. Here, and don’t let Tobin tell you what it tastes like.', { mood: 'warm' }]],
  },
})

export const corinTalk = defineDialogue({
  id: 'corin-talk',
  with: corin,
  cast: { corin },
  if: questIs(lowWater, 'decide'),
  // If the player leaves or a fight starts, the talk breaks off here and can be picked up later.
  interrupted: { left: 'watched' },
  start: 'meeting',
  nodes: {
    meeting: [
      ['corin', 'That’s close enough. You’re from the mill.', { mood: 'wary', camera: 'over-shoulder' }],
      {
        choose: [
          { say: 'They’re losing the river. Do you know that?', go: 'why' },
          { say: 'Isla’s sister lives up here, doesn’t she?', if: facts.has('corin-listened'), go: 'sister' },
          { say: 'Open it, or I will.', tone: 'threat', go: 'threat' },
        ],
      },
    ],
    why: [['corin', 'We lost ours in April. Nobody walked up here to ask about it.', { mood: 'bitter' }], { go: 'terms' }],
    sister: [
      ['corin', 'Anneke. She taught us where to cut the footings.', { mood: 'surprised' }],
      ['corin', 'Sit down, then. You’re the first one who knew any of our names.', { gesture: 'sit' }],
      { do: changeBond(corin, 20) },
      { go: 'terms' },
    ],
    terms: [
      {
        choose: [
          { say: 'Day for the mill, night for your fields.', check: { stat: 'insight', atLeast: 3 }, pass: 'deal', fail: 'doubt' },
          {
            say: 'I’ll pay for the key. (50 coins)',
            needs: { item: coin.id, atLeast: 50 },
            because: 'You need 50 coins',
            do: takeItem(coin, 50),
            go: 'deal',
          },
          { say: 'The dam comes down tonight.', tone: 'threat', go: 'threat' },
          {
            say: 'This isn’t my river. Good luck.',
            do: facts.set('river', 'abandoned'),
            then: [['corin', 'It never is anybody’s.', { mood: 'cold' }]],
          },
        ],
      },
    ],
    doubt: [
      ['corin', 'And who turns the gate? You? You’ll be gone by the new moon.'],
      { do: changeBond(corin, 5) },
      {
        choose: [
          { say: 'Then hold the key yourself, and let Maren count the hours.', go: 'deal' },
          { say: 'Then I’m done talking.', tone: 'threat', go: 'threat' },
        ],
      },
    ],
    deal: [
      ['corin', 'Day and night. That’s so simple it’s embarrassing.', { mood: 'warm' }],
      { do: [giveItem(sluiceKey), facts.set('river', 'shared')] },
      ['corin', 'Take the spare key to your elder. Tell her we were always going to ask.'],
    ],
    threat: [
      ['corin', 'You haven’t seen what sleeps behind it.', { mood: 'grim' }],
      {
        choose: [
          { say: 'I’ll take that chance.', do: facts.set('river', 'freed') },
          { say: 'Wait. Let’s start again.', go: 'why' },
        ],
      },
    ],
    watched: [['corin', 'Walk away, then. The water will still be here.', { mood: 'wary' }]],
  },
})

/** Two villagers talking to each other. It plays when both are in the same place and the player is near enough to hear. */
export const evening = defineDialogue({
  id: 'evening-at-the-heron',
  ambient: true,
  cast: { maren, tobin },
  if: all(during(18, 21.5), not(npcIs(maren, 'dead'))),
  cooldown: 24,
  nodes: {
    start: [
      ['tobin', 'Wheel’s quiet.'],
      ['maren', 'I know, Tobin.'],
      ['tobin', 'I only mention it.'],
    ],
  },
})

export const villageBarks = defineBarks({
  id: 'reedwater-barks',
  who: [maren, tobin, isla],
  lines: [
    { on: 'greet', say: ['Morning.', 'You’re up early.'], if: during(5, 11) },
    { on: 'greet', say: ['Still here?', 'Watch the step.'], if: during(11, 22) },
    { on: 'greet', say: ['Get inside!', 'It’ll take the roof off!'], if: weatherIs('storm'), priority: 1 },
    {
      on: 'greet',
      say: 'Hear that? She’s turning again.',
      if: any(questIs(lowWater, 'agreement'), questIs(lowWater, 'freed')),
      priority: 1,
    },
  ],
})
