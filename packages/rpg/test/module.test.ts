import { Combatant, type CombatantData, combatModule, Fighter, type HitEvent, type HitSpec, hitSpec } from '@gf/combat'
import { at, type Entity, Game, type GameEvents, MemoryStorage, Player, Transform, teleport } from '@gf/core'
import { Caster, defineSpell, magicModule, type SpellDef } from '@gf/magic'
import { Motor, movementModule } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { coreStats, defineFoe, defineItem, defineStats, type RpgModuleOptions, rpgModule } from '@gf/rpg'
import { village } from '@gf/rpg/samples/village/index'
import { Actor, type Content, collectContent, storyModule } from '@gf/story'
import { Vector3 } from 'three'
import { describe, expect, test } from 'vitest'

const stats = defineStats({ ...coreStats, critChance: { ...coreStats.critChance, base: 0 } })
const wolf = defineFoe({ id: 'wolf', name: 'Wolf', level: 1, hp: 100, damage: 10, every: 2, xp: 20 })
const blade = defineItem({
  id: 'blade',
  name: 'Blade',
  kind: 'weapon',
  slot: 'main',
  moveset: 'longsword',
  gives: [stats.add('attack', 10)],
})
const mail = defineItem({
  id: 'mail',
  name: 'Mail',
  kind: 'armor',
  slot: 'body',
  durability: 20,
  gives: [stats.add('defense', 50), stats.add('maxHp', 100)],
})
const boots = defineItem({
  id: 'boots',
  name: 'Quick boots',
  kind: 'armor',
  slot: 'feet',
  gives: [stats.percent('moveSpeed', 20), stats.percent('attackSpeed', 10)],
})
const robe = defineItem({
  id: 'robe',
  name: 'Robe',
  kind: 'armor',
  slot: 'body',
  gives: [
    stats.add('spellPower', 10),
    stats.add('maxMana', 50),
    stats.add('manaRegen', 4),
    stats.percent('cooldown', -50),
    { unlock: 'spell', id: 'spark' },
    { upgrade: 'spell', id: 'spark', with: 'fierce' },
  ],
})
const kit = { stats, wolf, blade, mail, boots, robe }

/** A real game with an empty floor, the player at the origin, and foes in front of them. */
async function play(content: object = kit, o: RpgModuleOptions = {}, extra: { storage?: MemoryStorage; magic?: SpellDef[] } = {}) {
  const game = new Game({ id: 'rpg-test', storage: extra.storage ?? new MemoryStorage() })
  await game.use(physicsModule(), movementModule(), combatModule({ control: false, feel: false }))
  if (extra.magic) await game.use(magicModule({ bare: true, spells: extra.magic }))
  await game.use(
    storyModule({ content: 'find' in content ? (content as Content) : collectContent({ ...content }), begin: false }),
    rpgModule(o),
  )
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [60, 1, 60] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'stone' })
  const { world } = game
  const combat = game.service('combat')
  const rpg = game.service('rpg')
  const story = game.service('story')
  const you = world.spawn(at(0, 0, 0), Motor({ yaw: 0 }), Combatant({ team: 'heroes' }), Fighter({ weapons: ['unarmed'] }), Player())
  /** Someone facing the player from this far ahead. */
  const foe = (id = 'wolf', distance = 2, c: Partial<CombatantData> = {}) =>
    world.spawn(
      at(0, 0, -distance, Math.PI),
      Motor({ yaw: Math.PI }),
      Combatant({ team: 'foes', ...c }),
      Fighter({ weapons: ['unarmed'] }),
      Actor({ id }),
    )
  world.flush()
  const hits: HitEvent[] = []
  game.events.on('combat:hit', (h) => hits.push(h))
  const strike = (from: Entity | null, to: Entity, spec: Partial<HitSpec> = {}) => {
    const p = world.need(to, Transform).position
    const direction = from === null ? new Vector3(0, 0, -1) : p.clone().sub(world.need(from, Transform).position).normalize()
    return combat.strike(to, hitSpec({ poise: 0, knockback: 0, ...spec }), { attacker: from, at: p.clone().setY(1), direction })
  }
  const heard = <K extends keyof GameEvents>(name: K) => {
    const list: GameEvents[K][] = []
    game.events.on(name, (e) => list.push(e))
    return list
  }
  game.advance(0.2)
  return { game, world, combat, rpg, story, hero: rpg.hero, you, foe, hits, strike, heard, body: (e: Entity) => world.need(e, Combatant) }
}

