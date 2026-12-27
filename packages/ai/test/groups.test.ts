import { Combatant, hitSpec } from '@gf/combat'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import '../src/enemies/samples.ts'
import { Arena } from '../src/lab.ts'
import { costOf } from './cost.ts'

// Long simulations. They take seconds alone, and far longer when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

/** Someone who stands there and takes it, forever. */
const target = (a: Arena) => {
  const hero = a.spawnHero({ hp: 1e6, at: [0, 0, 6] })
  return hero
}
const pack = (a: Arena, kinds: string[], hero: number) => {
  const squad = a.ai.squads.create()
  return kinds.map((k, i) =>
    a.ai.spawn(k, [(i - (kinds.length - 1) / 2) * 1.8, 0, -5], {
      yaw: Math.PI,
      how: 'none',
      squad,
      target: hero,
    }),
  )
}

describe('taking turns', () => {
  it('lets only as many attack at once as the rules allow', async () => {
    const a = await Arena.create()
    const hero = target(a)
    pack(a, ['raider', 'raider', 'raider', 'raider', 'raider', 'raider'], hero)
    const { crowd } = a.game.service('combat')
    const swinging = new Set<number>()
    a.game.events.on('combat:attack', (x) => x.entity !== hero && swinging.add(x.entity))
    let most = 0
    let busiest = 0
    a.run(30, () => {
      most = Math.max(most, crowd.attackersOf(hero).filter((e) => crowd.holds(e)).length)
      const now = a.ai.minds.filter((m) => m.attacking && !m.helpless && m.attacking.turn !== false).length
      busiest = Math.max(busiest, now)
    })
    // Two within reach, and one more throwing something.
    expect(most).toBeLessThanOrEqual(3)
    expect(busiest).toBeLessThanOrEqual(3)
    // Everybody gets a go sooner or later.
    expect(swinging.size).toBeGreaterThanOrEqual(4)
  })

  it('attacks in greater numbers when the difficulty says so', async () => {
    const measure = async (attackers: number) => {
      const a = await Arena.create()
      a.ai.difficulty.attackers = attackers
      const hero = target(a)
      pack(a, ['raider', 'raider', 'raider', 'raider', 'raider'], hero)
      let swings = 0
      a.game.events.on('ai:attack', () => swings++)
      a.run(25)
      return swings
    }
    expect(await measure(2)).toBeGreaterThan((await measure(0.5)) * 1.25)
  })

  it('surrounds instead of queueing up', async () => {
    const a = await Arena.create()
    const hero = target(a)
    const foes = pack(a, ['raider', 'raider', 'raider', 'raider', 'raider'], hero)
    a.run(12)
    const p = a.where(hero)
    let widest = 0
    for (const x of foes)
      for (const y of foes) {
        const u = a.where(x).clone().sub(p).setY(0).normalize()
        const w = a.where(y).clone().sub(p).setY(0).normalize()
        widest = Math.max(widest, u.angleTo(w))
      }
    expect(widest).toBeGreaterThan(1.8)
  })

  it('keeps its distance from friends', async () => {
    const a = await Arena.create()
    const hero = target(a)
    const foes = pack(a, ['raider', 'raider', 'raider', 'raider', 'raider', 'raider', 'raider'], hero)
    let close = 0
    let samples = 0
    a.run(20, () => {
      if (a.ai.now < 3) return
      for (let i = 0; i < foes.length; i++)
        for (let j = i + 1; j < foes.length; j++) {
          samples++
          if (a.where(foes[i]).distanceTo(a.where(foes[j])) < 0.55) close++
        }
    })
    expect(close / samples).toBeLessThan(0.01)
  })
})

describe('morale', () => {
  it('falters when the leader dies', async () => {
    const a = await Arena.create()
    const hero = target(a)
    const [captain, ...men] = pack(a, ['sellsword-captain', 'raider', 'raider', 'raider'], hero)
    a.run(3)
    const squad = a.ai.mind(captain)?.squad
    const before = squad?.morale ?? 0
    const c = a.game.world.need(captain, Combatant)
    a.game.service('combat').strike(captain, hitSpec({ damage: c.maxHp * 10 }), {
      attacker: hero,
      at: a.where(captain).clone(),
      direction: new Vector3(0, 0, -1),
    })
    a.run(0.5)
    expect(squad?.morale).toBeLessThan(before - 0.15)
    // Someone who is also hurt loses heart altogether.
    for (const e of men) a.game.world.need(e, Combatant).hp *= 0.25
    const from = men.map((e) => a.where(e).distanceTo(a.where(hero)))
    a.run(5)
    const away = men.filter((e, i) => a.where(e).distanceTo(a.where(hero)) > from[i] + 4 || a.ai.mind(e)?.doing === 'flee')
    expect(away.length).toBeGreaterThanOrEqual(1)
  })
})

