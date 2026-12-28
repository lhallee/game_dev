import { describe, expect, it } from 'vitest'
import { type CharacterDef, defineFolk, dressFolk, plainFolk } from '../src/index.ts'

const worn = (c: CharacterDef) => (c.outfit ?? []).map((g) => ('apron' in g && g.apron ? 'apron' : g.wear)).join(' ')
const crowd = (n: number, who: Parameters<typeof dressFolk>[2] = {}) => Array.from({ length: n }, (_, i) => dressFolk('plain', i, who))

describe('folk', () => {
  it('gives the same seed the same person', () => {
    expect(dressFolk('plain', 12)).toEqual(dressFolk('plain', 12))
    expect(dressFolk('plain', 12)).not.toEqual(dressFolk('plain', 13))
  })

  it('makes a crowd in which few look alike', () => {
    const all = crowd(40)
    expect(new Set(all.map((c) => c.hair?.color)).size).toBeGreaterThan(6)
    expect(new Set(all.map((c) => JSON.stringify(c.outfit))).size).toBeGreaterThan(35)
    expect(new Set(all.map(worn)).size).toBeGreaterThan(3)
    for (const c of all) expect(worn(c)).not.toBe('')
  })

  it('dresses people for their age and trade, and turns the old gray', () => {
    const light = (c: CharacterDef) => {
      const n = Number.parseInt(String(c.hair?.color).slice(1), 16)
      return ((n >> 16) + ((n >> 8) & 255) + (n & 255)) / 765
    }
    const mean = (l: CharacterDef[]) => l.reduce((s, c) => s + light(c), 0) / l.length
    expect(mean(crowd(30, { age: 76 }))).toBeGreaterThan(mean(crowd(30, { age: 24 })) + 0.2)
    for (const c of crowd(6, { age: 9 })) expect(c.body?.age).toBe(9)
    const smiths = crowd(12, { trade: 'smith' }).map(worn)
    const others = crowd(12, { trade: '' }).map(worn)
    expect(smiths.filter((w) => /apron/.test(w)).length).toBeGreaterThan(others.filter((w) => /apron/.test(w)).length)
  })

  it('says what a new people is missing', () => {
    expect(() => defineFolk({ ...plainFolk, id: 'bare', linen: [] })).toThrow(/linen/)
    expect(() => defineFolk({ ...plainFolk, id: 'picky', outfits: [{ who: (p) => p.age < 14, wear: () => [] }] })).toThrow(/for some/)
    expect(() => dressFolk('nobody', 1)).toThrow(/plain/)
  })
})
