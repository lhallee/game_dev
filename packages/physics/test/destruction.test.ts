import { at, Game, type GameEvents, MemoryStorage, Transform } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  Body,
  Breakable,
  blueprint,
  type Cluster,
  type DestructionService,
  destructionModule,
  housePlan,
  Layer,
  materialStrength,
  physicsModule,
  type Structure,
  type StructureNode,
  type StructurePlan,
  towerPlan,
  wallPlan,
} from '../src/index.ts'

const GRAVITY = 13.5
const STEP = 1 / 60

async function start(quality: 'low' | 'medium' | 'high' = 'low') {
  const game = new Game({ id: 't', storage: new MemoryStorage() })
  await game.use(physicsModule(), destructionModule({ quality }))
  game
    .service('physics')
    .addStatic({ kind: 'box', half: [200, 1, 200] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain, surface: 'earth' })
  const d = game.service('destruction')
  const heard = <K extends keyof GameEvents>(name: K) => {
    const list: GameEvents[K][] = []
    game.events.on(name, (e) => list.push(e))
    return list
  }
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      game.advance(STEP)
      each?.()
    }
  }
  /** Run until something is true, for at most so many seconds. */
  const until = (seconds: number, done: () => boolean) => {
    for (let t = 0; t < seconds && !done(); t += 0.25) run(0.25)
  }
  const hit = (
    x: number,
    y: number,
    z: number,
    radius: number,
    power: number,
    element: GameEvents['world:impact']['element'] = 'physical',
    direction?: Vector3,
  ) => game.events.emit('world:impact', { at: new Vector3(x, y, z), radius, power, element, direction })
  return { game, d, heard, run, until, hit }
}
// Plans are shared, as they are in a town.
const tower = towerPlan({ seed: 5, height: 7, radius: 1.7 })
const house = housePlan({ seed: 1 })
const place = (d: DestructionService, plan: StructurePlan, id = '') => d.add({ plan, position: new Vector3(0, 0, 0), seed: 3, id })
const live = (s: Structure) => s.nodes.filter((n) => n.state !== 'gone' && n.state !== 'split')
const speedOf = (c: Cluster) => Math.max(...c.nodes.map((n) => c.velocityAt(n.position, new Vector3()).length()))

/** Lowest corner of a part, in world space. */
function lowest(n: StructureNode): Vector3 {
  const best = new Vector3(0, Infinity, 0)
  const p = new Vector3()
  for (const f of n.solid.faces)
    for (let i = 0; i < f.loop.length; i += 3) {
      p.set(f.loop[i], f.loop[i + 1], f.loop[i + 2])
        .sub(n.center)
        .applyQuaternion(n.quaternion)
        .add(n.position)
      if (p.y < best.y) best.copy(p)
    }
  return best
}

describe('standing', () => {
  it.each([
    ['tower', tower],
    ['roofed tower', towerPlan({ seed: 2, top: 'roof', height: 7, radius: 1.8 })],
    ['thatched house', housePlan({ seed: 1, roof: 'thatch' })],
    ['tiled house', housePlan({ seed: 4, roof: 'tile' })],
    ['wall', wallPlan()],
  ])('an intact %s carries its own weight', async (_name, plan) => {
    const { d, run, hit } = await start()
    const s = place(d, plan)
    run(0.5)
    expect(s.active).toBe(false)
    // Too soft to break anything, but it wakes the building and starts the load check.
    hit(0, 2, 0, 12, 0.5)
    const n = s.nodes[s.nodes.length >> 1]
    const [bond] = n.bonds
    bond.health = 0.9
    s.dirty = true
    d.impact({ at: n.position.clone(), radius: 0.5, power: 0.9, element: 'physical' })
    run(1.2)
    expect(s.active).toBe(true)
    expect(s.standing).toBe(1)
    expect(d.stats().bodies).toBe(0)
  })

  it('spreads weight: the bottom of a tower carries more than the top', () => {
    const b = blueprint(tower)
    b.finish()
    const press = (low: number, high: number) => {
      let most = 0
      b.bonds.forEach((_, j) => {
        const c = b.contacts[j]
        if (c.y > low && c.y < high && Math.abs(c.ny) > 0.9) most = Math.max(most, b.stress.strain(j, 1e6, 1e6, 1e6))
      })
      return most
    }
    expect(press(0, 1.5)).toBeGreaterThan(press(4.5, 6.2) * 1.8)
  })
})