describe('fair and lively', () => {
  it('is never idle for long with a target in reach', async () => {
    for (const kind of [
      'raider',
      'bristleback',
      'bulwark',
      'sellsword-captain',
      'bog-clutcher',
      'stone-sentinel',
      'sand-maw',
      'raider-archer',
      'hedge-mage',
    ]) {
      const a = await Arena.create()
      const hero = target(a)
      const e = a.ai.spawn(kind, [0, 0, -3], { yaw: Math.PI, how: 'none', target: hero })
      let quiet = 0
      let longest = 0
      let attacks = 0
      a.game.events.on('ai:attack', () => {
        quiet = 0
        attacks++
      })
      a.run(30, () => {
        quiet += 1 / 60
        if (a.ai.mind(e)?.attacking) quiet = 0
        longest = Math.max(longest, quiet)
      })
      expect(attacks, kind).toBeGreaterThan(3)
      expect(longest, `${kind} hesitated`).toBeLessThan(7)
    }
  })

  it('never hurts anyone without a warning', async () => {
    for (const kind of [
      'raider',
      'bristleback',
      'ridge-wolf',
      'sand-maw',
      'bog-clutcher',
      'stone-sentinel',
      'raider-archer',
      'hedge-mage',
      'dusk-wing',
      'ember-beetle',
      'pale-stalker',
      'gnawer',
    ]) {
      const a = await Arena.create()
      const hero = target(a)
      a.game.world.need(hero, Motor)
      const warned = new Map<string, number | undefined>()
      const { events } = a.game
      events.on('ai:telegraph', (t) => warned.set(`attack:${t.attack}`, a.ai.now))
      events.on('ai:aim', (t) => warned.set(`attack:${t.attack}`, a.ai.now))
      events.on('combat:attack', (x) => warned.set(`swing:${x.entity}`, a.ai.now))
      const surprises: string[] = []
      events.on('combat:hit', (h) => {
        if (h.target !== hero || h.attacker === null) return
        const tag = h.spec.tags.find((t) => t.startsWith('attack:'))
        const at = warned.get(tag ?? '') ?? warned.get(`swing:${h.attacker}`)
        if (at === undefined || a.ai.now - at < 0.14)
          surprises.push(`${kind}: ${h.spec.tags.join()} after ${at === undefined ? 'nothing' : (a.ai.now - at).toFixed(2)}`)
      })
      a.ai.spawn(kind, [0, 0, -3], { yaw: Math.PI, how: 'none', target: hero })
      a.run(20)
      expect(surprises).toEqual([])
    }
  })
})

describe('determinism', () => {
  it('plays out exactly the same twice', async () => {
    const play = async () => {
      const a = await Arena.create({ seed: 9 })
      const hero = target(a)
      const foes = pack(a, ['raider', 'raider-archer', 'ridge-wolf', 'gnawer', 'hedge-mage'], hero)
      a.run(15)
      return foes.map((e) => (a.game.world.exists(e) ? a.where(e).toArray() : null))
    }
    expect(await play()).toEqual(await play())
  })
})

describe('cost', () => {
  it('runs a hundred fighters in well under a frame', async () => {
    const a = await Arena.create()
    const hero = target(a)
    const kinds = ['raider', 'gnawer', 'bristleback', 'ridge-wolf']
    for (let i = 0; i < 100; i++) {
      const r = 8 + (i % 10) * 2.2
      const t = (i / 100) * Math.PI * 2 * 7
      a.ai.spawn(kinds[i % 4], [Math.sin(t) * r, 0, Math.cos(t) * r], { how: 'none', target: hero })
    }
    a.run(3)
    const ms = costOf(a, 5)
    console.log(`100 fighters cost the AI ${ms.toFixed(2)} ms per step`)
    // On a quiet desktop it's under a millisecond. Test machines are slower and share their caches.
    expect(ms).toBeLessThan(6)
  })
})
