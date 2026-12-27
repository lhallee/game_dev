import { type Entity, Player } from '@gf/core'
import { requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import { beforeEach, describe, expect, it } from 'vitest'
import { type HitSpec, hitSpec, rules } from '../src/index.ts'
import { Arena } from './arena.ts'

let a: Arena
beforeEach(async () => {
  a = await Arena.create()
})

/** A plain blow from one fighter to another, without swinging anything. */
const strike = (from: Entity | null, to: Entity, spec: Partial<HitSpec> = {}) => {
  const at = a.pos(to).clone().setY(1.1)
  const direction = from === null ? new Vector3(0, 0, -1) : a.pos(to).clone().sub(a.pos(from)).normalize()
  return a.combat.strike(to, hitSpec(spec), { attacker: from, at, direction })
}

describe('teams', () => {
  it('decide who can hurt whom', () => {
    const hero = a.spawn()
    const friend = a.spawn({ x: 2 })
    const foe = a.foe()
    const villager = a.spawn({ x: -2, team: 'neutral' })
    const crate = a.spawn({ x: 4, team: 'object' })
    a.settle()
    expect(strike(hero, friend)).toBeNull()
    expect(strike(hero, villager)).toBeNull()
    expect(strike(foe, villager)).toBeNull()
    expect(strike(hero, foe)?.result).toBe('hit')
    expect(strike(hero, crate)?.result).toBe('hit')
    expect(a.combat.hostile(hero, crate), 'nobody picks a fight with a crate').toBe(false)
    a.combat.relations.set('hero', 'neutral', true)
    expect(strike(hero, villager)?.result).toBe('hit')
    a.combat.relations.set('hero', 'foe', false)
    expect(strike(foe, hero)).toBeNull()
    // The world itself takes no sides.
    expect(strike(null, friend)?.damage).toBe(10)
  })

  it('keep swings off allies and the protected', () => {
    const hero = a.spawn()
    const friend = a.spawn({ z: -1.4 })
    const foe = a.foe(1.7, { x: 0.7 })
    a.settle()
    a.c(foe).protected = true
    a.combat.attack(hero, 'crescent')
    a.step(45)
    expect(a.hits).toHaveLength(0)
    expect(a.c(friend).hp).toBe(100)
  })
})

describe('damage', () => {
  it('goes through modifiers, affinity, and criticals in one place', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.combat.modifiers.push((h) => {
      h.damage *= 2
    })
    a.c(foe).affinity = { fire: 0, frost: 1.5, nature: -1 }
    expect(strike(hero, foe)?.damage).toBe(20)
    expect(strike(hero, foe, { element: 'frost' })?.damage).toBe(30)
    expect(strike(hero, foe, { element: 'fire' })?.result).toBe('immune')
    expect(a.c(foe).hp).toBe(50)
    strike(hero, foe, { element: 'nature' })
    expect(a.c(foe).hp, 'healed by what it is made of').toBe(70)
    a.m(foe).yaw = 0
    const back = strike(hero, foe)
    expect(back?.critical).toBe(true)
    expect(back?.damage).toBe(20 * rules.critical)
  })

  it('kills once, and only once', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    expect(strike(hero, foe, { damage: 500 })?.result).toBe('killed')
    expect(strike(hero, foe, { damage: 500 })).toBeNull()
    expect(a.events('combat:death')).toHaveLength(1)
    expect(a.c(foe)).toMatchObject({ dead: true, hp: 0, lastAttacker: hero })
    expect(a.combat.near(a.pos(hero), 9)).toEqual([hero])
    a.combat.heal(foe, 50)
    expect(a.c(foe).hp).toBe(0)
  })

  it('fades with distance in a blast and reaches everyone once', () => {
    const near = a.foe(1)
    const far = a.foe(4)
    const out = a.foe(9)
    const hero = a.spawn({ x: 3 })
    a.settle()
    const hits = a.combat.strikeArea(new Vector3(0, 0, 0), 5, hitSpec({ damage: 40 }), { attacker: hero, falloff: 1 })
    expect(hits.map((h) => h.target)).toEqual([near, far])
    expect(hits[0].damage).toBeGreaterThan(hits[1].damage * 2)
    expect(a.c(out).hp).toBe(100)
    expect(a.c(hero).hp, 'not its owner').toBe(100)
  })
})