describe('collision', () => {
  it('is shared by neighbors until something happens to them, and still tells pieces apart', async () => {
    const { game, d, run, hit } = await start()
    const physics = game.service('physics')
    const s = place(d, house)
    const { blocks, blockOf } = s.blueprint
    expect(blocks.flatMap((b) => b.pieces).sort((a, b) => a - b)).toEqual(s.plan.pieces.map((_, i) => i))
    expect(physics.world.colliders.len()).toBe(blocks.length + 1)
    expect(blocks.length).toBeLessThan(s.plan.pieces.length / 12)
    // Looking in from all around, a ray reports the piece whose surface it met.
    let seen = 0
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4
      const from = new Vector3(Math.cos(a) * 14, 0.4 + (i % 12) * 0.35, Math.sin(a) * 14)
      const h = physics.raycast(from, new Vector3(-Math.cos(a), 0, -Math.sin(a)), 20)
      if (!h || h.part < 0) continue
      seen++
      const piece = s.plan.pieces[h.part]
      expect(h.surface).toBe(piece.material)
      const local = s
        .toLocal(h.point)
        .sub(new Vector3().fromArray(piece.position))
        .applyQuaternion(new Quaternion().fromArray(piece.quaternion).invert())
      const off = Math.max(...s.blueprint.solids[h.part].faces.map((f) => local.x * f.nx + local.y * f.ny + local.z * f.nz - f.d))
      expect(Math.abs(off)).toBeLessThan(2e-3)
      const swept = physics.sphereCast(from, 0.1, new Vector3(-Math.cos(a), 0, -Math.sin(a)), 20)
      expect(s.plan.pieces[swept?.part ?? -1]?.material).toBe(swept?.surface)
    }
    expect(seen).toBeGreaterThan(40)
    // A hole in one corner leaves the blocks on the far side alone.
    hit(2.4, 1, 2, 1.2, 30)
    run(0.5)
    expect(s.standing).toBeLessThan(1)
    const whole = s.blocks.filter(Boolean).length
    expect(whole).toBeGreaterThan(1)
    expect(whole).toBeLessThan(blocks.length)
    // Every piece still standing is solid, one way or the other.
    for (const n of s.nodes)
      if (n.state === 'home') expect(Boolean(s.colliders[n.id]) || Boolean(!n.parent && s.blocks[blockOf[n.piece]])).toBe(true)
  })
})

