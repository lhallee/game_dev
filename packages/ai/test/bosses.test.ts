import { Combatant, hitSpec } from '@gf/combat'
import { type CameraService, focusOf, Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import '../src/bosses/samples.ts'
import { area, type BossFight, bossById, bosses, defineBoss, Enemy, enemies, type Moment, presets, step } from '../src/index.ts'
import { Arena, Bot, skills } from '../src/lab.ts'

// Long simulations. They take seconds alone, and far longer when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

const start = async (id: string | string[], o: { hp?: number; intro?: boolean; retry?: boolean } = {}) => {
  const a = await Arena.create()
  const hero = a.spawnHero({ hp: o.hp ?? 1e6, at: [0, 0, 10] })
  const moments: { moment: Moment; id: string; at: number }[] = []
  a.game.events.on('boss:moment', (m) => moments.push({ moment: m.moment, id: m.id, at: a.ai.now }))
  const fight = a.ai.fight(id, new Vector3(), { start: true, intro: o.intro ?? false, retry: o.retry })
  return { a, hero, fight, moments, boss: fight.bosses[0] }
}
/** Take a share of the boss's health, the way blows do. */
const hurt = (a: Arena, fight: BossFight, hero: number, share: number) => {
  const b = fight.bosses[0]
  const c = a.game.world.need(b.entity, Combatant)
  const shell = c.protected && b.def.shell === true
  if (shell) c.protected = false
  a.game
    .service('combat')
    .strike(b.entity, hitSpec({ damage: c.maxHp * share, poise: 0, blockable: false, dodgeable: false, parryable: false }), {
      attacker: hero,
      at: b.at.clone().setY(1),
      direction: new Vector3(0, 0, -1),
    })
  if (shell) c.protected = true
}

const ids = ['pale-fencer', 'the-orrery', 'the-warden']

describe('identity', () => {
  it.each(ids)('%s can be looked up from its entity, voice and all', async (id) => {
    const { a, boss } = await start(id)
    const e = a.game.world.need(boss.entity, Enemy)
    expect(e.kind).toBe(id)
    expect(enemies.get(e.kind) ?? bosses.get(e.kind)).toBe(boss.def)
    expect(e.voice).toBe(boss.def.voice)
  })
})

describe('to a camera', () => {
  it('the warden is as tall as it looks, however small its feet', async () => {
    const { a, boss } = await start('the-warden')
    const seen = (e: number) => {
      const box = focusOf({ game: a.game } as CameraService, e)
      return { middle: (box?.center.y ?? 0) - boss.at.y, half: box?.half ?? 0 }
    }
    const { height } = boss.def
    expect(seen(boss.entity).half).toBeCloseTo(height / 2)
    expect(seen(boss.entity).middle).toBeCloseTo(height / 2, 1)
    // Each part can be aimed at too, and that's its middle.
    const head = boss.part('head')
    expect(seen(head.entity).middle).toBeCloseTo(boss.toWorld(head.at).y - boss.at.y, 1)
  })
})

describe('phases', () => {
  it.each(ids)('%s goes through every phase once and in order', async (id) => {
    const { a, hero, fight, moments } = await start(id)
    // Blows big enough to skip a phase, if that were possible.
    a.until(() => {
      if (Math.round(a.ai.now * 60) % 150 === 0 && fight.state === 'fighting') hurt(a, fight, hero, 0.5)
      return fight.state === 'won'
    }, 120)
    const phases = bossById(id).phases.map((p) => p.id)
    expect(moments.filter((m) => m.moment === 'start' || m.moment === 'phase').map((m) => m.id)).toEqual(phases)
    expect(moments.filter((m) => m.moment === 'desperation').length).toBeLessThanOrEqual(1)
    expect(moments.filter((m) => m.moment === 'defeat')).toHaveLength(1)
    expect(fight.state).toBe('won')
  })

  it("can't be hurt in the middle of a set piece", async () => {
    const { a, hero, fight, boss } = await start('the-orrery')
    a.run(1)
    hurt(a, fight, hero, 0.5)
    expect(a.until(() => boss.staged, 5)).not.toBeNull()
    const before = boss.mind.health
    hurt(a, fight, hero, 0.5)
    expect(boss.mind.health).toBe(before)
  })
})

describe('a fight', () => {
  it('waits for someone to come close, and plays its introduction only once', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 60] })
    const seen: string[] = []
    a.game.events.on('boss:moment', (m) => seen.push(m.moment))
    const fight = a.ai.fight('pale-fencer', new Vector3())
    a.run(2)
    expect(fight.state).toBe('waiting')
    a.game.service('movement').place(hero, 0, 0, 10)
    a.run(0.1)
    expect(fight.state).toBe('intro')
    expect(a.until(() => fight.state === 'fighting', 12)).not.toBeNull()

    a.game.world.need(hero, Combatant).hp = 1
    a.game.service('combat').strike(hero, hitSpec({ damage: 99, dodgeable: false }), {
      attacker: null,
      at: a.where(hero).clone(),
      direction: new Vector3(0, 0, 1),
    })
    expect(a.until(() => fight.state === 'waiting', 6)).not.toBeNull()
    expect(fight.bosses[0].mind.health).toBe(1)
    // Back on their feet, and straight into the fight.
    const c = a.game.world.need(hero, Combatant)
    c.dead = false
    c.hp = c.maxHp
    expect(a.until(() => fight.state === 'fighting', 5)).not.toBeNull()
    expect(seen.filter((m) => m === 'intro')).toHaveLength(1)
    expect(fight.attempts).toBe(2)
  })

  it.each(ids)('%s and its opponent stay inside the arena', async (id) => {
    const { a, hero, fight, boss } = await start(id)
    const m = a.game.world.need(hero, Motor)
    let out = 0
    let far = 0
    let t = 0
    a.run(30, () => {
      t += 1 / 60
      // Run for the edge and along it.
      const p = a.where(hero)
      const angle = t * 0.35
      m.intent.move.set(Math.cos(angle) * 40 - p.x, 0, Math.sin(angle) * 40 - p.z).normalize()
      m.intent.sprint = true
      out = Math.max(out, Math.hypot(p.x, p.z) - fight.radius)
      far = Math.max(far, Math.hypot(boss.at.x, boss.at.z) - fight.radius)
    })
    expect(out).toBeLessThan(0.6)
    expect(far).toBeLessThan(0.6)
    expect(a.where(hero).y).toBeGreaterThan(-1)
  })

  it.each(ids)('%s never strikes without a warning and never stops for long', async (id) => {
    const { a, hero, boss, fight } = await start(id)
    const bot = new Bot(a.game, hero, { ...skills.reckless })
    a.game.system('fixed', 25, 'test:bot', (dt) => bot.step(dt))
    const warned = new Map<string, number>()
    const { events } = a.game
    events.on('ai:telegraph', (t) => warned.set(`attack:${t.attack}`, a.ai.now))
    events.on('ai:aim', (t) => warned.set(`attack:${t.attack}`, a.ai.now))
    events.on('combat:attack', (x) => warned.set(`swing:${x.entity}`, a.ai.now))
    const surprises: string[] = []
    events.on('combat:hit', (h) => {
      if (h.target !== hero || h.attacker === null) return
      // Being thrown against a wall is part of the blow that did it.
      if (h.spec.tags.includes('wall')) return
      const tag = h.spec.tags.find((t) => t.startsWith('attack:')) ?? ''
      if (h.spec.tags.includes('strike')) {
        const strike = a.ai.strikes.active.find((s) => s.telegraph.phase === 'live' && `attack:${s.telegraph.attack}` === tag)
        if (!strike || strike.telegraph.seconds < 0.3) surprises.push(`${tag} after ${strike?.telegraph.seconds.toFixed(2) ?? 'nothing'}`)
        return
      }
      const at = warned.get(tag) ?? warned.get(`swing:${h.attacker}`)
      if (at === undefined || a.ai.now - at < 0.2)
        surprises.push(`${h.spec.tags.join()} after ${at === undefined ? 'nothing' : (a.ai.now - at).toFixed(2)}`)
    })
    let quiet = 0
    let longest = 0
    a.run(45, () => {
      quiet += 1 / 60
      if (boss.mind.attacking || boss.staged || boss.broken || fight.state !== 'fighting') quiet = 0
      longest = Math.max(longest, quiet)
    })
    expect(surprises).toEqual([])
    expect(longest).toBeLessThan(6)
  })
})