describe('blows', () => {
  test('use the numbers of both sides', async () => {
    const { hero, rpg, you, foe, strike, body } = await play()
    const w = foe()
    expect(strike(you, w)?.damage).toBeCloseTo(10)
    hero.give('blade')
    hero.wearBest()
    expect(strike(you, w)?.damage).toBeCloseTo(20)
    // What the wolf is made of still counts, after everything else.
    body(w).affinity = { fire: 1.5 }
    hero.sheet.apply('test', [stats.add('fireBonus', 0.5)])
    expect(strike(you, w, { element: 'fire' })?.damage).toBeCloseTo(20 * 1.5 * 1.5)
    rpg.sheetOf(w).apply('test', [stats.add('defense', 50)])
    expect(strike(you, w)?.damage).toBeCloseTo(10)
    // Traps belong to nobody.
    expect(strike(null, w)?.damage).toBeCloseTo(5)
  })

  test('count whoever swung only once when one part of a boss passes a blow on to the rest', async () => {
    const { hero, rpg, you, foe, strike } = await play()
    const w = foe('wolf', 2, { hp: 9000, maxHp: 9000 })
    hero.give('blade')
    hero.wearBest()
    hero.sheet.apply('test', [stats.set('critChance', 1), stats.set('critDamage', 3), stats.set('lifesteal', 0.5)])
    rpg.difficulty.set('story')
    hero.body.hurt(50, 'physical', '', 0, null)
    const before = hero.body.hp
    // The arm has worked out what the blow is worth. The body only weighs it against its own defenses.
    expect(strike(you, w, { damage: 40, tags: ['melee', 'through'] })?.damage).toBeCloseTo(40)
    expect(hero.body.hp).toBeCloseTo(before)
    rpg.sheetOf(w).apply('test', [stats.add('defense', 50)])
    expect(strike(you, w, { damage: 40, tags: ['melee', 'through'] })?.damage).toBeCloseTo(20)
  })

  test('crit with the hero’s own critical damage, by luck or from behind', async () => {
    const { hero, you, foe, strike, world } = await play()
    const w = foe('wolf', 2, { hp: 9000, maxHp: 9000 })
    hero.sheet.apply('test', [stats.set('critDamage', 3), stats.set('critChance', 0.75)])
    const all = Array.from({ length: 60 }, () => strike(you, w) as HitEvent)
    const lucky = all.filter((h) => h.critical)
    expect(lucky.length).toBeGreaterThan(30)
    expect(lucky.length).toBeLessThan(58)
    for (const h of all) expect(h.damage).toBeCloseTo(h.critical ? 30 : 10)
    hero.sheet.apply('test', [stats.set('critDamage', 3), stats.set('critChance', 0)])
    expect(strike(you, w)?.damage).toBeCloseTo(10)
    world.need(w, Motor).yaw = 0
    expect(strike(you, w)).toMatchObject({ critical: true })
    expect(strike(you, w)?.damage).toBeCloseTo(30)
  })

  test('answer to difficulty and enemy level', async () => {
    const { rpg, hero, you, foe, strike, body, story } = await play()
    const w = foe('wolf', 2)
    rpg.setLevel(w, 5)
    expect(body(w).maxHp).toBeCloseTo(164)
    expect(strike(w, you)?.damage).toBeCloseTo(13.6)
    // Changing its mind starts again from the wolf's own numbers.
    rpg.setLevel(w, 3)
    expect([body(w).maxHp, body(w).hp]).toEqual([expect.closeTo(132), expect.closeTo(132)])
    rpg.difficulty.set('hard')
    expect(strike(w, you)?.damage).toBeCloseTo(10 * 1.18 * 1.4)
    expect(strike(you, w)?.damage).toBeCloseTo(9)
    const deaths: string[] = []
    story.onSignal((s) => {
      if (s.type === 'defeat') deaths.push(s.what)
    })
    expect(strike(you, w, { damage: 500 })?.result).toBe('killed')
    // Worth more at a higher level.
    expect([deaths, hero.levels.total]).toEqual([['wolf'], expect.closeTo(20 * 1.3)])
  })

  test('give life back, and wear gear down', async () => {
    const { hero, you, foe, strike, body } = await play()
    const w = foe('wolf', 2, { hp: 900, maxHp: 900 })
    hero.give('mail')
    hero.wearBest()
    expect(body(you).maxHp).toBe(200)
    hero.sheet.apply('test', [stats.add('lifesteal', 0.1)])
    strike(w, you, { damage: 100 })
    expect(body(you).hp).toBeCloseTo(150)
    strike(you, w, { damage: 100 })
    expect(body(you).hp).toBeCloseTo(160)
    expect(hero.equipment.get('body')?.make?.wear).toBe(19)
  })
})

