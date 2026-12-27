import { defineFoe, defineSkillTree } from '@gf/rpg'
import { stats, wardenLoot, wolfLoot } from './items.ts'

/** What the player can become. Two branches, and a last choice that closes the other. */
export const wayfarer = defineSkillTree({
  id: 'wayfarer',
  name: 'Wayfarer',
  nodes: {
    stride: { name: 'Long stride', about: 'Move {moveSpeed} faster.', at: [0, 0], ranks: 3, gives: [stats.percent('moveSpeed', 3)] },
    edge: { name: 'Keen edge', about: '{attack} attack.', at: [-1, 1], after: 'stride', ranks: 3, gives: [stats.add('attack', 3)] },
    ember: {
      name: 'Fallen Ember',
      about: 'Learn to pull a coal out of the sky.',
      at: [1, 1],
      after: 'stride',
      gives: [{ unlock: 'spell', id: 'fallen-ember' }],
    },
    thunder: {
      name: 'Borrowed Thunder',
      about: 'Learn to lend your blade to the storm.',
      at: [-1, 2],
      after: 'edge',
      not: 'gale',
      gives: [{ unlock: 'spell', id: 'borrowed-thunder' }],
    },
    gale: {
      name: 'Wandering Gale',
      about: 'Learn to walk a storm on a leash.',
      at: [1, 2],
      after: 'ember',
      not: 'thunder',
      gives: [{ unlock: 'spell', id: 'wandering-gale' }],
    },
  },
})

// Experience and loot. How these two fight is in @gf/ai.
export const wolf = defineFoe({ id: 'ridge-wolf', name: 'Ridge wolf', level: 1, hp: 60, damage: 9, every: 2, xp: 24, loot: wolfLoot })
export const warden = defineFoe({
  id: 'bell-warden',
  name: 'The Warden',
  level: 3,
  hp: 420,
  damage: 20,
  every: 2.8,
  xp: 220,
  loot: wardenLoot,
  tags: ['boss'],
})
