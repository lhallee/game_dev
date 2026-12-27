import { at, Game, MemoryStorage, Transform } from '@gf/core'
import { Quaternion, Vector2, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  Body,
  Breakable,
  destructionModule,
  humanRagdoll,
  Layer,
  mechanicsModule,
  physicsModule,
  type Ragdoll,
  type Rope,
  towerPlan,
} from '../src/index.ts'

async function world(floor = true) {
  const game = new Game({ id: 't', storage: new MemoryStorage() })
  await game.use(physicsModule(), destructionModule({ quality: 'medium' }), mechanicsModule())
  const physics = game.service('physics')
  if (floor) physics.addStatic({ kind: 'box', half: [200, 1, 200] }, new Vector3(0, -1, 0), null, { layer: Layer.terrain })
  return { game, physics, mechanics: game.service('mechanics'), destruction: game.service('destruction') }
}
const box = (half: [number, number, number], density = 500, o = {}) => Body({ shape: { kind: 'box', half }, density, ...o })
const V = (x: number, y: number, z: number) => new Vector3(x, y, z)

describe('bodies with several shapes', () => {
  it('weighs all of them, and says which one was hit', async () => {
    const { game, physics } = await world()
    const table = game.world.spawn(
      at(0, 1, 0),
      Body({
        type: 'dynamic',
        gravityScale: 0,
        density: 600,
        parts: [
          { shape: { kind: 'box', half: [0.8, 0.03, 0.4] }, position: [0, 0, 0] },
          { shape: { kind: 'box', half: [0.04, 0.4, 0.04] }, position: [0.7, -0.4, 0], density: 300, surface: 'metal' },
        ],
      }),
    )
    const { rigid } = game.world.need(table, Body)
    expect(rigid?.mass()).toBeCloseTo(8 * 0.8 * 0.03 * 0.4 * 600 + 8 * 0.04 * 0.4 * 0.04 * 300, 2)
    const leg = physics.raycast(V(0.7, 0.6, 3), V(0, 0, -1), 5)
    expect(leg).toMatchObject({ entity: table, part: 1, surface: 'metal' })
    expect(physics.raycast(V(-0.5, 1, 3), V(0, 0, -1), 5)?.part).toBe(0)
  })
})

describe('joints', () => {
  it('turns on a hinge, reports its angle, and stops at its limits', async () => {
    const { game, mechanics } = await world()
    // Turned away from the world's axes, which must not matter.
    const yaw = 0.7
    const out = V(0.5, 0, 0).applyAxisAngle(V(0, 1, 0), yaw)
    const door = game.world.spawn(at(out.x, 2, out.z, yaw), box([0.5, 1, 0.05]))
    const h = mechanics.hinge(null, door, { at: V(0, 2, 0), axis: V(0, 1, 0), limits: [-0.5, 1.2] })
    expect(h.angle).toBeCloseTo(0, 3)
    h.drive(0.9)
    game.advance(2)
    expect(h.angle).toBeCloseTo(0.9, 1)
    const p = game.world.need(door, Transform).position
    expect(Math.atan2(-p.z, p.x)).toBeCloseTo(yaw + 0.9, 1)
    h.spin(6)
    game.advance(1.5)
    expect(h.angle).toBeLessThan(1.26)
    expect(h.angle).toBeGreaterThan(1.1)
    // It hangs from its edge, and hasn't dropped.
    expect(p.y).toBeCloseTo(2, 1)
  })

  it('holds what it can bear, and gives way to more', async () => {
    const { game, mechanics } = await world()
    const lamp = (x: number) => game.world.spawn(at(x, 5, 0), box([0.15, 0.15, 0.15], 740))
    const weight = 0.027 * 740 * 13.5
    const [strong, weak] = [lamp(0), lamp(3)]
    const held = mechanics.ball(null, strong, { at: V(0, 5.3, 0), strength: weight * 2 })
    mechanics.ball(null, weak, { at: V(3, 5.3, 0), strength: weight * 0.6 })
    const broke: number[] = []
    game.events.on('joint:break', (e) => broke.push(e.load))
    game.advance(1)
    expect(broke).toHaveLength(1)
    expect(held.load).toBeCloseTo(weight, -1)
    game.advance(1)
    expect(game.world.need(strong, Transform).position.y).toBeCloseTo(5, 1)
    expect(game.world.need(weak, Transform).position.y).toBeLessThan(0.3)
  })

  it('welds things together until one is knocked off', async () => {
    const { game, mechanics, physics } = await world()
    const post = game.world.spawn(at(0, 1, 0), box([0.1, 1, 0.1], 600, { type: 'fixed' }))
    const sign = game.world.spawn(at(0.5, 1.7, 0), box([0.4, 0.2, 0.02]))
    mechanics.weld(post, sign, { at: V(0.1, 1.7, 0), strength: 600 })
    game.advance(1)
    expect(game.world.need(sign, Transform).position.y).toBeCloseTo(1.7, 1)
    physics.push(sign, V(0, 0, 9))
    game.advance(1.5)
    expect(game.world.need(sign, Transform).position.y).toBeLessThan(0.5)
  })

  it('lets go when an end is destroyed', async () => {
    const { game, mechanics } = await world()
    const a = game.world.spawn(at(0, 5, 0), box([0.2, 0.2, 0.2], 500, { type: 'fixed' }))
    const b = game.world.spawn(at(0, 4, 0), box([0.2, 0.2, 0.2]))
    const j = mechanics.ball(a, b, { at: V(0, 4.8, 0) })
    game.advance(0.5)
    game.world.destroy(a)
    game.advance(1.5)
    expect(j.alive).toBe(false)
    expect(mechanics.joints.size).toBe(0)
    expect(game.world.need(b, Transform).position.y).toBeLessThan(0.4)
  })
})