describe('coming down', () => {
  it('leaves nothing hanging in the air once its support is cut', async () => {
    const { game, d, run, until } = await start()
    const s = place(d, towerPlan({ seed: 5, height: 5.6, radius: 1.6 }))
    run(0.2)
    d.cut(new Vector3(0, 1.9, 0), new Vector3(0.3, 1, 0), 10)
    run(2)
    until(9, () => d.stats().bodies < 4)
    expect(s.standing).toBeLessThan(0.6)
    expect(d.stats().bodies).toBeLessThan(6)
    const physics = game.service('physics')
    let floating = 0
    const down = new Vector3(0, -1, 0)
    for (const n of live(s)) {
      if (n.state !== 'settled') continue
      const c = n.cluster as Cluster
      // Something within reach below any corner of the slab it belongs to.
      const held = c.nodes.some((m) => {
        const foot = lowest(m)
        const own = (_e: unknown, col: object) => !c.nodes.some((k) => s.colliders[k.id] === col)
        return physics.raycast(foot.setY(foot.y + 0.05), down, 0.4, { layers: 0xffff, accept: own }) !== null
      })
      if (!held) floating++
    }
    // A few lean on something with an edge that this simple test can't see.
    expect(floating).toBeLessThan(d.stats().rubble * 0.06)
  })

  it('never gains energy by falling', async () => {
    const { d, run } = await start()
    const s = place(d, tower)
    run(0.2)
    d.cut(new Vector3(0, 2, 0), new Vector3(0, 1, 0), 10, { slide: 1 })
    const energy = () => {
      let e = 0
      for (const n of live(s)) e += n.mass * GRAVITY * n.position.y
      for (const c of d.clusters) e += 0.5 * c.mass * c.velocity.lengthSq()
      return e
    }
    const first = energy()
    let most = 0
    let fastest = 0
    run(4, () => {
      most = Math.max(most, energy())
      for (const c of d.clusters) fastest = Math.max(fastest, speedOf(c))
    })
    expect(most).toBeLessThan(first * 1.02)
    // Free fall from the top reaches 16 m/s. Chips may leave a crash a little faster.
    expect(fastest).toBeLessThan(26)
  })

  it('throws nothing faster than the blow that broke it', async () => {
    const { d, run, hit } = await start()
    place(d, tower)
    run(0.2)
    hit(1.6, 1.6, 0, 3, 40)
    let fastest = 0
    run(1.5, () => {
      for (const c of d.clusters) fastest = Math.max(fastest, speedOf(c))
    })
    expect(fastest).toBeGreaterThan(12)
    expect(fastest).toBeLessThan(62)
  })

  it('brings down a tower that has lost its base, and says so', async () => {
    const { d, run, until, hit, heard } = await start()
    const s = place(d, tower)
    const ruined = heard('structure:ruined')
    const broke = heard('structure:break')
    run(0.2)
    hit(1.3, 1, 0.4, 3.4, 50)
    run(1)
    const top = () => Math.max(...live(s).map((n) => n.position.y))
    until(9, () => ruined.length > 0 && top() < 4)
    run(0.5)
    expect(s.standing).toBeLessThan(0.35)
    expect(ruined).toHaveLength(1)
    expect(broke.length).toBeGreaterThan(2)
    // The tallest thing left is a heap, not a tower.
    expect(top()).toBeLessThan(4)
  })

  it('makes slabs, blocks, and bits rather than gravel', async () => {
    const { d, run, hit, heard } = await start('high')
    const s = place(d, tower)
    const bits = heard('debris:bits')
    run(0.2)
    hit(1.3, 1, 0.4, 3.4, 50)
    let slab = 0
    run(2, () => {
      for (const c of d.clusters) if (c.age > 0.1 && c.age < 0.3 && c.nodes.length < 60) slab = Math.max(slab, c.nodes.length)
    })
    const sizes = live(s)
      .filter((n) => n.state !== 'home')
      .map((n) => n.volume)
    expect(slab).toBeGreaterThan(8)
    expect(sizes.filter((v) => v > 0.12).length).toBeGreaterThan(25)
    expect(sizes.filter((v) => v < 0.05).length).toBeGreaterThan(25)
    expect(bits.reduce((n, b) => n + b.count, 0)).toBeGreaterThan(100)
  })

  it('does the same thing every time', async () => {
    const once = async () => {
      const { d, run, hit } = await start()
      const s = place(d, tower)
      run(0.2)
      hit(1.3, 1, 0.4, 2.8, 45)
      run(1.6)
      return live(s).map((n) => [n.id, n.state, ...n.position.toArray(), ...n.quaternion.toArray()])
    }
    const [a, b] = [await once(), await once()]
    expect(a.length).toBeGreaterThan(200)
    expect(a).toEqual(b)
  })
})

