import { type Entity, Game, MemoryStorage, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Environment } from '@gf/render'
import { Group, Mesh, type Object3D, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { movesets } from '../../combat/src/index.ts'
import { movementModule } from '../../movement/src/index.ts'
import { Layer, physicsModule } from '../../physics/src/index.ts'
import { type Actor, animModule, type Beast, clip, defineClip, Look, type Playing } from '../src/index.ts'

/** Enough of a renderer for bodies to be made and moved. With `ground`, there is something to walk on. */
async function stage(ground = false) {
  const root = new Group()
  const render = {
    view: { position: new Vector3(0, 1.6, 6), quaternion: new Quaternion(), fov: 40 },
    camera: { aspect: 1.6 },
    environment: new Environment(),
    add: (o: Object3D) => root.add(o),
    warm: async () => {},
  }
  const game = new Game({ id: 'anim-stage', storage: new MemoryStorage() })
  game.provide('render', render as never)
  game.provide('surfaces' as never, { mesh: () => new Mesh() } as never)
  if (ground) {
    await game.use(physicsModule(), movementModule())
    const floor = { layer: Layer.terrain, surface: 'grass' }
    game.service('physics').addStatic({ kind: 'box', half: [30, 1, 30] }, new Vector3(0, -1, 0), null, floor)
  }
  await game.use(animModule())
  const anim = game.service('anim')
  const emit = game.events.emit.bind(game.events) as (name: string, e: object) => void
  const at = (x: number, z: number, look: string) => {
    const e = game.world.spawn(Transform(), Motor(), Look({ id: look }))
    game.world.need(e, Transform).position.set(x, 0, z)
    return e
  }
  return { root, game, anim, emit, at }
}
/** What combat says when someone swings a sword. */
const blow = (entity: Entity, windup: number) => {
  const move = movesets.get('longsword')?.moves.fall
  if (!move) throw new Error('The longsword no longer has a move called "fall". Pick another of its swings.')
  return {
    entity,
    move: 'fall',
    anim: 'longsword/fall',
    weapon: 'longsword',
    target: null,
    volumes: move.volumes,
    timing: { windup, active: move.active / 60, recovery: 0.4 },
  }
}

describe('animModule with a renderer', () => {
  it('gives a look its body, keeps it where its owner is, and takes it away again', async () => {
    const { root, game, anim, at } = await stage()
    const e = at(3, -2, 'child')
    game.advance(0.2)
    const p = anim.of(e)
    if (!p) throw new Error('No body was made')
    expect(root.children).toContain(p.object)
    expect(p.position.distanceTo(new Vector3(3, 0, -2))).toBeLessThan(0.02)

    game.world.need(e, Look).hidden = true
    game.advance(0.05)
    expect(p.object.visible).toBe(false)
    game.world.need(e, Look).hidden = false
    game.advance(0.05)
    expect(p.object.visible).toBe(true)

    anim.dress(e, 'rat')
    game.advance(0.2)
    expect(anim.of(e)?.look).toBe('rat')
    expect(root.children).toHaveLength(1)

    game.world.destroy(e)
    game.advance(0.05)
    expect(anim.of(e)).toBeUndefined()
    expect(root.children).toHaveLength(0)
  })

  it('keeps a cape on the back of someone who is put a step away or turned around at once', async () => {
    const { game, anim, at } = await stage(true)
    const e = at(0, 0, 'swordsman')
    game.advance(1)
    const p = anim.of(e) as unknown as Actor
    /** Every point of the clothes, as someone standing where they stand would see it. */
    const clothes = () =>
      p.asset.model.sheets.flatMap((s, k) =>
        Array.from({ length: s.cols * s.rows }, (_, i) =>
          new Vector3(...p.cloth.pointAt(k, i % s.cols, Math.floor(i / s.cols)))
            .sub(p.position)
            .applyAxisAngle(new Vector3(0, 1, 0), -p.yaw),
        ),
      )
    const calm = clothes()
    for (const [x, z, yaw] of [
      [0, 1.6, 0],
      [0.8, 1.6, 0],
      [0.8, 1.6, 2.6],
    ]) {
      game.service('movement').place(e, x, 0, z, yaw)
      let most = 0
      for (let i = 0; i < 20; i++) {
        game.advance(1 / 60)
        clothes().forEach((v, n) => {
          most = Math.max(most, v.distanceTo(calm[n]))
        })
      }
      // Dragged along, they would fly 60 to 80 centimeters.
      expect(most).toBeLessThan(0.25)
      game.advance(1)
    }
  })

  it('holds clothes and hair still along with a body that was just hit when time stops', async () => {
    const { game, anim, emit, at } = await stage(true)
    for (const look of ['swordsman', 'wolf']) {
      const e = at(0, 0, look)
      game.advance(0.5)
      emit('combat:reaction', { entity: e, kind: 'stagger', direction: new Vector3(0.6, 0, 0.8), seconds: 0.5 })
      game.time.pause('test')
      game.advance(1 / 60)
      const { matrices } = (anim.of(e) as Actor | Beast).rig
      const before = matrices.slice()
      game.advance(1)
      expect(Math.max(...matrices.map((v, i) => Math.abs(v - before[i])))).toBeLessThan(0.01)
      game.time.resume('test')
      game.world.destroy(e)
    }
  })

  it('says where an arrow goes in, and keeps the spot on the body from then on', async () => {
    const { game, anim, at } = await stage(true)
    for (const look of ['traveler', 'wolf']) {
      const e = at(0, 0, look)
      game.advance(0.5)
      const p = anim.of(e) as Actor | Beast
      const { rig } = p
      /** Meters from a point in the world to the nearest bone. */
      const deep = (v: Vector3) => {
        const local = v
          .clone()
          .sub(p.position)
          .applyAxisAngle(new Vector3(0, 1, 0), -p.yaw)
        let least = 9
        for (let b = 0; b < rig.shape.names.length; b++) least = Math.min(least, local.distanceTo(new Vector3().fromArray(rig.p, b * 3)))
        return least
      }
      const high = p.height * (look === 'wolf' ? 0.6 : 0.72)
      const from = new Vector3(3, high, 0)
      const spot = p.pin(from, new Vector3(-40, 0, 0))
      const [where, way] = [new Vector3(), new Vector3()]
      spot.follow(where, way)
      // On its line of flight, on the near side, and in the body instead of in front of it.
      expect(where.y).toBeCloseTo(high, 2)
      expect(where.x).toBeGreaterThan(0)
      expect(deep(where)).toBeLessThan(0.2)
      expect(way.x).toBeCloseTo(-1, 3)

      game.service('movement').place(e, 4, 0, -7, 1.3)
      game.advance(0.4)
      const before = where.clone()
      spot.follow(where, way)
      expect(where.distanceTo(before)).toBeGreaterThan(5)
      expect(deep(where)).toBeLessThan(0.2)
      // What would fly past goes in at the nearest place.
      p.pin(new Vector3(4, p.height + 0.15, -4), new Vector3(0, 0, -1)).follow(where, way)
      expect(deep(where)).toBeLessThan(0.3)
      game.world.destroy(e)
    }
  })

  it('takes a body along with a clip that goes somewhere, as far as nothing is in the way', async () => {
    const { game, anim } = await stage(true)
    const walk = clip('walk')
    // Three seconds of walking in a wide curve to the left.
    const bend = 0.5
    defineClip({
      name: 'stroll',
      length: 3,
      rate: 60,
      exact: true,
      pose: (time, out) => void walk.sample(time, out),
      travel(time, out) {
        out[0] = (-1.4 / bend) * (1 - Math.cos(bend * time))
        out[2] = (1.4 / bend) * Math.sin(bend * time)
        out[3] = bend * time
      },
    })
    const start = (x: number, yaw: number) => {
      const e = game.world.spawn(Transform(), Motor(), Look({ id: 'traveler' }))
      game.service('movement').place(e, x, 0, 0, yaw)
      return e
    }
    const free = start(0, 0.7)
    const held = start(10, 0)
    game.service('physics').addStatic({ kind: 'box', half: [4, 2, 0.2] }, new Vector3(10, 1, -1.5), null, { layer: Layer.static })
    game.advance(0.3)
    const [a, b] = [free, held].map((e) => anim.of(e) as Actor)
    const act = a.act('stroll') as Playing
    b.act('stroll')
    expect(act.clip.name).toBe('stroll')
    const want = new Vector3()
    const foot = new Vector3()
    const was = [new Vector3(), new Vector3()]
    const down = [0, 0]
    const slid = [0, 0]
    for (let i = 0; i < 170; i++) {
      game.advance(1 / 60)
      const [right, , ahead, turn] = act.clip.travelAt(act.time)
      want
        .set(right, 0, -ahead)
        .multiplyScalar(a.stride)
        .applyAxisAngle(new Vector3(0, 1, 0), 0.7)
      if (i > 5) expect(a.position.distanceTo(want), `at ${i}`).toBeLessThan(0.03)
      if (i > 5) expect(Math.abs(a.yaw - 0.7 - turn)).toBeLessThan(0.03)
      a.footing.forEach((f, k) => {
        foot.copy(f.at)
        // Whatever has landed stays put until it leaves.
        down[k] = f.down ? down[k] + 1 : 0
        if (i > 15 && down[k] > 6) expect(slid[k], `foot ${k} at ${i}`).toBeLessThan(0.002)
        slid[k] = foot.distanceTo(was[k])
        was[k].copy(foot)
      })
    }
    expect(want.length()).toBeGreaterThan(2.5)
    // The other one came as far as the wall and went no further, nor through it.
    expect(b.position.z).toBeGreaterThan(-1.3)
    expect(b.position.z).toBeLessThan(-0.7)
    // Then they are their own masters again.
    game.advance(0.6)
    const rest = a.position.clone()
    expect(a.trip).toBeNull()
    game.advance(0.5)
    expect(a.position.distanceTo(rest)).toBeLessThan(0.02)
    game.world.need(free, Motor).intent.move.set(1, 0, 0)
    game.advance(0.6)
    expect(a.position.x).toBeGreaterThan(rest.x + 0.8)
  })

  it('leaves bosses that something else draws alone', async () => {
    const { root, game, anim, at } = await stage()
    const e = at(0, 0, 'warden')
    await anim.prepare(['warden', 'orrery'])
    game.advance(0.3)
    expect(anim.has('warden')).toBe(true)
    expect(anim.of(e)).toBeUndefined()
    expect(root.children).toHaveLength(0)
  })

  it('swings in time with the rules, flinches, and dies the way it was told to', async () => {
    const { game, anim, emit, at } = await stage()
    const man = at(0, 0, 'child')
    const rat = at(1, 0, 'rat')
    anim.dress(rat, 'rat', { death: 'dissolve' })
    game.advance(0.3)
    const actor = anim.of(man) as Actor
    const beast = anim.of(rat) as Beast
    const moments: [string, number][] = []
    let t = 0
    actor.onEvent = (name) => moments.push([name, t])
    emit('combat:attack', blow(man, 0.35))
    // A child is quick on its feet, but the rules decide when a blow lands.
    while (t < 0.8) {
      t += 1 / 60
      game.advance(1 / 60)
    }
    const swing = moments.find(([name]) => name === 'swing' || name === 'hit')
    expect(swing, `heard ${moments.map(([n]) => n).join(', ')}`).toBeTruthy()
    expect(Math.abs((swing?.[1] ?? 0) - 0.35)).toBeLessThan(1 / 60 + 1e-6)

    emit('combat:reaction', { entity: rat, kind: 'flinch', direction: new Vector3(1, 0, 0), seconds: 0.3 })
    game.advance(0.1)
    expect(beast.shown).toBe(1)
    emit('combat:death', { entity: rat, killer: man })
    game.advance(4)
    expect(beast.shown).toBe(0)
    expect(Array.from(beast.rig.matrices).every(Number.isFinite)).toBe(true)
    expect(Array.from(actor.rig.matrices).every(Number.isFinite)).toBe(true)
  })
})