describe('ropes', () => {
  it('holds up a heavy weight without stretching', async () => {
    const { game, mechanics } = await world()
    const crate = game.world.spawn(at(1.5, 6, 0), box([0.5, 0.5, 0.5], 800))
    const r = mechanics.rope({ from: { at: V(0, 9, 0) }, to: { on: crate, at: V(1.5, 6.5, 0) }, length: 3 })
    game.advance(4)
    const top = r.at(1)
    expect(top.distanceTo(V(0, 9, 0))).toBeLessThan(3.09)
    expect(top.distanceTo(V(0, 9, 0))).toBeGreaterThan(2.9)
    expect(r.tension).toBeGreaterThan(0.8 * 800 * 13.5)
    // The drawn line follows the same path.
    let long = 0
    for (let i = 1; i < r.count; i++) long += r.at(i / (r.count - 1)).distanceTo(r.at((i - 1) / (r.count - 1)))
    expect(long).toBeGreaterThan(2.95)
    expect(long).toBeLessThan(3.09)
  })

  it('sags between two hooks by as much as its length allows', async () => {
    const { game, mechanics } = await world()
    mechanics.weather = { direction: { x: 1, y: 0 }, speed: 0 }
    const r = mechanics.rope({ from: { at: V(-3, 5, 0) }, to: { at: V(3, 5, 0) }, length: 7 })
    game.advance(8)
    // A catenary 6 m wide and 7 m long hangs 1.55 m.
    expect(Math.abs(5 - r.at(0.5).y - 1.55)).toBeLessThan(0.2)
    expect(r.resting).toBe(true)
    const was = r.at(0.5)
    game.advance(1)
    expect(r.at(0.5).distanceTo(was)).toBe(0)
  })

  it('falls to the ground in two halves when it is cut', async () => {
    const { game, mechanics, destruction } = await world()
    const crate = game.world.spawn(at(0, 3, 0), box([0.3, 0.3, 0.3]))
    const r = mechanics.rope({ from: { at: V(0, 6, 0) }, to: { on: crate, at: V(0, 3.3, 0) } })
    game.advance(1)
    const parts: Rope[] = []
    game.events.on('rope:part', (e) => parts.push(e.rope, e.rest))
    destruction.cut(V(0, 4.6, 0), V(0, 1, 0), 2)
    expect(parts).toHaveLength(2)
    game.advance(3)
    expect(game.world.need(crate, Transform).position.y).toBeLessThan(0.4)
    expect(mechanics.ropes.size).toBe(2)
    // The loose half lies on the ground or on the crate, and the other still hangs.
    const [, rest] = parts
    for (let i = 0; i < rest.count; i++) {
      expect(rest.points[i * 3 + 1]).toBeGreaterThan(-0.02)
      expect(rest.points[i * 3 + 1]).toBeLessThan(1.2)
    }
    expect(r.at(1).y).toBeCloseTo(6 - r.length, 1)
  })

  it('snaps under too much weight, and burns through', async () => {
    const { game, mechanics } = await world()
    const crate = game.world.spawn(at(0, 3, 0), box([0.4, 0.4, 0.4], 900))
    mechanics.rope({ from: { at: V(0, 6, 0) }, to: { on: crate, at: V(0, 3.4, 0) }, strength: 2000 })
    const line = mechanics.rope({ from: { at: V(8, 4, 0) }, to: { at: V(12, 4, 0) } })
    const at0: Vector3[] = []
    game.events.on('rope:part', (e) => at0.push(e.at))
    game.advance(1)
    expect(at0).toHaveLength(1)
    game.events.emit('world:impact', { at: V(10, 4, 0), radius: 2, power: 8, element: 'fire' })
    expect(line.burning).toBeGreaterThan(0)
    game.advance(5)
    expect(at0).toHaveLength(2)
  })

  it('goes down with the tower it is tied to', async () => {
    const { game, mechanics, destruction } = await world()
    game.world.spawn(at(0, 0, 0), Breakable({ plan: towerPlan({ seed: 2, height: 4.5, radius: 1.3 }), id: 'tower' }))
    game.advance(0.1)
    const [s] = destruction.structures
    // Somewhere on its wall, halfway up.
    const hook = s.toWorld(s.blueprint.homes[s.blueprint.homes.findIndex((h) => h.y > 2.6)])
    const on = mechanics.holderAt(hook)
    expect(on).toMatchObject({ structure: s })
    const lantern = game.world.spawn(at(hook.x * 1.6, hook.y - 0.8, hook.z * 1.6), box([0.12, 0.2, 0.12]))
    const r = mechanics.rope({ from: { on, at: hook }, to: { on: lantern, at: V(hook.x * 1.6, hook.y - 0.6, hook.z * 1.6) } })
    const height = () => game.world.need(lantern, Transform).position.y
    game.advance(0.6)
    expect(height()).toBeGreaterThan(1.2)
    game.events.emit('world:impact', { at: V(0, 0.6, 0), radius: 3, power: 60, element: 'physical' })
    game.advance(2)
    expect(height()).toBeLessThan(0.9)
    expect(r.at(0).y).toBeLessThan(hook.y - 1)
  })
})

