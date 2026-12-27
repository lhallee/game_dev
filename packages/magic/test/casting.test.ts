import { Transform } from '@gf/core'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { Caster, defineSpell, type SpellDef } from '../src/index.ts'
import { testWorld } from './world.ts'

const ahead = { direction: new Vector3(0, 0, -1) }
const base: Omit<SpellDef, 'id' | 'style'> = {
  name: 'Test',
  element: 'fire',
  school: 'ember',
  tier: 1,
  about: 'For tests.',
  cost: { mana: 20, cooldown: 2 },
  aim: { at: 'direction', reach: 40 },
  timing: { gather: 0.2, recover: 0.2 },
  deliver: [{ kind: 'bolt', speed: 30, land: { hit: { damage: 25 }, mark: 0.6 } }],
}
const bolt = defineSpell({ ...base, id: 'test-bolt', style: { kind: 'instant' } })
const grow = defineSpell({ ...base, id: 'test-grow', style: { kind: 'grow', seconds: 1, least: 0.2 } })
const ritual = defineSpell({ ...base, id: 'test-ritual', style: { kind: 'ritual', stages: [0.5, 0.5, 0.5] } })
const channel = defineSpell({
  ...base,
  id: 'test-beam',
  cost: { mana: 10, manaPerSecond: 40 },
  style: { kind: 'channel', seconds: 2 },
  deliver: [{ kind: 'beam', length: 30, width: 0.3, every: 0.1, hit: { hit: { damage: 5 } } }],
})
const charges = defineSpell({ ...base, id: 'test-charges', cost: { charges: 3, cooldown: 1 }, style: { kind: 'instant' } })
const ward = defineSpell({
  ...base,
  id: 'test-ward',
  cost: {},
  aim: { at: 'self' },
  timing: { gather: 0, recover: 0.05 },
  style: { kind: 'instant' },
  deliver: [{ kind: 'ward', radius: 1.6, seconds: 3, perfect: 0.25, strength: 60 }],
})
const all = [bolt, grow, ritual, channel, charges, ward]

