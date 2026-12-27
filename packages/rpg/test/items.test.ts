import {
  applyStatus,
  coreStats,
  defineAffix,
  defineCurrency,
  defineItem,
  defineItemSet,
  defineStats,
  grantsOf,
  hasRoomFor,
  heal,
  isWearing,
  itemName,
  makeItem,
  worthOf,
} from '@gf/rpg'
import { collectContent, Dice, defineFacts, giveItem, hasItem, takeItem, validateContent } from '@gf/story'
import { describe, expect, test } from 'vitest'
import { hear, start } from './trial.ts'

const stats = defineStats({ ...coreStats, wit: { name: 'Wit', base: 1 } })
const f = defineFacts({ sworn: false })
const coin = defineCurrency({ id: 'coin', name: 'Coin', plural: 'Coins', max: 500 })
const soup = defineItem({
  id: 'soup',
  name: 'Soup',
  kind: 'consumable',
  stack: 5,
  weight: 1,
  value: 4,
  use: [heal(30), applyStatus('regen')],
  cooldown: 10,
})
const ore = defineItem({ id: 'ore', name: 'Ore', kind: 'material', stack: 10, weight: 3, value: 2, size: [1, 1] })
const letter = defineItem({ id: 'letter', name: 'Letter', kind: 'key' })
const staff = defineItem({
  id: 'staff',
  name: 'Ash staff',
  kind: 'weapon',
  slot: 'main',
  alsoFills: ['off'],
  size: [1, 4],
  value: 40,
  tags: ['staff'],
  affixes: [0, 0],
  gives: [stats.add('attack', 10), stats.percent('critDamage', 20)],
})
const sword = defineItem({
  id: 'sword',
  name: 'Sword',
  kind: 'weapon',
  slot: 'main',
  size: [1, 3],
  value: 50,
  durability: 4,
  sockets: 1,
  affixes: [1, 1],
  gives: [stats.add('attack', 12)],
})
const shield = defineItem({
  id: 'shield',
  name: 'Shield',
  kind: 'armor',
  slot: 'off',
  size: [2, 2],
  value: 30,
  gives: [stats.add('defense', 8)],
})
const kit = defineItemSet({
  id: 'kit',
  name: 'Warden’s kit',
  bonuses: { 2: [stats.add('defense', 5)], 3: [stats.percent('maxHp', 20), { unlock: 'move', id: 'wade' }] },
})
const coat = defineItem({ id: 'coat', name: 'Coat', kind: 'armor', slot: 'body', set: kit, gives: [stats.add('defense', 4)] })
const boots = defineItem({ id: 'boots', name: 'Boots', kind: 'armor', slot: 'feet', set: kit, gives: [stats.add('defense', 2)] })
const hat = defineItem({
  id: 'hat',
  name: 'Hat',
  kind: 'armor',
  slot: 'head',
  set: kit,
  level: 3,
  needs: f.has('sworn'),
  gives: [stats.add('defense', 1)],
})
const band = defineItem({ id: 'band', name: 'Band', kind: 'trinket', slot: 'ring', gives: [stats.add('wit', 1)] })
const keen = defineAffix({ id: 'keen', name: 'Keen', on: ['weapon'], group: 'edge', gives: [stats.roll('critChance', [0.02, 0.06])] })
const heron = defineAffix({
  id: 'heron',
  name: 'of the heron',
  on: ['staff'],
  place: 'after',
  level: [5, 99],
  gives: [stats.roll('attack', [5, 9], 'percent')],
})
const all = { stats, f, coin, soup, ore, letter, staff, sword, shield, kit, coat, boots, hat, band, keen, heron }

