import {
  coreStats,
  defineBoon,
  defineLevels,
  defineMastery,
  defineSkillTree,
  defineStats,
  giveBoon,
  giveSkillPoints,
  giveXp,
  hasBoon,
  hasLearned,
  hasSkill,
  Levels,
  offerBoons,
  xpForLevel,
} from '@gf/rpg'
import { collectContent, Dice, defineFacts, validateContent } from '@gf/story'
import { describe, expect, test } from 'vitest'
import { hear, start } from './trial.ts'

const stats = defineStats({ ...coreStats, wit: { name: 'Wit', base: 1 } })

describe('levels', () => {
  test('curves rise as their names say', () => {
    const at = (curve: Parameters<typeof xpForLevel>[0]) => [1, 5, 20].map((l) => xpForLevel(curve, l))
    expect(at('flat')).toEqual([100, 100, 100])
    expect(at('gentle')).toEqual([100, 637, 3135])
    expect(at('steady')).toEqual([100, 1118, 8944])
    expect(at('steep')).toEqual([100, 415, 18370])
    expect(at({ first: 50, power: 2 })).toEqual([50, 1250, 20_000])
    expect(at((l) => l * 10)).toEqual([10, 50, 200])
  })

  test('one large reward can bring several levels, and what is left carries over', () => {
    const l = new Levels({ id: 'l', curve: 'flat', max: 5, skillPoints: (level) => (level % 2 ? 2 : 1) })
    const rose: [number, number][] = []
    l._onLevel = (level, points) => rose.push([level, points])
    expect(l.gain(250)).toBe(2)
    expect([l.level, l.xp, l.progress, l.total]).toEqual([3, 50, 0.5, 250])
    expect(rose).toEqual([
      [2, 1],
      [3, 2],
    ])
    expect(l.gain(-10)).toBe(0)
  })

  test('the highest level is the end of it', () => {
    const l = new Levels({ id: 'l', curve: 'flat', max: 3 })
    l.gain(10_000)
    expect([l.level, l.xp, l.needed, l.progress]).toEqual([3, 0, 0, 1])
    expect(l.gain(100)).toBe(0)
  })

  test('a new level brings points, growth, and full health', () => {
    const { story, hero } = start({ stats, levels: defineLevels({ id: 'l', curve: 'flat', skillPoints: 2 }) })
    const levels = hear(story, 'rpg:level')
    hero.body.hurt(60, 'physical', '', 0, null)
    story.apply(giveXp(100))
    expect(levels).toEqual([{ character: 'you', level: 2, points: 2 }])
    expect([hero.level, hero.skills.points, hero.sheet.get('maxHp'), hero.body.hp]).toEqual([2, 2, 109, 109])
  })

  test('experience follows the stat for it', () => {
    const { hero } = start({ stats })
    hero.sheet.apply('book', [stats.percent('xpGain', 50)])
    hero.gainXp(40)
    expect(hero.levels.xp).toBeCloseTo(60)
  })
})

