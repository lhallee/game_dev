import {
  coreStats,
  defineAffix,
  defineCurrency,
  defineGather,
  defineItem,
  defineLoot,
  defineMastery,
  defineRecipe,
  defineShop,
  defineStats,
  gatherFrom,
  giveLoot,
  learnRecipe,
  openShop,
  rollLoot,
} from '@gf/rpg'
import {
  changeBond,
  changeStanding,
  collectContent,
  Dice,
  defineFaction,
  defineFacts,
  defineNpc,
  definePlace,
  killPerson,
  validateContent,
} from '@gf/story'
import { describe, expect, test } from 'vitest'
import { hear, start } from './trial.ts'

const stats = defineStats({ ...coreStats })
const f = defineFacts({ trusted: false })
const coin = defineCurrency({ id: 'coin', name: 'Coin', plural: 'Coins' })
const flour = defineItem({ id: 'flour', name: 'Flour', kind: 'material', value: 2 })
const ore = defineItem({ id: 'ore', name: 'Ore', kind: 'material', value: 5 })
const pearl = defineItem({ id: 'pearl', name: 'Pearl', kind: 'gem', rarity: 'rare', value: 100, gives: [stats.add('luck', 0.1)] })
const pick = defineItem({ id: 'pick', name: 'Pick', kind: 'tool', tags: ['pickaxe'], value: 20 })
const bread = defineItem({ id: 'bread', name: 'Bread', kind: 'consumable', value: 6 })
const relic = defineItem({ id: 'relic', name: 'Relic', kind: 'key' })
const axe = defineItem({
  id: 'axe',
  name: 'Axe',
  kind: 'weapon',
  slot: 'main',
  value: 60,
  sockets: 1,
  durability: 50,
  affixes: [1, 1],
  gives: [stats.add('attack', 10)],
  upgrades: { most: 2, each: { ore: 2, coin: 10 } },
  salvage: { ore: 3 },
})
const sharp = defineAffix({ id: 'sharp', name: 'Sharp', on: ['weapon'], gives: [stats.roll('attack', [1, 9])] })
const fine = defineLoot({
  id: 'fine',
  table: [
    { item: pearl, weight: 1, pity: 5 },
    { item: ore, weight: 49, count: [1, 3] },
  ],
})
const chest = defineLoot({
  id: 'chest',
  always: [{ item: coin, count: [10, 20] }],
  rolls: [1, 2],
  table: [
    { table: fine, weight: 1 },
    { nothing: true, weight: 1 },
    { item: relic, weight: 1000, if: f.has('trusted') },
  ],
})

const town = definePlace({ id: 'town', name: 'Town', at: [0, 0], radius: 90, known: true })
const bakery = definePlace({ id: 'bakery', name: 'Bakery', within: town, at: [5, 0], radius: 5 })
const home = definePlace({ id: 'home', name: 'Home', within: town, at: [50, 0], radius: 5 })
const folk = defineFaction({ id: 'folk', name: 'Folk' })
const baker = defineNpc({
  id: 'baker',
  name: 'Ilse',
  faction: folk,
  home,
  work: bakery,
  schedule: [
    [6, 'work', 'work'],
    [18, 'sleep', 'home'],
  ],
})
const shop = defineShop({
  id: 'bread-shop',
  name: 'The bakery',
  keeper: baker,
  at: bakery,
  stock: [{ item: bread, count: 3, restock: 12 }, { item: axe }, { item: pearl, count: 1, if: f.has('trusted'), price: 80 }],
  buys: ['material', 'weapon', 'key'],
})
const loaf = defineRecipe({ id: 'loaf', makes: bread, count: 2, from: { flour: 3 }, station: 'oven', known: true })
const smith = defineRecipe({ id: 'smith', name: 'A good axe', makes: axe, from: { ore: 4, coin: 5 }, level: 2, rarity: 'epic' })
const vein = defineGather({ id: 'vein', item: ore, count: 4, tool: 'pickaxe', regrow: 10, trains: ['mining'] })
const grave = defineGather({ id: 'grave', loot: fine })
const mining = defineMastery({ id: 'mining', name: 'Mining', trains: ['mining'], curve: 'flat' })
const all = {
  stats,
  f,
  coin,
  flour,
  ore,
  pearl,
  pick,
  bread,
  relic,
  axe,
  sharp,
  fine,
  chest,
  town,
  bakery,
  home,
  folk,
  baker,
  shop,
  loaf,
  smith,
  vein,
  grave,
  mining,
}