describe('carrying things', () => {
  test('things stack up to a limit, and the smallest stacks go first', () => {
    const { hero } = start(all)
    hero.give('soup', 7)
    expect(hero.inventory.stacks.map((s) => s.count)).toEqual([5, 2])
    hero.take('soup', 3)
    expect(hero.inventory.stacks.map((s) => s.count)).toEqual([4])
    expect([hero.take('soup', 5), hero.count('soup')]).toEqual([false, 4])
    expect(() => hero.give('soop')).toThrow(/soop.*soup/s)
  })

  test('a bag of slots fills up, and the rest waits for room', () => {
    const { hero, story } = start(all, { bag: { mode: 'slots', slots: 2 } })
    const full = hear(story, 'rpg:full')
    hero.give('soup', 5)
    hero.give('ore', 14)
    expect([hero.count('ore'), hero.waiting]).toEqual([10, [{ item: 'ore', count: 4 }]])
    expect(full).toEqual([{ character: 'you', waiting: 1 }])
    expect(story.check(hasRoomFor(ore))).toBe(false)
    // What the story needs always fits.
    hero.give('letter')
    expect([hero.count('letter'), hero.inventory.burden]).toEqual([1, { value: 2, max: 2 }])
    hero.take('soup', 5)
    expect([hero.count('ore'), hero.waiting]).toEqual([14, []])
  })

  test('a bag with a weight limit can follow a stat', () => {
    const { hero } = start(all, { bag: { mode: 'weight', limit: () => hero.sheet.get('carry') } })
    expect([hero.inventory.room(ore), hero.inventory.room(letter)]).toEqual([20, Number.POSITIVE_INFINITY])
    hero.give('ore', 19)
    expect([hero.inventory.burden, hero.inventory.room(ore), hero.inventory.room(soup)]).toEqual([{ value: 57, max: 60 }, 1, 3])
    hero.sheet.apply('mule', [stats.add('carry', 30)])
    expect(hero.inventory.room(ore)).toBe(11)
  })

  test('on a grid, things take the cells they cover', () => {
    const { hero } = start(all, { bag: { mode: 'grid', width: 4, height: 4 } })
    const { inventory } = hero
    hero.give('staff')
    hero.give('shield')
    hero.give('shield')
    // A staff down the left, a shield beside it, and the second below that.
    expect(inventory.stacks.map((s) => [s.item, s.x, s.y])).toEqual([
      ['staff', 0, 0],
      ['shield', 1, 0],
      ['shield', 1, 2],
    ])
    expect([inventory.burden, inventory.room(shield), inventory.room(ore), inventory.room(staff)]).toEqual([
      { value: 12, max: 16 },
      0,
      40,
      1,
    ])
    const [pole, one] = inventory.stacks
    expect(inventory.move(one.uid, { x: 2, y: 0 })).toBe(true)
    expect([one.x, one.y]).toEqual([2, 0])
    expect(inventory.move(one.uid, { x: 3, y: 0 })).toBe(false)
    // A staff can't trade places with a shield that wouldn't fit where it stood.
    expect(inventory.move(pole.uid, { x: 2, y: 0 })).toBe(false)
    expect([pole.x, pole.y]).toEqual([0, 0])
  })

  test('things of the same size trade places, and stacks merge', () => {
    const { hero } = start(all, { bag: { mode: 'grid', width: 3, height: 1 } })
    const { inventory } = hero
    hero.give('ore', 4)
    hero.give('soup', 1)
    const [ores, soups] = inventory.stacks
    inventory.move(ores.uid, { x: 1, y: 0 })
    expect([ores.x, soups.x]).toEqual([1, 0])
    const half = inventory.split(ores.uid, 3)
    expect([half?.count, ores.count, half?.x]).toEqual([3, 1, 2])
    inventory.move(ores.uid, { x: 2, y: 0 })
    expect(inventory.stacks.map((s) => [s.item, s.count])).toEqual([
      ['ore', 4],
      ['soup', 1],
    ])
  })

  test('sorting merges stacks and puts them in order', () => {
    const { hero } = start(all)
    const { inventory } = hero
    hero.give('soup', 3)
    hero.give('band')
    hero.give('ore', 10)
    inventory.split(inventory.stacks[0].uid, 1)
    inventory.sort('name')
    expect(inventory.stacks.map((s) => [s.item, s.count])).toEqual([
      ['band', 1],
      ['ore', 10],
      ['soup', 3],
    ])
    inventory.sort('value')
    expect(inventory.stacks.map((s) => s.item)).toEqual(['soup', 'ore', 'band'])
    inventory.move(inventory.stacks[2].uid, { before: inventory.stacks[0].uid })
    expect(inventory.stacks.map((s) => s.item)).toEqual(['band', 'soup', 'ore'])
  })

  test('the story sees the same bag, and hears when it changes', () => {
    const { hero, story } = start(all)
    const heard = hear(story, 'story:item')
    story.apply([giveItem(soup, 2), giveItem(coin, 30)])
    expect([story.check(hasItem(soup, 2)), hero.count('coin'), hero.wallet.count('coin')]).toEqual([true, 30, 30])
    story.apply(takeItem(coin, 10))
    expect(heard).toEqual([
      { item: 'soup', count: 2 },
      { item: 'coin', count: 30 },
      { item: 'coin', count: 20 },
    ])
  })

  test('money has a limit and follows the stat for it, and can not be overspent', () => {
    const { hero, story } = start(all)
    const money = hear(story, 'rpg:money')
    hero.sheet.apply('charm', [stats.percent('goldGain', 50)])
    hero.collect([{ item: 'coin', count: 100 }])
    expect(hero.count('coin')).toBe(150)
    hero.give('coin', 400)
    expect(hero.count('coin')).toBe(500)
    expect([hero.take('coin', 501), hero.count('coin')]).toEqual([false, 500])
    expect(money.at(-1)).toEqual({ currency: 'coin', by: 350, now: 500 })
  })
})

