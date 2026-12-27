import { describe, expect, test } from 'vitest'
import {
  all,
  any,
  bondAtLeast,
  type Condition,
  chance,
  collectContent,
  cycleAtLeast,
  Dice,
  defineFacts,
  definePlace,
  during,
  giveItem,
  hasFound,
  hasItem,
  inside,
  near,
  not,
  npcIs,
  oneOf,
  passHours,
  Story,
  statAtLeast,
  takeItem,
  weatherIs,
  when,
} from '../src/index.ts'
import { facts, islanders, keeper, newStory, tiny } from './tiny.ts'

describe('facts', () => {
  test('start as declared, change, and tell whoever watches', () => {
    const s = newStory()
    expect(s.facts.get('knows-keeper')).toBe(false)
    expect(s.facts.get('lamp')).toBe('dark')
    const heard: unknown[] = []
    s.facts.on('oil', (now, before) => heard.push([before, now]))
    s.events.on('story:fact', (e) => heard.push(e.fact))
    s.apply([facts.add('oil', 2), facts.set('knows-keeper'), facts.set('lamp', 'lit')])
    expect(s.facts.num('oil')).toBe(2)
    expect(s.facts.get('knows-keeper')).toBe(true)
    expect(heard).toEqual([[0, 2], 'oil', 'knows-keeper', 'lamp'])
    // Setting what's already so is not a change.
    s.apply(facts.set('lamp', 'lit'))
    expect(heard).toHaveLength(4)
  })

  test('mistakes say what to do about them', () => {
    const s = newStory()
    expect(() => s.facts.get('knows-keper')).toThrow(
      'No fact has the id "knows-keper". Did you mean "knows-keeper"? Declare it with defineFacts.',
    )
    expect(() => s.facts.set('oil', true)).toThrow('The fact "oil" holds a number, but was set to true.')
    expect(() => s.facts.set('lamp', 'blue')).toThrow('can be "dark", "lit", "broken", but was set to "blue"')
    expect(() => s.facts.add('lamp')).toThrow("isn't a number")
  })

  test('types follow the declaration', () => {
    const f = defineFacts({ gate: oneOf(['shut', 'open']), wolves: 0, met: false, name: '' })
    f.is('gate', 'open')
    f.set('met')
    f.set('wolves', 3)
    // @ts-expect-error 'ajar' isn't an option
    f.is('gate', 'ajar')
    // @ts-expect-error a word can't be counted
    f.add('gate')
    // @ts-expect-error a number needs a value
    f.set('wolves')
    // @ts-expect-error unknown fact
    f.has('gaet')
    expect(f.id).toBe('gate,wolves,met,name')
  })

  test('only changes are saved, and facts that no longer exist are dropped', () => {
    const s = newStory()
    s.apply([facts.set('lamp', 'broken'), facts.add('oil')])
    expect(s.facts.save()).toEqual({ lamp: 'broken', oil: 1 })
    s.apply(facts.add('oil', -1))
    expect(s.facts.save()).toEqual({ lamp: 'broken' })
    s.facts.load({ lamp: 'melted', oil: 4, gone: true, 'knows-keeper': 7 })
    expect(s.facts.save()).toEqual({ oil: 4 })
  })
})

