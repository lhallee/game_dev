import {
  coreStats,
  defineBoon,
  defineCurrency,
  defineFoe,
  defineGather,
  defineItem,
  defineLevels,
  defineLoot,
  defineMastery,
  defineRecipe,
  defineShop,
  defineSkillTree,
  defineStats,
  economyFlow,
  foeAtLevel,
  foeRules,
  formatTable,
  heal,
  joinParty,
  leaveParty,
  lootDistribution,
  Rpg,
  rpgOf,
  timeToKill,
  trialHero,
  xpPacing,
  xpShare,
} from '@gf/rpg'
import { collectContent, defineNpc, definePlace, giveItem, Story } from '@gf/story'
import { describe, expect, test } from 'vitest'
import { hear, start } from './trial.ts'

const stats = defineStats({ ...coreStats })
const levels = defineLevels({ id: 'l', curve: 'flat' })
const coin = defineCurrency({ id: 'coin', name: 'Coin' })
const ember = defineCurrency({ id: 'ember', name: 'Ember', perRun: true })
const berry = defineItem({ id: 'berry', name: 'Berry', kind: 'consumable', value: 2, use: heal(10), cooldown: 5 })
const hide = defineItem({ id: 'hide', name: 'Hide', kind: 'material', value: 5 })
const charm = defineItem({ id: 'charm', name: 'Charm', kind: 'trinket', slot: 'neck', perRun: true, gives: [stats.add('luck', 0.2)] })
const club = defineItem({
  id: 'club',
  name: 'Club',
  kind: 'weapon',
  slot: 'main',
  value: 25,
  tags: ['club'],
  durability: 9,
  gives: [stats.add('attack', 5)],
})
const wolfLoot = defineLoot({
  id: 'wolf-loot',
  always: [{ item: coin, count: 4 }],
  table: [
    { item: hide, weight: 1, pity: 4 },
    { nothing: true, weight: 3 },
  ],
})
const wolf = defineFoe({ id: 'wolf', name: 'Wolf', level: 2, hp: 60, damage: 10, every: 2, xp: 20, loot: wolfLoot, tags: ['beast'] })
const ogre = defineFoe({ id: 'ogre', name: 'Ogre', level: 6, hp: 900, damage: 60, every: 2, xp: 200, tags: ['boss'] })
const tree = defineSkillTree({
  id: 'tree',
  name: 'Tree',
  nodes: { a: { name: 'A', at: [0, 0], ranks: 5, gives: [stats.add('attack', 1)] } },
})
const clubs = defineMastery({ id: 'clubs', name: 'Clubs', trains: ['club'], curve: 'flat', gives: [stats.percent('attack', 10)] })
const gift = defineBoon({ id: 'gift', name: 'Gift', gives: [stats.add('defense', 5)] })
const here = definePlace({ id: 'here', name: 'Here', at: [0, 0], radius: 50 })
const ada = defineNpc({ id: 'ada', name: 'Ada', home: here })
const stall = defineShop({ id: 'stall', name: 'Stall', stock: [{ item: club, count: 1 }, { item: berry }] })
const jam = defineRecipe({ id: 'jam', makes: berry, from: { hide: 1 } })
const bush = defineGather({ id: 'bush', item: berry })
const all = { stats, levels, coin, ember, berry, hide, charm, club, wolfLoot, wolf, ogre, tree, clubs, gift, here, ada, stall, jam, bush }

describe('rewards', () => {
  test('beating something pays experience and loot', () => {
    const { story, hero } = start(all)
    const loot = hear<{ from: string; drops: { item: string }[]; taken: boolean }>(story, 'rpg:loot')
    for (let i = 0; i < 4; i++) story.signal({ type: 'defeat', what: 'wolf' })
    expect([hero.levels.xp, hero.count('coin')]).toEqual([80, 16])
    // By the fourth, bad luck has run out.
    expect(hero.count('hide')).toBeGreaterThan(0)
    expect(loot[0]).toMatchObject({ from: 'wolf', taken: true })
    story.signal({ type: 'defeat', what: 'stranger' })
    expect(hero.levels.xp).toBe(80)
  })

  test('a game that scatters loot on the ground picks it up later', () => {
    const { story, hero } = start(all, { loot: 'drop' })
    const loot = hear<{ drops: []; taken: boolean }>(story, 'rpg:loot')
    story.signal({ type: 'defeat', what: 'wolf' })
    expect([loot[0].taken, hero.count('coin')]).toEqual([false, 0])
    hero.collect(loot[0].drops)
    expect(hero.count('coin')).toBe(4)
  })

  test('enemies grow with level, and weak ones teach less', () => {
    const at = foeAtLevel(wolf, 5)
    expect(at.hp).toBeCloseTo((60 * (1 + 4 * foeRules.hpPerLevel)) / (1 + foeRules.hpPerLevel))
    expect(at.damage).toBeCloseTo((10 * (1 + 4 * foeRules.damagePerLevel)) / (1 + foeRules.damagePerLevel))
    expect(foeAtLevel(wolf)).toMatchObject({ level: 2, hp: 60, damage: 10, xp: 20, hpScale: 1, damageScale: 1 })
    expect([xpShare(1, 5), xpShare(4, 2), xpShare(5, 2), xpShare(40, 2)]).toEqual([1, 1, 0.85, 0.1])
  })
})

