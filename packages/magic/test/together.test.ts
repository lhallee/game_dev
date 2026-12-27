import { type Combat, Combatant, combatModule, defineProjectile, Fighter } from '@gf/combat'
import { at, type Entity, Game, MemoryStorage, Transform } from '@gf/core'
import { Motor, movementModule } from '@gf/movement'
import { Body, Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Caster, defineSpell, magicModule, type SpellDef } from '../src/index.ts'

/** Real physics, movement, and combat on a stone floor, with nothing drawn. */
async function arena(spells: SpellDef[]) {
  const game = new Game({ id: 'magic-together', storage: new MemoryStorage() })
  await game.use(
    physicsModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
    magicModule({ bare: true, spells, climate: { windX: 0, windZ: 0, dryness: 0.4 } }),
  )
  const physics = game.service('physics')
  physics.addStatic({ kind: 'box', half: [60, 1, 60] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'stone' })
  const magic = game.service('magic')
  const spawn = (x: number, z: number, team: string, yaw = 0): Entity =>
    game.world.spawn(
      at(x, 0, z, yaw),
      Motor({ yaw }),
      Combatant({ team, hp: 300, maxHp: 300 }),
      Fighter({ weapons: ['longsword'] }),
      Caster({ spells: [...magic.book.keys()], mana: 1000, maxMana: 1000 }),
    )
  const hero = spawn(0, 0, 'hero')
  const pos = (e: Entity) => game.world.need(e, Transform).position as Vector3
  const c = (e: Entity) => game.world.need(e, Combatant)
  game.advance(0.3)
  return { game, magic, physics, hero, spawn, pos, c, combat: game.service('combat') as Combat }
}

const ahead = { direction: new Vector3(0, 0, -1) }
const base = {
  name: 'Test',
  element: 'wind',
  school: 'gale',
  tier: 1,
  about: 'For tests.',
  cost: {},
  timing: { gather: 0.1, recover: 0.1 },
  style: { kind: 'instant' },
} satisfies Partial<SpellDef>
const shove = defineSpell({
  ...base,
  id: 'shove',
  aim: { at: 'direction', reach: 30 },
  deliver: [{ kind: 'bolt', speed: 30, land: { hit: { damage: 20, knockback: 12, launch: 6, poise: 30 } } }],
})
const lift = defineSpell({
  ...base,
  id: 'lift',
  aim: { at: 'ground', reach: 30, radius: 5 },
  deliver: [{ kind: 'field', radius: 5, height: 9, seconds: 2, force: { lift: 20, drag: 1.2 } }],
})
const pull = defineSpell({
  ...base,
  id: 'pull',
  aim: { at: 'ground', reach: 30, radius: 9 },
  deliver: [{ kind: 'field', radius: 9, height: 9, seconds: 2, force: { pull: 40, lift: 15, swirl: 8, drag: 1 } }],
})
const slow = defineSpell({
  ...base,
  id: 'slow',
  aim: { at: 'ground', reach: 30, radius: 6 },
  deliver: [{ kind: 'field', radius: 6, seconds: 3, slow: 0.2 }],
})
const shield = defineSpell({
  ...base,
  id: 'shield',
  aim: { at: 'self' },
  timing: { gather: 0, recover: 0.05 },
  deliver: [{ kind: 'ward', radius: 1.6, seconds: 3, perfect: 0.25, strength: 60 }],
})
const hold = defineSpell({
  ...base,
  id: 'hold',
  aim: { at: 'target', reach: 30 },
  deliver: [{ kind: 'bind', seconds: 1.5, payload: { hit: { damage: 5, knockback: 0 } } }],
})
const edge = defineSpell({
  ...base,
  id: 'edge',
  element: 'fire',
  school: 'ember',
  aim: { at: 'self' },
  deliver: [{ kind: 'imbue', hits: 2, seconds: 10, payload: { radius: 1, hit: { damage: 9 } } }],
})
const step = defineSpell({
  ...base,
  id: 'step',
  aim: { at: 'direction', reach: 9 },
  timing: { gather: 0, recover: 0 },
  deliver: [{ kind: 'blink', distance: 8 }],
})
const long = defineSpell({
  ...base,
  id: 'long',
  style: { kind: 'ritual', stages: [1, 1] },
  aim: { at: 'self' },
  deliver: [{ kind: 'burst', payload: { radius: 4, hit: { damage: 50 } } }],
})
const all = [shove, lift, pull, slow, shield, hold, edge, step, long]

