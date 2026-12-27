import { type Entity, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { beforeEach, describe, expect, it } from 'vitest'
import { defineProjectile, Projectile, projectiles } from '../src/index.ts'
import { Arena } from './arena.ts'

let a: Arena
beforeEach(async () => {
  a = await Arena.create()
})
const TOUGH = { hp: 9000, maxHp: 9000, poise: 9000, maxPoise: 9000 }
const p = (e: Entity) => a.game.world.need(e, Projectile)
const shoot = (owner: Entity | null, id: string, from: [number, number, number], to: [number, number, number], extra = {}) =>
  a.combat.fire(owner, id, { from: new Vector3(...from), direction: new Vector3(...to), ...extra })

describe('projectiles', () => {
  it('hit what is in the way at any speed, once each', () => {
    const hero = a.spawn()
    const foe = a.foe(12, { combatant: TOUGH })
    a.settle()
    for (const speed of [5, 40, 400, 3000]) {
      defineProjectile({ id: 'test-ball', speed, gravity: 0, stick: 0, hit: { damage: 5 } })
      a.hits.length = 0
      shoot(hero, 'test-ball', [0, 1.2, -0.6], [0, 0, -1])
      a.step(Math.ceil((14 / speed) * 60) + 3)
      expect(
        a.hits.map((h) => [h.target, h.damage]),
        `${speed} m/s`,
      ).toEqual([[foe, 5]])
      expect(a.hits[0].at.z).toBeCloseTo(-12 + 0.45 + 0.06, 1)
    }
  })

  it('drop with distance, stick where they land, and disappear in time', () => {
    a.wall(0, 2, -20, 4, 2, 0.5)
    a.settle()
    const e = shoot(null, 'arrow', [0, 2, 0], [0, 0, -1])
    a.step(40)
    const at = a.game.world.need(e, Transform).position
    expect(Math.abs(at.z + 19.5)).toBeLessThan(0.1)
    expect(at.y).toBeLessThan(2)
    expect(at.y).toBeGreaterThan(0.8)
    expect(p(e).stuck).not.toBeNull()
    expect(a.events('combat:shotEnd')[0].data).toMatchObject({ result: 'world', surface: 'stone', target: null })
    a.step(Math.ceil((projectiles.get('arrow')?.stick ?? 0) * 60) + 2)
    expect(a.game.world.exists(e)).toBe(false)
  })

  it('ride along in whoever they hit', () => {
    const hero = a.spawn()
    const foe = a.foe(6, { combatant: TOUGH })
    a.settle()
    const e = shoot(hero, 'arrow', [0, 1.2, -0.6], [0, 0, -1])
    a.step(20)
    const gap = a.game.world.need(e, Transform).position.distanceTo(a.pos(foe))
    a.push(foe, 1)
    a.step(60)
    expect(a.pos(foe).x).toBeLessThan(-1)
    expect(a.game.world.need(e, Transform).position.distanceTo(a.pos(foe))).toBeCloseTo(gap, 1)
  })

  it('pierce, bounce, and home when told to', () => {
    const hero = a.spawn()
    const line = [4, 6, 8, 10].map((d) => a.foe(d, { combatant: TOUGH }))
    a.settle()
    shoot(hero, 'heavy-arrow', [0, 1.2, -0.6], [0, 0, -1])
    a.step(20)
    expect(a.hits.map((h) => h.target)).toEqual(line.slice(0, 3))

    a.wall(20, 2, -6, 4, 2, 0.5)
    defineProjectile({ id: 'test-bouncer', speed: 20, gravity: 0, bounce: 1, stick: 0 })
    const b = shoot(null, 'test-bouncer', [20, 1, 0], [0, 0, -1])
    a.step(25)
    expect(p(b).velocity.z).toBeGreaterThan(0)

    a.hits.length = 0
    defineProjectile({ id: 'test-seeker', speed: 14, gravity: 0, homing: 200, stick: 0 })
    const side = a.spawn({ x: -14, z: 14, team: 'foe', combatant: TOUGH })
    shoot(hero, 'test-seeker', [-14, 1, 2], [1, 0, 0.6], { target: side })
    a.step(120)
    expect(a.hits.map((h) => h.target)).toEqual([side])
  })

  it('turn around when parried and hurt whoever sent them', () => {
    const hero = a.spawn()
    const archer = a.foe(9, { weapon: 'bow', combatant: TOUGH })
    a.settle()
    a.combat.attack(archer, 'snap', hero)
    a.until(() => a.events('combat:shot').length > 0, 30)
    a.step(5)
    a.combat.guard(hero, true)
    a.until(() => a.hits.some((h) => h.target === archer), 60)
    expect(a.hits.map((h) => [h.target, h.result])).toEqual([
      [hero, 'parried'],
      [archer, 'hit'],
    ])
    expect(a.hits[1].attacker).toBe(hero)
    expect(a.hits[1].damage).toBeGreaterThan(10)
    expect(a.c(hero).hp).toBe(100)
    expect(a.c(archer).staggered, 'an arrow in the hand of nobody staggers nobody').toBe(0)
  })

  it('are aimed for the drop and for where the target is going', () => {
    const archer = a.spawn({ weapon: 'bow', player: true })
    const runner = a.foe(22, { combatant: { ...TOUGH, weight: Number.POSITIVE_INFINITY } })
    a.settle()
    a.push(runner, -Math.PI / 2)
    a.step(30)
    for (let i = 0; i < 6; i++) {
      a.combat.attack(archer, 'snap', runner)
      a.step(30)
    }
    expect(a.hits.filter((h) => h.target === runner).length).toBeGreaterThanOrEqual(5)
  })

  it('say what is missing', () => {
    expect(() => shoot(null, 'nope', [0, 0, 0], [0, 0, 1])).toThrow(/No projectile named "nope"\. Known: arrow/)
  })
})
