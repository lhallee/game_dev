import { describe, expect, test } from 'vitest'
import {
  beatIs,
  type CampaignDef,
  collectContent,
  cycleAtLeast,
  defineAchievement,
  defineCampaign,
  defineCodex,
  defineDialogue,
  defineEncounter,
  defineFacts,
  defineNpc,
  definePlace,
  defineRoute,
  defineRun,
  defineScene,
  defineWorldEvent,
  endStory,
  giveItem,
  oneOf,
  type RunView,
  Story,
} from '../src/index.ts'
import { newStory, facts as tinyFacts } from './tiny.ts'

const home = definePlace({ id: 'home', name: 'Home', at: [0, 0], radius: 20, known: true, safe: true })
const hill = definePlace({ id: 'hill', name: 'Hill', at: [2000, 0], radius: 50 })
const ford = definePlace({ id: 'ford', name: 'Ford', at: [6000, 0], radius: 50 })
const port = definePlace({ id: 'port', name: 'Port', at: [10_000, 0], radius: 100 })
const ada = defineNpc({ id: 'ada', name: 'Ada', home })
const f = defineFacts({ a: false, b: false, c: false, side: false, path: oneOf(['none', 'high', 'low']) })
const arrival = defineScene({ id: 'arrival', cast: { ada }, cues: [['ada', 'Here at last.'], { do: f.set('a') }] })
const chat = defineDialogue({ id: 'chat', with: ada, cast: { ada }, nodes: { x: [['ada', 'Well?']] } })
const siege = defineEncounter({ id: 'siege', at: home, trigger: 'manual', waves: [{ spawn: { ghost: 1 } }] })

const begin = (def: Omit<CampaignDef, 'id' | 'name' | 'endings'> & Partial<CampaignDef>, extra: object = {}) => {
  const campaign = defineCampaign({ id: 'tale', name: 'Tale', endings: [{ id: 'end', name: 'The End' }], ...def })
  const s = new Story({ content: collectContent({ home, hill, ford, port, ada, f, arrival, chat, siege, campaign, ...extra }) })
  const log: string[] = []
  s.events.on('story:beat', (e) => log.push(`${e.change === 'start' ? '+' : '-'}${e.part.id}`))
  s.campaign.begin()
  return Object.assign(s, { log })
}
const now = (s: Story) =>
  s.campaign
    .now()
    .filter((p) => p.kind === 'beat')
    .map((p) => p.id)