describe('budgets', () => {
  it('keeps bodies and rubble within their limits', async () => {
    const { d, run, hit } = await start('low')
    const plan = house
    for (let i = 0; i < 2; i++) d.add({ plan, position: new Vector3(i * 12, 0, 0), seed: i + 1 })
    run(0.2)
    for (let i = 0; i < 2; i++) hit(i * 12, 1.5, 0, 6, 60)
    let bodies = 0
    let rubble = 0
    run(2.4, () => {
      bodies = Math.max(bodies, d.stats().bodies)
      rubble = Math.max(rubble, d.stats().rubble)
    })
    expect(bodies).toBeGreaterThan(40)
    // Large pieces may go a quarter over, so that none is left hanging.
    expect(bodies).toBeLessThanOrEqual(d.limits.bodies * 1.25)
    expect(rubble).toBeLessThanOrEqual(d.limits.rubble)
  })

  it('breaks a 400-piece building in a few milliseconds a step', async () => {
    const { d, run, hit } = await start('high')
    const plan = housePlan({ seed: 2, roof: 'tile' })
    expect(plan.pieces.length).toBeGreaterThan(330)
    place(d, plan)
    run(0.5)
    hit(1.5, 1.6, 2.2, 5, 50)
    const cost: number[] = []
    for (let i = 0; i < 90; i++) {
      const t = process.cpuUsage()
      run(STEP)
      const u = process.cpuUsage(t)
      cost.push((u.user + u.system) / 1000)
    }
    // A few milliseconds on an idle machine. The limit leaves room for a busy one.
    expect(cost.sort((a, b) => a - b)[45]).toBeLessThan(30)
  })
})

describe('questions about the world', () => {
  it('get answers that are up to date while a tower comes down, without costing extra steps', async () => {
    const { game, d, run, hit } = await start()
    const physics = game.service('physics')
    place(d, tower)
    let steps = 0
    const { step } = physics.world
    physics.world.step = (...args) => {
      steps++
      step.apply(physics.world, args)
    }
    hit(1.7, 1.5, 0, 2.2, 60)
    const down = new Vector3(0, -1, 0)
    const above = new Vector3()
    let asked = 0
    let found = 0
    run(3, () => {
      asked++
      for (const c of d.clusters) {
        if (c.nodes.length > 1 || c.forming) continue
        const h = physics.raycast(above.copy(c.center).setY(c.center.y + 4), down, 4.01, {
          layers: Layer.debris | Layer.crumb | Layer.static,
        })
        expect(h).not.toBeNull()
        found++
      }
    })
    expect(found).toBeGreaterThan(300)
    // One for every tick, and one because the blow came between two of them.
    expect(steps).toBeLessThanOrEqual(asked + 1)
  })
})

describe('elements', () => {
  it('frost makes stone brittle and fire weakens timber', async () => {
    const { d, run, hit } = await start()
    const s = place(d, house)
    run(0.2)
    hit(0, 1, 0, 9, 3, 'frost')
    const stone = s.nodes.find((n) => n.material === 'stone' && n.frost > 0.2) as StructureNode
    const cold = s.shatterSpeed(stone)
    run(16)
    expect(stone.frost).toBe(0)
    expect(cold).toBeLessThan(s.shatterSpeed(stone) * 0.9)
    const post = s.nodes.find((n) => n.material === 'wood') as StructureNode
    d.ignite(post, 20)
    run(6)
    expect(post.char).toBeGreaterThan(0.2)
    expect(post.sound).toBeLessThan(0.8)
    expect(d.burning.size).toBeGreaterThan(1)
  })

  it('fire brings down a timber house in the end', async () => {
    const { d, run, until } = await start('low')
    const s = place(d, house)
    run(0.2)
    for (const n of d.nodesNear(new Vector3(0, 1, 0), 9)) if (n.material === 'wood' && n.home.y < 2.5) d.ignite(n, 40)
    until(28, () => s.standing < 0.75)
    expect(s.standing).toBeLessThan(0.75)
  })

  it('wind strips a roof and leaves the stones', async () => {
    const { d, run } = await start()
    const s = place(d, housePlan({ seed: 1, roof: 'thatch' }))
    run(0.2)
    d.field({ kind: 'gust', at: new Vector3(0, 4, 0), radius: 9, direction: new Vector3(1, 0.2, 0), strength: 75, seconds: 2 })
    run(2.5)
    const left = (m: string) =>
      s.nodes.filter((n) => n.depth === 0 && n.material === m && n.state === 'home').length /
      s.nodes.filter((n) => n.depth === 0 && n.material === m).length
    expect(left('thatch')).toBeLessThan(0.75)
    expect(left('stone')).toBeGreaterThan(0.9)
  })
})