describe('balance and parts', () => {
  it('opens up when its balance breaks, and the next break is harder', async () => {
    const { a, hero, boss, moments } = await start('pale-fencer')
    a.run(1)
    const c = a.game.world.need(boss.entity, Combatant)
    const first = c.maxPoise
    a.game.service('combat').strike(boss.entity, hitSpec({ damage: 1, poise: 1e4, blockable: false, dodgeable: false, parryable: false }), {
      attacker: hero,
      at: boss.at.clone().setY(1),
      direction: new Vector3(0, 0, -1),
    })
    a.run(0.1)
    expect(boss.broken).toBe(true)
    const at = boss.at.clone()
    a.run(1.5)
    expect(boss.at.distanceTo(at)).toBeLessThan(1.5)
    expect(a.until(() => !boss.broken, 12)).not.toBeNull()
    expect(moments.map((m) => m.moment)).toContain('recover')
    expect(c.maxPoise).toBeGreaterThan(first)
  })

  it('falls to its knees after two legs break, and only then is its brow in reach', async () => {
    const { a, boss, fight } = await start('the-warden')
    a.run(1)
    const brow = a.game.world.need(boss.part('brow').entity, Combatant)
    expect(brow.protected).toBe(true)
    fight.breakPart(boss, 'left-foreleg')
    a.run(0.2)
    expect(boss.broken).toBe(false)
    fight.breakPart(boss, 'right-foreleg')
    a.run(1)
    expect(boss.broken).toBe(true)
    expect(brow.protected).toBe(false)
    expect(a.where(boss.part('brow').entity).y).toBeLessThan(2)
    a.until(() => !boss.broken, 12)
    a.run(1)
    expect(boss.part('left-foreleg').broken).toBe(false)
  })

  it('carries whoever stands on it', async () => {
    const { a, hero, boss } = await start('the-warden')
    a.run(0.5)
    const top = boss.toWorld({ x: 0, y: 6, z: 0 })
    a.game.service('movement').place(hero, top.x, top.y, top.z)
    a.run(1)
    expect(a.where(hero).y).toBeGreaterThan(3.5)
    expect(boss.riders().map((b) => b.entity)).toContain(hero)
  })
})

