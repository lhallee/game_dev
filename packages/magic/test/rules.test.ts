import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { spellbook } from '../src/book/index.ts'
import { castTime, defineSpell } from '../src/index.ts'
import { spellRules, testWorld } from '../src/testing.ts'

// The default book passes the checks that games run on their own.
spellRules(spellbook)

describe('a ward raised too early', () => {
  it('breaks under a spell that cannot be stopped', async () => {
    const early = defineSpell({
      id: 'test-early',
      name: 'Early',
      element: 'physical',
      school: 'arcane',
      tier: 1,
      about: 'Never raised just in time.',
      cost: {},
      style: { kind: 'instant' },
      aim: { at: 'self' },
      timing: { gather: 0, recover: 0 },
      circle: false,
      deliver: [{ kind: 'ward', radius: 1.7, seconds: 60, perfect: 0, strength: 1e6 }],
    })
    const w = await testWorld([...spellbook, early], { caster: { mana: 1e9, maxMana: 1e9 } })
    const magic = w.game.service('magic')
    const foe = w.mage(0, -30)
    magic.cast(foe, 'test-early', { direction: new Vector3(0, 0, 1) })
    w.game.advance(0.3)
    const seal = magic.spell('ninefold-seal')
    expect(magic.cast(w.hero, seal.id, { point: w.at(foe), direction: new Vector3(0, 0, -1) })).toBe(true)
    w.game.advance(castTime(seal) + 2.2)
    expect(w.data(foe).dead).toBe(true)
  })
})
