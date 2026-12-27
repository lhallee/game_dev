import { type Entity, Game, MemoryStorage, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Environment } from '@gf/render'
import { Group, Mesh, type Object3D, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { movesets } from '../../combat/src/index.ts'
import { type Actor, animModule, type Beast, Look } from '../src/index.ts'

/** Enough of a renderer for bodies to be made and moved. */
async function stage() {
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