describe('skill trees', () => {
  const f = defineFacts({ 'met-hermit': false })
  const tree = defineSkillTree({
    id: 'path',
    name: 'The path',
    nodes: {
      root: { name: 'Root', at: [0, 0], ranks: 3, about: 'Hit {attack} harder.', gives: [stats.add('attack', 2)] },
      left: { name: 'Left', at: [-1, 1], after: 'root', cost: 2, gives: [{ unlock: 'spell', id: 'mist' }] },
      right: { name: 'Right', at: [1, 1], after: 'root', gives: [stats.percent('maxHp', 10)] },
      both: {
        name: 'Both',
        at: [0, 2],
        after: ['left', 'right'],
        needsAll: true,
        gives: [{ upgrade: 'spell', id: 'mist', with: 'thicker' }],
      },
      fire: { name: 'Fire', at: [2, 2], after: 'right', not: 'ice', gives: [stats.percent('fireBonus', 10)] },
      ice: { name: 'Ice', at: [3, 2], after: 'right', gives: [stats.percent('frostBonus', 10)] },
      late: { name: 'Late', at: [4, 0], level: 5, gives: [stats.add('wit', 1)] },
      secret: { name: 'Secret', at: [5, 0], if: f.has('met-hermit'), gives: [stats.add('wit', 1)] },
    },
  })
  const begin = (points = 10) => {
    const s = start({ stats, f, tree })
    s.hero.skills.points = points
    return s
  }

  test('each rank gives the same again, until it is full', () => {
    const { hero } = begin(5)
    expect(hero.skills.learn(tree, 'root')).toBe(true)
    hero.skills.learn(tree, 'root')
    expect([hero.skills.rank(tree, 'root'), hero.skills.points, hero.sheet.get('attack')]).toEqual([2, 3, 14])
    hero.skills.learn(tree, 'root')
    expect(hero.skills.learn(tree, 'root')).toBe(false)
    expect(hero.skills.whyNot(tree, 'root')).toBe('Fully learned')
  })

  test('it says exactly what is missing', () => {
    const { hero, story } = begin(1)
    const { skills } = hero
    expect(skills.whyNot(tree, 'left')).toBe('Learn Root first')
    expect(skills.whyNot(tree, 'both')).toBe('Learn Left and Right first')
    expect(skills.whyNot(tree, 'late')).toBe('Requires level 5')
    expect(skills.whyNot(tree, 'secret')).toMatch(/^Requires /)
    skills.learn(tree, 'root')
    expect(skills.whyNot(tree, 'right')).toBe('No skill points left')
    skills.points = 1
    expect(skills.whyNot(tree, 'left')).toBe('Costs 2 points')
    story.facts.set('met-hermit')
    expect(skills.whyNot(tree, 'secret')).toBe(null)
    expect(() => skills.whyNot(tree, 'rot')).toThrow('The skill tree "path" has no node called "rot".')
  })

  test('one branch can close another, whichever of the two says so', () => {
    const { hero } = begin()
    for (const n of ['root', 'right', 'ice']) expect(hero.skills.learn(tree, n)).toBe(true)
    expect(hero.skills.whyNot(tree, 'fire')).toBe('Closed off by Ice')
    expect(hero.skills.view(tree).find((n) => n.id === 'fire')?.state).toBe('closed')
    hero.skills.respec(tree)
    for (const n of ['root', 'right', 'fire']) expect(hero.skills.learn(tree, n)).toBe(true)
    expect(hero.skills.whyNot(tree, 'ice')).toBe('Closed off by Fire')
  })

  test('skills unlock and improve things by name', () => {
    const { hero, story } = begin()
    const unlocks = hear(story, 'rpg:unlock')
    for (const n of ['root', 'left', 'right', 'both']) hero.skills.learn(tree, n)
    expect([hero.knows('spell', 'mist'), hero.unlocked('spell'), hero.upgradesFor('spell', 'mist')]).toEqual([true, ['mist'], ['thicker']])
    expect(unlocks).toEqual([{ character: 'you', what: 'spell', id: 'mist', on: true }])
    expect(story.check(hasLearned('spell', 'mist'))).toBe(true)
    expect(story.check(hasSkill(tree, 'root', 2))).toBe(false)
  })

  test('respec hands back every point and takes back every gift', () => {
    const { hero, story } = begin(10)
    for (const n of ['root', 'root', 'left', 'right']) hero.skills.learn(tree, n)
    expect([hero.skills.points, hero.skills.spent(tree)]).toEqual([5, 5])
    const unlocks = hear(story, 'rpg:unlock')
    hero.skills.respec()
    expect([hero.skills.points, hero.skills.spent()]).toEqual([10, 0])
    expect([hero.sheet.get('attack'), hero.sheet.get('maxHp'), hero.knows('spell', 'mist')]).toEqual([10, 100, false])
    expect(unlocks).toEqual([{ character: 'you', what: 'spell', id: 'mist', on: false }])
  })

  test('the view has everything a screen needs', () => {
    const { hero } = begin(2)
    hero.skills.learn(tree, 'root')
    const view = Object.fromEntries(hero.skills.view(tree).map((n) => [n.id, n]))
    expect(view.root).toMatchObject({
      name: 'Root',
      about: 'Hit 2 harder.',
      rank: 1,
      ranks: 3,
      state: 'available',
      because: null,
      x: 0,
      y: 0,
    })
    expect(view.right).toMatchObject({ about: '+10% Health', state: 'available', after: ['root'] })
    expect(view.left).toMatchObject({ state: 'locked', because: 'Costs 2 points', cost: 2 })
    expect(view.both).toMatchObject({ state: 'locked', because: 'Learn Left and Right first' })
    hero.skills.learn(tree, 'root')
    expect(hero.skills.view(tree)[0]).toMatchObject({ about: 'Hit 4 harder.', state: 'owned', because: 'No skill points left' })
  })

  test('points in nodes that are gone from the game come back', () => {
    const { hero } = begin(10)
    for (const n of ['root', 'root', 'root', 'left', 'right']) hero.skills.learn(tree, n)
    const saved = hero.skills.save()
    const smaller = defineSkillTree({
      id: 'path',
      name: 'The path',
      nodes: {
        root: { name: 'Root', at: [0, 0], ranks: 2, gives: [stats.add('attack', 2)] },
        right: { name: 'Right', at: [1, 1], after: 'root', gives: [stats.percent('maxHp', 10)] },
      },
    })
    const next = start({ stats, smaller })
    next.hero.skills.load(saved)
    // One rank of root is over the new limit, and "left" doesn't exist. Its cost is unknown, so it returns one point.
    expect([next.hero.skills.rank('path', 'root'), next.hero.skills.points]).toEqual([2, saved.points + 2])
    expect(next.hero.sheet.get('attack')).toBe(14)
  })

  test('the validator finds nodes nobody can reach', () => {
    const lost = defineSkillTree({
      id: 'lost',
      name: 'Lost',
      nodes: {
        a: { name: 'A', at: [0, 0], after: 'b', gives: [stats.add('attack', 1)] },
        b: { name: 'B', at: [0, 0], after: 'a', gives: [] },
        c: {
          name: 'C',
          at: [1, 0],
          gives: [
            { stat: 'atack', add: 1 },
            { stat: 'attack', percent: 0.1 },
          ],
        },
      },
    })
    const said = validateContent(collectContent({ stats, lost })).map((i) => i.message)
    expect(said.filter((m) => m.startsWith('Nothing leads here'))).toHaveLength(2)
    expect(said).toContain('This is drawn on top of "a".')
    expect(said).toContain('This gives nothing.')
    expect(said).toContain('0.1% is tiny. `percent` takes whole percentage points, so 10 means 10%.')
    expect(said.find((m) => m.includes('atack'))).toMatch(/attack/)
  })

  test('a node that names one that does not exist is a type error', () => {
    defineSkillTree({
      id: 't',
      name: 'T',
      nodes: {
        a: { name: 'A', at: [0, 0], gives: [] },
        // @ts-expect-error There is no node called "aa".
        b: { name: 'B', at: [0, 1], after: 'aa', gives: [] },
      },
    })
  })

  test('the story can hand out points', () => {
    const { story, hero } = begin(0)
    story.apply(giveSkillPoints(2))
    expect(hero.skills.points).toBe(2)
    expect(story.rewards([giveSkillPoints(1), giveXp(50)])).toEqual(['1 skill point', '50 experience'])
  })
})

