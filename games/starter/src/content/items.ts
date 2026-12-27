import { coreStats, defineCurrency, defineItem, defineLoot, defineRecipe, defineShop, defineStats, heal } from '@gf/rpg'
import { bram } from './people.ts'
import { forge } from './places.ts'

export const stats = defineStats({ ...coreStats })

export const coin = defineCurrency({ id: 'coin', name: 'Coin', plural: 'Coins' })
export const bread = defineItem({
  id: 'seed-bread',
  name: 'Seed bread',
  about: 'Travels better than you do.',
  kind: 'consumable',
  value: 3,
  stack: 10,
  use: heal(45),
})
export const pelt = defineItem({ id: 'ridge-pelt', name: 'Ridge wolf pelt', kind: 'material', value: 9, stack: 20 })

export const roadSword = defineItem({
  id: 'road-sword',
  name: 'Road sword',
  about: 'Plain, straight, and older than you.',
  kind: 'weapon',
  slot: 'main',
  value: 40,
  moveset: 'longsword',
  gives: [stats.add('attack', 6)],
})
export const quietBlade = defineItem({
  id: 'quiet-blade',
  name: 'The Quiet Blade',
  about: 'Rings when it’s drawn, faintly, like something calling from another valley.',
  kind: 'weapon',
  slot: 'main',
  rarity: 'epic',
  value: 400,
  moveset: 'greatsword',
  gives: [stats.add('attack', 18), stats.add('critChance', 0.06)],
})
export const wolfCoat = defineItem({
  id: 'wolf-coat',
  name: 'Wolf-lined coat',
  kind: 'armor',
  slot: 'body',
  rarity: 'uncommon',
  value: 60,
  gives: [stats.add('defense', 6)],
})
export const clapper = defineItem({
  id: 'clapper',
  name: 'Bell clapper',
  about: 'Heavier than it looks. Someone wrapped it in cloth to keep it still.',
  kind: 'key',
})

export const wolfLoot = defineLoot({
  id: 'wolf-loot',
  table: [
    { item: pelt, weight: 3 },
    { nothing: true, weight: 2 },
  ],
})
export const wardenLoot = defineLoot({ id: 'warden-loot', always: [{ item: clapper }, { item: quietBlade }] })

export const forgeShop = defineShop({
  id: 'forge-shop',
  name: 'Bram’s forge',
  keeper: bram,
  at: forge,
  stock: [
    { item: bread, count: 6, restock: 24 },
    { item: wolfCoat, count: 1 },
  ],
  buys: ['material', 'weapon', 'armor'],
})
export const coatRecipe = defineRecipe({ id: 'wolf-coat', makes: wolfCoat, from: { [pelt.id]: 3 }, station: 'forge', known: true })
