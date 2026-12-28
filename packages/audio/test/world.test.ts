import { type Entity, Game, MemoryStorage, Player, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  allBeds,
  allCalls,
  callReach,
  calmDay,
  defineBed,
  mixAmbience,
  readScene,
  type Surroundings,
} from '../src/ambience/surroundings.ts'
import type { AudioEngine, PlayOptions } from '../src/engine/service.ts'
import { distanceGain } from '../src/engine/space.ts'
import { defineRule, dropRule, SoundMap, soundFor, soundMap } from '../src/map.ts'
import { audioModule } from '../src/module.ts'
import { MusicDirector } from '../src/music/director.ts'
import type { MusicPlayer } from '../src/music/player.ts'
import { findSound } from '../src/sounds/index.ts'
import { report } from '../src/synth/analyze.ts'
import { levels, renderSound } from '../src/synth/render.ts'
import { planSpeech, speechShapes, syllable } from '../src/voice/speech.ts'
import { cryOf, defineVoice, findVoice, Voice } from '../src/voice/voices.ts'

const newGame = () => new Game({ id: 'audio-test', storage: new MemoryStorage() })

describe('ambience', () => {
  const mix = (o: Partial<Surroundings>) => mixAmbience({ ...calmDay, ...o })
  const beds = (o: Partial<Surroundings>) => Object.fromEntries([...mix(o).beds].map(([k, v]) => [k.slice(4), v.level]))
  const rate = (o: Partial<Surroundings>, sound: string) => mix(o).calls.find((c) => c.call.sound === sound)?.perMinute ?? 0

  it('uses sounds that exist', () => {
    for (const x of [...allBeds(), ...allCalls()]) expect(findSound(x.sound)?.name, x.sound).toBe(x.sound)
    for (const x of allBeds()) expect(findSound(x.sound)?.loop, `${x.sound} has to be a loop`).toBeGreaterThan(0)
    for (const x of allCalls()) expect(findSound(x.sound)?.loop ?? 0, `${x.sound} must not be a loop`).toBe(0)
  })

  it('knows day from night and summer from winter', () => {
    expect(rate({ forest: 0.8, hour: 6 }, 'bird/robin')).toBeGreaterThan(rate({ forest: 0.8, hour: 13 }, 'bird/robin'))
    expect(rate({ forest: 0.8, hour: 23 }, 'bird/robin')).toBe(0)
    expect(rate({ forest: 0.8, hour: 9, temperature: -10 }, 'bird/robin')).toBe(0)
    expect(rate({ forest: 0.8, hour: 9, temperature: -10 }, 'bird/chickadee')).toBeGreaterThan(0)
    expect(beds({ hour: 23, temperature: 20 }).crickets).toBeGreaterThan(0.3)
    expect(beds({ hour: 23, temperature: -5 }).crickets).toBeUndefined()
    expect(beds({ hour: 12, temperature: 20 }).crickets).toBeUndefined()
    expect(rate({ hour: 23, forest: 0.8 }, 'bird/owl')).toBeGreaterThan(0)
    // A game with short winter days says when it's dark.
    expect(readScene({ ...calmDay, hour: 17, dark: 1 }).day).toBe(0)
  })

  it('rises with the weather, and hides small sounds behind it', () => {
    expect(beds({ wind: 18 })['wind-strong']).toBeGreaterThan(beds({ wind: 8 })['wind-strong'])
    expect(beds({ wind: 2 })['wind-howl']).toBeUndefined()
    expect(beds({ rain: 1 })['rain-heavy']).toBeGreaterThan(0.8)
    expect(rate({ rain: 1, forest: 1, hour: 6 }, 'bird/robin')).toBeLessThan(0.1)
    expect(beds({ snow: 1, wind: 16 }).blizzard).toBeGreaterThan(0.8)
  })

  it('goes quiet indoors, underground, and under water', () => {
    const [out, inside] = [mix({ rain: 1, wind: 14 }), mix({ rain: 1, wind: 14, indoors: 1 })]
    expect(inside.cutoff).toBeLessThan(1000)
    expect(inside.beds.get('amb/rain-heavy')!.level).toBeLessThan(out.beds.get('amb/rain-heavy')!.level * 0.5)
    expect(inside.beds.get('amb/rain-roof')!.level).toBeGreaterThan(0.8)
    expect(Object.keys(beds({ underwater: 1, wind: 20, rain: 1 }))).toEqual(['underwater'])
    expect([mix({ underwater: 1 }).room, mix({ cave: 1 }).room, mix({ indoors: 1 }).room, mix({ forest: 1 }).room, mix({}).room]).toEqual([
      'underwater',
      'cave',
      'room',
      'forest',
      'field',
    ])
  })

  it('places every call where it can be heard', () => {
    for (const c of allCalls()) {
      const def = findSound(c.sound)!
      const own = levels[def.loudness] + (def.level ?? 0)
      const { volume, carry } = callReach(c, own)
      const heard = (meters: number) => own + 20 * Math.log10(volume * distanceGain(carry, meters))
      expect(heard(c.away[0]), c.sound).toBeCloseTo(c.heard, 5)
      expect(heard(c.away[1]), c.sound).toBeCloseTo(c.heard - 10, 5)
      expect(c.heard, c.sound).toBeGreaterThan(-37)
      expect(c.heard, c.sound).toBeLessThan(-24)
    }
  })

  it('stays within sensible levels in any weather', () => {
    for (let i = 0; i < 400; i++) {
      const pick = (k: number, max = 1) => (((i + 1) * (k * 2 + 1) * 0.6180339) % 1) * max
      const m = mix({
        hour: pick(1, 24),
        wind: pick(2, 30),
        rain: pick(3),
        snow: pick(4),
        storm: pick(5),
        temperature: pick(6, 60) - 25,
        forest: pick(7),
        needles: pick(8),
        grass: pick(9),
        sea: pick(10),
        lake: pick(11),
        people: pick(12),
        indoors: pick(13),
        cave: pick(14),
        dread: pick(15),
        battle: pick(16),
      })
      for (const [name, b] of m.beds) {
        expect(b.level, name).toBeGreaterThan(0)
        expect(b.level, name).toBeLessThanOrEqual(1.4)
      }
      for (const c of m.calls) expect(Number.isFinite(c.perMinute) && c.perMinute > 0 && c.perMinute < 40, c.call.sound).toBe(true)
    }
  })

  it('can be extended', () => {
    defineBed({ sound: 'mill/wheel', level: (s) => s.people * s.river })
    expect(mix({ people: 1, river: 1 }).beds.get('mill/wheel')?.level).toBe(1)
    defineBed({ sound: 'mill/wheel', level: () => 0 })
    expect(mix({ people: 1, river: 1 }).beds.has('mill/wheel')).toBe(false)
  })
})