describe('a guard and a shield', () => {
  test('each do their own work', async () => {
    const { game, rpg, combat, you, foe, strike, body } = await play()
    const w = foe()
    combat.addStatus(you, 'shield', 100, null)
    expect(rpg.statusesOf(you).shield).toBe(25)
    combat.guard(you, true)
    game.advance(0.5)
    const blocked = strike(w, you, { damage: 40, parryable: false })
    expect(blocked?.result).toBe('blocked')
    // The shield is saved for what gets past the guard.
    expect(rpg.statusesOf(you).shield).toBe(25)
    combat.guard(you, false)
    const { hp } = body(you)
    expect(strike(w, you, { damage: 15 })?.damage).toBe(0)
    expect(body(you).hp).toBe(hp)
    expect(strike(w, you, { damage: 15 })?.damage).toBeCloseTo(5)
    expect(rpg.statusesOf(you).has('shield')).toBe(false)
  })

  test('parrying is easier on an easier setting', async () => {
    const { world, combat, rpg, you, foe, strike, game } = await play()
    const { Reaction } = await import('@gf/combat')
    const w = foe()
    combat.guard(you, true)
    const normal = world.need(you, Reaction).parryWindow
    combat.guard(you, false)
    game.advance(1)
    rpg.difficulty.set('story')
    combat.guard(you, true)
    expect(world.need(you, Reaction).parryWindow).toBeCloseTo(normal * 1.6)
    game.advance(normal + 0.02)
    expect(strike(w, you)?.result).toBe('parried')
  })
})