describe('a fallen giant', () => {
  it('lies there solid until its body is taken away, and then nothing is left', async () => {
    const { a, hero, boss, fight } = await start('the-warden')
    a.run(0.5)
    const { world } = a.game
    const parts = [...boss.parts]
    const solids = parts.flatMap((p) => (p.solid === null ? [] : [p.solid]))
    expect(solids.length).toBe(6)
    // Every phase has to begin before the next blow can count.
    for (let i = 0; i < 30 && fight.state === 'fighting'; i++) {
      hurt(a, fight, hero, 0.6)
      a.run(1.5)
    }
    expect(a.until(() => fight.state === 'won', 10)).not.toBeNull()
    // Nothing is left to hit, but its model can still ask where the parts are, and people can stand on them.
    expect(parts.map((p) => world.exists(p.entity))).toEqual(parts.map(() => false))
    expect(boss.part('body').at.y).toBeGreaterThan(0)
    expect(solids.map((s) => world.exists(s))).toEqual(solids.map(() => true))
    world.destroy(boss.entity)
    a.run(0.2)
    expect(solids.map((s) => world.exists(s))).toEqual(solids.map(() => false))
  })
})

describe('two at once', () => {
  it('take turns, and the survivor may change', async () => {
    const twin = (id: string) =>
      defineBoss({
        id,
        name: id,
        about: 'One of two.',
        look: 'human',
        moves: 'human',
        hp: 200,
        radius: 0.5,
        height: 1.8,
        style: presets.boss(),
        arena: { radius: 15 },
        attacks: [
          { id: 'slam', range: [0, 3], steps: [step.strike({ area: area.circle(3), windup: 0.7, hit: { damage: 5 } })] },
          { id: 'spear', range: [0, 9], steps: [step.strike({ area: area.line(9, 1.4), windup: 0.8, hit: { damage: 5 } })] },
        ],
        phases: [{ id: 'together' }, { id: 'alone', when: { alone: true } }],
      })
    twin('test-sun')
    twin('test-moon')
    const { a, hero, fight, moments } = await start(['test-sun', 'test-moon'])
    let both = 0
    a.run(20, () => {
      if (fight.bosses.every((b) => b.mind.attacking)) both++
    })
    expect(both).toBe(0)
    expect(fight.bars()).toHaveLength(2)
    hurt(a, fight, hero, 1.1)
    a.run(2)
    expect(fight.state).toBe('fighting')
    expect(moments.filter((m) => m.moment === 'phase').map((m) => m.id)).toEqual(['alone'])
  })
})
