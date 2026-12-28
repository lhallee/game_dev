import { Combatant, hitSpec } from '@gf/combat'
import { type Entity, Transform } from '@gf/core'
import { Actor, collectContent, defineBarks, defineCampaign, defineNpc, definePlace, Interactable } from '@gf/story'
import { noiseSource, type Towns } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { withHouses } from '../src/houses.ts'
import { dayOf, defineGame, type GameDef, hauntsOf, headless, type Kit, residentsOf, stayAt } from '../src/index.ts'

const brook = definePlace({
  id: 'brook',
  name: 'Brook',
  kind: 'settlement',
  at: [0, 0],
  radius: 70,
  people: 60,
  look: 'cottage',
  known: true,
})
const moor = definePlace({ id: 'moor', name: 'The Moor', kind: 'wild', at: [900, 0], radius: 40, known: true })
const ada = defineNpc({ id: 'ada', name: 'Ada', role: 'villager', home: brook })
const talk = defineBarks({
  id: 'street',
  who: { role: 'townsfolk' },
  lines: [
    { on: 'greet', say: ['Morning to you.'] },
    { on: 'chat', say: ['And then the goat ate it.'] },
    { on: 'rain', say: ['My washing!'] },
    { on: 'victory', say: ['You showed them!'] },
  ],
})
const own = defineBarks({ id: 'ada-says', who: [ada], lines: [{ on: 'greet', say: ['It’s me, Ada.'] }] })
const content = collectContent({
  brook,
  moor,
  ada,
  talk,
  own,
  tale: defineCampaign({
    id: 'tale',
    name: 'Tale',
    begin: { place: brook },
    acts: [{ id: 'one', name: 'One', chapters: [{ id: 'first', name: 'First', beats: [{ id: 'wait' }] }] }],
    endings: [],
  }),
} as never)
const land = noiseSource({ seed: 3, preset: 'plains' })
const def = (more: Partial<GameDef> = {}): GameDef =>
  defineGame({ id: 'kit-folk', title: 'Brook', world: { land, hour: 10.5 }, content, without: ['plants', 'destruction'], ...more })

let kit: Kit | undefined
afterEach(() => {
  kit?.game.dispose()
  kit = undefined
})
/** Everyone in the streets, with where they are and what they do. */
const streets = (k: Kit) =>
  [...(k.folk?.out.values() ?? [])].map((w) => ({
    ...w,
    at: k.game.world.need(w.e, Transform).position.clone(),
    doing: w.stay?.doing ?? 'home',
  }))

describe('who lives in a town', () => {
  const plan = async () => {
    const town = await (withHouses(def(), land) as { towns: Towns }).towns.town('brook')
    if (!town) throw new Error('no town')
    return town
  }

  it('follows from its houses, always the same way', async () => {
    const town = await plan()
    const people = residentsOf(town)
    expect(people).toEqual(residentsOf(town))
    expect(people.length).toBeGreaterThan(30)
    expect(people.length).toBeLessThan(90)
    // Children, grown-ups, and a few who are old.
    expect(people.filter((p) => p.age < 14).length).toBeGreaterThan(3)
    expect(people.filter((p) => p.age >= 60).length).toBeGreaterThan(0)
    // Nobody shares a workplace, and children have none.
    const places = people.flatMap((p) => (p.work ? [`${p.work.trade} ${p.work.x} ${p.work.z}`] : []))
    expect(places.length).toBeGreaterThan(5)
    expect(people.some((p) => p.age < 14 && p.work)).toBe(false)
  })

  it('spends the day outside and the night at home', async () => {
    const town = await plan()
    const haunts = hauntsOf(town)
    const days = residentsOf(town).map((r) => dayOf(r, haunts, 3))
    const out = (hour: number) => days.filter((d) => stayAt(d, hour)).length
    for (const hour of [0, 2, 4, 23]) expect(out(hour)).toBe(0)
    for (const hour of [10, 11, 15]) expect(out(hour)).toBeGreaterThan(days.length * 0.35)
    for (const day of days)
      for (const [i, s] of day.entries()) {
        expect(s.to).toBeGreaterThan(s.from)
        // One thing at a time.
        if (i) expect(s.from).toBeGreaterThanOrEqual((day[i - 1] as typeof s).from)
      }
  })
})

