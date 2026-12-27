import { at, Transform } from '@gf/core'
import { Body } from '@gf/physics'
import { Vector3 } from 'three'
import { beforeEach, describe, expect, it } from 'vitest'
import { Combatant, Explosive, Hazard, hitSpec } from '../src/index.ts'
import { Arena } from './arena.ts'

let a: Arena
beforeEach(async () => {
  a = await Arena.create()
})
const TOUGH = { hp: 900, maxHp: 900 }

const barrel = (x: number, z: number, hp = 8) =>
  a.game.world.spawn(
    at(x, 0.5, z),
    Combatant({ team: 'object', hp, maxHp: hp, height: 1, radius: 0.35 }),
    Explosive(),
    Body({ type: 'dynamic', shape: { kind: 'cylinder', halfHeight: 0.5, radius: 0.35 } }),
  )

describe('hazards', () => {
  it('barrels break, blow up after a beat, and set each other off in turn', () => {
    const hero = a.spawn({ z: 12 })
    const foe = a.foe(2.2, { combatant: TOUGH })
    const first = barrel(0, 0)
    const second = barrel(2.6, 0)
    a.settle()
    a.combat.strike(first, hitSpec({ damage: 20 }), { attacker: hero, at: new Vector3(0, 0.5, 0), direction: new Vector3(0, 0, -1) })
    a.step(3)
    expect(a.game.world.exists(first), 'the fuse is burning').toBe(true)
    a.step(14)
    expect(a.game.world.exists(first)).toBe(false)
    const mine = a.hits.filter((h) => h.target === foe)
    expect(mine).toHaveLength(1)
    expect(mine[0]).toMatchObject({ attacker: hero, result: 'hit' })
    expect(a.r(foe).kind).toBe('airborne')
    expect(a.game.world.exists(second), 'not quite yet').toBe(true)
    a.step(14)
    expect(a.game.world.exists(second)).toBe(false)
  })

  it('blasts hurt whoever set them off, and walls protect', () => {
    a.wall(0, 1, 1.5, 2, 1, 0.15)
    const hero = a.spawn({ x: 2.2 })
    const safe = a.spawn({ z: 2.6, team: 'foe' })
    const keg = barrel(0, 0)
    a.settle()
    a.combat.strike(keg, hitSpec({ damage: 20 }), { attacker: hero, at: new Vector3(0, 0.5, 0), direction: new Vector3(0, 0, -1) })
    a.step(20)
    expect(a.c(hero).hp).toBeLessThan(100)
    expect(a.c(safe).hp).toBe(100)
  })

  it('traps hurt on a rhythm, and spikes only what is thrown at them', () => {
    const { world } = a.game
    const hero = a.spawn({ x: 5 })
    const foe = a.spawn({ team: 'foe', combatant: TOUGH })
    a.settle()
    world.spawn(at(0, 0.3, 0), Hazard({ half: new Vector3(1, 0.3, 1), hit: hitSpec({ damage: 10, poise: 0, knockback: 0 }), every: 0.5 }))
    a.step(62)
    expect(a.hits.filter((h) => h.target === foe)).toHaveLength(3)

    const victim = a.spawn({ x: 5, z: -1.6, team: 'foe', combatant: TOUGH })
    world.spawn(at(5, 1.2, -4), Hazard({ half: new Vector3(1.5, 1.2, 0.3), speed: 5 }))
    a.settle()
    a.combat.strike(victim, hitSpec({ knockback: 13, poise: 60 }), {
      attacker: hero,
      at: a.pos(victim).clone(),
      direction: new Vector3(0, 0, -1),
    })
    a.step(30)
    const spike = a.hits.find((h) => h.spec.tags.includes('hazard'))
    expect(spike).toMatchObject({ target: victim, attacker: hero })
  })

  it('loose things knocked into someone hurt them', () => {
    const hero = a.spawn({ weapon: 'hammer' })
    const foe = a.foe(5, { combatant: TOUGH })
    a.game.world.spawn(at(0, 0.4, -1.8), Body({ type: 'dynamic', shape: { kind: 'box', half: [0.35, 0.35, 0.35] } }))
    a.settle()
    a.combat.attack(hero, 'swat')
    a.step(60)
    const thrown = a.hits.find((h) => h.spec.tags.includes('object'))
    expect(thrown).toMatchObject({ target: foe, attacker: hero })
    expect(a.game.world.need(foe, Transform).position.z).toBeLessThan(-5)
  })
})
