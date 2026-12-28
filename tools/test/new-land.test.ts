import { stripTypeScriptTypes } from 'node:module'
import { describe, expect, it } from 'vitest'
import { Climate } from '../../packages/world/src/geo/index.ts'
import { DRY, type LandTile } from '../../packages/world/src/source.ts'
import { type NewLand, seaFor, worldFile } from '../lib/new-land.ts'

const land = (o: Partial<NewLand> = {}, packs: { id: string }[] = []) =>
  ({
    setup: { places: [{ name: 'Svolvær', lat: 68.234, lon: 14.568 }], era: { year: 1890, packs } },
    title: 'Lofoten, Norway',
    name: 'lofoten',
    date: { year: 1890, month: 9, day: 10, calendar: 'gregorian' },
    hour: 8,
    facing: 120,
    houses: 'plank-house',
    guessed: true,
    sea: null,
    spots: Object.fromEntries(['village', 'road', 'hill'].map((k) => [k, { at: { lat: 68.2, lon: 14.5 }, about: `The ${k}.` }])),
    ...o,
  }) as unknown as NewLand

describe('the world file of a new game', () => {
  it('is valid code, whatever is known about the place', () => {
    for (const file of [
      worldFile(land(), false),
      worldFile(land({ guessed: false, sea: 'coastal' }), true),
      worldFile(land({ date: { year: 1666, month: 12, day: 1, calendar: 'julian' } }, [{ id: 'a-town' }]), true),
    ]) {
      expect(() => stripTypeScriptTypes(file)).not.toThrow()
      expect(file).toContain("towns: { style: 'plank-house' }")
      expect(file).toContain("roads: [{ id: 'old-road'")
      expect(file).not.toMatch(/undefined|\$\{|\bl\./)
    }
    expect(worldFile(land({ sea: 'coastal' }), false)).toContain("water: { sea: 'coastal' }")
    expect(worldFile(land({ sea: 'sea' }), false)).not.toContain('water:')
  })

  it('guesses what the sea looks like', async () => {
    const climate = await Climate.load()
    /** Half sea, half land of one height. */
    const coast = (height: number) => {
      const wet = (i: number) => i % 2 === 0
      return {
        heights: Float32Array.from({ length: 100 }, (_, i) => (wet(i) ? -10 : height)),
        water: Float32Array.from({ length: 100 }, (_, i) => (wet(i) ? 0 : DRY)),
      } as unknown as LandTile
    }
    const year = (lat: number, lon: number) => climate.year(lat, lon, 10)
    expect(seaFor(year(53.5, 8), coast(4)), 'the North Sea').toBe('coastal')
    expect(seaFor(year(62.1, 7.1), coast(600)), 'a fjord').toBe('sea')
    expect(seaFor(year(36.4, 25.4), coast(60)), 'the Aegean').toBe('sea')
    expect(seaFor(year(4.2, 73.5), coast(1)), 'the Maldives').toBe('tropical')
    const inland = { ...coast(200), water: new Float32Array(100).fill(DRY) }
    expect(seaFor(year(47, 8), inland)).toBeNull()
  })
})