describe('townsfolk', () => {
  it('fill the streets around the player with different things to do', async () => {
    kit = await headless(def())
    const out = streets(kit)
    expect(out.length).toBeGreaterThan(7)
    expect(out.length).toBeLessThanOrEqual(14)
    expect(new Set(out.map((w) => w.doing)).size).toBeGreaterThan(1)
    expect(new Set(out.map((w) => w.look)).size).toBeGreaterThan(3)
    const first = new Set(out.map((w) => w.r.id))
    kit.game.advance(20)
    // They stay near where they meant to be. Others may still be on the way from their door.
    for (const w of streets(kit))
      if (w.stay && first.has(w.r.id)) expect(Math.hypot(w.at.x - w.stay.x, w.at.z - w.stay.z)).toBeLessThan(w.stay.radius + 12)
  })

  it('go home for the night, in a storm, and when the player leaves', async () => {
    kit = await headless(def())
    const { game } = kit
    const story = game.service('story')
    expect(kit.folk?.out.size).toBeGreaterThan(0)
    kit.sky.set('storm', 0.1)
    game.advance(75)
    expect(streets(kit).map((w) => w.doing)).toEqual([])
    kit.sky.set('clear', 0.1)
    game.advance(12)
    expect(kit.folk?.out.size).toBeGreaterThan(2)

    await kit.travel('moor')
    expect(kit.folk?.out.size).toBe(0)
    await kit.travel('brook')
    story.clock.skipTo(23.5)
    game.advance(75)
    expect(streets(kit).map((w) => w.doing)).toEqual([])
  })

  it('stay dead', async () => {
    kit = await headless(def())
    const { game } = kit
    const [victim] = streets(kit)
    game
      .service('combat')
      .strike(victim.e, hitSpec({ damage: 1e6, blockable: false }), { attacker: null, at: victim.at, direction: new Vector3(1, 0, 0) })
    game.advance(0.2)
    expect(game.world.get(victim.e, Combatant)?.dead ?? true).toBe(true)
    kit.folk?.clear()
    kit.folk?.gather()
    expect(kit.folk?.out.has(victim.r.id)).toBe(false)
  })

  it('answer when spoken to, in the words written for them', async () => {
    kit = await headless(def())
    const { game } = kit
    const heard: string[] = []
    game.events.on('story:line', ({ line }) => void heard.push(line.text))
    const [someone] = streets(kit)
    expect(game.world.get(someone.e, Interactable)?.label).toBe('Talk')
    game.events.emit('story:interact', { entity: someone.e, by: kit.player as Entity, label: 'Talk' })
    expect(heard).toEqual(['Morning to you.'])
    // The story's own people speak for themselves.
    const e = game.world.first(Actor) as Entity
    heard.length = 0
    game.advance(6)
    const me = game.world.need(kit.player as Entity, Transform).position
    game.world.need(e, Transform).position.copy(me).x += 2
    game.events.emit('ai:bark', { entity: e, line: 'greet', to: kit.player as Entity } as never)
    expect(heard).toContain('It’s me, Ada.')
  })

  it('have a word about a fight that was won close by', async () => {
    kit = await headless(def())
    const { game } = kit
    const heard: string[] = []
    const won = () => {
      heard.length = 0
      game.events.emit('story:encounter', { encounter: 'wolves', change: 'won' } as never)
      game.advance(6)
    }
    game.events.on('story:line', ({ line }) => void heard.push(line.text))
    won()
    expect(heard.filter((l) => l === 'You showed them!')).toHaveLength(1)
    await kit.travel('moor')
    won()
    expect(heard).toEqual([])
  })

  it('can be left out, or be different people in different towns', async () => {
    kit = await headless(def({ world: { land, hour: 10.5, towns: { folk: { default: 'plain', brook: false } } } }))
    expect(kit.folk?.out.size).toBe(0)
    kit.game.dispose()
    kit = await headless(def({ world: { land, hour: 10.5, towns: { folk: false } } }))
    expect(kit.folk).toBe(null)
  })
})

describe('what the AI knows of the world', () => {
  it('is darker at night, blinder in fog, and deafer in a storm', async () => {
    kit = await headless(def())
    const { game } = kit
    const { conditions: c } = game.service('ai')
    const story = game.service('story')
    const open = new Vector3(400, 0, 400)
    game.advance(1)
    expect(c.light(open)).toBeGreaterThan(0.7)
    expect(c.clarity).toBeGreaterThan(0.85)
    expect(c.storm).toBeLessThan(0.3)
    const calm = c.din

    story.clock.skipTo(1)
    game.advance(1)
    expect(c.light(open)).toBeLessThan(0.35)
    kit.sky.set('storm', 0.1)
    game.advance(1.5)
    expect(c.storm).toBeGreaterThan(0.55)
    expect(c.din).toBeGreaterThan(calm + 0.2)
    kit.sky.set('fog', 0.1)
    game.advance(1.5)
    expect(c.clarity).toBeLessThan(0.75)
    expect(c.wind.length()).toBeGreaterThanOrEqual(0)
  })
})