describe('fields', () => {
  it('a singularity takes stones from the near side first, holds them, and throws them at a target', async () => {
    const { d, run } = await start()
    const s = place(d, tower)
    run(0.2)
    const middle = new Vector3(0, 11, 0)
    const f = d.field({ kind: 'attract', at: middle, radius: 12, orbit: 4, pull: 30, strength: 60 })
    run(1)
    const out = s.nodes.filter((n) => n.depth === 0 && n.state !== 'home')
    expect(out.length).toBeGreaterThan(4)
    expect(Math.min(...out.map((n) => n.home.y))).toBeGreaterThan(4.5)
    run(3)
    expect(f.held.length).toBeGreaterThan(40)
    const near = f.held.filter((m) => m.seat.since > 1.5)
    expect(near.filter((m) => m.center.distanceTo(middle) < 7.5).length).toBeGreaterThan(near.length * 0.9)
    const target = new Vector3(30, 1, 5)
    f.release({ at: target, speed: 45 })
    let closest = Infinity
    run(2.5, () => {
      for (const c of d.clusters) closest = Math.min(closest, c.center.distanceTo(target))
    })
    expect(f.alive).toBe(false)
    expect(closest).toBeLessThan(3)
    for (const c of d.clusters) expect(c.body.gravityScale()).toBe(1)
  })

  it('freezes things in midair and gives their speed back', async () => {
    const { d, run, hit } = await start()
    place(d, wallPlan())
    run(0.2)
    hit(0, 1.2, -0.5, 2.5, 30, 'physical', new Vector3(0, 0.4, 1))
    run(0.15)
    const f = d.field({ kind: 'freeze', at: new Vector3(0, 1, 2), radius: 9 })
    run(0.1)
    expect(f.held.length).toBeGreaterThan(5)
    const held = f.held[0]
    const was = held.center.clone()
    run(1)
    expect(held.center.distanceTo(was)).toBeLessThan(1e-3)
    f.stop()
    run(0.1)
    expect(held.velocity.length()).toBeGreaterThan(1)
  })

  it('grabs the nearest stones and throws them together', async () => {
    const { d, run } = await start()
    place(d, wallPlan())
    run(0.2)
    const f = d.grab(new Vector3(0, 2, 0), 2, 6)
    run(1.5)
    expect(f.held.length).toBeGreaterThanOrEqual(4)
    expect(d.throwAll(new Vector3(0, 0, 1), 30)).toBe(f.held.length)
    run(0.5)
    expect(d.clusters.filter((c) => c.velocity.z > 12).length).toBeGreaterThanOrEqual(3)
  })
})

