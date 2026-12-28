import '@gf/ai/bosses/samples/the-warden'
import '@gf/ai/enemies/samples/beasts'
import { defineEnemy, enemies, presets, step } from '@gf/ai'
import { Voice } from '@gf/audio'
import { Combatant, Fighter, hitSpec } from '@gf/combat'
import { Transform, teleport } from '@gf/core'
import { castAssist } from '@gf/magic'
import { Motor, movementProfile } from '@gf/movement'
import { village } from '@gf/rpg/samples/village/index'
import { collectContent, defeat, defineCampaign, defineEncounter, defineNpc, definePlace, defineQuest, startFight } from '@gf/story'
import { GROUND_KINDS, noiseSource, routeFrame } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { defineGame, type GameDef, headless, type Kit, weathers } from '../src/index.ts'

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

describe('a game that leaves parts out', () => {
  const land = noiseSource({ preset: 'plains', seed: 1 })
  const world = { land, start: [0, 0] as [number, number], towns: false as const }
  const without = ['magic', 'rpg', 'ai', 'audio', 'plants', 'destruction', 'footprints'] as const
  const pages = (kit: Kit) =>
    ['inventory', 'character', 'skills', 'spellbook', 'journal', 'codex', 'map'].filter((id) =>
      kit.game.service('ui').screens.definition(id),
    )

  it('runs, falls, and gets up again with none of them', async () => {
    const kit = await headless(defineGame({ id: 'bare', title: 'Bare', world, without }))
    const { game } = kit
    game.input.setMove(0, 1)
    game.advance(3)
    expect(game.world.need(kit.player as number, Transform).position.length()).toBeGreaterThan(8)
    const blow = hitSpec({ damage: 1e6, blockable: false, parryable: false, dodgeable: false })
    const at = game.world.need(kit.player as number, Transform).position
    game.service('combat').strike(kit.player as number, blow, { attacker: null, at, direction: new Vector3(0, 0, 1) })
    game.advance(6)
    expect(kit.state).toBe('fallen')
    game.service('ui').menus.death.actions.choose('retry')
    for (let i = 0; i < 40 && kit.state !== 'playing'; i++) {
      game.advance(0.25)
      await new Promise((r) => setTimeout(r))
    }
    expect(kit.state).toBe('playing')
    game.dispose()
  })

  it('has only menu pages with something on them', async () => {
    const kit = await headless(defineGame({ id: 'bare', title: 'Bare', world, without }))
    expect(pages(kit)).toEqual(['map'])
    kit.game.dispose()
  })

  it('keeps a page that it brings itself', async () => {
    const kit = await headless(
      defineGame({
        id: 'own-page',
        title: 'Own page',
        world,
        without,
        setup: ({ game }) =>
          game.service('ui').screens.define({ id: 'journal', pause: true, layer: 'page', group: 'field', title: 'field.journal' }),
      }),
    )
    expect(pages(kit)).toEqual(['journal', 'map'])
    kit.game.dispose()
  })

  it('says so when the story needs what it left out', async () => {
    const def = defineGame({ id: 'lonely', title: 'Lonely', world, content: story(), without: ['ai'] })
    await expect(headless(def)).rejects.toThrow('The story has people, and they need the AI')
  })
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
      content: story(
        fight('test-brutte', 'no-such-tune'),
        definePlace({ id: 'mill', name: 'The Mill', kind: 'building', at: [200, 40], radius: 8, look: 'cotage' }),
      ),
      hero: { spells: ['storm-needel'], weapons: ['longswrod'] },
      world: { land: noiseSource({ seed: 3, preset: 'plains' }), towns: { folk: { default: 'plain', camp: 'vikins' } } },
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
    expect(error).toContain('Did you mean "cottage"')
    expect(error).toContain('"vikins"')
  })

  it('has nothing to say about a game that is fine', async () => {
    kit = await headless(def({ content: story(fight('test-brute', 'boss')) }))
    expect(kit.state).toBe('playing')
  })
})