describe('with real physics, movement, and combat', () => {
  it('throws people', async () => {
    const w = await arena(all)
    const foe = w.spawn(0, -6, 'foe')
    w.game.advance(0.2)
    w.magic.cast(w.hero, 'shove', ahead)
    let high = 0
    for (let i = 0; i < 60; i++) {
      w.game.advance(1 / 60)
      high = Math.max(high, w.pos(foe).y)
    }
    expect(high).toBeGreaterThan(0.5)
    expect(w.pos(foe).z).toBeLessThan(-8)
  })

  it('lifts people and crates, then lets them fall', async () => {
    const w = await arena(all)
    const foe = w.spawn(1, -10, 'foe')
    const crate = w.game.world.spawn(at(-1.5, 0.4, -10), Body({ type: 'dynamic', shape: { kind: 'box', half: [0.3, 0.3, 0.3] } }))
    w.game.advance(0.2)
    w.magic.cast(w.hero, 'lift', { point: new Vector3(0, 0, -10) })
    w.game.advance(1.4)
    expect(w.pos(foe).y).toBeGreaterThan(1.5)
    expect(w.pos(crate).y).toBeGreaterThan(1.5)
    expect(w.pos(w.hero).y).toBeLessThan(0.1)
    w.game.advance(4)
    expect(w.pos(foe).y).toBeLessThan(0.1)
    expect(w.pos(crate).y).toBeLessThan(0.8)
    expect(w.magic.constructs).toHaveLength(0)
  })

  it('pulls people together', async () => {
    const w = await arena(all)
    const foes = [w.spawn(-6, -14, 'foe'), w.spawn(6, -14, 'foe'), w.spawn(0, -20, 'foe')]
    w.game.advance(0.2)
    w.magic.cast(w.hero, 'pull', { point: new Vector3(0, 0, -14) })
    w.game.advance(1.9)
    for (const f of foes) expect(Math.hypot(w.pos(f).x, w.pos(f).z + 14)).toBeLessThan(5)
  })

  it('slows runners, falling crates, and enemy spells alike, but not friends', async () => {
    const w = await arena(all)
    const foe = w.spawn(-3, -10, 'foe')
    const friend = w.spawn(-3, -12, 'hero')
    w.magic.cast(w.hero, 'slow', { point: new Vector3(0, 0, -10) })
    w.game.advance(0.4)
    const a = w.pos(foe).x
    const b = w.pos(friend).x
    const crate = w.game.world.spawn(at(2, 5, -10), Body({ type: 'dynamic', shape: { kind: 'box', half: [0.3, 0.3, 0.3] } }))
    for (let i = 0; i < 48; i++) {
      for (const e of [foe, friend]) w.game.world.need(e, Motor).intent.move.set(1, 0, 0)
      w.game.advance(1 / 60)
    }
    const ran = w.pos(friend).x - b
    expect(ran).toBeGreaterThan(2)
    expect(w.pos(foe).x - a).toBeLessThan(ran * 0.35)
    // In 0.8 s a stone falls 4.3 m. A fifth of the time falls a small part of that.
    expect(w.pos(crate).y).toBeGreaterThan(4)
  })

  it('wards stop swords and arrows, and punish them when raised in time', async () => {
    defineProjectile({ id: 'test-arrow', speed: 30, gravity: 0, hit: { damage: 20 } })
    const w = await arena(all)
    const foe = w.spawn(0, -1.9, 'foe', Math.PI)
    w.magic.cast(w.hero, 'shield')
    w.game.advance(0.5)
    w.combat.attack(foe, Object.keys(w.combat.movesOf(foe).moves)[0], w.hero)
    w.game.advance(1.2)
    expect(w.c(w.hero).hp).toBe(300)

    const archer = w.spawn(0, -14, 'foe', Math.PI)
    w.game.world.destroy(foe)
    w.game.advance(2.5)
    w.combat.fire(archer, 'test-arrow', { from: new Vector3(0, 1.2, -13), direction: new Vector3(0, 0, 1) })
    w.game.advance(0.28)
    w.magic.cast(w.hero, 'shield')
    w.game.advance(1.2)
    expect(w.c(w.hero).hp).toBe(300)
    expect(w.c(archer).hp).toBeLessThan(300)
  })

  it('holds people in place, and lets them go', async () => {
    const w = await arena(all)
    const foe = w.spawn(0, -8, 'foe')
    w.game.advance(0.1)
    w.magic.cast(w.hero, 'hold', { target: foe })
    w.game.advance(0.3)
    const from = w.pos(foe).x
    const run = (s: number) => {
      for (let i = 0; i < s * 60; i++) {
        w.game.world.need(foe, Motor).intent.move.set(1, 0, 0)
        w.game.advance(1 / 60)
      }
    }
    run(0.9)
    expect(Math.abs(w.pos(foe).x - from)).toBeLessThan(0.3)
    run(1.5)
    expect(w.pos(foe).x - from).toBeGreaterThan(2)
  })

  it('puts a spell into a blade for as many hits as it promises', async () => {
    const w = await arena(all)
    w.spawn(0, -1.6, 'foe', Math.PI)
    w.magic.cast(w.hero, 'edge')
    w.game.advance(0.4)
    expect(w.magic.imbued.has(w.hero)).toBe(true)
    let extra = 0
    w.game.events.on('combat:hit', (h) => (extra += h.spec.tags.includes('edge') ? 1 : 0))
    const move = Object.keys(w.combat.movesOf(w.hero).moves)[0]
    for (let i = 0; i < 4; i++) {
      w.combat.attack(w.hero, move)
      w.game.advance(1.4)
    }
    expect(extra).toBe(2)
    expect(w.magic.imbued.has(w.hero)).toBe(false)
  })

  it('blinks up to a wall and not through it', async () => {
    const w = await arena(all)
    w.magic.cast(w.hero, 'step', ahead)
    w.game.advance(0.05)
    expect(w.pos(w.hero).z).toBeLessThan(-7.5)
    w.physics.addStatic({ kind: 'box', half: [5, 4, 0.2] }, new Vector3(0, 2, -14), null, { layer: Layer.static, surface: 'stone' })
    w.game.advance(1)
    w.magic.cast(w.hero, 'step', ahead)
    w.game.advance(0.05)
    expect(w.pos(w.hero).z).toBeGreaterThan(-13.8)
    expect(w.pos(w.hero).z).toBeLessThan(-12.5)
  })

  it('a stagger breaks a ritual, and dodging away costs nothing', async () => {
    const w = await arena(all)
    const foe = w.spawn(0, -3, 'foe')
    w.magic.cast(w.hero, 'long')
    w.game.advance(0.5)
    w.combat.stagger(w.hero, 1, foe)
    w.game.advance(0.1)
    expect(w.magic.casts.size).toBe(0)
    w.game.advance(2)
    expect(w.magic.cast(w.hero, 'long')).toBe(true)
    w.game.advance(0.3)
    w.game.world.need(w.hero, Motor).intent.move.set(1, 0, 0)
    w.game.world.need(w.hero, Motor).intent.requests.dodge = 0.1
    w.game.advance(0.1)
    expect(w.magic.casts.size).toBe(0)
    w.game.advance(1)
    expect(w.magic.canCast(w.hero, 'long')).toBe(true)
  })
})