describe('poise', () => {
  it('breaks into a stagger, then comes back', () => {
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: { hp: 900, maxHp: 900 } })
    a.settle()
    strike(hero, foe, { poise: 25 })
    expect(a.r(foe).kind).toBe('flinch')
    expect(a.c(foe).staggered).toBe(0)
    strike(hero, foe, { poise: 25 })
    expect(a.r(foe).kind).toBe('stagger')
    expect(a.events('combat:stagger')).toHaveLength(1)
    expect(a.combat.canAct(foe)).toBe(false)
    expect(strike(hero, foe, { poise: 25 })?.critical, 'open to criticals').toBe(true)
    expect(a.events('combat:stagger'), 'but not staggered again').toHaveLength(1)
    a.step(Math.round(rules.staggerTime * 60))
    expect(a.combat.canAct(foe)).toBe(true)
    expect(a.c(foe).poise).toBe(40)
  })

  it('refills after a few quiet seconds, not before', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    strike(hero, foe, { poise: 20 })
    a.step(Math.round(rules.poiseDelay * 60) - 5)
    expect(a.c(foe).poise).toBe(20)
    a.step(120)
    expect(a.c(foe).poise).toBe(40)
  })

  it('lets the heavy ignore light blows, and armor carry a swing through', () => {
    const hero = a.spawn({ weapon: 'greatsword', combatant: { hp: 900, maxHp: 900 } })
    const foe = a.foe(2, { combatant: { poise: 300, maxPoise: 300 } })
    a.settle()
    strike(hero, foe, { poise: 12 })
    expect(a.r(foe).kind, 'too light to notice').toBe('none')
    a.combat.attack(hero, 'ruin')
    a.step(6)
    strike(foe, hero, { poise: 20 })
    expect(a.f(hero).attack?.move.id).toBe('ruin')
    strike(foe, hero, { poise: 20 })
    expect(a.f(hero).attack, 'armor used up').toBeNull()
  })
})

