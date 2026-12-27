import { Player } from '@gf/core'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it } from 'vitest'
import { feel, hitSpec } from '../src/index.ts'
import { Arena } from './arena.ts'

const before = { ...feel }
afterEach(() => void Object.assign(feel, before))

const TOUGH = { hp: 2000, maxHp: 2000, poise: 90, maxPoise: 90 }

/** A scripted brawl. Everything that happened, by simulation step and with exact numbers. */
async function brawl(intensity: number) {
  feel.intensity = intensity
  const a = await Arena.create({ feel: true })
  const hero = a.spawn({ weapon: 'hammer', combatant: { hp: 900, maxHp: 900 } })
  a.game.world.add(hero, Player())
  const foes = [a.foe(2), a.spawn({ x: 1.6, z: -1.6, yaw: 2.4, team: 'foe' }), a.spawn({ x: -2, z: -0.5, yaw: -1.6, team: 'foe' })]
  for (const e of foes) Object.assign(a.c(e), TOUGH)
  a.settle()
  const log: string[] = []
  let step = 0
  a.game.events.on('combat:hit', (h) =>
    log.push(`${step} ${h.attacker}>${h.target} ${h.result} ${h.damage.toFixed(3)} ${h.at.toArray().map((v) => v.toFixed(3))}`),
  )
  a.game.events.on('combat:reaction', (r) => log.push(`${step} ${r.entity} ${r.kind}`))
  let stopped = 0
  const from = a.game.time.tick
  // Count steps of the fight itself, leaving out the ones both sides spend frozen.
  for (let i = 0; i < 5000 && step < 420; i++) {
    const frozen = [hero, ...foes].some((e) => a.r(e).frozen > 0) || a.game.time.scale < 0.5
    if (frozen) stopped++
    else {
      if (step % 9 === 0) a.combat.press(hero, step % 90 < 60 ? 'light' : 'heavy')
      foes.forEach((e, n) => {
        if ((step + n * 23) % 70 === 0) a.combat.attack(e, 'crescent', hero)
      })
      step++
    }
    a.game.tick(a.game.time.fixedDt, { draw: false })
  }
  return { log, stopped, ticks: a.game.time.tick - from, hp: foes.map((e) => a.c(e).hp) }
}