describe('repair', () => {
  it('puts every piece back where it was', async () => {
    const { game, d, run, hit, heard } = await start()
    const plan = tower
    const s = place(d, plan)
    const mends = heard('structure:mend')
    const done = heard('structure:repair')
    run(0.2)
    hit(1.3, 1, 0.4, 3.2, 45)
    run(1.6)
    const r = d.repair(s, { seconds: 1.4 })
    expect(r).not.toBeNull()
    const flights = r?.flights ?? []
    expect(flights.length).toBeGreaterThan(100)
    run(3.4)
    for (const f of flights) {
      expect(f.node.position.distanceTo(f.to)).toBeLessThan(1e-6)
      expect(f.node.quaternion.angleTo(f.toTurn)).toBeLessThan(1e-3)
    }
    expect(mends).toHaveLength(flights.length)
    expect(done.at(-1)?.done).toBe(true)
    expect(s.active).toBe(false)
    expect(s.standing).toBe(1)
    expect(d.stats()).toMatchObject({ bodies: 0, rubble: 0 })
    // The ground, and one collider for each block of pieces.
    expect(s.colliders.filter(Boolean)).toHaveLength(0)
    expect(game.service('physics').world.colliders.len()).toBe(s.blueprint.blocks.length + 1)
  })

  it('is broken by another blow, and what was in the air falls', async () => {
    const { d, run, hit } = await start()
    const s = place(d, tower)
    run(0.2)
    hit(1.3, 1, 0.4, 3.2, 45)
    run(1.6)
    d.repair(s, { seconds: 3 })
    run(1.2)
    expect(s.nodes.some((n) => n.state === 'flying')).toBe(true)
    hit(-1.3, 2.4, 0.4, 2.6, 45)
    run(0.2)
    expect(d.repairs).toHaveLength(0)
    expect(s.nodes.some((n) => n.state === 'flying')).toBe(false)
    expect(d.stats().bodies).toBeGreaterThan(5)
  })
})

describe('loose objects', () => {
  const barrel = async (drop: number) => {
    const t = await start()
    const e = t.game.world.spawn(
      at(0, drop + 0.5, 0),
      Body({ shape: { kind: 'cylinder', halfHeight: 0.45, radius: 0.32 }, density: 250, surface: 'wood' }),
      Breakable({ material: 'wood', toughness: 9 }),
    )
    t.run(2.5)
    return { ...t, e }
  }
  it('survive a short drop and break in a long one', async () => {
    const short = await barrel(1)
    expect(short.game.world.exists(short.e)).toBe(true)
    expect(short.d.structures.size).toBe(0)
    const long = await barrel(9)
    expect(long.game.world.exists(long.e)).toBe(false)
    expect([...long.d.structures][0].nodes.length).toBeGreaterThan(4)
  })

  it('go through the wall of a standing house if they are heavy and fast, and bounce off if not', async () => {
    const thrown = async (density: number, speed: number) => {
      const { game, d, run } = await start()
      const s = place(d, house)
      run(0.1)
      const e = game.world.spawn(
        at(1.2, 1.2, s.blueprint.max.z + 4),
        Body({ shape: { kind: 'sphere', radius: 0.5 }, density, velocity: new Vector3(0, 1, -speed) }),
      )
      run(1.3)
      return { s, z: game.world.need(e, Transform).position.z }
    }
    // 30 kg. It ends up against the wall.
    const crate = await thrown(60, 7)
    expect(crate.s.standing).toBe(1)
    // 2.6 tons. It doesn't need to be breakable itself.
    const boulder = await thrown(5000, 26)
    expect(boulder.s.standing).toBeLessThan(0.99)
    expect(boulder.z).toBeLessThan(crate.z - 1)
  })

  it('sound like what they are made of when they land, breakable or not', async () => {
    const { game, run } = await start()
    const heard: string[] = []
    game.events.on('debris:hit', (e) => heard.push(`${e.material} on ${e.against}`))
    const drop = (x: number, surface: string, density: number) =>
      game.world.spawn(at(x, 2, 0), Body({ shape: { kind: 'sphere', radius: 0.3 }, density, surface }))
    drop(0, 'fieldstone', 2400)
    drop(4, 'ceramic', 1800)
    // Bodies make their own sounds.
    drop(8, 'skin', 1000)
    run(1)
    expect([...new Set(heard)].sort()).toEqual(['stone on earth', 'tile on earth'])
  })

  it('weigh as much in pieces as they did whole, whatever their shape', async () => {
    const { game, d, run } = await start()
    const points = [0.4, 0, 0.1, -0.35, 0.05, 0, 0, 0.3, 0.1, 0.05, -0.28, 0, 0, 0.1, 0.45, 0.1, 0, -0.4]
    const e = game.world.spawn(
      at(0, 3, 0),
      Body({ shape: { kind: 'hull', points: new Float32Array(points) }, density: 2400, surface: 'stone' }),
      Breakable({ material: 'stone' }),
    )
    run(0.05)
    const whole = game.world.need(e, Body).rigid?.mass() ?? 0
    expect(whole).toBeGreaterThan(50)
    d.shatter(e, new Vector3(0, 3, 0))
    run(0.05)
    const parts = [...d.structures][0].nodes.filter((n) => n.state !== 'split')
    expect(parts.length).toBeGreaterThan(3)
    expect(Math.abs(parts.reduce((m, n) => m + n.mass, 0) / whole - 1)).toBeLessThan(0.1)
  })

  it('break when something hits them hard, and only move when it does not', async () => {
    const { game, d, e, run, hit } = await barrel(0)
    hit(1, 0.4, 0, 2.5, 7)
    run(0.5)
    const p = game.world.need(e, Transform).position
    expect(p.x).toBeLessThan(-0.3)
    hit(p.x + 0.5, p.y, p.z, 2.5, 30)
    run(0.2)
    expect(game.world.exists(e)).toBe(false)
    expect(d.structures.size).toBe(1)
  })
})