describe('a party', () => {
  test('shares a bag and a purse, and grows together', () => {
    const { rpg, story, hero } = start(all)
    const party = hear(story, 'rpg:party')
    story.apply([joinParty(ada, 3), giveItem(club)])
    const ada2 = rpg.character('ada')
    expect([ada2.name, ada2.level, ada2.skills.points, ada2.inventory === hero.inventory]).toEqual(['Ada', 3, 2, true])
    ada2.equipment.equip(hero.inventory.stacks[0].uid)
    expect([ada2.sheet.get('attack'), hero.sheet.get('attack'), hero.count('club')]).toEqual([17, 10, 0])
    story.signal({ type: 'defeat', what: 'wolf' })
    expect([hero.levels.xp, ada2.levels.xp]).toEqual([20, 20])
    story.apply(leaveParty(ada))
    expect(() => rpg.character('ada')).toThrow('"ada" isn\'t in the party. Known characters: you.')
    expect(party).toEqual([
      { character: 'ada', change: 'joined' },
      { character: 'ada', change: 'left' },
    ])
  })

  test('what a companion uses lands on them', () => {
    const { rpg, hero } = start(all)
    const friend = rpg.join(ada)
    hero.give('berry', 2)
    for (const c of [hero, friend]) c.body.hurt(50, 'physical', '', 0, null)
    friend.use('berry')
    expect([hero.body.hp, friend.body.hp, hero.count('berry')]).toEqual([50, 60, 1])
    expect(rpg.acting).toBe(hero)
  })

  test('someone may bring their own bag', () => {
    const { rpg, hero } = start(all)
    const friend = rpg.join(ada, { ownBag: true })
    friend.give('berry')
    expect([hero.count('berry'), friend.count('berry')]).toEqual([0, 1])
  })
})

