import { MemoryStorage, SaveManager, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { ElementGrid, GroundMemory } from '../src/index.ts'
import { testWorld } from './world.ts'

const grass = () => ({ height: 0, fuel: 0.7, water: false })
const still = new Vector3()

function ground() {
  const grid = new ElementGrid(undefined, grass)
  let now = 0
  const memory = new GroundMemory(grid, () => now)
  const go = (x: number, z = 0, seconds = 0) => {
    grid.field._update(x, z, still)
    memory.update()
    for (let i = 0; i < seconds * 60; i++) {
      now += 1 / 60
      grid.update()
      memory.update()
    }
  }
  return { grid, memory, go, wait: (s: number) => void (now += s) }
}

describe('ground memory', () => {
  it('keeps scars when you walk away and come back', () => {
    const { grid, go } = ground()
    go(0)
    grid.add(0, 0, 6, { char: 1 })
    const before = grid.sum(0, 0, 8, 'char')
    go(0, 0, 5)
    go(400)
    expect(grid.get(0, 0, 'char')).toBe(0)
    go(0)
    expect(grid.sum(0, 0, 8, 'char')).toBeGreaterThan(before * 0.85)
    expect(grid.sum(0, 0, 8, 'char')).toBeLessThan(before * 1.15)
    // And there's nothing left to burn there.
    expect(grid.get(0, 0, 'fuel')).toBeLessThan(0.15)
  })

  it('lets ice melt while nobody watches, but not scorched earth', () => {
    const { grid, go, wait } = ground()
    grid.climate.warmth = 0.3
    go(0)
    grid.add(0, 0, 5, { frost: 1 })
    grid.add(20, 0, 5, { char: 1 })
    go(0, 0, 4.5)
    go(400)
    wait(600)
    go(0)
    expect(grid.sum(0, 0, 8, 'frost')).toBe(0)
    expect(grid.get(20, 0, 'char')).toBeGreaterThan(0.7)
  })

  it('remembers changes far outside the area being simulated', () => {
    const { grid, memory, go } = ground()
    go(0)
    memory.paint(300, 40, 10, { char: 0.9 })
    go(300, 40)
    expect(grid.get(300, 40, 'char')).toBeGreaterThan(0.6)
  })

  it('goes into the save file and stays small', () => {
    const a = ground()
    a.go(0)
    a.grid.add(10, 10, 12, { char: 0.8 })
    a.grid.add(-20, 5, 8, { growth: 0.9 })
    const storage = new MemoryStorage()
    const saves = new SaveManager('t', storage)
    saves.register(a.memory)
    saves.save('one')
    expect((storage.get('gf:t:save:one') as string).length).toBeLessThan(6000)

    const b = ground()
    b.go(0)
    b.grid.add(0, 0, 20, { char: 1 })
    const again = new SaveManager('t', storage)
    again.register(b.memory)
    expect(again.load('one')).toBe(true)
    b.go(0)
    expect(b.grid.get(10, 10, 'char')).toBeCloseTo(a.grid.get(10, 10, 'char'), 0)
    expect(b.grid.get(-20, 5, 'growth')).toBeGreaterThan(0.6)
    expect(b.grid.get(0, -15, 'char')).toBeLessThan(0.1)
    again.reset()
    expect(b.grid.sum(0, 0, 60, 'char')).toBe(0)
  })
})

describe('standing in it', () => {
  it('burning ground hurts everyone, and credits whoever lit it', async () => {
    const w = await testWorld()
    const magic = w.game.service('magic')
    const foe = w.foe(5, 0)
    const friend = w.mage(5, 1, 'heroes')
    w.game.advance(0.05)
    magic.paint(5, 0, 4, { heat: 1 }, w.hero)
    w.game.advance(1.2)
    expect(w.data(foe).hp).toBeLessThan(200)
    expect(w.data(friend).hp).toBeLessThan(200)
    expect(w.combat.hits.find((h) => h.target === foe)?.attacker).toBe(w.hero)
    // Setting your own friend on fire is an accident, not an attack.
    expect(w.combat.hits.find((h) => h.target === friend)?.attacker).toBeNull()
    expect(w.data(w.hero).hp).toBe(200)
  })

  it('lightning reaches everyone standing in the same puddle, and nobody on dry land', async () => {
    const w = await testWorld()
    const magic = w.game.service('magic')
    const near = w.foe(4, 0)
    const far = w.foe(11, 0)
    const dry = w.foe(4, 12)
    w.game.advance(0.05)
    for (let x = 2; x <= 12; x += 1.5) magic.paint(x, 0, 2, { wet: 1 })
    magic.shock(new Vector3(3, 0, 0), 1, 20, w.hero)
    w.game.advance(0.6)
    expect(w.data(near).hp).toBeLessThan(200)
    expect(w.data(far).hp).toBeLessThan(200)
    expect(w.data(dry).hp).toBe(200)
  })

  it('ice keeps you sliding, and roots slow you down', async () => {
    const w = await testWorld()
    const magic = w.game.service('magic')
    const e = w.foe(4, 0)
    const m = w.game.world.add(e, Motor({ grounded: true, mode: 'ground' }))
    w.game.advance(0.05)
    magic.paint(4, 0, 5, { frost: 1 })
    w.game.advance(0.05)
    expect(magic.contact.footing(e).slip).toBeGreaterThan(0.4)
    magic.elements.add(4, 0, 6, { frost: -1 })
    magic.paint(4, 0, 5, { growth: 1 })
    w.game.advance(0.2)
    expect(magic.contact.footing(e)).toMatchObject({ slip: 0 })
    expect(magic.contact.footing(e).slow).toBeLessThan(0.7)
    void m
    w.game.world.need(e, Transform)
  })
})
