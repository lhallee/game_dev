import { type HitEvent, hitSpec } from '@gf/combat'
import { at } from '@gf/core'
import { Breakable, towerPlan } from '@gf/physics'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { castBody, castTime, GreatTree, type Grove, RootBridge, type Tree } from '../src/index.ts'
import { realWorld, until } from './world.ts'

/** Trees that only keep notes. */
function grove(trees: Tree[]) {
  const felled: { tree: Tree; toward: { x: number; z: number } }[] = []
  const burns: { x: number; z: number; amount: number }[] = []
  let regrown = 0
  const g: Grove = {
    near: (x, z, r) =>
      trees
        .filter((t) => !felled.some((f) => f.tree === t) && Math.hypot(t.position.x - x, t.position.z - z) < r)
        .sort((a, b) => Math.hypot(a.position.x - x, a.position.z - z) - Math.hypot(b.position.x - x, b.position.z - z)),
    fell: (tree, toward) => void felled.push({ tree, toward }),
    burn: (x, z, _r, amount) => void burns.push({ x, z, amount }),
    regrow() {
      regrown++
    },
  }
  return { g, felled, burns, regrown: () => regrown }
}
const tree = (x: number, z: number, height = 14, girth = 0.3): Tree => ({ position: new Vector3(x, 0, z), height, girth })

// Real physics on a busy machine can take a while.
describe('trees', { timeout: 60_000 }, () => {
  it('fall to a cut that passes through them, and nowhere else', async () => {
    const w = await realWorld()
    const ahead = [tree(-6, -20), tree(0, -34), tree(9, -48)]
    const behind = tree(0, 12)
    const shrub = tree(2, -26, 0.4)
    const { g, felled } = grove([...ahead, behind, shrub])
    w.magic.trees = g
    w.magic.cast(w.hero, 'horizon-cut', { point: new Vector3(0, 1.3, -40), direction: new Vector3(0, 0, -1) })
    w.game.advance(4)
    expect(felled.map((f) => f.tree).sort((a, b) => b.position.z - a.position.z)).toEqual(ahead)
    w.game.dispose()
  })

  it('catch fire from the grass, once for each place', async () => {
    const w = await realWorld()
    const { g, burns } = grove([tree(0, -10)])
    w.magic.trees = g
    w.magic.paint(0, -10, 5, { heat: 1 })
    w.game.advance(8)
    expect(burns.length).toBeGreaterThan(0)
    const near = burns.filter((b) => Math.hypot(b.x, b.z + 10) < 6)
    expect(near.length).toBeGreaterThan(0)
    expect(near.length).toBeLessThan(12)
    w.game.dispose()
  })

  it('are torn up by a storm unless they are old, and come back when mended', async () => {
    const w = await realWorld()
    const [young, old] = [tree(0, -14, 9, 0.16), tree(1.5, -14, 22, 0.7)]
    const { g, felled, regrown } = grove([young, old])
    w.magic.trees = g
    w.magic.cast(w.hero, 'wandering-gale', { point: new Vector3(0, 0, -14), direction: new Vector3(0, 0, -1) })
    w.game.advance(7)
    expect(felled.map((f) => f.tree)).toEqual([young])
    w.magic.clear()
    w.magic.cast(w.hero, 'mendsong', { point: new Vector3(0, 0, -14), direction: new Vector3(0, 0, -1) })
    w.game.advance(9)
    expect(regrown()).toBe(1)
    w.game.dispose()
  })
})