describe('the sound map', () => {
  let game: Game
  let map: SoundMap
  let hero: Entity
  let played: { name: string; o: PlayOptions; stopped: boolean }[]
  const names = () => played.map((p) => p.name)
  const at = new Vector3(1, 0, 2)
  const emit = (name: string, e: object) => (game.events.emit as (n: string, e: object) => void)(name, e)
  const blow = (o: object = {}) => ({
    target: hero,
    attacker: null,
    result: 'hit',
    damage: 10,
    critical: false,
    at,
    direction: new Vector3(),
    spec: { element: 'physical', poise: 10, tags: ['melee'] },
    ...o,
  })

  beforeEach(() => {
    game = newGame()
    played = []
    const engine = {
      bank: { find: findSound },
      play: (name: string, o: PlayOptions = {}) => {
        const p = { name: findSound(name)?.name ?? `missing ${name}`, o, stopped: false }
        played.push(p)
        return {
          name,
          get playing() {
            return !p.stopped
          },
          stop: () => void (p.stopped = true),
          setVolume() {},
          setPitch() {},
          move() {},
        }
      },
    }
    map = new SoundMap(game, engine as unknown as AudioEngine)
    hero = game.world.spawn(Player(), Transform())
  })
  afterEach(() => map.dispose())

  it('picks footsteps by surface and pace, and dirt when a surface is unknown', () => {
    emit('move', { entity: hero, kind: 'step', speed: 1.5, surface: 'snow', at })
    emit('move', { entity: hero, kind: 'step', speed: 7, surface: 'stone', at })
    emit('move', { entity: hero, kind: 'step', speed: 7, surface: 'moon-cheese', at })
    expect(names()).toEqual(['step/snow-sneak', 'step/stone-run', 'step/dirt-run'])
  })

  it('lands harder from higher', () => {
    emit('move', { entity: hero, kind: 'land', speed: 4, surface: 'grass', at })
    emit('move', { entity: hero, kind: 'land', speed: 14, surface: 'grass', at })
    expect(names()).toEqual(['land/grass-light', 'land/grass-heavy'])
    expect(played[1].o.volume).toBeGreaterThan(played[0].o.volume!)
  })

  it('answers each result of a blow, and leaves spells to magic', () => {
    emit('combat:hit', blow())
    expect(names()[0]).toBe('hit/flesh')
    played.length = 0
    emit('combat:hit', blow({ result: 'parried' }))
    emit('combat:hit', blow({ result: 'blocked' }))
    expect(names()).toEqual(['parry/ring', 'block/metal'])
    played.length = 0
    emit('combat:hit', blow({ spec: { element: 'fire', poise: 30, tags: ['spell'] } }))
    expect(names().filter((n) => n.startsWith('hit/') || n.startsWith('fire/'))).toEqual([])
    emit('combat:hit', blow({ critical: true, spec: { element: 'frost', poise: 40, tags: ['melee'] } }))
    expect(names()).toEqual(expect.arrayContaining(['hit/flesh-heavy', 'frost/impact', 'combat/critical']))
  })

  it('hits what a body is made of, in the voice it was given', () => {
    const golem = game.world.spawn(Transform(), Voice({ name: 'stone', body: 'stone' }))
    emit('combat:hit', blow({ target: golem }))
    emit('combat:death', { entity: golem, killer: hero, spec: {} })
    expect(names()).toEqual(expect.arrayContaining(['hit/stone', 'collapse/rumble']))
  })

  it('never gives an animal a human voice', () => {
    let kind = ''
    game.provide('ai' as never, { mind: () => ({ kind }) } as never)
    vi.spyOn(game.world, 'inspect').mockImplementation(() => ({ Animal: { kind } }))
    const cries = ['sheep', 'deer', 'crow', 'capybara'].map((k) => {
      kind = k
      played.length = 0
      emit('combat:hit', blow({ target: game.world.spawn(Transform()), damage: 30 }))
      return names().filter((n) => n.startsWith('creature/') || n.startsWith('bird/') || n.startsWith('voice/'))
    })
    expect(cries).toEqual([['creature/bleat'], ['creature/bleat'], ['bird/crow'], ['creature/whimper']])
  })

  it('sizes explosions and falling buildings', () => {
    emit('world:impact', { at, radius: 1, power: 10, element: 'physical' })
    emit('world:impact', { at, radius: 9, power: 40, element: 'physical' })
    emit('structure:break', { at, count: 2, mass: 40, energy: 10, material: 'wood' })
    emit('structure:break', { at, count: 60, mass: 20000, energy: 10, material: 'stone' })
    expect(names()).toEqual(['explosion/small', 'explosion/huge', 'break/wood', 'break/stone-big', 'collapse/rumble', 'collapse/dust'])
  })

  it('ends loops when their reason is gone', () => {
    const motor = { mode: 'glide', velocity: new Vector3(0, 0, -14) }
    vi.spyOn(game.world, 'inspect').mockReturnValue({ Motor: motor })
    emit('move', { entity: hero, kind: 'glide', speed: 14, surface: 'air', at })
    const glide = played.find((p) => p.name === 'move/glide')!
    map.update()
    expect(glide.stopped).toBe(false)
    expect(glide.o.follow).toBe(hero)
    motor.mode = 'ground'
    map.update()
    expect(glide.stopped).toBe(true)
  })

  it('names only sounds that exist', () => {
    for (const r of soundMap.values()) {
      if (typeof r.sound === 'function') continue
      for (const n of [r.sound].flat()) if (!n.includes('{')) expect(findSound(n)?.name, `rule "${r.id}"`).toBe(n)
    }
  })

  it('can be changed by a game, and survives a broken rule', () => {
    defineRule({ id: 'lantern', on: 'story:signal', when: { name: 'lantern' }, sound: 'fire/ignite', volume: 0.5 })
    emit('story:signal', { name: 'lantern', data: null })
    emit('story:signal', { name: 'other', data: null })
    expect(names()).toEqual(['fire/ignite'])
    dropRule('lantern')
    emit('story:signal', { name: 'lantern', data: null })
    expect(names()).toHaveLength(1)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    defineRule({
      id: 'bad',
      on: 'story:signal',
      sound: () => {
        throw new Error('oops')
      },
    })
    emit('story:signal', { name: 'x', data: null })
    emit('story:signal', { name: 'x', data: null })
    expect(error).toHaveBeenCalledTimes(1)
    dropRule('bad')
    error.mockRestore()
  })

  it('tells tools what would play', () => {
    expect(soundFor('footsteps', { entity: hero, kind: 'step', speed: 7, surface: 'mud', at }, map.context)).toMatch(/^step\/mud-run/)
    expect(() => soundFor('nope', {}, map.context)).toThrow(/footsteps/)
  })
})

