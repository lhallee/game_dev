import { Transform } from '@gf/core'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { spellbook } from '../src/book/index.ts'
import { Caster, castTime, combineUpgrades, defineSpell, GreatTree, type Magic, type SpellDef, upgrades } from '../src/index.ts'
import { type TestWorld, testWorld, until } from './world.ts'

/** Rules that hold for every spell in the default book, so also for whatever a game adds. */

const mirror = defineSpell({
  id: 'test-mirror',
  name: 'Mirror',
  element: 'physical',
  school: 'arcane',
  tier: 1,
  about: 'Always raised just in time.',
  cost: {},
  style: { kind: 'instant' },
  aim: { at: 'self' },
  timing: { gather: 0, recover: 0 },
  circle: false,
  deliver: [{ kind: 'ward', radius: 1.7, seconds: 60, perfect: 60, strength: 1e6 }],
})
const free = { mana: 1e9, maxMana: 1e9 }

function cast(w: TestWorld, s: SpellDef, point: Vector3, target: number | null = null) {
  const magic = w.game.service('magic')
  const direction = point.clone().setY(1.1).sub(w.at(w.hero).setY(1.1)).normalize()
  return magic.cast(w.hero, s.id, { point, direction, target: target ?? undefined })
}
/** Seconds from pressing until it has gone off, holding for as long as it asks. */
const wait = (s: SpellDef) => castTime(s) + 0.2
/** Nobody is casting, nothing is about to happen, and nothing cast is still around. */
const quiet = (m: Magic) => m.casts.size + m.timeline.size + m.constructs.length === 0