describe('conditions', () => {
  const holds = (s: Story, c: Condition) => s.check(c)

  test('combine', () => {
    const s = newStory()
    const lit = facts.is('lamp', 'lit')
    expect(holds(s, all())).toBe(true)
    expect(holds(s, any())).toBe(false)
    expect(holds(s, [not(lit), facts.below('oil', 1)])).toBe(true)
    s.apply(facts.set('lamp', 'lit'))
    expect(holds(s, any(facts.atLeast('oil', 5), lit))).toBe(true)
    expect(holds(s, all(facts.atLeast('oil', 5), lit))).toBe(false)
    expect(holds(s, facts.isNot('lamp', 'dark'))).toBe(true)
    expect(holds(s, facts.has('oil'))).toBe(false)
  })

  test('look at time, weather, places, belongings, people, and abilities', () => {
    const s = newStory()
    s.clock.set(1, 23)
    expect([during(22, 5), during(5, 22), during(20, 23)].map((c) => holds(s, c))).toEqual([true, false, false])
    s.clock.set(2, 4.99)
    expect(holds(s, during(22, 5))).toBe(true)
    s.clock.setWeather('storm')
    expect(holds(s, weatherIs('rain', 'storm'))).toBe(true)

    s.places.movePlayer(23, 0)
    expect([inside('tower'), inside('island'), inside('cove'), near('cove', 450), near('cove', 440)].map((c) => holds(s, c))).toEqual([
      true,
      true,
      false,
      true,
      false,
    ])
    expect([hasFound('tower'), hasFound('cove')].map((c) => holds(s, c))).toEqual([true, false])

    s.apply(giveItem('oil-can', 3))
    expect([hasItem('oil-can', 3), hasItem('oil-can', 4), { item: 'oil-can', atMost: 2 }].map((c) => holds(s, c))).toEqual([
      true,
      false,
      false,
    ])
    s.apply(takeItem('oil-can', 5))
    expect(s.items.count('oil-can')).toBe(3)

    expect(holds(s, npcIs(keeper, 'met'))).toBe(false)
    s.people.meet(keeper)
    s.people.changeBond(keeper, 30)
    s.people.changeStanding(islanders, 12)
    expect([npcIs(keeper, 'met'), bondAtLeast(keeper, 30), { standing: 'islanders', atLeast: 13 }].map((c) => holds(s, c))).toEqual([
      true,
      true,
      false,
    ])
    expect(holds(s, statAtLeast('charm', 1))).toBe(false)
    s.facts.set('charm', 1)
    expect(holds(s, statAtLeast('charm', 1))).toBe(true)
    expect(holds(s, cycleAtLeast(1))).toBe(false)
  })

  test('are plain data that survives a round trip through JSON', () => {
    const c = all(not(hasItem('oil-can')), any(during(6, 9), facts.is('lamp', 'dark')), npcIs(keeper, 'awake'))
    const back = JSON.parse(JSON.stringify(c)) as Condition
    const s = newStory()
    expect(s.check(back)).toBe(s.check(c))
    expect(back).toEqual(c)
  })

  test('describe themselves with names', () => {
    const s = newStory()
    expect(s.describe([bondAtLeast(keeper, 20), not(inside('cove'))])).toBe('bond with Oona at least 20 and not (at Wreck cove)')
    expect(s.describe(during(22, 5.5))).toBe('between 22:00 and 5:30')
  })

  test('explain what is wrong with them', () => {
    const s = newStory()
    expect(() => s.check({ itme: 'oil-can' } as never)).toThrow(/Unknown condition .*Known kinds: all, any, not/)
    expect(() => s.check({ item: 'oil-can', near: 'cove', meters: 4 } as never)).toThrow(
      'mixes "item" and "near". Put each in its own entry of a list',
    )
    expect(() => s.check({ code: 'moon' })).toThrow("story.checks.set('moon', ...)")
  })

  test('code can add its own, with details of any name', () => {
    const s = newStory()
    s.checks.set('oil-in', (c, story) => story.items.count('oil-can') >= (c.item as number))
    expect(s.check({ code: 'oil-in', item: 2 })).toBe(false)
    s.apply(giveItem('oil-can', 2))
    expect(s.check({ code: 'oil-in', item: 2 })).toBe(true)
  })

  test('code can wait for one', () => {
    const s = newStory()
    const log: string[] = []
    s.when(facts.atLeast('oil', 2), () => log.push('enough'))
    s.when(facts.is('lamp', 'dark'), () => log.push('already'))
    const stop = s.watch(facts.has('knows-keeper'), (now) => log.push(now ? 'met' : 'forgot'))
    s.apply(facts.add('oil'))
    s.apply(facts.set('knows-keeper'))
    s.apply(facts.add('oil'))
    s.apply(facts.set('knows-keeper', false))
    stop()
    s.apply([facts.set('knows-keeper'), facts.add('oil', -2)])
    s.apply(facts.add('oil', 9))
    expect(log).toEqual(['already', 'met', 'enough', 'forgot'])
  })
})

describe('effects', () => {
  test('branch, and list what they give', () => {
    const s = newStory()
    const reward = when(facts.is('lamp', 'lit'), giveItem('medal'), giveItem('oil-can', 2))
    s.apply([reward, passHours(5)])
    expect([s.items.count('medal'), s.items.count('oil-can'), s.clock.hour]).toEqual([0, 2, 13])
    expect(s.rewards([giveItem('medal'), giveItem('oil-can', 2), facts.add('oil')])).toEqual(['medal', '2 oil-can'])
    expect(() => s.apply({ gvie: 'medal' } as never)).toThrow(/Unknown effect .*Known kinds: set, add, give/)
  })
})