describe('a casting', () => {
  it('gathers, releases, hits, and ends', async () => {
    const { game, hero, foe, dealt } = await testWorld(all)
    const magic = game.service('magic')
    const target = foe(0, -10)
    const phases: string[] = []
    game.events.on('magic:cast', (e) => phases.push(e.phase))
    game.events.on('magic:end', (e) => phases.push(e.interrupted ? 'broken' : 'end'))
    expect(magic.cast(hero, 'test-bolt', ahead)).toBe(true)
    expect(magic.cast(hero, 'test-bolt', ahead)).toBe(false)
    game.advance(0.1)
    expect(dealt(target)).toBe(0)
    game.advance(1)
    expect(dealt(target)).toBe(25)
    expect(phases).toEqual(['gather', 'hold', 'release', 'recover', 'end'])
    expect(magic.elements.get(0, -10, 'heat')).toBeGreaterThan(0)
  })

  it('costs mana on release and waits out its cooldown', async () => {
    const { game, hero } = await testWorld(all, { caster: { mana: 50, maxMana: 50, regen: 0 } })
    const magic = game.service('magic')
    const c = game.world.need(hero, Caster)
    magic.cast(hero, 'test-bolt', ahead)
    expect(c.mana).toBe(50)
    game.advance(0.6)
    expect(c.mana).toBe(30)
    expect(magic.why(hero, 'test-bolt')).toBe('cooldown')
    game.advance(2)
    expect(magic.cast(hero, 'test-bolt', ahead)).toBe(true)
    game.advance(3)
    expect(magic.why(hero, 'test-bolt')).toBe('mana')
  })

  it('stores charges and refills them one at a time', async () => {
    const { game, hero } = await testWorld(all)
    const magic = game.service('magic')
    let casts = 0
    for (let i = 0; i < 60; i++) {
      if (magic.cast(hero, 'test-charges', ahead)) casts++
      game.advance(1 / 30)
    }
    // Three stored, and about one more per second.
    expect(casts).toBeGreaterThanOrEqual(3)
    expect(casts).toBeLessThanOrEqual(5)
  })

  it('breaks when the caster loses balance, for free', async () => {
    const { game, hero, combat, foe } = await testWorld(all, { caster: { mana: 100, regen: 0 } })
    const magic = game.service('magic')
    const enemy = foe(0, 2)
    let broken = 0
    game.events.on('magic:end', (e) => (broken += e.interrupted ? 1 : 0))
    magic.cast(hero, 'test-ritual', ahead)
    game.advance(0.8)
    combat.strike(hero, { ...hit(1), poise: 500 }, { attacker: enemy, at: new Vector3(), direction: new Vector3(0, 0, -1) })
    game.advance(0.1)
    expect(broken).toBe(1)
    expect(game.world.need(hero, Caster).mana).toBe(100)
    expect(game.world.need(hero, Caster).casting).toBeNull()
    expect(magic.constructs).toHaveLength(0)
    // Broken castings leave a short gap before the next one.
    expect(magic.canCast(hero, 'test-ritual')).toBe(false)
  })

  it('grows stronger while held', async () => {
    const tap = await testWorld(all)
    const a = tap.foe(0, -10)
    tap.game.service('magic').cast(tap.hero, 'test-grow', ahead)
    tap.game.service('magic').release(tap.hero)
    tap.game.advance(1.5)
    const held = await testWorld(all)
    const b = held.foe(0, -10)
    held.game.service('magic').cast(held.hero, 'test-grow', ahead)
    held.game.advance(1.3)
    held.game.service('magic').release(held.hero)
    held.game.advance(1.5)
    expect(tap.dealt(a)).toBeCloseTo(5, 0)
    expect(held.dealt(b)).toBeCloseTo(25, 0)
  })

  it('goes off early at the stage it reached, or by itself when complete', async () => {
    const early = await testWorld(all)
    const a = early.foe(0, -10)
    early.game.service('magic').cast(early.hero, 'test-ritual', ahead)
    early.game.advance(0.8)
    early.game.service('magic').release(early.hero)
    early.game.advance(1)
    const full = await testWorld(all)
    const b = full.foe(0, -10)
    full.game.service('magic').cast(full.hero, 'test-ritual', ahead)
    full.game.advance(3)
    expect(early.dealt(a)).toBeGreaterThan(5)
    expect(early.dealt(a)).toBeLessThan(15)
    expect(full.dealt(b)).toBeCloseTo(25, 0)
  })

  it('channels until released, and stops when mana runs out', async () => {
    const w = await testWorld(all, { caster: { mana: 40, regen: 0 } })
    const magic = w.game.service('magic')
    const target = w.foe(0, -10)
    magic.cast(w.hero, 'test-beam', ahead)
    w.game.advance(0.5)
    expect(magic.constructs).toHaveLength(1)
    w.game.advance(1.2)
    expect(w.game.world.need(w.hero, Caster).mana).toBe(0)
    expect(magic.constructs).toHaveLength(0)
    // 30 mana at 40 per second is three quarters of a second of beam.
    expect(w.dealt(target)).toBeGreaterThan(30)
    expect(w.dealt(target)).toBeLessThan(50)
  })

  it('leaves nothing behind when the caster disappears', async () => {
    const w = await testWorld(all)
    const m = w.mage(5, 5)
    w.game.service('magic').cast(m, 'test-beam', ahead)
    w.game.advance(0.4)
    w.game.world.destroy(m)
    w.game.advance(0.4)
    expect(w.game.service('magic').constructs).toHaveLength(0)
    expect(w.game.service('magic').casts.size).toBe(0)
  })
})