describe('statuses', () => {
  test('burn through combat, credited to whoever lit the fire', async () => {
    const { game, rpg, hero, you, foe, strike, hits, heard, body } = await play()
    const w = foe('wolf', 2, { hp: 200, maxHp: 200 })
    const changes = heard('combat:status')
    hero.sheet.apply('test', [stats.add('spellPower', 10)])
    strike(you, w, { damage: 1, element: 'fire', status: [{ name: 'burn', amount: 100 }] })
    expect(changes).toEqual([{ entity: w, status: 'burn', active: true }])
    expect(
      rpg
        .statusesOf(w)
        .view()
        .map((v) => [v.name, v.left]),
    ).toEqual([['Burning', 6]])
    hits.length = 0
    game.advance(6.2)
    // Twelve beats of 2 and 0.3% of full health, doubled by the hero's magic.
    expect(hits).toHaveLength(12)
    expect(hits.every((h) => h.attacker === you && h.spec.tags.includes('status') && h.spec.element === 'fire' && !h.critical)).toBe(true)
    expect(hits.reduce((sum, h) => sum + h.damage, 0)).toBeCloseTo(12 * 2.6 * 2)
    expect(body(w).hp).toBeCloseTo(200 - 1 - 62.4)
    expect(changes.at(-1)).toEqual({ entity: w, status: 'burn', active: false })
    expect(body(w).status.size).toBe(0)
  })

  test('can kill, and the kill counts', async () => {
    const { game, hero, you, foe, combat, body, heard } = await play()
    const w = foe('wolf', 2, { hp: 5 })
    const deaths = heard('combat:death')
    combat.addStatus(w, 'burn', 100, you)
    game.advance(4)
    expect(body(w).dead).toBe(true)
    expect(deaths).toHaveLength(1)
    expect(deaths[0].killer).toBe(you)
    expect(hero.levels.total).toBeCloseTo(20)
  })

  test('meet each other: lightning on the soaked leaps to those nearby', async () => {
    const { game, you, foe, combat, heard, body, hits, world } = await play()
    const near = foe('wolf', 2, { hp: 200, maxHp: 200 })
    const next = foe('wolf', 5, { hp: 200, maxHp: 200 })
    const far = foe('wolf', 12, { hp: 200, maxHp: 200 })
    game.advance(0.1)
    const reactions = heard('rpg:reaction')
    combat.addStatus(near, 'wet', 100, you)
    // Water conducts, so half as much will do.
    combat.addStatus(near, 'shock', 50, you)
    expect(reactions).toMatchObject([{ reaction: 'surge', name: 'Surge', entity: near, element: 'lightning' }])
    expect(hits.map((h) => h.target)).toEqual([near, next])
    expect(body(far).hp).toBe(200)
    // Used up the water, left the shock, and knocked it off balance.
    expect([...body(near).status.keys()]).toEqual(['shock'])
    expect(body(near).staggered).toBeGreaterThan(0)
    expect(body(you).hp).toBe(100)
    expect(world.need(near, Motor).speedScale).toBe(1)
  })

  test('slow legs and arms, hold the frozen, and wear off cleanly', async () => {
    const { game, world, you, foe, combat, strike, body } = await play()
    const w = foe('wolf', 2, { hp: 400, maxHp: 400 })
    combat.addStatus(w, 'slow', 100, you)
    expect(world.need(w, Motor).speedScale).toBeCloseTo(0.65)
    expect(world.need(w, Fighter).tempo).toBeCloseTo(0.8)
    // Something else may change these meanwhile.
    world.need(w, Motor).speedScale *= 0.5
    game.advance(4.2)
    expect(world.need(w, Motor).speedScale).toBeCloseTo(0.5)
    expect(world.need(w, Fighter).tempo).toBeCloseTo(1)

    combat.addStatus(w, 'freeze', 100, you)
    expect(body(w).staggered).toBeCloseTo(2.4)
    expect(combat.canAct(w)).toBe(false)
    strike(you, w, { damage: 40 })
    expect(body(w).status.has('freeze'), 'ice breaks under a hard blow').toBe(false)
  })

  test('work on the player too, and heal less while cursed', async () => {
    const { game, rpg, you, foe, combat, body, heard } = await play()
    const w = foe()
    combat.addStatus(you, 'poison', 100, w)
    game.advance(3.1)
    expect(body(you).hp).toBeCloseTo(100 - 3 * 2.2)
    const heals = heard('combat:heal')
    combat.addStatus(you, 'curse', 100, w)
    combat.heal(you, 10, null)
    // Poison takes 15% off healing, and a curse half.
    expect(heals[0].amount).toBeCloseTo(10 * 0.35)
    rpg.hero.statuses.cure()
    expect(body(you).status.size).toBe(0)
  })
})

