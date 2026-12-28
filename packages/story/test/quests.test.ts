import { describe, expect, test } from 'vitest'
import {
  collect,
  collectContent,
  completeObjective,
  decide,
  defeat,
  defineCodex,
  defineEncounter,
  defineFacts,
  defineNpc,
  definePlace,
  defineQuest,
  deliver,
  discover,
  escort,
  giveItem,
  hasItem,
  objectiveDone,
  oneOf,
  protect,
  type QuestChange,
  questIs,
  reach,
  reveal,
  Story,
  sendSignal,
  signal,
  survive,
  takeItem,
  talk,
  until,
} from '../src/index.ts'
import { cove, facts, keeper, lampQuest, newStory, tower } from './tiny.ts'

const field = definePlace({ id: 'field', name: 'Field', at: [0, 0], radius: 10 })
const barn = definePlace({ id: 'barn', name: 'Barn', at: [100, 0], radius: 5 })
const ann = defineNpc({ id: 'ann', name: 'Ann', home: field })
const letter = defineCodex({ id: 'letter', title: 'Letter', category: 'Letters', text: 'Dear all' })
const f = defineFacts({ gate: oneOf(['shut', 'open']), rain: 0 })
type Def = Parameters<typeof defineQuest>[0]
/** A story with one quest, already going. */
const going = (def: Partial<Def> & Pick<Def, 'stages'>) => {
  const quest = defineQuest({
    id: 'q',
    name: 'Q',
    start: Object.keys(def.stages)[0],
    outcomes: { ok: {}, bad: { failed: true } },
    ...def,
  } as never)
  const s = new Story({ content: collectContent({ field, barn, ann, letter, f, quest }) })
  const log: string[] = []
  s.events.on('story:quest', (e) => e.change !== 'progress' && log.push([e.change, e.objective ?? e.view.stage].filter(Boolean).join(' ')))
  s.quests.start('q')
  return Object.assign(s, {
    log,
    open: () =>
      s.quests
        .view('q')
        .objectives.filter((o) => !o.done)
        .map((o) => o.id),
  })
}
const one = (o: object) => going({ stages: { a: { journal: 'A', objectives: { x: o as never }, next: 'ok' } } })

