import { hypot } from '@gf/core'
import { Vector3 } from 'three'
import type { Mover } from '../mover.ts'
import type { MovementProfile } from '../profile.ts'

const direction = new Vector3()

/** Gravity multiplier once the button is released early. */
const CUT = 2.4

/** The upward speed that reaches `height`, allowing for lighter gravity near the top. */
export function jumpSpeed(j: MovementProfile['jump'], height: number): number {
  const top = j.hang > 0 ? j.hang ** 2 / (2 * j.gravity * j.hangGravity) : 0
  if (height <= top) return Math.sqrt(2 * j.gravity * j.hangGravity * height)
  return Math.sqrt(j.hang ** 2 + 2 * j.gravity * (height - top))
}

/** Gravity right now: heavier when falling or when the button is let go, lighter at the top of a held jump. */
export function jumpGravity(c: Mover): number {
  const { m, s, p } = c
  const j = p.jump
  const vy = m.velocity.y
  if (vy > 0) {
    if (s.jumping && !m.intent.jumpHeld) {
      // Let go early, it still rises to the height of a tap: brake at the moment that just reaches it.
      const risen = c.feet.y - s.jumpFrom
      const next = vy - j.gravity * c.dt
      const now = risen + vy ** 2 / (2 * j.gravity * CUT)
      const later = risen + (vy + next) * 0.5 * c.dt + next ** 2 / (2 * j.gravity * CUT)
      if (now >= s.jumpTap) return j.gravity * CUT
      if (later > s.jumpTap) return j.gravity * (CUT + ((1 - CUT) * (s.jumpTap - now)) / (later - now))
    }
    return s.jumping && m.intent.jumpHeld && vy < j.hang ? j.gravity * j.hangGravity : j.gravity
  }
  return s.jumping && m.intent.jumpHeld && -vy < j.hang ? j.fall * j.hangGravity : j.fall
}

/** Jump off the ground, including for a moment after running off an edge. */
export function groundJump(c: Mover): boolean {
  const { m, s, p } = c
  const j = p.jump
  if (!j.on || !c.asked('jump') || !c.can(0.4)) return false
  if (!m.grounded && (s.jumping || s.airTime > j.coyote + c.service.leniency)) return false
  // Under a low ceiling there's nowhere to go. Keep the request for when there is.
  if (m.bodyHeight < m.height && !c.collide.fits(c.feet, c.full(m.height))) return false
  if (!c.pay(j.cost, 'jump')) return false
  c.answer('jump')
  const rising = Math.max(0, m.velocity.y)
  if (m.grounded) c.leaveGround()
  // Running up a ramp adds its climb to the jump.
  up(c, jumpSpeed(j, j.height) + rising * 0.6, j.tap)
  c.emit('jump', c.speed)
  return true
}

/** Jump again in midair, turning toward the stick without losing speed. */
export function airJump(c: Mover): boolean {
  const { m, s, p } = c
  const j = p.jump
  if (!j.on || s.airJumps <= 0 || !c.asked('jump') || !c.can(0.4)) return false
  if (!c.pay(j.airCost || j.cost, 'airjump')) return false
  c.answer('jump')
  s.airJumps--
  turn(c, j.airTurn)
  up(c, jumpSpeed(j, j.airHeight) + Math.max(0, m.velocity.y) * 0.25, j.airHeight * 0.6)
  c.emit('airjump', c.speed)
  return true
}

/** Kick off a wall touched a moment ago. Speed going in comes back out. */
export function wallJump(c: Mover): boolean {
  const { m, s, p } = c
  const b = p.bounce
  if (!b.on || !c.asked('jump') || !c.can(0.4)) return false
  if (s.wallTime > b.window + c.service.leniency || s.wallNormal.dot(s.lastWall) > 0.9) return false
  if (!c.pay(b.cost, 'walljump')) return false
  c.answer('jump')
  const n = s.wallNormal
  const w = s.wallVelocity
  const speed = Math.max(b.out, hypot(w.x, w.z), c.speed)
  // A mirror bounce, pulled toward the stick when it points away from the wall.
  const into = Math.min(0, w.x * n.x + w.z * n.z)
  direction.set(w.x - 2 * into * n.x, 0, w.z - 2 * into * n.z)
  if (direction.lengthSq() < 1) direction.copy(n)
  direction.normalize()
  if (c.amount > 0.1 && c.wish.dot(n) > -0.25) direction.lerp(c.wish, 0.6 * c.amount).normalize()
  const out = direction.dot(n)
  if (out < 0.4) direction.addScaledVector(n, 0.4 - out).normalize()
  m.velocity.x = direction.x * speed
  m.velocity.z = direction.z * speed
  s.lastWall.copy(n)
  s.airJumps = p.jump.airJumps
  s.airDashes = p.dash.air
  s.redirect = p.air.redirect
  c.become('air')
  // Always full height, however briefly the button is pressed.
  up(c, b.up, 99)
  c.emit('walljump', speed, s.wallSurface)
  return true
}

/** Turn level momentum toward the stick by a share of the angle, keeping its size. */
export function turn(c: Mover, share: number) {
  const { m } = c
  if (c.amount < 0.1) return
  const v = m.velocity
  const speed = Math.max(c.speed, c.p.air.speed * c.amount * 0.8)
  direction.set(v.x, 0, v.z)
  if (direction.lengthSq() < 0.01) direction.copy(c.wish)
  direction.normalize().lerp(c.wish, share)
  if (direction.lengthSq() < 0.01) direction.copy(c.wish)
  direction.normalize()
  v.x = direction.x * speed
  v.z = direction.z * speed
}

function up(c: Mover, speed: number, tap: number) {
  c.m.velocity.y = speed
  c.s.jumping = true
  c.s.jumpFrom = c.feet.y
  c.s.jumpTap = tap
  c.s.fallSpeed = 0
}