describe('a campaign', () => {
  test('goes from beat to beat, each waiting for its own kind of thing', () => {
    const s = begin({
      begin: { place: home, hour: 20, weather: 'rain', do: giveItem('map') },
      acts: [
        {
          id: 'one',
          name: 'Act One',
          card: { title: 'One' },
          color: 'dusk',
          chapters: [
            {
              id: 'ch',
              music: 'calm',
              beats: [
                { id: 'watch', scene: arrival },
                { id: 'ask', talk: chat },
                { id: 'fight', encounter: siege, music: 'war', checkpoint: true, leave: giveItem('trophy') },
                { id: 'wait', until: f.has('b') },
              ],
            },
          ],
        },
      ],
    })
    expect([s.places.player.x, s.clock.hour, s.clock.weather, s.items.count('map')]).toEqual([0, 20, 'rain', 1])
    expect(s.campaign.mood).toEqual({ color: 'dusk', music: 'calm' })
    expect(now(s)).toEqual(['watch'])
    s.scenes.skip()
    expect(now(s)).toEqual(['ask'])
    expect(s.dialogue.active).toBe(true)
    s.dialogue.next()
    expect(now(s)).toEqual(['fight'])
    expect(s.campaign.mood.music).toBe('war')
    // The beat starts its own fight.
    expect(s.encounters.active).toEqual(['siege'])
    s.signal({ type: 'defeat', what: 'ghost' })
    expect(s.items.count('trophy')).toBe(1)
    expect(s.campaign.progress).toBeCloseTo(0.75)
    expect(s.campaign.ended).toBeNull()
    s.apply(f.set('b'))
    expect(s.campaign.ended).toBe('end')
    expect(s.log).toEqual(['+one', '+ch', '+watch', '-watch', '+ask', '-ask', '+fight', '-fight', '+wait', '-wait', '-ch', '-one'])
  })

  test('shows cards and names', () => {
    const cards: unknown[] = []
    const campaign = defineCampaign({
      id: 'tale',
      name: 'Tale',
      acts: [
        {
          id: 'one',
          name: 'Act One',
          card: { title: 'The Road', subtitle: '{place}' },
          chapters: [{ id: 'ch', beats: [{ id: 'x', until: f.has('a') }] }],
        },
      ],
      endings: [{ id: 'end', name: 'The End' }],
    })
    const s = new Story({ content: collectContent({ f, campaign }) })
    s.events.on('story:beat', (e) => e.card && cards.push(e.card))
    s.campaign.begin()
    expect(cards).toEqual([{ title: 'The Road', subtitle: '{place}' }])
    expect(s.campaign.outline().map((p) => `${p.kind} ${p.name || p.id} ${p.state}`)).toEqual([
      'act Act One active',
      'chapter ch active',
      'beat x active',
    ])
  })

  test('as a hub, opens parts together and needs only some of them', () => {
    const beats = ['a', 'b', 'c'].map((k) => ({ id: k, until: f.has(k as 'a') }))
    const s = begin({
      acts: [
        {
          id: 'act',
          chapters: [
            { id: 'hub', order: 'free', need: 2, beats },
            { id: 'last', beats: [{ id: 'z', until: f.has('side') }] },
          ],
        },
      ],
    })
    expect(now(s)).toEqual(['a', 'b', 'c'])
    s.apply(f.set('c'))
    expect(now(s)).toEqual(['a', 'b'])
    s.apply(f.set('a'))
    // What was still going ends with the hub.
    expect(now(s)).toEqual(['z'])
    expect(s.campaign.outline().find((p) => p.id === 'b')?.state).toBe('skipped')
  })

  test('takes one branch, lets optional parts wait, and gates others', () => {
    const s = begin({
      acts: [
        {
          id: 'act',
          chapters: [
            {
              id: 'ch',
              beats: [
                { id: 'choose', until: f.isNot('path', 'none') },
                { id: 'aside', optional: true, until: f.has('side') },
                { id: 'high', only: f.is('path', 'high'), until: f.has('a') },
                { id: 'low', only: f.is('path', 'low'), until: f.has('b') },
                { id: 'later', if: f.has('c') },
              ],
            },
          ],
        },
      ],
      endings: [
        { id: 'high-end', name: 'High', if: beatIs('high') },
        { id: 'low-end', name: 'Low' },
      ],
    })
    s.apply(f.set('path', 'low'))
    expect(now(s)).toEqual(['aside', 'low'])
    s.apply(f.set('b'))
    expect(now(s)).toEqual(['aside'])
    expect(s.campaign.ended).toBeNull()
    s.apply(f.set('c'))
    expect(s.campaign.ended).toBe('low-end')
  })

  test('as an open world, lets acts run side by side', () => {
    const s = begin({
      order: 'free',
      acts: [
        { id: 'main', chapters: [{ id: 'm', beats: [{ id: 'm1', until: f.has('a') }] }] },
        { id: 'guild', if: f.has('side'), chapters: [{ id: 'g', beats: [{ id: 'g1', until: f.has('b') }] }] },
      ],
    })
    expect(now(s)).toEqual(['m1'])
    s.apply(f.set('side'))
    expect(now(s)).toEqual(['m1', 'g1'])
    s.apply(f.set('b'))
    s.apply(f.set('a'))
    expect(s.campaign.ended).toBe('end')
  })

  test('can be ended from anywhere, after a last scene', () => {
    const s = begin({
      acts: [{ id: 'act', chapters: [{ id: 'ch', beats: [{ id: 'x', until: f.has('a') }] }] }],
      endings: [
        { id: 'early', name: 'Early', if: f.has('side'), scene: arrival, do: giveItem('medal') },
        { id: 'end', name: 'End' },
      ],
    })
    s.apply(endStory('early'))
    expect([s.campaign.ended, s.scenes.playing, s.items.count('medal')]).toEqual([null, 'arrival', 1])
    s.scenes.skip()
    expect(s.campaign.ended).toBe('early')
    expect(() => s.campaign.end('late')).not.toThrow()
  })

  test('explains unknown parts', () => {
    const s = newStory()
    s.campaign.begin()
    expect(() => s.check(beatIs('hlep'))).toThrow('No beat, chapter, or act has the id "hlep". Did you mean "help"?')
    expect(() => s.campaign.end('lihgt')).toThrow('No ending has the id "lihgt". Did you mean "light"?')
  })

  test('plays again, keeping what it says to', () => {
    const lore = defineCodex({
      id: 'lore',
      title: 'Lore',
      category: 'World',
      text: ['Once.', { text: 'Twice.', if: cycleAtLeast(1) }],
      when: f.has('b'),
    })
    const twice = defineAchievement({ id: 'again', name: 'Again', about: 'Come back', when: cycleAtLeast(1) })
    const s = begin(
      {
        begin: { place: home, do: giveItem('map') },
        acts: [{ id: 'act', chapters: [{ id: 'ch', beats: [{ id: 'x', until: f.has('a') }] }] }],
        again: { keep: ['codex', 'map', 'bonds'], do: giveItem('crown') },
      },
      { lore, twice },
    )
    s.places.movePlayer(2000, 0)
    s.people.changeBond(ada, 40)
    s.apply([f.set('b'), f.set('a')])
    expect(s.campaign.ended).toBe('end')
    expect(s.journal.entries()[0].paragraphs).toEqual(['Once.'])
    s.campaign.again()
    expect([s.campaign.cycle, s.campaign.ended, [...s.campaign.endings], now(s)]).toEqual([1, null, ['end'], ['x']])
    expect([s.facts.get('a'), s.items.count('map'), s.items.count('crown'), s.people.bond(ada), s.places.found.has('hill')]).toEqual([
      false,
      1,
      1,
      40,
      true,
    ])
    expect(s.journal.entries()[0].paragraphs).toEqual(['Once.', 'Twice.'])
    expect(s.journal.hasEarned('again')).toBe(true)
  })

  test('is saved in the middle', () => {
    const def = {
      begin: { place: home },
      acts: [
        {
          id: 'act',
          color: 'dawn',
          chapters: [
            {
              id: 'ch',
              beats: [
                { id: 'x', scene: arrival },
                { id: 'y', until: f.has('b') },
                { id: 'z', until: f.has('c') },
              ],
            },
          ],
        },
      ],
    }
    const s = begin(def)
    s.scenes.next()
    s.apply(f.set('b'))
    expect(now(s)).toEqual(['z'])
    const b = begin(def)
    b.load(JSON.parse(JSON.stringify(s.save())))
    expect(now(b)).toEqual(['z'])
    expect(b.campaign.mood.color).toBe('dawn')
    b.apply(f.set('c'))
    expect(b.campaign.ended).toBe('end')
  })
})

