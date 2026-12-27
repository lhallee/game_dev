import { describe, expect, test } from 'vitest'
import {
  collectContent,
  defineDialogue,
  defineEncounter,
  defineFacts,
  definePlace,
  defineWorldEvent,
  during,
  giveItem,
  Story,
  type StoryOptions,
  startFight,
} from '../src/index.ts'

const camp = definePlace({ id: 'camp', name: 'Camp', kind: 'camp', at: [0, 0], radius: 20, safe: true, known: true })
const pass = definePlace({ id: 'pass', name: 'Pass', at: [300, 0], radius: 25 })
const facts = defineFacts({ alarm: false })
const wolves = defineEncounter({
  id: 'wolves',
  name: 'Wolves at the pass',
  at: pass,
  waves: [
    { spawn: { wolf: 3 } },
    { spawn: { wolf: 2, alpha: 1 }, when: { left: 1 }, from: camp, do: facts.set('alarm') },
    { spawn: { bear: 1 }, when: { seconds: 5 } },
  ],
  arena: { radius: 18, lock: true },
  rewards: giveItem('pelt', 2),
})
const duel = defineEncounter({ id: 'duel', at: camp, trigger: 'manual', level: 'player', repeat: 10, waves: [{ spawn: { knight: 1 } }] })

const make = (extra: object = {}, o: Partial<StoryOptions> = {}) => {
  const s = new Story({ content: collectContent({ camp, pass, facts, wolves, duel, ...extra }), ...o })
  const log: string[] = []
  const spawns: string[] = []
  s.events.on('story:encounter', (e) => log.push(`${e.encounter} ${e.change}`))
  s.events.on('story:spawn', (e) => spawns.push(`${e.count} ${e.enemy} from ${e.from}`))
  s.places.movePlayer(0, 0)
  const slay = (what: string, n = 1) => {
    for (let i = 0; i < n; i++) s.signal({ type: 'defeat', what })
  }
  return { s, log, spawns, slay }
}

describe('a fight', () => {
  test('begins on arrival, sends waves, and pays when it is won', () => {
    const { s, log, spawns, slay } = make()
    expect(log).toEqual([])
    s.places.movePlayer(300, 0)
    expect(spawns).toEqual(['3 wolf from around'])
    expect(s.encounters.view(wolves)).toEqual({
      id: 'wolves',
      name: 'Wolves at the pass',
      wave: 1,
      waves: 3,
      left: 3,
      arena: { x: 300, z: 0, radius: 18, locked: true },
    })
    slay('wolf', 2)
    expect(spawns).toHaveLength(3)
    expect(s.facts.get('alarm')).toBe(true)
    expect(s.encounters.left(wolves)).toBe(4)
    slay('alpha')
    slay('goat')
    expect(s.encounters.left()).toBe(3)
    // The last wave comes after five seconds even if some are still standing.
    s.update(5.1)
    expect(spawns.at(-1)).toBe('1 bear from around')
    slay('wolf', 3)
    slay('bear')
    expect(log).toEqual(['wolves start', 'wolves wave', 'wolves wave', 'wolves won'])
    expect(s.items.count('pelt')).toBe(2)
    // Once is enough.
    s.places.movePlayer(0, 0)
    s.places.movePlayer(300, 0)
    expect(s.encounters.active).toEqual([])
    expect(s.check({ won: 'wolves' })).toBe(true)
  })

  test('waits to be started, matches the player, and can come again', () => {
    const { s, slay } = make({}, {})
    s.stat = (id) => (id === 'level' ? 7 : 0)
    const levels: unknown[] = []
    s.events.on('story:spawn', (e) => levels.push(e.level))
    s.apply(startFight(duel))
    expect(levels).toEqual([7])
    expect(s.encounters.start(duel)).toBe(false)
    slay('knight')
    expect(s.encounters.start(duel)).toBe(true)
  })

  test('grows with difficulty, but there is only ever one of a boss', () => {
    const { s, spawns } = make()
    s.dials.enemyCount = 2
    s.places.movePlayer(300, 0)
    s.encounters.start(duel)
    expect(spawns).toEqual(['6 wolf from around', '1 knight from around'])
  })

  test('is called off when the player falls, and waits for them to come back', () => {
    const { s, log, spawns, slay } = make()
    s.checkpoints.set(camp)
    s.places.movePlayer(300, 0)
    slay('wolf', 2)
    const at = s.checkpoints.respawn()
    expect(at).toMatchObject({ place: 'camp', x: 0, z: 0 })
    expect([s.checkpoints.falls, s.encounters.active, [...s.encounters.unfinished]]).toEqual([1, [], ['wolves']])
    s.places.movePlayer(300, 0)
    expect(spawns.at(-1)).toBe('3 wolf from around')
    expect(log).toEqual(['wolves start', 'wolves wave', 'wolves cancelled', 'wolves start'])
  })

  test('starts over at once when the player comes back right where it was', () => {
    const { s, log } = make()
    s.checkpoints.set(camp)
    s.encounters.start(duel)
    s.checkpoints.respawn()
    expect(log).toEqual(['duel start', 'duel cancelled', 'duel start'])
  })

  test('saved partway, begins again from its current wave', () => {
    const { s, slay } = make()
    s.places.movePlayer(300, 0)
    slay('wolf', 2)
    const saved = JSON.parse(JSON.stringify(s.save()))
    const b = make()
    b.s.load(saved)
    expect(b.spawns).toEqual(['2 wolf from camp', '1 alpha from camp'])
    // What the wave did when it first came isn't done twice.
    expect(b.s.encounters.view(wolves)).toMatchObject({ wave: 2, left: 3 })
    b.slay('wolf', 2)
    b.slay('alpha')
    b.slay('bear')
    expect(b.s.encounters.won.has('wolves')).toBe(true)
  })
})