describe('the music director', () => {
  const setup = () => {
    const game = newGame()
    const music = {
      playing: true,
      mood: 'explore',
      intensity: 0.3,
      setMood(m: string) {
        this.mood = m
      },
      sting: vi.fn(),
      cue: vi.fn(),
    }
    const director = new MusicDirector(game, music as unknown as MusicPlayer)
    const hero = game.world.spawn(Player(), Transform())
    const foe = game.world.spawn(Transform())
    const emit = (name: string, e: object) => (game.events.emit as (n: string, e: object) => void)(name, e)
    const wait = (seconds: number) => {
      for (let t = 0; t < seconds; t += 0.1) director.update(0.1)
    }
    return { game, music, director, hero, foe, emit, wait }
  }

  it('turns to combat when someone attacks, and waits before calming down', () => {
    const { music, hero, foe, emit, wait } = setup()
    wait(8)
    emit('ai:mood', { entity: foe, mood: 'suspicious', from: 'calm', target: hero })
    wait(1)
    expect(music.mood).toBe('tension')
    emit('ai:mood', { entity: foe, mood: 'alert', from: 'suspicious', target: hero })
    expect(music.sting).not.toHaveBeenCalledWith('danger')
    wait(1)
    expect(music.mood).toBe('combat')
    emit('combat:death', { entity: foe, killer: hero, spec: {} })
    wait(3)
    expect(music.mood).toBe('combat')
    wait(8)
    expect(music.mood).toBe('explore')
  })

  it('plays harder as the fight does', () => {
    const { director, hero, foe, emit, wait } = setup()
    emit('ai:mood', { entity: foe, mood: 'alert', from: 'calm', target: hero })
    wait(0.5)
    const before = director.judge().intensity
    for (let i = 0; i < 8; i++) emit('combat:hit', { target: foe, attacker: hero })
    expect(director.judge().intensity).toBeGreaterThan(before)
  })

  it('follows a boss from start to victory', () => {
    const { music, director, emit, wait } = setup()
    emit('boss:moment', { moment: 'start', music: null })
    wait(0.5)
    expect(music.mood).toBe('boss1')
    emit('boss:moment', { moment: 'desperation', music: null })
    wait(0.5)
    expect(music.mood).toBe('boss3')
    emit('boss:moment', { moment: 'won', music: null })
    expect(music.sting).toHaveBeenCalledWith('victory')
    expect(director.state.boss).toBe(false)
  })
})