describe('mastery', () => {
  const swords = defineMastery({
    id: 'swords',
    name: 'Swords',
    trains: ['melee', 'sword'],
    curve: 'flat',
    ranks: 3,
    gives: [stats.add('attack', 1)],
    at: { 2: [{ unlock: 'move', id: 'riposte' }] },
  })
  const cooking = defineMastery({ id: 'cooking', name: 'Cooking', trains: ['craft'] })

  test('practice makes better, and some ranks bring something extra', () => {
    const { story, hero } = start({ stats, swords, cooking })
    const ranks = hear(story, 'rpg:mastery')
    hero.masteries.practice(['melee', 'physical'], 150)
    expect(hero.masteries.view()).toEqual([
      { id: 'swords', name: 'Swords', rank: 1, ranks: 3, progress: 0.5 },
      { id: 'cooking', name: 'Cooking', rank: 0, ranks: 10, progress: 0 },
    ])
    expect([hero.sheet.get('attack'), hero.knows('move', 'riposte')]).toEqual([11, false])
    hero.masteries.practice(['sword'], 1000)
    expect([hero.masteries.rank(swords), hero.sheet.get('attack'), hero.knows('move', 'riposte')]).toEqual([3, 13, true])
    expect(ranks).toEqual([
      { character: 'you', mastery: 'swords', rank: 1 },
      { character: 'you', mastery: 'swords', rank: 3 },
    ])
    hero.masteries.reset()
    expect([hero.sheet.get('attack'), hero.knows('move', 'riposte')]).toEqual([10, false])
  })
})