describe('ground that the story uses', () => {
  /** The same land, under one endless wood. */
  const hills = noiseSource({ seed: 3 })
  const wood = {
    ...hills,
    features: async () => [],
    async tile(...where: Parameters<typeof hills.tile>) {
      const t = await hills.tile(...where)
      return { ...t, kinds: t.kinds.map(() => GROUND_KINDS.indexOf('forest')), trees: t.trees.map(() => 255) }
    },
  }
  const ring = defineEncounter({
    id: 'ring',
    at: ford,
    trigger: 'manual',
    waves: [{ spawn: { 'test-brute': 1 } }],
    arena: { radius: 14, lock: true },
  })

  it('is open grass, in the middle of a wood too', async () => {
    kit = await headless(def({ content: story(ring), world: { land: wood, hour: 8 } }))
    const land = kit.game.service('land')
    const at = (x: number, z: number) => {
      const { kind, treeCover } = land.sampleAt(x, z)
      return [kind, Math.round(treeCover * 10) / 10]
    }
    await land.load(65, 40, 80)
    // The camp, the arena by the ford, and the wood on the other side of both.
    expect([at(40, 40), at(90, 40), at(90, 110)]).toEqual([
      ['grass', 0],
      ['grass', 0],
      ['forest', 1],
    ])
  })
})

