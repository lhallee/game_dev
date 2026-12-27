import { describe, expect, test } from 'vitest'
import {
  collectContent,
  defineDeed,
  defineFaction,
  defineNpc,
  definePlace,
  defineSchedule,
  during,
  giveItem,
  killPerson,
  movePerson,
  Story,
  weatherIs,
} from '../src/index.ts'

const town = definePlace({ id: 'town', name: 'Town', kind: 'settlement', at: [0, 0], radius: 200 })
const house = definePlace({ id: 'house', name: 'House', within: town, at: [-60, 0], radius: 5 })
const forge = definePlace({ id: 'forge', name: 'Forge', within: town, at: [60, 0], radius: 5 })
const inn = definePlace({ id: 'inn', name: 'Inn', within: town, at: [0, 60], radius: 8 })
const chapel = definePlace({ id: 'chapel', name: 'Chapel', within: town, at: [0, -60], radius: 8 })
const far = definePlace({ id: 'far', name: 'Far', kind: 'settlement', at: [20_000, 0], radius: 200 })
const farm = definePlace({ id: 'farm', name: 'Farm', within: far, at: [0, 0], radius: 10 })

const day = defineSchedule({
  id: 'day',
  day: [
    [6, 'pray', chapel],
    [8, 'work', 'work'],
    [18, 'socialize', inn],
    [22, 'sleep', 'home'],
  ],
  except: [{ if: weatherIs('storm'), day: [[0, 'rest', 'home']] }],
})
const folk = defineFaction({ id: 'folk', name: 'Townsfolk', values: { kindness: 1, harm: -2 }, relations: { bandits: -80 } })
const bandits = defineFaction({ id: 'bandits', name: 'Bandits', relations: { folk: -50 }, start: -20 })
const smith = defineNpc({
  id: 'smith',
  name: 'Sam',
  faction: folk,
  home: house,
  work: forge,
  schedule: day,
  bonds: { cook: 60 },
  likes: { iron: 12, food: 5, 'burnt-pie': -8 },
})
const cook = defineNpc({ id: 'cook', name: 'Kit', faction: folk, home: inn, work: inn, schedule: day, values: { courage: 2 } })
const farmer = defineNpc({
  id: 'farmer',
  name: 'Fay',
  faction: folk,
  home: farm,
  work: farm,
  schedule: [
    [6, 'work', 'work', { if: during(6, 20) }],
    [21, 'sleep', 'home'],
  ],
})
const rescue = defineDeed({ id: 'rescue', name: 'You pulled a child from the river', tags: { kindness: 2, courage: 1 }, fame: 0.8 })
const theft = defineDeed({ id: 'theft', name: 'You stole a loaf', tags: { harm: 1 }, fame: 0.1 })
const village = () =>
  new Story({
    content: collectContent({ town, house, forge, inn, chapel, far, farm, day, folk, bandits, smith, cook, farmer, rescue, theft }),
  })
const at = (s: Story, hour: number, dayNo = 1) => {
  s.clock.set(dayNo, hour)
  s.people._update()
  return s
}

describe('schedules', () => {
  test('move people through the day', () => {
    const s = village()
    const where = (h: number) => {
      at(s, h)
      const { doing, place } = s.people.state(smith)
      return `${doing} ${place}`
    }
    expect([5, 6, 7.9, 8, 18, 22, 23.9].map(where)).toEqual([
      'sleep house',
      'pray chapel',
      'pray chapel',
      'work forge',
      'socialize inn',
      'sleep house',
      'sleep house',
    ])
    expect(s.people.planned(smith, 9)).toEqual({ doing: 'work', place: 'forge', until: 18 })
    at(s, 19)
    expect(s.people.at(inn).sort()).toEqual(['cook', 'smith'])
    expect(s.people.at(town).sort()).toEqual(['cook', 'smith'])
    expect(s.people.at(far)).toEqual(['farmer'])
  })

  test('change with the weather, at once', () => {
    const s = at(village(), 10)
    const seen: string[] = []
    s.events.on('story:activity', (e) => seen.push(`${e.person} ${e.doing} ${e.from}→${e.place}`))
    s.clock.setWeather('storm')
    s.settle()
    expect(seen).toEqual(['smith rest forge→house', 'cook rest inn→inn'])
    s.clock.setWeather('clear')
    s.settle()
    expect(s.people.is(smith, 'work')).toBe(true)
  })

  test('take time to walk between places', () => {
    const s = at(village(), 7.99)
    expect(s.people.position(smith)).toMatchObject({ x: 0, z: -60 })
    s.places.movePlayer(0, 0)
    // 85 m at 1.3 m/s is a little over a minute.
    s.clock.set(1, 8)
    s.update(1)
    for (let i = 0; i < 30; i++) s.update(1)
    const p = s.people.position(smith)
    expect(p?.moving).toBe(true)
    expect(p?.x).toBeGreaterThan(15)
    expect(p?.x).toBeLessThan(45)
    for (let i = 0; i < 40; i++) s.update(1)
    expect(s.people.position(smith)).toEqual({ x: 60, z: 0, moving: false })
  })

  test('follow someone to a new home and a new job', () => {
    const s = at(village(), 23)
    s.apply(movePerson(smith, chapel, farm))
    expect(s.people.state(smith).place).toBe('chapel')
    at(s, 9, 2)
    expect(s.people.state(smith).place).toBe('farm')
  })

  test('end with the person', () => {
    const s = at(village(), 10)
    s.apply(killPerson(smith))
    expect([s.people.is(smith, 'dead'), s.people.is(smith, 'work'), s.people.at(forge)]).toEqual([true, false, []])
  })
})