describe('gear', () => {
  test('changes health, pace, and the way of fighting, and gives it all back', async () => {
    const { game, world, hero, combat, you, body } = await play()
    const f = world.need(you, Fighter)
    body(you).hp = 50
    for (const id of ['blade', 'mail', 'boots']) hero.give(id)
    hero.wearBest(['attack', 'defense', 'moveSpeed'])
    expect(combat.movesOf(you).id).toBe('longsword')
    // Half of full health before, half of it after.
    expect([body(you).hp, body(you).maxHp]).toEqual([100, 200])
    expect([world.need(you, Motor).speedScale, f.tempo]).toEqual([expect.closeTo(1.2), expect.closeTo(1.1)])
    for (const { slot } of hero.equipment.all()) hero.equipment.unequip(slot)
    expect(combat.movesOf(you).id).toBe('unarmed')
    expect([body(you).hp, body(you).maxHp]).toEqual([50, 100])
    expect([world.need(you, Motor).speedScale, f.tempo]).toEqual([expect.closeTo(1), expect.closeTo(1)])
    game.advance(1)
  })

  test('fits parts that a body gets later', async () => {
    const { game, world, hero } = await play()
    hero.give('boots')
    hero.wearBest(['moveSpeed'])
    const old = world.first(Player) as Entity
    world.destroy(old)
    game.advance(0.1)
    // Between bodies, the hero is still themselves.
    expect(hero.sheet.get('moveSpeed')).toBeCloseTo(1.2)
    const next = world.spawn(at(0, 0, 0), Player())
    game.advance(0.1)
    world.add(next, Combatant({ team: 'heroes' }))
    world.add(next, Motor())
    game.advance(0.5)
    expect(world.need(next, Motor).speedScale).toBeCloseTo(1.2)
  })

  test('swings land with the numbers on the sheet', async () => {
    const { game, hero, combat, you, foe, hits } = await play()
    hero.give('blade')
    hero.wearBest()
    const w = foe('wolf', 1.7, { hp: 900, maxHp: 900 })
    game.advance(0.2)
    const move = combat.movesOf(you).starts.ground?.light as string
    const { hit, volumes } = combat.movesOf(you).moves[move]
    const says = volumes[0].hit?.damage ?? hit.damage
    expect(combat.attack(you, move)).toBe(true)
    game.advance(1)
    expect(hits.map((h) => h.target)).toEqual([w])
    expect(hits[0].damage).toBeCloseTo(says * 2)
  })
})

const spell: Omit<SpellDef, 'id' | 'cost'> = {
  name: 'Spark',
  element: 'fire',
  school: 'ember',
  tier: 1,
  about: 'For tests.',
  aim: { at: 'direction', reach: 40 },
  timing: { gather: 0.1, recover: 0.1 },
  style: { kind: 'instant' },
  deliver: [{ kind: 'bolt', speed: 30, land: { hit: { damage: 20, knockback: 0 } } }],
}
const spark = defineSpell({ ...spell, id: 'spark', cost: { mana: 20, cooldown: 4 } })
const pact = defineSpell({ ...spell, id: 'pact', cost: { health: 30 } })
const ahead = { direction: new Vector3(0, 0, -1) }

describe('magic', () => {
  test('grows with the sheet, once, and is taught by gear', async () => {
    const { game, world, hero, you, foe, hits } = await play(kit, {}, { magic: [spark, pact] })
    const magic = game.service('magic')
    const caster = Caster({ spells: ['pact'], mana: 40 })
    world.add(you, caster)
    game.advance(0.5)
    const c = world.need(you, Caster)
    expect(c).toMatchObject({ spells: ['pact'], maxMana: 100, regen: 8, power: 1 })
    hero.give('robe')
    hero.wearBest(['spellPower'])
    // Room for more mana comes filled.
    expect(c).toMatchObject({ spells: ['pact', 'spark'], maxMana: 150, regen: 12, power: 2 })
    expect(c.upgrades.get('spark')).toEqual(['fierce'])
    expect(c.mana).toBeGreaterThan(90)

    const w = foe('wolf', 6, { hp: 500, maxHp: 500 })
    game.advance(0.1)
    expect(magic.cast(you, 'spark', ahead)).toBe(true)
    game.advance(0.8)
    // 20 from the spell, doubled by spell power, and 45% more from the upgrade.
    expect(hits.filter((h) => h.target === w && h.spec.tags.includes('spell'))[0].damage).toBeCloseTo(20 * 2 * 1.45)
    // Four seconds, a fifth longer from the upgrade, and half of that from the robe.
    expect(magic.why(you, 'spark')).toBe('cooldown')
    game.advance(1)
    expect(magic.why(you, 'spark')).toBe('cooldown')
    game.advance(0.8)
    expect(magic.why(you, 'spark')).toBeNull()

    hero.equipment.unequip('body')
    expect(c).toMatchObject({ spells: ['pact'], maxMana: 100, regen: 8, power: 1 })
    expect(c.upgrades.size).toBe(0)
  })

  test('that costs health costs exactly that', async () => {
    const { game, world, rpg, hero, you, body } = await play(kit, { difficulty: 'brutal' }, { magic: [spark, pact] })
    world.add(you, Caster({ spells: ['pact'] }))
    hero.give('mail')
    hero.wearBest()
    hero.sheet.apply('test', [stats.add('lifesteal', 0.5), stats.set('critChance', 0.75)])
    rpg.statusesOf(you).apply('shield')
    game.service('magic').cast(you, 'pact', ahead)
    game.advance(0.5)
    expect(body(you).hp).toBeCloseTo(170)
    expect(hero.equipment.get('body')?.make?.wear).toBe(20)
    expect(rpg.statusesOf(you).shield).toBe(50)
  })
})