describe('a locked arena', () => {
  const locked = (enemy: string) =>
    defineEncounter({
      id: 'ring',
      at: ford,
      trigger: 'manual',
      waves: [{ spawn: { [enemy]: 1 } }],
      arena: { radius: 14, lock: true },
    })
  const walk = async (k: Kit, x: number, z: number, seconds: number) => {
    const p = k.game.world.need(k.player!, Transform).position
    const { intent } = k.game.world.need(k.player!, Motor)
    for (let t = 0; t < seconds; t += 0.1) {
      intent.move.set(x - p.x, z - p.z).clampLength(0, 1)
      k.game.advance(0.1)
    }
    await new Promise((r) => setTimeout(r))
  }

  it('closes once the player is inside, and opens when the fight is won', async () => {
    kit = await headless(def({ content: story(locked('test-brute')) }))
    const { game } = kit
    const [story_, movement, ai] = [game.service('story'), game.service('movement'), game.service('ai')]
    const mid = story_.places.positionOf('ford')
    const place = (dx: number) =>
      movement.place(kit!.player!, mid.x + dx, game.service('land').heightAt(mid.x + dx, mid.z) + 0.05, mid.z, 0)
    game.world.need(kit.player!, Combatant).protected = true
    place(20)
    story_.apply(startFight('ring'))
    await settle(kit, 0.5)
    const [fence] = ai.fences
    expect(fence.locked).toBe(false)
    place(2)
    await settle(kit, 0.25)
    expect(fence.locked).toBe(true)
    const out = () => Math.hypot(...(['x', 'z'] as const).map((k) => game.world.need(kit!.player!, Transform).position[k] - mid[k]))
    await walk(kit, mid.x + 60, mid.z, 5)
    expect(out()).toBeLessThan(14)
    for (const m of ai.minds)
      if (m.kind === 'test-brute')
        game.service('combat').strike(m.entity, hitSpec({ damage: 1e6, blockable: false }), {
          attacker: null,
          at: m.t.position,
          direction: new Vector3(1, 0, 0),
        })
    await settle(kit, 1)
    expect(story_.encounters.won.has('ring')).toBe(true)
    expect(ai.fences.size).toBe(0)
    await walk(kit, mid.x + 60, mid.z, 5)
    expect(out()).toBeGreaterThan(16)
  })

  it('of a boss waits for the player too', async () => {
    kit = await headless(def({ content: story(locked('the-warden')) }))
    const { game } = kit
    const mid = game.service('story').places.positionOf('ford')
    const place = (dx: number) =>
      game.service('movement').place(kit!.player!, mid.x + dx, game.service('land').heightAt(mid.x + dx, mid.z) + 0.05, mid.z, 0)
    place(19)
    game.service('story').apply(startFight('ring'))
    await settle(kit, 0.5)
    const [fight] = game.service('ai').fights
    expect([fight.state, fight.radius]).toEqual(['waiting', 14])
    place(8)
    await settle(kit, 0.25)
    expect(fight.state).toBe('intro')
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

describe('magic in the world', () => {
  it('cuts down trees, and brings them back', async () => {
    kit = await headless(
      def({
        without: ['destruction'],
        world: { land: noiseSource({ seed: 3, preset: 'plains' }), plants: 'temperate deciduous', towns: false },
      }),
    )
    const { game } = kit
    const plants = game.service('plants')
    const grove = game.service('magic').trees
    expect(grove).toBe(plants)
    await plants.settled()
    const at = game.world.need(kit.player!, Transform).position
    const [tree] = plants.near(at.x, at.z, 90)
    expect(tree).toBeDefined()
    grove?.fell(tree as never, { x: 1, z: 0 })
    game.advance(0.1)
    expect(plants.near(tree.position.x, tree.position.z, 0.5)).toHaveLength(0)
    grove?.regrow(tree.position.x, tree.position.z, 3)
    game.advance(0.1)
    expect(plants.near(tree.position.x, tree.position.z, 0.5)).toHaveLength(1)
  })

  it('answers to its keys the way the player chose', async () => {
    kit = await headless(def())
    const { settings } = kit.game.service('ui')
    expect([castAssist.numbersCast, castAssist.aimFirst, castAssist.toggleHold]).toEqual([true, false, false])
    settings.set('gameplay.spellKeys', 'aim')
    settings.set('accessibility.toggleCast', 'toggle')
    expect([castAssist.numbersCast, castAssist.aimFirst, castAssist.toggleHold]).toEqual([true, true, true])
    settings.set('gameplay.spellKeys', 'choose')
    expect([castAssist.numbersCast, castAssist.aimFirst]).toEqual([false, false])
    settings.set('gameplay.spellKeys', 'cast')
    settings.set('accessibility.toggleCast', 'hold')
  })
})

describe('settings', () => {
  it('of a game come on top of the usual ones', async () => {
    kit = await headless(
      def({
        settings: [
          { id: 'gameplay.goats', kind: 'toggle', default: true },
          { id: 'camera.fov', kind: 'range', default: 71, min: 60, max: 80, step: 1, show: 'degrees' },
        ],
      }),
    )
    const { settings } = kit.game.service('ui')
    expect([settings.on('gameplay.goats'), settings.num('camera.fov'), settings.on('gameplay.tutorials')]).toEqual([true, 71, true])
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

describe('the way to a quest', () => {
  it('is shown until the player is there', async () => {
    const hunt = defineQuest({
      id: 'hunt',
      name: 'The Hunt',
      kind: 'main',
      summary: 'A brute at the ford.',
      start: 'go',
      stages: { go: { journal: 'Beat it.', objectives: { brute: defeat('test-brute', 1, 'Beat the brute', { at: ford }) }, next: 'done' } },
      outcomes: { done: {} },
    })
    const world = { land: noiseSource({ preset: 'plains', seed: 1 }), towns: false as const }
    kit = await headless(def({ content: story(hunt), world }))
    const { game } = kit
    const { quests, places } = game.service('story')
    quests.start('hunt')
    const mid = places.positionOf('ford')
    const shown = async (dx: number) => {
      game.service('movement').place(kit!.player!, mid.x + dx, game.service('land').heightAt(mid.x + dx, mid.z) + 0.05, mid.z, 0)
      await settle(kit!, 1.5)
      const { hud } = game.service('ui')
      return { ways: hud.waypoints.value.map((w) => w.label), compass: hud.markers.value.some((m) => m.id === 'q:brute') }
    }
    expect(await shown(90)).toEqual({ ways: ['Beat the brute'], compass: true })
    // In the middle of the fight, a label would only be in the way.
    expect(await shown(3)).toEqual({ ways: [], compass: true })
    expect(await shown(90)).toEqual({ ways: ['Beat the brute'], compass: true })
  })
})

describe('a giant', () => {
  const blow = { damage: 9999, blockable: false, dodgeable: false }

  it('keeps its broken legs, and stands on them again', async () => {
    kit = await headless(def())
    const { game } = kit
    const { world } = game
    const at = world.need(kit.player!, Transform).position
    const fight = game.service('ai').fight('the-warden', new Vector3(at.x + 9, at.y, at.z), { start: true, intro: false, retry: false })
    await settle(kit, 0.5)
    const [boss] = fight.bosses
    const legs = [boss.part('left-foreleg'), boss.part('left-hindleg')]
    for (const l of legs) game.service('combat').strike(l.entity, hitSpec(blow), { attacker: null, at, direction: new Vector3(1, 0, 0) })
    expect(legs.map((l) => l.broken)).toEqual([true, true])
    // Longer than a fallen enemy lies there. They aren't enemies, so nobody clears them away.
    await settle(kit, 6)
    expect(legs.map((l) => world.exists(l.entity))).toEqual([true, true])
    await settle(kit, 3)
    expect(legs.map((l) => l.broken)).toEqual([false, false])
    expect(legs.map((l) => world.need(l.entity, Combatant).dead)).toEqual([false, false])
  })

  it('leaves nothing behind when the player falls and tries again', async () => {
    kit = await headless(def({ content: story(fight('the-warden')) }))
    const { game } = kit
    const { ai, encounters } = { ai: game.service('ai'), encounters: game.service('story').encounters }
    const bodies = () => [...game.world.query(Combatant)].length
    await settle(kit, 0.5)
    const before = bodies()
    const p = game.world.need(kit.player!, Transform)
    for (let round = 0; round < 2; round++) {
      teleport(p, 90, kit.land.heightAt(90, 40), 40)
      await settle(kit, 1)
      expect(encounters.active).toEqual(['ford-fight'])
      expect(ai.fights).toHaveLength(1)
      expect(bodies()).toBeGreaterThan(before + 4)
      game.service('combat').strike(kit.player!, hitSpec(blow), { attacker: null, at: p.position.clone(), direction: new Vector3(1, 0, 0) })
      await settle(kit, 6)
      game.service('ui').menus.death.actions.choose('retry')
      await settle(kit, 1)
      expect(ai.fights).toHaveLength(0)
      expect(bodies()).toBe(before)
    }
  })
})

describe('autosaves', () => {
  const autos = (k: Kit) => k.game.saves.list().filter((s) => s.slot.startsWith('auto'))
  it('happen every few minutes, or never if the player says so', async () => {
    kit = await headless(def())
    const { settings } = kit.game.service('ui')
    const wait = (seconds: number) => {
      ;(kit!.game.time as { realElapsed: number }).realElapsed += seconds
    }
    settings.set('gameplay.autosave', 0)
    await settle(kit, 1)
    const before = autos(kit)
      .map((s) => s.savedAt)
      .join()
    wait(130)
    await settle(kit, 0.5)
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

  it('takes the weather from where the player is, not from where they set out', async () => {
    // Real coordinates with made-up ground, so nothing has to be downloaded.
    const frame = routeFrame([
      { lat: 60, lon: 11 },
      { lat: 42, lon: 12.5 },
    ])
    const land = { ...noiseSource({ seed: 3 }), frame }
    const date = { year: 1700, month: 1, day: 20, hour: 12 } as const
    const [north, south] = [frame.toWorld(59.9, 11), frame.toWorld(42, 12.4)]
    kit = await headless(def({ world: { land, date, weather: 'climate', start: [north.x, north.z] } }))
    const { game, sky } = kit
    game.advance(1)
    const cold = sky.now.temperature
    teleport(game.world.need(kit.player as number, Transform), south.x, 100, south.z)
    sky.jump()
    game.advance(1)
    expect(cold).toBeLessThan(4)
    expect(sky.now.temperature - cold).toBeGreaterThan(5)

    // The story knows what it's like outside, can decide otherwise, and can hand it back.
    const { clock } = game.service('story')
    expect(clock.weather).toBe(sky.now.kind)
    clock.setWeather('blizzard')
    game.advance(12)
    expect([sky.now.kind, clock.weather]).toEqual(['blizzard', 'blizzard'])
    game.saves.save('one')
    clock.setWeather('climate')
    game.advance(12)
    expect(sky.now.kind).not.toBe('blizzard')
    game.saves.load('one')
    game.events.emit('game:load', { slot: 'one' })
    game.advance(1)
    expect([sky.now.kind, clock.weather]).toEqual(['blizzard', 'blizzard'])
  })

  it('keeps the snow on the ground when the sky clears', async () => {
    kit = await headless(def({ world: { land: noiseSource({ seed: 3 }), weather: 'snow', snow: 0.3 } }))
    const { game, sky } = kit
    game.advance(1)
    expect(sky.now.snowDepth).toBe(0.3)
    game.service('story').clock.setWeather('clear')
    game.advance(12)
    expect(sky.now).toMatchObject({ kind: 'clear', snowfall: 0, snowDepth: 0.3 })
    expect(sky.now.temperature).toBeLessThan(0)

    // Spring comes when the game says so, and a save remembers that it did.
    sky.snow = 0
    game.advance(1)
    expect(sky.now).toMatchObject({ kind: 'clear', snowDepth: 0, temperature: weathers.clear.temperature })
    game.saves.save('spring')
    game.saves.reset()
    expect(sky.snow).toBe(0.3)
    game.saves.load('spring')
    expect(sky.snow).toBe(0)
  })
})