describe('every kind of objective is finished by playing', () => {
  test('reach', () => {
    const s = one(reach(barn, ''))
    s.places.movePlayer(50, 0)
    expect(s.quests.is('q', 'active')).toBe(true)
    s.places.movePlayer(98, 0)
    expect(s.quests.is('q', 'ok')).toBe(true)
  })
  test('reach, when already there', () => {
    const quest = defineQuest({
      id: 'q',
      name: '',
      start: 'a',
      stages: { a: { journal: '', objectives: { x: reach(barn, '') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const s = new Story({ content: collectContent({ barn, quest }) })
    s.places.movePlayer(100, 0)
    s.quests.start(quest)
    s.settle()
    expect(s.quests.is(quest, 'done')).toBe(true)
  })
  test('talk', () => {
    const s = one(talk(ann, ''))
    s.signal({ type: 'talk', person: 'ann' })
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('defeat, by kind, by tag, and only in the right place', () => {
    const s = one(defeat('undead', 3, '', { at: field }))
    s.places.movePlayer(0, 0)
    s.signal({ type: 'defeat', what: 'ghoul', tags: ['undead'] })
    s.signal({ type: 'defeat', what: 'undead' })
    s.signal({ type: 'defeat', what: 'wolf' })
    s.places.movePlayer(60, 0)
    s.signal({ type: 'defeat', what: 'ghoul', tags: ['undead'] })
    expect(s.quests.view('q').objectives[0]).toMatchObject({ have: 2, need: 3, done: false })
    s.places.movePlayer(0, 0)
    s.signal({ type: 'defeat', what: 'ghoul', tags: ['undead'] })
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('collect, which giving things away takes back', () => {
    const s = going({ stages: { a: { journal: '', objectives: { x: collect('herb', 2, ''), y: reach(barn, '') }, next: 'ok' } } })
    s.apply(giveItem('herb', 2))
    expect(s.open()).toEqual(['y'])
    s.apply(takeItem('herb', 1))
    expect(s.open()).toEqual(['x', 'y'])
    s.places.movePlayer(100, 0)
    expect(s.quests.is('q', 'active')).toBe(true)
    s.apply(giveItem('herb'))
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('deliver, which hands things over', () => {
    const s = one(deliver('herb', 2, ann, ''))
    s.apply(giveItem('herb'))
    s.signal({ type: 'talk', person: 'ann' })
    expect(s.items.count('herb')).toBe(1)
    s.apply(giveItem('herb', 2))
    s.signal({ type: 'talk', person: 'ann' })
    expect(s.items.count('herb')).toBe(1)
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('escort, and losing them', () => {
    const s = one(escort(ann, barn, ''))
    s.escorted(ann, field)
    expect(s.quests.is('q', 'active')).toBe(true)
    s.escorted(ann, barn)
    expect(s.quests.is('q', 'done')).toBe(true)
    const t = one(escort(ann, barn, ''))
    t.people.setAlive(ann, false)
    expect(t.quests.is('q', 'bad')).toBe(true)
  })
  test('survive, only counting time in the right place', () => {
    const s = one(survive(5, '', { at: field }))
    s.update(3)
    s.places.movePlayer(0, 0)
    for (let i = 0; i < 4; i++) s.update(1)
    expect(s.quests.view('q').objectives[0]).toMatchObject({ have: 4, need: 5 })
    s.update(1)
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('protect, for a time or while other things get done', () => {
    const s = one(protect(ann, '', { seconds: 4 }))
    for (let i = 0; i < 5; i++) s.update(1)
    expect(s.quests.is('q', 'done')).toBe(true)
    const stages = {
      a: { journal: '', objectives: { guard: protect(ann, ''), work: reach(barn, '') }, next: 'ok', lost: 'grief' },
      grief: { journal: '', objectives: { x: reach(field, '') }, next: 'bad' },
    }
    const t = going({ stages } as never)
    t.places.movePlayer(100, 0)
    expect(t.quests.is('q', 'done')).toBe(true)
    const u = going({ stages } as never)
    u.signal({ type: 'lost', what: 'ann' })
    expect(u.quests.stage('q')).toBe('grief')
  })
  test('discover, a place or a page', () => {
    const s = one(discover(letter, ''))
    s.apply(reveal(letter))
    expect(s.quests.is('q', 'done')).toBe(true)
    const t = one(discover(barn, ''))
    t.apply(reveal(barn))
    expect(t.quests.is('q', 'done')).toBe(true)
  })
  test('decide', () => {
    const s = one(decide(f.ref('gate'), ''))
    s.apply(f.set('gate', 'open'))
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('until something is true', () => {
    const s = one(until(f.atLeast('rain', 3), ''))
    s.apply(f.add('rain', 2))
    expect(s.quests.is('q', 'active')).toBe(true)
    s.apply(f.add('rain'))
    expect(s.quests.is('q', 'done')).toBe(true)
  })
  test('signals from code, counted', () => {
    const s = one(signal('bell', 3, ''))
    s.send('bell')
    s.signal({ type: 'custom', name: 'bell', amount: 2 })
    expect(s.quests.is('q', 'done')).toBe(true)
  })
})

describe('a player who does things out of order', () => {
  /** A quest asking for `count` ogres, in a story with these fights. Each is won before the quest begins if its name is in `won`. */
  const hunt = (count: number, fights: Record<string, { ogre: number; repeat?: number }>, won: string[]) => {
    const encounters = Object.fromEntries(
      Object.entries(fights).map(([id, { ogre, repeat }]) => [
        id,
        defineEncounter({ id, at: barn, trigger: 'manual', repeat, waves: [{ spawn: { ogre } }] }),
      ]),
    )
    const quest = defineQuest({
      id: 'q',
      name: 'Q',
      start: 'a',
      stages: { a: { journal: 'A', objectives: { x: defeat('ogre', count, 'Beat them') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const s = new Story({ content: collectContent({ field, barn, ann, quest, ...encounters }) })
    const win = (id: string) => {
      s.encounters.start(id)
      for (let i = 0; i < fights[id].ogre; i++) s.signal({ type: 'defeat', what: 'ogre', encounter: id })
      expect(s.encounters.won.has(id)).toBe(true)
    }
    for (const id of won) win(id)
    s.quests.start('q')
    s.settle()
    return { s, win, have: () => s.quests.view('q').objectives[0]?.have ?? count }
  }

  test('counts enemies that can’t come back', () => {
    const { s } = hunt(1, { duel: { ogre: 1 } }, ['duel'])
    expect(s.quests.outcome('q')).toBe('ok')
  })

  test('still wants the rematch', () => {
    const { s, win, have } = hunt(1, { duel: { ogre: 1 }, rematch: { ogre: 1 } }, ['duel'])
    expect(have()).toBe(0)
    win('rematch')
    expect(s.quests.outcome('q')).toBe('ok')
  })

  test('counts only as many as it takes to be able to finish', () => {
    const { s, win, have } = hunt(5, { first: { ogre: 4 }, second: { ogre: 3 } }, ['first'])
    expect(have()).toBe(2)
    win('second')
    expect(s.quests.outcome('q')).toBe('ok')
  })

  test('starts from nothing where they keep coming', () => {
    expect(hunt(2, { den: { ogre: 2, repeat: 24 } }, ['den']).have()).toBe(0)
  })

  test('has been there before, if that’s good enough', () => {
    const visit = (before: boolean) => {
      const s = going({
        stages: {
          wait: { journal: 'W', objectives: { x: signal('horn', 1, 'Wait') }, next: 'go' },
          go: { journal: 'G', objectives: { x: reach(barn, 'Go', { before }) }, next: 'ok' },
        },
      })
      s.places.movePlayer(100, 0)
      s.places.movePlayer(0, 0)
      s.signal({ type: 'custom', name: 'horn' })
      s.settle()
      return s.quests.outcome('q')
    }
    expect(visit(true)).toBe('ok')
    expect(visit(false)).toBeNull()
  })
})

describe('the shape of a quest', () => {
  test('in parallel, with extras and enough-of-these', () => {
    const s = going({
      stages: {
        a: {
          journal: '',
          need: 2,
          objectives: {
            x: signal('x', 1, ''),
            y: signal('y', 1, ''),
            z: signal('z', 1, ''),
            extra: signal('e', 1, '', { optional: true, do: giveItem('ribbon') }),
          },
          next: 'ok',
        },
      },
    })
    s.send('e')
    expect(s.items.count('ribbon')).toBe(1)
    s.send('z')
    expect(s.quests.is('q', 'active')).toBe(true)
    s.send('x')
    expect(s.quests.is('q', 'done')).toBe(true)
    expect(s.quests.finished('q/a/y')).toBe(false)
    expect(s.log).toEqual(['started a', 'stage a', 'objective extra', 'objective z', 'objective x', 'done'])
  })

  test('has a first stage by the time anyone hears it started', () => {
    const quest = defineQuest({
      id: 'q',
      name: 'Q',
      start: 'a',
      stages: { a: { journal: '', objectives: { x: reach(barn, 'Find the barn') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const s = new Story({ content: collectContent({ field, barn, quest }) })
    // Maps redraw their markers on every change, this one included.
    const seen: unknown[] = []
    s.events.on('story:quest', (e) => e.change === 'started' && seen.push(e.view.stage, s.quests.markers()[0].text))
    s.quests.start('q')
    expect(seen).toEqual(['a', 'Find the barn'])
  })

  test('branches, and waits when no way on is open yet', () => {
    const s = going({
      stages: {
        a: {
          journal: '',
          objectives: { x: signal('x', 1, '') },
          next: [
            { if: f.is('gate', 'open'), go: 'b' },
            { if: f.atLeast('rain', 5), go: 'bad' },
          ],
        },
        b: { journal: '', objectives: { y: signal('y', 1, '') }, next: 'ok' },
      },
    } as never)
    s.send('x')
    expect(s.quests.stage('q')).toBe('a')
    s.apply(f.set('gate', 'open'))
    expect(s.quests.stage('q')).toBe('b')
  })

  test('objectives can come and go with conditions', () => {
    const s = going({
      stages: {
        a: { journal: '', objectives: { x: signal('x', 1, ''), wet: signal('w', 1, '', { if: f.atLeast('rain', 1) }) }, next: 'ok' },
      },
    })
    expect(s.open()).toEqual(['x'])
    s.apply(f.add('rain'))
    expect(s.open()).toEqual(['x', 'wet'])
    s.send('x')
    expect(s.quests.is('q', 'active')).toBe(true)
    s.apply(f.add('rain', -1))
    expect(s.quests.is('q', 'done')).toBe(true)
  })

  test('runs out of time, but not while people talk', () => {
    const s = going({
      stages: {
        a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'ok', seconds: 10, late: 'late' },
        late: { journal: '', objectives: { y: signal('y', 1, '') }, next: 'bad' },
      },
    } as never)
    s.update(6)
    expect(s.quests.view('q').timeLeft).toBeCloseTo(4)
    s.update(5)
    expect(s.quests.stage('q')).toBe('late')

    const t = newStory()
    t.dialogue.talkTo(keeper)
    t.update(1)
    expect(t.busy).toBe(true)
  })

  test('fails from any stage', () => {
    const s = going({
      fails: [{ if: f.atLeast('rain', 9), go: 'bad' }],
      stages: { a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'ok' } },
    } as never)
    s.apply(f.add('rain', 9))
    expect([s.quests.state('q'), s.quests.outcome('q')]).toEqual(['failed', 'bad'])
    s.send('x')
    expect(s.quests.outcome('q')).toBe('bad')
  })

  test('starts by itself, and can come around again', () => {
    const daily = defineQuest({
      id: 'daily',
      name: 'Daily',
      if: f.atLeast('rain', 1),
      auto: true,
      repeat: 24,
      start: 'a',
      stages: { a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'ok' } },
      outcomes: { ok: { rewards: giveItem('penny') } },
    })
    const s = new Story({ content: collectContent({ f, daily }) })
    s.settle()
    expect(s.quests.state(daily)).toBe('locked')
    s.apply(f.add('rain'))
    expect(s.quests.state(daily)).toBe('active')
    s.send('x')
    expect(s.quests.state(daily)).toBe('done')
    s.clock.advance(23)
    s.settle()
    expect(s.quests.state(daily)).toBe('done')
    s.clock.advance(2)
    s.settle()
    expect(s.quests.state(daily)).toBe('active')
    s.send('x')
    expect(s.items.count('penny')).toBe(2)
  })

  test('can be moved along, finished, or dropped by hand', () => {
    const s = going({
      stages: {
        a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'b' },
        b: { journal: '', objectives: { y: signal('y', 1, '') }, next: 'ok' },
      },
    } as never)
    s.apply(completeObjective('q', 'a', 'x'))
    expect(s.quests.stage('q')).toBe('b')
    s.quests.advance('q', 'a')
    // Coming back to a stage starts it over.
    expect(s.open()).toEqual(['x'])
    s.quests.abandon('q')
    expect(s.quests.state('q')).toBe('failed')
    expect(() => {
      const t = going({ stages: { a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'ok' } } })
      t.quests.finish('q', 'okay')
    }).toThrow('No outcome of "q" has the id "okay". Did you mean "ok"?')
  })
})

describe('what the player sees', () => {
  test('a journal that grows, objectives with counts, and rewards', () => {
    const s = newStory()
    s.quests.start(lampQuest)
    expect(s.quests.view('lamp')).toMatchObject({
      name: 'The Lamp',
      state: 'active',
      stage: 'fetch',
      tracked: true,
      journal: [{ text: 'The lamp is out of oil. There may be some in the wreck.', current: true }],
      objectives: [
        { id: 'cove', text: 'Go to the cove', done: false, have: 0, need: 1 },
        { id: 'crabs', optional: true, need: 2 },
        { id: 'oil', have: 0, need: 2 },
      ],
    })
    s.places.movePlayer(500, 0)
    s.apply(giveItem('oil-can', 2))
    expect(s.quests.view('lamp').journal.map((j) => j.current)).toEqual([false, true])
    s.signal({ type: 'talk', person: 'keeper' })
    s.apply(facts.set('lamp', 'lit'))
    const v = s.quests.view('lamp')
    expect(v).toMatchObject({ state: 'done', outcome: 'lit', objectives: [], tracked: false })
    expect(v.journal.at(-1)).toEqual({ text: 'Ships can see the rocks.', current: true })
  })

  test('markers where there is something to do', () => {
    const s = newStory()
    s.clock.set(1, 10)
    s.quests.start(lampQuest)
    expect(s.quests.markers()).toEqual([
      { quest: 'lamp', objective: 'cove', text: 'Go to the cove', optional: false, x: 500, z: 0, radius: 30, person: null },
    ])
    s.places.movePlayer(500, 0)
    s.apply(giveItem('oil-can', 2))
    s.people._update()
    // Points at Oona wherever she is right now.
    const m = s.quests.markers()[0]
    const at = s.people.position(keeper)
    expect([m.objective, m.x, m.radius, m.person]).toEqual(['give', at?.x, 0, keeper.id])
    s.quests.tracked = null
    expect(s.quests.markers()).toEqual([])
    expect(s.quests.markers('all')).toHaveLength(1)
  })

  test('a marker on the nearest fight that has the enemy', () => {
    const den = (id: string, at: typeof field, open = true) =>
      defineEncounter({ id, at, trigger: 'manual', if: open ? undefined : f.atLeast('rain', 5), waves: [{ spawn: { ogre: 1 } }] })
    const quest = defineQuest({
      id: 'q',
      name: 'Q',
      start: 'a',
      stages: { a: { journal: 'A', objectives: { x: defeat('ogre', 2, 'Beat them') }, next: 'ok' } },
      outcomes: { ok: {} },
    })
    const hill = definePlace({ id: 'hill', name: 'Hill', at: [40, 0], radius: 4 })
    const content = { field, barn, hill, ann, f, quest, far: den('far', barn), near: den('near', field), later: den('later', hill, false) }
    const s = new Story({ content: collectContent(content) })
    s.quests.start('q')
    s.places.movePlayer(30, 0)
    const at = () => s.quests.markers().map((m) => [m.x, m.radius])
    expect(at()).toEqual([[0, 10]])
    s.encounters.start('near')
    s.signal({ type: 'defeat', what: 'ogre', encounter: 'near' })
    expect(at()).toEqual([[100, 5]])
  })

  test('the main quest takes over tracking', () => {
    const q = (id: string, kind: string) =>
      defineQuest({
        id,
        name: id,
        kind,
        start: 'a',
        stages: { a: { journal: '', objectives: { x: signal(id, 1, '') }, next: 'ok' } },
        outcomes: { ok: {} },
      })
    const s = new Story({ content: collectContent({ a: q('a', 'side'), b: q('b', 'main'), c: q('c', 'side') }) })
    for (const id of ['a', 'b', 'c']) s.quests.start(id)
    expect(s.quests.tracked).toBe('b')
    s.send('b')
    expect(s.quests.tracked).toBe('a')
  })
})

describe('asking about a quest', () => {
  test('from conditions', () => {
    const s = newStory()
    const is = (what: Parameters<typeof questIs>[1]) => s.check(questIs(lampQuest, what as 'active'))
    expect([is('available'), is('started'), is('active')]).toEqual([true, false, false])
    s.quests.start(lampQuest)
    expect([is('active'), is('fetch' as never), is('return' as never)]).toEqual([true, true, false])
    s.places.movePlayer(500, 0)
    expect(s.check(objectiveDone(lampQuest, 'fetch', 'cove'))).toBe(true)
    s.quests.finish('lamp', 'broken')
    expect([is('failed'), is('ended'), is('broken' as never), is('lit' as never)]).toEqual([true, true, true, false])
    // @ts-expect-error there is no such stage
    questIs(lampQuest, 'fetching')
  })
})

describe('saving in the middle of a quest', () => {
  test('keeps stages, counts, timers, and what comes next', () => {
    const s = newStory()
    const changes: QuestChange[] = []
    s.quests.start(lampQuest)
    s.places.movePlayer(500, 0)
    s.signal({ type: 'defeat', what: 'crab' })
    s.apply(giveItem('oil-can'))
    const saved = JSON.parse(JSON.stringify(s.save()))
    // Going on doesn't change what was saved.
    s.apply(giveItem('oil-can'))
    expect(s.quests.stage('lamp')).toBe('return')

    const b = newStory()
    b.events.on('story:quest', (e) => changes.push(e.change))
    b.load(saved)
    expect(changes).toEqual([])
    expect(b.quests.view('lamp')).toMatchObject({
      stage: 'fetch',
      objectives: [{ done: true }, { have: 1, need: 2 }, { have: 1, need: 2 }],
      tracked: true,
    })
    b.signal({ type: 'defeat', what: 'crab' })
    b.apply(giveItem('oil-can'))
    expect(b.quests.finished('lamp/fetch/crabs')).toBe(true)
    b.signal({ type: 'talk', person: 'keeper' })
    b.apply(facts.set('lamp', 'lit'))
    expect(b.quests.outcome('lamp')).toBe('lit')
  })

  test('copes with quests that were changed or removed', () => {
    const s = going({
      stages: {
        a: { journal: '', objectives: { x: signal('x', 1, '') }, next: 'b' },
        b: { journal: '', objectives: { y: signal('y', 1, '') }, next: 'ok' },
      },
    } as never)
    s.send('x')
    const saved = JSON.parse(JSON.stringify(s.save()))
    const t = going({ stages: { first: { journal: '', objectives: { y: signal('y', 1, '') }, next: 'ok' } } })
    t.load(saved)
    expect(t.quests.stage('q')).toBe('first')
    const none = new Story({ content: collectContent({ field }) })
    none.load(saved)
    expect(none.quests.active).toEqual([])
  })
})

test('two things that undo each other are reported instead of hanging', () => {
  const s = newStory()
  s.watch(facts.has('knows-keeper'), (now) => s.apply(facts.set('knows-keeper', !now)))
  expect(() => s.apply(facts.set('knows-keeper'))).toThrow(
    'keeps changing without coming to rest. Look for two things that undo each other',
  )
})

test('names and signals reach game code', () => {
  const s = newStory()
  const heard: unknown[] = []
  s.events.on('story:signal', (e) => heard.push(e))
  s.apply(sendSignal('open-gate', { fast: true }))
  expect(heard).toEqual([{ name: 'open-gate', data: { fast: true } }])
  expect(s.check(hasItem('oil-can'))).toBe(false)
  expect([s.nameOf(tower.id), s.nameOf(cove.id), s.nameOf('you'), s.nameOf('nobody')]).toEqual([
    'The lighthouse',
    'Wreck cove',
    'You',
    'nobody',
  ])
})
