import { describe, expect, test } from 'vitest'
import {
  collectContent,
  defineCutscene,
  defineFacts,
  defineNpc,
  definePlace,
  giveItem,
  type StageCue,
  Story,
  textKey,
} from '../src/index.ts'

const hall = definePlace({ id: 'hall', name: 'Hall', at: [100, 0], radius: 10 })
const gate = definePlace({ id: 'gate', name: 'Gate', at: [114, 0], radius: 3 })
const ada = defineNpc({ id: 'ada', name: 'Ada', home: hall })
const ben = defineNpc({ id: 'ben', name: 'Ben', home: hall })
const facts = defineFacts({ oath: false, spared: false, scars: 0 })
type Def = Parameters<typeof defineCutscene>[0]
const stage = (cues: unknown[], more: Partial<Def> = {}) => {
  const scene = defineCutscene({ id: 'scene', cast: { ada, ben }, at: hall, cues: cues as never, ...more })
  const s = new Story({ content: collectContent({ hall, gate, ada, ben, facts, scene }) })
  const log: { at: number; cue: StageCue }[] = []
  let now = 0
  const events: string[] = []
  s.events.on('story:cue', (e) => log.push({ at: Math.round(now * 10) / 10, cue: e.cue }))
  s.events.on('story:scene', (e) => events.push(e.change))
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
      now += 0.1
      s.update(0.1)
    }
  }
  s.places.movePlayer(100, 0)
  s.people._update()
  s.scenes.play(scene)
  return { s, log, events, run, types: () => log.map((l) => l.cue.type) }
}

