import { angleDelta, type Entity, Player, Transform, yawOf } from '@gf/core'
import { Motor, PlayerControl } from '@gf/movement'
import type { Combat } from './combat.ts'
import { Fighter, type FighterData } from './state.ts'
import { assist, isTarget, pickLockOn } from './targeting.ts'

/** Real seconds a press stays fresh. Long enough to survive the longest hit stop. */
const FRESH = 0.3

/**
 * Turns the input actions into combat: `attack`, `heavy`, `guard`, `lockOn`,
 * and `swapWeapon`. Movement state decides what each press means, so an attack
 * out of a slide or off a wall needs no extra buttons.
 */
export function playerControl(combat: Combat) {
  const { game } = combat
  const { input, world } = game
  let flick = 0
  let rest = 0
  let driving = false
  /** With `assist.toggleGuard`, whether the guard is meant to be up. */
  let raised = false

  const letGo = (e: Entity, f: FighterData) => {
    f.holding.light = f.holding.heavy = raised = false
    combat.guard(e, false)
  }
  const drive = (e: Entity, f: FighterData, dt: number) => {
    if (world.get(e, PlayerControl)?.enabled === false) {
      // Something else moves this body now, such as a scene. Let go once, and then stay out of its way.
      if (driving) letGo(e, f)
      driving = false
      return
    }
    driving = true
    if (input.context !== 'gameplay') return letGo(e, f)
    if (input.consume('attack', FRESH)) combat.press(e, 'light')
    if (input.consume('heavy', FRESH)) combat.press(e, 'heavy')
    f.holding.light = input.down('attack')
    f.holding.heavy = input.down('heavy')
    // A new press may cancel a windup. A guard that was already up only comes back once the swing is done.
    const fresh = input.consume('guard', FRESH)
    const swinging = f.attack !== null && f.attack.phase !== 'recovery'
    if (fresh) raised = !raised
    if (!(assist.toggleGuard ? raised : input.down('guard'))) combat.guard(e, false)
    else if (fresh || !swinging) combat.guard(e, true)
    if (input.consume('swapWeapon', FRESH) && f.weapons.length > 1)
      combat.switchWeapon(e, ((f.switchTo ?? f.weapon) + 1) % f.weapons.length)
    lock(e, f, dt)
  }

  const lock = (e: Entity, f: FighterData, dt: number) => {
    // With a camera to aim it, the movement package's player controls run the lock. They can see what's on screen.
    const driver = game.maybe('camera') && game.maybe('player')
    if (driver) {
      const threat = assist.autoLock && f.lockOn === null ? combat.threats(e)[0] : undefined
      if (threat) driver.lock(e, threat.attacker)
      return
    }
    const m = world.get(e, Motor)
    const at = world.get(e, Transform)?.position
    if (input.consume('lockOn', FRESH)) combat.lockOn(e, f.lockOn === null ? pickLockOn(combat, e) : null)
    else if (f.lockOn === null && assist.autoLock) combat.lockOn(e, combat.threats(e)[0]?.attacker ?? null)
    if (f.lockOn === null || !at) return

    const to = world.get(f.lockOn, Transform)?.position
    if (!to || !isTarget(combat, f.lockOn) || to.distanceTo(at) > assist.lockBreak) {
      // Move on to whoever is next, but only if the last one fell. Walking away means letting go.
      const next =
        to && to.distanceTo(at) <= assist.lockBreak
          ? combat.near(at, assist.lockRange * 0.7, (o) => combat.hostile(e, o) && o !== f.lockOn)[0]
          : undefined
      combat.lockOn(e, next ?? null)
      return
    }

    // A quick flick of the camera changes targets. Slow drift doesn't.
    rest = Math.max(0, rest - dt)
    flick = flick * Math.exp(-dt / 0.09) + input.look.x
    if (rest === 0 && Math.abs(flick) > assist.flick) {
      const next = pickLockOn(combat, e, flick > 0 ? 1 : -1)
      if (next !== null) combat.lockOn(e, next)
      flick = 0
      rest = 0.28
    }
    if (m && !f.attack && !m.intent.sprint && (m.mode === 'ground' || m.mode === 'air')) m.intent.face = yawOf(to.x - at.x, to.z - at.z)
  }

  return (dt: number) => world.each([Player, Fighter], (e, p, f) => p.slot === 0 && drive(e, f, dt))
}

/** Degrees between where someone faces and where someone else stands. For UI and AI. */
export function offAxis(combat: Combat, e: Entity, o: Entity): number {
  const { world } = combat.game
  const a = world.get(e, Transform)?.position
  const b = world.get(o, Transform)?.position
  const m = world.get(e, Motor)
  return a && b && m ? (Math.abs(angleDelta(m.yaw, yawOf(b.x - a.x, b.z - a.z))) * 180) / Math.PI : 0
}