describe('feelings', () => {
  test('stay within bounds and add up to an attitude', () => {
    const s = village()
    expect(s.people.attitude(smith)).toBe('neutral')
    s.people.changeBond(smith, 500)
    expect(s.people.bond(smith)).toBe(100)
    expect(s.people.attitude(smith)).toBe('close')
    s.people.changeStanding(folk, -100)
    expect(s.people.attitude(smith)).toBe('friendly')
    s.people.changeBond(smith, -200)
    expect(s.people.attitude(smith)).toBe('hostile')
  })

  test('toward one group sway the others', () => {
    const s = village()
    s.people.changeStanding(folk, 20)
    // Bandits resent half of what the townsfolk appreciate, and only half of that spreads.
    expect([s.people.standing(folk), s.people.standing(bandits)]).toEqual([20, -25])
  })

  test('grow with gifts, once a day, by taste', () => {
    const s = village()
    s.apply([giveItem('iron', 3), giveItem('burnt-pie'), giveItem('stone')])
    expect(s.people.gift(smith, 'iron')).toBe(12)
    expect(s.people.gift(smith, 'iron')).toBeNull()
    expect(s.items.count('iron')).toBe(2)
    s.clock.advance(24)
    expect(s.people.gift(smith, 'burnt-pie')).toBe(-8)
    s.clock.advance(24)
    expect(s.people.gift(smith, 'stone')).toBe(2)
    s.clock.advance(24)
    expect(s.people.gift(smith, 'gold')).toBeNull()
    expect(s.people.bond(smith)).toBe(6)
  })
})

describe('what people hear', () => {
  test('those nearby see it, and judge it by what they value', () => {
    const s = at(village(), 19)
    s.places.movePlayer(0, 60)
    s.people.commit(rescue)
    expect([s.people.knows(smith, rescue), s.people.knows(cook, rescue), s.people.knows(farmer, rescue)]).toEqual([true, true, false])
    // Kindness 2 is worth 8 to Sam. Kit values courage too.
    expect([s.people.bond(smith), s.people.bond(cook)]).toEqual([8, 16])
    // The faction makes up its mind only once, however many saw it.
    expect(s.people.standing(folk)).toBe(10)
    expect(s.check({ knows: 'smith', deed: 'rescue' })).toBe(true)
  })

  test('nobody sees what happens far away or at night', () => {
    const s = at(village(), 23)
    s.places.movePlayer(-60, 0)
    s.people.commit(theft)
    expect(s.people.ids.some((p) => s.people.knows(p, theft))).toBe(false)
  })

  test('famous deeds spread from person to person and town to town, and fade on the way', () => {
    const s = at(village(), 19)
    s.places.movePlayer(60, 0)
    s.people.commit(rescue, [smith])
    expect(s.people.knows(cook, rescue)).toBe(false)
    const order: string[] = []
    s.events.on('story:heard', (e) => order.push(e.person))
    for (let i = 0; i < 24 * 20; i++) {
      s.clock.advance(1)
      s.settle()
    }
    expect(order).toEqual(['cook', 'farmer'])
    const strength = (p: string) => s.people.state(p).memories.rescue.strength
    expect(strength('smith')).toBe(1)
    expect(strength('cook')).toBeLessThanOrEqual(1)
    expect(strength('farmer')).toBeLessThan(1)
    expect(s.people.bond(farmer)).toBeGreaterThan(0)
    expect(s.people.bond(farmer)).toBeLessThan(8)
  })

  test('small things stay where they happened', () => {
    const s = at(village(), 19)
    s.places.movePlayer(0, 60)
    s.people.commit(theft, [cook])
    expect(s.people.bond(cook)).toBe(-8)
    for (let i = 0; i < 24 * 10; i++) s.clock.advance(1)
    expect(s.people.knows(farmer, theft)).toBe(false)
  })
})

test('lives are saved', () => {
  const s = at(village(), 19)
  s.places.movePlayer(0, 60)
  s.people.commit(rescue)
  s.people.meet(cook)
  s.people.changeStanding(bandits, 5)
  s.apply(movePerson(farmer, inn))
  const b = village()
  b.load(JSON.parse(JSON.stringify(s.save())))
  expect(b.people.save()).toEqual(s.people.save())
  // The same hours lead to the same news.
  for (const x of [s, b]) for (let i = 0; i < 60; i++) x.clock.advance(1)
  expect(b.people.save()).toEqual(s.people.save())
})