describe('guard', () => {
  const face = (hero: Entity, foe: Entity) => {
    a.m(hero).yaw = 0
    a.m(foe).yaw = Math.PI
  }

  it('parries within the window, exact to the frame', async () => {
    // The longsword's window is 10 frames. The blow lands this many frames after the guard goes up.
    for (const [delay, result] of [
      [0, 'parried'],
      [5, 'parried'],
      [9, 'parried'],
      [10, 'blocked'],
      [14, 'blocked'],
    ] as const) {
      const b = await Arena.create()
      const hero = b.spawn()
      const foe = b.foe()
      b.settle()
      b.combat.guard(hero, true)
      b.step(delay)
      const hit = b.combat.strike(hero, hitSpec(), { attacker: foe, at: new Vector3(), direction: new Vector3(0, 0, 1) })
      expect(hit?.result, `${delay} frames`).toBe(result)
    }
  })

  it('staggers whoever is parried and opens a riposte', () => {
    const hero = a.spawn()
    const foe = a.foe(1.8, { weapon: 'longsword', combatant: { hp: 300, maxHp: 300 } })
    a.settle()
    a.combat.attack(foe, 'fall', hero)
    a.step(5)
    a.combat.guard(hero, true)
    a.until(() => a.hits.length > 0)
    expect(a.hits[0].result).toBe('parried')
    expect(a.c(hero).hp).toBe(100)
    expect(a.c(foe).staggered).toBeGreaterThan(1)
    expect(a.f(foe).attack).toBeNull()
    a.combat.guard(hero, false)
    a.combat.press(hero, 'light')
    a.step(2)
    expect(a.f(hero).attack?.move.id).toBe('riposte')
    a.step(16)
    const r = a.hits.at(-1)
    expect(r).toMatchObject({ target: foe, result: 'hit', critical: true })
    expect(r?.damage).toBeCloseTo(44 * rules.critical, 5)
  })

  it('takes several parries to break someone huge', () => {
    const hero = a.spawn()
    const boss = a.foe(1.8, { combatant: { hp: 2000, maxHp: 2000, poise: 250, maxPoise: 250 } })
    a.settle()
    const parryOnce = () => {
      a.combat.guard(hero, true)
      const h = strike(boss, hero, { tags: ['melee'] })
      a.combat.guard(hero, false)
      return h?.result
    }
    expect(parryOnce()).toBe('parried')
    expect(a.c(boss).staggered).toBe(0)
    expect(a.c(boss).hitstun, 'but it reels').toBeGreaterThan(0.4)
    a.step(40)
    parryOnce()
    a.step(40)
    parryOnce()
    expect(a.c(boss).staggered).toBeGreaterThan(1)
  })

  it('blocks with a little chip damage, but never kills', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.combat.guard(hero, true)
    a.step(20)
    expect(strike(foe, hero, { damage: 30 })).toMatchObject({ result: 'blocked', damage: 3 })
    a.c(hero).hp = 2
    a.step(20)
    strike(foe, hero, { damage: 200 })
    expect(a.c(hero).hp).toBe(1)
  })

  it('covers the front only, and not what cannot be blocked', () => {
    const hero = a.spawn()
    const front = a.foe()
    const behind = a.spawn({ z: 1.8, team: 'foe' })
    a.settle()
    face(hero, front)
    a.combat.guard(hero, true)
    a.step(20)
    expect(strike(front, hero)?.result).toBe('blocked')
    a.step(30)
    expect(strike(behind, hero)?.result).toBe('hit')
    a.step(60)
    a.combat.guard(hero, true)
    a.step(20)
    expect(strike(front, hero, { blockable: false })?.result).toBe('hit')
  })

  it('breaks under enough weight, and recovers when rested', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.combat.guard(hero, true)
    a.step(20)
    strike(foe, hero, { poise: 60 })
    expect(a.c(hero).guardStrength).toBeCloseTo(0.4, 5)
    expect(a.c(hero).guarding).toBe(true)
    a.step(5)
    strike(foe, hero, { poise: 60 })
    expect(a.c(hero).guarding).toBe(false)
    expect(a.events('combat:reaction').at(-1)?.data.kind).toBe('guardbreak')
    expect(a.combat.canAct(hero)).toBe(false)
    a.step(300)
    expect(a.c(hero).guardStrength).toBe(1)
  })

  it('shrinks the parry window when it is mashed', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.combat.guard(hero, true)
    a.step(3)
    a.combat.guard(hero, false)
    a.step(3)
    a.combat.guard(hero, true)
    a.step(6)
    expect(strike(foe, hero)?.result).toBe('blocked')
  })
})