describe('spells that answer the world', { timeout: 60_000 }, () => {
  it('Fall Upward lifts everyone inside and brings them down together', async () => {
    const w = await realWorld()
    const foes = [w.spawn(0, -14, 'foe'), w.spawn(4, -17, 'foe'), w.spawn(-3, -11, 'foe')]
    const outside = w.spawn(0, -30, 'foe')
    w.game.advance(0.2)
    const spell = w.magic.spell('fall-upward')
    w.magic.cast(w.hero, 'fall-upward', { point: new Vector3(0, 0, -14), direction: new Vector3(0, 0, -1) })
    let top = 0
    let slammed = 0
    const landed: number[] = []
    w.game.events.on('combat:hit', (h) => {
      if (h.damage < 20) return
      slammed++
      landed.push(w.pos(h.target).y)
    })
    for (let t = 0; t < castTime(spell) + 5; t += 0.05) {
      w.game.advance(0.05)
      top = Math.max(top, w.pos(foes[0]).y)
    }
    expect(top).toBeGreaterThan(4)
    expect(slammed).toBeGreaterThanOrEqual(3)
    // They are on the ground when the blow lands, not hanging in the air.
    for (const y of landed) expect(y).toBeLessThan(2.5)
    expect(w.pos(outside).y).toBeLessThan(0.5)
    expect(w.c(outside).hp).toBe(5000)
    for (const f of foes) expect(w.pos(f).y).toBeLessThan(1)
    w.game.dispose()
  })

  it('an imbued weapon spends its blows, and each one leaps to others', async () => {
    const w = await realWorld()
    const first = w.spawn(0, -1.8, 'foe')
    const second = w.spawn(3, -4, 'foe')
    const lit: number[] = []
    w.game.events.on('magic:imbue', (i) => void lit.push(i.seconds))
    w.magic.cast(w.hero, 'borrowed-thunder')
    w.game.advance(0.6)
    expect(lit[0]).toBeGreaterThan(5)
    const hits: HitEvent[] = []
    w.game.events.on('combat:hit', (h) => void hits.push(h))
    const swing = () => {
      w.combat.strike(first, hitSpec({ damage: 10, tags: ['melee'] }), {
        attacker: w.hero,
        at: w.pos(first).clone(),
        direction: new Vector3(0, 0, -1),
      })
      w.game.advance(0.4)
    }
    swing()
    expect(hits.some((h) => h.target === first && h.spec.tags.includes('imbue'))).toBe(true)
    expect(hits.some((h) => h.target === second && h.spec.tags.includes('imbue'))).toBe(true)
    for (let i = 0; i < 6; i++) swing()
    hits.length = 0
    swing()
    expect(hits.filter((h) => h.spec.tags.includes('imbue'))).toEqual([])
    expect(lit.at(-1)).toBe(0)
    w.game.dispose()
  })

  it('Mendsong puts a broken tower back together', async () => {
    const w = await realWorld()
    const e = w.game.world.spawn(at(0, 0, -16), Breakable({ plan: towerPlan({ radius: 2, height: 5, seed: 4 }), id: 'tower', seed: 3 }))
    w.game.advance(0.2)
    const tower = w.game.world.need(e, Breakable).structure
    if (!tower) throw new Error('The tower was never built')
    expect(tower.standing).toBe(1)
    w.game.events.emit('world:impact', { at: new Vector3(0, 2, -14.2), radius: 2, power: 26, element: 'physical' })
    w.game.advance(1.5)
    expect(tower.standing).toBeLessThan(0.97)
    w.magic.cast(w.hero, 'mendsong', { point: new Vector3(0, 0, -16), direction: new Vector3(0, 0, -1) })
    expect(until(w.game, 12, () => tower.standing > 0.999)).toBe(true)
    w.game.dispose()
  })

  it('Thousand-Year Acorn leaves a tree that blocks the way, shelters its own, and burns', async () => {
    const w = await realWorld()
    const foe = w.spawn(2, -20, 'foe')
    const friend = w.spawn(0, -8, 'hero')
    w.game.advance(0.2)
    w.c(friend).hp = 100
    const point = new Vector3(0, 0, -20)
    let top = 0
    let bound = 0
    w.magic.cast(w.hero, 'thousand-year-acorn', { point, direction: new Vector3(0, 0, -1) })
    w.game.advance(castTime(w.magic.spell('thousand-year-acorn')))
    // It grows where it was thrown, wherever the caster looks since.
    w.magic.aim(w.hero, { point: new Vector3(30, 0, -20) })
    for (let t = 0; t < 4; t += 0.1) {
      w.game.advance(0.1)
      top = Math.max(top, w.pos(foe).y)
      bound = Math.max(bound, w.magic.boundFor(foe))
    }
    const trees = w.magic.grown.filter((g) => g instanceof GreatTree)
    const [great] = trees.filter((t) => t.scale === 1)
    expect(great.at.distanceTo(point)).toBeLessThan(0.5)
    expect(trees.length).toBeGreaterThan(5)
    expect(top).toBeGreaterThan(3)
    expect(bound).toBeGreaterThan(0.5)
    expect(w.c(foe).hp).toBeLessThan(4900)
    expect(w.magic.elements.get(0, -26, 'growth')).toBeGreaterThan(0.4)

    // The trunk is solid.
    const wall = w.game.service('physics').raycast(new Vector3(0, 5, -8), new Vector3(0, 0, -1), 20)
    expect(wall?.distance).toBeGreaterThan(8)
    expect(wall?.distance).toBeLessThan(11.5)
    w.game.advance(4)
    expect(w.c(friend).hp).toBeGreaterThan(110)

    w.magic.paint(0, -16.5, 3, { heat: 1 })
    expect(until(w.game, 14, () => great.done)).toBe(true)
    w.game.dispose()
  })

  it('Root Bridge carries weight, lights the way, and goes dark as it burns', async () => {
    const w = await realWorld()
    const physics = w.game.service('physics')
    const middle = () => physics.raycast(new Vector3(0, 9, -17), new Vector3(0, -1, 0), 20)?.point.y ?? 0
    // Everything else the spell shows ends by itself.
    const lamps = () =>
      w.magic.vfx.active.filter((f) => f.palette === 'gold' && f.seconds === Number.POSITIVE_INFINITY && !f.stopping).length
    w.magic.cast(w.hero, 'root-bridge', { point: new Vector3(0, 0, -32), direction: new Vector3(0, 0, -1) })
    w.game.advance(castTime(w.magic.spell('root-bridge')) + 0.5)
    const [bridge] = w.magic.grown.filter((g) => g instanceof RootBridge)
    const early = lamps()
    expect(until(w.game, 4, () => bridge.near(new Vector3(0, 0, -32)) < 2 && middle() > 1)).toBe(true)
    w.game.advance(bridge.takes)
    expect(lamps()).toBeGreaterThan(early)
    expect(lamps()).toBeLessThan(6)

    w.magic.paint(0, -3, 3, { heat: 1 })
    expect(until(w.game, 14, () => bridge.done)).toBe(true)
    expect(lamps()).toBe(0)
    expect(middle()).toBeLessThan(0.1)
    w.game.dispose()
  })

  it('a great cut brings the tree down, away from whoever cut it', async () => {
    const w = await realWorld()
    const tree = w.magic.tree(w.hero, new Vector3(0, 0, -30), { takes: 0.5 })
    w.game.advance(1)
    const thuds: Vector3[] = []
    w.game.events.on('world:impact', (i) => void thuds.push(i.at.clone()))
    w.magic.cast(w.hero, 'horizon-cut', { point: new Vector3(0, 1.3, -40), direction: new Vector3(0, 0, -1) })
    expect(until(w.game, 16, () => tree.done)).toBe(true)
    expect(Math.min(...thuds.map((p) => p.z))).toBeLessThan(-55)
    w.game.dispose()
  })
})