describe('loot', () => {
  const content = collectContent({ ...all })

  test('the same dice drop the same things', () => {
    const roll = (seed: number) => {
      const dice = new Dice(seed)
      return Array.from({ length: 20 }, () => rollLoot(content, chest, { dice }))
    }
    expect(roll(5)).toEqual(roll(5))
    expect(roll(5)).not.toEqual(roll(6))
  })

  test('what always drops does, and conditions open entries', () => {
    const { hero, story, rpg } = start(all)
    for (let i = 0; i < 20; i++) {
      const money = rpg.roll(chest).find((d) => d.item === 'coin')?.count ?? 0
      expect(money >= 10 && money <= 20).toBe(true)
    }
    story.facts.set('trusted')
    story.apply(giveLoot(chest))
    expect(hero.count('relic')).toBeGreaterThan(0)
  })

  test('chances match the weights', () => {
    const dice = new Dice(2)
    let pearls = 0
    for (let i = 0; i < 20_000; i++) if (rollLoot(content, fine, { dice })[0].item === 'pearl') pearls++
    expect(pearls / 20_000).toBeCloseTo(0.02, 2)
  })

  test('pity ends a run of bad luck', () => {
    const dice = new Dice(2)
    const pity = new Map<string, number>()
    let since = 0
    let longest = 0
    for (let i = 0; i < 2000; i++) {
      since++
      if (rollLoot(content, fine, { dice, pity })[0].item !== 'pearl') continue
      longest = Math.max(longest, since)
      since = 0
    }
    expect(longest).toBe(5)
  })

  test('luck brings better things', () => {
    const pearls = (luck: number) => {
      const dice = new Dice(9)
      let n = 0
      for (let i = 0; i < 10_000; i++) if (rollLoot(content, fine, { dice, luck })[0].item === 'pearl') n++
      return n
    }
    // A rare thing has rank 2, so luck of 1 makes it three times as likely.
    expect(pearls(1) / pearls(0)).toBeCloseTo(3, 0)
  })

  test('a table that leads to itself is an error that names it', () => {
    const loop = defineLoot({ id: 'loop', table: [{ table: 'loop', weight: 1 }] })
    expect(() => rollLoot(collectContent({ loop }), loop, { dice: new Dice(1) })).toThrow('The loot table "loop" leads back to itself.')
  })
})

