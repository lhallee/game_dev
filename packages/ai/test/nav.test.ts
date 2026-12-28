import { Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import '../src/enemies/samples.ts'
import { ability, type Behavior, type Mind } from '../src/index.ts'
import { Arena } from '../src/lab.ts'

// Long simulations. They take seconds alone, and far longer when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

const idle: Behavior = [
  {
    id: 'idle',
    score: 1,
    *run() {
      yield 1
    },
  },
]

/** Someone who does only what the test says. */
function walker(a: Arena, at: [number, number, number], profile = 'human'): Mind {
  const e = a.game.world.spawn(Transform(), Motor({ profile }))
  a.game.service('movement').place(e, ...at)
  return a.ai.add(e, { kind: 'walker', behavior: idle })
}
const go = (a: Arena, me: Mind, to: Vector3, limit = 25) => {
  let result: boolean | null = null
  me.play('go', function* (m) {
    result = (yield* m.goTo(to, { seconds: limit })) === true
  })
  const seconds = a.until(() => result !== null, limit + 2)
  return { ok: result === true, seconds }
}

describe('paths', () => {
  it('go around a wall, and straight through once it has fallen', async () => {
    const a = await Arena.create()
    const remove = a.box([0, 1.5, 0], [12, 3, 0.6])
    const from = new Vector3(0, 0, -4)
    const to = new Vector3(0, 0, 4)
    const around = a.ai.paths.now(from, to, ability())
    expect(around.state).toBe('done')
    expect(around.partial).toBe(false)
    expect(around.points.length).toBeGreaterThan(2)
    expect(Math.max(...around.points.map((p) => Math.abs(p.at.x)))).toBeGreaterThan(6)

    remove()
    a.game.events.emit('world:impact', { at: new Vector3(0, 0, 0), radius: 4, power: 20, element: 'physical' })
    a.run(4)
    const through = a.ai.paths.now(from, to, ability())
    expect(through.points.length).toBe(2)
  })

  it('measure fallen walls once, when the dust has settled', async () => {
    const a = await Arena.create()
    const { grid } = a.ai
    const here = new Vector3(0, 0, 0)
    grid.prepare(here, 5)
    const measured = grid.version
    // A second of rubble coming down, with something new to notice every tick.
    for (let i = 0; i < 60; i++) {
      grid.invalidate(here, 2)
      a.run(1 / 60)
    }
    expect(grid.version).toBe(measured)
    expect(grid.pending).toBeGreaterThan(0)
    a.run(5)
    expect(grid.version).toBeGreaterThan(measured)
    expect(grid.pending).toBe(0)
    // Where it never stops, the map can't wait forever.
    const again = grid.version
    for (let i = 0; i < 480; i++) {
      if (i % 5 === 0) grid.invalidate(here, 2)
      a.run(1 / 60)
    }
    expect(grid.version).toBeGreaterThan(again)
  })

  it('go as near as they can when the goal is sealed off', async () => {
    const a = await Arena.create()
    a.box([0, 1.5, 3], [6, 3, 0.5])
    a.box([0, 1.5, 9], [6, 3, 0.5])
    a.box([-3, 1.5, 6], [0.5, 3, 6.5])
    a.box([3, 1.5, 6], [0.5, 3, 6.5])
    const p = a.ai.paths.now(new Vector3(0, 0, -5), new Vector3(0, 0, 6), ability())
    expect(p.partial).toBe(true)
  })

  it('leave room for wide bodies', async () => {
    const a = await Arena.create()
    // A gap that a person fits through and a giant doesn't.
    a.box([-6, 1.5, 0], [10, 3, 0.6])
    a.box([5.2, 1.5, 0], [8, 3, 0.6])
    const from = new Vector3(0, 0, -5)
    const to = new Vector3(0, 0, 5)
    const slim = a.ai.paths.now(from, to, ability({ radius: 0.35 }))
    const wide = a.ai.paths.now(from, to, ability({ radius: 1.2 }))
    const widest = (p: typeof slim) => Math.max(...p.points.map((x) => Math.abs(x.at.x)))
    expect(widest(slim)).toBeLessThan(3)
    expect(widest(wide)).toBeGreaterThan(8)
  })
})

describe('walking', () => {
  it('reaches a goal behind a wall', async () => {
    const a = await Arena.create()
    a.box([0, 1.5, 0], [10, 3, 0.6])
    const me = walker(a, [0, 0, -4])
    const r = go(a, me, new Vector3(0, 0, 4))
    expect(r.ok).toBe(true)
    expect(me.at.z).toBeGreaterThan(3)
  })

  it('sets off on a long trip from where a short one ended', async () => {
    const a = await Arena.create()
    // Behind three walls, across ground nobody has measured yet.
    a.box([12, 1.5, 0], [0.6, 3, 16])
    a.box([30, 1.5, 6], [0.6, 3, 16])
    a.box([48, 1.5, 0], [0.6, 3, 16])
    const me = walker(a, [0, 0, 0])
    a.run(0.5)
    expect(go(a, me, new Vector3(3, 0, 1)).ok).toBe(true)
    const trip = go(a, me, new Vector3(62, 0, 0), 40)
    expect(trip.ok).toBe(true)
    expect(trip.seconds).toBeLessThan(25)
  })

  it('notices a wall that went up after the ground was measured', async () => {
    const a = await Arena.create()
    const from = new Vector3(0, 0, -4)
    const to = new Vector3(0, 0, 4)
    expect(a.ai.paths.now(from, to, ability()).points.length).toBe(2)
    a.box([0, 1.5, 0], [12, 3, 0.6])
    a.run(1)
    expect(a.ai.paths.now(from, to, ability()).points.length).toBeGreaterThan(2)
  })

  it('finds its way out of a dead end', async () => {
    const a = await Arena.create()
    // A pocket that opens away from the goal.
    a.box([0, 1.5, 3], [8, 3, 0.5])
    a.box([-4, 1.5, 0], [0.5, 3, 6])
    a.box([4, 1.5, 0], [0.5, 3, 6])
    const me = walker(a, [0, 0, 1])
    expect(go(a, me, new Vector3(0, 0, 8), 30).ok).toBe(true)
  })

  it('jumps a gap when there is no other way, and lands on the far side', async () => {
    const a = await Arena.create({ floor: false })
    a.box([0, -1, -6], [8, 2, 10])
    a.box([0, -1, 6], [8, 2, 10])
    const me = walker(a, [0, 0.05, -6], 'human')
    const r = go(a, me, new Vector3(0, 0, 7), 20)
    expect(me.at.y).toBeGreaterThan(-0.5)
    expect(r.ok, me.explain()).toBe(true)
  })

  it('opens a door on the way', async () => {
    const a = await Arena.create()
    a.box([-5, 1.5, 0], [8.8, 3, 0.6])
    a.box([5, 1.5, 0], [8.8, 3, 0.6])
    a.box([0, 1.5, 12], [18.8, 3, 0.6])
    a.box([-9.2, 1.5, 6], [0.6, 3, 12])
    a.box([9.2, 1.5, 6], [0.6, 3, 12])
    const { game, ai } = a
    const door = game.world.spawn(Transform())
    const physics = game.service('physics')
    const leaf = physics.addStatic({ kind: 'box', half: [0.6, 1.5, 0.12] }, new Vector3(0, 1.5, 0), null, { entity: door })
    let open = false
    ai.addDoor({
      at: new Vector3(0, 0, 0),
      radius: 0.6,
      entity: door,
      isOpen: () => open,
      open: () => {
        open = true
        leaf.remove()
      },
    })
    const me = walker(a, [0, 0, -5])
    expect(go(a, me, new Vector3(0, 0, 6), 25).ok, me.explain()).toBe(true)
    expect(open).toBe(true)
  })
})

describe('staying alive', () => {
  it('never walks off a high ledge, whatever it is chasing', async () => {
    const a = await Arena.create({ floor: false })
    // A plateau with a hole in the middle, high above nothing.
    a.box([0, -1, -12], [40, 2, 16])
    a.box([0, -1, 12], [40, 2, 16])
    a.box([-14, -1, 0], [12, 2, 8.2])
    a.box([14, -1, 0], [12, 2, 8.2])
    const hero = a.spawnHero({ at: [0, 0.05, 6] })
    const foes = ['raider', 'bristleback', 'ridge-wolf', 'gnawer', 'raider-archer', 'bulwark'].map((kind, i) =>
      a.ai.spawn(kind, [i * 2 - 5, 0.05, -8], { yaw: Math.PI, how: 'none', target: hero }),
    )
    const motor = a.game.world.need(hero, Motor)
    let t = 0
    // The hero runs along the edges to tempt them over.
    a.run(40, () => {
      t += 1 / 60
      motor.invulnerable = 1
      const p = a.where(hero)
      const goal = [
        [0, 6],
        [16, 6],
        [16, -6],
        [0, -6],
        [-16, -6],
        [-16, 6],
      ][Math.floor(t / 3) % 6]
      motor.intent.move.set(goal[0] - p.x, 0, goal[1] - p.z)
      if (motor.intent.move.length() > 1) motor.intent.move.normalize()
      else motor.intent.move.set(0, 0, 0)
    })
    for (const e of foes) expect(a.where(e).y, `${a.ai.mind(e)?.kind} fell`).toBeGreaterThan(-3)
    expect(a.where(hero).y).toBeGreaterThan(-3)
  })

  it('keeps out of fire', async () => {
    const a = await Arena.create()
    a.ai.addHazard({ at: new Vector3(0, 0, 0), radius: 3, cost: 30 })
    const me = walker(a, [0, 0, -7])
    let inside = 0
    let result: boolean | null = null
    me.play('go', function* (m) {
      result = (yield* m.goTo(new Vector3(0, 0, 7), { seconds: 20 })) === true
    })
    a.until(() => {
      if (Math.hypot(me.at.x, me.at.z) < 2.7) inside++
      return result !== null
    }, 22)
    expect(result).toBe(true)
    expect(inside).toBe(0)
  })
})
