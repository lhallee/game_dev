import { giveXp } from '@gf/rpg'
import { collect, commitDeed, decide, defeat, defineQuest, deliver, discover, giveItem, reach, talk } from '@gf/story'
import { facts } from './facts.ts'
import { bread, coin, mint, reedCoat, sluiceKey, tonic } from './items.ts'
import { brokeTheDam, isla, maren, sharedTheRiver, tobin } from './people.ts'
import { dam, gorge, riverRoad } from './places.ts'

export const lowWater = defineQuest({
  id: 'low-water',
  name: 'Low Water',
  kind: 'main',
  giver: maren,
  summary: 'The river that turns the mill is running dry.',
  start: 'ask',
  stages: {
    ask: {
      journal: 'The mill at Reedwater has stopped. Maren thinks somebody here must have noticed something.',
      objectives: {
        tobin: talk(tobin, 'Ask Tobin at the forge'),
        isla: talk(isla, 'Ask Isla about the river', { optional: true }),
      },
      next: 'upstream',
    },
    upstream: {
      journal: 'Whatever is wrong with the river is wrong upstream, past Alder Gorge.',
      objectives: {
        gorge: reach(gorge, 'Follow the river to Alder Gorge'),
        road: defeat('bristleback', 3, 'Clear the bristlebacks from the road', { at: riverRoad, optional: true }),
        dam: discover(dam, 'Find what is holding back the water'),
      },
      next: 'decide',
    },
    decide: {
      journal: 'Upland families built a dam to save their own fields. The water cannot fill both valleys as things stand.',
      objectives: { choice: decide('river', 'Decide what happens to the dam') },
      next: [{ if: facts.is('river', 'shared'), go: 'carry' }, { if: facts.is('river', 'freed'), go: 'breaking' }, 'walked-away'],
    },
    carry: {
      journal: 'The uplanders will share the water: day for the mill, night for the fields. Maren should have the spare key.',
      objectives: { key: deliver(sluiceKey, 1, maren, 'Take the spare key to Maren') },
      next: 'agreement',
    },
    breaking: {
      journal: 'The dam is coming down. Something in the deep water behind it has noticed.',
      objectives: { warden: defeat('the-warden', 1, 'Defeat the Warden') },
      next: 'freed',
    },
  },
  outcomes: {
    agreement: {
      journal: 'Water for the mill by day and the uplands by night. Both sides grumble, which Maren says is how you know it is fair.',
      rewards: [giveXp(300), giveItem(coin, 80), giveItem(reedCoat), commitDeed(sharedTheRiver)],
    },
    freed: {
      journal: 'The river runs full again. The upland camp was empty by morning.',
      rewards: [giveXp(260), giveItem(coin, 120), commitDeed(brokeTheDam)],
    },
    'walked-away': { journal: 'You left the river to the people who live beside it.', failed: true },
  },
})

export const mintForIsla = defineQuest({
  id: 'mint-for-isla',
  name: 'What the River Leaves',
  kind: 'side',
  giver: isla,
  summary: 'Isla needs river mint while there is still any to be had.',
  start: 'gather',
  repeat: 72,
  stages: {
    gather: {
      journal: 'River mint grows on wet banks, and the banks are drying out.',
      objectives: { mint: collect(mint, 4, 'Gather river mint') },
      next: 'bring',
    },
    bring: {
      journal: 'That should be enough mint for Isla.',
      objectives: { isla: deliver(mint, 4, isla, 'Bring the mint to Isla') },
      next: 'done-well',
    },
  },
  outcomes: { 'done-well': { rewards: [giveXp(60), giveItem(tonic, 2), giveItem(bread)] } },
})