describe('saving', () => {
  /** Something in every corner of the save. */
  const busy = () => {
    const s = start(all, { bag: { mode: 'slots', slots: 3 }, adaptive: true })
    const { hero, rpg, story } = s
    hero.gainXp(350)
    hero.skills.learn('tree', 'a')
    hero.skills.learn('tree', 'a')
    hero.masteries.practice(['club'], 150)
    hero.boons.take('gift')
    hero.boons.offered = ['gift']
    hero.give('club')
    hero.equipment.equip(hero.inventory.stacks[0].uid)
    hero.equipment.use('main', 2)
    hero.equipment.saveOutfit('work')
    hero.give('coin', 77)
    rpg.shops.buy('stall', 0, hero)
    hero.give('berry', 3)
    hero.give('hide', 100)
    hero.give('charm', 2)
    hero.teach('spell', 'mist')
    hero.sheet.apply('tea', [stats.add('attack', 3)], { seconds: 30, label: 'Tea' })
    hero.statuses.apply('poison')
    hero.statuses.apply('poison')
    hero.body.hurt(40, 'physical', '', 0, null)
    hero.use('berry')
    for (let i = 0; i < 2; i++) rpg.roll('wolf-loot')
    rpg.crafting.learn('jam')
    rpg.gathering.gather('bush', hero, 'by-the-well')
    rpg.difficulty.adjust({ damageTaken: 0.5 })
    rpg.difficulty.fell()
    rpg.difficulty.fell()
    const friend = rpg.join(ada, { level: 2, ownBag: true })
    friend.give('hide', 2)
    story.settle()
    return s
  }

  test('everything comes back as it was', () => {
    const { story, rpg, hero } = busy()
    const saved = story.save()
    const next = start(all, { bag: { mode: 'slots', slots: 3 }, adaptive: true })
    next.story.load(JSON.parse(JSON.stringify(saved)))
    expect(next.story.save()).toEqual(saved)
    const h = next.hero
    expect([h.level, h.skills.rank('tree', 'a'), h.masteries.rank('clubs'), h.boons.all(), h.boons.offered]).toEqual([
      4,
      2,
      1,
      [{ id: 'gift', stacks: 1 }],
      ['gift'],
    ])
    for (const s of ['attack', 'defense', 'maxHp', 'luck']) expect(h.sheet.get(s), s).toBeCloseTo(hero.sheet.get(s))
    expect([h.body.hp, h.statuses.stacks('poison'), h.knows('spell', 'mist')]).toEqual([hero.body.hp, 2, true])
    expect(h.equipment.get('main')).toMatchObject({ item: 'club', make: { wear: 7 } })
    expect([h.equipment.outfitNames, h.waiting.length, h.pity]).toEqual([['work'], hero.waiting.length, hero.pity])
    expect([
      next.rpg.crafting.knows('jam'),
      next.rpg.gathering.isReady('bush', 'by-the-well'),
      next.rpg.shops.stock('stall', h)[0].left,
    ]).toEqual([true, false, 0])
    expect([next.rpg.difficulty.now, next.rpg.difficulty.name]).toEqual([rpg.difficulty.now, 'custom'])
    expect([next.rpg.character('ada').level, next.rpg.character('ada').count('hide'), h.count('hide')]).toEqual([2, 2, hero.count('hide')])
    // Temporary things keep counting from where they were.
    next.rpg.tick(29)
    expect(h.sheet.hasSource('tea')).toBe(true)
    next.rpg.tick(1.1)
    expect(h.sheet.hasSource('tea')).toBe(false)
  })

  test('the dice go on from the same place', () => {
    const { story, rpg } = busy()
    const saved = story.save()
    const after = Array.from({ length: 10 }, () => rpg.roll('wolf-loot'))
    story.load(saved)
    expect(Array.from({ length: 10 }, () => rpg.roll('wolf-loot'))).toEqual(after)
  })

  test('things the game no longer has are dropped, and nothing breaks', () => {
    const saved = busy().story.save()
    const { berry: _b, club: _c, gift: _g, clubs: _m, jam: _j, bush: _u, stall: _s, tree: _t, ...left } = all
    const next = start(left, { bag: { mode: 'slots', slots: 3 } })
    next.story.load(saved)
    const { hero } = next
    expect([hero.level, hero.count('coin'), hero.equipment.all(), hero.boons.all(), hero.masteries.view()]).toEqual([
      4,
      hero.count('coin'),
      [],
      [],
      [],
    ])
    expect(hero.count('hide')).toBeGreaterThan(0)
    // The points spent in the lost tree come back.
    expect(hero.skills.points).toBe(3)
  })

  test('New Game Plus keeps what it names', () => {
    const { story, hero, rpg } = busy()
    const { points } = hero.skills
    story.reset(['level', 'skills', 'money'])
    expect([hero.level, hero.skills.rank('tree', 'a'), hero.skills.points, hero.count('coin') > 0]).toEqual([4, 2, points, true])
    expect([hero.inventory.stacks, hero.equipment.all(), hero.boons.all(), hero.masteries.rank('clubs'), hero.waiting]).toEqual([
      [],
      [],
      [],
      0,
      [],
    ])
    expect([rpg.characters.size, rpg.crafting.knows('jam'), rpg.gathering.isReady('bush', 'by-the-well')]).toEqual([1, false, true])
    expect([hero.body.hp, hero.statuses.view()]).toEqual([hero.body.maxHp, []])
    story.reset()
    expect([hero.level, hero.skills.points, hero.sheet.get('attack'), hero.count('coin'), hero.knows('spell', 'mist')]).toEqual([
      1,
      0,
      10,
      0,
      false,
    ])
  })

  test('what belongs to a run is gone when it ends', () => {
    const { story, hero } = start(all)
    hero.give('charm', 2)
    hero.equipment.equip(hero.inventory.stacks[0].uid)
    hero.give('ember', 50)
    hero.give('coin', 5)
    story.events.emit('story:run', { change: 'won' } as never)
    expect([hero.count('charm'), hero.sheet.get('luck'), hero.count('ember'), hero.count('coin')]).toEqual([0, 0, 0, 5])
  })
})

describe('mistakes', () => {
  test('content that needs progression says how to get it', () => {
    const story = new Story({ content: collectContent({ ...all }) })
    expect(() => rpgOf(story)).toThrow(/Install rpgModule\(\) after storyModule\(\)/)
    new Rpg(story)
    expect(() => new Rpg(story)).toThrow('This story already has an Rpg.')
  })
})

