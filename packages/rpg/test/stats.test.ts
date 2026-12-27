import { coreStats, defineStats, describeGrant, formatStat, type Grant, type StatDef, StatSheet } from '@gf/rpg'
import { collectContent, validateContent } from '@gf/story'
import { describe, expect, test, vi } from 'vitest'

const stats = defineStats({
  ...coreStats,
  strength: { name: 'Strength', base: 5, perLevel: 1 },
  might: { name: 'Might', base: 1, from: { strength: 2 } },
  wits: { name: 'Wits', base: 10, perLevel: (level) => level * level },
  pace: { name: 'Pace', base: 10, soft: { above: 20, worth: 0.5 }, max: 30, min: 4 },
  hearts: { name: 'Hearts', base: 3, whole: true },
})
const sheet = (level = 1) => new StatSheet(stats.defs, level)

describe('working out a stat', () => {
  test('starts at its base and grows with level', () => {
    expect([sheet().get('maxHp'), sheet(11).get('maxHp')]).toEqual([100, 190])
    expect([sheet().get('wits'), sheet(3).get('wits')]).toEqual([10, 19])
  })

  test('points come first, then shared percentages, then multipliers', () => {
    const s = sheet()
    s.apply('sword', [stats.add('attack', 10)])
    s.apply('ring', [stats.percent('attack', 20)])
    s.apply('skill', [stats.percent('attack', 30)])
    s.apply('rage', [stats.times('attack', 1.5)])
    // (10 + 10) × (1 + 0.2 + 0.3) × 1.5
    expect(s.get('attack')).toBeCloseTo(45)
    // The order they arrive in makes no difference.
    const back = sheet()
    back.apply('rage', [stats.times('attack', 1.5)])
    back.apply('skill', [stats.percent('attack', 30)])
    back.apply('ring', [stats.percent('attack', 20)])
    back.apply('sword', [stats.add('attack', 10)])
    expect(back.get('attack')).toBeCloseTo(45)
  })

  test('multipliers multiply each other, and penalties can not go below nothing', () => {
    const s = sheet()
    s.apply('a', [stats.times('attack', 1.5)])
    s.apply('b', [stats.times('attack', 1.5)])
    expect(s.get('attack')).toBeCloseTo(22.5)
    s.apply('c', [stats.percent('attack', -250)])
    expect(s.get('attack')).toBe(0)
  })

  test('a fixed value beats everything, and the highest one wins', () => {
    const s = sheet()
    s.apply('boots', [stats.percent('pace', 50)])
    s.apply('chains', [stats.set('pace', 6)])
    expect(s.get('pace')).toBe(6)
    s.apply('wings', [stats.set('pace', 12)])
    expect(s.get('pace')).toBe(12)
    s.remove('wings')
    s.remove('chains')
    expect(s.get('pace')).toBe(15)
  })

  test('past a soft cap each point is worth less, and limits hold', () => {
    const s = sheet()
    s.apply('a', [stats.add('pace', 14)])
    expect(s.get('pace')).toBe(22)
    s.apply('a', [stats.add('pace', 90)])
    expect(s.get('pace')).toBe(30)
    s.apply('a', [stats.add('pace', -9)])
    expect(s.get('pace')).toBe(4)
  })

  test('stats can be worked out from other stats', () => {
    const s = sheet(4)
    expect(s.get('might')).toBe(1 + 2 * 8)
    s.apply('belt', [stats.add('strength', 3), stats.percent('might', 100)])
    expect(s.get('might')).toBe(2 * (1 + 2 * 11))
    s.level = 1
    expect(s.get('might')).toBe(2 * (1 + 2 * 8))
  })

  test('whole stats round at the end', () => {
    const s = sheet()
    s.apply('a', [stats.percent('hearts', 20)])
    expect(s.get('hearts')).toBe(4)
  })
})

describe('sources', () => {
  test('applying one again replaces what it gave', () => {
    const s = sheet()
    s.apply('gear:main', [stats.add('attack', 5), stats.add('defense', 5)])
    s.apply('gear:main', [stats.add('attack', 7)])
    expect([s.get('attack'), s.get('defense')]).toEqual([17, 0])
    s.apply('gear:main', [])
    expect([s.get('attack'), s.hasSource('gear:main')]).toEqual([10, false])
  })

  test('ranks and stacks scale points and percentages, and repeat multipliers', () => {
    const s = sheet()
    s.apply('ranks', [stats.add('attack', 2), stats.times('defense', 1)], { scale: 3 })
    expect(s.get('attack')).toBe(16)
    s.apply('stacks', [stats.times('attack', 0.5)], { scale: 2 })
    expect(s.get('attack')).toBe(4)
  })

  test('temporary ones run out', () => {
    const s = sheet()
    const heard = vi.fn()
    s.apply('potion', [stats.add('attack', 5)], { seconds: 2 })
    s.apply('sword', [stats.add('attack', 1)])
    s.onChange(heard)
    s.tick(1.5)
    expect([s.get('attack'), heard.mock.calls.length]).toEqual([16, 0])
    s.tick(1)
    expect([s.get('attack'), heard.mock.calls.length]).toEqual([11, 1])
  })

  test('a whole family can be removed at once', () => {
    const s = sheet()
    s.apply('gear:main', [stats.add('attack', 5)])
    s.apply('gear:off', [stats.add('attack', 5)])
    s.apply('skill:x', [stats.add('attack', 5)])
    s.removeAll('gear:')
    expect(s.get('attack')).toBe(15)
  })

  test('watchers hear changes until they stop listening', () => {
    const s = sheet()
    const heard = vi.fn()
    const off = s.onChange(heard)
    s.apply('a', [stats.add('attack', 1)])
    s.level = 2
    s.level = 2
    s.remove('nothing')
    expect(heard).toHaveBeenCalledTimes(2)
    off()
    s.remove('a')
    expect(heard).toHaveBeenCalledTimes(2)
  })

  test('a preview changes nothing', () => {
    const s = sheet()
    s.apply('gear:main', [stats.add('attack', 5)])
    expect(s.preview([{ source: 'gear:main', grants: [stats.add('attack', 9)] }], ['attack', 'defense'])).toEqual({
      attack: 19,
      defense: 0,
    })
    expect(s.preview([{ source: 'gear:main', grants: [] }], ['attack'])).toEqual({ attack: 10 })
    expect(s.get('attack')).toBe(15)
  })
})

