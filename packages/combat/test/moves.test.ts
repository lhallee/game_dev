import { Motor } from '@gf/movement'
import { describe, expect, it } from 'vitest'
import {
  arc,
  chainDps,
  checkMoveset,
  cuts,
  defaultMovesets,
  defineMoveset,
  framesOf,
  longsword,
  type Move,
  type Moveset,
  rangeOf,
  retime,
  shot,
  thrust,
} from '../src/index.ts'
import { Arena } from './arena.ts'

const total = (m: Move) => m.windup + m.active + m.recovery
/** Everything reachable while airborne has to be tested up there. */
const airborne = (s: Moveset, id: string) => {
  const seen = new Set<string>()
  const visit = (i?: string) => {
    if (!i || seen.has(i)) return
    seen.add(i)
    for (const n of Object.values(s.moves[i].next)) visit(n)
  }
  for (const table of [s.starts.air, s.starts.wall]) for (const i of Object.values(table ?? {})) visit(i)
  return seen.has(id)
}

describe('movesets', () => {
  it('explain what is wrong with them', () => {
    const swing = { windup: 6, active: 3, recovery: 10, volumes: [arc()] }
    const make = (moves: Record<string, unknown>, starts: unknown) => () =>
      defineMoveset({ id: 'bad', name: '', about: '', weapon: { type: 'x', length: 1, grip: 'none' }, moves, starts } as never)
    expect(make({ a: { ...swing, next: { light: 'b' } } }, { ground: { light: 'a' } })).toThrow(
      /a\.next\.light leads to "b", which isn't a move\. Moves: a/,
    )
    expect(make({ a: swing, b: swing }, { ground: { light: 'a' } })).toThrow(/b can't be reached/)
    expect(make({ a: { ...swing, windup: 0 } }, { ground: { light: 'a' } })).toThrow(/a\.windup is 0; use a whole number of frames/)
    expect(make({ a: { ...swing, volumes: [] } }, { ground: { light: 'a' } })).toThrow(/a has no volumes/)
    expect(make({ a: { ...swing, volumes: [arc({ frames: [2, 9] })] } }, { ground: { light: 'a' } })).toThrow(
      /active frames 2 to 9, outside 0 to 3/,
    )
    expect(make({ a: { ...swing, charge: { at: 9, max: 20, levels: [] } } }, { ground: { light: 'a' } })).toThrow(
      /charge\.at must be within the windup/,
    )
  })

  it('are all sound, and each has a full kit', () => {
    expect(defaultMovesets).toHaveLength(8)
    for (const s of defaultMovesets) {
      expect(checkMoveset(s)).toEqual([])
      for (const k of ['ground', 'sprint', 'air', 'slide', 'dash', 'wall', 'finisher', 'riposte'] as const)
        expect(s.starts[k], `${s.id} ${k}`).toBeDefined()
      const chain = chainDps(s.moves, s.starts.ground?.light ?? '')
      expect(chain.hits, s.id).toBeGreaterThanOrEqual(3)
      expect(chain.hits, s.id).toBeLessThanOrEqual(5)
      const tags = Object.values(s.moves).flatMap((m) => m.tags)
      if (s.id !== 'bow') expect(tags, s.id).toEqual(expect.arrayContaining(['launcher', 'plunge', 'trip']))
      expect(tags).toEqual(expect.arrayContaining(['finisher', 'riposte']))
    }
  })

  it('keep to the reference timings and to similar strength', () => {
    const dps = defaultMovesets.map((s) => chainDps(s.moves, s.starts.ground?.light ?? '').dps)
    expect(Math.max(...dps) / Math.min(...dps)).toBeLessThan(1.7)
    for (const s of defaultMovesets) {
      const light = s.moves[s.starts.ground?.light ?? '']
      const heavy = s.moves[s.starts.ground?.heavy ?? '']
      expect(light.windup, s.id).toBeLessThanOrEqual(14)
      expect(heavy.windup, s.id).toBeGreaterThan(light.windup)
      expect(heavy.windup, s.id).toBeLessThanOrEqual(22)
    }
  })

  it('report their frame data', () => {
    expect(framesOf(longsword.moves.fall)).toMatchObject({ windup: 7, active: 3, recovery: 14, total: 24, damage: 13, poise: 10 })
    expect(rangeOf(longsword.moves.lance).max).toBeCloseTo(2.85 + 2.8 + 1.8, 6)
    const m = { ...longsword.moves.fall, volumes: [shot('arrow', { count: 3 }), thrust({ hit: { damage: 5 } })] }
    expect(framesOf(m).damage).toBe(13 * 3 + 5)
  })

  it('stretch windups for enemies and keep everything lined up', () => {
    const slow = retime(longsword, 'test-slow', { windup: 3, recovery: 2, damage: 0.5 })
    expect(checkMoveset(slow)).toEqual([])
    const [a, b] = [longsword.moves.cleave, slow.moves.cleave]
    expect(b.windup).toBe(a.windup * 3)
    expect(b.recovery).toBe(a.recovery * 2)
    expect(b.active).toBe(a.active)
    expect(b.hit.damage).toBe(a.hit.damage / 2)
    expect(b.link).toBeGreaterThanOrEqual(b.windup + b.active)
    expect(b.charge?.at).toBe((a.charge?.at ?? 0) * 3)
  })

  it('take exactly as many frames as their data says', async () => {
    const a = await Arena.create()
    for (const s of defaultMovesets) {
      for (const m of Object.values(s.moves)) {
        if (m.plunge) continue
        const up = airborne(s, m.id)
        const e = a.spawn({ weapon: s.id, y: up ? 40 : 0 })
        a.step(up ? 2 : 12)
        a.log.length = 0
        expect(a.combat.attack(e, m.id), `${s.id}/${m.id}`).toBe(true)
        a.until(() => a.f(e).attack === null, 200)
        const tick = (name: 'combat:attack' | 'combat:attackEnd') => a.events(name)[0].tick
        const phase = (p: string) => a.events('combat:phase').find((x) => x.data.phase === p)?.tick ?? Number.NaN
        // Started between steps, so its first step is the next one.
        const start = tick('combat:attack') + 1
        expect(phase('active') - start, `${s.id}/${m.id} windup`).toBe(m.windup)
        expect(phase('recovery') - phase('active'), `${s.id}/${m.id} active`).toBe(m.active)
        expect(tick('combat:attackEnd') - start, `${s.id}/${m.id} total`).toBe(total(m))
        a.game.world.destroy(e)
        a.step()
      }
    }
  }, 30000)

  it('announce phase lengths the animator can trust, at any tempo', async () => {
    const a = await Arena.create()
    const e = a.spawn()
    a.f(e).tempo = 1.25
    a.settle()
    a.combat.attack(e, 'cleave')
    a.until(() => a.f(e).attack === null)
    const { timing } = a.events('combat:attack')[0].data
    const took = a.events('combat:attackEnd')[0].tick - a.events('combat:attack')[0].tick - 1
    expect(timing.windup + timing.active + timing.recovery).toBeCloseTo(took / 60, 1)
  })

  it('land from a plunge and recover on time', async () => {
    const a = await Arena.create()
    for (const s of defaultMovesets.filter((s) => s.starts.air?.heavy && s.moves[s.starts.air.heavy].plunge)) {
      const m = s.moves[s.starts.air?.heavy ?? '']
      const e = a.spawn({ weapon: s.id, y: 6 })
      const foe = a.foe(1, { combatant: { hp: 500, maxHp: 500 } })
      a.step(3)
      a.log.length = 0
      a.hits.length = 0
      a.combat.attack(e, m.id)
      a.until(() => a.f(e).attack === null, 200)
      const landed = a.events('combat:phase').find((x) => x.data.phase === 'recovery')?.tick ?? 0
      expect(a.events('combat:attackEnd')[0].tick - landed, s.id).toBe(m.recovery)
      expect(a.m(e).grounded).toBe(true)
      expect(
        a.hits.some((h) => h.target === foe),
        `${s.id} shockwave`,
      ).toBe(true)
      a.game.world.destroy(e)
      a.game.world.destroy(foe)
      a.step()
    }
  })

  it('hit a target standing in front with every move that swings', async () => {
    const a = await Arena.create()
    for (const s of defaultMovesets) {
      for (const m of Object.values(s.moves)) {
        // Those come down on the target instead, and are tested above.
        if (m.plunge) continue
        const up = airborne(s, m.id)
        const y = up ? 30 : 0
        const e = a.spawn({ weapon: s.id, y })
        const foe = a.foe(Math.min(1.7, rangeOf(m).max * 0.7), {
          y,
          combatant: { hp: 1e4, maxHp: 1e4, poise: 1e4, maxPoise: 1e4, weight: Number.POSITIVE_INFINITY },
        })
        // Hung in midair, so this tests the swing and not who falls faster.
        if (up) a.game.world.remove(foe, Motor)
        if (!up) a.step(12)
        a.hits.length = 0
        a.combat.attack(e, m.id, foe)
        a.step(total(m) + 40)
        const mine = a.hits.filter((h) => h.target === foe)
        expect(mine.length, `${s.id}/${m.id}`).toBeGreaterThan(0)
        // Each part of the move lands once at most.
        const most = m.volumes.reduce((n, v) => n + (v.kind === 'shot' ? v.count : 1), 0)
        expect(mine.length, `${s.id}/${m.id}`).toBeLessThanOrEqual(most)
        a.game.world.destroy(e)
        a.game.world.destroy(foe)
        a.step()
      }
    }
  }, 30000)
})

it('names cuts by where the blade goes', () => {
  expect(cuts.acrossLeft.from).toBeLessThan(cuts.acrossLeft.to)
  expect(cuts.acrossRight.from).toBeGreaterThan(cuts.acrossRight.to)
})