describe('hit stop', () => {
  it('holds both fighters for the same time and nobody else', async () => {
    const a = await Arena.create({ feel: true })
    const hero = a.spawn()
    const foe = a.foe(1.8, { combatant: { hp: 500, maxHp: 500 } })
    const other = a.spawn({ x: 6, team: 'foe', combatant: TOUGH })
    a.settle()
    a.combat.attack(hero, 'fall', foe)
    a.combat.attack(other, 'cleave')
    a.until(() => a.hits.length > 0, 30)
    const [heroFrame, otherFrame] = [a.f(hero).attack?.frame, a.f(other).attack?.frame ?? 0]
    const { frozen } = a.r(hero)
    expect(frozen).toBeGreaterThanOrEqual(3)
    expect(a.r(foe).frozen).toBe(frozen)
    const [heroAt, foeAt] = [a.pos(hero).clone(), a.pos(foe).clone()]
    a.step(frozen)
    expect(a.f(hero).attack?.frame, 'held on the frame of impact').toBe(heroFrame)
    expect(a.pos(hero)).toEqual(heroAt)
    expect(a.pos(foe)).toEqual(foeAt)
    expect(a.f(other).attack?.frame, 'the rest of the world goes on').toBe(otherFrame + frozen)
    a.step(3)
    expect(a.pos(foe).distanceTo(foeAt), 'and then it gives').toBeGreaterThan(0.1)
  })

  it('only delays a fight between two, and never changes it', async () => {
    const run = async (intensity: number) => {
      feel.intensity = intensity
      const a = await Arena.create({ feel: true })
      const hero = a.spawn({ weapon: 'hammer', player: true, combatant: { hp: 900, maxHp: 900 } })
      const foe = a.foe(2, { combatant: { ...TOUGH } })
      a.settle()
      const log: string[] = []
      let step = 0
      a.game.events.on('combat:hit', (h) =>
        log.push(`${step} ${h.attacker}>${h.target} ${h.result} ${h.damage.toFixed(4)} ${h.at.toArray().map((v) => v.toFixed(3))}`),
      )
      a.game.events.on('combat:reaction', (r) => log.push(`${step} ${r.entity} ${r.kind}`))
      let last = -1
      let ticks = 0
      while (step < 500 && ticks++ < 4000) {
        const still = a.r(hero).frozen > 0 || a.r(foe).frozen > 0
        const { tick } = a.game.time
        if (!still && tick !== last) {
          if (step % 9 === 0) a.combat.press(hero, step % 90 < 60 ? 'light' : 'heavy')
          if (step % 70 === 0) a.combat.attack(foe, 'crescent', hero)
          last = tick
        }
        a.game.tick(a.game.time.fixedDt, { draw: false })
        if (!still && a.game.time.tick !== tick) step++
      }
      return { log, ticks }
    }
    const [none, some, lots] = [await run(0), await run(1), await run(2)]
    expect(none.log.length).toBeGreaterThan(20)
    expect(some.log).toEqual(none.log)
    expect(lots.log).toEqual(none.log)
    expect(some.ticks).toBeGreaterThan(none.ticks + 30)
    expect(lots.ticks).toBeGreaterThan(some.ticks)
  })

  it('lasts exactly as many frames as the move asks for, long or short', async () => {
    const a = await Arena.create({ feel: true })
    const hero = a.spawn({ player: true })
    const foe = a.foe(1.8, { combatant: TOUGH })
    const { time } = a.game
    for (const frames of [3, 6, 8, 9, 11, 14]) {
      a.combat.restore(foe)
      a.settle()
      const spec = hitSpec({ damage: 5, poise: 5, hitStop: frames / 60, tags: ['melee'] })
      a.combat.strike(foe, spec, { attacker: hero, at: a.pos(foe).clone().setY(1), direction: new Vector3(0, 0, -1) })
      let held = 0
      for (let i = 0; i < 40; i++) {
        a.game.tick(time.fixedDt, { draw: false })
        if (time.dt < time.realDt * 0.5 || a.r(foe).still) held++
      }
      expect(held, `${frames} frames`).toBe(frames)
    }
  })

  it('stops the whole world only for the biggest blows', async () => {
    const a = await Arena.create({ feel: true })
    const hero = a.spawn({ player: true })
    const foe = a.foe(1.8, { combatant: TOUGH })
    a.settle()
    const strike = (hitStop: number) => {
      a.combat.strike(foe, hitSpec({ hitStop, damage: 1, poise: 1, tags: ['melee'] }), {
        attacker: hero,
        at: a.pos(foe).clone(),
        direction: a.pos(foe).clone().normalize(),
      })
      return a.game.time.scale
    }
    expect(strike(0.05)).toBe(1)
    expect(a.r(foe).frozen).toBe(3)
    expect(strike(0.2)).toBeLessThan(0.1)
  })
})

describe('feel', () => {
  it('answers to one intensity control', async () => {
    const loud = await brawl(1)
    const quiet = await brawl(0)
    expect(loud.stopped).toBeGreaterThan(20)
    expect(quiet.stopped).toBe(0)
    feel.intensity = 0
    const a = await Arena.create({ feel: true })
    const hero = a.spawn({ player: true })
    const foe = a.foe(1.8, { combatant: TOUGH })
    const shakes: number[] = []
    a.game.events.on('camera:shake', (s) => shakes.push(s.strength))
    a.settle()
    a.combat.attack(hero, 'cleave', foe)
    a.step(50)
    expect(a.hits.length).toBeGreaterThan(0)
    expect(shakes).toEqual([])
  })

  it('slows time for a perfect dodge and for the last enemy of a group', async () => {
    const a = await Arena.create({ feel: true })
    const hero = a.spawn({ player: true })
    const foes = [a.foe(1.8), a.foe(2.2, { x: 0.8 })]
    a.settle()
    const kill = (e: number) =>
      a.combat.strike(e, hitSpec({ damage: 500, hitStop: 0.02 }), {
        attacker: hero,
        at: a.pos(e).clone(),
        direction: a.pos(e).clone().normalize(),
      })
    kill(foes[0])
    for (let i = 0; i < 12; i++) a.game.tick(1 / 60, { draw: false })
    expect(a.game.time.scale, 'one to go').toBe(1)
    kill(foes[1])
    for (let i = 0; i < 12; i++) a.game.tick(1 / 60, { draw: false })
    expect(a.game.time.scale).toBeLessThan(0.6)
    for (let i = 0; i < 120; i++) a.game.tick(1 / 60, { draw: false })
    expect(a.game.time.scale).toBe(1)
  })
})