describe('the journal', () => {
  test('opens by itself or when told, and keeps secrets', () => {
    const page = defineCodex({ id: 'page', title: 'Page', category: 'Letters', text: 'Hello' })
    const beast = defineCodex({ id: 'beast', title: 'Beast', category: 'Creatures', text: 'Grr', when: f.has('a') })
    const hidden = defineAchievement({
      id: 'hush',
      name: 'Hush',
      about: 'Say nothing',
      when: f.has('b'),
      hidden: true,
      do: giveItem('star'),
    })
    const s = new Story({ content: collectContent({ f, home, page, beast, hidden }) })
    const news: string[] = []
    s.events.on('story:codex', (e) => news.push(e.title))
    s.events.on('story:achievement', (e) => news.push(e.name))
    s.settle()
    expect(s.journal.achievements()).toEqual([{ id: 'hush', name: '???', about: '', earned: false, hidden: true }])
    s.reveal('page')
    s.apply([f.set('a'), f.set('b')])
    expect(news).toEqual(['Page', 'Beast', 'Hush'])
    expect(s.journal.entries('Creatures').map((e) => [e.id, e.unread])).toEqual([['beast', true]])
    s.journal.read(beast)
    expect(s.journal.entries().map((e) => e.unread)).toEqual([true, false])
    expect(s.journal.discovery()).toEqual({ places: [1, 1], codex: [2, 2] })
    expect([s.journal.achievements()[0].name, s.items.count('star')]).toEqual(['Hush', 1])
  })
})