describe('words', () => {
  test('a breakdown shows where a number comes from', () => {
    const s = sheet(3)
    s.apply('sword', [stats.add('attack', 8)], { label: 'Ash staff' })
    s.apply('ring', [stats.percent('attack', 10)], { label: 'Copper ring' })
    s.apply('rage', [stats.times('attack', 2)], { label: 'Rage' })
    const b = s.explain('attack')
    expect(b.lines.map((l) => `${l.label} ${l.text}`)).toEqual(['Base 10', 'Level 3 +2', 'Ash staff +8', 'Copper ring +10%', 'Rage ×2'])
    expect([b.name, b.text]).toEqual(['Attack', '44'])
    expect(b.total).toBeCloseTo((10 + 2 + 8) * 1.1 * 2)
  })

  test('it says when a limit or soft cap takes something away', () => {
    const s = sheet()
    s.apply('a', [stats.percent('critChance', 5000)], { label: 'Glass eye' })
    expect(s.explain('critChance').lines.at(-1)).toMatchObject({ label: 'Highest possible', text: '75%' })
    s.apply('b', [stats.percent('attackSpeed', 60)], { label: 'Oil' })
    const speed = s.explain('attackSpeed')
    expect(speed.total).toBeCloseTo(1.5)
    expect(speed.lines.at(-1)).toMatchObject({ label: 'Less effective above 140%', text: '−10%' })
  })

  test('stats read the way players expect', () => {
    const d = (as: StatDef['as']): StatDef => ({ name: 'X', base: 0, as })
    expect([
      formatStat(d('percent'), 0.055),
      formatStat(d('seconds'), 1.5),
      formatStat(d('per-second'), 3),
      formatStat(d('number'), 2.345),
    ]).toEqual(['5.5%', '1.5 s', '3/s', '2.35'])
  })

  test('grants read as one line each', () => {
    const say = (g: Grant, scale?: number) => describeGrant(g, stats.defs, scale)
    expect([say(stats.add('attack', 8)), say(stats.add('attack', 2), 3), say(stats.add('critChance', -0.04))]).toEqual([
      '+8 Attack',
      '+6 Attack',
      '−4% Critical chance',
    ])
    expect([say(stats.percent('maxHp', 10)), say(stats.times('attack', 1.5)), say(stats.set('pace', 6))]).toEqual([
      '+10% Health',
      '×1.5 Attack',
      'Pace is 6',
    ])
    expect(describeGrant(stats.roll('critChance', [0.02, 0.06]), stats.defs)).toBe('+2%–6% Critical chance')
    expect(describeGrant({ unlock: 'spell', id: 'mist' }, stats.defs, 1, (kind, id) => `the ${kind} ${id}`)).toBe('Unlocks the spell mist')
  })
})

describe('mistakes', () => {
  test('a stat that does not exist is an error that says what to do', () => {
    // @ts-expect-error A typo in a stat's name doesn't type-check either.
    const typo = stats.add('atack', 5)
    expect(() => sheet().apply('x', [typo], { label: 'Ash staff' })).toThrow(
      '"Ash staff" changes the stat "atack", which isn\'t defined. Add it with defineStats.',
    )
    expect(() => sheet().get('atack')).toThrow('There is no stat called "atack". Known stats: maxHp,')
  })

  test('the validator finds loops, backward limits, and tiny percentages', () => {
    const bad = defineStats({
      ...coreStats,
      a: { name: 'A', base: 1, from: { b: 1 } },
      b: { name: 'B', base: 1, from: { a: 1 } },
      c: { name: 'C', base: 1, min: 5, max: 2 },
    })
    const said = validateContent(collectContent({ bad })).map((i) => i.message)
    expect(said).toEqual([
      '"a" is worked out from itself, by way of its `from`.',
      '"b" is worked out from itself, by way of its `from`.',
      'The least it can be (5) is more than the most (2).',
    ])
  })
})
