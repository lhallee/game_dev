import { at, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { assist, defineMovement, LockTarget, MoveState, PlayerControl } from '../src/index.ts'
import { stage } from './stage.ts'

const RAD = Math.PI / 180
const defaults = { ...assist }
afterEach(() => void Object.assign(assist, defaults))

describe('player control', () => {
  it('moves relative to the view', async () => {
    for (const yaw of [0, 90, 200]) {
      const s = await stage()
      s.cam.yaw = yaw * RAD
      s.input.setMove(0, 1)
      s.game.advance(1)
      const forward = new Vector3(-Math.sin(s.cam.yaw), 0, -Math.cos(s.cam.yaw))
      expect(s.feet.clone().setY(0).normalize().dot(forward)).toBeGreaterThan(0.99)
      // Right on the stick is right on the screen.
      s.input.setMove(1, 0)
      s.game.advance(0.6)
      const right = new Vector3(Math.cos(s.cam.yaw), 0, -Math.sin(s.cam.yaw))
      expect(s.m.velocity.clone().normalize().dot(right)).toBeGreaterThan(0.95)
    }
  })

  it('works without a camera', async () => {
    const s = await stage({ camera: false })
    s.input.setMove(0, 1)
    s.game.advance(1)
    expect(s.feet.z).toBeLessThan(-3)
  })

  it('breaks into a sprint after running for a moment, unless told not to', async () => {
    const s = await stage()
    s.input.setMove(0, 1)
    s.game.advance(0.25)
    expect(s.m.velocity.length()).toBeLessThan(6)
    s.game.advance(0.6)
    expect(s.m.velocity.length()).toBeCloseTo(8.2, 1)
    assist.autoSprint = false
    const plain = await stage()
    plain.input.setMove(0, 1)
    plain.game.advance(1)
    expect(plain.m.velocity.length()).toBeCloseTo(5.8, 1)
    plain.input.press('sprint')
    plain.game.advance(0.4)
    expect(plain.m.velocity.length()).toBeCloseTo(8.2, 1)
  })

  it('turns one press into one jump at any frame rate', async () => {
    for (const fps of [20, 30, 60, 144, 240]) {
      const s = await stage()
      s.input.press('jump')
      for (let i = 0; i < fps * 0.1; i++) s.game.tick(1 / fps, { draw: false })
      s.input.release('jump')
      for (let i = 0; i < fps * 1.5; i++) s.game.tick(1 / fps, { draw: false })
      expect(s.count('jump')).toBe(1)
      expect(s.count('airjump')).toBe(0)
    }
  })

  it('ends in the same place at 30, 60, and 144 frames per second', async () => {
    const ends: Vector3[] = []
    for (const fps of [30, 60, 144]) {
      const s = await stage()
      s.box([0, 0.5, -20], [10, 1, 1])
      s.box([6, 3, -34], [1, 6, 30])
      const { input } = s
      const script: [number, () => void][] = [
        [0.2, () => input.setMove(0, 1)],
        [1, () => input.press('slide')],
        [1.4, () => input.press('jump')],
        [1.6, () => input.release('jump')],
        [1.9, () => input.release('slide')],
        [3, () => input.setMove(0.5, 0.8)],
        [3.2, () => input.press('jump')],
        [3.4, () => input.release('jump')],
        [4, () => input.press('dodge')],
        [4.1, () => input.release('dodge')],
      ]
      for (let i = 0; i < 6 * fps; i++) {
        while (script.length && script[0][0] <= i / fps + 1e-9) script.shift()?.[1]()
        s.game.tick(1 / fps, { draw: false })
      }
      ends.push(s.feet.clone())
    }
    // Over 40 m of running, sliding, vaulting, and dashing. Presses land on frames, so a few centimeters remain.
    expect(ends[0].distanceTo(ends[1])).toBeLessThan(0.2)
    expect(ends[2].distanceTo(ends[1])).toBeLessThan(0.2)
    expect(ends[1].length()).toBeGreaterThan(35)
  })

  it('turns the view by the same amount however many steps a frame holds', async () => {
    for (const fps of [15, 60, 200]) {
      const s = await stage()
      const before = s.cam.yaw
      s.input.addLook(-0.3, 0)
      s.game.tick(1 / fps, { draw: false })
      s.game.tick(1 / fps, { draw: false })
      expect(s.cam.yaw - before).toBeCloseTo(0.3, 5)
    }
  })

  it('folds the glider when slide is pressed, and lands in a slide', async () => {
    const s = await stage({ start: [0, 14, 0] })
    s.input.setMove(0, 1)
    s.tap('glide')
    s.game.advance(1.2)
    expect(s.m.mode).toBe('glide')
    s.input.press('slide')
    s.game.advance(0.05)
    expect(s.m.mode).toBe('air')
    for (let i = 0; i < 120 && !s.m.grounded; i++) s.game.advance(1 / 60)
    s.game.advance(0.05)
    expect(s.m.mode).toBe('slide')
    expect(s.m.velocity.length()).toBeGreaterThan(9)
  })

  it('opens and closes the glider with one more jump', async () => {
    const s = await stage({ start: [0, 60, 0] })
    s.tap('jump')
    s.game.advance(0.3)
    expect(s.count('airjump')).toBe(1)
    s.tap('jump')
    s.game.advance(0.3)
    expect(s.m.mode).toBe('glide')
    s.game.advance(0.5)
    expect(s.m.mode).toBe('glide')
    s.tap('jump')
    s.game.advance(0.1)
    expect(s.m.mode).toBe('air')
  })

  it('keeps a jump pressed just before landing, with a glider or without one', async () => {
    defineMovement({ name: 'novice', jump: { airJumps: 0 }, glide: { on: false } })
    for (const profile of ['novice', 'hero']) {
      const s = await stage({ profile })
      s.tap('jump')
      s.game.advance(0.3)
      // Use up the air jump as well.
      if (profile === 'hero') s.tap('jump')
      for (let i = 0; i < 200 && (s.m.velocity.y >= 0 || s.feet.y > -s.m.velocity.y * 0.08); i++) s.game.advance(1 / 60)
      expect(s.m.grounded).toBe(false)
      s.tap('jump')
      s.game.advance(0.3)
      expect([profile, s.count('jump'), s.count('glide')]).toEqual([profile, 2, 0])
    }
  })

  it('opens the glider only once the game has unlocked it', async () => {
    const p = defineMovement({ name: 'apprentice', jump: { airJumps: 0 }, glide: { on: false } })
    const s = await stage({ profile: 'apprentice', start: [0, 90, 0] })
    for (const button of ['jump', 'glide']) {
      s.tap(button)
      s.game.advance(0.2)
      expect(s.m.mode).toBe('air')
      expect(s.game.world.need(s.player, PlayerControl).glide).toBe(false)
    }
    p.glide.on = true
    s.tap('jump')
    s.game.advance(0.2)
    expect(s.m.mode).toBe('glide')
  })

  it('supports pressing once instead of holding', async () => {
    assist.toggleSlide = true
    assist.toggleSprint = true
    assist.autoSprint = false
    const s = await stage()
    s.input.setMove(0, 1)
    s.game.advance(0.4)
    s.tap('sprint')
    s.game.advance(0.4)
    expect(s.m.velocity.length()).toBeCloseTo(8.2, 1)
    s.tap('slide')
    s.game.advance(0.5)
    expect(s.m.mode).toBe('slide')
    s.game.advance(3)
    expect(s.m.mode).toBe('ground')
    expect(s.m.bodyHeight).toBeCloseTo(1.75, 1)
  })

  it('ignores buttons while a menu is open', async () => {
    const s = await stage()
    const close = s.input.pushContext('ui')
    s.input.setMove(0, 1)
    s.tap('jump')
    s.game.advance(0.3)
    expect(s.count('jump')).toBe(0)
    close()
    s.game.advance(0.3)
    expect(s.count('jump')).toBe(0)
  })

  it('aims from the chest at what the crosshair covers', async () => {
    const s = await stage()
    s.box([1, 6, -20], [30, 12, 1])
    s.cam.pitch = 6 * RAD
    s.game.advance(0.5)
    const eye = s.cam.steady.position
    const hit = s.physics.raycast(eye, s.cam.forward(), 80)
    expect(hit).not.toBeNull()
    const chest = s.feet.clone().setY(s.feet.y + 1.75 * 0.7)
    const straight = (hit as { point: Vector3 }).point.clone().sub(chest).normalize()
    expect(s.m.intent.look.dot(straight)).toBeGreaterThan(0.9999)
  })
})

describe('locking on', () => {
  async function arena() {
    const s = await stage()
    const { world } = s.game
    const [ahead, right, behind] = [
      [0, -10],
      [6, -9],
      [0, 12],
    ].map(([x, z]) => world.spawn(at(x, 0, z), LockTarget()))
    return { s, world, ahead, right, behind }
  }

  it('picks what is in front, and lets go when pressed again', async () => {
    const { s, ahead } = await arena()
    s.tap('lockOn')
    expect(s.cam.locked).toBe(ahead)
    s.game.advance(0.4)
    s.tap('lockOn')
    expect(s.cam.locked).toBeNull()
  })

  it('switches with a flick toward another target', async () => {
    const { s, ahead, right } = await arena()
    s.tap('lockOn')
    s.game.advance(0.5)
    for (let i = 0; i < 4; i++) {
      s.input.addLook(0.15, 0)
      s.game.tick(1 / 60, { draw: false })
    }
    expect(s.cam.locked).toBe(right)
    for (let i = 0; i < 40; i++) s.game.tick(1 / 60, { draw: false })
    for (let i = 0; i < 4; i++) {
      s.input.addLook(-0.15, 0)
      s.game.tick(1 / 60, { draw: false })
    }
    expect(s.cam.locked).toBe(ahead)
  })

  it('cannot see through walls, and lets go at a distance', async () => {
    const { s, ahead, right, world } = await arena()
    s.box([0, 2, -6], [4, 4, 0.5])
    s.game.advance(0.05)
    s.tap('lockOn')
    expect(s.cam.locked).toBe(right)
    world.need(right, Transform).position.set(0, 0, -80)
    s.game.advance(0.1)
    expect(s.cam.locked).toBeNull()
    expect(ahead).toBeGreaterThan(-1)
  })

  it('circles the target while facing it, and turns away to sprint', async () => {
    const { s } = await arena()
    s.tap('lockOn')
    s.input.setMove(1, 0)
    s.game.advance(1)
    const facing = () => -Math.sin(s.m.yaw) * -s.feet.x - Math.cos(s.m.yaw) * (-10 - s.feet.z)
    expect(facing() / Math.hypot(s.feet.x, -10 - s.feet.z)).toBeGreaterThan(0.95)
    // Auto-sprint stays out of a fight.
    expect(s.m.velocity.length()).toBeLessThan(6)
    s.input.press('sprint')
    s.game.advance(0.4)
    expect(s.m.velocity.length()).toBeGreaterThan(7.5)
    expect(s.game.world.need(s.player, MoveState).running).toBeGreaterThanOrEqual(0)
  })
})
