import { PlayerControl, requestMove } from '@gf/movement'
import { Vector3 } from 'three'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assist, hitSpec, longsword, rules } from '../src/index.ts'
import { Arena } from './arena.ts'

let a: Arena
const before = { ...assist }
beforeEach(async () => {
  a = await Arena.create({ control: true })
})
afterEach(() => void Object.assign(assist, before))
const TOUGH = { hp: 9000, maxHp: 9000, poise: 9000, maxPoise: 9000 }

describe('player control', () => {
  it('turns buttons into attacks, holds, guards, and weapon changes', () => {
    const { input } = a.game
    const hero = a.spawn({ player: true })
    a.f(hero).weapons = ['longsword', 'spear']
    a.settle()
    const tap = (action: string) => {
      input.press(action)
      a.step(2)
      input.release(action)
    }
    tap('attack')
    expect(a.f(hero).attack?.move.id).toBe('fall')
    a.until(() => a.f(hero).attack === null, 60)
    a.step(40)

    input.press('heavy')
    a.step((longsword.moves.cleave.charge?.at ?? 0) + 30)
    expect(a.f(hero).attack).toMatchObject({ charging: true, level: 0 })
    input.release('heavy')
    a.until(() => a.f(hero).attack === null, 60)
    a.step(5)

    input.press('guard')
    a.step(3)
    expect(a.c(hero).guarding).toBe(true)
    // Attacking drops the guard, and it comes back up by itself while the button is held.
    tap('attack')
    expect(a.c(hero).guarding).toBe(false)
    a.until(() => a.c(hero).guarding, 40)
    expect(a.c(hero).guarding).toBe(true)
    input.release('guard')
    a.step(2)
    expect(a.c(hero).guarding).toBe(false)

    tap('swapWeapon')
    a.step(40)
    expect(a.combat.movesOf(hero).id).toBe('spear')
  })

  it('can keep the guard up without holding the button', () => {
    const { input } = a.game
    assist.toggleGuard = true
    const hero = a.spawn({ player: true })
    a.settle()
    const tap = () => {
      input.press('guard')
      a.step(3)
      input.release('guard')
      a.step(10)
    }
    tap()
    expect(a.c(hero).guarding).toBe(true)
    tap()
    expect(a.c(hero).guarding).toBe(false)
    // A menu lowers it for good.
    tap()
    const close = input.pushContext('ui')
    a.step(2)
    close()
    a.step(5)
    expect(a.c(hero).guarding).toBe(false)
  })

  it('does nothing while a menu has the input', () => {
    const { input } = a.game
    const hero = a.spawn({ player: true })
    a.settle()
    input.press('guard')
    a.step(2)
    const close = input.pushContext('ui')
    a.step(2)
    expect(a.c(hero).guarding).toBe(false)
    input.press('attack')
    a.step(3)
    expect(a.f(hero).attack).toBeNull()
    close()
  })

  it('stays out of the way while something else moves the body', () => {
    const { input, world } = a.game
    const hero = a.spawn({ player: true })
    const control = world.add(hero, PlayerControl())
    a.settle()
    input.press('guard')
    a.step(3)
    expect(a.c(hero).guarding).toBe(true)

    // A scene takes over: the player's own guard drops, and one raised by the scene stays up.
    control.enabled = false
    a.step(1)
    expect(a.c(hero).guarding).toBe(false)
    a.combat.guard(hero, true)
    input.press('attack')
    a.step(5)
    expect(a.c(hero).guarding).toBe(true)
    expect(a.f(hero).attack).toBeNull()

    control.enabled = true
    a.combat.guard(hero, false)
    input.release('guard')
    input.release('attack')
    a.step(2)
    input.press('attack')
    a.step(2)
    expect(a.f(hero).attack).not.toBeNull()
  })

  it('locks on, faces the target, changes target with a flick, and lets go', () => {
    const { input } = a.game
    const hero = a.spawn({ player: true })
    const ahead = a.foe(6, { combatant: TOUGH })
    const left = a.spawn({ x: -4, z: -6, team: 'foe', combatant: TOUGH })
    a.settle()
    const tap = () => {
      input.press('lockOn')
      a.step(2)
      input.release('lockOn')
      a.step(1)
    }
    tap()
    expect(a.f(hero).lockOn).toBe(ahead)
    // To the left.
    input.addLook(-0.4, 0)
    a.step(2)
    expect(a.f(hero).lockOn).toBe(left)
    a.step(30)
    expect(a.m(hero).yaw).toBeCloseTo(Math.atan2(4, 6), 1)
    // It moves on to the next enemy when this one falls.
    a.combat.strike(left, hitSpec({ damage: 1e5 }), { attacker: hero, at: new Vector3(), direction: new Vector3(0, 0, -1) })
    a.step(2)
    expect(a.f(hero).lockOn).toBe(ahead)
    tap()
    expect(a.f(hero).lockOn).toBeNull()
  })

  it('can lock on by itself for players who ask for it', () => {
    assist.autoLock = true
    const hero = a.spawn({ player: true })
    const foe = a.foe(2.5, { combatant: TOUGH })
    a.settle()
    expect(a.f(hero).lockOn).toBeNull()
    a.combat.attack(foe, 'cleave', hero)
    a.step(3)
    expect(a.f(hero).lockOn).toBe(foe)
  })
})

it('gets up early when asked to', () => {
  const hero = a.spawn({ player: true, combatant: TOUGH })
  const foe = a.foe()
  a.settle()
  const floor = () => {
    a.combat.strike(hero, hitSpec({ launch: 5, poise: 9000 * 0.25, damage: 1 }), {
      attacker: foe,
      at: a.pos(hero).clone(),
      direction: new Vector3(0, 0, 1),
    })
    a.until(() => a.r(hero).kind === 'down', 90)
  }
  floor()
  const slow = a.until(() => a.combat.canAct(hero), 120) ?? 0
  a.step(90)
  floor()
  a.step(Math.ceil(rules.techAfter * 60))
  requestMove(a.m(hero), 'dodge')
  const quick = Math.ceil(rules.techAfter * 60) + (a.until(() => a.combat.canAct(hero), 120) ?? 999)
  expect(slow).toBeGreaterThan(35)
  expect(quick).toBeLessThan(14)
  expect(a.m(hero).mode, 'and rolls away').toBe('dash')
  expect(
    a.combat.strike(hero, hitSpec(), { attacker: foe, at: a.pos(hero).clone(), direction: new Vector3(0, 0, 1) }),
    'with a moment of safety',
  ).toBeNull()
})
