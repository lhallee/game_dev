import '@gf/ai/bosses/samples/the-warden'
import '@gf/ai/enemies/samples/beasts'
import { defineEnemy, enemies, presets, step } from '@gf/ai'
import { Voice } from '@gf/audio'
import { Combatant, Fighter, hitSpec } from '@gf/combat'
import { Transform } from '@gf/core'
import { Motor, movementProfile } from '@gf/movement'
import { village } from '@gf/rpg/samples/village/index'
import { collectContent, defineCampaign, defineEncounter, defineNpc, definePlace } from '@gf/story'
import { noiseSource } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { defineGame, type GameDef, headless, type Kit } from '../src/index.ts'

if (!enemies.has('test-brute'))
  defineEnemy({
    id: 'test-brute',
    name: 'Brute',
    about: 'Stands there and can be hit.',
    look: 'raider',
    hp: 30,
    radius: 0.35,
    height: 1.8,
    moves: 'human',
    style: presets.skirmisher(),
    voice: 'stone',
    tags: ['construct'],
    attacks: [
      {
        id: 'swat',
        range: [0, 2],
        steps: [step.strike({ area: { shape: 'cone', reach: 2, angle: 90 } as never, windup: 0.5, answer: 'parry', hit: { damage: 1 } })],
      },
    ],
  })

const camp = definePlace({ id: 'camp', name: 'The Camp', kind: 'camp', at: [40, 40], radius: 30, safe: true, known: true })
const ford = definePlace({ id: 'ford', name: 'The Ford', kind: 'landmark', at: [90, 40], radius: 14 })
const miller = defineNpc({ id: 'miller', name: 'Oda', role: 'villager', home: camp })
const fight = (enemy: string, music?: string) =>
  defineEncounter({ id: 'ford-fight', at: ford, trigger: 'enter', waves: [{ spawn: { [enemy]: 2 } }], music })
const story = (...more: object[]) =>
  collectContent({
    camp,
    ford,
    miller,
    ...Object.fromEntries(more.map((m, i) => [`more${i}`, m])),
    tale: defineCampaign({
      id: 'tale',
      name: 'A Short Tale',
      begin: { place: camp },
      acts: [{ id: 'one', name: 'One', chapters: [{ id: 'first', name: 'First', beats: [{ id: 'wait' }] }] }],
      endings: [],
    }),
  } as never)

const def = (more: Partial<GameDef> = {}): GameDef =>
  defineGame({
    id: 'kit-parts',
    title: 'Low Water',
    world: { land: noiseSource({ seed: 3 }), hour: 8 },
    content: story(),
    without: ['plants', 'destruction'],
    ...more,
  })
let kit: Kit | undefined
afterEach(() => {
  kit?.game.dispose()
  kit = undefined
})
const settle = async (k: Kit, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.25) {
    k.game.advance(0.25)
    await new Promise((r) => setTimeout(r))
  }
}

describe('checking a game before it starts', () => {
  it('lists everything that is misspelled at once, with a suggestion', async () => {
    const wrong = def({
      content: story(fight('test-brutte', 'no-such-tune')),
      hero: { spells: ['storm-needel'], weapons: ['longswrod'] },
    })
    const error = await headless(wrong).then(
      (k) => {
        kit = k
        return ''
      },
      (e: Error) => e.message,
    )
    expect(error).toContain('"test-brutte"')
    expect(error).toContain('Did you mean "test-brute"')
    expect(error).toContain('"storm-needle"')
    expect(error).toContain('"longsword"')
    expect(error).toContain('no-such-tune')
  })

  it('has nothing to say about a game that is fine', async () => {
    kit = await headless(def({ content: story(fight('test-brute', 'boss')) }))
    expect(kit.state).toBe('playing')
  })
})

describe('moves to learn', () => {
  it('stay locked until something teaches them, and come back with a saved game', async () => {
    kit = await headless(def({ content: village, hero: { locked: ['glide', 'air-jump', 'wall-run'] } }))
    const { game } = kit
    const mine = () => movementProfile(game.world.need(kit!.player!, Motor).profile)
    expect(mine().glide.on).toBe(false)
    expect(mine().jump.airJumps).toBe(0)
    expect(mine().slide.on).toBe(true)
    game.service('rpg').hero.teach('move', 'glide')
    game.service('rpg').hero.teach('move', 'air-jump')
    await settle(kit, 0.5)
    expect(mine().glide.on).toBe(true)
    expect(mine().jump.airJumps).toBe(movementProfile('hero').jump.airJumps)
    expect(mine().wallrun.on).toBe(false)
    kit.saves.save('one')
    await kit.newGame()
    expect(mine().glide.on).toBe(false)
    await kit.load('one')
    expect(mine().glide.on).toBe(true)
    // Nobody else's profile was touched.
    expect(movementProfile('hero').glide.on).toBe(true)
  })
})

describe('the fallen', () => {
  it('lie there for a moment and are gone', async () => {
    kit = await headless(def())
    const { game } = kit
    const at = game.world.need(kit.player!, Transform).position
    const e = game.service('ai').spawn('test-brute', new Vector3(at.x + 6, at.y, at.z))
    await settle(kit, 0.25)
    expect(game.world.need(e, Voice)).toMatchObject({ name: 'stone', body: 'stone' })
    game
      .service('combat')
      .strike(e, hitSpec({ damage: 9999, blockable: false, dodgeable: false }), { attacker: null, at, direction: new Vector3(1, 0, 0) })
    expect(game.world.need(e, Combatant).dead).toBe(true)
    await settle(kit, 2)
    expect(game.world.exists(e)).toBe(true)
    await settle(kit, 3.5)
    expect(game.world.exists(e)).toBe(false)
    // The player is never cleared away.
    expect(kit.player).toBeDefined()
  })
})

describe('autosaves', () => {
  const autos = (k: Kit) => k.game.saves.list().filter((s) => s.slot.startsWith('auto'))
  it('happen every few minutes, or never if the player says so', async () => {
    kit = await headless(def())
    const { settings } = kit.game.service('ui')
    settings.set('gameplay.autosave', 0)
    await settle(kit, 1)
    const before = autos(kit)
      .map((s) => s.savedAt)
      .join()
    kit.game.advance(130)
    expect(
      autos(kit)
        .map((s) => s.savedAt)
        .join(),
    ).toBe(before)
    settings.set('gameplay.autosave', 1)
    await settle(kit, 1)
    expect(autos(kit).length).toBeGreaterThan(0)
  })
})

describe('text', () => {
  it('can be added by language, and replaces the engine’s own words', async () => {
    kit = await headless(def({ strings: { en: { 'pause.quit': 'Leave the road' }, fr: { 'pause.quit': 'Quitter la route' } } }))
    expect(kit.game.strings.t('pause.quit')).toBe('Leave the road')
    kit.game.strings.language = 'fr'
    expect(kit.game.strings.t('pause.quit')).toBe('Quitter la route')
  })
})

describe('people of the story', () => {
  it('have bodies, voices of their own, and nothing to fight with unless they need it', async () => {
    kit = await headless(def())
    await settle(kit, 0.5)
    const e = kit.cast.entity('miller')
    expect(e).toBeDefined()
    expect(kit.game.world.need(e!, Voice).name).toBe('miller')
    expect(kit.game.world.get(e!, Fighter)?.weapons ?? ['unarmed']).toEqual(['unarmed'])
  })
})
