import {
  applyStatus,
  coreStats,
  defineAffix,
  defineCurrency,
  defineGather,
  defineItem,
  defineItemSet,
  defineLoot,
  defineRecipe,
  defineShop,
  defineStats,
  heal,
} from '@gf/rpg'
import { bondAtLeast, questIs } from '@gf/story'
import { tobin } from './people.ts'
import { forge } from './places.ts'

/** The engine's usual stats, plus the ones this story needs. */
export const stats = defineStats({
  ...coreStats,
  insight: { name: 'Insight', about: 'Reading people and places.', base: 2, perLevel: 0.5, group: 'attributes' },
})

export const coin = defineCurrency({ id: 'coin', name: 'Coin', plural: 'Coins' })

// Food and medicine
export const bread = defineItem({
  id: 'barley-bread',
  name: 'Barley bread',
  about: 'Dense enough to stop an arrow, and nearly as filling.',
  kind: 'consumable',
  value: 3,
  stack: 10,
  use: heal(20),
})
export const mint = defineItem({ id: 'river-mint', name: 'River mint', kind: 'material', value: 2, stack: 30 })
export const tonic = defineItem({
  id: 'mint-tonic',
  name: 'Mint tonic',
  about: 'Isla swears by it. Tobin swears at it.',
  kind: 'consumable',
  value: 14,
  stack: 5,
  use: [heal(60), applyStatus('refreshed')],
})

// Materials
export const hide = defineItem({ id: 'bristle-hide', name: 'Bristled hide', kind: 'material', value: 6, stack: 20 })
export const tusk = defineItem({ id: 'bristle-tusk', name: 'Curved tusk', kind: 'material', rarity: 'uncommon', value: 18, stack: 20 })
export const iron = defineItem({ id: 'bar-iron', name: 'Bar iron', kind: 'material', value: 9, stack: 20 })

// Gear
export const ashStaff = defineItem({
  id: 'ash-staff',
  name: 'Ash staff',
  about: 'Straight-grained and patient.',
  kind: 'weapon',
  slot: 'main',
  value: 30,
  moveset: 'staff',
  tags: ['staff'],
  gives: [stats.add('attack', 8)],
  affixes: [0, 1],
})
export const tuskSpear = defineItem({
  id: 'tusk-spear',
  name: 'Tusk spear',
  kind: 'weapon',
  slot: 'main',
  rarity: 'uncommon',
  value: 90,
  moveset: 'spear',
  tags: ['spear'],
  gives: [stats.add('attack', 14), stats.add('critChance', 0.04)],
  affixes: [1, 2],
})
export const riverSet = defineItemSet({
  id: 'river-warden',
  name: "River warden's kit",
  bonuses: { 2: [stats.percent('maxHp', 10)] },
})
export const reedCoat = defineItem({
  id: 'reed-coat',
  name: 'Reed-woven coat',
  kind: 'armor',
  slot: 'body',
  value: 45,
  set: riverSet,
  gives: [stats.add('defense', 6)],
})
export const wadingBoots = defineItem({
  id: 'wading-boots',
  name: 'Wading boots',
  kind: 'armor',
  slot: 'feet',
  value: 28,
  set: riverSet,
  gives: [stats.add('defense', 3), stats.percent('moveSpeed', 4)],
})

// Story items
export const sluiceKey = defineItem({
  id: 'sluice-key',
  name: 'Sluice key',
  about: 'Turns the gate at the foot of the dam. Two villages would like to hold it.',
  kind: 'key',
})

export const keen = defineAffix({
  id: 'keen',
  name: 'Keen',
  on: ['weapon'],
  gives: [stats.roll('critChance', [0.02, 0.06])],
})
export const sturdy = defineAffix({
  id: 'sturdy',
  name: 'Sturdy',
  on: ['weapon', 'armor'],
  gives: [stats.roll('defense', [2, 5])],
})

export const bristlebackLoot = defineLoot({
  id: 'bristleback-loot',
  table: [
    { item: hide, weight: 6, count: [1, 2] },
    // Nobody hunts more than six without finding a tusk.
    { item: tusk, weight: 2, pity: 6 },
    { nothing: true, weight: 2 },
  ],
})
export const wardenLoot = defineLoot({
  id: 'warden-loot',
  always: [{ item: coin, count: [40, 60] }],
  table: [
    { item: tuskSpear, weight: 1 },
    { item: reedCoat, weight: 2 },
  ],
})

export const forgeShop = defineShop({
  id: 'forge-shop',
  name: "Tobin's forge",
  // Open while the keeper is at work in this place.
  keeper: tobin,
  at: forge,
  stock: [
    { item: bread, count: 5, restock: 24 },
    { item: iron, count: 8, restock: 48 },
    { item: ashStaff, count: 1 },
    { item: wadingBoots, count: 1, if: bondAtLeast(tobin, 10) },
    { item: tuskSpear, count: 1, if: questIs('low-water', 'done') },
  ],
  buys: ['material', 'weapon', 'armor'],
})

export const mintTonic = defineRecipe({ id: 'mint-tonic', makes: tonic, from: { [mint.id]: 3 }, station: 'hearth', known: true })
export const spearRecipe = defineRecipe({
  id: 'tusk-spear',
  makes: tuskSpear,
  from: { [tusk.id]: 1, [iron.id]: 2 },
  station: 'forge',
  known: true,
})

export const mintPatch = defineGather({ id: 'mint-patch', item: mint, count: [1, 3], on: ['marsh', 'grass'], regrow: 24 })