describe('dodging', () => {
  it('at the last moment earns a counter', () => {
    const hero = a.spawn()
    const foe = a.foe(1.6, { combatant: { hp: 500, maxHp: 500 } })
    a.settle()
    a.push(hero, Math.PI / 2)
    requestMove(a.m(hero), 'dodge')
    a.step(3)
    a.push(hero, null)
    expect(strike(foe, hero)?.result).toBe('dodged')
    expect(a.events('combat:perfectDodge')).toHaveLength(1)
    strike(foe, hero)
    expect(a.events('combat:perfectDodge'), 'once per dodge').toHaveLength(1)
    expect(a.c(hero).hp).toBe(100)
    a.step(20)
    expect(a.pos(hero).distanceTo(a.pos(foe)), 'the dodge went far').toBeGreaterThan(3.5)
    a.combat.press(hero, 'light')
    a.step()
    const move = a.f(hero).attack?.move
    a.until(() => a.hits.some((h) => h.target === foe), 60)
    expect(a.hits.at(-1)?.damage, 'and the counter comes all the way back').toBeCloseTo((move?.hit.damage ?? 0) * rules.counterDamage, 5)
    expect(a.f(hero).counter).toBeNull()
  })

  it('is earned by timing, not by staying close: a dodge that is long gone still counts', async () => {
    /** Step straight back this many frames before the blow would have landed. */
    const leave = async (early: number | null, move = 'cleave') => {
      const b = await Arena.create()
      const hero = b.spawn()
      const foe = b.foe(1.7)
      b.settle()
      b.combat.attack(foe, move, hero)
      const start = b.game.time.tick
      const steps = early === null ? null : hitAt - early
      b.step(steps ?? 60, () => {})
      if (early !== null) {
        b.m(hero).intent.move.set(0, 0, 1)
        requestMove(b.m(hero), 'dodge')
        b.step(40)
      }
      const at = (b.events('combat:hit')[0]?.tick ?? 0) - start
      return { at, hp: b.c(hero).hp, perfect: b.events('combat:perfectDodge').length, away: b.pos(hero).z }
    }
    let hitAt = 0
    const untouched = await leave(null)
    hitAt = untouched.at
    expect(untouched.hp, 'it lands if nobody moves').toBeLessThan(100)
    for (const early of [2, 5, 9]) {
      const r = await leave(early)
      expect([r.hp, r.perfect], `${early} frames early`).toEqual([100, 1])
      expect(r.away).toBeGreaterThan(3)
    }
    const early = await leave(14)
    expect([early.hp, early.perfect], 'and leaving early is only a dodge').toEqual([100, 0])
  })

  it('can be answered while the dodge is still carrying you away', async () => {
    for (const wait of [8, 14, 24]) {
      const b = await Arena.create()
      const hero = b.spawn({ player: true })
      const foe = b.foe(1.7, { combatant: { hp: 9000, maxHp: 9000, poise: 9000, maxPoise: 9000 } })
      b.settle()
      b.combat.attack(foe, 'cleave', hero)
      b.until(() => (b.combat.threats(hero)[0]?.seconds ?? 9) < 0.06, 60)
      b.m(hero).intent.move.set(0, 0, 1)
      requestMove(b.m(hero), 'dodge')
      b.step(2)
      b.m(hero).intent.move.set(0, 0, 0)
      b.step(wait)
      expect(b.events('combat:perfectDodge'), `after ${wait} frames`).toHaveLength(1)
      b.combat.press(hero, 'light')
      b.step(40)
      expect(b.hits.filter((h) => h.target === foe && h.result === 'hit').length, `after ${wait} frames`).toBeGreaterThan(0)
    }
  })

  it('beats the whole attack, and arrows too', () => {
    const hero = a.spawn()
    const foe = a.foe(1.6, { combatant: { hp: 9000, maxHp: 9000 } })
    a.settle()
    a.combat.attack(foe, 'fall', hero)
    a.step(3)
    const run = a.f(foe).attack
    a.r(hero).image = { body: { at: a.pos(hero).clone(), radius: 0.35, height: 1.75 }, left: 0.17 }
    a.pos(hero).set(9, 0, 9)
    a.until(() => a.events('combat:perfectDodge').length > 0, 20)
    expect(run?.struck.every((s) => s.has(hero))).toBe(true)
    a.step(60)
    a.log.length = 0
    a.r(hero).image = { body: { at: new Vector3(0, 0, 0), radius: 0.35, height: 1.75 }, left: 0.17 }
    a.combat.fire(foe, 'arrow', { from: new Vector3(0, 1.2, -3), direction: new Vector3(0, 0, 1) })
    a.step(8)
    expect(a.events('combat:perfectDodge')).toHaveLength(1)
  })

  it('is not perfect when it is early, and does nothing against what cannot be dodged', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.m(hero).invulnerable = 0.5
    a.r(hero).sinceDodge = 0.3
    expect(strike(foe, hero)?.result).toBe('dodged')
    expect(a.events('combat:perfectDodge')).toHaveLength(0)
    expect(strike(foe, hero, { dodgeable: false })?.result).toBe('hit')
  })
})