describe('a journey', () => {
  const stray = defineWorldEvent({ id: 'stray', cooldown: 1, do: giveItem('dog') })
  const road = defineRoute({
    id: 'road',
    name: 'The coast road',
    path: [home, [4000, 0], port],
    stops: [
      { at: hill, enter: giveItem('view') },
      { at: ford, until: f.has('a') },
    ],
    pace: 4,
    weather: [
      { weather: 'fog', weight: 1, along: [0, 0.3] },
      { weather: 'snow', weight: 1, along: [0.31, 1] },
    ],
    weatherEvery: 1,
    arrive: giveItem('letter'),
  })
  const start = (extra: object = {}) => {
    const s = new Story({ content: collectContent({ home, hill, ford, port, f, road, stray, ...extra }) })
    s.places.movePlayer(0, 0)
    s.journey.begin('road')
    return s
  }

  test('covers ground, stops where it should, and waits at closed roads', () => {
    const s = start()
    expect(s.journey.view()).toMatchObject({ km: 0, total: 10, next: { place: 'hill', km: 2 }, last: null, blockedAt: 'ford' })
    const a = s.journey.travel(8)
    expect(a).toMatchObject({ halt: 'stop', place: 'hill' })
    expect(a.km).toBeCloseTo(2)
    expect(a.hours).toBeCloseTo(0.5)
    expect([s.items.count('view'), s.places.found.has('hill'), s.places.player.x]).toEqual([1, true, 2000])
    s.journey.travel(8)
    expect(s.journey.km).toBeCloseTo(6)
    expect(s.journey.travel(8)).toMatchObject({ halt: 'blocked', place: 'ford', km: 0 })
    s.apply(f.set('a'))
    const c = s.journey.travel(8)
    expect(c.halt).toBe('arrived')
    expect([s.items.count('letter'), s.journey.finished.has('road')]).toEqual([1, true])
  })

  test('is the same trip on foot', () => {
    const s = start()
    s.apply(f.set('a'))
    for (let x = 0; x <= 10_000; x += 25) {
      s.places.movePlayer(x, 30)
      s.update(1)
    }
    expect(s.journey.km).toBeCloseTo(10)
    expect([s.items.count('view'), s.items.count('letter')]).toEqual([1, 1])
    // Wandering far off the road doesn't count.
    const t = start()
    t.places.movePlayer(3000, 5000)
    t.update(1)
    expect(t.journey.km).toBe(0)
  })

  test('has weather by region, camps, and things that happen on the way', () => {
    const s = start()
    s.apply(f.set('a'))
    const seen: string[] = []
    const log: string[] = []
    s.events.on('story:rest', (e) => log.push(`rest ${e.hours}`))
    while (!s.journey.finished.has('road')) {
      s.journey.travel(1)
      seen.push(`${s.clock.weather} ${s.journey.km <= 3 ? 'near' : s.journey.km > 7 ? 'far' : 'between'}`)
    }
    expect(seen).toContain('snow far')
    expect(seen.some((x) => x === 'snow near' || x === 'fog far')).toBe(false)
    s.clock.set(3, 21)
    s.journey.camp()
    expect([s.clock.hour, s.clock.day, log]).toEqual([6, 4, ['rest 9']])
    expect(s.checkpoints.current).toMatchObject({ x: 10_000, place: 'port' })

    const busy = defineRoute({ ...road, id: 'busy', stops: [], events: [stray], eventsPerDay: 100 })
    const t = start({ busy })
    t.journey.begin('busy')
    expect(t.journey.travel(3).halt).toBe('event')
    expect(t.items.count('dog')).toBe(1)
  })

  test('is saved on the road', () => {
    const s = start()
    s.journey.travel(8)
    s.journey.travel(0.5)
    const b = start()
    b.load(JSON.parse(JSON.stringify(s.save())))
    expect(b.journey.view()).toEqual(s.journey.view())
    expect(b.journey.km).toBeCloseTo(4)
  })

  test('finishes a beat', () => {
    const s = begin(
      { begin: { place: home }, acts: [{ id: 'act', chapters: [{ id: 'ch', beats: [{ id: 'walk', route: road }] }] }] },
      { road, stray },
    )
    s.apply(f.set('a'))
    while (s.campaign.ended === null) s.journey.travel(4)
    expect(s.items.count('letter')).toBe(1)
  })
})

