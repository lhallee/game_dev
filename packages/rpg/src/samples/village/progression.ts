import { defineBoon, defineFoe, defineSkillTree } from '@gf/rpg'
import { bristlebackLoot, stats, wardenLoot } from './items.ts'

export const wayfarer = defineSkillTree({
  id: 'wayfarer',
  name: 'Wayfarer',
  nodes: {
    'long-stride': {
      name: 'Long stride',
      about: 'Move {moveSpeed} faster.',
      at: [0, 0],
      ranks: 3,
      gives: [stats.percent('moveSpeed', 3)],
    },
    'steady-hands': { name: 'Steady hands', at: [-1, 1], after: 'long-stride', ranks: 3, gives: [stats.add('attack', 2)] },
    'kind-words': {
      name: 'Kind words',
      about: 'People tell you more than they meant to.',
      at: [1, 1],
      after: 'long-stride',
      ranks: 2,
      gives: [stats.add('insight', 1)],
    },
    // The two endings of the tree. Taking one closes the other.
    'storm-step': {
      name: 'Storm step',
      at: [-1, 2],
      after: 'steady-hands',
      level: 5,
      not: 'still-water',
      gives: [{ unlock: 'move', id: 'storm-step' }],
    },
    'still-water': {
      name: 'Still water',
      at: [1, 2],
      after: 'kind-words',
      level: 5,
      not: 'storm-step',
      gives: [{ unlock: 'spell', id: 'still-water' }],
    },
  },
})

export const riverBlessing = defineBoon({
  id: 'river-blessing',
  name: "The river's thanks",
  rarity: 'rare',
  tags: ['water'],
  gives: [stats.percent('maxHp', 8), stats.add('hpRegen', 0.5)],
})

// Numbers the balance tools need. The enemies themselves are defined with @gf/ai.
export const bristleback = defineFoe({
  id: 'bristleback',
  name: 'Bristleback',
  level: 1,
  hp: 85,
  damage: 12,
  every: 2.2,
  xp: 18,
  loot: bristlebackLoot,
})
export const warden = defineFoe({
  id: 'the-warden',
  name: 'The Warden',
  level: 4,
  hp: 420,
  damage: 22,
  every: 2.8,
  xp: 160,
  loot: wardenLoot,
  tags: ['boss'],
})