describe('being hit', () => {
  it('launches, juggles with a limit, and ends on the ground', () => {
    const hero = a.spawn()
    const foe = a.foe(1.6, { combatant: { hp: 9000, maxHp: 9000, poise: 9000, maxPoise: 9000 } })
    a.settle()
    strike(hero, foe, { launch: 8, poise: 9000 * 0.3 })
    expect(a.r(foe).kind).toBe('airborne')
    a.step(10)
    const apexes: number[] = []
    let top = 0
    for (let i = 0; i < 24 && a.r(foe).kind === 'airborne'; i++) {
      strike(hero, foe, { poise: 1 })
      top = 0
      a.step(14, () => {
        top = Math.max(top, a.m(foe).velocity.y)
      })
      apexes.push(top)
    }
    // The first hits hold it up. Past the limit it comes down whatever anyone does.
    expect(apexes[0]).toBeGreaterThan(3)
    expect(a.r(foe).kind).toBe('down')
    expect(apexes.length).toBeGreaterThanOrEqual(rules.juggleMax)
    expect(apexes.length).toBeLessThanOrEqual(rules.juggleMax + 4)
    a.until(() => a.r(foe).kind === 'rising', 120)
    expect(strike(hero, foe), 'safe while getting up').toBeNull()
    a.step(Math.round((rules.riseTime + rules.riseSafety) * 60) + 2)
    expect(a.combat.canAct(foe)).toBe(true)
    expect(strike(hero, foe)?.result).toBe('hit')
  })

  it('does not lift what is too heavy', () => {
    const hero = a.spawn()
    const ogre = a.foe(1.8, { combatant: { weight: 3, hp: 900, maxHp: 900 } })
    a.settle()
    strike(hero, ogre, { launch: 8, poise: 30 })
    a.step(5)
    expect(a.m(ogre).grounded).toBe(true)
  })

  it('throws bodies into walls, which hurts, and into each other, which hurts both', () => {
    a.wall(0, 2, -7, 6, 2, 0.5)
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: { hp: 300, maxHp: 300 } })
    const impacts: number[] = []
    a.game.events.on('world:impact', (i) => impacts.push(i.power))
    a.settle()
    strike(hero, foe, { knockback: 14, poise: 60, damage: 10 })
    a.step(40)
    const wall = a.hits.find((h) => h.spec.tags.includes('wall'))
    expect(wall?.target).toBe(foe)
    expect(wall?.attacker, 'credit goes to the thrower').toBe(hero)
    expect(wall?.damage).toBeGreaterThan(5)
    expect(impacts.length).toBeGreaterThan(0)
    expect(a.events('combat:reaction').some((r) => r.data.kind === 'wallsplat')).toBe(true)
    expect(a.pos(foe).z).toBeGreaterThan(-6.5)

    const one = a.spawn({ x: 12, z: 0, team: 'foe', combatant: { hp: 300, maxHp: 300 } })
    const two = a.spawn({ x: 12, z: -3, team: 'foe', combatant: { hp: 300, maxHp: 300 } })
    a.settle()
    const thrower = a.spawn({ x: 12, z: 1.5 })
    a.step(5)
    strike(thrower, one, { knockback: 12, poise: 60, damage: 0 })
    a.step(30)
    expect(a.c(two).hp).toBeLessThan(300)
    expect(a.c(one).hp).toBeLessThan(300)
    expect(a.r(two).kind).not.toBe('none')
    expect(a.hits.find((h) => h.target === two)?.attacker).toBe(thrower)
  })

  it('hurts to be knocked off something high, but not to jump off it', () => {
    a.wall(0, 5, 20, 3, 5, 3)
    const hero = a.spawn({ z: 21, y: 10 })
    const foe = a.spawn({ z: 18, y: 10, team: 'foe', yaw: Math.PI, combatant: { hp: 300, maxHp: 300 } })
    a.settle()
    strike(hero, foe, { knockback: 8, poise: 10, damage: 1 })
    a.step(120)
    expect(a.pos(foe).y).toBeLessThan(0.1)
    const fall = a.hits.find((h) => h.spec.tags.includes('fall'))
    expect(fall).toMatchObject({ target: foe, attacker: hero })
    a.push(hero, 0)
    a.until(() => a.pos(hero).y < 0.1, 240)
    a.step(10)
    expect(a.c(hero).hp).toBe(100)
  })

  it('never keeps a player helpless for long', () => {
    const hero = a.spawn({ combatant: { hp: 9000, maxHp: 9000 } })
    a.game.world.add(hero, Player())
    const foe = a.foe()
    a.settle()
    let longest = 0
    for (let i = 0; i < 40; i++) {
      strike(foe, hero, { poise: 30, damage: 1 })
      a.step(10)
      longest = Math.max(longest, a.r(hero).helpless)
    }
    expect(longest).toBeLessThanOrEqual(rules.helplessMax + 0.02)
    expect(longest).toBeGreaterThan(0.5)
  })

  it('makes enemies power through once they have been held long enough', () => {
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: { hp: 9000, maxHp: 9000, poise: 150, maxPoise: 150 } })
    a.settle()
    // Heavy enough to interrupt every time, without breaking its balance.
    const flurry = (steps: number) => {
      let held = 0
      for (let i = 0; i < steps; i++) {
        if (i % 12 === 0) {
          a.c(foe).poise = 150
          strike(hero, foe, { poise: 31, knockback: 0 })
        }
        if (a.combat.canAct(foe)) return held
        a.step()
        held++
      }
      return held
    }
    expect(flurry(200) / 60).toBeCloseTo(rules.resolveAfter, 1)
    expect(a.events('combat:resolve')).toHaveLength(1)
    strike(hero, foe, { poise: 31 })
    expect(a.combat.canAct(foe), 'it keeps going').toBe(true)
    strike(hero, foe, { poise: 200 })
    expect(a.c(foe).staggered, 'unless its balance breaks').toBeGreaterThan(0)
    a.step(Math.round((rules.resolveTime + rules.staggerTime) * 60) + 5)
    strike(hero, foe, { poise: 31 })
    expect(a.combat.canAct(foe), 'and it wears off').toBe(false)
  })

  it('can be undone, for respawns and retries', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    a.combat.attack(foe, 'cleave')
    strike(hero, foe, { damage: 900, launch: 8, knockback: 9, status: [{ name: 'chill', amount: 120 }] })
    a.step(20)
    expect(a.c(foe).dead).toBe(true)
    a.game.service('movement').place(foe, 0, 0, -1.8, Math.PI)
    a.combat.restore(foe)
    a.step(10)
    expect(a.c(foe)).toMatchObject({ dead: false, hp: a.c(foe).maxHp, poise: a.c(foe).maxPoise, hitstun: 0, staggered: 0 })
    expect(a.r(foe).kind).toBe('none')
    expect(a.f(foe).attack).toBeNull()
    expect(a.combat.canAct(foe)).toBe(true)
    expect(a.pos(foe).distanceTo(new Vector3(0, 0, -1.8)), 'and it stays where it was put').toBeLessThan(0.05)
    strike(hero, foe, { damage: 10 })
    expect(a.c(foe).hp, 'and can be hurt again').toBeLessThan(a.c(foe).maxHp)
  })

  it('builds up statuses that take hold at a hundred and wear off', () => {
    const hero = a.spawn()
    const foe = a.foe()
    a.settle()
    strike(hero, foe, { status: [{ name: 'chill', amount: 60 }] })
    expect(a.events('combat:status')).toHaveLength(0)
    strike(hero, foe, { status: [{ name: 'chill', amount: 60 }] })
    expect(a.events('combat:status').map((s) => s.data.active)).toEqual([true])
    a.step(60 * 6 + 2)
    expect(a.events('combat:status').map((s) => s.data.active)).toEqual([true, false])
  })
})