describe('time', () => {
  test('passes hour by hour, and waits while people talk', () => {
    const s = newStory()
    const hours: number[] = []
    s.clock.onHour((h) => hours.push(h))
    s.clock.advance(3.5)
    expect([hours, s.clock.hour, s.clock.day]).toEqual([[9, 10, 11], 11.5, 1])
    s.clock.skipTo(6)
    expect([s.clock.hour, s.clock.day, hours.length]).toEqual([6, 2, 22])
    s.clock.skipTo(6)
    expect(s.clock.day).toBe(3)

    const before = s.clock.total
    s.dialogue.talkTo(keeper)
    s.update(10)
    expect(s.clock.total).toBe(before)
    s.dialogue.leave()
    s.update(10)
    expect(s.clock.total).toBeCloseTo(before + 10 * s.hoursPerSecond)
  })
})

describe('places', () => {
  const village = definePlace({ id: 'village', name: 'Village', kind: 'settlement', at: [100, 0], radius: 50, known: true })
  const well = definePlace({ id: 'well', name: 'Well', within: village, at: [10, 5], radius: 4 })
  const abbey = definePlace({ id: 'abbey', name: 'Abbey', at: { lat: 48, lon: 9 }, radius: 20 })

  test('nest, are found by walking in, and announce coming and going', () => {
    const s = new Story({ content: collectContent({ village, well, abbey }), project: (lat, lon) => ({ x: lon * 100, z: -lat * 10 }) })
    expect(s.places.positionOf(well)).toEqual({ x: 110, z: 5 })
    expect(s.places.positionOf(abbey)).toEqual({ x: 900, z: -480 })
    expect([...s.places.found]).toEqual(['village'])
    const log: string[] = []
    s.events.on('story:place', (e) => log.push(`${e.change} ${e.place}`))
    s.places.movePlayer(60, 0)
    s.places.movePlayer(110, 6)
    expect(s.places.at()?.id).toBe('well')
    expect(s.places.here().map((p) => p.id)).toEqual(['village', 'well'])
    s.places.movePlayer(500, 0)
    s.places.movePlayer(110, 6)
    expect(log).toEqual(['enter village', 'found well', 'enter well', 'leave village', 'leave well', 'enter village', 'enter well'])
    expect(s.places.distanceTo(abbey)).toBeCloseTo(Math.hypot(790, 486) - 20)
  })

  test('on a map need a projection', () => {
    const s = new Story({ content: collectContent({ abbey }) })
    expect(() => s.places.movePlayer(0, 0)).toThrow('Pass `project` to storyModule')
  })
})

describe('dice', () => {
  test('repeat with the same seed and resume from a save', () => {
    const a = new Dice('river')
    const b = new Dice('river')
    const roll = (d: Dice) => [d.int(1, 6), d.range(2, 3), d.pick(['a', 'b', 'c']), d.chance(0.5), ...d.shuffle([1, 2, 3, 4])]
    expect(roll(a)).toEqual(roll(b))
    const saved = JSON.parse(JSON.stringify(a.save()))
    const next = roll(a)
    const c = new Dice(9)
    c.load(saved)
    expect(roll(c)).toEqual(next)
    expect(roll(new Dice('hill'))).not.toEqual(roll(new Dice('river')))
  })

  test('respect weights', () => {
    const d = new Dice(3)
    const n = { a: 0, b: 0, c: 0 }
    for (let i = 0; i < 4000; i++) n[d.weighted(['a', 'b', 'c'] as const, (x) => ({ a: 3, b: 1, c: 0 })[x]) as 'a']++
    expect(n.a / 4000).toBeCloseTo(0.75, 1)
    expect(n.c).toBe(0)
    expect(d.weighted(['a'], () => 0)).toBeUndefined()
    expect(new Set(Array.from({ length: 200 }, () => d.int(1, 3)))).toEqual(new Set([1, 2, 3]))
  })

  test('decide chances in conditions', () => {
    const s = new Story({ content: tiny(), seed: 5 })
    const hits = Array.from({ length: 1000 }, () => s.check(chance(0.2))).filter(Boolean).length
    expect(hits).toBeGreaterThan(150)
    expect(hits).toBeLessThan(250)
  })
})
