import { at, type Entity, Game, Transform } from '@gf/core'
import type { Pose } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { vfxModule } from '@gf/vfx'
import { PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { FilmLight } from '../src/film-light.ts'
import { coverOf, type Framing, framings, lift, openFace, openShot, type Setup } from '../src/framing.ts'
import { FilmRig } from '../src/stage.ts'

let game: Game | undefined
afterEach(() => {
  game?.dispose()
  game = undefined
})

/** Flat ground with nothing on it, and trees where the test says. */
const stage = async (trees: { x: number; z: number; height?: number; clear?: number; radius?: number }[] = []) => {
  game = new Game({ id: 'framing' })
  await game.use(physicsModule())
  const standing = trees.map(({ x, z, height = 12, clear = 4, radius = 4 }) => ({
    position: new Vector3(x, 0, z),
    height,
    scale: 1,
    plant: { height, radius, collider: { radius: 0.3, height: clear } },
  }))
  game.provide('plants' as never, { near: () => standing } as never)
  return game
}
const shot = (from: [number, number, number], to?: [number, number, number]): Setup => ({
  from: new Vector3(...from),
  look: new Vector3(0, 1, 0),
  fov: 40,
  ...(to ? { to: new Vector3(...to) } : {}),
})

describe('conversations', () => {
  it.each(['close', 'over-shoulder', 'two-shot'])('keep faces above the words, seen %s', (name) => {
    // Someone short and stooped, spoken to by someone tall.
    const [subject, other] = [new Vector3(0, 0, 0), new Vector3(0, 0, 1.8)]
    const s = framings.get(name)?.({ subject, height: 1.45, facing: new Vector3(0, 0, 1), other, otherHeight: 1.8, side: 1 }) as Setup
    lift(s, 0.3)
    const camera = new PerspectiveCamera(s.fov, 16 / 9, 0.1, 100)
    camera.position.copy(s.from)
    camera.lookAt(s.look)
    camera.updateMatrixWorld()
    const eyes = new Vector3(0, 1.45 * 0.91, 0).project(camera)
    // From -1 at the bottom of the picture to 1 at the top. The words begin at about -0.3.
    expect(eyes.y).toBeGreaterThan(0.1)
    expect(eyes.y).toBeLessThan(0.75)
    expect(Math.abs(eyes.x)).toBeLessThan(0.6)
  })
})

describe('a listener', () => {
  const [speaker, listener] = [new Vector3(0, 0, 0), new Vector3(0, 0, 1.7)]
  const people = [{ at: listener, height: 1.75 }]
  const over = (side: 1 | -1) =>
    framings.get('over-shoulder')?.({
      subject: speaker,
      height: 1.7,
      facing: new Vector3(0, 0, 1),
      other: listener,
      otherHeight: 1.75,
      side,
    }) as Setup

  it('may show a shoulder at the edge of the picture', async () => {
    const g = await stage()
    for (const side of [1, -1] as const) {
      const s = over(side)
      expect(coverOf(g, s.from, s.look, s.fov, people)).toBeLessThan(0.2)
    }
  })

  it('never fills the middle of it, even in a doorway', async () => {
    const g = await stage()
    const straight = { from: new Vector3(0, 1.7, 2.6), look: new Vector3(0, 1.5, 0), fov: 36 }
    expect(coverOf(g, straight.from, straight.look, straight.fov)).toBe(0)
    expect(coverOf(g, straight.from, straight.look, straight.fov, people)).toBeGreaterThan(0.5)
    // Walls to both sides, so that neither shoulder has room for the camera.
    const { from } = over(1)
    for (const side of [-1, 1])
      g.service('physics').addStatic({ kind: 'box', half: [0.1, 2, 1.5] }, new Vector3(side * 0.42, 1, from.z + 0.2))
    const s = over(1)
    expect(coverOf(g, s.from, s.look, s.fov, people)).toBeGreaterThan(0.2)
    const found = openShot(g, s, people)
    expect(coverOf(g, found.from, found.look, found.fov, people)).toBeLessThan(0.2)
  })
})

describe('someone alone', () => {
  const close = framings.get('close') as Framing
  const alone = {
    subject: new Vector3(0, 0, 0),
    height: 1.6,
    facing: new Vector3(0, 0, -1),
    other: null,
    otherHeight: 1.75,
    side: 1 as const,
  }
  const front = (setup: Setup, facing: Vector3) => setup.from.clone().sub(alone.subject).setY(0).normalize().dot(facing)

  it('keeps facing the way they were when the camera has room', async () => {
    const { setup, facing } = openFace(await stage(), close, alone)
    expect(facing.z).toBeCloseTo(-1)
    expect(front(setup, facing)).toBeGreaterThan(0.8)
  })

  it('turns away from a wall instead of being filmed from behind', async () => {
    const g = await stage()
    g.service('physics').addStatic({ kind: 'box', half: [6, 5, 0.2] }, new Vector3(0, 2, -0.7))
    const { setup, facing } = openFace(g, close, alone)
    expect(coverOf(g, setup.from, setup.look, setup.fov)).toBeLessThan(0.2)
    expect(front(setup, facing)).toBeGreaterThan(0.8)
    expect(facing.z).toBeGreaterThan(-0.9)
  })
})

describe('scene cameras', () => {
  it('stay where the scene put them when nothing is in the way', async () => {
    const g = await stage([{ x: 30, z: 0 }])
    const s = shot([0, 9, 24])
    expect(coverOf(g, s.from, s.look, s.fov)).toBe(0)
    expect(openShot(g, s).from).toEqual(s.from)
  })

  it('turn around the subject until a crown is out of the picture', async () => {
    const g = await stage([{ x: 0, z: 24 }])
    const s = shot([0, 9, 24], [0, 8, 18])
    expect(coverOf(g, s.from, s.look, s.fov)).toBeGreaterThan(0.9)
    const found = openShot(g, s)
    expect(coverOf(g, found.from, found.look, found.fov)).toBe(0)
    expect(coverOf(g, found.to as Vector3, found.look, found.fov)).toBeLessThan(0.2)
    // Still the shot that was asked for: about as far away, and no more than a quarter turn off.
    expect(found.from.distanceTo(found.look)).toBeCloseTo(s.from.distanceTo(s.look), 0)
    expect(found.from.z).toBeGreaterThan(0)
  })

  it('look under a high crown instead of moving', async () => {
    const g = await stage([{ x: 0, z: 12, height: 20, clear: 9 }])
    const low = shot([0, 1.6, 24])
    expect(coverOf(g, low.from, low.look, low.fov)).toBe(0)
  })

  it('go around a wall', async () => {
    const g = await stage()
    g.service('physics').addStatic({ kind: 'box', half: [6, 5, 0.5] }, new Vector3(0, 5, 8))
    const s = shot([0, 3, 20])
    expect(coverOf(g, s.from, s.look, s.fov)).toBeGreaterThan(0.5)
    const found = openShot(g, s)
    expect(g.service('physics').clear(found.from, found.look)).toBe(true)
  })
})

describe('the film camera', () => {
  const eyes = new Vector3(0, 1.2, 0)
  const body = { socket: (_name: string, out: Vector3) => out.copy(eyes) }
  const game = { maybe: (name: string) => (name === 'anim' ? { of: () => body } : undefined) } as unknown as Game
  const pose = () => ({ position: new Vector3(), quaternion: new Quaternion(), fov: 40 }) as never as Pose
  const shot = (away: number): Setup => ({ from: new Vector3(0, 1.2, -away), look: new Vector3(0, 1.2, 0), fov: 34 })
  /** Cut to someone sitting, then have their face go somewhere else. */
  const after = (away: number, to: Vector3, seconds = 1.5) => {
    const rig = new FilmRig(game)
    const out = pose()
    eyes.set(0, 1.2, 0)
    rig.cut(shot(away), 5, 1 as Entity)
    rig.update(1 / 60, out)
    expect(out.position.y).toBeCloseTo(1.2, 5)
    eyes.copy(to)
    for (let t = 0; t < seconds; t += 1 / 60) rig.update(1 / 60, out)
    return out.position
  }

  it('goes along when someone stands up in a close shot', () => {
    expect(after(1.1, new Vector3(0, 1.55, 0)).y).toBeCloseTo(1.55, 1)
  })
  it('holds still while they breathe, and lets them walk away', () => {
    expect(after(1.1, new Vector3(0.01, 1.215, 0)).y).toBe(1.2)
    expect(after(1.1, new Vector3(9, 1.2, 0), 8).x).toBeCloseTo(0.7, 2)
  })
  it('stays where a wide shot was set up', () => {
    expect(after(12, new Vector3(0, 1.55, 0)).y).toBe(1.2)
  })
})

describe('film light', () => {
  /** Someone facing south, seen by a camera that stands southeast of them, under a sky this bright. */
  const film = async (brightness: number, { roof = false, leaves = 0 } = {}) => {
    game = new Game({ id: 'film-light' })
    await game.use(physicsModule())
    await game.use(vfxModule())
    if (roof) game.service('physics').addStatic({ kind: 'box', half: [3, 0.1, 3] }, new Vector3(0, 4, 0))
    game.advance(0.1)
    const environment = { brightness, keyDirection: new Vector3(0, 1, 0) }
    game.provide('render' as never, { environment, canopy: { under: () => leaves } } as never)
    const who = game.world.spawn(at(0, 0, 0, Math.PI)) as Entity
    const light = new FilmLight(game)
    light.shine(who, null, { from: new Vector3(1, 1.6, 1.4), look: new Vector3(0, 1.6, 0), fov: 34 })
    const lamps = () => (game as Game).service('vfx').active.filter((fx) => fx.palette.startsWith('film-') && !fx.stopping)
    return { game, who, light, lamps }
  }

  it('leaves daylight alone', async () => {
    expect((await film(1)).lamps()).toHaveLength(0)
  })
  it('helps a little under a roof by day', async () => {
    const { lamps } = await film(1, { roof: true })
    expect(lamps().map((l) => l.palette)).toEqual(['film-key', 'film-rim'])
  })
  it('helps under trees as well, whose crowns are nothing you can bump into', async () => {
    expect((await film(1, { leaves: 0.8 })).lamps()).toHaveLength(2)
  })
  it('lights a face from the front at night, and its hair from behind', async () => {
    const { lamps } = await film(0.2)
    const [key, rim] = lamps()
    // They face +z.
    expect(key.position.z).toBeGreaterThan(0.5)
    expect(rim.position.z).toBeLessThan(-0.2)
    expect(key.position.y).toBeGreaterThan(1.75)
  })
  it('goes where they go, and fades when the scene ends', async () => {
    const { game, who, light, lamps } = await film(0.2)
    const before = lamps()[0].position.x
    const t = game.world.need(who, Transform)
    t.position.x = t.prevPosition.x = t.viewPosition.x = 3
    game.advance(0.1)
    expect(lamps()[0].position.x - before).toBeCloseTo(3, 1)
    light.off(0.2)
    game.advance(0.6)
    expect(game.service('vfx').active).toHaveLength(0)
  })
})