describe('shops', () => {
  const open = (o: Parameters<typeof start>[1] = {}) => {
    const s = start(all, o)
    s.story.clock.set(1, 10)
    s.hero.give('coin', 100)
    return s
  }

  test('open while the keeper is at work', () => {
    const { rpg, story } = open()
    expect(rpg.shops.whyClosed(shop)).toBe(null)
    story.clock.advance(9)
    expect(rpg.shops.whyClosed(shop)).toBe('Closed while Ilse is away')
    const refused = hear<{ because: string }>(story, 'story:refused')
    story.apply(openShop(shop))
    expect([rpg.shop, refused[0].because]).toEqual([null, 'Closed while Ilse is away'])
    story.apply(killPerson(baker))
    expect(rpg.shops.whyClosed(shop)).toBe('Ilse is gone')
  })

  test('the screen opens and closes', () => {
    const { rpg, story } = open()
    const said = hear(story, 'rpg:shop')
    story.apply(openShop(shop))
    expect(rpg.shop).toBe('bread-shop')
    rpg.closeShop()
    rpg.closeShop()
    expect(said).toEqual([
      { shop: 'bread-shop', open: true },
      { shop: 'bread-shop', open: false },
    ])
  })

  test('buying takes money and stock, and says what stands in the way', () => {
    const { rpg, hero, story } = open()
    expect(rpg.shops.buy(shop, 0, hero, 2)).toEqual({ ok: true, price: 12 })
    expect([hero.count('coin'), hero.count('bread')]).toEqual([88, 2])
    expect(rpg.shops.stock(shop, hero)).toEqual([
      { index: 0, item: 'bread', price: 6, left: 1, affordable: true },
      { index: 1, item: 'axe', price: 60, left: null, affordable: true },
    ])
    expect(rpg.shops.buy(shop, 0, hero, 2)).toEqual({ ok: false, because: 'Only 1 left' })
    rpg.shops.buy(shop, 0, hero)
    expect(rpg.shops.buy(shop, 0, hero)).toEqual({ ok: false, because: 'Sold out' })
    rpg.shops.buy(shop, 1, hero)
    expect(rpg.shops.buy(shop, 1, hero)).toEqual({ ok: false, because: "Can't afford it" })
    expect(rpg.shops.buy(shop, 2, hero)).toEqual({ ok: false, because: 'Not for sale' })
    expect(hero.inventory.ofKind('weapon')[0].make?.affixes).toHaveLength(1)
    // Twelve hours after the first sale the shelf is full again. By then she has gone home and come back.
    story.clock.advance(24)
    expect(rpg.shops.stock(shop, hero)[0].left).toBe(3)
  })

  test('friends pay less, and their faction has a say', () => {
    const { rpg, story } = open()
    const price = () => rpg.shops.priceToBuy(shop, 1)
    expect(price()).toBe(60)
    story.apply(changeBond(baker, 100))
    // 100 × 0.6 of 80 is three quarters of the whole discount.
    expect(rpg.shops.priceFactor(shop)).toBeCloseTo(1 - 0.75 * 0.2)
    story.apply(changeStanding(folk, 100))
    expect([rpg.shops.priceFactor(shop), price()]).toEqual([0.8, 48])
    story.apply([changeBond(baker, -110), changeStanding(folk, -120)])
    expect(rpg.shops.priceFactor(shop)).toBeCloseTo(1 + ((10 * 0.6 + 20 * 0.4) / 80) * 0.35)
  })

  test('selling pays a share, and can be undone', () => {
    const { rpg, hero } = open()
    hero.give('ore', 10)
    const uid = hero.inventory.stacks.find((s) => s.item === 'ore')?.uid ?? 0
    expect(rpg.shops.sell(shop, uid, hero, 4)).toEqual({ ok: true, price: 8 })
    expect([hero.count('coin'), hero.count('ore')]).toEqual([108, 6])
    expect(rpg.shops.undoSale(shop, 0, hero)).toEqual({ ok: true, price: 8 })
    expect([hero.count('coin'), hero.count('ore'), rpg.shops.buyback(shop)]).toEqual([100, 10, []])
    expect(rpg.shops.undoSale(shop, 0, hero)).toEqual({ ok: false, because: 'No longer here' })
  })

  test('some things can not be sold', () => {
    const { rpg, hero } = open()
    for (const i of ['relic', 'bread', 'ore']) hero.give(i)
    const sell = (item: string) => rpg.shops.sell(shop, hero.inventory.stacks.find((s) => s.item === item)?.uid ?? -1, hero)
    expect(sell('relic')).toEqual({ ok: false, because: 'Too important to sell' })
    expect(sell('bread')).toEqual({ ok: false, because: "The bakery doesn't buy these" })
    const ores = hero.inventory.stacks.find((s) => s.item === 'ore')
    if (ores) ores.kept = true
    expect(sell('ore')).toEqual({ ok: false, because: 'Marked as a favorite' })
    expect(sell('flour')).toEqual({ ok: false, because: "You don't have that many" })
  })

  test('the price is checked before anything changes hands', () => {
    const { rpg, hero } = open({ bag: { mode: 'slots', slots: 1 } })
    hero.give('ore')
    expect(rpg.shops.buy(shop, 0, hero)).toEqual({ ok: false, because: 'No room to carry it' })
    expect([hero.count('coin'), rpg.shops.stock(shop, hero)[0].left]).toEqual([100, 3])
  })
})