describe('using things', () => {
  test('a consumable does what it says, is used up, and then has to wait', () => {
    const { hero, rpg } = start(all)
    hero.give('soup', 2)
    hero.body.hurt(50, 'physical', '', 0, null)
    expect(hero.use(soup)).toBe(true)
    expect([hero.body.hp, hero.count('soup'), hero.statuses.has('regen')]).toEqual([80, 1, true])
    expect([hero.use(soup), hero.whyNotUse(hero.inventory.stacks[0].uid)]).toEqual([false, 'Not yet'])
    rpg.tick(4)
    expect(hero.cooldownOf(soup)).toBeCloseTo(6)
    // Four beats of regeneration, at 2% each.
    expect(hero.body.hp).toBe(88)
    rpg.tick(6.1)
    expect(hero.use(soup)).toBe(true)
  })

  test('it says why something can not be used', () => {
    const { hero } = start(all)
    hero.give('ore')
    expect([hero.whyNotUse(hero.inventory.stacks[0].uid), hero.use(soup)]).toEqual(["Can't be used", false])
  })
})

describe('wearing things', () => {
  const uidOf = (hero: ReturnType<typeof start>['hero'], item: string) => hero.inventory.stacks.find((s) => s.item === item)?.uid ?? -1

  test('equipment changes stats, and the old piece goes back in the bag', () => {
    const { hero, story } = start(all)
    const worn = hear(story, 'rpg:equip')
    hero.give('sword')
    hero.give('shield')
    hero.give('staff')
    expect(hero.equipment.equip(uidOf(hero, 'sword'))).toBe(true)
    expect(hero.equipment.equip(uidOf(hero, 'shield'))).toBe(true)
    expect([hero.sheet.get('attack'), hero.sheet.get('defense')]).toEqual([22, 8])
    // A staff takes both hands.
    hero.equipment.equip(uidOf(hero, 'staff'))
    expect([hero.sheet.get('attack'), hero.sheet.get('defense'), hero.sheet.get('critDamage')]).toEqual([20, 0, 1.5 * 1.2])
    expect(hero.inventory.stacks.map((s) => s.item).sort()).toEqual(['shield', 'sword'])
    // And comes off again when a shield goes on.
    hero.equipment.equip(uidOf(hero, 'shield'))
    expect([hero.equipment.get('main'), hero.equipment.get('off')?.item, hero.count('staff')]).toEqual([null, 'shield', 1])
    expect(worn.at(-1)).toEqual({ character: 'you', slot: 'off', item: 'shield' })
    expect(story.check(isWearing(shield))).toBe(true)
  })

  test('nothing is lost when there is no room to take something off', () => {
    const { hero } = start(all, { bag: { mode: 'slots', slots: 2 } })
    hero.give('sword')
    hero.equipment.equip(uidOf(hero, 'sword'))
    hero.give('shield')
    hero.equipment.equip(uidOf(hero, 'shield'))
    hero.give('staff')
    hero.give('ore')
    // Two pieces would have to come off, and only the staff's slot is free.
    expect(hero.equipment.equip(uidOf(hero, 'staff'))).toBe(false)
    expect([hero.equipment.get('main')?.item, hero.equipment.get('off')?.item]).toEqual(['sword', 'shield'])
    expect(hero.inventory.stacks.map((s) => s.item).sort()).toEqual(['ore', 'staff'])
    expect([hero.sheet.get('attack'), hero.sheet.get('defense')]).toEqual([22, 8])
    expect(hero.equipment.unequip('main')).toBe(false)
  })

  test('two rings fit in two slots', () => {
    const { hero } = start(all)
    hero.give('band', 3)
    for (let i = 0; i < 3; i++) hero.equipment.equip(uidOf(hero, 'band'))
    expect([hero.equipment.all().map((w) => w.slot), hero.sheet.get('wit'), hero.count('band')]).toEqual([['ring', 'ring-2'], 3, 3])
  })

  test('sets give more for each piece, and take it back', () => {
    const { hero, story } = start(all)
    for (const i of ['coat', 'boots', 'hat']) hero.give(i)
    hero.equipment.equip(uidOf(hero, 'coat'))
    hero.equipment.equip(uidOf(hero, 'boots'))
    expect(hero.sheet.get('defense')).toBe(4 + 2 + 5)
    expect(hero.equipment.whyNot('hat')).toBe('Requires level 3')
    hero.levels.jumpTo(3)
    expect(hero.equipment.whyNot('hat')).toMatch(/^Requires /)
    story.facts.set('sworn')
    expect(hero.equipment.equip(uidOf(hero, 'hat'))).toBe(true)
    expect([hero.sheet.get('maxHp'), hero.knows('move', 'wade')]).toEqual([Math.round(118 * 1.2), true])
    expect(hero.equipment.sets()).toEqual([
      {
        id: 'kit',
        name: 'Warden’s kit',
        worn: 3,
        bonuses: [
          { need: 2, active: true },
          { need: 3, active: true },
        ],
      },
    ])
    hero.equipment.unequip('body')
    expect([hero.sheet.get('maxHp'), hero.knows('move', 'wade')]).toEqual([118, false])
  })

  test('a comparison counts sets, both hands, and what comes off', () => {
    const { hero } = start(all)
    for (const i of ['sword', 'shield', 'coat']) hero.give(i)
    for (const i of ['sword', 'shield', 'coat']) hero.equipment.equip(uidOf(hero, i))
    const by = (list: { stat: string; from: number; to: number }[]) => Object.fromEntries(list.map((c) => [c.stat, [c.from, c.to]]))
    const swap = by(hero.equipment.compare({ item: 'staff' }))
    expect(swap).toMatchObject({ attack: [22, 20], defense: [12, 4], critDamage: [1.5, 1.5 * 1.2] })
    expect(by(hero.equipment.compare({ item: 'boots' }))).toEqual({ defense: [12, 19] })
    expect(hero.sheet.get('attack')).toBe(22)
  })

  test('outfits change everything at once', () => {
    const { hero } = start(all)
    for (const i of ['sword', 'shield', 'staff', 'coat']) hero.give(i)
    hero.equipment.equip(uidOf(hero, 'sword'))
    hero.equipment.equip(uidOf(hero, 'shield'))
    hero.equipment.saveOutfit('fight')
    hero.equipment.equip(uidOf(hero, 'staff'))
    hero.equipment.equip(uidOf(hero, 'coat'))
    hero.equipment.saveOutfit('walk')
    const worn = () =>
      hero.equipment
        .all()
        .map((w) => w.stack.item)
        .sort()
    hero.equipment.wearOutfit('fight')
    expect(worn()).toEqual(['shield', 'sword'])
    hero.equipment.wearOutfit('walk')
    expect([worn(), hero.equipment.outfitNames, hero.equipment.wearOutfit('swim')]).toEqual([['coat', 'staff'], ['fight', 'walk'], false])
  })

  test('something worn out gives nothing until it is mended', () => {
    const { hero } = start(all)
    hero.give('sword')
    hero.equipment.equip(uidOf(hero, 'sword'))
    expect([hero.equipment.use('main', 3), hero.sheet.get('attack')]).toEqual([false, 22])
    expect([hero.equipment.use('main'), hero.sheet.get('attack'), hero.equipment.get('main')?.item]).toEqual([true, 10, 'sword'])
    expect(hero.equipment.use('main')).toBe(false)
  })

  test('giving away something worn takes it off', () => {
    const { hero } = start(all)
    hero.give('coat')
    hero.equipment.equip(uidOf(hero, 'coat'))
    expect([hero.count('coat'), hero.take('coat'), hero.count('coat'), hero.sheet.get('defense')]).toEqual([1, true, 0, 0])
  })

  test('the best gear can be put on by itself', () => {
    const { hero } = start(all)
    for (const i of ['staff', 'sword', 'shield', 'coat', 'boots', 'ore']) hero.give(i)
    hero.wearBest()
    expect(
      hero.equipment
        .all()
        .map((w) => w.stack.item)
        .sort(),
    ).toEqual(['boots', 'coat', 'shield', 'sword'])
  })
})