describe('the party', () => {
  test('companions fight with their own numbers and share what is learned', async () => {
    const { game, world, rpg, hero, foe, strike, body } = await play(village)
    const isla = world.spawn(at(3, 0, 0), Motor(), Combatant({ team: 'heroes' }), Actor({ id: 'isla' }))
    const tobin = world.spawn(at(-3, 0, 0), Motor(), Combatant({ team: 'heroes', hp: 40, maxHp: 80 }), Actor({ id: 'tobin' }))
    const boar = foe('bristleback', 2, { hp: 85, maxHp: 85 })
    game.advance(0.1)
    expect([rpg.characterOf(isla), rpg.entityOf('isla')]).toEqual([null, null])
    const companion = rpg.join('isla', { level: 3 })
    expect([rpg.characterOf(isla), rpg.entityOf('isla')]).toEqual([companion, isla])
    expect(body(isla).maxHp).toBe(118)
    companion.sheet.apply('test', [{ stat: 'critChance', set: 0 }])
    expect(strike(isla, boar)?.damage).toBeCloseTo(12)
    // Everyone else is as strong as they were made.
    expect(body(tobin)).toMatchObject({ hp: 40, maxHp: 80 })
    strike(isla, boar, { damage: 500 })
    expect([hero.levels.total, companion.levels.xp]).toEqual([18, 18])

    rpg.leave('isla')
    expect(rpg.characterOf(isla)).toBeNull()
    // Someone who joins before arriving is ready when they do.
    const late = rpg.join('corin')
    const corin = world.spawn(at(5, 0, 0), Combatant({ team: 'heroes' }), Actor({ id: 'corin' }))
    game.advance(0.1)
    expect(rpg.characterOf(corin)).toBe(late)
  })

  test('enemies arrive at the level the story asks for, and the fight counts', async () => {
    const { game, world, story, hero, strike, you, body } = await play(village)
    const boars: Entity[] = []
    // Whoever creates enemies answers like this.
    game.events.on('story:spawn', (r) => {
      for (let i = 0; i < r.count; i++) {
        boars.push(
          world.spawn(
            at(r.x + i * 2, 0, r.z),
            Combatant({ team: 'foes', hp: 85, maxHp: 85 }),
            Actor({ id: r.enemy, encounter: r.encounter, level: r.level }),
          ),
        )
      }
    })
    hero.levels.jumpTo(4)
    teleport(world.need(you, Transform), 30, 0, -420)
    game.advance(0.1)
    expect(story.encounters.active).toEqual(['road-boars'])
    expect(boars.map((e) => body(e).maxHp)).toEqual([expect.closeTo(85 * 1.48), expect.closeTo(85 * 1.48)])
    expect(strike(boars[0], you, { damage: 10, element: 'light' })?.damage).toBeCloseTo((10 * 1.27 * 80) / (80 + hero.sheet.get('defense')))
    const xp = hero.levels.total
    for (let i = 0; i < 4; i++) {
      strike(you, boars[i], { damage: 900 })
      game.advance(0.1)
    }
    expect(boars).toHaveLength(4)
    expect(story.encounters.won.has('road-boars')).toBe(true)
    // Each is worth 45% more than a bristleback of the first level.
    expect(hero.levels.total - xp).toBeCloseTo(4 * 18 * 1.45)
  })
})