describe('a scene', () => {
  test('counts the offsets of a shot from the line toward something', () => {
    // The gate is east of the hall, so back is west and right is south.
    const { log } = stage([
      { shot: 'wide', look: hall, toward: gate, from: [3, 12, 40], to: [0, 10, 30] },
      { shot: 'wide', look: hall, from: [3, 12, 40] },
    ])
    const [aimed, plain] = log.map((l) => l.cue as Extract<StageCue, { type: 'shot' }>)
    expect(aimed.from?.map((v) => Math.round(v * 100) / 100 + 0)).toEqual([-40, 12, 3])
    expect(aimed.to?.map((v) => Math.round(v * 100) / 100 + 0)).toEqual([-30, 10, 0])
    expect(plain.from).toEqual([3, 12, 40])
  })

  test('plays its cues in time', () => {
    const { s, log, events, run } = stage([
      { fade: 'in', seconds: 1 },
      { shot: 'wide', seconds: 4 },
      ['ada', 'You came back.', { seconds: 2 }],
      { move: 'ben', to: gate, pace: 'walk' },
      { wait: 1 },
      { effect: 'sparks', at: 'ada' },
      { title: 'Chapter One', hold: true, seconds: 3 },
      { do: facts.set('oath') },
    ])
    expect(s.scenes.playing).toBe('scene')
    expect(s.scenes.view?.line).toMatchObject({ who: 'ada', text: 'You came back.' })
    expect(log.map((l) => [l.at, l.cue.type])).toEqual([
      [0, 'fade'],
      [0, 'shot'],
    ])
    run(2.1)
    expect(s.scenes.view?.line).toBeNull()
    expect(log.at(-1)).toMatchObject({ at: 2, cue: { type: 'move', who: 'ben', to: { x: 114, place: 'gate' } } })
    // 14 m at 1.4 m/s.
    expect((log.at(-1)?.cue as { seconds: number } | undefined)?.seconds).toBeCloseTo(10)
    run(1)
    expect(log.slice(-2).map((l) => [l.at, l.cue.type])).toEqual([
      [3, 'effect'],
      [3, 'title'],
    ])
    expect(s.facts.get('oath')).toBe(false)
    run(3)
    expect(s.facts.get('oath')).toBe(true)
    // It isn't over until Ben has arrived.
    expect(s.scenes.playing).toBe('scene')
    run(5.8)
    expect(s.scenes.playing).toBe('scene')
    run(0.4)
    expect(s.scenes.playing).toBeNull()
    expect(events).toEqual(['start', 'end'])
    expect(s.scenes.seen.has('scene')).toBe(true)
  })

  test('takes as long at ten frames a second as at a hundred', () => {
    const time = (dt: number) => {
      const scene = defineCutscene({
        id: 'scene',
        cast: { ada },
        cues: [['ada', 'One', { seconds: 0.73 }], { wait: 0.41 }, ['ada', 'Two', { seconds: 0.37 }], { wait: 0.9 }],
      })
      const s = new Story({ content: collectContent({ hall, ada, scene }) })
      s.scenes.play(scene)
      let t = 0
      while (s.scenes.playing) {
        s.update(dt)
        t += dt
      }
      return t
    }
    expect(time(0.01)).toBeCloseTo(2.41, 1)
    expect(Math.abs(time(0.1) - 2.41)).toBeLessThan(0.11)
  })

  test('skipped, leaves the world exactly as if it had been watched', () => {
    const cues = [
      { fade: 'out', seconds: 1 },
      { music: 'dirge' },
      ['ada', 'It is done.', { do: facts.add('scars') }],
      { move: 'ada', to: gate },
      { play: 'kneel', who: 'ben' },
      { if: facts.has('oath'), then: [{ do: giveItem('sword') }], else: [{ do: giveItem('cloak') }] },
      { color: 'winter', seconds: 5 },
      { do: facts.add('scars') },
      { fade: 'in', seconds: 2 },
    ]
    const watched = stage(cues)
    watched.run(30)
    const skipped = stage(cues)
    expect(skipped.s.scenes.skip()).toBe(true)
    expect(skipped.s.scenes.playing).toBeNull()
    for (const { s } of [watched, skipped]) {
      expect(s.scenes.playing).toBeNull()
      expect([s.facts.num('scars'), s.items.count('cloak'), s.items.count('sword')]).toEqual([2, 1, 0])
    }
    // Everyone is sent straight to where they end up. Camera work and one-off animations are left out.
    const late = skipped.log.map((l) => l.cue)
    expect(late.find((c) => c.type === 'move')).toMatchObject({ who: 'ada', to: { x: 114 }, seconds: 0 })
    expect(late.filter((c) => c.type === 'fade').at(-1)).toMatchObject({ to: 'in', seconds: 0 })
    expect(late.some((c) => c.type === 'play')).toBe(false)
  })

  test('can refuse to be skipped', () => {
    const { s } = stage([['ada', 'Listen.']], { skippable: false })
    expect(s.scenes.view?.skippable).toBe(false)
    expect(s.scenes.skip()).toBe(false)
    expect(s.scenes.playing).toBe('scene')
  })

  test('stops at decisions, even when skipped, and remembers a silence', () => {
    const cues = [
      ['ada', 'What will you do?'],
      {
        choose: [
          { say: 'Spare them.', do: facts.set('spared'), then: [['ben', 'Thank you.'], { do: giveItem('ring') }] },
          { say: 'Say nothing.', tone: 'cold' },
        ],
        seconds: 5,
        silence: 1,
      },
      ['ada', 'So be it.'],
    ]
    const a = stage(cues)
    a.s.scenes.skip()
    expect(a.s.scenes.view?.choices.map((c) => c.text)).toEqual(['Spare them.', 'Say nothing.'])
    expect(a.s.scenes.skip()).toBe(false)
    a.s.scenes.choose(0)
    expect(a.s.scenes.view?.line?.text).toBe('Thank you.')
    a.s.scenes.next()
    expect(a.s.items.count('ring')).toBe(1)
    expect(a.s.scenes.view?.line?.text).toBe('So be it.')

    const b = stage(cues)
    b.s.scenes.next()
    b.run(5.2)
    expect(b.s.scenes.view?.line?.text).toBe('So be it.')
    expect(b.s.facts.get('spared')).toBe(false)
  })

  test('starts several things together and waits for the longest', () => {
    const { log, run, s } = stage([
      { together: [{ fade: 'out', seconds: 1 }, { color: 'night', seconds: 3 }, ['ada', 'Now.', { seconds: 2 }]] },
      { do: facts.set('oath') },
    ])
    expect(log).toHaveLength(2)
    run(2.8)
    expect(s.facts.get('oath')).toBe(false)
    run(0.3)
    expect(s.facts.get('oath')).toBe(true)
  })

  test('sets its hour and weather, and waits behind another scene', () => {
    const { s } = stage([['ada', 'Dawn.']], { hour: 6, weather: 'snow' })
    expect([s.clock.hour, s.clock.weather]).toEqual([6, 'snow'])
    s.scenes.play('scene')
    expect(s.scenes.isPending('scene')).toBe(true)
    s.scenes.skip()
    expect(s.scenes.playing).toBe('scene')
    s.scenes.skip()
    expect(s.scenes.playing).toBeNull()
  })

  test('is saved partway, inside a branch', () => {
    const { s, run } = stage([
      ['ada', 'One.', { seconds: 1 }],
      { if: facts.isNot('oath', true), then: [['ben', 'Two.', { seconds: 2 }], { do: facts.set('spared') }] },
      ['ada', 'Three.'],
    ])
    run(1.5)
    expect(s.scenes.view?.line?.text).toBe('Two.')
    const b = new Story({ content: s.content })
    b.load(JSON.parse(JSON.stringify(s.save())))
    expect(b.scenes.view).toEqual(s.scenes.view)
    b.update(1)
    expect(b.facts.get('spared')).toBe(false)
    b.update(0.6)
    expect(b.facts.get('spared')).toBe(true)
    expect(b.scenes.view?.line?.text).toBe('Three.')
  })

  test('is translated line by line', () => {
    const { s } = stage([{ wait: 1 }, ['ada', 'Snow.'], { title: 'Winter' }])
    s.strings.add('fr', { [textKey('scene', 'Snow.')]: 'La neige.' })
    s.strings.language = 'fr'
    s.update(1)
    expect(s.scenes.view?.line?.text).toBe('La neige.')
  })
})