describe('saving', () => {
  it('remembers what is broken and where the pieces lie', async () => {
    const small = () => wallPlan({ length: 3, height: 1.8, seed: 5 })
    const a = await start()
    const s = place(a.d, small(), 'keep')
    a.run(0.1)
    a.hit(0.6, 0.6, 0.6, 1.3, 40)
    a.run(0.5)
    a.until(8, () => a.d.stats().bodies === 0)
    const data = JSON.parse(JSON.stringify(a.d.save()))
    expect(Object.keys(data)).toEqual(['keep'])
    const b = await start()
    // Loading works whether the building is there already or arrives later.
    b.d.load(data)
    const t = place(b.d, small(), 'keep')
    b.run(0.2)
    // Whole pieces come back. The chunks of those that broke don't.
    const home = (x: Structure) => x.nodes.filter((n) => n.depth === 0 && n.state === 'home').map((n) => n.id)
    expect(home(t)).toEqual(home(s))
    expect(home(t).length).toBeLessThan(s.plan.pieces.length * 0.8)
    const lying = s.nodes.find((n) => n.depth === 0 && n.state === 'settled') as StructureNode
    expect(t.nodes[lying.id].state).toBe('settled')
    expect(t.nodes[lying.id].position.distanceTo(lying.position)).toBeLessThan(0.01)
    b.d.reset()
    expect(t.active).toBe(false)
    expect(b.d.stats()).toMatchObject({ bodies: 0, rubble: 0 })
  })

  it('puts a building back while it is still coming down', async () => {
    const a = await start()
    const s = place(a.d, wallPlan({ length: 5, height: 5, seed: 7 }), 'falling')
    a.run(0.1)
    // As when a fight ends in a retry: at any moment of the collapse, and again and again.
    for (let i = 0; i < 12; i++) {
      a.hit(0.6 + (i % 4), 0.5, 0.2, 1.6, 90)
      a.run(0.02 + i * 0.09)
      a.d.reset()
      expect(s.nodes.filter((n) => n.depth === 0).every((n) => n.state === 'home')).toBe(true)
      expect(a.d.stats()).toMatchObject({ bodies: 0, rubble: 0 })
      a.run(0.5)
      expect(s.active, `reset ${i} left something falling`).toBe(false)
    }
  })
})

it('every material has its numbers', () => {
  for (const [name, m] of Object.entries(materialStrength)) {
    expect(m.density, name).toBeGreaterThan(50)
    expect(m.joint, name).toBeGreaterThan(0)
    expect(m.compression, name).toBeGreaterThanOrEqual(m.tension)
  }
})
