import { describe, expect, it } from 'vitest'
import { type DuelReport, defaultMovesets, hammer, longsword, policies, retime, rules, simulateDuel } from '../src/index.ts'

retime(longsword, 'test-guard', { windup: 3.2, recovery: 1.7, damage: 0.8 })
retime(hammer, 'test-brute', { windup: 2.3, recovery: 1.5, damage: 0.9 })
const common = { weapon: 'test-guard', hp: 90 }
const elite = { weapon: 'test-brute', hp: 420, poise: 130, weight: 1.6 }
const brute = () => policies.foe({ pause: [0.3, 1] })
const seeds = [1, 2, 3, 4, 5, 6]
const mean = (rs: DuelReport[], f: (r: DuelReport) => number) => rs.reduce((n, r) => n + f(r), 0) / rs.length

describe('duels', () => {
  it('replay exactly from the same seed', async () => {
    const run = (seed: number) => simulateDuel({ weapon: 'spear', player: true }, elite, policies.reader(), brute(), 40, { seed })
    const [x, y, z] = [await run(3), await run(3), await run(4)]
    expect(x).toEqual(y)
    expect(x).not.toEqual(z)
  })

  it('end quickly against common enemies, with every weapon', async () => {
    for (const s of defaultMovesets) {
      const r = await simulateDuel({ weapon: s.id, player: true }, common, policies.basher(), policies.foe(), 30)
      expect(r.winner, s.id).toBe('a')
      expect(r.seconds, s.id).toBeGreaterThan(1)
      expect(r.seconds, s.id).toBeLessThan(6)
    }
  }, 20000)

  it('punish mashing and reward reading the enemy', async () => {
    const hero = { weapon: 'longsword', player: true }
    const mash: DuelReport[] = []
    const read: DuelReport[] = []
    for (const seed of seeds) {
      mash.push(await simulateDuel(hero, elite, policies.basher(), brute(), 90, { seed }))
      read.push(await simulateDuel(hero, elite, policies.reader(), brute(), 90, { seed }))
    }
    expect(mash.filter((r) => r.winner === 'a').length).toBeLessThanOrEqual(2)
    expect(read.filter((r) => r.winner === 'a').length).toBe(seeds.length)
    expect(mean(read, (r) => r.a.hitsTaken)).toBeLessThan(mean(mash, (r) => r.a.hitsTaken) / 2)
  }, 30000)

  it('go nowhere when nobody attacks, and never lock a player down', async () => {
    const idle = await simulateDuel({ weapon: 'staff' }, { weapon: 'staff' }, policies.idle(), policies.turtle(), 3)
    expect(idle).toMatchObject({ winner: null, seconds: 3, a: { hp: 100, hitsTaken: 0 }, b: { hp: 100 } })
    // The fastest weapon in the game against someone who does nothing at all.
    const r = await simulateDuel(
      { weapon: 'unarmed', player: true, hp: 600 },
      { weapon: 'dual-blades' },
      policies.idle(),
      policies.basher(),
      12,
    )
    expect(r.a.hitsTaken).toBeGreaterThan(10)
    expect(r.a.helpless).toBeLessThanOrEqual(rules.helplessMax + 0.02)
  }, 20000)
})