describe('a run', () => {
  const dive = defineRun({
    id: 'dive',
    name: 'The Deep',
    length: 5,
    rooms: {
      cave: { kind: 'fight', name: 'Cave', spawn: { bat: 2 } },
      nest: { kind: 'elite', spawn: { spider: 1 }, depth: [3, 4], most: 1, weight: 3 },
      shrine: { kind: 'rest', name: 'Shrine', reward: null, most: 1 },
      talk: { kind: 'event', talk: chat, most: 1 },
      heart: { kind: 'boss', name: 'Heart', spawn: { wyrm: 1 }, reward: 'crown' },
    },
    fixed: { 5: 'heart' },
    rewards: {
      gold: { name: 'Gold', do: giveItem('gold', 10), weight: 3 },
      vigor: { name: 'Vigor', do: giveItem('vigor') },
      crown: { name: 'Crown', do: giveItem('crown'), weight: 0 },
    },
    begin: giveItem('torch'),
    win: giveItem('win'),
    lose: giveItem('ash'),
  })
  const start = (seed?: string) => {
    const s = new Story({ content: collectContent({ home, ada, chat, dive }) })
    s.places.movePlayer(0, 0)
    s.run.begin(dive, seed)
    return s
  }
  const clear = (s: Story) => {
    const v = s.run.view() as RunView
    if (v.room?.kind === 'rest') s.run.clear()
    while (s.dialogue.active) s.dialogue.next()
    for (const foe of ['bat', 'bat', 'spider', 'wyrm']) if (s.run.view()?.state === 'inside') s.signal({ type: 'defeat', what: foe })
  }

  test('goes from door to door to the last room', () => {
    const s = start('seed')
    const v = s.run.view() as RunView
    expect(v).toMatchObject({ run: 'dive', name: 'The Deep', seed: 'seed', depth: 0, length: 5, state: 'choosing', room: null })
    expect(v.doors).toHaveLength(2)
    expect(v.doors.every((d) => d.kind !== 'boss' && d.kind !== 'elite')).toBe(true)
    const kinds: string[] = []
    for (let i = 0; i < 5; i++) {
      const door = s.run.view()?.doors[0]
      s.run.open(0)
      kinds.push(s.run.view()?.room?.kind as string)
      const before = door?.reward ? s.items.count(door.reward.id) : 0
      clear(s)
      if (door?.reward) expect(s.items.count(door.reward.id)).toBeGreaterThan(before)
    }
    expect(kinds[4]).toBe('boss')
    expect(s.run.view()?.state).toBe('won')
    expect([s.items.count('torch'), s.items.count('win'), s.items.count('crown'), s.run.won.has('dive'), s.run.attempts.dive]).toEqual([
      1,
      1,
      1,
      true,
      1,
    ])
  })

  test('repeats exactly with the same seed, whatever else happens', () => {
    const doors = (seed: string, noise: boolean) => {
      const s = start(seed)
      const out: unknown[] = []
      for (let i = 0; i < 5; i++) {
        out.push(s.run.view()?.doors)
        if (noise) s.dice.int(1, 6)
        s.run.open(0)
        clear(s)
      }
      return out
    }
    expect(doors('x', true)).toEqual(doors('x', false))
    expect(doors('x', false)).not.toEqual(doors('y', false))
  })

  test('is lost when the player falls, and leaves no fight behind', () => {
    const s = start('fight')
    s.checkpoints.set(home)
    while (s.run.view()?.room?.kind !== 'fight') {
      const i = s.run.view()?.doors.findIndex((d) => d.kind === 'fight') as number
      s.run.open(Math.max(0, i))
      if (i < 0) clear(s)
    }
    expect(s.encounters.active).toHaveLength(1)
    s.checkpoints.respawn()
    expect([s.run.view()?.state, s.items.count('ash'), s.encounters.active, s.encounters.unfinished.size]).toEqual(['lost', 1, [], 0])
    s.run.begin(dive)
    expect([s.run.attempts.dive, s.run.view()?.depth]).toEqual([2, 0])
  })

  test('is saved between rooms and inside one', () => {
    const s = start('save')
    s.run.open(0)
    const inside = JSON.parse(JSON.stringify(s.save()))
    const b = start()
    b.load(inside)
    expect(b.run.view()).toEqual(s.run.view())
    clear(b)
    clear(s)
    expect(b.run.view()).toEqual(s.run.view())
    expect(b.run.view()?.state).toBe('choosing')
  })
})

test('facts of the tiny story lead to either of its endings', () => {
  for (const [value, ending] of [
    ['lit', 'light'],
    ['broken', 'dark'],
  ] as const) {
    const s = newStory()
    s.campaign.begin()
    s.scenes.skip()
    s.quests.start('lamp')
    s.quests.advance('lamp', 'light')
    s.apply(tinyFacts.set('lamp', value))
    expect(s.campaign.ended).toBe(ending)
  }
})