describe('boons', () => {
  const f = defineFacts({ 'saw-shrine': false })
  const spring = defineBoon({ id: 'spring', name: 'Spring', tags: ['water'], stacks: 3, gives: [stats.add('hpRegen', 1)] })
  const tide = defineBoon({ id: 'tide', name: 'Tide', tags: ['water'], rarity: 'epic', gives: [stats.percent('waterBonus', 10)] })
  const thorn = defineBoon({ id: 'thorn', name: 'Thorn', tags: ['plant'], gives: [{ custom: 'thorns', damage: 4 }] })
  const marsh = defineBoon({ id: 'marsh', name: 'Marsh', needs: [spring, thorn], gives: [stats.add('attack', 5)] })
  const dry = defineBoon({ id: 'dry', name: 'Dry', not: [spring], gives: [stats.add('attack', 1)] })
  const shrine = defineBoon({ id: 'shrine', name: 'Shrine', if: f.has('saw-shrine'), lasting: true, gives: [stats.add('luck', 0.1)] })
  const all = { stats, f, spring, tide, thorn, marsh, dry, shrine }

  test('an offer has no doubles, and leaves out what does not fit', () => {
    const { hero } = start(all)
    for (let i = 0; i < 50; i++) {
      const offered = hero.boons.offer(new Dice(i), { count: 6 })
      expect([...offered].sort()).toEqual(['dry', 'spring', 'thorn', 'tide'])
    }
    expect(hero.boons.offer(new Dice(1), { tag: 'water', count: 3 }).sort()).toEqual(['spring', 'tide'])
  })

  test('combinations and rivals follow what is already held', () => {
    const { hero, story } = start(all)
    hero.boons.take(spring)
    hero.boons.take(thorn)
    story.facts.set('saw-shrine')
    const open = hero.boons.offer(new Dice(3), { count: 9 }).sort()
    expect(open).toEqual(['marsh', 'shrine', 'spring', 'tide'])
    expect(hero.customs('thorns')).toEqual([{ custom: 'thorns', damage: 4 }])
  })

  test('choosing takes one and ends the offer', () => {
    const { hero, story } = start(all)
    const boons = hear(story, 'rpg:boon')
    story.apply(offerBoons(2, 'water'))
    expect(hero.boons.offered).toHaveLength(2)
    expect(hero.boons.choose('thorn')).toBe(false)
    expect(hero.boons.choose('spring')).toBe(true)
    expect([hero.boons.offered, hero.boons.stacks(spring), hero.sheet.get('hpRegen')]).toEqual([[], 1, 1])
    story.apply([giveBoon(spring), giveBoon(spring), giveBoon(spring)])
    expect([hero.boons.stacks(spring), hero.sheet.get('hpRegen'), hero.boons.fits(spring)]).toEqual([3, 3, false])
    expect(boons.at(-1)).toEqual({ character: 'you', boon: 'spring', stacks: 3 })
    expect(story.check(hasBoon(spring))).toBe(true)
  })

  test('rare ones come up less often, and luck helps', () => {
    const { hero } = start(all)
    const count = (luck: number) => {
      const dice = new Dice(7)
      let n = 0
      for (let i = 0; i < 2000; i++) if (hero.boons.offer(dice, { count: 1, tag: 'water', luck })[0] === 'tide') n++
      return n / 2000
    }
    // 0.12 to 1, and with this much luck 0.12 × 2.5 to 1.
    expect(count(0)).toBeCloseTo(0.107, 1)
    expect(count(0.5)).toBeGreaterThan(count(0) * 1.7)
  })

  test('the end of a run takes them away, except those that last', () => {
    const { hero, story } = start(all)
    for (const b of [spring, thorn, shrine]) hero.boons.take(b)
    story.events.emit('story:run', { run: 'r', change: 'lost' } as never)
    expect(hero.boons.all()).toEqual([{ id: 'shrine', stacks: 1 }])
    expect(hero.sheet.get('hpRegen')).toBe(0)
  })
})