// These play hours of game time. A busy machine can take a while.
describe('every spell', { timeout: 60_000 }, () => {
  const thrown = spellbook.filter((s) => s.deliver?.some((d) => d.kind === 'bolt' || d.kind === 'beam' || d.kind === 'rain'))

  it.each(thrown.map((s) => [s.id, s] as const))('%s can be sent back by a ward raised in time', async (_id, s) => {
    const w = await testWorld([...spellbook, mirror], { caster: free })
    const magic = w.game.service('magic')
    const foe = w.mage(0, -16)
    w.data(foe).hp = w.data(foe).maxHp = 1e6
    w.data(w.hero).hp = w.data(w.hero).maxHp = 1e6
    magic.cast(foe, 'test-mirror', { direction: new Vector3(0, 0, 1) })
    w.game.advance(0.1)
    expect(cast(w, s, w.at(foe), foe), s.id).toBe(true)
    let turned = 0
    w.game.events.on('magic:reflect', (r) => void (turned += r.entity === foe ? 1 : 0))
    w.game.advance(wait(s))
    magic.release(w.hero)
    w.game.advance(6)
    expect(turned, `${s.id} never met the ward`).toBeGreaterThan(0)
    const back = w.combat.hits.filter((h) => h.target === w.hero && h.attacker === foe && h.spec.tags.includes(s.id))
    expect(back.length, `${s.id} should come back and hit whoever cast it`).toBeGreaterThan(0)
  })

  it('that cannot be stopped breaks a ward raised too early', async () => {
    const early = defineSpell({
      ...mirror,
      id: 'test-early',
      deliver: [{ kind: 'ward', radius: 1.7, seconds: 60, perfect: 0, strength: 1e6 }],
    })
    const w = await testWorld([...spellbook, early], { caster: free })
    const magic = w.game.service('magic')
    const foe = w.mage(0, -30)
    magic.cast(foe, 'test-early', { direction: new Vector3(0, 0, 1) })
    w.game.advance(0.3)
    const seal = magic.spell('ninefold-seal')
    expect(cast(w, seal, w.at(foe))).toBe(true)
    w.game.advance(wait(seal) + 2)
    expect(w.data(foe).dead).toBe(true)
  })

  it.each(spellbook.map((s) => [s.id, s] as const))('%s works with every upgrade at once', async (_id, s) => {
    const w = await testWorld(spellbook, { caster: free })
    const magic = w.game.service('magic')
    for (let i = 0; i < 4; i++) w.data(w.foe(i * 2 - 3, -13)).hp = 1e6
    const c = w.game.world.need(w.hero, Caster)
    const suited = [...upgrades.values()].filter((u) => !u.suits || u.suits(s)).map((u) => u.id)
    // Hearts replace each other, so take one of them and everything else.
    const hearts = suited.filter((id) => id.startsWith('heart-of-'))
    for (const heart of [null, ...hearts.slice(0, 1)]) {
      c.upgrades.set(s.id, [...suited.filter((id) => !hearts.includes(id)), ...(heart ? [heart] : [])])
      c.cooldowns.clear()
      expect(cast(w, s, new Vector3(0, 0, -13)), s.id).toBe(true)
      const running = magic.casts.get(w.hero)
      if (heart) expect(running?.element).toBe(heart.slice('heart-of-'.length))
      w.game.advance(wait(s) + 1)
      magic.release(w.hero)
      until(w.game, 26, () => quiet(magic))
      expect(
        magic.constructs.map((x) => x.kind),
        s.id,
      ).toEqual([])
    }
    const m = combineUpgrades(suited, s)
    expect(m.cost).toBeGreaterThan(0)
  })

  it.each(spellbook.map((s) => [s.id, s] as const))('%s can be broken at any moment', async (_id, s) => {
    const w = await testWorld(spellbook, { caster: free })
    const magic = w.game.service('magic')
    w.data(w.foe(0, -13)).hp = 1e6
    const c = w.game.world.need(w.hero, Caster)
    const before = c.mana
    for (const share of [0.02, 0.3, 0.6, 0.95, 1.05]) {
      c.cooldowns.clear()
      expect(cast(w, s, new Vector3(0, 0, -13)), `${s.id} at ${share}`).toBe(true)
      w.game.advance(castTime(s) * share)
      magic.interrupt(w.hero)
      // Once it has gone off there is nothing left to break, only a moment to recover.
      expect(['recover', undefined], `${s.id} at ${share}`).toContain(magic.casts.get(w.hero)?.phase)
      w.game.advance(1.6)
    }
    until(w.game, 18, () => quiet(magic) && magic.stage.sky.active === 0)
    expect(
      magic.constructs.map((x) => x.kind),
      s.id,
    ).toEqual([])
    expect(c.mana).toBeLessThanOrEqual(before)
    // The light comes back even when nobody finishes.
    expect(magic.stage.sky.active, s.id).toBe(0)
  })

  it('plays out the same way every time', async () => {
    const play = async () => {
      const w = await testWorld(spellbook, { caster: free })
      const magic = w.game.service('magic')
      const foes = [-6, -2, 2, 6].map((x) => w.foe(x, -14, { hp: 1e6, maxHp: 1e6 }))
      for (const s of spellbook) {
        w.game.world.need(w.hero, Caster).cooldowns.clear()
        cast(w, s, new Vector3(0, 0, -14))
        w.game.advance(wait(s))
        magic.release(w.hero)
        w.game.advance(1.4)
        w.game.world.need(w.hero, Transform).position.set(0, 0, 0)
      }
      return foes.map((f) => [w.data(f).hp, w.at(f).x, w.at(f).z])
    }
    expect(await play()).toEqual(await play())
  })

  it('leaves nothing behind after a thousand of them', async () => {
    const w = await testWorld(spellbook, { caster: { ...free, regen: 0 } })
    const { game, hero } = w
    const magic = game.service('magic')
    const foes = [-5, 0, 5].map((x) => w.foe(x, -14, { hp: 1e9, maxHp: 1e9 }))
    // The seal doesn't care who called it down.
    w.data(hero).hp = w.data(hero).maxHp = 1e9
    const c = game.world.need(hero, Caster)
    let casts = 0
    for (let i = 0; i < 1000; i++) {
      const s = spellbook[i % spellbook.length]
      c.cooldowns.clear()
      magic.interrupt(hero)
      for (let k = 0; k < 20 && magic.why(hero, s.id); k++) game.advance(0.1)
      if (cast(w, s, new Vector3((i % 7) - 3, 0, -14))) casts++
      // Some go off, some are let go early, and most are broken by the next one. Every spell takes each turn.
      const turn = (i + Math.floor(i / spellbook.length)) % 6
      game.advance(turn === 0 ? wait(s) : turn === 3 ? castTime(s) * 0.5 : 0.1)
      magic.release(hero)
      if (i % 40 !== 0) continue
      for (const [n, f] of foes.entries()) game.world.need(f, Transform).position.set(n * 5 - 5, 0, -14)
      game.world.need(hero, Transform).position.set(0, 0, 0)
    }
    expect(casts).toBe(1000)
    magic.interrupt(hero)
    game.advance(75)
    expect(magic.constructs.length).toBe(0)
    expect(magic.casts.size + magic.imbued.size + magic.timeline.size).toBe(0)
    expect(magic.stage.sky.active).toBe(0)
    expect(magic.forces.size).toBe(0)
    // Bridges stay until they're burned or outnumbered, and so does what they show.
    expect(magic.grown.filter((g) => !(g instanceof GreatTree)).length).toBeLessThanOrEqual(3)
    expect(magic.grown.length).toBeLessThanOrEqual(3 + 2 + 18)
    expect(magic.vfx.active.length).toBeLessThanOrEqual(6)
    magic.clear()
    expect(magic.grown.length).toBe(0)
  }, 240_000)

  it('leaves the world alone when nothing but the core is installed', async () => {
    // No combat, physics, movement, or renderer: spells still run and never throw.
    const { Game, MemoryStorage, at } = await import('@gf/core')
    const { magicModule } = await import('../src/index.ts')
    const game = new Game({ id: 'magic-alone', storage: new MemoryStorage() })
    await game.use(magicModule())
    const magic = game.service('magic')
    const hero = game.world.spawn(at(0, 0, 0), Caster({ spells: spellbook.map((s) => s.id), ...free }))
    for (const s of spellbook) {
      expect(magic.cast(hero, s.id, { point: new Vector3(0, 0, -12), direction: new Vector3(0, 0, -1) }), s.id).toBe(true)
      game.advance(wait(s))
      magic.release(hero)
      game.advance(1.5)
      magic.interrupt(hero)
    }
    game.advance(20)
    expect(magic.constructs.length).toBe(0)
  })
})
