import { type Entity, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import '../src/enemies/samples.ts'
import type { Mind } from '../src/index.ts'
import { Arena } from '../src/lab.ts'

const setup = async (o: { at?: [number, number, number]; kind?: string; yaw?: number } = {}) => {
  const a = await Arena.create()
  const hero = a.spawnHero({ at: o.at ?? [0, 0, 12] })
  // Yaw π looks along +Z, toward the hero.
  const e = a.ai.spawn(o.kind ?? 'raider', [0, 0, 0], { yaw: o.yaw ?? Math.PI, how: 'none' })
  const me = a.ai.mind(e) as Mind
  me.held = true
  return { a, hero, e, me }
}
const aware = (me: Mind, e: Entity) => me.aware.others.get(e)?.suspicion ?? 0

describe('sight', () => {
  it('sees what is ahead of it, not what is behind', async () => {
    const front = await setup()
    front.a.run(3)
    expect(front.me.mood).toBe('alert')
    expect(front.me.target?.entity).toBe(front.hero)

    const back = await setup({ yaw: 0 })
    back.a.run(6)
    expect(back.me.mood).toBe('calm')
    expect(aware(back.me, back.hero)).toBe(0)
  })

  it('takes longer to be sure from farther away', async () => {
    const time = async (z: number) => {
      const s = await setup({ at: [0, 0, z] })
      return s.a.until(() => s.me.mood === 'alert', 20) ?? 99
    }
    const near = await time(6)
    const far = await time(22)
    expect(near).toBeLessThan(0.7)
    expect(far).toBeGreaterThan(near * 2)
  })

  it("can't see through walls", async () => {
    const s = await setup()
    s.a.box([0, 1.5, 6], [8, 3, 0.5])
    s.a.run(4)
    expect(s.me.mood).toBe('calm')
  })

  it('is hindered by darkness, fog, and tall grass', async () => {
    const seen = async (change: (s: Awaited<ReturnType<typeof setup>>) => void) => {
      const s = await setup({ at: [0, 0, 18] })
      change(s)
      s.a.run(2.5)
      return aware(s.me, s.hero)
    }
    const clear = await seen(() => {})
    expect(clear).toBe(1)
    expect(await seen(({ a }) => (a.ai.conditions.light = () => 0))).toBeLessThan(0.5)
    expect(await seen(({ a }) => (a.ai.conditions.clarity = 0.4))).toBeLessThan(0.5)
    expect(await seen(({ a }) => (a.ai.conditions.cover = () => 1))).toBeLessThan(clear)
  })
})

describe('hearing', () => {
  it('notices running nearby, comes to look, and ignores sneaking', async () => {
    const pace = async (speed: number) => {
      const s = await setup({ at: [-6, 0, 8], yaw: 0 })
      const m = s.a.game.world.need(s.hero, Motor)
      let most = 0
      s.a.run(2, () => {
        m.intent.move.set(speed, 0, 0)
        m.intent.slide = speed < 0.5
        most = Math.max(most, aware(s.me, s.hero))
      })
      return { most, s }
    }
    const loud = await pace(1)
    expect(loud.most).toBeGreaterThan(0.1)
    const quiet = await pace(0.35)
    expect(quiet.most).toBeLessThan(loud.most * 0.5)
  })

  it('hears an explosion and looks where it was', async () => {
    const s = await setup({ at: [0, 0, 60], yaw: 0 })
    s.a.run(0.5)
    s.a.game.events.emit('world:impact', { at: new Vector3(10, 0, 10), radius: 3, power: 12, element: 'fire' })
    s.a.run(0.5)
    expect(s.me.mood).toBe('suspicious')
    expect(s.me.aware.lead?.at.distanceTo(new Vector3(10, 0, 10))).toBeLessThan(5)
  })
})

describe('memory', () => {
  it('searches where the target was last seen, then gives up and goes home', async () => {
    const s = await setup({ at: [0, 0, 9] })
    const { a, me, hero } = s
    me.held = false
    a.until(() => me.mood === 'alert', 5)
    expect(me.mood).toBe('alert')
    // Gone without a trace.
    a.game.service('movement').place(hero, 80, 0, 80)
    expect(a.until(() => me.mood === 'searching', 12)).not.toBeNull()
    const gave = a.until(() => me.mood === 'calm', 40)
    expect(gave).not.toBeNull()
    expect(gave).toBeGreaterThan(5)
    a.run(25)
    expect(Math.hypot(me.at.x - me.home.x, me.at.z - me.home.z)).toBeLessThan((me.spec.roam ?? 6) + 3)
  })

  it('finds someone again who comes back while it searches', async () => {
    const { a, me, hero } = await setup({ at: [0, 0, 9] })
    me.held = false
    a.until(() => me.mood === 'alert', 5)
    a.game.service('movement').place(hero, 80, 0, 80)
    a.until(() => me.mood === 'searching', 12)
    const front = me.front().multiplyScalar(6).add(me.at)
    a.game.service('movement').place(hero, front.x, 0, front.z)
    expect(a.until(() => me.mood === 'alert', 4)).not.toBeNull()
  })
})

describe('alarm', () => {
  it('spreads from the one who saw something to friends within earshot', async () => {
    const a = await Arena.create()
    const hero = a.spawnHero({ at: [0, 0, 10] })
    const watcher = a.ai.spawn('raider', [0, 0, 0], { yaw: Math.PI, how: 'none' })
    const friend = a.ai.spawn('raider', [-9, 0, -6], { yaw: 0, how: 'none' })
    const away = a.ai.spawn('raider', [0, 0, -90], { yaw: 0, how: 'none' })
    const first = a.until(() => a.ai.mind(watcher)?.mood === 'alert', 5)
    expect(first).not.toBeNull()
    expect(a.ai.mind(friend)?.mood).not.toBe('alert')
    const second = a.until(() => a.ai.mind(friend)?.mood === 'alert', 4)
    expect(second).not.toBeNull()
    expect(second).toBeGreaterThan(0.05)
    expect(a.ai.mind(friend)?.target?.entity).toBe(hero)
    expect(a.ai.mind(away)?.mood).toBe('calm')
  })

  it('knows at once who hit it', async () => {
    const { a, me, hero } = await setup({ at: [0, 0, 1.6], yaw: 0 })
    // It has its back turned and the hero stands still, so only the blow gives them away.
    a.game.service('combat').press(hero, 'light')
    a.game.world.need(hero, Transform)
    expect(a.until(() => me.target?.entity === hero, 1.5)).not.toBeNull()
  })
})
