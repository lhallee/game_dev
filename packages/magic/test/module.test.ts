import { Game, MemoryStorage } from '@gf/core'
import { describe, expect, it } from 'vitest'
import { spellbook } from '../src/book/index.ts'
import { defineSpell, type MagicOptions, magicModule } from '../src/index.ts'

const mine = defineSpell({
  id: 'quiet-word',
  name: 'Quiet Word',
  element: 'physical',
  school: 'arcane',
  tier: 1,
  about: 'For tests.',
  cost: { mana: 1 },
  style: { kind: 'instant' },
  aim: { at: 'self' },
  timing: { gather: 0.1 },
  on: { release() {} },
})

async function magicWith(o: MagicOptions) {
  const game = new Game({ id: 'module-test', storage: new MemoryStorage() })
  await game.use(magicModule(o))
  return game.service('magic')
}
const ids = async (o: MagicOptions) => [...(await magicWith(o)).book.keys()]

describe('the book a game asks for', () => {
  it('is the whole default book unless the game lists its own', async () => {
    expect(await ids({})).toEqual(spellbook.map((s) => s.id))
    expect(await ids({ bare: true })).toEqual([])
    expect(await ids({ spells: [] })).toEqual([])
    expect(await ids({ spells: ['stillwater', mine] })).toEqual(['stillwater', 'quiet-word'])
    expect(await ids({ spells: [...spellbook, mine] })).toHaveLength(spellbook.length + 1)
  })

  it('names the spells there are when one is misspelled', async () => {
    await expect(magicWith({ spells: ['still-water'] })).rejects.toThrow(/no spell named "still-water".*stillwater/)
  })

  it('prepares each spell once, and only when there is a screen', async () => {
    const calls: string[] = []
    const noted = (id: string) => ({ ...mine, id, prepare: () => void calls.push(id) })
    const magic = await magicWith({ spells: [noted('one'), noted('two')] })
    expect(calls).toEqual([])
    magic.game.provide('render', {} as never)
    await magic.prepare()
    await magic.prepare()
    expect(calls).toEqual(['one', 'two'])
    // Learned during play: prepare it behind the next loading screen.
    magic.define(noted('three'))
    await magic.prepare()
    expect(calls).toEqual(['one', 'two', 'three'])
  })
})