describe('doors', () => {
  const door = async (o = {}) => {
    const w = await world()
    const e = w.game.world.spawn(at(0.5, 1.05, 0), box([0.48, 1, 0.04], 600))
    return { ...w, e, d: w.mechanics.door(e, { at: V(0, 1.05, 0), ...o }) }
  }
  it('opens away from whoever asks, and closes again', async () => {
    const { game, d, e } = await door()
    d.open(V(0.5, 1, 3))
    game.advance(2.5)
    expect(game.world.need(e, Transform).position.z).toBeLessThan(-0.3)
    expect(d.ajar).toBeGreaterThan(0.7)
    d.close()
    game.advance(3)
    expect(d.state).toBe('closed')
    d.open(V(0.5, 1, -3))
    game.advance(2.5)
    expect(game.world.need(e, Transform).position.z).toBeGreaterThan(0.3)
  })
  it('stays shut when locked, and bursts when rammed', async () => {
    const { game, d } = await door({ locked: true })
    const heard: string[] = []
    game.events.on('door:move', (m) => heard.push(m.to))
    expect(d.open()).toBe(false)
    game.advance(0.5)
    expect(d.ajar).toBeLessThan(0.05)
    game.world.spawn(at(0.7, 1, 4), Body({ shape: { kind: 'sphere', radius: 0.22 }, density: 900, velocity: V(0, 2.4, -10) }))
    game.advance(1)
    expect(heard).toEqual(['stuck', 'forced'])
    expect(d.ajar).toBeGreaterThan(0.3)
  })
})