describe('voices', () => {
  const line = 'Not tonight. The *ice* is thin, and the river has a long memory. Do you hear it?'

  it('says the same thing the same way, in time with the text', () => {
    const v = findVoice('mara')
    const [a, b] = [planSpeech(line, v), planSpeech(line, v)]
    expect(a).toEqual(b)
    expect(a.syllables.length).toBeGreaterThan(5)
    const shapes = new Set(speechShapes(v))
    let last = -1
    for (const s of a.syllables) {
      expect(s.at).toBeGreaterThan(last)
      expect(s.at).toBeLessThan(a.seconds)
      expect(shapes.has(s.shape), s.shape).toBe(true)
      expect(s.chars).toBeLessThanOrEqual(line.length)
      last = s.at
    }
  })

  it('rises at the end of a question and sinks at the end of a statement', () => {
    const v = { pitch: 150, lilt: 0, speed: 20 }
    const end = (text: string) => planSpeech(text, v, { perSecond: 12 }).syllables.at(-1)!.pitch
    expect(end('You saw the lantern go out over the water?')).toBeGreaterThan(end('You saw the lantern go out over the water.') * 1.15)
  })

  it('speaks slower when sad and higher when afraid', () => {
    const v = findVoice('mara')
    const mean = (mood: string) => {
      const p = planSpeech(line, v, { mood, perSecond: 20 }).syllables
      return { count: p.length, pitch: p.reduce((a, s) => a + s.pitch, 0) / p.length }
    }
    expect(mean('afraid').pitch).toBeGreaterThan(mean('sad').pitch)
    expect(mean('afraid').count).toBeGreaterThanOrEqual(mean('sad').count)
  })

  it('copes with any script and with nothing to say', () => {
    // One character is a whole syllable here, so such text should be typed more slowly.
    expect(planSpeech('今夜は氷が薄い。', findVoice('yuki'), { perSecond: 12 }).syllables.length).toBeGreaterThan(3)
    expect(planSpeech('Привет, странник!', findVoice('ivan')).syllables.length).toBeGreaterThan(2)
    expect(planSpeech('', findVoice('mara')).syllables).toEqual([])
    expect(planSpeech('...', findVoice('mara')).syllables).toEqual([])
  })

  it('gives everyone a voice of their own', () => {
    const pitches = new Set(Array.from({ length: 30 }, (_, i) => Math.round(findVoice(`villager-${i}`).pitch)))
    expect(pitches.size).toBeGreaterThan(20)
    expect(findVoice('villager-3')).toBe(findVoice('villager-3'))
  })

  it('takes the pace and the mouth of a recorded line from the recording', async () => {
    // Loud for a second, then nearly silent for a second.
    const samples = Float32Array.from({ length: 2000 }, (_, i) => (i < 1000 ? 0.5 : 0.001) * Math.sin(i * 1.3))
    const clip = { duration: 2, sampleRate: 1000, numberOfChannels: 1, getChannelData: () => samples } as unknown as AudioBuffer
    const game = newGame()
    await game.use(audioModule())
    const { voices, bank } = game.service('audio')
    vi.spyOn(bank, 'wait').mockResolvedValue(clip)
    voices.recording = (text, { who }) => (who === 'mara' && text === line ? '/audio/mara-1.ogg' : null)
    const s = voices.say(line, { who: 'mara' })
    expect([s.chars, s.mouth, voices.active]).toEqual([0, 0, true])
    await new Promise((r) => setTimeout(r, 0))
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) game.tick(1 / 60)
    }
    run(0.5)
    expect(s.seconds).toBe(2)
    expect(voices.mouth('mara')).toBeGreaterThan(0.5)
    expect(s.chars / line.length).toBeGreaterThan(0.1)
    expect(s.chars / line.length).toBeLessThan(0.4)
    run(1)
    expect(voices.mouth('mara')).toBeLessThan(0.1)
    expect(s.playing).toBe(true)
    run(0.7)
    expect(s.playing).toBe(false)
    expect(s.chars).toBe(line.length)
    await game.dispose()
  })

  it('says a line in syllables when its recording is missing or takes too long', async () => {
    const game = newGame()
    await game.use(audioModule())
    const { voices, bank } = game.service('audio')
    const wait = vi.spyOn(bank, 'wait').mockResolvedValue(null)
    const a = voices.say(line, { who: 'mara', clip: '/audio/gone.ogg' })
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 40; i++) game.tick(1 / 60)
    expect(a.chars).toBeGreaterThan(5)
    wait.mockReturnValue(new Promise(() => {}))
    const b = voices.say(line, { who: 'mara', clip: '/audio/slow.ogg' })
    expect(a.playing).toBe(false)
    for (let i = 0; i < 180; i++) game.tick(1 / 60)
    expect(b.chars).toBe(0)
    for (let i = 0; i < 100; i++) game.tick(1 / 60)
    expect(b.chars).toBeGreaterThan(5)
    await game.dispose()
  })

  it('makes clean syllables for small and large voices', () => {
    for (const who of ['child', 'giant', 'spirit'])
      for (const shape of ['stop-a', 'soft-i', 'air-u']) {
        const r = renderSound(syllable(who, findVoice(who), shape))
        const q = report(r.channels, r.rate)
        expect(q.broken, `${who} ${shape}`).toBe(false)
        expect(q.edges, `${who} ${shape}`).toBeLessThan(0.05)
        expect(q.seconds).toBeLessThan(0.45)
      }
  })

  it('cries like what it is', () => {
    expect(cryOf(findVoice('wolf'), 'hurt')?.sound).toBe('creature/whimper')
    expect(cryOf(findVoice('hero'), 'hurt')?.sound).toMatch(/^voice\/hurt-/)
    expect(cryOf(findVoice('narrator'), 'hurt')).toBeNull()
    defineVoice('kettle', { pitch: 100, cries: { any: 'creature/hiss', death: 'none' } })
    expect(cryOf(findVoice('kettle'), 'whatever')?.sound).toBe('creature/hiss')
    expect(cryOf(findVoice('kettle'), 'death')).toBeNull()
  })
})

