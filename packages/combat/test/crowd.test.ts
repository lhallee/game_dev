import { type Entity, Player, Transform, yawToDir } from '@gf/core'
import { Vector3 } from 'three'
import { beforeEach, describe, expect, it } from 'vitest'
import { Combatant, crowdRules } from '../src/index.ts'
import { Arena } from './arena.ts'

let a: Arena
beforeEach(async () => {
  a = await Arena.create()
})

const ring = (n: number, r = 4): Entity[] =>
  Array.from({ length: n }, (_, i) => a.spawn({ x: Math.sin((i / n) * 6.28) * r, z: -Math.cos((i / n) * 6.28) * r, team: 'foe' }))

describe('attack turns', () => {
  it('never exceed the limits, however many ask', () => {
    const hero = a.spawn({ combatant: { hp: 1e6, maxHp: 1e6 } })
    const foes = ring(8)
    a.settle()
    let most = 0
    const seen = new Set<Entity>()
    a.step(900, () => {
      for (const e of foes) {
        const ranged = e % 2 === 0
        if (a.combat.requestAttack(e, hero, { ranged }) && a.combat.canAct(e)) {
          a.combat.attack(e, 'fall', hero)
          seen.add(e)
        }
      }
      const { turns } = (a.combat.crowd as unknown as { fronts: Map<Entity, { turns: { ranged: boolean }[] }> }).fronts.get(hero) ?? {
        turns: [],
      }
      expect(turns.filter((t) => !t.ranged).length).toBeLessThanOrEqual(crowdRules.melee)
      expect(turns.filter((t) => t.ranged).length).toBeLessThanOrEqual(crowdRules.ranged)
      most = Math.max(most, foes.filter((e) => a.f(e).attack && a.f(e).attack?.phase !== 'recovery').length)
    })
    expect(most).toBeLessThanOrEqual(crowdRules.melee + crowdRules.ranged)
    expect(seen.size, 'everyone gets a go').toBe(8)
  })

  it('scale with difficulty', () => {
    a.combat.crowd.attackers = 2
    expect(a.combat.crowd.limit(false)).toBe(crowdRules.melee * 2)
    a.combat.crowd.attackers = 0.3
    expect(a.combat.crowd.limit(false), 'never nobody').toBe(1)
  })

  it('come back when unused, and when the holder is staggered or dies', () => {
    const hero = a.spawn()
    const [x, y, z, w] = ring(4)
    a.settle()
    const ask = (e: Entity) => a.combat.requestAttack(e, hero)
    expect(ask(x)).toBe(true)
    expect(ask(y), 'turns start a little apart').toBe(false)
    a.step(Math.ceil(crowdRules.gap * 60) + 1)
    expect(ask(y)).toBe(true)
    a.step(40)
    expect(ask(z)).toBe(false)
    a.combat.stagger(x, 1)
    expect(a.combat.crowd.attackersOf(hero)).toEqual([y])
    expect(ask(z)).toBe(true)
    a.combat.releaseAttack(y)
    a.step(40)
    expect(ask(w)).toBe(true)
    a.step(Math.ceil(crowdRules.patience * 60) + 5)
    expect(a.combat.crowd.attackersOf(hero), 'nobody used theirs').toEqual([])
  })

  it('warn the player about attacks from outside the view, and hold them back', () => {
    const hero = a.spawn()
    a.game.world.add(hero, Player())
    yawToDir(0, a.m(hero).intent.look)
    const behind = a.spawn({ z: 3, team: 'foe' })
    const ahead = a.foe(3)
    a.settle()
    yawToDir(0, a.m(hero).intent.look)
    expect(a.combat.requestAttack(ahead, hero)).toBe(true)
    expect(a.events('combat:warning')).toHaveLength(0)
    a.step(40)
    expect(a.combat.requestAttack(behind, hero)).toBe(false)
    expect(a.events('combat:warning')[0].data).toMatchObject({ attacker: behind, target: hero, seconds: crowdRules.unseenDelay })
    a.step(Math.ceil(crowdRules.unseenDelay * 60) - 3)
    expect(a.combat.requestAttack(behind, hero)).toBe(false)
    a.step(4)
    expect(a.combat.requestAttack(behind, hero)).toBe(true)
  })
})

it('spreads a group around its target', () => {
  const hero = a.spawn()
  // All five start bunched up on one side.
  const foes = Array.from({ length: 5 }, (_, i) => a.spawn({ x: i * 0.3 - 0.6, z: -5, team: 'foe' }))
  a.settle()
  const spots = foes.map(() => new Vector3())
  a.step(240, () =>
    foes.forEach((e, i) => {
      a.combat.crowd.place(e, hero, 3, spots[i])
      // They walk to their places.
      a.pos(e).lerp(spots[i], 0.04)
    }),
  )
  for (let i = 0; i < 5; i++) {
    expect(Math.hypot(spots[i].x - a.pos(hero).x, spots[i].z - a.pos(hero).z)).toBeCloseTo(3, 3)
    for (let j = i + 1; j < 5; j++) expect(spots[i].distanceTo(spots[j]), `${i} and ${j}`).toBeGreaterThan(1.6)
  }
  expect(a.game.world.has(hero, Transform) && a.game.world.has(hero, Combatant)).toBe(true)
})