describe('making things', () => {
  test('a recipe uses what it lists, at the right place', () => {
    const { rpg, hero, story } = start(all)
    const made = hear(story, 'rpg:craft')
    hero.give('flour', 7)
    expect(rpg.crafting.craft(loaf, hero)).toEqual({ ok: false, because: 'Needs an oven' })
    expect(rpg.crafting.craft(loaf, hero, { station: 'oven', count: 2 })).toEqual({ ok: true, made: 'bread', count: 4 })
    expect([hero.count('flour'), hero.count('bread')]).toEqual([1, 4])
    expect(rpg.crafting.craft(loaf, hero, { station: 'oven' })).toEqual({ ok: false, because: 'Needs 2 more Flour' })
    expect(made).toEqual([{ recipe: 'loaf', item: 'bread', count: 4 }])
  })

  test('others have to be learned, and may need a level', () => {
    const { rpg, hero, story } = start(all)
    hero.give('ore', 4)
    hero.give('coin', 5)
    expect(rpg.crafting.whyNot(smith, hero)).toBe("You don't know how")
    expect(rpg.crafting.list(hero).map((r) => r.id)).toEqual(['loaf'])
    story.apply(learnRecipe(smith))
    expect(rpg.crafting.whyNot(smith, hero)).toBe('Requires level 2')
    hero.levels.jumpTo(2)
    expect(rpg.crafting.list(hero)[1]).toEqual({
      id: 'smith',
      name: 'A good axe',
      makes: 'axe',
      count: 1,
      parts: [
        { id: 'ore', name: 'Ore', need: 4, have: 4 },
        { id: 'coin', name: 'Coin', need: 5, have: 5 },
      ],
      because: null,
    })
    rpg.crafting.craft(smith, hero)
    expect([hero.count('ore'), hero.count('coin')]).toEqual([0, 0])
    expect(hero.inventory.ofKind('weapon')[0].make?.rarity).toBe('epic')
  })

  test('a skill or an item can teach a recipe too', () => {
    const { rpg, hero } = start(all)
    hero.teach('recipe', 'smith')
    expect(rpg.crafting.knows(smith, hero)).toBe(true)
  })

  test('improving costs more each time and adds a tenth, worn or not', () => {
    const { rpg, hero } = start({ ...all, sharp: undefined })
    hero.give('axe')
    const { uid } = hero.inventory.stacks[0]
    hero.equipment.equip(uid)
    expect(rpg.crafting.upgradeCost(hero, uid)).toEqual({ ore: 2, coin: 10 })
    expect(rpg.crafting.upgrade(hero, uid)).toEqual({ ok: false, because: 'Needs 2 more Ore' })
    hero.give('ore', 6)
    hero.give('coin', 30)
    expect(rpg.crafting.upgrade(hero, uid).ok).toBe(true)
    expect([hero.sheet.get('attack'), rpg.crafting.upgradeCost(hero, uid)]).toEqual([21, { ore: 4, coin: 20 }])
    rpg.crafting.upgrade(hero, uid)
    expect([hero.sheet.get('attack'), hero.count('ore'), hero.count('coin'), rpg.crafting.upgradeCost(hero, uid)]).toEqual([22, 0, 0, null])
  })

  test('gems go in and come out', () => {
    const { rpg, hero } = start(all)
    hero.give('axe')
    hero.give('pearl', 2)
    const [axeStack, gems] = hero.inventory.stacks
    hero.equipment.equip(axeStack.uid)
    expect(rpg.crafting.socket(hero, axeStack.uid, gems.uid).ok).toBe(true)
    expect([hero.sheet.get('luck'), hero.count('pearl')]).toEqual([0.1, 1])
    expect(rpg.crafting.socket(hero, axeStack.uid, gems.uid)).toEqual({ ok: false, because: 'No empty socket' })
    expect(rpg.crafting.unsocket(hero, axeStack.uid, 0).ok).toBe(true)
    expect([hero.sheet.get('luck'), hero.count('pearl')]).toEqual([0, 2])
  })

  test('enchanting rolls the affixes again', () => {
    const { rpg, hero } = start(all, { seed: 3 })
    hero.give('axe')
    hero.give('ore', 1)
    const { uid } = hero.inventory.stacks[0]
    const before = structuredClone(hero.inventory.stacks[0].make?.affixes)
    expect(rpg.crafting.enchant(hero, uid, { ore: 1 }).ok).toBe(true)
    expect(hero.inventory.find(uid)?.make?.affixes).not.toEqual(before)
    expect(rpg.crafting.enchant(hero, uid, { ore: 1 })).toEqual({ ok: false, because: 'Needs 1 more Ore' })
  })

  test('mending costs by how worn it is', () => {
    const { rpg, hero } = start({ ...all, sharp: undefined })
    hero.give('axe')
    hero.give('coin', 40)
    const { uid } = hero.inventory.stacks[0]
    hero.equipment.equip(uid)
    expect(rpg.crafting.repair(hero, uid)).toEqual({ ok: false, because: "Doesn't need mending" })
    hero.equipment.use('main', 50)
    expect([hero.sheet.get('attack'), rpg.crafting.repairCost(hero, uid)]).toEqual([10, 30])
    expect(rpg.crafting.repair(hero, uid)).toEqual({ ok: true, price: 30 })
    expect([hero.sheet.get('attack'), hero.count('coin')]).toEqual([20, 10])
  })

  test('taking something apart returns some of what went in', () => {
    const { rpg, hero } = start(all)
    hero.give('axe')
    const s = hero.inventory.stacks[0]
    if (s.make) s.make.upgrades = 2
    expect(rpg.crafting.salvage(hero, s.uid)).toEqual({ ok: true, got: { ore: 4 } })
    expect([hero.count('axe'), hero.count('ore')]).toEqual([0, 4])
    expect(rpg.crafting.salvage(hero, hero.inventory.stacks[0].uid)).toEqual({ ok: false, because: "Can't be taken apart" })
  })
})

