import { Game } from '@gf/core'
import { physicsModule } from '@gf/physics'
import { PerspectiveCamera, Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { coverOf, type Framing, framings, lift, openFace, openShot, type Setup } from '../src/framing.ts'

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