describe('carts', () => {
  it('rolls, and its wheels turn as far as it travels', async () => {
    const { game, mechanics } = await world()
    const chassis = game.world.spawn(at(0, 0.75, 0), box([0.5, 0.1, 0.9], 300))
    const wheels = [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => {
        const p = V(x * 0.62, 0.45, z * 0.6)
        const turn = new Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI / 2)
        const wheel = game.world.spawn(
          Transform({ position: p.clone(), quaternion: turn }),
          Body({ shape: { kind: 'cylinder', halfHeight: 0.05, radius: 0.45 }, density: 500, friction: 1 }),
        )
        return { wheel, at: p }
      }),
    )
    const cart = mechanics.cart(chassis, { wheels, axle: V(1, 0, 0) })
    game.advance(0.5)
    const p = game.world.need(chassis, Transform).position
    const z = p.z
    cart.drive(-4)
    game.advance(3)
    expect(Math.abs(p.z - z)).toBeGreaterThan(3)
    expect(Math.abs(p.z - z)).toBeLessThan(4 * 0.45 * 3.1)
    expect(Math.abs(p.x)).toBeLessThan(0.4)
    cart.brake(1)
    game.advance(1.5)
    const stop = p.z
    game.advance(1)
    expect(Math.abs(p.z - stop)).toBeLessThan(0.05)
  })
})

/** A person in a T-pose, 1.7 m tall, by bone name. */
function person(at0: Vector3, turn = new Quaternion()) {
  const bones: Record<string, [number, number, number]> = {
    hips: [0, 0.93, 0],
    spine: [0, 1.03, 0],
    neck: [0, 1.42, 0],
    head: [0, 1.5, 0],
  }
  for (const [s, x] of [
    ['left', -1],
    ['right', 1],
  ] as const) {
    Object.assign(bones, {
      [`${s}UpperArm`]: [x * 0.17, 1.37, 0],
      [`${s}LowerArm`]: [x * 0.44, 1.37, 0],
      [`${s}Hand`]: [x * 0.68, 1.37, 0],
      [`${s}UpperLeg`]: [x * 0.09, 0.88, 0],
      [`${s}LowerLeg`]: [x * 0.09, 0.48, 0],
      [`${s}Foot`]: [x * 0.09, 0.09, 0],
      [`${s}Toes`]: [x * 0.09, 0.02, -0.14],
    })
  }
  return (name: string, p: Vector3, q: Quaternion) => {
    const b = bones[name]
    if (!b) return false
    p.fromArray(b).applyQuaternion(turn).add(at0)
    q.copy(turn)
    return true
  }
}