describe('the caster’s body', { timeout: 60_000 }, () => {
  const clips: Record<string, { length: number; release?: number }> = {
    'cast-gather': { length: 1 },
    'cast-hold': { length: 1 },
    'cast-point': { length: 0.6, release: 0.13 },
    'cast-sky': { length: 1.4, release: 0.72 },
    'cast-ward': { length: 0.5 },
  }

  it('starts the release clip early, so it goes off on the right frame', async () => {
    const w = await realWorld()
    const spell = w.magic.spell('fall-upward')
    w.magic.cast(w.hero, spell.id, { point: new Vector3(0, 0, -14) })
    let before = -1
    let after = -1
    w.game.events.on('magic:cast', (m) => {
      if (m.phase === 'release') after = castBody(w.magic, w.hero, (n) => clips[n] ?? null)?.time ?? -1
    })
    const seen: string[] = []
    while (after < 0) {
      const cue = castBody(w.magic, w.hero, (n) => clips[n] ?? null)
      if (!cue) throw new Error('The body stopped casting')
      if (seen.at(-1) !== cue.clip) seen.push(cue.clip)
      before = cue.time
      w.game.advance(1 / 60)
    }
    expect(seen.at(-1)).toBe('cast-sky')
    expect(before).toBeCloseTo(0.72, 1)
    expect(after).toBeCloseTo(0.72, 1)
    w.game.dispose()
  })

  it('uses the free hand when the other holds a weapon', async () => {
    const w = await realWorld()
    w.magic.cast(w.hero, 'stillwater', { point: new Vector3(0, 0, -14) })
    w.game.advance(0.05)
    expect(castBody(w.magic, w.hero, (n) => clips[n] ?? null, 'weapon')?.clip).toMatch(/~$/)
    w.game.dispose()
  })
})