describe('coming back after a fall', () => {
  test('follows the rules of the game', () => {
    const { s } = make({}, { respawn: { hours: 6, cost: giveItem('scar') } })
    const seen: string[] = []
    s.events.on('story:respawn', (e) => seen.push(`${e.why} ${e.place}`))
    expect(s.checkpoints.respawn()).toBeNull()
    s.checkpoints.set()
    s.places.movePlayer(300, 0)
    s.checkpoints.set()
    s.places.movePlayer(280, 10)
    s.checkpoints.respawn()
    expect([s.places.player.x, s.clock.hour, s.items.count('scar')]).toEqual([300, 14, 1])
    s.checkpoints.rules.at = 'start'
    s.checkpoints.respawn()
    expect(s.places.player.x).toBe(0)
    s.places.movePlayer(290, 0)
    s.checkpoints.rules.at = 'nearest-safe'
    s.checkpoints.respawn()
    expect(seen).toEqual(['fell pass', 'fell camp', 'fell camp'])
  })
})

describe('the director', () => {
  const stray = defineWorldEvent({ id: 'stray', name: 'A stray dog', where: { kinds: ['wild'] }, cooldown: 100, do: giveItem('dog') })
  const ambush = defineWorldEvent({ id: 'ambush', where: { away: 150 }, fight: { bandit: 2 }, weight: 1, cooldown: 1 })
  const owl = defineWorldEvent({ id: 'owl', if: during(20, 5), once: true, do: giveItem('feather') })
  const names = (s: Story) => s.director.candidates().map((e) => e.id)

  test('knows what fits here and now', () => {
    const { s } = make({ stray, ambush, owl })
    expect(names(s)).toEqual([])
    s.places.movePlayer(100, 0)
    expect(names(s)).toEqual(['stray'])
    s.places.movePlayer(500, 0)
    expect(names(s)).toEqual(['stray', 'ambush'])
    s.clock.set(1, 22)
    expect(names(s)).toContain('owl')
    s.director.trigger(owl)
    s.director.trigger(stray)
    expect(names(s)).toEqual(['ambush'])
    s.clock.advance(120)
    expect(s.clock.hour).toBe(22)
    expect(names(s)).toEqual(['stray', 'ambush'])
  })

  test('leaves the player alone for a while after a hard fight', () => {
    const { s, slay } = make({ ambush })
    const phases: string[] = []
    s.events.on('story:pace', (e) => phases.push(e.phase))
    s.places.movePlayer(500, 0)
    const wait = (seconds: number) => {
      for (let i = 0; i < seconds * 4; i++) s.update(0.25)
    }
    wait(62)
    expect(s.encounters.active).toEqual(['ambush#1'])
    s.director.stress(0.9)
    wait(1)
    expect(phases).toEqual(['peak'])
    expect(s.director.allowsTrouble).toBe(false)
    slay('bandit', 2)
    wait(8)
    expect(phases).toEqual(['peak', 'calm'])
    const before = s.encounters.active.length
    wait(38)
    expect(s.encounters.active).toHaveLength(before)
    wait(5)
    expect(phases).toEqual(['peak', 'calm', 'build'])
    // Then, sooner or later, something happens again.
    wait(170)
    expect(s.encounters.active.length).toBe(1)
  })

  test('holds back in safe places, in conversation, and when switched off', () => {
    const chat = defineDialogue({ id: 'chat', cast: {}, nodes: { a: [['narrator', 'It is quiet.']] } })
    const { s } = make({ stray, ambush, chat })
    for (let i = 0; i < 400; i++) s.update(1)
    expect([s.items.count('dog'), s.encounters.active.length]).toEqual([0, 0])
    s.places.movePlayer(500, 0)
    s.dialogue.start(chat)
    for (let i = 0; i < 400; i++) s.update(1)
    s.dialogue.next()
    s.director.enabled = false
    for (let i = 0; i < 400; i++) s.update(1)
    expect([s.items.count('dog'), s.encounters.active.length]).toEqual([0, 0])
    s.director.enabled = true
    for (let i = 0; i < 400; i++) s.update(1)
    expect(s.items.count('dog') + s.encounters.active.length).toBeGreaterThan(0)
  })
})