describe('ragdolls', () => {
  const angle = (r: Ragdoll, a: string, b: string, k: 'x' | 'y') => {
    const [qa, qb] = [r.limbs.get(a)?.quaternion as Quaternion, r.limbs.get(b)?.quaternion as Quaternion]
    const q = qa.clone().conjugate().multiply(qb)
    return 2 * Math.asin(q[k] * Math.sign(q.w || 1))
  }
  it('falls in a heap, stays in one piece, and never bends the wrong way', async () => {
    const { game, mechanics } = await world()
    const r = mechanics.ragdoll({ pose: person(V(0, 0.4, 0)), velocity: V(3, 1, -2) })
    let knee = 0
    let elbow = 0
    let gap = 0
    let fastest = 0
    for (let i = 0; i < 300; i++) {
      game.advance(1 / 60)
      for (const s of ['left', 'right']) {
        knee = Math.max(knee, angle(r, `${s}UpperLeg`, `${s}LowerLeg`, 'x'))
        const bend = angle(r, `${s}UpperArm`, `${s}LowerArm`, 'y')
        elbow = Math.max(elbow, s === 'left' ? bend : -bend)
      }
      for (const l of r.limbs.values()) {
        fastest = Math.max(fastest, l.position.distanceTo(l.lastPosition) * 60)
        if (!l.part.parent) continue
        const parent = r.limbs.get(l.part.parent)
        const home = l.position.clone().sub(parent?.position as Vector3)
        gap = Math.max(gap, Math.abs(home.length() - rest(l.part.bone, l.part.parent)))
      }
    }
    expect(knee).toBeLessThan(0.3)
    expect(elbow).toBeLessThan(0.3)
    expect(gap).toBeLessThan(0.05)
    expect(fastest).toBeLessThan(9)
    expect(r.root.y).toBeLessThan(0.35)
    expect(r.root.y).toBeGreaterThan(0)
    function rest(a: string, b: string) {
      const [pa, pb, q] = [new Vector3(), new Vector3(), new Quaternion()]
      const pose = person(V(0, 0, 0))
      pose(a, pa, q)
      pose(b, pb, q)
      return pa.distanceTo(pb)
    }
  })
  it('comes to rest, freezes in place, and repeats exactly', async () => {
    const run = async () => {
      const { game, mechanics, physics } = await world()
      const r = mechanics.ragdoll({ pose: person(V(0, 0.2, 0)), velocity: V(0, 0, -5) })
      let steps = 0
      while (!r.frozen && steps++ < 900) game.advance(1 / 60)
      expect(physics.world.bodies.len()).toBe(0)
      const head = new Vector3()
      expect(r.read('head', head, new Quaternion())).toBe(true)
      // A blast nearby wakes it up again.
      const was = r.root.clone()
      game.events.emit('world:impact', { at: V(was.x, 0, was.z + 1), radius: 4, power: 20, element: 'physical' })
      game.advance(1.5)
      expect(r.root.distanceTo(was)).toBeGreaterThan(1)
      return { steps, head }
    }
    const [a, b] = [await run(), await run()]
    expect(a.steps).toBeLessThan(480)
    expect(b).toEqual(a)
  })
  it('names the bone that a skeleton lacks', async () => {
    const { mechanics } = await world()
    expect(() => mechanics.ragdoll({ pose: () => false, parts: humanRagdoll })).toThrow(/hips/)
  })
})

describe('water', () => {
  it('floats timber, sinks stone gently, and splashes', async () => {
    const { game, mechanics, destruction } = await world(false)
    game.service('physics').addStatic({ kind: 'box', half: [50, 1, 50] }, V(0, -9, 0), null, { layer: Layer.terrain })
    mechanics.water = { surfaceAt: () => ({ height: 0, normal: V(0, 1, 0), flow: new Vector2() }) }
    const splashes: number[] = []
    game.events.on('water:splash', (e) => splashes.push(e.speed))
    const drop = (x: number, material: 'wood' | 'stone') => {
      const e = game.world.spawn(at(x, 3, 0), box([0.9, 0.12, 0.12], 600), Breakable({ material, seed: 1 }))
      game.advance(1 / 60)
      return destruction.shatter(e, V(x, 3, 0), { speed: 12 })
    }
    const wood = drop(0, 'wood')
    const stone = drop(20, 'stone')
    let fastest = 0
    for (let i = 0; i < 360; i++) {
      game.advance(1 / 60)
      for (const n of stone?.nodes ?? [])
        if (n.state === 'moving' && n.position.y < -1.5) fastest = Math.max(fastest, n.cluster?.velocity.length() ?? 0)
    }
    const heights = (s: typeof wood) =>
      (s?.nodes ?? []).filter((n) => n.state === 'moving' || n.state === 'settled').map((n) => n.position.y)
    expect(heights(wood).length).toBeGreaterThan(0)
    for (const y of heights(wood)) expect(Math.abs(y)).toBeLessThan(0.35)
    for (const y of heights(stone)) expect(y).toBeLessThan(-7)
    expect(fastest).toBeLessThan(7)
    expect(splashes.length).toBeGreaterThan(1)
  })
})

describe('stacks', () => {
  it('stands still', async () => {
    const { game } = await world()
    const boxes = Array.from({ length: 10 }, (_, i) => game.world.spawn(at(0, 0.25 + i * 0.5, 0, i * 0.05), box([0.25, 0.25, 0.25])))
    game.advance(4)
    // Five meters of loose boxes settle, sway a hand's width at the top, and fall asleep.
    boxes.forEach((e, i) => {
      const { position } = game.world.need(e, Transform)
      expect(position.y).toBeCloseTo(0.25 + i * 0.5, 1)
      expect(Math.hypot(position.x, position.z)).toBeLessThan(0.12)
      expect(game.world.need(e, Body).rigid?.isSleeping()).toBe(true)
    })
  })
})
