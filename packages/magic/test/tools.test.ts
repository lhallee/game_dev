import { describe, expect, it } from 'vitest'
import { measureSpell } from '../src/balance.ts'
import { spellbook } from '../src/book/index.ts'
import { momentsOf, sceneOf, spellScenes } from '../src/book/scenes.ts'
import { defineSpell, type SpellDef, spellsIn } from '../src/index.ts'
import { brought, pick } from '../tools/brought.ts'

/** Close range, charged, and paid for in something only its game knows. */
const fuse = defineSpell({
  id: 'short-fuse',
  name: 'Short Fuse',
  element: 'fire',
  school: 'ember',
  tier: 1,
  about: 'Thrown by people in a hurry.',
  cost: { cooldown: 2, other: { matches: 1 } },
  style: { kind: 'charge', stages: [0.3, 0.4] },
  aim: { at: 'ground', reach: 7, radius: 2 },
  timing: { gather: 0.15 },
  deliver: [{ kind: 'bolt', speed: 22, gravity: 9, land: { radius: 2, hit: { damage: 22 } } }],
})
const variant = (id: string, change: Partial<SpellDef>) => defineSpell({ ...fuse, id, ...change })

describe("a game's own spells", () => {
  it('are found among whatever a file exports', () => {
    const other = variant('other', {})
    const found = spellsIn({
      fuse,
      spells: [fuse, other],
      default: null,
      name: 'fuse',
      lookalike: { id: 'nope', name: 'Nope' },
      make: () => fuse,
    })
    expect(found).toEqual([fuse, other])
  })

  it('are measured even with a short reach and a cost of their own', async () => {
    const n = await measureSpell(fuse, spellbook)
    expect(n.damage).toBeGreaterThanOrEqual(22)
    expect(n.cast).toBeCloseTo(0.85)
  })

  it('get a view that shows all of them', () => {
    const all = [
      fuse,
      variant('nova', { aim: { at: 'self', radius: 6 } }),
      variant('hex', { aim: { at: 'target', reach: 30, radius: 2 } }),
      variant('dart', { aim: { at: 'direction', reach: 50 }, style: { kind: 'instant' } }),
      variant('doom', { tier: 3, aim: { at: 'ground', reach: 80, radius: 20 }, style: { kind: 'ritual', stages: [1, 1] } }),
      variant('well', { aim: { at: 'ground', reach: 40, radius: 5 }, style: { kind: 'channel', seconds: 9 } }),
    ]
    for (const s of all) {
      const c = sceneOf(s)
      expect(
        [...c.aim, ...c.from, ...c.at, c.peak, c.linger].every((n) => Number.isFinite(n)),
        s.id,
      ).toBe(true)
      // The caster stands at (0, 9). Whatever they aim at has to be within reach.
      if (s.aim.reach) expect(Math.hypot(c.aim[0], c.aim[1] - 9), s.id).toBeLessThanOrEqual(s.aim.reach + 0.1)
      const [center, r] = [s.aim.at === 'self' ? 9 : c.aim[1], s.aim.radius ?? 2]
      const away = Math.hypot(c.from[0] - c.aim[0], c.from[2] - center)
      expect(away, `${s.id} is filmed from inside it`).toBeGreaterThan(r)
      expect(r / away, `${s.id} is a speck`).toBeGreaterThan(0.05)
      const when = momentsOf(s, c)
      expect(when.hold < when.release && when.release < when.peak && when.peak < when.linger, s.id).toBe(true)
    }
    // A scene made by hand wins.
    spellScenes.nova = { aim: [0, 0], from: [1, 2, 3], at: [0, 1, 9], peak: 0.5, linger: 2 }
    expect(sceneOf(all[1])).toBe(spellScenes.nova)
    delete spellScenes.nova
  })

  it('are told apart from the default book, and mistakes say what to do', async () => {
    for (const s of spellbook) expect(spellScenes[s.id], s.id).toBeDefined()
    expect(await brought()).toEqual([])
    await expect(brought('games/nowhere/spells.ts')).rejects.toThrow('paths from the root of the repo')
    // This file exports spells, but only ones that every game has.
    await expect(brought('packages/magic/src/book/tide.ts')).rejects.toThrow('exports no spells')
    expect(pick(['tidecall', 'short-fuse'], [fuse]).map((s) => s.id)).toEqual(['tidecall', 'short-fuse'])
    expect(() => pick(['short-fuze'], [fuse])).toThrow('Pick from: short-fuse')
  })
})