describe('the module', () => {
  it('runs without a browser, answers events, and cleans up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const game = newGame()
    await game.use(audioModule({ music: 'long-road', ambience: { forest: 0.5 } }))
    const audio = game.service('audio')
    const me = game.world.spawn(Player(), Transform())
    const emit = (name: string, e: object) => (game.events.emit as (n: string, e: object) => void)(name, e)
    emit('sound', { name: 'ui/confirm' })
    emit('move', { entity: me, kind: 'step', speed: 6, surface: 'grass', at: new Vector3() })
    emit('settings:change', { id: 'audio.music', value: 0.25 })
    emit('story:line', { line: { who: 'mara', text: 'Hello there.', mood: 'warm', voice: null }, how: 'line' })
    for (let i = 0; i < 30; i++) game.tick(1 / 60)
    expect(audio.unlocked).toBe(false)
    expect(audio.volumes.music).toBe(0.25)
    expect(audio.voices.active).toBe(true)
    // The typewriter keeps quiet while someone is speaking.
    expect(audio.accept?.('ui-type')).toBe(false)
    emit('story:dialogue', { view: null })
    expect(audio.voices.active).toBe(false)
    expect(error).not.toHaveBeenCalled()
    await game.dispose()
    error.mockRestore()
  })

  it('warns once about a sound that does not exist, with suggestions', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const game = newGame()
    await game.use(audioModule({ ambience: false }))
    game.events.emit('sound', { name: 'fire/kaboom' })
    game.events.emit('sound', { name: 'fire/kaboom' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toMatch(/fire\/kaboom.*Close matches/)
    await game.dispose()
    warn.mockRestore()
  })
})