describe('gathering', () => {
  test('a spot needs its tool, gives what it says, and grows back', () => {
    const { rpg, hero, story } = start(all)
    expect(rpg.gathering.whyNot(vein, hero)).toBe('Needs a pickaxe')
    hero.give('pick')
    expect(rpg.gathering.gather(vein, hero, 'north')).toEqual([{ item: 'ore', count: 4 }])
    expect([hero.count('ore'), hero.masteries.view()[0].progress]).toEqual([4, 0.1])
    expect([rpg.gathering.whyNot(vein, hero, 'north'), rpg.gathering.isReady(vein, 'south')]).toEqual(['Not grown back yet', true])
    story.clock.advance(10)
    story.apply(gatherFrom(vein, 'north'))
    expect(hero.count('ore')).toBe(8)
  })

  test('some spots only give once', () => {
    const { rpg, hero } = start(all)
    expect(rpg.gathering.gather(grave, hero)).toHaveLength(1)
    expect([rpg.gathering.gather(grave, hero), rpg.gathering.whyNot(grave, hero)]).toEqual([null, 'Nothing left'])
  })
})

test('the validator follows things through shops, loot, and recipes', () => {
  const issues = validateContent(
    collectContent({
      ...all,
      lonely: defineLoot({ id: 'lonely', table: [{ item: flour }] }),
      backward: defineLoot({ id: 'backward', always: [{ item: ore, count: [5, 2] }] }),
    }),
  )
  const said = issues.map((i) => `${i.kind} ${i.id}: ${i.message}`)
  expect(said).toContain('loot lonely: This needs a `weight`. Put it in `always` if it should drop every time.')
  expect(said).toContain('loot backward: The count is backward: 5 to 2.')
  expect(said.find((m) => m.startsWith('recipe smith'))).toMatch(/Nobody can learn this recipe/)
  expect(said.filter((m) => m.startsWith('shop bread-shop')).at(-1)).toMatch(/Nothing opens this shop/)
  expect(said.filter((m) => m.startsWith('loot chest')).at(-1)).toMatch(/Nobody drops this/)
})