describe('what makes a piece special', () => {
  const content = collectContent({ ...all })

  test('affixes fit the kind and level of item, and the same dice give the same ones', () => {
    const low = makeItem(content, sword, { dice: new Dice(4) })
    expect(low.affixes.map((a) => a.id)).toEqual(['keen'])
    expect(low.affixes[0].values[0]).toBeGreaterThanOrEqual(0.02)
    expect(low.affixes[0].values[0]).toBeLessThanOrEqual(0.06)
    expect(makeItem(content, sword, { dice: new Dice(4) })).toEqual(low)
    expect(makeItem(content, staff, { dice: new Dice(1), level: 1 }).affixes).toEqual([])
    const fine = makeItem(content, staff, { dice: new Dice(1), level: 9, rarity: 'epic' })
    expect(fine.affixes.map((a) => a.id).sort()).toEqual(['heron', 'keen'])
    expect(itemName(content, { item: 'staff', make: { ...fine, upgrades: 2 } })).toMatch(/^Keen ash staff of the heron \+2$/)
  })

  test('its gifts add up from the item, its affixes, and its gems', () => {
    const make = { level: 1, affixes: [{ id: 'keen', values: [0.04] }], gems: ['band'], upgrades: 2 }
    expect(grantsOf(content, { item: 'sword', make })).toEqual([
      { stat: 'attack', add: 14.4 },
      { stat: 'critChance', add: 0.04 },
      { stat: 'wit', add: 1 },
    ])
    expect(grantsOf(content, { item: 'sword', make: { ...make, wear: 0 } })).toEqual([])
  })

  test('its worth follows rarity, affixes, and wear', () => {
    const make = { level: 1, affixes: [], gems: [], upgrades: 0, wear: 4 }
    expect(worthOf(content, { item: 'sword' })).toBe(50)
    expect(worthOf(content, { item: 'sword', make: { ...make, rarity: 'rare' } })).toBe(150)
    expect(worthOf(content, { item: 'sword', make: { ...make, affixes: [{ id: 'keen', values: [0.04] }] } })).toBe(68)
    expect(worthOf(content, { item: 'sword', make: { ...make, wear: 0 } })).toBe(20)
  })

  test('the validator catches items that do not make sense', () => {
    const odd = defineItem({ id: 'odd', name: 'Odd', kind: 'gadget', sockets: 2, rarity: 'shiny', affixes: [3, 1], salvage: { orr: 1 } })
    const said = validateContent(collectContent({ ...all, odd }))
      .filter((i) => i.id === 'odd')
      .map((i) => i.message)
    expect(said).toContain("This has equipment features but no `slot`, so it can't be worn.")
    expect(said).toContain('"shiny" isn\'t a rarity. Known ones: common, uncommon, rare, epic, legendary.')
    expect(said).toContain('The affix range is backward: 3 to 1.')
    expect(said).toContain('Nothing gives, sells, drops, or makes this item, so players will never see it.')
    expect(said.find((m) => m.includes('orr'))).toMatch(/ore/)
  })
})