describe('aiming', () => {
  it('follows a moving target and clamps to reach', async () => {
    const spot = defineSpell({
      ...base,
      id: 'test-spot',
      style: { kind: 'instant' },
      aim: { at: 'ground', reach: 12, radius: 3 },
      timing: { gather: 0.5 },
      deliver: [{ kind: 'burst', payload: { radius: 3, hit: { damage: 10 } } }],
    })
    const w = await testWorld([spot])
    const magic = w.game.service('magic')
    const target = w.foe(4, -4)
    magic.cast(w.hero, 'test-spot', { target })
    w.game.advance(0.3)
    w.game.world.need(target, Transform).position.set(-6, 0, -6)
    w.game.advance(0.4)
    expect(w.data(target).hp).toBe(190)
    w.game.advance(2)
    magic.cast(w.hero, 'test-spot', { point: new Vector3(0, 0, -50) })
    expect(magic.casts.get(w.hero)?.point.z).toBeCloseTo(-12, 1)
  })
})

describe('who gets hurt', () => {
  it('spares allies and the caster', async () => {
    const blast = defineSpell({
      ...base,
      id: 'test-blast',
      style: { kind: 'instant' },
      aim: { at: 'self' },
      deliver: [{ kind: 'burst', payload: { radius: 5, hit: { damage: 30 } } }],
    })
    const wild = defineSpell({
      ...blast,
      id: 'test-wild',
      deliver: [{ kind: 'burst', payload: { radius: 5, hit: { damage: 30 }, everyone: true } }],
    })
    const w = await testWorld([blast, wild])
    const friend = w.mage(1, 1, 'heroes')
    const enemy = w.foe(-1, 1)
    w.game.service('magic').cast(w.hero, 'test-blast')
    w.game.advance(0.6)
    expect([w.data(w.hero).hp, w.data(friend).hp, w.data(enemy).hp]).toEqual([200, 200, 170])
    w.game.advance(2)
    w.game.service('magic').cast(w.hero, 'test-wild')
    w.game.advance(0.6)
    expect([w.data(w.hero).hp, w.data(friend).hp, w.data(enemy).hp]).toEqual([200, 170, 140])
  })

  it('bolts fly past friends', async () => {
    const w = await testWorld(all)
    const friend = w.mage(0, -5, 'heroes')
    const enemy = w.foe(0, -10)
    w.game.service('magic').cast(w.hero, 'test-bolt', ahead)
    w.game.advance(1)
    expect(w.data(friend).hp).toBe(200)
    expect(w.dealt(enemy)).toBe(25)
  })
})

describe('wards', () => {
  it('turn back a bolt raised against at the last moment', async () => {
    const w = await testWorld(all)
    const magic = w.game.service('magic')
    const enemy = w.mage(0, -12)
    magic.cast(enemy, 'test-bolt', { target: w.hero })
    // Gathers for 0.2 s, then covers 11 m at 30 m/s.
    w.game.advance(0.42)
    magic.cast(w.hero, 'test-ward')
    let turned = 0
    w.game.events.on('magic:reflect', () => turned++)
    w.game.advance(1.2)
    expect(turned).toBe(1)
    expect(w.data(w.hero).hp).toBe(200)
    expect(w.dealt(enemy)).toBeCloseTo(25 * 1.35, 1)
  })

  it('soak up what comes later, and shatter when overwhelmed', async () => {
    const w = await testWorld(all)
    const magic = w.game.service('magic')
    const enemy = w.mage(0, -12)
    magic.cast(w.hero, 'test-ward')
    w.game.advance(0.5)
    magic.cast(enemy, 'test-bolt', { target: w.hero })
    w.game.advance(0.9)
    expect(w.data(w.hero).hp).toBe(200)
    const shield = magic.constructs.find((c) => c.kind === 'ward')
    expect((shield as { left: number } | undefined)?.left).toBeCloseTo(35, 1)
  })

  it('mirror a beam for as long as it lasts', async () => {
    const w = await testWorld(all)
    const magic = w.game.service('magic')
    const enemy = w.mage(0, -12)
    magic.cast(enemy, 'test-beam', { target: w.hero })
    w.game.advance(0.17)
    magic.cast(w.hero, 'test-ward')
    w.game.advance(1.3)
    magic.release(enemy)
    expect(w.data(w.hero).hp).toBe(200)
    expect(w.data(enemy).hp).toBeLessThan(150)
  })
})