describe('balance tools', () => {
  const content = collectContent({ ...all })

  test('a trial hero has the level, skills, and gear asked for', () => {
    const hero = trialHero(content, {
      level: 5,
      gear: [club],
      skills: [
        ['tree', 'a'],
        ['tree', 'a'],
      ],
    })
    expect([hero.level, hero.sheet.get('attack')]).toEqual([5, 10 + 4 + 5 + 2])
  })

  test('time to kill falls with level and gear, and unfair fights are pointed out', () => {
    const t = timeToKill(content, { levels: [1, 5, 10], foes: [wolf, 'ogre'], trials: 100 })
    const seconds = (who: string, level: number) => t.rows.find((r) => r[0] === who && r[2] === level)?.[4] as number
    expect(t.columns).toEqual(['Enemy', 'Level', 'Hero', 'Blows', 'Seconds', 'Health lost', 'Hero lasts'])
    // 60 health at 14 a blow takes 5 blows, a second apart.
    expect(seconds('Wolf', 1)).toBeGreaterThan(4)
    expect(seconds('Wolf', 1)).toBeLessThan(5.1)
    expect(seconds('Wolf', 10)).toBeLessThan(seconds('Wolf', 1))
    expect(seconds('Ogre', 5)).toBeGreaterThan(40)
    const armed = timeToKill(content, { levels: [1], foes: [wolf], gear: [club], trials: 100 })
    expect(armed.rows[0][4]).toBeLessThan(seconds('Wolf', 1))
    const horror = defineFoe({ id: 'horror', name: 'Horror', level: 9, hp: 4000, damage: 80, every: 1, xp: 1 })
    expect(timeToKill(collectContent({ horror }), { levels: [1], trials: 5 }).notes).toEqual([
      'A level 1 hero usually loses to one Horror (level 9).',
    ])
  })

  test('experience pacing shows hours for each level, and where it drags', () => {
    const t = xpPacing(content, { foesPerHour: { wolf: 10 }, questsPerHour: 50, toLevel: 8 })
    // 250 an hour at first. From level 5 on, wolves are worth less and less.
    expect(t.rows[0]).toEqual([2, 100, 250, 0.4, 0.4])
    expect(t.rows.at(-1)?.[2]).toBeLessThan(250)
    const wall = xpPacing(collectContent({ ...all, levels: defineLevels({ id: 'l', curve: (l) => (l < 4 ? 200 : 2000) }) }), {
      foesPerHour: { wolf: 10 },
      toLevel: 6,
      matchLevel: true,
    })
    expect(wall.notes[0]).toMatch(/^Level 5 takes .* times as long as the one before it\.$/)
  })

  test('loot tables show what they really give', () => {
    const t = lootDistribution(content, wolfLoot, { rolls: 4000 })
    const row = Object.fromEntries(t.rows.map((r) => [r[0], r]))
    expect(row.Coin).toEqual(['Coin', '100.0%', 4, 1])
    // One in four, and pity makes it a little better. Never more than four without.
    expect(Number.parseFloat(row.Hide[1] as string)).toBeGreaterThan(27)
    expect(row.Hide[3]).toBe(4)
    expect(t.notes[0]).toMatch(/^Worth \d/)
  })

  test('money in and out shows when things become affordable', () => {
    const t = economyFlow(content, { hours: 20, foesPerHour: { wolf: 10 }, usesPerHour: { berry: 3 } })
    expect(t.rows.map((r) => r[0])).toEqual(['Berry', 'Club'])
    expect(t.rows[1][1]).toBe(25)
    expect(t.rows[1][2]).toBeGreaterThan(0)
    const poor = economyFlow(content, { foesPerHour: {}, usesPerHour: { berry: 3 } })
    expect([poor.rows[0][2], poor.notes.at(-1)]).toEqual([
      'never',
      'Players lose money over time. Raise rewards or lower the price of what they use up.',
    ])
  })

  test('endless money machines are found', () => {
    const flour = defineItem({ id: 'flour', name: 'Flour', kind: 'material', value: 1 })
    const cake = defineItem({ id: 'cake', name: 'Cake', kind: 'consumable', value: 50 })
    const bake = defineRecipe({ id: 'bake', makes: cake, from: { flour: 2 }, known: true })
    const market = defineShop({ id: 'market', name: 'Market', stock: [{ item: flour }], pays: 0.9 })
    const t = economyFlow(collectContent({ coin, flour, cake, bake, market }), { foesPerHour: {}, questsPerHour: 10 })
    expect(t.notes).toContain('Making "Cake" from bought parts earns 18 each time, without end.')
    expect(t.notes.find((n) => n.startsWith('"market" pays'))).toBeDefined()
  })

  test('tables print neatly', () => {
    expect(
      formatTable({
        title: 'T',
        columns: ['Name', 'N'],
        rows: [
          ['a', 1],
          ['long name', 12.345],
        ],
        notes: ['Look here.'],
      }),
    ).toBe(['T', 'Name          N', '---------  ----', 'a             1', 'long name  12.3', '! Look here.'].join('\n'))
  })
})
