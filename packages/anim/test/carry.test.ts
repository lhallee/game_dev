import { Game, MemoryStorage, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Environment } from '@gf/render'
import { Mesh, type Object3D, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { type Actor, animModule, fitSheath, holds, Look, tools } from '../src/index.ts'

/** Enough of a renderer for bodies to be made and moved, and things that are only names. */
async function stage() {
  const render = {
    view: { position: new Vector3(0, 1.6, 6), quaternion: new Quaternion(), fov: 40 },
    camera: { aspect: 1.6 },
    environment: new Environment(),
    add: () => {},
    warm: async () => {},
  }
  const game = new Game({ id: 'anim-carry', storage: new MemoryStorage() })
  game.provide('render', render as never)
  game.provide('surfaces' as never, { mesh: () => new Mesh() } as never)
  await game.use(animModule())
  const anim = game.service('anim')
  const emit = game.events.emit.bind(game.events) as (name: string, e: object) => void
  const at = (x: number, z: number, look = 'traveler') => {
    const e = game.world.spawn(Transform(), Motor(), Look({ id: look }))
    game.world.need(e, Transform).position.set(x, 0, z)
    return e
  }
  return { game, anim, emit, at }
}
/** The socket something hangs from. */
const place = (o: Object3D) => o.parent?.name
const named = (name: string) => Object.assign(new Mesh(), { name })

describe('weapons', () => {
  it('are put away until there is danger, and again when it has passed', async () => {
    const { game, anim, emit, at } = await stage()
    const me = at(0, 0)
    const [sword, sheath] = [named('sword'), named('sheath')]
    anim.wield(me, 'longsword', fitSheath(sword, sheath))
    game.advance(0.2)
    const p = anim.of(me) as Actor
    expect([p.carrying, place(sword), place(sheath)]).toEqual(['rest', 'hip', 'hip'])
    // Hands that hold nothing stand like hands that hold nothing.
    expect(p.weapon).toBe('unarmed')

    const wolf = at(0, 9, 'rat')
    game.advance(0.6)
    expect(p.carrying).toBe('rest')
    emit('ai:mood', { entity: wolf, from: 'calm', mood: 'alert', target: me })
    game.advance(1.2)
    // The scabbard stays where it is.
    expect([p.carrying, place(sword), place(sheath)]).toEqual(['ready', 'handR', 'hip'])
    expect(p.weapon).toBe('longsword')

    emit('ai:mood', { entity: wolf, from: 'alert', mood: 'calm', target: null })
    game.advance(2)
    expect(p.carrying).toBe('ready')
    game.advance(4)
    expect([p.carrying, place(sword)]).toEqual(['rest', 'hip'])
  })

  it('are in the hand at once for a blow or a guard', async () => {
    const { game, anim, at } = await stage()
    const me = at(0, 0)
    const sword = named('sword')
    anim.wield(me, 'longsword', sword)
    game.advance(0.2)
    const p = anim.of(me) as Actor
    p.guard(true)
    expect([p.carrying, place(sword)]).toEqual(['ready', 'handR'])
    // It is still on its way there, and arrives within a few frames.
    expect(sword.position.length()).toBeGreaterThan(0.1)
    game.advance(0.1)
    expect(sword.position.length()).toBeLessThan(1e-6)
  })

  it('stay away while the story says so, and are drawn when they are used', async () => {
    const { game, anim, emit, at } = await stage()
    const [me, other] = [at(0, 0), at(0, 2)]
    const sword = named('sword')
    anim.wield(me, 'longsword', sword)
    const p = () => anim.of(me) as Actor
    game.advance(0.2)
    anim.bear(me, 'ready')
    game.advance(1)
    expect(p().carrying).toBe('ready')
    anim.bear(me, 'rest')
    game.advance(1.2)
    expect(p().carrying).toBe('rest')
    emit('ai:mood', { entity: other, from: 'calm', mood: 'alert', target: me })
    game.advance(1.2)
    expect(p().carrying).toBe('rest')
    // In a scene, someone draws.
    emit('ai:act', { entity: me, act: 'draw', seconds: 0.62 })
    game.advance(0.5)
    expect([p().carrying, place(sword)]).toEqual(['ready', 'handR'])
    game.advance(3)
    expect(p().carrying).toBe('ready')
    anim.bear(me, 'auto')
    emit('ai:mood', { entity: other, from: 'alert', mood: 'calm', target: null })
    game.advance(5)
    expect(p().carrying).toBe('rest')
  })

  it('go on the back when the arms are needed', async () => {
    const { game, anim, at } = await stage()
    const me = at(0, 0)
    const staff = named('staff')
    anim.wield(me, 'staff', staff)
    game.advance(0.2)
    const p = anim.of(me) as Actor
    // At rest it's a walking stick.
    expect([p.carrying, p.weapon, place(staff)]).toEqual(['rest', 'staff', 'handR'])
    const m = game.world.need(me, Motor)
    m.mode = 'climb'
    game.advance(0.3)
    expect([p.carrying, place(staff)]).toEqual(['stowed', 'back'])
    m.mode = 'ground'
    game.advance(0.6)
    expect([p.carrying, place(staff)]).toEqual(['rest', 'handR'])
  })

  it('hang clear of the clothes and off the ground, whatever they are', async () => {
    const { game, anim, at } = await stage()
    for (const look of ['traveler', 'child', 'elder']) {
      const e = at(0, 0, look)
      for (const [kind, hold] of holds) {
        if (hold.grip === 'fists') continue
        const long = Math.max(0.3, hold.length)
        const make = () => {
          const m = named(kind)
          // A stick as long as the weapon, held near its lower end, or in the middle for bows.
          m.geometry.setFromPoints([
            new Vector3(0, hold.grip === 'bow' ? -long / 2 : -0.25, 0),
            new Vector3(0, hold.grip === 'bow' ? long / 2 : long, 0),
          ])
          return m
        }
        const things = hold.grip === 'dual' ? [make(), make()] : [make()]
        anim.wield(e, kind, ...things)
        game.advance(0.1)
        const p = anim.of(e) as Actor
        p.carry('stowed', true)
        game.advance(0.2)
        for (const o of things) {
          const at = new Vector3()
          const turn = new Quaternion()
          p.rig.socketAt(place(o) ?? '', at, turn)
          const ends = [-0.25, long].map((y) =>
            new Vector3(0, y, 0).applyQuaternion(o.quaternion).add(o.position).applyQuaternion(turn).add(at),
          )
          if (hold.grip === 'bow') continue
          expect(Math.min(ends[0].y, ends[1].y), `${kind} on ${look}`).toBeGreaterThan(-0.02)
        }
      }
      game.world.destroy(e)
      game.advance(0.05)
    }
  })
})

describe('tools', () => {
  const holding = (p: Actor): string[] => [...p.rig.sockets.values()].flatMap((s) => s.children.map((c) => `${c.name} in ${s.name}`))

  it('are in people’s hands for as long as they work with them', async () => {
    const { game, anim, emit, at } = await stage()
    const e = at(0, 0, 'elder')
    game.advance(0.1)
    const p = anim.of(e) as Actor
    emit('ai:act', { entity: e, act: 'sweep', seconds: 3 })
    game.advance(0.2)
    expect(holding(p)).toEqual(['broom in handR'])
    // Starting over keeps the broom, and other work takes something else.
    emit('ai:act', { entity: e, act: 'sweep', seconds: 3 })
    game.advance(1)
    expect(holding(p)).toEqual(['broom in handR'])
    emit('ai:act', { entity: e, act: 'gather', seconds: 1 })
    game.advance(0.2)
    expect(holding(p)).toEqual(['basket in hangL'])
    game.advance(2)
    expect(holding(p)).toEqual([])
    emit('ai:act', { entity: e, act: 'dig', seconds: 9 })
    game.advance(0.5)
    expect(holding(p)).toEqual(['shovel in handR'])
    emit('ai:act', { entity: e, act: null, seconds: 0 })
    game.advance(0.6)
    expect(holding(p)).toEqual([])
  })

  it('are left alone by whoever has a weapon in the hand', async () => {
    const { game, anim, emit, at } = await stage()
    const e = at(0, 0)
    anim.wield(e, 'staff', named('staff'))
    game.advance(0.2)
    emit('ai:act', { entity: e, act: 'dig', seconds: 3 })
    game.advance(0.3)
    expect(holding(anim.of(e) as Actor)).toEqual(['staff in handR'])
  })

  it('exist, and belong to clips that exist', async () => {
    const { props, weapons } = await import('@gf/procgen')
    const { findClip } = await import('../src/index.ts')
    for (const [clip, tool] of tools) {
      expect(findClip(clip), clip).toBeTruthy()
      for (const thing of typeof tool.thing === 'string' ? [tool.thing] : tool.thing) {
        const [type, style] = thing.split('/')
        if (style) expect(weapons.styles(type), thing).toContain(style)
        else expect(() => props.make(thing, { variant: tool.variant }), thing).not.toThrow()
      }
    }
  })
})