describe('upgrades', () => {
  const cast = async (ups: string[], id = 'test-bolt') => {
    const w = await testWorld(all, { caster: { upgrades: new Map([['*', ups]]) } })
    const foes = [-3, 0, 3].map((x) => w.foe(x, -10))
    w.game.service('magic').cast(w.hero, id, ahead)
    w.game.advance(2.5)
    return { w, foes, hurt: foes.map((f) => w.dealt(f)), magic: w.game.service('magic') }
  }
  it('split sends copies to the sides', async () => {
    const { hurt } = await cast(['split'])
    expect(hurt.filter((h) => h > 0)).toHaveLength(3)
    expect(hurt[1]).toBeCloseTo(25 * 0.55, 1)
  })
  it('echo repeats at half strength', async () => {
    const { hurt } = await cast(['echo'])
    expect(hurt[1]).toBeCloseTo(37.5, 1)
  })
  it('a heart changes the element, the damage type, and the mark on the ground', async () => {
    const { w, magic } = await cast(['heart-of-frost'])
    expect(w.combat.hits[0].spec.element).toBe('frost')
    expect(magic.elements.get(0, -10, 'frost')).toBeGreaterThan(0.2)
    expect(magic.elements.get(0, -10, 'heat')).toBe(0)
  })
  it('lingering leaves a patch that keeps hurting', async () => {
    const { w, magic, foes } = await cast(['lingering'])
    expect(w.combat.hits.filter((h) => h.target === foes[1] && h.spec.tags.includes('linger')).length).toBeGreaterThan(1)
    expect(magic.constructs.some((c) => c.kind === 'field')).toBe(true)
  })
})

describe('over time', () => {
  it('is the same every run', async () => {
    const play = async () => {
      const w = await testWorld(all)
      const magic = w.game.service('magic')
      const foes = [w.foe(0, -8), w.foe(3, -9), w.mage(-3, -12)]
      for (let i = 0; i < 40; i++) {
        magic.cast(w.hero, ['test-bolt', 'test-charges', 'test-grow'][i % 3], { target: foes[i % 3] })
        magic.release(w.hero)
        w.game.advance(0.3)
      }
      return JSON.stringify([foes.map((f) => w.data(f).hp), magic.elements.sum(0, -9, 12, 'char')])
    }
    expect(await play()).toBe(await play())
  })

  it('leaks nothing in a thousand casts', async () => {
    const quick = defineSpell({
      ...base,
      id: 'test-quick',
      cost: {},
      style: { kind: 'instant' },
      timing: { gather: 0, recover: 0 },
      deliver: [{ kind: 'bolt', speed: 40, count: 3, spread: 20, life: 0.5, land: { hit: { damage: 1 }, radius: 1 } }],
    })
    const w = await testWorld([quick])
    const magic = w.game.service('magic')
    w.foe(0, -6, { hp: 1e9 })
    let casts = 0
    while (casts < 1000) {
      if (magic.cast(w.hero, 'test-quick', ahead)) casts++
      w.game.advance(1 / 60)
    }
    w.game.advance(3)
    expect(magic.constructs).toHaveLength(0)
    expect(magic.casts.size).toBe(0)
    expect(magic.timeline.size).toBe(0)
    expect(magic.vfx.active.length).toBeLessThan(3)
  })
})

function hit(damage: number) {
  return {
    damage,
    element: 'physical' as const,
    poise: 0,
    knockback: 0,
    launch: 0,
    hitStop: 0,
    shake: 0,
    blockable: true,
    parryable: true,
    dodgeable: true,
    status: [],
    tags: [],
  }
}