describe('falling and saving', () => {
  test('getting up again at the last checkpoint', async () => {
    const { game, world, story, rpg, hero, combat, you, foe, strike, body } = await play(village, { adaptive: true })
    const w = foe('bristleback')
    story.checkpoints.set('heron-inn')
    hero.sheet.apply('test', [stats.set('critChance', 0)])
    combat.addStatus(you, 'poison', 100, w)
    expect(strike(w, you, { damage: 900 })?.result).toBe('killed')
    game.advance(2)
    expect([body(you).dead, combat.canAct(you)]).toEqual([true, false])
    // Nothing brings back the dead by accident.
    hero.body.heal(50)
    hero.gainXp(5000)
    expect(body(you).hp).toBe(0)
    story.checkpoints.respawn()
    game.advance(0.1)
    const p = world.need(you, Transform).position
    expect([p.x, p.z]).toEqual([expect.closeTo(22, 0), expect.closeTo(-8, 0)])
    expect(body(you)).toMatchObject({ dead: false, hp: hero.sheet.get('maxHp') })
    expect([body(you).status.size, combat.canAct(you), rpg.difficulty.save().warned]).toEqual([0, true, true])
    expect(strike(w, you)?.result).toBe('hit')
  })

  test('a save brings back body, gear, and afflictions', async () => {
    const storage = new MemoryStorage()
    const a = await play(village, { difficulty: 'hard' }, { storage })
    a.hero.gainXp(400)
    for (const id of ['ash-staff', 'reed-coat', 'wading-boots']) a.hero.give(id)
    a.hero.wearBest(['attack', 'defense'])
    a.combat.addStatus(a.you, 'poison', 100, null)
    a.game.advance(2.5)
    a.strike(null, a.you, { damage: 30 })
    const of = (g: typeof a) => {
      const c = g.body(g.world.first(Player) as Entity)
      return {
        hp: c.hp,
        maxHp: c.maxHp,
        poison: c.status.get('poison')?.active,
        moves: g.combat.movesOf(g.world.first(Player) as Entity).id,
        speed: g.world.need(g.world.first(Player) as Entity, Motor).speedScale,
        dials: g.rpg.difficulty.now,
      }
    }
    const before = of(a)
    expect(before).toMatchObject({ moves: 'staff', poison: expect.closeTo(9.5) })
    expect(before.hp).toBeLessThan(before.maxHp - 20)
    a.game.saves.save('slot')

    // Into a game that has just begun.
    const b = await play(village, {}, { storage })
    b.game.saves.load('slot')
    expect(of(b)).toEqual(before)
    // And into one where the player's body comes later.
    const c = await play(village, {}, { storage })
    c.world.destroy(c.you)
    c.game.advance(0.05)
    c.game.saves.load('slot')
    c.world.spawn(at(0, 0, 0), Motor(), Combatant({ team: 'heroes' }), Fighter({ weapons: ['unarmed'] }), Player())
    c.world.flush()
    expect(of(c)).toEqual(before)
    // Starting over leaves nothing behind.
    b.game.saves.reset()
    b.game.advance(0.1)
    expect(of(b)).toMatchObject({ hp: 100, maxHp: 100, poison: undefined, moves: 'unarmed', speed: expect.closeTo(1) })
  })
})

test('installing combat after progression is an error that says what to do', async () => {
  const game = new Game({ id: 'late', storage: new MemoryStorage() })
  await game.use(
    physicsModule(),
    movementModule(),
    storyModule({ content: collectContent({}) }),
    rpgModule(),
    combatModule({ control: false, feel: false }),
  )
  expect(() => game.advance(0.05)).toThrow('Install combatModule() before rpgModule()')
})
